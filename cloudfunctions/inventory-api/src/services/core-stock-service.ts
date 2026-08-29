import { randomUUID } from 'node:crypto';
import { CoreAuthorization } from '../auth/core-authorization';
import type {
  Actor,
  IdentityClaim,
  Part,
  StockCommand,
  StockCommandResult,
  StockItem,
  StockLocation,
  StockStatus,
  Stocktake,
  StocktakeLine,
  StockTracking
} from '../domain/core-types';
import { DomainError } from '../domain/errors';
import {
  createIdentityClaimId,
  normalizeIdentityValue,
  sha256,
  stablePayloadHash
} from '../domain/identity';
import { parseQuantityAtomic } from '../domain/quantity';
import { assertStockItemArchivable, assertStockQuantity } from '../domain/stock-rules';
import type {
  CoreInventoryRepository,
  CoreTransaction
} from '../repositories/core-inventory-repository';

export interface ReceiveStockInput {
  requestId: string;
  partId: string;
  locationId: string;
  statusCode: string;
  quantity: string;
  batchCode?: string;
  serialNumber?: string;
  barcode?: string;
  note?: string;
}

export interface ReceiveStockResult {
  commandId: string;
  stockItem: StockItem;
}

export interface ChangeStockInput {
  requestId: string;
  stockItemId: string;
  quantity: string;
  expectedVersion: number;
  note?: string;
}

export interface ChangeStockResult {
  commandId: string;
  stockItem: StockItem;
}

export interface TransferStockInput {
  requestId: string;
  stockItemId: string;
  toLocationId: string;
  quantity: string;
  expectedVersion: number;
  note?: string;
}

export interface TransferStockResult {
  commandId: string;
  stockItem: StockItem;
  createdStockItem?: StockItem;
}

export interface AdjustStockInput {
  requestId: string;
  stockItemId: string;
  quantity: string;
  expectedVersion: number;
  reason: string;
}

export interface MergeStockSource {
  stockItemId: string;
  expectedVersion: number;
}

export interface MergeStockInput {
  requestId: string;
  sourceStockItems: readonly MergeStockSource[];
  toLocationId: string;
  note?: string;
}

export interface MergeStockResult {
  commandId: string;
  stockItem: StockItem;
  archivedStockItemIds: readonly string[];
}

export interface CountStockInput {
  requestId: string;
  stocktakeId: string;
  stocktakeLineId: string;
  quantity: string;
  reason: string;
}

export interface CountStockResult {
  commandId: string;
  stockItem: StockItem;
  stocktake: Stocktake;
  stocktakeLine: StocktakeLine;
}

type StockCountRecord = Part | StockLocation | StockStatus;

function isArchived(record: { archivedAt?: Date }): boolean {
  return record.archivedAt !== undefined;
}

function requiredText(value: string, label: string): string {
  const normalized = value.trim();
  if (!normalized) throw new DomainError('VALIDATION_FAILED', `${label}不能为空`);
  return normalized;
}

function optionalIdentity(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed ? normalizeIdentityValue(trimmed) : undefined;
}

function optionalNote(value: string | undefined): string {
  return value?.trim() ?? '';
}

function trackingId(commandId: string, lineNo: number): string {
  return sha256(`stock-tracking\0${commandId}\0${String(lineNo)}`);
}

function parsePositiveQuantityAtomic(value: string, precision: number): number {
  const quantityAtomic = parseQuantityAtomic(value, precision);
  if (quantityAtomic <= 0) {
    throw new DomainError('VALIDATION_FAILED', '数量必须大于零');
  }
  return quantityAtomic;
}

function normalizeQuantityText(value: string): string {
  if (!/^\d+(?:\.\d+)?$/.test(value)) return value;
  const [wholeText = '', fractionText = ''] = value.split('.');
  const whole = wholeText.replace(/^0+(?=\d)/, '');
  const fraction = fractionText.replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
}

function normalizeMergeSources(value: readonly MergeStockSource[]): readonly MergeStockSource[] {
  if (value.length < 2 || value.length > 20) {
    throw new DomainError('VALIDATION_FAILED', '合并库存必须包含 2 到 20 个来源');
  }
  const sources = value
    .map((source) => ({
      stockItemId: requiredText(source.stockItemId, '来源库存实体 ID'),
      expectedVersion: source.expectedVersion
    }))
    .sort((left, right) =>
      left.stockItemId < right.stockItemId ? -1 : left.stockItemId > right.stockItemId ? 1 : 0
    );
  for (const [index, source] of sources.entries()) {
    if (!Number.isSafeInteger(source.expectedVersion) || source.expectedVersion < 1) {
      throw new DomainError('VALIDATION_FAILED', '来源库存实体版本无效');
    }
    const previous = index === 0 ? undefined : sources[index - 1];
    if (previous && previous.stockItemId === source.stockItemId) {
      throw new DomainError('VALIDATION_FAILED', '合并来源不能重复');
    }
  }
  return sources;
}

function activeStockCount<T extends StockCountRecord>(
  record: T,
  delta: number,
  actorUserId: string,
  now: Date
): T {
  if (!Number.isSafeInteger(record.activeStockItemCount) || record.activeStockItemCount < 0) {
    throw new DomainError('STATE_CONFLICT', '活动库存计数异常');
  }
  const nextCount = record.activeStockItemCount + delta;
  if (!Number.isSafeInteger(nextCount) || nextCount < 0) {
    throw new DomainError('STATE_CONFLICT', '活动库存计数不一致');
  }
  return {
    ...record,
    activeStockItemCount: nextCount,
    version: record.version + 1,
    updatedAt: now,
    updatedByUserId: actorUserId
  };
}

export class CoreStockService {
  private readonly authorization: CoreAuthorization;

  constructor(private readonly repository: CoreInventoryRepository) {
    this.authorization = new CoreAuthorization(repository);
  }

