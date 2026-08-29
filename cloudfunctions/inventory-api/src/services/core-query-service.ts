import { CoreAuthorization } from '../auth/core-authorization';
import type {
  Actor,
  CrudPermission,
  Part,
  Role,
  StockItem,
  StockLocation,
  StockStatus,
  StockTracking
} from '../domain/core-types';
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

export interface PageInput {
  cursor?: string;
  limit?: number;
}

export interface ListStockItemsInput {
  partId?: string;
  locationId?: string;
  statusCode?: string;
  keyword?: string;
  includeArchived?: boolean;
}

export interface ListStockTrackingInput {
  stockItemId?: string;
  partId?: string;
  limit?: number;
  cursor?: string;
}

type CursorKind = 'parts' | 'stockItems' | 'stockLocations' | 'stockTracking';
type CursorValue = string | number;

function pageLimit(limit: number | undefined): number {
  const normalized = limit ?? 20;
  if (!Number.isInteger(normalized) || normalized < 1 || normalized > 50) {
    throw new DomainError('VALIDATION_FAILED', '每页数量必须在 1 到 50 之间');
  }
  return normalized;
}

function encodeCursor(kind: CursorKind, values: readonly CursorValue[]): string {
  return Buffer.from(JSON.stringify({ kind, values }), 'utf8').toString('base64url');
}

function decodeCursor(
  cursor: string | undefined,
  kind: CursorKind,
  valueCount: number
): CursorValue[] | undefined {
  if (!cursor) return undefined;
  try {
    const value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      kind?: unknown;
      values?: unknown;
    };
    if (
      value.kind !== kind ||
      !Array.isArray(value.values) ||
      value.values.length !== valueCount ||
      value.values.some(
        (item) => (typeof item !== 'string' && typeof item !== 'number') || item === ''
      )
    ) {
      throw new Error();
    }
    return value.values as CursorValue[];
  } catch {
    throw new DomainError('VALIDATION_FAILED', '分页游标无效，请重新加载');
  }
}

function pageResult<T>(
  records: T[],
  limit: number,
  kind: CursorKind,
  cursorValues: (record: T) => readonly CursorValue[]
): { items: T[]; nextCursor?: string } {
  const hasMore = records.length > limit;
  const items = records.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    ...(hasMore && last ? { nextCursor: encodeCursor(kind, cursorValues(last)) } : {})
  };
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

function serializeStockItemReadModel(
  stockItem: StockItem,
  part: Part,
  location?: StockLocation,
  status?: StockStatus,
  resolvedLocationPath?: string
) {
  return {
    ...serializeStockItem(stockItem, part.quantityPrecision),
    partName: part.name,
    partIpn: part.ipn,
    partDescription: part.description,
    ...(part.imageFileId ? { partImageFileId: part.imageFileId } : {}),
    ...(location
      ? {
          locationName: location.name,
          locationPath: resolvedLocationPath ?? location.name
        }
      : {}),
    ...(status
      ? {
          statusName: status.name,
          statusColor: status.color,
          statusAvailable: status.isAvailable
        }
      : {})
  };
}

const TRACKING_KIND_LABELS: Record<StockTracking['kind'], string> = {
  receive: '收货入库',
  add: '增加库存',
  remove: '扣减库存',
  transfer: '转移库位',
  adjust: '调整数量',
  merge: '合并库存',
  count: '盘点结算'
};

