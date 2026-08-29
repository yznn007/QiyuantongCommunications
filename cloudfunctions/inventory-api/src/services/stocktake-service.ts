import { randomUUID } from 'node:crypto';
import { CoreAuthorization } from '../auth/core-authorization';
import type {
  Actor,
  Part,
  StockItem,
  StockLocation,
  StockStatus,
  Stocktake,
  StocktakeLine
} from '../domain/core-types';
import { DomainError } from '../domain/errors';
import { sha256 } from '../domain/identity';
import type { CoreInventoryRepository } from '../repositories/core-inventory-repository';
import {
  CoreStockService,
  type CountStockInput,
  type CountStockResult
} from './core-stock-service';
import { serializeQuantity } from './core-serializers';

const SNAPSHOT_BATCH_SIZE = 40;

export interface OpenStocktakeInput {
  scopeLocationId?: string;
}

export interface ResumeStocktakeInput {
  stocktakeId: string;
}

export interface CreateStocktakeLineInput {
  stocktakeId: string;
  stockItemId: string;
}

export interface CloseStocktakeInput {
  stocktakeId: string;
  expectedVersion: number;
}

export interface StocktakeReadModel extends Stocktake {
  scopeLocationName?: string;
  scopeLocationPath?: string;
}

export interface StocktakeLineReadModel extends StocktakeLine {
  partName?: string;
  partIpn?: string;
  partUnit?: string;
  partImageFileId?: string;
  trackingCode?: string;
  locationName?: string;
  locationPath?: string;
  statusName?: string;
  statusColor?: string;
  expectedQuantity?: ReturnType<typeof serializeQuantity>;
  countedQuantity?: ReturnType<typeof serializeQuantity>;
}

export interface StocktakeDetail {
  stocktake: StocktakeReadModel;
  lines: StocktakeLineReadModel[];
}

interface StockSnapshot {
  id: string;
  version: number;
  quantityAtomic: number;
}

function isArchived(record: { archivedAt?: Date }): boolean {
  return record.archivedAt !== undefined;
}

function requiredText(value: string, label: string): string {
  const normalized = value.trim();
  if (!normalized) throw new DomainError('VALIDATION_FAILED', `${label}不能为空`);
  return normalized;
}

function stocktakeLineId(stocktakeId: string, stockItemId: string): string {
  return sha256(`stocktake-line\0${stocktakeId}\0${stockItemId}`);
}

function assertExpectedVersion(actual: number, expected: number): void {
  if (actual !== expected) {
    throw new DomainError('STATE_CONFLICT', '数据已被修改，请刷新后重试');
  }
}

function assertRemainingLineCount(stocktake: Stocktake): void {
  if (!Number.isSafeInteger(stocktake.remainingLineCount) || stocktake.remainingLineCount < 0) {
    throw new DomainError('STATE_CONFLICT', '盘点会话待结算行计数异常');
  }
}

function isActiveStockItem(stockItem: StockItem): boolean {
  return (
    !isArchived(stockItem) &&
    Number.isSafeInteger(stockItem.version) &&
    stockItem.version > 0 &&
    Number.isSafeInteger(stockItem.quantityAtomic) &&
    stockItem.quantityAtomic > 0
  );
}

function batches<T>(values: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let start = 0; start < values.length; start += size) {
    result.push(values.slice(start, start + size));
  }
  return result;
}

function locationPath(
  location: StockLocation,
  locationsById: ReadonlyMap<string, StockLocation>
): string {
  const names: string[] = [];
  const visited = new Set<string>();
  let current: StockLocation | undefined = location;
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    names.unshift(current.name);
    current = current.parentId ? locationsById.get(current.parentId) : undefined;
  }
  return names.join(' / ');
}

export class StocktakeService {
  private readonly authorization: CoreAuthorization;
  private readonly stock: CoreStockService;

  constructor(private readonly repository: CoreInventoryRepository) {
    this.authorization = new CoreAuthorization(repository);
    this.stock = new CoreStockService(repository);
  }

