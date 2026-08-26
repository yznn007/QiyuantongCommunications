import { CoreAuthorization } from '../auth/core-authorization';
import type { Actor, CrudPermission, Role, StockItem } from '../domain/core-types';
import { DomainError } from '../domain/errors';
import { normalizeIdentityValue } from '../domain/identity';
import type { CoreInventoryRepository } from '../repositories/core-inventory-repository';
import {
  parseCoreInternalCode,
  serializePart,
  serializePartParameter,
  serializeQuantity,
  serializeStockLocation,
  serializeStockItem,
  serializeStockStatus,
  serializeStockTracking
} from './core-serializers';

export interface ListPartsInput {
  categoryId?: string;
  keyword?: string;
  includeArchived?: boolean;
}

export interface ListStockItemsInput {
  partId?: string;
  locationId?: string;
  includeArchived?: boolean;
}

export interface ListStockTrackingInput {
  stockItemId?: string;
  partId?: string;
  limit?: number;
}

function isArchived(record: { archivedAt?: Date }): boolean {
  return record.archivedAt !== undefined;
}

function requiredText(value: string, label: string): string {
  const normalized = value.trim();
  if (!normalized) throw new DomainError('VALIDATION_FAILED', `${label}不能为空`);
  return normalized;
}

function optionalText(value: string | undefined): string | undefined {
  const normalized = value?.trim();
  return normalized || undefined;
}

function assertSafeQuantity(quantityAtomic: number): void {
  if (!Number.isSafeInteger(quantityAtomic) || quantityAtomic < 0) {
    throw new DomainError('STATE_CONFLICT', '库存数量异常');
  }
}

function assertActiveQuantity(quantityAtomic: number): void {
  assertSafeQuantity(quantityAtomic);
  if (quantityAtomic === 0) {
    throw new DomainError('STATE_CONFLICT', '活动库存实体数量必须大于零');
  }
}

function sumQuantityAtomic(stockItems: readonly StockItem[]): number {
  let total = 0;
  for (const stockItem of stockItems) {
    assertActiveQuantity(stockItem.quantityAtomic);
    total += stockItem.quantityAtomic;
    if (!Number.isSafeInteger(total)) {
      throw new DomainError('STATE_CONFLICT', '库存总量超过安全整数范围');
    }
  }
  return total;
}

function scanSingle<T extends { id: string }>(
  records: readonly T[],
  kind: '库存实体' | '物料'
): T | null {
  if (records.length === 0) return null;
  if (records.length > 1) {
    throw new DomainError('STATE_CONFLICT', `${kind}扫码结果不唯一`);
  }
  return records[0] ?? null;
}

export class CoreQueryService {
  private readonly authorization: CoreAuthorization;

  constructor(private readonly repository: CoreInventoryRepository) {
    this.authorization = new CoreAuthorization(repository);
  }

  private allowedActionsFor(actor: Actor, role: Role): CrudPermission[] {
    const actions: CrudPermission[] = ['view'];
    for (const permission of ['add', 'change', 'delete'] as const) {
      if (this.authorization.can(actor, role, permission)) actions.push(permission);
    }
    return actions;
  }

  async listParts(actor: Actor, input: ListPartsInput = {}) {
    await this.authorization.requireActor(actor, 'part', 'view');
    const categoryId = optionalText(input.categoryId);
    const keyword = optionalText(input.keyword)?.toUpperCase();
    const parts = await this.repository.list('parts', {
      orderBy: [
        ['name', 'asc'],
        ['id', 'asc']
      ]
    });
    return parts
      .filter((part) => input.includeArchived || !isArchived(part))
      .filter((part) => categoryId === undefined || part.categoryId === categoryId)
      .filter((part) => {
        if (!keyword) return true;
        return [part.id, part.ipn, part.name, part.barcode ?? ''].some((value) =>
          value.toUpperCase().includes(keyword)
        );
      })
      .map(serializePart);
  }

  async getPart(actor: Actor, id: string) {
    await this.authorization.requireActor(actor, 'part', 'view');
    const partId = requiredText(id, '物料 ID');
    const part = await this.repository.get('parts', partId);
    if (!part || isArchived(part)) throw new DomainError('NOT_FOUND', '物料不存在或已归档');
    const [stockItems, partParameters] = await Promise.all([
      this.repository.list('stockItems', {
        where: { partId },
        orderBy: [
          ['updatedAt', 'desc'],
          ['id', 'asc']
        ]
      }),
      this.repository.list('partParameters', {
        where: { partId },
        orderBy: [['id', 'asc']]
      })
    ]);
    const activeStockItems = stockItems.filter((stockItem) => !isArchived(stockItem));
    const quantityAtomic = sumQuantityAtomic(activeStockItems);
    return {
      part: serializePart(part),
      stock: serializeQuantity(quantityAtomic, part.quantityPrecision),
      stockItems: activeStockItems.map((stockItem) =>
        serializeStockItem(stockItem, part.quantityPrecision)
      ),
      parameters: partParameters
        .filter((parameter) => !isArchived(parameter))
        .map(serializePartParameter),
      allowedActions: this.allowedActionsFor(actor, 'part')
    };
  }