function serializeSignedQuantity(quantityAtomic: number, precision: number) {
  const absolute = serializeQuantity(Math.abs(quantityAtomic), precision);
  return {
    ...absolute,
    quantityAtomic,
    value: (quantityAtomic > 0 ? '+' : quantityAtomic < 0 ? '-' : '') + absolute.value
  };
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

  private async stockItemReadModels(stockItems: readonly StockItem[]) {
    const partIds = [...new Set(stockItems.map((stockItem) => stockItem.partId))];
    const [parts, locations, statuses] = await Promise.all([
      Promise.all(
        partIds.map(async (partId) => [partId, await this.repository.get('parts', partId)] as const)
      ),
      this.repository.list('stockLocations', { orderBy: [['id', 'asc']] }),
      this.repository.list('stockStatuses', { orderBy: [['code', 'asc']] })
    ]);
    const partsById = new Map(parts);
    const locationsById = new Map(locations.map((location) => [location.id, location]));
    const statusesByCode = new Map(statuses.map((status) => [status.code, status]));
    return stockItems.map((stockItem) => {
      const part = partsById.get(stockItem.partId);
      if (!part) throw new DomainError('STATE_CONFLICT', '库存实体所属物料不存在');
      const location = locationsById.get(stockItem.locationId);
      return serializeStockItemReadModel(
        stockItem,
        part,
        location,
        statusesByCode.get(stockItem.statusCode),
        location ? locationPath(location, locationsById) : undefined
      );
    });
  }

  private async trackingReadModels(records: readonly StockTracking[]) {
    const [parts, stockItems, locations, users] = await Promise.all([
      Promise.all(
        [...new Set(records.map((record) => record.partId))].map(
          async (partId) => [partId, await this.repository.get('parts', partId)] as const
        )
      ),
      Promise.all(
        [...new Set(records.map((record) => record.stockItemId))].map(
          async (stockItemId) =>
            [stockItemId, await this.repository.get('stockItems', stockItemId)] as const
        )
      ),
      this.repository.list('stockLocations', { orderBy: [['id', 'asc']] }),
      Promise.all(
        [...new Set(records.map((record) => record.actorUserId))].map(
          async (userId) => [userId, await this.repository.get('users', userId)] as const
        )
      )
    ]);
    const partsById = new Map(parts);
    const stockItemsById = new Map(stockItems);
    const locationsById = new Map(locations.map((location) => [location.id, location]));
    const usersById = new Map(users);

    return records.map((record) => {
      const part = partsById.get(record.partId);
      const stockItem = stockItemsById.get(record.stockItemId);
      const fromLocation = record.fromLocationId
        ? locationsById.get(record.fromLocationId)
        : undefined;
      const toLocation = record.toLocationId ? locationsById.get(record.toLocationId) : undefined;
      const actor = usersById.get(record.actorUserId);
      return {
        ...serializeStockTracking(record),
        kindLabel: TRACKING_KIND_LABELS[record.kind],
        ...(part
          ? {
              partName: part.name,
              partIpn: part.ipn,
              unit: part.unit,
              delta: serializeSignedQuantity(record.deltaAtomic, part.quantityPrecision),
              before: serializeQuantity(record.beforeAtomic, part.quantityPrecision),
              after: serializeQuantity(record.afterAtomic, part.quantityPrecision)
            }
          : {}),
        ...(stockItem?.serialNumber || stockItem?.batchCode
          ? { trackingCode: stockItem.serialNumber ?? stockItem.batchCode }
          : {}),
        ...(fromLocation
          ? {
              fromLocationName: fromLocation.name,
              fromLocationPath: locationPath(fromLocation, locationsById)
            }
          : {}),
        ...(toLocation
          ? {
              toLocationName: toLocation.name,
              toLocationPath: locationPath(toLocation, locationsById)
            }
          : {}),
        ...(actor ? { actorName: actor.displayName } : {})
      };
    });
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

  async listPartsPage(actor: Actor, input: ListPartsInput & PageInput = {}) {
    await this.authorization.requireActor(actor, 'part', 'view');
    const limit = pageLimit(input.limit);
    const categoryId = optionalText(input.categoryId);
    let allowedCategoryIds: string[] | undefined;
    if (categoryId) {
      const categories = await this.repository.list('partCategories', { orderBy: [['id', 'asc']] });
      const descendants = new Set([categoryId]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const category of categories) {
          if (
            category.parentId &&
            descendants.has(category.parentId) &&
            !descendants.has(category.id)
          ) {
            descendants.add(category.id);
            changed = true;
          }
        }
      }
      allowedCategoryIds = [...descendants];
    }
    const cursor = decodeCursor(input.cursor, 'parts', 1);
    const records = await this.repository.list('parts', {
      ...(allowedCategoryIds ? { whereIn: { categoryId: allowedCategoryIds } } : {}),
      ...(input.includeArchived ? {} : { whereMissing: ['archivedAt'] }),
      ...(optionalText(input.keyword)
        ? {
            search: {
              fields: ['id', 'ipn', 'name', 'barcode'],
              keyword: requiredText(input.keyword ?? '', '关键词')
            }
          }
        : {}),
      orderBy: [['id', 'asc']],
      ...(cursor ? { after: cursor } : {}),
      limit: limit + 1
    });
    const page = pageResult(records, limit, 'parts', (part) => [part.id]);
    const pagePartIds = page.items.map((part) => part.id);
    const stockItems =
      pagePartIds.length === 0
        ? []
        : await this.repository.list('stockItems', {
            whereIn: { partId: pagePartIds },
            whereMissing: ['archivedAt']
          });
    const quantityByPart = new Map<string, number>();
    for (const stockItem of stockItems) {
      assertActiveQuantity(stockItem.quantityAtomic);
      const quantity = (quantityByPart.get(stockItem.partId) ?? 0) + stockItem.quantityAtomic;
      if (!Number.isSafeInteger(quantity)) {
        throw new DomainError('STATE_CONFLICT', '库存总量超过安全整数范围');
      }
      quantityByPart.set(stockItem.partId, quantity);
    }
    return {
      items: page.items.map((part) => ({
        ...serializePart(part),
        stock: serializeQuantity(quantityByPart.get(part.id) ?? 0, part.quantityPrecision)
      })),
      ...(page.nextCursor ? { nextCursor: page.nextCursor } : {})
    };
  }

  async getPart(actor: Actor, id: string) {
    await this.authorization.requireActor(actor, 'part', 'view');
    const partId = requiredText(id, '物料 ID');
    const part = await this.repository.get('parts', partId);
    if (!part || isArchived(part)) throw new DomainError('NOT_FOUND', '物料不存在或已归档');
    const [
      stockItems,
      stockItemPageRecords,
      partParameters,
      locations,
      statuses,
      parameterTemplates
    ] = await Promise.all([
      this.repository.list('stockItems', {
        where: { partId },
        whereMissing: ['archivedAt'],
        orderBy: [['id', 'asc']]
      }),
      this.repository.list('stockItems', {
        where: { partId },
        whereMissing: ['archivedAt'],
        orderBy: [['id', 'asc']],
        limit: 21
      }),
      this.repository.list('partParameters', {
        where: { partId },
        orderBy: [['id', 'asc']]
      }),
      this.repository.list('stockLocations', { orderBy: [['id', 'asc']] }),
      this.repository.list('stockStatuses', { orderBy: [['code', 'asc']] }),
      this.repository.list('parameterTemplates', { orderBy: [['name', 'asc']] })
    ]);
    const activeStockItems = stockItems;
    const stockItemsPage = pageResult(stockItemPageRecords, 20, 'stockItems', (stockItem) => [
      stockItem.id
    ]);
    const quantityAtomic = sumQuantityAtomic(activeStockItems);
    const locationsById = new Map(locations.map((location) => [location.id, location]));
    const statusesByCode = new Map(statuses.map((status) => [status.code, status]));
    const templatesById = new Map(parameterTemplates.map((template) => [template.id, template]));
    return {
      part: serializePart(part),
      stock: serializeQuantity(quantityAtomic, part.quantityPrecision),
      stockItems: stockItemsPage.items.map((stockItem) => {
        const location = locationsById.get(stockItem.locationId);
        return serializeStockItemReadModel(
          stockItem,
          part,
          location,
          statusesByCode.get(stockItem.statusCode),
          location ? locationPath(location, locationsById) : undefined
        );
      }),
      ...(stockItemsPage.nextCursor ? { stockItemsNextCursor: stockItemsPage.nextCursor } : {}),
      stockItemLocationFilters: [
        ...new Map(
          activeStockItems.map((stockItem) => {
            const location = locationsById.get(stockItem.locationId);
            return [
              stockItem.locationId,
              {
                value: stockItem.locationId,
                label: location ? locationPath(location, locationsById) : '未知库位'
              }
            ] as const;
          })
        ).values()
      ].sort((left, right) => left.label.localeCompare(right.label, 'zh-Hans-CN')),
      stockItemStatusFilters: [
        ...new Map(
          activeStockItems.map((stockItem) => {
            const status = statusesByCode.get(stockItem.statusCode);
            return [
              stockItem.statusCode,
              { value: stockItem.statusCode, label: status?.name ?? '未知状态' }
            ] as const;
          })
        ).values()
      ].sort((left, right) => left.label.localeCompare(right.label, 'zh-Hans-CN')),
      parameters: partParameters
        .filter((parameter) => !isArchived(parameter))
        .map((parameter) => {
          const template = templatesById.get(parameter.templateId);
          return {
            ...serializePartParameter(parameter),
            ...(template
              ? {
                  templateName: template.name,
                  templateDescription: template.description,
                  ...(template.unit ? { templateUnit: template.unit } : {})
                }
              : {})
          };
        }),
      allowedActions: this.allowedActionsFor(actor, 'part')
    };
  }

  async listStockItems(actor: Actor, input: ListStockItemsInput = {}) {
    await this.authorization.requireActor(actor, 'stockItem', 'view');
    const partId = optionalText(input.partId);
    const locationId = optionalText(input.locationId);
    const statusCode = optionalText(input.statusCode);
    const where = {
      ...(partId === undefined ? {} : { partId }),
      ...(locationId === undefined ? {} : { locationId }),
      ...(statusCode === undefined ? {} : { statusCode })
    };
    const stockItems = await this.repository.list('stockItems', {
      ...(Object.keys(where).length === 0 ? {} : { where }),
      ...(optionalText(input.keyword)
        ? {
            search: {
              fields: ['id', 'barcode', 'serialNumber', 'batchCode'],
              keyword: requiredText(input.keyword ?? '', '关键词')
            }
          }
        : {}),
      orderBy: [['id', 'asc']]
    });
    const visibleItems = stockItems.filter(
      (stockItem) => input.includeArchived || !isArchived(stockItem)
    );
    return this.stockItemReadModels(visibleItems);
  }

  async listStockItemsPage(actor: Actor, input: ListStockItemsInput & PageInput = {}) {
    await this.authorization.requireActor(actor, 'stockItem', 'view');
    const limit = pageLimit(input.limit);
    const partId = optionalText(input.partId);
    const locationId = optionalText(input.locationId);
    const statusCode = optionalText(input.statusCode);
    const cursor = decodeCursor(input.cursor, 'stockItems', 1);
    const where = {
      ...(partId === undefined ? {} : { partId }),
      ...(locationId === undefined ? {} : { locationId }),
      ...(statusCode === undefined ? {} : { statusCode })
    };
    const records = await this.repository.list('stockItems', {
      ...(Object.keys(where).length === 0 ? {} : { where }),
      ...(input.includeArchived ? {} : { whereMissing: ['archivedAt'] }),
      ...(optionalText(input.keyword)
        ? {
            search: {
              fields: ['id', 'barcode', 'serialNumber', 'batchCode'],
              keyword: requiredText(input.keyword ?? '', '关键词')
            }
          }
        : {}),
      orderBy: [['id', 'asc']],
      ...(cursor ? { after: cursor } : {}),
      limit: limit + 1
    });
    const page = pageResult(records, limit, 'stockItems', (stockItem) => [stockItem.id]);
    return {
      items: await this.stockItemReadModels(page.items),
      ...(page.nextCursor ? { nextCursor: page.nextCursor } : {})
    };
  }

  async getStockItem(actor: Actor, id: string) {
    await this.authorization.requireActor(actor, 'stockItem', 'view');
    const stockItemId = requiredText(id, '库存实体 ID');
    const stockItem = await this.repository.get('stockItems', stockItemId);
    if (!stockItem) throw new DomainError('NOT_FOUND', '库存实体不存在');
    const [part, location, status, locations] = await Promise.all([
      this.repository.get('parts', stockItem.partId),
      this.repository.get('stockLocations', stockItem.locationId),
      this.repository.get('stockStatuses', stockItem.statusCode),
      this.repository.list('stockLocations', { orderBy: [['id', 'asc']] })
    ]);
    if (!part) throw new DomainError('STATE_CONFLICT', '库存实体所属物料不存在');
    if (!location) throw new DomainError('STATE_CONFLICT', '库存实体所在库位不存在');
    if (!status) throw new DomainError('STATE_CONFLICT', '库存实体状态不存在');
    const locationsById = new Map(locations.map((item) => [item.id, item]));
    return {
      stockItem: serializeStockItemReadModel(
        stockItem,
        part,
        location,
        status,
        locationPath(location, locationsById)
      ),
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
    const [children, stockItems, statuses] = await Promise.all([
      this.repository.list('stockLocations', {
        where: { parentId: locationId },
        orderBy: [
          ['name', 'asc'],
          ['id', 'asc']
        ]
      }),
      this.repository.list('stockItems', {
        where: { locationId },
        whereMissing: ['archivedAt'],
        orderBy: [['id', 'asc']],
        limit: 21
      }),
      this.repository.list('stockStatuses', { orderBy: [['code', 'asc']] })
    ]);
    const activeChildren = children.filter((location) => !isArchived(location));
    const stockItemsPage = pageResult(stockItems, 20, 'stockItems', (stockItem) => [stockItem.id]);
    const parts = await Promise.all(
      [...new Set(stockItemsPage.items.map((stockItem) => stockItem.partId))].map(
        async (partId) => [partId, await this.repository.get('parts', partId)] as const
      )
    );
    const partsById = new Map(parts);
    const statusesByCode = new Map(statuses.map((status) => [status.code, status]));
    const currentPath = [...ancestors.map((item) => item.name), current.name].join(' / ');
    return {
      location: serializeStockLocation(current),
      ancestors,
      childLocations: activeChildren.map(serializeStockLocation),
      stockItems: stockItemsPage.items.map((stockItem) => {
        const part = partsById.get(stockItem.partId);
        if (!part) throw new DomainError('STATE_CONFLICT', '库存实体所属物料不存在');
        return serializeStockItemReadModel(
          stockItem,
          part,
          current,
          statusesByCode.get(stockItem.statusCode),
          currentPath
        );
      }),
      ...(stockItemsPage.nextCursor ? { stockItemsNextCursor: stockItemsPage.nextCursor } : {}),
      allowedActions: this.allowedActionsFor(actor, 'stockLocation')
    };
  }

  async listStockLocationsPage(
    actor: Actor,
    input: PageInput & { parentId?: string; keyword?: string; includeAll?: boolean } = {}
  ) {
    await this.authorization.requireActor(actor, 'stockLocation', 'view');
    const limit = pageLimit(input.limit);
    const parentId = optionalText(input.parentId);
    const includeAll = input.includeAll === true;
    if (parentId && includeAll) {
      throw new DomainError('VALIDATION_FAILED', '不能同时指定父库位和全部库位范围');
    }
    const cursor = decodeCursor(input.cursor, 'stockLocations', 1);
    const records = await this.repository.list('stockLocations', {
      ...(parentId ? { where: { parentId } } : {}),
      whereMissing: parentId || includeAll ? ['archivedAt'] : ['parentId', 'archivedAt'],
      ...(optionalText(input.keyword)
        ? {
            search: {
              fields: ['id', 'name', 'description'],
              keyword: requiredText(input.keyword ?? '', '关键词')
            }
          }
        : {}),
      orderBy: [['id', 'asc']],
      ...(cursor ? { after: cursor } : {}),
      limit: limit + 1
    });
    const page = pageResult(records, limit, 'stockLocations', (location) => [location.id]);
    return {
      items: page.items.map(serializeStockLocation),
      ...(page.nextCursor ? { nextCursor: page.nextCursor } : {})
    };
  }

  async getDashboard(actor: Actor) {
    await this.authorization.requireActor(actor, 'part', 'view');
    await this.authorization.requireActor(actor, 'stockItem', 'view');
    const [parts, stockItems, topLocationRecords, tracking, locations, statuses] =
      await Promise.all([
        this.repository.list('parts', { orderBy: [['id', 'asc']] }),
        this.repository.list('stockItems', { orderBy: [['id', 'asc']] }),
        this.repository.list('stockLocations', {
          whereMissing: ['parentId', 'archivedAt'],
          orderBy: [['id', 'asc']],
          limit: 21
        }),
        this.repository.list('stockTracking', {
          orderBy: [
            ['occurredAt', 'desc'],
            ['id', 'desc']
          ],
          limit: 10
        }),
        this.repository.list('stockLocations', { orderBy: [['id', 'asc']] }),
        this.repository.list('stockStatuses', { orderBy: [['code', 'asc']] })
      ]);
    const activeParts = parts.filter((part) => !isArchived(part));
    const activeStockItems = stockItems.filter((stockItem) => !isArchived(stockItem));
    const topLocationsPage = pageResult(topLocationRecords, 20, 'stockLocations', (location) => [
      location.id
    ]);
    const partsById = new Map(activeParts.map((part) => [part.id, part]));
    const locationsById = new Map(locations.map((location) => [location.id, location]));
    const statusesByCode = new Map(statuses.map((status) => [status.code, status]));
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
      topLocations: topLocationsPage.items.map(serializeStockLocation),
      ...(topLocationsPage.nextCursor
        ? { topLocationsNextCursor: topLocationsPage.nextCursor }
        : {}),
      stockItemLocationFilters: [
        ...new Map(
          activeStockItems.map((stockItem) => {
            const location = locationsById.get(stockItem.locationId);
            return [
              stockItem.locationId,
              {
                value: stockItem.locationId,
                label: location ? locationPath(location, locationsById) : '未知库位'
              }
            ] as const;
          })
        ).values()
      ].sort((left, right) => left.label.localeCompare(right.label, 'zh-Hans-CN')),
      stockItemStatusFilters: [
        ...new Map(
          activeStockItems.map((stockItem) => {
            const status = statusesByCode.get(stockItem.statusCode);
            return [
              stockItem.statusCode,
              { value: stockItem.statusCode, label: status?.name ?? '未知状态' }
            ] as const;
          })
        ).values()
      ].sort((left, right) => left.label.localeCompare(right.label, 'zh-Hans-CN')),
      recentTracking: await this.trackingReadModels(tracking.slice(0, 10))
    };
  }

  async listStockTracking(actor: Actor, input: ListStockTrackingInput) {
    await this.authorization.requireActor(actor, 'stockItem', 'view');
    const stockItemId = optionalText(input.stockItemId);
    const partId = optionalText(input.partId);
    if (Boolean(stockItemId) === Boolean(partId)) {
      throw new DomainError('VALIDATION_FAILED', '必须且只能指定一个追溯范围');
    }
    const limit = pageLimit(input.limit);
    const cursor = decodeCursor(input.cursor, 'stockTracking', 2);
    const occurredAt = cursor?.[0];
    const cursorId = cursor?.[1];
    if (
      cursor &&
      (typeof occurredAt !== 'number' ||
        !Number.isFinite(occurredAt) ||
        typeof cursorId !== 'string')
    ) {
      throw new DomainError('VALIDATION_FAILED', '分页游标无效，请重新加载');
    }
    const records = await this.repository.list('stockTracking', {
      where: stockItemId === undefined ? { partId } : { stockItemId },
      orderBy: [
        ['occurredAt', 'desc'],
        ['id', 'desc']
      ],
      ...(cursor ? { after: [new Date(occurredAt as number), cursorId] } : {}),
      limit: limit + 1
    });
    const page = pageResult(records, limit, 'stockTracking', (record) => [
      record.occurredAt.getTime(),
      record.id
    ]);
    return {
      items: await this.trackingReadModels(page.items),
      ...(page.nextCursor ? { nextCursor: page.nextCursor } : {})
    };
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