  async open(actor: Actor, input: OpenStocktakeInput): Promise<Stocktake> {
    const currentActor = await this.authorization.requireActor(actor, 'stockItem', 'change');
    const scopeLocationId = input.scopeLocationId?.trim() || undefined;
    const id = randomUUID();
    const preparing = await this.repository.runTransaction(async (transaction) => {
      if (scopeLocationId) {
        const location = await transaction.get('stockLocations', scopeLocationId);
        if (!location || isArchived(location)) {
          throw new DomainError('NOT_FOUND', '盘点地点不存在或已归档');
        }
      }
      const now = new Date();
      const stocktake: Stocktake = {
        id,
        ...(scopeLocationId === undefined ? {} : { scopeLocationId }),
        state: 'preparing',
        openedByUserId: currentActor.userId,
        openedAt: now,
        remainingLineCount: 0,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('stocktakes', stocktake.id, stocktake);
      return stocktake;
    });
    return this.completePreparation(currentActor, preparing.id);
  }

  async resumeOpen(actor: Actor, input: ResumeStocktakeInput): Promise<Stocktake> {
    const currentActor = await this.authorization.requireActor(actor, 'stockItem', 'change');
    return this.completePreparation(currentActor, requiredText(input.stocktakeId, '盘点会话 ID'));
  }

  async createLine(actor: Actor, input: CreateStocktakeLineInput): Promise<StocktakeLine> {
    const currentActor = await this.authorization.requireActor(actor, 'stockItem', 'change');
    const stocktakeId = requiredText(input.stocktakeId, '盘点会话 ID');
    const stockItemId = requiredText(input.stockItemId, '库存实体 ID');
    const id = stocktakeLineId(stocktakeId, stockItemId);
    return this.repository.runTransaction(async (transaction) => {
      const [stocktake, stockItem, existing] = await Promise.all([
        transaction.get('stocktakes', stocktakeId),
        transaction.get('stockItems', stockItemId),
        transaction.get('stocktakeLines', id)
      ]);
      if (!stocktake || stocktake.state !== 'open') {
        throw new DomainError('STATE_CONFLICT', '盘点会话不存在或未处于开放状态');
      }
      if (stocktake.scopeLocationId !== undefined) {
        throw new DomainError('STATE_CONFLICT', '地点范围盘点不能手动增加盘点行');
      }
      assertRemainingLineCount(stocktake);
      if (existing) {
        if (existing.stocktakeId !== stocktakeId || existing.stockItemId !== stockItemId) {
          throw new DomainError('STATE_CONFLICT', '盘点行标识冲突');
        }
        return existing;
      }
      if (!stockItem || !isActiveStockItem(stockItem)) {
        throw new DomainError('NOT_FOUND', '库存实体不存在、已归档或数量异常');
      }
      const now = new Date();
      const line: StocktakeLine = {
        id,
        stocktakeId,
        stockItemId,
        expectedVersion: stockItem.version,
        expectedAtomic: stockItem.quantityAtomic,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      const updatedStocktake: Stocktake = {
        ...stocktake,
        remainingLineCount: stocktake.remainingLineCount + 1,
        version: stocktake.version + 1,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('stocktakeLines', line.id, line);
      await transaction.set('stocktakes', updatedStocktake.id, updatedStocktake);
      return line;
    });
  }

  count(actor: Actor, input: CountStockInput): Promise<CountStockResult> {
    return this.stock.count(actor, input);
  }

  async close(actor: Actor, input: CloseStocktakeInput): Promise<Stocktake> {
    const currentActor = await this.authorization.requireActor(actor, 'stockItem', 'change');
    const stocktakeId = requiredText(input.stocktakeId, '盘点会话 ID');
    return this.repository.runTransaction(async (transaction) => {
      const stocktake = await transaction.get('stocktakes', stocktakeId);
      if (!stocktake || stocktake.state !== 'open') {
        throw new DomainError('STATE_CONFLICT', '盘点会话不存在或未处于开放状态');
      }
      assertExpectedVersion(stocktake.version, input.expectedVersion);
      assertRemainingLineCount(stocktake);
      if (stocktake.remainingLineCount !== 0) {
        throw new DomainError('STATE_CONFLICT', '仍有未结算盘点行，不能关闭盘点');
      }
      const now = new Date();
      const closed: Stocktake = {
        ...stocktake,
        state: 'closed',
        closedAt: now,
        version: stocktake.version + 1,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('stocktakes', closed.id, closed);
      return closed;
    });
  }

  async get(actor: Actor, stocktakeId: string): Promise<StocktakeDetail> {
    await this.authorization.requireActor(actor, 'stockItem', 'view');
    const id = requiredText(stocktakeId, '盘点会话 ID');
    const stocktake = await this.repository.get('stocktakes', id);
    if (!stocktake) throw new DomainError('NOT_FOUND', '盘点会话不存在');
    const [lines, locations] = await Promise.all([
      this.repository.list('stocktakeLines', {
        where: { stocktakeId: id },
        orderBy: [['id', 'asc']]
      }),
      this.repository.list('stockLocations', { orderBy: [['id', 'asc']] })
    ]);
    const stockItems = await Promise.all(
      [...new Set(lines.map((line) => line.stockItemId))].map(
        async (stockItemId) =>
          [stockItemId, await this.repository.get('stockItems', stockItemId)] as const
      )
    );
    const stockItemsById = new Map(stockItems);
    const visibleStockItems = stockItems
      .map(([, stockItem]) => stockItem)
      .filter((stockItem): stockItem is StockItem => stockItem !== null);
    const [parts, statuses] = await Promise.all([
      Promise.all(
        [...new Set(visibleStockItems.map((stockItem) => stockItem.partId))].map(
          async (partId) => [partId, await this.repository.get('parts', partId)] as const
        )
      ),
      Promise.all(
        [...new Set(visibleStockItems.map((stockItem) => stockItem.statusCode))].map(
          async (statusCode) =>
            [statusCode, await this.repository.get('stockStatuses', statusCode)] as const
        )
      )
    ]);
    const partsById = new Map<string, Part | null>(parts);
    const statusesByCode = new Map<string, StockStatus | null>(statuses);
    const locationsById = new Map(locations.map((location) => [location.id, location]));
    const scopeLocation = stocktake.scopeLocationId
      ? locationsById.get(stocktake.scopeLocationId)
      : undefined;

    return {
      stocktake: {
        ...stocktake,
        ...(scopeLocation
          ? {
              scopeLocationName: scopeLocation.name,
              scopeLocationPath: locationPath(scopeLocation, locationsById)
            }
          : {})
      },
      lines: lines.map((line): StocktakeLineReadModel => {
        const stockItem = stockItemsById.get(line.stockItemId) ?? null;
        const part = stockItem ? (partsById.get(stockItem.partId) ?? null) : null;
        const location = stockItem ? locationsById.get(stockItem.locationId) : undefined;
        const status = stockItem ? (statusesByCode.get(stockItem.statusCode) ?? null) : null;
        return {
          ...line,
          ...(part
            ? {
                partName: part.name,
                partIpn: part.ipn,
                partUnit: part.unit,
                ...(part.imageFileId ? { partImageFileId: part.imageFileId } : {}),
                expectedQuantity: serializeQuantity(line.expectedAtomic, part.quantityPrecision),
                ...(line.countedAtomic === undefined
                  ? {}
                  : {
                      countedQuantity: serializeQuantity(line.countedAtomic, part.quantityPrecision)
                    })
              }
            : {}),
          ...(stockItem?.serialNumber || stockItem?.batchCode
            ? { trackingCode: stockItem.serialNumber ?? stockItem.batchCode }
            : {}),
          ...(location
            ? {
                locationName: location.name,
                locationPath: locationPath(location, locationsById)
              }
            : {}),
          ...(status ? { statusName: status.name, statusColor: status.color } : {})
        };
      })
    };
  }

  private async completePreparation(currentActor: Actor, stocktakeId: string): Promise<Stocktake> {
    const initial = await this.repository.get('stocktakes', stocktakeId);
    if (!initial) throw new DomainError('NOT_FOUND', '盘点会话不存在');
    if (initial.state === 'open') return initial;
    if (initial.state !== 'preparing') {
      throw new DomainError('STATE_CONFLICT', '已关闭的盘点会话不能重新开放');
    }

    if (initial.scopeLocationId !== undefined) {
      const stockItems = await this.repository.list('stockItems', {
        where: { locationId: initial.scopeLocationId },
        orderBy: [['id', 'asc']]
      });
      const snapshots = stockItems.filter(isActiveStockItem).map<StockSnapshot>((stockItem) => ({
        id: stockItem.id,
        version: stockItem.version,
        quantityAtomic: stockItem.quantityAtomic
      }));
      for (const batch of batches(snapshots, SNAPSHOT_BATCH_SIZE)) {
        await this.writeMissingSnapshots(currentActor, stocktakeId, batch);
      }
    }

    const lines = await this.repository.list('stocktakeLines', { where: { stocktakeId } });
    const remainingLineCount = lines.filter(
      (line) => line.commandId === undefined && line.countedAtomic === undefined
    ).length;
    return this.repository.runTransaction(async (transaction) => {
      const stocktake = await transaction.get('stocktakes', stocktakeId);
      if (!stocktake) throw new DomainError('NOT_FOUND', '盘点会话不存在');
      if (stocktake.state === 'open') return stocktake;
      if (stocktake.state !== 'preparing') {
        throw new DomainError('STATE_CONFLICT', '已关闭的盘点会话不能重新开放');
      }
      const now = new Date();
      const opened: Stocktake = {
        ...stocktake,
        state: 'open',
        remainingLineCount,
        version: stocktake.version + 1,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('stocktakes', opened.id, opened);
      return opened;
    });
  }

  private async writeMissingSnapshots(
    currentActor: Actor,
    stocktakeId: string,
    snapshots: readonly StockSnapshot[]
  ): Promise<void> {
    await this.repository.runTransaction(async (transaction) => {
      const stocktake = await transaction.get('stocktakes', stocktakeId);
      if (!stocktake || stocktake.state !== 'preparing') {
        throw new DomainError('STATE_CONFLICT', '盘点会话不再处于准备状态');
      }
      for (const snapshot of snapshots) {
        const id = stocktakeLineId(stocktakeId, snapshot.id);
        const existing = await transaction.get('stocktakeLines', id);
        if (existing) {
          if (existing.stocktakeId !== stocktakeId || existing.stockItemId !== snapshot.id) {
            throw new DomainError('STATE_CONFLICT', '盘点行标识冲突');
          }
          continue;
        }
        const now = new Date();
        const line: StocktakeLine = {
          id,
          stocktakeId,
          stockItemId: snapshot.id,
          expectedVersion: snapshot.version,
          expectedAtomic: snapshot.quantityAtomic,
          version: 1,
          createdAt: now,
          createdByUserId: currentActor.userId,
          updatedAt: now,
          updatedByUserId: currentActor.userId
        };
        await transaction.set('stocktakeLines', line.id, line);
      }
    });
  }
}