  async receive(actor: Actor, input: ReceiveStockInput): Promise<ReceiveStockResult> {
    const currentActor = await this.authorization.requireActor(actor, 'stockItem', 'add');
    const requestId = requiredText(input.requestId, '请求 ID');
    const partId = requiredText(input.partId, '物料 ID');
    const locationId = requiredText(input.locationId, '库位 ID');
    const statusCode = requiredText(input.statusCode, '库存状态代码').toLowerCase();
    const quantityText = normalizeQuantityText(requiredText(input.quantity, '数量'));
    const batchCode = optionalIdentity(input.batchCode);
    const serialNumber = optionalIdentity(input.serialNumber);
    const barcode = optionalIdentity(input.barcode);
    const note = optionalNote(input.note);
    const payloadHash = stablePayloadHash({
      kind: 'receive',
      partId,
      locationId,
      statusCode,
      quantity: quantityText,
      ...(batchCode === undefined ? {} : { batchCode }),
      ...(serialNumber === undefined ? {} : { serialNumber }),
      ...(barcode === undefined ? {} : { barcode }),
      note
    });

    return this.repository.runTransaction(async (transaction) => {
      const existingCommand = await transaction.get('stockCommands', requestId);
      if (existingCommand) {
        if (existingCommand.payloadHash !== payloadHash) {
          throw new DomainError('STATE_CONFLICT', '请求 ID 已被不同载荷使用');
        }
        return existingCommand.result as unknown as ReceiveStockResult;
      }

      const [part, location, status] = await Promise.all([
        transaction.get('parts', partId),
        transaction.get('stockLocations', locationId),
        transaction.get('stockStatuses', statusCode)
      ]);
      this.assertUsablePart(part);
      this.assertUsableLocation(location);
      this.assertUsableStatus(status);
      const quantityAtomic = parsePositiveQuantityAtomic(quantityText, part.quantityPrecision);
      assertStockQuantity({
        trackingMode: part.trackingMode,
        quantityAtomic,
        precision: part.quantityPrecision,
        ...(batchCode === undefined ? {} : { batchCode }),
        ...(serialNumber === undefined ? {} : { serialNumber })
      });

      const now = new Date();
      const stockItem: StockItem = {
        id: randomUUID(),
        partId: part.id,
        locationId: location.id,
        statusCode: status.code,
        quantityAtomic,
        ...(batchCode === undefined ? {} : { batchCode }),
        ...(serialNumber === undefined ? {} : { serialNumber }),
        ...(barcode === undefined ? {} : { barcode }),
        note,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await this.declareOptionalBarcode(transaction, stockItem, currentActor.userId, now);
      await this.declareSerialNumber(transaction, part, stockItem, currentActor.userId, now);
      await transaction.set('stockItems', stockItem.id, stockItem);
      await transaction.set('parts', part.id, activeStockCount(part, 1, currentActor.userId, now));
      await transaction.set(
        'stockLocations',
        location.id,
        activeStockCount(location, 1, currentActor.userId, now)
      );
      await transaction.set(
        'stockStatuses',
        status.id,
        activeStockCount(status, 1, currentActor.userId, now)
      );

      const tracking: StockTracking = {
        id: trackingId(requestId, 0),
        commandId: requestId,
        lineNo: 0,
        stockItemId: stockItem.id,
        partId: part.id,
        kind: 'receive',
        deltaAtomic: quantityAtomic,
        beforeAtomic: 0,
        afterAtomic: quantityAtomic,
        toLocationId: location.id,
        note,
        actorUserId: currentActor.userId,
        occurredAt: now,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      const result: ReceiveStockResult = { commandId: requestId, stockItem };
      const command: StockCommand = {
        id: requestId,
        kind: 'receive',
        payloadHash,
        actorUserId: currentActor.userId,
        result: result as unknown as StockCommandResult,
        occurredAt: now,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('stockTracking', tracking.id, tracking);
      await transaction.set('stockCommands', command.id, command);
      return result;
    });
  }

  async add(actor: Actor, input: ChangeStockInput): Promise<ChangeStockResult> {
    const currentActor = await this.authorization.requireActor(actor, 'stockItem', 'change');
    const requestId = requiredText(input.requestId, '请求 ID');
    const stockItemId = requiredText(input.stockItemId, '库存实体 ID');
    const quantityText = normalizeQuantityText(requiredText(input.quantity, '数量'));
    const note = optionalNote(input.note);
    const payloadHash = stablePayloadHash({
      kind: 'add',
      stockItemId,
      quantity: quantityText,
      expectedVersion: input.expectedVersion,
      note
    });
    return this.repository.runTransaction(async (transaction) => {
      const existingCommand = await transaction.get('stockCommands', requestId);
      if (existingCommand) {
        if (existingCommand.payloadHash !== payloadHash) {
          throw new DomainError('STATE_CONFLICT', '请求 ID 已被不同载荷使用');
        }
        return existingCommand.result as unknown as ChangeStockResult;
      }
      const stockItem = await transaction.get('stockItems', stockItemId);
      if (!stockItem || isArchived(stockItem)) {
        throw new DomainError('NOT_FOUND', '库存实体不存在或已归档');
      }
      this.assertExpectedVersion(stockItem.version, input.expectedVersion);
      const [part, location, status] = await Promise.all([
        transaction.get('parts', stockItem.partId),
        transaction.get('stockLocations', stockItem.locationId),
        transaction.get('stockStatuses', stockItem.statusCode)
      ]);
      this.assertUsablePart(part);
      this.assertUsableLocation(location);
      this.assertUsableStatus(status);
      const deltaAtomic = parsePositiveQuantityAtomic(quantityText, part.quantityPrecision);
      const quantityAtomic = stockItem.quantityAtomic + deltaAtomic;
      if (!Number.isSafeInteger(stockItem.quantityAtomic) || stockItem.quantityAtomic <= 0) {
        throw new DomainError('STATE_CONFLICT', '库存实体数量异常');
      }
      if (!Number.isSafeInteger(quantityAtomic) || quantityAtomic <= 0) {
        throw new DomainError('VALIDATION_FAILED', '库存数量超过安全整数范围');
      }
      assertStockQuantity({
        trackingMode: part.trackingMode,
        quantityAtomic,
        precision: part.quantityPrecision,
        ...(stockItem.batchCode === undefined ? {} : { batchCode: stockItem.batchCode }),
        ...(stockItem.serialNumber === undefined ? {} : { serialNumber: stockItem.serialNumber })
      });

      const now = new Date();
      const updatedStockItem: StockItem = {
        ...stockItem,
        quantityAtomic,
        version: stockItem.version + 1,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      const tracking: StockTracking = {
        id: trackingId(requestId, 0),
        commandId: requestId,
        lineNo: 0,
        stockItemId: stockItem.id,
        partId: part.id,
        kind: 'add',
        deltaAtomic,
        beforeAtomic: stockItem.quantityAtomic,
        afterAtomic: quantityAtomic,
        toLocationId: location.id,
        note,
        actorUserId: currentActor.userId,
        occurredAt: now,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      const result: ChangeStockResult = { commandId: requestId, stockItem: updatedStockItem };
      const command: StockCommand = {
        id: requestId,
        kind: 'add',
        payloadHash,
        actorUserId: currentActor.userId,
        result: result as unknown as StockCommandResult,
        occurredAt: now,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('stockItems', updatedStockItem.id, updatedStockItem);
      await transaction.set('stockTracking', tracking.id, tracking);
      await transaction.set('stockCommands', command.id, command);
      return result;
    });
  }

  async remove(actor: Actor, input: ChangeStockInput): Promise<ChangeStockResult> {
    const currentActor = await this.authorization.requireActor(actor, 'stockItem', 'change');
    const requestId = requiredText(input.requestId, '请求 ID');
    const stockItemId = requiredText(input.stockItemId, '库存实体 ID');
    const quantityText = normalizeQuantityText(requiredText(input.quantity, '数量'));
    const note = optionalNote(input.note);
    const payloadHash = stablePayloadHash({
      kind: 'remove',
      stockItemId,
      quantity: quantityText,
      expectedVersion: input.expectedVersion,
      note
    });
    return this.repository.runTransaction(async (transaction) => {
      const existingCommand = await transaction.get('stockCommands', requestId);
      if (existingCommand) {
        if (existingCommand.payloadHash !== payloadHash) {
          throw new DomainError('STATE_CONFLICT', '请求 ID 已被不同载荷使用');
        }
        return existingCommand.result as unknown as ChangeStockResult;
      }
      const stockItem = await transaction.get('stockItems', stockItemId);
      if (!stockItem || isArchived(stockItem)) {
        throw new DomainError('NOT_FOUND', '库存实体不存在或已归档');
      }
      this.assertExpectedVersion(stockItem.version, input.expectedVersion);
      const [part, location, status] = await Promise.all([
        transaction.get('parts', stockItem.partId),
        transaction.get('stockLocations', stockItem.locationId),
        transaction.get('stockStatuses', stockItem.statusCode)
      ]);
      this.assertUsablePart(part);
      this.assertUsableLocation(location);
      this.assertUsableStatus(status);
      if (!Number.isSafeInteger(stockItem.quantityAtomic) || stockItem.quantityAtomic <= 0) {
        throw new DomainError('STATE_CONFLICT', '库存实体数量异常');
      }
      const deltaAtomic = parsePositiveQuantityAtomic(quantityText, part.quantityPrecision);
      if (deltaAtomic > stockItem.quantityAtomic) {
        throw new DomainError('STOCK_INSUFFICIENT', '库存数量不足');
      }
      const quantityAtomic = stockItem.quantityAtomic - deltaAtomic;
      if (quantityAtomic > 0) {
        assertStockQuantity({
          trackingMode: part.trackingMode,
          quantityAtomic,
          precision: part.quantityPrecision,
          ...(stockItem.batchCode === undefined ? {} : { batchCode: stockItem.batchCode }),
          ...(stockItem.serialNumber === undefined ? {} : { serialNumber: stockItem.serialNumber })
        });
      } else {
        assertStockItemArchivable(quantityAtomic);
      }

      const now = new Date();
      const updatedStockItem: StockItem =
        quantityAtomic === 0
          ? {
              ...stockItem,
              quantityAtomic: 0,
              archivedAt: now,
              archivedByUserId: currentActor.userId,
              archiveReason: note || '库存数量归零',
              version: stockItem.version + 1,
              updatedAt: now,
              updatedByUserId: currentActor.userId
            }
          : {
              ...stockItem,
              quantityAtomic,
              version: stockItem.version + 1,
              updatedAt: now,
              updatedByUserId: currentActor.userId
            };
      const tracking: StockTracking = {
        id: trackingId(requestId, 0),
        commandId: requestId,
        lineNo: 0,
        stockItemId: stockItem.id,
        partId: part.id,
        kind: 'remove',
        deltaAtomic: -deltaAtomic,
        beforeAtomic: stockItem.quantityAtomic,
        afterAtomic: quantityAtomic,
        fromLocationId: location.id,
        note,
        actorUserId: currentActor.userId,
        occurredAt: now,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      const result: ChangeStockResult = { commandId: requestId, stockItem: updatedStockItem };
      const command: StockCommand = {
        id: requestId,
        kind: 'remove',
        payloadHash,
        actorUserId: currentActor.userId,
        result: result as unknown as StockCommandResult,
        occurredAt: now,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('stockItems', updatedStockItem.id, updatedStockItem);
      if (quantityAtomic === 0) {
        await transaction.set(
          'parts',
          part.id,
          activeStockCount(part, -1, currentActor.userId, now)
        );
        await transaction.set(
          'stockLocations',
          location.id,
          activeStockCount(location, -1, currentActor.userId, now)
        );
        await transaction.set(
          'stockStatuses',
          status.id,
          activeStockCount(status, -1, currentActor.userId, now)
        );
      }
      await transaction.set('stockTracking', tracking.id, tracking);
      await transaction.set('stockCommands', command.id, command);
      return result;
    });
  }

  async transfer(actor: Actor, input: TransferStockInput): Promise<TransferStockResult> {
    const currentActor = await this.authorization.requireActor(actor, 'stockItem', 'change');
    const requestId = requiredText(input.requestId, '请求 ID');
    const stockItemId = requiredText(input.stockItemId, '库存实体 ID');
    const toLocationId = requiredText(input.toLocationId, '目标库位 ID');
    const quantityText = normalizeQuantityText(requiredText(input.quantity, '数量'));
    const note = optionalNote(input.note);
    const payloadHash = stablePayloadHash({
      kind: 'transfer',
      stockItemId,
      toLocationId,
      quantity: quantityText,
      expectedVersion: input.expectedVersion,
      note
    });
    return this.repository.runTransaction(async (transaction) => {
      const existingCommand = await transaction.get('stockCommands', requestId);
      if (existingCommand) {
        if (existingCommand.payloadHash !== payloadHash) {
          throw new DomainError('STATE_CONFLICT', '请求 ID 已被不同载荷使用');
        }
        return existingCommand.result as unknown as TransferStockResult;
      }
      const stockItem = await transaction.get('stockItems', stockItemId);
      if (!stockItem || isArchived(stockItem)) {
        throw new DomainError('NOT_FOUND', '库存实体不存在或已归档');
      }
      this.assertExpectedVersion(stockItem.version, input.expectedVersion);
      if (stockItem.locationId === toLocationId) {
        throw new DomainError('STATE_CONFLICT', '调拨目标必须与来源库位不同');
      }
      const [part, sourceLocation, targetLocation, status] = await Promise.all([
        transaction.get('parts', stockItem.partId),
        transaction.get('stockLocations', stockItem.locationId),
        transaction.get('stockLocations', toLocationId),
        transaction.get('stockStatuses', stockItem.statusCode)
      ]);
      this.assertUsablePart(part);
      this.assertUsableLocation(sourceLocation);
      this.assertUsableLocation(targetLocation);
      this.assertUsableStatus(status);
      if (!Number.isSafeInteger(stockItem.quantityAtomic) || stockItem.quantityAtomic <= 0) {
        throw new DomainError('STATE_CONFLICT', '库存实体数量异常');
      }
      const transferAtomic = parsePositiveQuantityAtomic(quantityText, part.quantityPrecision);
      if (transferAtomic > stockItem.quantityAtomic) {
        throw new DomainError('STOCK_INSUFFICIENT', '库存数量不足');
      }
      const isFullTransfer = transferAtomic === stockItem.quantityAtomic;
      if (!isFullTransfer) {
        const remainingAtomic = stockItem.quantityAtomic - transferAtomic;
        assertStockQuantity({
          trackingMode: part.trackingMode,
          quantityAtomic: remainingAtomic,
          precision: part.quantityPrecision,
          ...(stockItem.batchCode === undefined ? {} : { batchCode: stockItem.batchCode }),
          ...(stockItem.serialNumber === undefined ? {} : { serialNumber: stockItem.serialNumber })
        });
        assertStockQuantity({
          trackingMode: part.trackingMode,
          quantityAtomic: transferAtomic,
          precision: part.quantityPrecision,
          ...(stockItem.batchCode === undefined ? {} : { batchCode: stockItem.batchCode }),
          ...(stockItem.serialNumber === undefined ? {} : { serialNumber: stockItem.serialNumber })
        });
      }

      const now = new Date();
      if (isFullTransfer) {
        const moved: StockItem = {
          ...stockItem,
          locationId: targetLocation.id,
          version: stockItem.version + 1,
          updatedAt: now,
          updatedByUserId: currentActor.userId
        };
        const tracking: StockTracking = {
          id: trackingId(requestId, 0),
          commandId: requestId,
          lineNo: 0,
          stockItemId: stockItem.id,
          partId: part.id,
          kind: 'transfer',
          deltaAtomic: 0,
          beforeAtomic: stockItem.quantityAtomic,
          afterAtomic: stockItem.quantityAtomic,
          fromLocationId: sourceLocation.id,
          toLocationId: targetLocation.id,
          note,
          actorUserId: currentActor.userId,
          occurredAt: now,
          version: 1,
          createdAt: now,
          createdByUserId: currentActor.userId,
          updatedAt: now,
          updatedByUserId: currentActor.userId
        };
        const result: TransferStockResult = { commandId: requestId, stockItem: moved };
        await transaction.set('stockItems', moved.id, moved);
        await transaction.set(
          'stockLocations',
          sourceLocation.id,
          activeStockCount(sourceLocation, -1, currentActor.userId, now)
        );
        await transaction.set(
          'stockLocations',
          targetLocation.id,
          activeStockCount(targetLocation, 1, currentActor.userId, now)
        );
        await transaction.set('stockTracking', tracking.id, tracking);
        await transaction.set(
          'stockCommands',
          requestId,
          this.commandRecord('transfer', requestId, payloadHash, currentActor.userId, result, now)
        );
        return result;
      }

      const remainingAtomic = stockItem.quantityAtomic - transferAtomic;
      const source: StockItem = {
        ...stockItem,
        quantityAtomic: remainingAtomic,
        version: stockItem.version + 1,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      const created: StockItem = {
        id: randomUUID(),
        partId: part.id,
        locationId: targetLocation.id,
        statusCode: status.code,
        quantityAtomic: transferAtomic,
        ...(stockItem.batchCode === undefined ? {} : { batchCode: stockItem.batchCode }),
        ...(stockItem.serialNumber === undefined ? {} : { serialNumber: stockItem.serialNumber }),
        note: note || stockItem.note,
        sourceStockItemId: stockItem.id,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      const sourceTracking: StockTracking = {
        id: trackingId(requestId, 0),
        commandId: requestId,
        lineNo: 0,
        stockItemId: source.id,
        partId: part.id,
        kind: 'transfer',
        deltaAtomic: -transferAtomic,
        beforeAtomic: stockItem.quantityAtomic,
        afterAtomic: remainingAtomic,
        fromLocationId: sourceLocation.id,
        toLocationId: targetLocation.id,
        note,
        actorUserId: currentActor.userId,
        occurredAt: now,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      const targetTracking: StockTracking = {
        id: trackingId(requestId, 1),
        commandId: requestId,
        lineNo: 1,
        stockItemId: created.id,
        partId: part.id,
        kind: 'transfer',
        deltaAtomic: transferAtomic,
        beforeAtomic: 0,
        afterAtomic: transferAtomic,
        fromLocationId: sourceLocation.id,
        toLocationId: targetLocation.id,
        note,
        actorUserId: currentActor.userId,
        occurredAt: now,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      const result: TransferStockResult = {
        commandId: requestId,
        stockItem: source,
        createdStockItem: created
      };
      await transaction.set('stockItems', source.id, source);
      await transaction.set('stockItems', created.id, created);
      await transaction.set('parts', part.id, activeStockCount(part, 1, currentActor.userId, now));
      await transaction.set(
        'stockLocations',
        targetLocation.id,
        activeStockCount(targetLocation, 1, currentActor.userId, now)
      );
      await transaction.set(
        'stockStatuses',
        status.id,
        activeStockCount(status, 1, currentActor.userId, now)
      );
      await transaction.set('stockTracking', sourceTracking.id, sourceTracking);
      await transaction.set('stockTracking', targetTracking.id, targetTracking);
      await transaction.set(
        'stockCommands',
        requestId,
        this.commandRecord('transfer', requestId, payloadHash, currentActor.userId, result, now)
      );
      return result;
    });
  }

  async merge(actor: Actor, input: MergeStockInput): Promise<MergeStockResult> {
    const currentActor = await this.authorization.requireActor(actor, 'stockItem', 'change');
    const requestId = requiredText(input.requestId, '请求 ID');
    const sourceStockItems = normalizeMergeSources(input.sourceStockItems);
    const toLocationId = requiredText(input.toLocationId, '目标库位 ID');
    const note = optionalNote(input.note);
    const payloadHash = stablePayloadHash({
      kind: 'merge',
      sourceStockItems,
      toLocationId,
      note
    });

    return this.repository.runTransaction(async (transaction) => {
      const existingCommand = await transaction.get('stockCommands', requestId);
      if (existingCommand) {
        if (existingCommand.payloadHash !== payloadHash) {
          throw new DomainError('STATE_CONFLICT', '请求 ID 已被不同载荷使用');
        }
        return existingCommand.result as unknown as MergeStockResult;
      }

      const sources = await Promise.all(
        sourceStockItems.map(async (source) => {
          const stockItem = await transaction.get('stockItems', source.stockItemId);
          if (!stockItem || isArchived(stockItem)) {
            throw new DomainError('NOT_FOUND', '来源库存实体不存在或已归档');
          }
          this.assertExpectedVersion(stockItem.version, source.expectedVersion);
          return stockItem;
        })
      );
      const firstSource = sources[0];
      if (!firstSource) {
        throw new DomainError('STATE_CONFLICT', '合并来源不存在');
      }
      const [part, status] = await Promise.all([
        transaction.get('parts', firstSource.partId),
        transaction.get('stockStatuses', firstSource.statusCode)
      ]);
      this.assertUsablePart(part);
      this.assertUsableStatus(status);
      if (part.trackingMode === 'serial') {
        throw new DomainError('TRACKING_RULE_VIOLATION', '序列号追踪库存不能合并');
      }

      const locationIds = [
        ...new Set([...sources.map((source) => source.locationId), toLocationId])
      ];
      const locations = await Promise.all(
        locationIds.map(
          async (locationId) =>
            [locationId, await transaction.get('stockLocations', locationId)] as const
        )
      );
      const locationsById = new Map(locations);
      const targetLocation = locationsById.get(toLocationId) ?? null;
      this.assertUsableLocation(targetLocation);
      for (const source of sources) {
        const sourceLocation = locationsById.get(source.locationId) ?? null;
        this.assertUsableLocation(sourceLocation);
        if (source.partId !== part.id || source.statusCode !== status.code) {
          throw new DomainError('STATE_CONFLICT', '合并来源必须属于同一物料和库存状态');
        }
        assertStockQuantity({
          trackingMode: part.trackingMode,
          quantityAtomic: source.quantityAtomic,
          precision: part.quantityPrecision,
          ...(source.batchCode === undefined ? {} : { batchCode: source.batchCode }),
          ...(source.serialNumber === undefined ? {} : { serialNumber: source.serialNumber })
        });
      }

      const batchCode = firstSource.batchCode;
      if (
        part.trackingMode === 'batch' &&
        sources.some((source) => source.batchCode !== batchCode)
      ) {
        throw new DomainError('TRACKING_RULE_VIOLATION', '批次追踪库存只能合并相同批次号');
      }
      const quantityAtomic = sources.reduce((total, source) => total + source.quantityAtomic, 0);
      if (!Number.isSafeInteger(quantityAtomic) || quantityAtomic <= 0) {
        throw new DomainError('VALIDATION_FAILED', '合并后库存数量超过安全整数范围');
      }
      assertStockQuantity({
        trackingMode: part.trackingMode,
        quantityAtomic,
        precision: part.quantityPrecision,
        ...(batchCode === undefined ? {} : { batchCode })
      });

      const now = new Date();
      const sourceIds = sources.map((source) => source.id);
      const mergedStockItem: StockItem = {
        id: randomUUID(),
        partId: part.id,
        locationId: targetLocation.id,
        statusCode: status.code,
        quantityAtomic,
        ...(batchCode === undefined ? {} : { batchCode }),
        note,
        mergedFromStockItemIds: sourceIds,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      const archivedSources = sources.map<StockItem>((source) => ({
        ...source,
        quantityAtomic: 0,
        archivedAt: now,
        archivedByUserId: currentActor.userId,
        archiveReason: note || '库存合并',
        version: source.version + 1,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      }));
      const locationDeltas = new Map<string, number>();
      for (const source of sources) {
        locationDeltas.set(source.locationId, (locationDeltas.get(source.locationId) ?? 0) - 1);
      }
      locationDeltas.set(toLocationId, (locationDeltas.get(toLocationId) ?? 0) + 1);

      for (const source of archivedSources) {
        assertStockItemArchivable(source.quantityAtomic);
        await transaction.set('stockItems', source.id, source);
      }
      await transaction.set('stockItems', mergedStockItem.id, mergedStockItem);
      await transaction.set(
        'parts',
        part.id,
        activeStockCount(part, 1 - sources.length, currentActor.userId, now)
      );
      await transaction.set(
        'stockStatuses',
        status.id,
        activeStockCount(status, 1 - sources.length, currentActor.userId, now)
      );
      for (const [locationId, delta] of locationDeltas) {
        if (delta === 0) continue;
        const location = locationsById.get(locationId) ?? null;
        this.assertUsableLocation(location);
        await transaction.set(
          'stockLocations',
          location.id,
          activeStockCount(location, delta, currentActor.userId, now)
        );
      }

      const sourceTracking = sources.map<StockTracking>((source, lineNo) => ({
        id: trackingId(requestId, lineNo),
        commandId: requestId,
        lineNo,
        stockItemId: source.id,
        partId: part.id,
        kind: 'merge',
        deltaAtomic: -source.quantityAtomic,
        beforeAtomic: source.quantityAtomic,
        afterAtomic: 0,
        fromLocationId: source.locationId,
        toLocationId: targetLocation.id,
        note,
        actorUserId: currentActor.userId,
        occurredAt: now,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      }));
      const targetTracking: StockTracking = {
        id: trackingId(requestId, sourceTracking.length),
        commandId: requestId,
        lineNo: sourceTracking.length,
        stockItemId: mergedStockItem.id,
        partId: part.id,
        kind: 'merge',
        deltaAtomic: quantityAtomic,
        beforeAtomic: 0,
        afterAtomic: quantityAtomic,
        toLocationId: targetLocation.id,
        note,
        actorUserId: currentActor.userId,
        occurredAt: now,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      const result: MergeStockResult = {
        commandId: requestId,
        stockItem: mergedStockItem,
        archivedStockItemIds: sourceIds
      };
      for (const tracking of [...sourceTracking, targetTracking]) {
        await transaction.set('stockTracking', tracking.id, tracking);
      }
      await transaction.set(
        'stockCommands',
        requestId,
        this.commandRecord('merge', requestId, payloadHash, currentActor.userId, result, now)
      );
      return result;
    });
  }

  async adjust(actor: Actor, input: AdjustStockInput): Promise<ChangeStockResult> {
    const currentActor = await this.authorization.requireActor(actor, 'stockItem', 'change');
    const requestId = requiredText(input.requestId, '请求 ID');
    const stockItemId = requiredText(input.stockItemId, '库存实体 ID');
    const quantityText = normalizeQuantityText(requiredText(input.quantity, '数量'));
    const reason = requiredText(input.reason, '调整原因');
    const payloadHash = stablePayloadHash({
      kind: 'adjust',
      stockItemId,
      quantity: quantityText,
      expectedVersion: input.expectedVersion,
      reason
    });
    return this.repository.runTransaction(async (transaction) => {
      const existingCommand = await transaction.get('stockCommands', requestId);
      if (existingCommand) {
        if (existingCommand.payloadHash !== payloadHash) {
          throw new DomainError('STATE_CONFLICT', '请求 ID 已被不同载荷使用');
        }
        return existingCommand.result as unknown as ChangeStockResult;
      }
      const stockItem = await transaction.get('stockItems', stockItemId);
      if (!stockItem || isArchived(stockItem)) {
        throw new DomainError('NOT_FOUND', '库存实体不存在或已归档');
      }
      this.assertExpectedVersion(stockItem.version, input.expectedVersion);
      const [part, location, status] = await Promise.all([
        transaction.get('parts', stockItem.partId),
        transaction.get('stockLocations', stockItem.locationId),
        transaction.get('stockStatuses', stockItem.statusCode)
      ]);
      this.assertUsablePart(part);
      this.assertUsableLocation(location);
      this.assertUsableStatus(status);
      if (!Number.isSafeInteger(stockItem.quantityAtomic) || stockItem.quantityAtomic <= 0) {
        throw new DomainError('STATE_CONFLICT', '库存实体数量异常');
      }
      const quantityAtomic = parseQuantityAtomic(quantityText, part.quantityPrecision);
      if (quantityAtomic > 0) {
        assertStockQuantity({
          trackingMode: part.trackingMode,
          quantityAtomic,
          precision: part.quantityPrecision,
          ...(stockItem.batchCode === undefined ? {} : { batchCode: stockItem.batchCode }),
          ...(stockItem.serialNumber === undefined ? {} : { serialNumber: stockItem.serialNumber })
        });
      } else {
        assertStockItemArchivable(quantityAtomic);
      }
      const now = new Date();
      const updatedStockItem: StockItem =
        quantityAtomic === 0
          ? {
              ...stockItem,
              quantityAtomic: 0,
              archivedAt: now,
              archivedByUserId: currentActor.userId,
              archiveReason: reason,
              version: stockItem.version + 1,
              updatedAt: now,
              updatedByUserId: currentActor.userId
            }
          : {
              ...stockItem,
              quantityAtomic,
              version: stockItem.version + 1,
              updatedAt: now,
              updatedByUserId: currentActor.userId
            };
      const tracking: StockTracking = {
        id: trackingId(requestId, 0),
        commandId: requestId,
        lineNo: 0,
        stockItemId: stockItem.id,
        partId: part.id,
        kind: 'adjust',
        deltaAtomic: quantityAtomic - stockItem.quantityAtomic,
        beforeAtomic: stockItem.quantityAtomic,
        afterAtomic: quantityAtomic,
        note: reason,
        actorUserId: currentActor.userId,
        occurredAt: now,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      const result: ChangeStockResult = { commandId: requestId, stockItem: updatedStockItem };
      await transaction.set('stockItems', updatedStockItem.id, updatedStockItem);
      if (quantityAtomic === 0) {
        await transaction.set(
          'parts',
          part.id,
          activeStockCount(part, -1, currentActor.userId, now)
        );
        await transaction.set(
          'stockLocations',
          location.id,
          activeStockCount(location, -1, currentActor.userId, now)
        );
        await transaction.set(
          'stockStatuses',
          status.id,
          activeStockCount(status, -1, currentActor.userId, now)
        );
      }
      await transaction.set('stockTracking', tracking.id, tracking);
      await transaction.set(
        'stockCommands',
        requestId,
        this.commandRecord('adjust', requestId, payloadHash, currentActor.userId, result, now)
      );
      return result;
    });
  }

  async count(actor: Actor, input: CountStockInput): Promise<CountStockResult> {
    const currentActor = await this.authorization.requireActor(actor, 'stockItem', 'change');
    const requestId = requiredText(input.requestId, '请求 ID');
    const stocktakeId = requiredText(input.stocktakeId, '盘点会话 ID');
    const stocktakeLineId = requiredText(input.stocktakeLineId, '盘点行 ID');
    const quantityText = normalizeQuantityText(requiredText(input.quantity, '数量'));
    const reason = requiredText(input.reason, '盘点说明');
    const payloadHash = stablePayloadHash({
      kind: 'count',
      stocktakeId,
      stocktakeLineId,
      quantity: quantityText,
      reason
    });

    return this.repository.runTransaction(async (transaction) => {
      const existingCommand = await transaction.get('stockCommands', requestId);
      if (existingCommand) {
        if (existingCommand.payloadHash !== payloadHash) {
          throw new DomainError('STATE_CONFLICT', '请求 ID 已被不同载荷使用');
        }
        return existingCommand.result as unknown as CountStockResult;
      }

      const [stocktake, stocktakeLine] = await Promise.all([
        transaction.get('stocktakes', stocktakeId),
        transaction.get('stocktakeLines', stocktakeLineId)
      ]);
      if (!stocktake || stocktake.state !== 'open') {
        throw new DomainError('STATE_CONFLICT', '盘点会话不存在或未处于开放状态');
      }
      if (!stocktakeLine || stocktakeLine.stocktakeId !== stocktake.id) {
        throw new DomainError('STATE_CONFLICT', '盘点行不属于指定盘点会话');
      }
      if (stocktakeLine.commandId !== undefined || stocktakeLine.countedAtomic !== undefined) {
        throw new DomainError('STATE_CONFLICT', '盘点行已结算');
      }
      if (
        !Number.isSafeInteger(stocktake.remainingLineCount) ||
        stocktake.remainingLineCount <= 0 ||
        !Number.isSafeInteger(stocktakeLine.expectedVersion) ||
        stocktakeLine.expectedVersion < 1 ||
        !Number.isSafeInteger(stocktakeLine.expectedAtomic) ||
        stocktakeLine.expectedAtomic < 0
      ) {
        throw new DomainError('STATE_CONFLICT', '盘点会话或盘点行状态异常');
      }

      const stockItem = await transaction.get('stockItems', stocktakeLine.stockItemId);
      if (!stockItem) {
        throw new DomainError('NOT_FOUND', '盘点库存实体不存在');
      }
      if (!Number.isSafeInteger(stockItem.quantityAtomic) || stockItem.quantityAtomic < 0) {
        throw new DomainError('STATE_CONFLICT', '库存实体数量异常');
      }
      if (
        stockItem.version !== stocktakeLine.expectedVersion ||
        stockItem.quantityAtomic !== stocktakeLine.expectedAtomic
      ) {
        throw new DomainError('STATE_CONFLICT', '库存已在盘点快照后更新，请刷新盘点行');
      }
      const part = await transaction.get('parts', stockItem.partId);
      if (!part) {
        throw new DomainError('NOT_FOUND', '盘点库存实体所属物料不存在');
      }
      const countedAtomic = parseQuantityAtomic(quantityText, part.quantityPrecision);
      const now = new Date();
      let updatedStockItem: StockItem;

      if (isArchived(stockItem)) {
        if (stockItem.quantityAtomic !== 0 || countedAtomic !== 0) {
          throw new DomainError('ARCHIVE_CONFLICT', '已归档库存实体只能以零数量完成盘点');
        }
        updatedStockItem = stockItem;
      } else {
        this.assertUsablePart(part);
        const [location, status] = await Promise.all([
          transaction.get('stockLocations', stockItem.locationId),
          transaction.get('stockStatuses', stockItem.statusCode)
        ]);
        this.assertUsableLocation(location);
        this.assertUsableStatus(status);
        if (stockItem.quantityAtomic <= 0) {
          throw new DomainError('STATE_CONFLICT', '活动库存实体数量异常');
        }
        if (countedAtomic > 0) {
          assertStockQuantity({
            trackingMode: part.trackingMode,
            quantityAtomic: countedAtomic,
            precision: part.quantityPrecision,
            ...(stockItem.batchCode === undefined ? {} : { batchCode: stockItem.batchCode }),
            ...(stockItem.serialNumber === undefined
              ? {}
              : { serialNumber: stockItem.serialNumber })
          });
          updatedStockItem = {
            ...stockItem,
            quantityAtomic: countedAtomic,
            version: stockItem.version + 1,
            updatedAt: now,
            updatedByUserId: currentActor.userId
          };
        } else {
          assertStockItemArchivable(countedAtomic);
          updatedStockItem = {
            ...stockItem,
            quantityAtomic: 0,
            archivedAt: now,
            archivedByUserId: currentActor.userId,
            archiveReason: reason,
            version: stockItem.version + 1,
            updatedAt: now,
            updatedByUserId: currentActor.userId
          };
          await transaction.set(
            'parts',
            part.id,
            activeStockCount(part, -1, currentActor.userId, now)
          );
          await transaction.set(
            'stockLocations',
            location.id,
            activeStockCount(location, -1, currentActor.userId, now)
          );
          await transaction.set(
            'stockStatuses',
            status.id,
            activeStockCount(status, -1, currentActor.userId, now)
          );
        }
        await transaction.set('stockItems', updatedStockItem.id, updatedStockItem);
      }

      const tracking: StockTracking = {
        id: trackingId(requestId, 0),
        commandId: requestId,
        lineNo: 0,
        stockItemId: stockItem.id,
        partId: part.id,
        kind: 'count',
        deltaAtomic: countedAtomic - stockItem.quantityAtomic,
        beforeAtomic: stockItem.quantityAtomic,
        afterAtomic: countedAtomic,
        note: reason,
        actorUserId: currentActor.userId,
        occurredAt: now,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      const updatedStocktakeLine: StocktakeLine = {
        ...stocktakeLine,
        countedAtomic,
        commandId: requestId,
        version: stocktakeLine.version + 1,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      const updatedStocktake: Stocktake = {
        ...stocktake,
        remainingLineCount: stocktake.remainingLineCount - 1,
        version: stocktake.version + 1,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      const result: CountStockResult = {
        commandId: requestId,
        stockItem: updatedStockItem,
        stocktake: updatedStocktake,
        stocktakeLine: updatedStocktakeLine
      };
      await transaction.set('stockTracking', tracking.id, tracking);
      await transaction.set('stocktakeLines', updatedStocktakeLine.id, updatedStocktakeLine);
      await transaction.set('stocktakes', updatedStocktake.id, updatedStocktake);
      await transaction.set(
        'stockCommands',
        requestId,
        this.commandRecord('count', requestId, payloadHash, currentActor.userId, result, now)
      );
      return result;
    });
  }

  private assertUsablePart(part: Part | null): asserts part is Part {
    if (!part || isArchived(part)) throw new DomainError('NOT_FOUND', '物料不存在或已归档');
    if (part.flags.template) throw new DomainError('STATE_CONFLICT', '模板物料不能直接持有库存');
  }

  private assertExpectedVersion(actual: number, expected: number): void {
    if (actual !== expected) {
      throw new DomainError('STATE_CONFLICT', '数据已被修改，请刷新后重试');
    }
  }

  private commandRecord(
    kind: StockCommand['kind'],
    requestId: string,
    payloadHash: string,
    actorUserId: string,
    result:
      | ReceiveStockResult
      | ChangeStockResult
      | TransferStockResult
      | MergeStockResult
      | CountStockResult,
    now: Date
  ): StockCommand {
    return {
      id: requestId,
      kind,
      payloadHash,
      actorUserId,
      result: result as unknown as StockCommandResult,
      occurredAt: now,
      version: 1,
      createdAt: now,
      createdByUserId: actorUserId,
      updatedAt: now,
      updatedByUserId: actorUserId
    };
  }

  private assertUsableLocation(location: StockLocation | null): asserts location is StockLocation {
    if (!location || isArchived(location)) {
      throw new DomainError('NOT_FOUND', '库位不存在或已归档');
    }
    if (location.isStructural) {
      throw new DomainError('STATE_CONFLICT', '结构库位不能直接持有库存');
    }
  }

  private assertUsableStatus(status: StockStatus | null): asserts status is StockStatus {
    if (!status || isArchived(status)) {
      throw new DomainError('NOT_FOUND', '库存状态不存在或已归档');
    }
  }

  private async declareOptionalBarcode(
    transaction: CoreTransaction,
    stockItem: StockItem,
    actorUserId: string,
    now: Date
  ): Promise<void> {
    if (!stockItem.barcode) return;
    await this.declareIdentity(
      transaction,
      'stock-item-barcode',
      'global',
      stockItem.barcode,
      stockItem.id,
      actorUserId,
      now,
      '库存条码'
    );
  }

  private async declareSerialNumber(
    transaction: CoreTransaction,
    part: Part,
    stockItem: StockItem,
    actorUserId: string,
    now: Date
  ): Promise<void> {
    if (!stockItem.serialNumber) return;
    const rootPartId = await this.templateRootId(transaction, part);
    await this.declareIdentity(
      transaction,
      'stock-item-serial',
      `part-template:${rootPartId}`,
      stockItem.serialNumber,
      stockItem.id,
      actorUserId,
      now,
      '序列号'
    );
  }

  private async declareIdentity(
    transaction: CoreTransaction,
    kind: 'stock-item-barcode' | 'stock-item-serial',
    scope: string,
    normalizedValue: string,
    ownerId: string,
    actorUserId: string,
    now: Date,
    label: string
  ): Promise<void> {
    const id = createIdentityClaimId(kind, scope, normalizedValue);
    const existing = await transaction.get('identityClaims', id);
    if (
      existing &&
      (existing.ownerId !== ownerId ||
        existing.kind !== kind ||
        existing.scope !== scope ||
        existing.normalizedValue !== normalizedValue)
    ) {
      throw new DomainError('IDENTITY_CONFLICT', `${label}已被其他库存实体占用`);
    }
    if (existing) return;
    const claim: IdentityClaim = {
      id,
      kind,
      scope,
      normalizedValue,
      ownerId,
      version: 1,
      createdAt: now,
      createdByUserId: actorUserId,
      updatedAt: now,
      updatedByUserId: actorUserId
    };
    await transaction.set('identityClaims', claim.id, claim);
  }

  private async templateRootId(transaction: CoreTransaction, part: Part): Promise<string> {
    const visited = new Set<string>();
    let current = part;
    while (current.variantOfPartId) {
      if (visited.has(current.id)) {
        throw new DomainError('STATE_CONFLICT', '物料变体关系形成环');
      }
      visited.add(current.id);
      const template = await transaction.get('parts', current.variantOfPartId);
      if (!template || isArchived(template) || !template.flags.template) {
        throw new DomainError('STATE_CONFLICT', '序列号物料的模板关系无效');
      }
      current = template;
    }
    return current.id;
  }
}