  async listStockItems(actor: Actor, input: ListStockItemsInput = {}) {
    await this.authorization.requireActor(actor, 'stockItem', 'view');
    const partId = optionalText(input.partId);
    const locationId = optionalText(input.locationId);
    const where = {
      ...(partId === undefined ? {} : { partId }),
      ...(locationId === undefined ? {} : { locationId })
    };
    const stockItems = await this.repository.list('stockItems', {
      ...(Object.keys(where).length === 0 ? {} : { where }),
      orderBy: [
        ['updatedAt', 'desc'],
        ['id', 'asc']
      ]
    });
    const visibleItems = stockItems.filter(
      (stockItem) => input.includeArchived || !isArchived(stockItem)
    );
    const partIds = [...new Set(visibleItems.map((stockItem) => stockItem.partId))];
    const parts = await Promise.all(
      partIds.map(async (partId) => [partId, await this.repository.get('parts', partId)] as const)
    );
    const partsById = new Map(parts);
    return visibleItems.map((stockItem) => {
      const part = partsById.get(stockItem.partId);
      if (!part) throw new DomainError('STATE_CONFLICT', '库存实体所属物料不存在');
      return serializeStockItem(stockItem, part.quantityPrecision);
    });
  }

  async getStockItem(actor: Actor, id: string) {
    await this.authorization.requireActor(actor, 'stockItem', 'view');
    const stockItemId = requiredText(id, '库存实体 ID');
    const stockItem = await this.repository.get('stockItems', stockItemId);
    if (!stockItem) throw new DomainError('NOT_FOUND', '库存实体不存在');
    const [part, location, status] = await Promise.all([
      this.repository.get('parts', stockItem.partId),
      this.repository.get('stockLocations', stockItem.locationId),
      this.repository.get('stockStatuses', stockItem.statusCode)
    ]);
    if (!part) throw new DomainError('STATE_CONFLICT', '库存实体所属物料不存在');
    if (!location) throw new DomainError('STATE_CONFLICT', '库存实体所在库位不存在');
    if (!status) throw new DomainError('STATE_CONFLICT', '库存实体状态不存在');
    return {
      stockItem: serializeStockItem(stockItem, part.quantityPrecision),
      part: serializePart(part),
      location: serializeStockLocation(location),
      status: serializeStockStatus(status),
      allowedActions: this.allowedActionsFor(actor, 'stockItem')
    };
  }

  async getStockLocation(actor: Actor, id: string) {
    await this.authorization.requireActor(actor, 'stockLocation', 'view');
    const locationId = requiredText(id, '库位 ID');
    const current = await this.repository.get('stockLocations', locationId);
    if (!current) throw new DomainError('NOT_FOUND', '库位不存在');
    const ancestors = [];
    let cursorId = current.parentId;
    const visited = new Set([current.id]);
    while (cursorId !== undefined) {
      if (visited.has(cursorId)) {
        throw new DomainError('STATE_CONFLICT', '库位父级关系存在循环');
      }
      visited.add(cursorId);
      const parent = await this.repository.get('stockLocations', cursorId);
      if (!parent) throw new DomainError('STATE_CONFLICT', '库位父级不存在');
      ancestors.unshift(serializeStockLocation(parent));
      cursorId = parent.parentId;
    }
    const [children, stockItems] = await Promise.all([
      this.repository.list('stockLocations', {
        where: { parentId: locationId },
        orderBy: [
          ['name', 'asc'],
          ['id', 'asc']
        ]
      }),
      this.repository.list('stockItems', {
        where: { locationId },
        orderBy: [
          ['updatedAt', 'desc'],
          ['id', 'asc']
        ]
      })
    ]);
    const activeChildren = children.filter((location) => !isArchived(location));
    const activeStockItems = stockItems.filter((stockItem) => !isArchived(stockItem));
    const parts = await Promise.all(
      [...new Set(activeStockItems.map((stockItem) => stockItem.partId))].map(
        async (partId) => [partId, await this.repository.get('parts', partId)] as const
      )
    );
    const partsById = new Map(parts);
    return {
      location: serializeStockLocation(current),
      ancestors,
      childLocations: activeChildren.map(serializeStockLocation),
      stockItems: activeStockItems.map((stockItem) => {
        const part = partsById.get(stockItem.partId);
        if (!part) throw new DomainError('STATE_CONFLICT', '库存实体所属物料不存在');
        return serializeStockItem(stockItem, part.quantityPrecision);
      }),
      allowedActions: this.allowedActionsFor(actor, 'stockLocation')
    };
  }

  async getDashboard(actor: Actor) {
    await this.authorization.requireActor(actor, 'part', 'view');
    await this.authorization.requireActor(actor, 'stockItem', 'view');
    const [parts, stockItems, locations, tracking] = await Promise.all([
      this.repository.list('parts', { orderBy: [['id', 'asc']] }),
      this.repository.list('stockItems', { orderBy: [['id', 'asc']] }),
      this.repository.list('stockLocations', { orderBy: [['id', 'asc']] }),
      this.repository.list('stockTracking', {
        orderBy: [
          ['occurredAt', 'desc'],
          ['id', 'desc']
        ],
        limit: 10
      })
    ]);
    const activeParts = parts.filter((part) => !isArchived(part));
    const activeStockItems = stockItems.filter((stockItem) => !isArchived(stockItem));
    const partsById = new Map(activeParts.map((part) => [part.id, part]));
    const quantities = new Map<
      string,
      { unit: string; precision: number; quantityAtomic: number }
    >();
    for (const stockItem of activeStockItems) {
      const part = partsById.get(stockItem.partId);
      if (!part) throw new DomainError('STATE_CONFLICT', '活动库存实体所属物料不存在或已归档');
      assertActiveQuantity(stockItem.quantityAtomic);
      const key = `${part.unit}\0${String(part.quantityPrecision)}`;
      const current = quantities.get(key) ?? {
        unit: part.unit,
        precision: part.quantityPrecision,
        quantityAtomic: 0
      };
      const quantityAtomic = current.quantityAtomic + stockItem.quantityAtomic;
      if (!Number.isSafeInteger(quantityAtomic)) {
        throw new DomainError('STATE_CONFLICT', '库存总量超过安全整数范围');
      }
      quantities.set(key, { ...current, quantityAtomic });
    }
    return {
      partCount: activeParts.length,
      stockItemCount: activeStockItems.length,
      stockedPartCount: new Set(activeStockItems.map((stockItem) => stockItem.partId)).size,
      quantities: [...quantities.values()]
        .sort((left, right) =>
          left.unit === right.unit
            ? left.precision - right.precision
            : left.unit.localeCompare(right.unit)
        )
        .map((quantity) => ({
          unit: quantity.unit,
          ...serializeQuantity(quantity.quantityAtomic, quantity.precision)
        })),
      topLocations: locations
        .filter((location) => !isArchived(location) && !location.parentId)
        .slice(0, 8)
        .map(serializeStockLocation),
      recentTracking: tracking.slice(0, 10).map(serializeStockTracking)
    };
  }

  async listStockTracking(actor: Actor, input: ListStockTrackingInput) {
    await this.authorization.requireActor(actor, 'stockItem', 'view');
    const stockItemId = optionalText(input.stockItemId);
    const partId = optionalText(input.partId);
    if (Boolean(stockItemId) === Boolean(partId)) {
      throw new DomainError('VALIDATION_FAILED', '必须且只能指定一个追溯范围');
    }
    const limit = input.limit ?? 20;
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new DomainError('VALIDATION_FAILED', '每页数量必须在 1 到 50 之间');
    }
    const records = await this.repository.list('stockTracking', {
      where: stockItemId === undefined ? { partId } : { stockItemId },
      orderBy: [
        ['occurredAt', 'desc'],
        ['id', 'desc']
      ]
    });
    return { items: records.slice(0, limit).map(serializeStockTracking), nextCursor: undefined };
  }

  async resolveScan(
    actor: Actor,
    input: { code: string }
  ): Promise<{ kind: 'stockItem' | 'part'; id: string }> {
    await this.authorization.requireActor(actor, 'stockItem', 'view');
    await this.authorization.requireActor(actor, 'part', 'view');
    const code = requiredText(input.code, '扫码内容');
    const internal = parseCoreInternalCode(code);
    if (internal?.kind === 'stockItem') {
      const stockItem = await this.repository.get('stockItems', internal.id);
      if (!stockItem) throw new DomainError('NOT_FOUND', '内部库存码对应的库存实体不存在');
      return { kind: 'stockItem', id: stockItem.id };
    }

    const normalizedCode = normalizeIdentityValue(code);
    const barcodeStockItem = scanSingle(
      await this.repository.list('stockItems', { where: { barcode: normalizedCode }, limit: 2 }),
      '库存实体'
    );
    if (barcodeStockItem) return { kind: 'stockItem', id: barcodeStockItem.id };
    const serialStockItem = scanSingle(
      await this.repository.list('stockItems', {
        where: { serialNumber: normalizedCode },
        limit: 2
      }),
      '库存实体'
    );
    if (serialStockItem) return { kind: 'stockItem', id: serialStockItem.id };

    if (internal?.kind === 'part') {
      const part = await this.repository.get('parts', internal.id);
      if (!part) throw new DomainError('NOT_FOUND', '内部物料码对应的物料不存在');
      return { kind: 'part', id: part.id };
    }
    const barcodePart = scanSingle(
      await this.repository.list('parts', { where: { barcode: normalizedCode }, limit: 2 }),
      '物料'
    );
    if (barcodePart) return { kind: 'part', id: barcodePart.id };
    const ipnPart = scanSingle(
      await this.repository.list('parts', { where: { ipn: normalizedCode }, limit: 2 }),
      '物料'
    );
    if (ipnPart) return { kind: 'part', id: ipnPart.id };
    throw new DomainError('NOT_FOUND', '未找到对应库存实体或物料');
  }
}
