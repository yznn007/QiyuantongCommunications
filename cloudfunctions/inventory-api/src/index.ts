import cloud from 'wx-server-sdk';
import { createCoreRouter, type CoreRoute, type CoreRoutes } from './api/router';
import type { ApiEvent } from './api/contracts';
import { CoreAuthorization } from './auth/core-authorization';
import { withBootstrapIdentity } from './api/bootstrap-response';
import type { CrudPermission, Part, Role, RolePermissions } from './domain/core-types';
import { DomainError } from './domain/errors';
import {
  asRecord,
  enumValue,
  optionalBoolean,
  optionalInteger,
  optionalString,
  optionalStringArray,
  requiredBoolean,
  requiredInteger,
  requiredString,
  requiredStringArray
} from './domain/validation';
import { CloudbaseCoreInventoryRepository } from './repositories/cloudbase-core-inventory-repository';
import { AdminService } from './services/admin-service';
import { BootstrapService } from './services/bootstrap-service';
import { CoreQueryService } from './services/core-query-service';
import { CoreStockService } from './services/core-stock-service';
import { ParameterService } from './services/parameter-service';
import { PartCatalogService } from './services/part-catalog-service';
import { StockLocationService } from './services/stock-location-service';
import { StockStatusService } from './services/stock-status-service';
import { StocktakeService } from './services/stocktake-service';

const ROLE_NAMES: readonly Role[] = [
  'admin',
  'part',
  'partCategory',
  'stockItem',
  'stockLocation',
  'stockStatus',
  'parameter',
  'company',
  'purchaseOrder',
  'salesOrder',
  'bom',
  'build'
];
const CRUD_PERMISSIONS: readonly CrudPermission[] = ['view', 'add', 'change', 'delete'];

function payloadRecord(payload: unknown) {
  return asRecord(payload);
}

function includeArchived(payload: unknown): boolean {
  return optionalBoolean(payloadRecord(payload).includeArchived, 'includeArchived') ?? false;
}

function expectedVersion(payload: Record<string, unknown>): number | undefined {
  return optionalInteger(payload.expectedVersion, '数据版本', 1);
}

function requiredExpectedVersion(payload: Record<string, unknown>): number {
  return requiredInteger(payload.expectedVersion, '数据版本', 1);
}

function archiveInput(payload: unknown): { id: string; expectedVersion: number; reason: string } {
  const input = payloadRecord(payload);
  return {
    id: requiredString(input.id, 'ID'),
    expectedVersion: requiredExpectedVersion(input),
    reason: requiredString(input.reason, '归档原因')
  };
}

function changePermissionForSave(payload: unknown): CrudPermission {
  return expectedVersion(payloadRecord(payload)) === undefined ? 'add' : 'change';
}

function partFlags(value: unknown): Part['flags'] {
  const flags = asRecord(value, '物料标志');
  return {
    active: requiredBoolean(flags.active, 'flags.active'),
    locked: requiredBoolean(flags.locked, 'flags.locked'),
    virtual: requiredBoolean(flags.virtual, 'flags.virtual'),
    template: requiredBoolean(flags.template, 'flags.template'),
    assembly: requiredBoolean(flags.assembly, 'flags.assembly'),
    component: requiredBoolean(flags.component, 'flags.component'),
    testable: requiredBoolean(flags.testable, 'flags.testable'),
    purchaseable: requiredBoolean(flags.purchaseable, 'flags.purchaseable'),
    salable: requiredBoolean(flags.salable, 'flags.salable'),
    consumable: requiredBoolean(flags.consumable, 'flags.consumable')
  };
}

function rolePermissions(value: unknown): RolePermissions {
  const input = asRecord(value, '角色权限');
  const result: RolePermissions = {};
  for (const [role, permissions] of Object.entries(input)) {
    if (!(ROLE_NAMES as readonly string[]).includes(role) || !Array.isArray(permissions)) {
      throw new DomainError('VALIDATION_FAILED', '角色权限无效');
    }
    result[role as Role] = permissions.map((permission) =>
      enumValue(permission, '角色操作权限', CRUD_PERMISSIONS)
    );
  }
  return result;
}

function parameterValue(value: unknown, label: string): string | boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return optionalString(value, label) ?? '';
  throw new DomainError('VALIDATION_FAILED', `${label}必须是字符串或布尔值`);
}

function requestIdForStockCommand(requestId: string | undefined): string {
  if (!requestId) throw new DomainError('VALIDATION_FAILED', '库存命令必须提供请求 ID');
  return requestId;
}

function protectedRoute(
  role: Role,
  permission: CrudPermission,
  handler: CoreRoute['handler'],
  options: {
    requiresRequestId?: boolean;
    resolvePermission?: (payload: unknown) => CrudPermission;
  } = {}
): CoreRoute {
  return {
    permission: { role, permission },
    ...(options.requiresRequestId ? { requiresRequestId: true } : {}),
    ...(options.resolvePermission === undefined
      ? {}
      : { resolvePermission: options.resolvePermission }),
    handler
  };
}

function saveCategoryInput(payload: unknown) {
  const input = payloadRecord(payload);
  const id = optionalString(input.id, '分类 ID');
  const description = optionalString(input.description, '分类说明');
  const imageFileId = optionalString(input.imageFileId, '分类图片文件 ID');
  const parentId = optionalString(input.parentId, '父分类 ID');
  const version = expectedVersion(input);
  return {
    ...(id === undefined ? {} : { id }),
    name: requiredString(input.name, '分类名称'),
    ...(description === undefined ? {} : { description }),
    ...(imageFileId === undefined ? {} : { imageFileId }),
    ...(parentId === undefined ? {} : { parentId }),
    ...(version === undefined ? {} : { expectedVersion: version })
  };
}

function savePartInput(payload: unknown) {
  const input = payloadRecord(payload);
  const id = optionalString(input.id, '物料 ID');
  const categoryId = optionalString(input.categoryId, '分类 ID');
  const variantOfPartId = optionalString(input.variantOfPartId, '模板物料 ID');
  const imageFileId = optionalString(input.imageFileId, '物料图片文件 ID');
  const barcode = optionalString(input.barcode, '物料条码');
  const version = expectedVersion(input);
  return {
    ...(id === undefined ? {} : { id }),
    ipn: requiredString(input.ipn, 'IPN'),
    name: requiredString(input.name, '物料名称'),
    description: optionalString(input.description, '物料说明') ?? '',
    revision: optionalString(input.revision, '物料修订') ?? '',
    ...(categoryId === undefined ? {} : { categoryId }),
    unit: requiredString(input.unit, '物料单位'),
    quantityPrecision: requiredInteger(input.quantityPrecision, '数量精度', 0, 6),
    trackingMode: enumValue(input.trackingMode, '追踪模式', ['none', 'batch', 'serial'] as const),
    ...(variantOfPartId === undefined ? {} : { variantOfPartId }),
    ...(imageFileId === undefined ? {} : { imageFileId }),
    ...(barcode === undefined ? {} : { barcode }),
    flags: partFlags(input.flags),
    ...(version === undefined ? {} : { expectedVersion: version })
  };
}

function saveTemplateInput(payload: unknown) {
  const input = payloadRecord(payload);
  const id = optionalString(input.id, '参数模板 ID');
  const unit = optionalString(input.unit, '参数单位');
  const choices = optionalStringArray(input.choices, '参数选择值', 100, 100);
  const isCheckbox = optionalBoolean(input.isCheckbox, 'isCheckbox');
  const version = expectedVersion(input);
  return {
    ...(id === undefined ? {} : { id }),
    name: requiredString(input.name, '参数模板名称'),
    ...(input.modelType === undefined
      ? {}
      : { modelType: enumValue(input.modelType, '参数模型', ['part'] as const) }),
    description: optionalString(input.description, '参数说明') ?? '',
    ...(unit === undefined ? {} : { unit }),
    ...(choices === undefined ? {} : { choices }),
    ...(isCheckbox === undefined ? {} : { isCheckbox }),
    ...(input.uniqueScope === undefined
      ? {}
      : { uniqueScope: enumValue(input.uniqueScope, '参数唯一范围', ['none', 'model'] as const) }),
    ...(version === undefined ? {} : { expectedVersion: version })
  };
}

function saveLocationInput(payload: unknown) {
  const input = payloadRecord(payload);
  const id = optionalString(input.id, '库位 ID');
  const parentId = optionalString(input.parentId, '父库位 ID');
  const description = optionalString(input.description, '库位说明');
  const isExternal = optionalBoolean(input.isExternal, 'isExternal');
  const isStructural = optionalBoolean(input.isStructural, 'isStructural');
  const version = expectedVersion(input);
  return {
    ...(id === undefined ? {} : { id }),
    name: requiredString(input.name, '库位名称'),
    ...(parentId === undefined ? {} : { parentId }),
    ...(description === undefined ? {} : { description }),
    ...(isExternal === undefined ? {} : { isExternal }),
    ...(isStructural === undefined ? {} : { isStructural }),
    ...(version === undefined ? {} : { expectedVersion: version })
  };
}

function saveStatusInput(payload: unknown) {
  const input = payloadRecord(payload);
  const color = optionalString(input.color, '状态颜色');
  const isAvailable = optionalBoolean(input.isAvailable, 'isAvailable');
  const isDefault = optionalBoolean(input.isDefault, 'isDefault');
  const version = expectedVersion(input);
  return {
    code: requiredString(input.code, '库存状态代码'),
    name: requiredString(input.name, '库存状态名称'),
    ...(color === undefined ? {} : { color }),
    ...(isAvailable === undefined ? {} : { isAvailable }),
    ...(isDefault === undefined ? {} : { isDefault }),
    ...(version === undefined ? {} : { expectedVersion: version })
  };
}

function saveGroupInput(payload: unknown) {
  const input = payloadRecord(payload);
  const id = optionalString(input.id, '用户组 ID');
  const version = expectedVersion(input);
  return {
    ...(id === undefined ? {} : { id }),
    name: requiredString(input.name, '用户组名称'),
    rolePermissions: rolePermissions(input.rolePermissions),
    ...(version === undefined ? {} : { expectedVersion: version })
  };
}

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });

const repository = new CloudbaseCoreInventoryRepository(cloud.database() as never);
const authorization = new CoreAuthorization(repository);
const parameters = new ParameterService(repository);
const parts = new PartCatalogService(repository, parameters);
const stockLocations = new StockLocationService(repository);
const stockStatuses = new StockStatusService(repository);
const stock = new CoreStockService(repository);
const stocktakes = new StocktakeService(repository);
const query = new CoreQueryService(repository);
const admin = new AdminService(repository);
const bootstrap = new BootstrapService(
  repository,
  process.env.INITIAL_OWNER_OPENID?.trim() || undefined
);

const routes: CoreRoutes = {
  'parts.list': protectedRoute('part', 'view', async (actor, payload) => {
    const input = payloadRecord(payload);
    const categoryId = optionalString(input.categoryId, '分类 ID');
    const keyword = optionalString(input.keyword, '搜索关键词');
    return query.listParts(actor, {
      ...(categoryId === undefined ? {} : { categoryId }),
      ...(keyword === undefined ? {} : { keyword }),
      includeArchived: includeArchived(payload)
    });
  }),
  'parts.page': protectedRoute('part', 'view', async (actor, payload) => {
    const input = payloadRecord(payload);
    const categoryId = optionalString(input.categoryId, '分类 ID');
    const keyword = optionalString(input.keyword, '搜索关键词');
    const cursor = optionalString(input.cursor, '分页游标');
    const limit = optionalInteger(input.limit, '每页数量', 1);
    return query.listPartsPage(actor, {
      ...(categoryId === undefined ? {} : { categoryId }),
      ...(keyword === undefined ? {} : { keyword }),
      ...(cursor === undefined ? {} : { cursor }),
      ...(limit === undefined ? {} : { limit }),
      includeArchived: includeArchived(payload)
    });
  }),
  'parts.get': protectedRoute('part', 'view', async (actor, payload) =>
    query.getPart(actor, requiredString(payloadRecord(payload).id, '物料 ID'))
  ),
  'parts.save': protectedRoute(
    'part',
    'add',
    async (actor, payload, requestId) =>
      parts.savePart(actor, {
        ...savePartInput(payload),
        requestId: requestIdForStockCommand(requestId)
      }),
    {
      resolvePermission: changePermissionForSave,
      requiresRequestId: true
    }
  ),
  'parts.archive': protectedRoute('part', 'delete', async (actor, payload) => {
    const input = archiveInput(payload);
    return parts.archivePart(actor, input.id, input.expectedVersion, input.reason);
  }),

  'partCategories.list': protectedRoute('partCategory', 'view', async (actor, payload) =>
    parts.listCategories(actor, { includeArchived: includeArchived(payload) })
  ),
  'partCategories.save': protectedRoute(
    'partCategory',
    'add',
    async (actor, payload, requestId) =>
      parts.saveCategory(actor, {
        ...saveCategoryInput(payload),
        requestId: requestIdForStockCommand(requestId)
      }),
    {
      resolvePermission: changePermissionForSave,
      requiresRequestId: true
    }
  ),
  'partCategories.reparent': protectedRoute('partCategory', 'change', async (actor, payload) => {
    const input = payloadRecord(payload);
    return parts.reparentCategory(
      actor,
      requiredString(input.id, '分类 ID'),
      optionalString(input.parentId, '父分类 ID'),
      requiredExpectedVersion(input)
    );
  }),
  'partCategories.archive': protectedRoute('partCategory', 'delete', async (actor, payload) => {
    const input = archiveInput(payload);
    return parts.archiveCategory(actor, input.id, input.expectedVersion, input.reason);
  }),

  'parameters.templates.list': protectedRoute('parameter', 'view', async (actor, payload) =>
    parameters.listTemplates(actor, { includeArchived: includeArchived(payload) })
  ),
  'parameters.templates.save': protectedRoute(
    'parameter',
    'add',
    async (actor, payload) => parameters.saveTemplate(actor, saveTemplateInput(payload)),
    {
      resolvePermission: changePermissionForSave
    }
  ),
  'parameters.defaults.list': protectedRoute('parameter', 'view', async (actor, payload) => {
    const input = payloadRecord(payload);
    const categoryId = optionalString(input.categoryId, '分类 ID');
    return parameters.listCategoryDefaults(actor, {
      ...(categoryId === undefined ? {} : { categoryId }),
      includeArchived: includeArchived(payload)
    });
  }),
  'parameters.defaults.save': protectedRoute(
    'parameter',
    'add',
    async (actor, payload) => {
      const input = payloadRecord(payload);
      const version = expectedVersion(input);
      return parameters.saveCategoryDefault(actor, {
        categoryId: requiredString(input.categoryId, '分类 ID'),
        templateId: requiredString(input.templateId, '参数模板 ID'),
        defaultValue: parameterValue(input.defaultValue, '参数默认值'),
        ...(version === undefined ? {} : { expectedVersion: version })
      });
    },
    { resolvePermission: changePermissionForSave }
  ),
  'parameters.parts.list': protectedRoute('part', 'view', async (actor, payload) =>
    parameters.listPartParameters(actor, requiredString(payloadRecord(payload).partId, '物料 ID'))
  ),
  'parameters.parts.save': protectedRoute('part', 'change', async (actor, payload) => {
    const input = payloadRecord(payload);
    const version = expectedVersion(input);
    return parameters.savePartParameter(actor, {
      partId: requiredString(input.partId, '物料 ID'),
      templateId: requiredString(input.templateId, '参数模板 ID'),
      value: parameterValue(input.value, '参数值'),
      ...(version === undefined ? {} : { expectedVersion: version })
    });
  }),

  'stockLocations.list': protectedRoute('stockLocation', 'view', async (actor, payload) =>
    stockLocations.listLocations(actor, { includeArchived: includeArchived(payload) })
  ),
  'stockLocations.page': protectedRoute('stockLocation', 'view', async (actor, payload) => {
    const input = payloadRecord(payload);
    const parentId = optionalString(input.parentId, '父库位 ID');
    const keyword = optionalString(input.keyword, '搜索关键词');
    const includeAll = optionalBoolean(input.includeAll, '是否包含全部活动库位');
    const cursor = optionalString(input.cursor, '分页游标');
    const limit = optionalInteger(input.limit, '每页数量', 1);
    return query.listStockLocationsPage(actor, {
      ...(parentId === undefined ? {} : { parentId }),
      ...(keyword === undefined ? {} : { keyword }),
      ...(includeAll === undefined ? {} : { includeAll }),
      ...(cursor === undefined ? {} : { cursor }),
      ...(limit === undefined ? {} : { limit })
    });
  }),
  'stockLocations.get': protectedRoute('stockLocation', 'view', async (actor, payload) =>
    query.getStockLocation(actor, requiredString(payloadRecord(payload).id, '库位 ID'))
  ),
  'stockLocations.save': protectedRoute(
    'stockLocation',
    'add',
    async (actor, payload, requestId) =>
      stockLocations.saveLocation(actor, {
        ...saveLocationInput(payload),
        requestId: requestIdForStockCommand(requestId)
      }),
    {
      resolvePermission: changePermissionForSave,
      requiresRequestId: true
    }
  ),
  'stockLocations.reparent': protectedRoute('stockLocation', 'change', async (actor, payload) => {
    const input = payloadRecord(payload);
    return stockLocations.reparentLocation(
      actor,
      requiredString(input.id, '库位 ID'),
      optionalString(input.parentId, '父库位 ID'),
      requiredExpectedVersion(input)
    );
  }),
  'stockLocations.archive': protectedRoute('stockLocation', 'delete', async (actor, payload) => {
    const input = archiveInput(payload);
    return stockLocations.archiveLocation(actor, input.id, input.expectedVersion, input.reason);
  }),

  'stockStatuses.list': protectedRoute('stockStatus', 'view', async (actor, payload) =>
    stockStatuses.listStatuses(actor, { includeArchived: includeArchived(payload) })
  ),
  'stockStatuses.save': protectedRoute(
    'stockStatus',
    'add',
    async (actor, payload) => stockStatuses.saveStatus(actor, saveStatusInput(payload)),
    {
      resolvePermission: changePermissionForSave
    }
  ),
  'stockStatuses.archive': protectedRoute('stockStatus', 'delete', async (actor, payload) => {
    const input = archiveInput(payload);
    return stockStatuses.archiveStatus(actor, input.id, input.expectedVersion, input.reason);
  }),

  'stockItems.list': protectedRoute('stockItem', 'view', async (actor, payload) => {
    const input = payloadRecord(payload);
    const partId = optionalString(input.partId, '物料 ID');
    const locationId = optionalString(input.locationId, '库位 ID');
    const statusCode = optionalString(input.statusCode, '库存状态代码');
    const keyword = optionalString(input.keyword, '搜索关键词');
    return query.listStockItems(actor, {
      ...(partId === undefined ? {} : { partId }),
      ...(locationId === undefined ? {} : { locationId }),
      ...(statusCode === undefined ? {} : { statusCode }),
      ...(keyword === undefined ? {} : { keyword }),
      includeArchived: includeArchived(payload)
    });
  }),
  'stockItems.page': protectedRoute('stockItem', 'view', async (actor, payload) => {
    const input = payloadRecord(payload);
    const partId = optionalString(input.partId, '物料 ID');
    const locationId = optionalString(input.locationId, '库位 ID');
    const statusCode = optionalString(input.statusCode, '库存状态代码');
    const keyword = optionalString(input.keyword, '搜索关键词');
    const cursor = optionalString(input.cursor, '分页游标');
    const limit = optionalInteger(input.limit, '每页数量', 1);
    return query.listStockItemsPage(actor, {
      ...(partId === undefined ? {} : { partId }),
      ...(locationId === undefined ? {} : { locationId }),
      ...(statusCode === undefined ? {} : { statusCode }),
      ...(keyword === undefined ? {} : { keyword }),
      ...(cursor === undefined ? {} : { cursor }),
      ...(limit === undefined ? {} : { limit }),
      includeArchived: includeArchived(payload)
    });
  }),
  'stockItems.get': protectedRoute('stockItem', 'view', async (actor, payload) =>
    query.getStockItem(actor, requiredString(payloadRecord(payload).id, '库存实体 ID'))
  ),
  'stockTracking.list': protectedRoute('stockItem', 'view', async (actor, payload) => {
    const input = payloadRecord(payload);
    const limit = optionalInteger(input.limit, '每页数量', 1);
    const stockItemId = optionalString(input.stockItemId, '库存实体 ID');
    const partId = optionalString(input.partId, '物料 ID');
    const cursor = optionalString(input.cursor, '分页游标');
    return query.listStockTracking(actor, {
      ...(stockItemId === undefined ? {} : { stockItemId }),
      ...(partId === undefined ? {} : { partId }),
      ...(cursor === undefined ? {} : { cursor }),
      ...(limit === undefined ? {} : { limit })
    });
  }),
  'stock.receive': protectedRoute(
    'stockItem',
    'add',
    async (actor, payload, requestId) => {
      const input = payloadRecord(payload);
      const batchCode = optionalString(input.batchCode, '批次号');
      const serialNumber = optionalString(input.serialNumber, '序列号');
      const barcode = optionalString(input.barcode, '库存条码');
      const note = optionalString(input.note, '备注');
      return stock.receive(actor, {
        requestId: requestIdForStockCommand(requestId),
        partId: requiredString(input.partId, '物料 ID'),
        locationId: requiredString(input.locationId, '库位 ID'),
        statusCode: requiredString(input.statusCode, '库存状态代码'),
        quantity: requiredString(input.quantity, '数量'),
        ...(batchCode === undefined ? {} : { batchCode }),
        ...(serialNumber === undefined ? {} : { serialNumber }),
        ...(barcode === undefined ? {} : { barcode }),
        ...(note === undefined ? {} : { note })
      });
    },
    { requiresRequestId: true }
  ),
  'stock.add': protectedRoute(
    'stockItem',
    'change',
    async (actor, payload, requestId) => {
      const input = payloadRecord(payload);
      const note = optionalString(input.note, '备注');
      return stock.add(actor, {
        requestId: requestIdForStockCommand(requestId),
        stockItemId: requiredString(input.stockItemId, '库存实体 ID'),
        quantity: requiredString(input.quantity, '数量'),
        expectedVersion: requiredExpectedVersion(input),
        ...(note === undefined ? {} : { note })
      });
    },
    { requiresRequestId: true }
  ),
  'stock.remove': protectedRoute(
    'stockItem',
    'change',
    async (actor, payload, requestId) => {
      const input = payloadRecord(payload);
      const note = optionalString(input.note, '备注');
      return stock.remove(actor, {
        requestId: requestIdForStockCommand(requestId),
        stockItemId: requiredString(input.stockItemId, '库存实体 ID'),
        quantity: requiredString(input.quantity, '数量'),
        expectedVersion: requiredExpectedVersion(input),
        ...(note === undefined ? {} : { note })
      });
    },
    { requiresRequestId: true }
  ),
  'stock.transfer': protectedRoute(
    'stockItem',
    'change',
    async (actor, payload, requestId) => {
      const input = payloadRecord(payload);
      const note = optionalString(input.note, '备注');
      return stock.transfer(actor, {
        requestId: requestIdForStockCommand(requestId),
        stockItemId: requiredString(input.stockItemId, '库存实体 ID'),
        toLocationId: requiredString(input.toLocationId, '目标库位 ID'),
        quantity: requiredString(input.quantity, '数量'),
        expectedVersion: requiredExpectedVersion(input),
        ...(note === undefined ? {} : { note })
      });
    },
    { requiresRequestId: true }
  ),
  'stock.adjust': protectedRoute(
    'stockItem',
    'change',
    async (actor, payload, requestId) => {
      const input = payloadRecord(payload);
      return stock.adjust(actor, {
        requestId: requestIdForStockCommand(requestId),
        stockItemId: requiredString(input.stockItemId, '库存实体 ID'),
        quantity: requiredString(input.quantity, '数量'),
        expectedVersion: requiredExpectedVersion(input),
        reason: requiredString(input.reason, '调整原因')
      });
    },
    { requiresRequestId: true }
  ),
  'stock.merge': protectedRoute(
    'stockItem',
    'change',
    async (actor, payload, requestId) => {
      const input = payloadRecord(payload);
      if (!Array.isArray(input.sourceStockItems)) {
        throw new DomainError('VALIDATION_FAILED', '合并来源必须是数组');
      }
      const note = optionalString(input.note, '备注');
      return stock.merge(actor, {
        requestId: requestIdForStockCommand(requestId),
        sourceStockItems: input.sourceStockItems.map((source, index) => {
          const record = asRecord(source, `合并来源[${String(index)}]`);
          return {
            stockItemId: requiredString(record.stockItemId, '来源库存实体 ID'),
            expectedVersion: requiredInteger(record.expectedVersion, '来源库存实体版本', 1)
          };
        }),
        toLocationId: requiredString(input.toLocationId, '目标库位 ID'),
        ...(note === undefined ? {} : { note })
      });
    },
    { requiresRequestId: true }
  ),

  'stocktakes.open': protectedRoute('stockItem', 'change', async (actor, payload) => {
    const scopeLocationId = optionalString(payloadRecord(payload).scopeLocationId, '盘点地点 ID');
    return stocktakes.open(actor, scopeLocationId === undefined ? {} : { scopeLocationId });
  }),
  'stocktakes.resumeOpen': protectedRoute('stockItem', 'change', async (actor, payload) =>
    stocktakes.resumeOpen(actor, {
      stocktakeId: requiredString(payloadRecord(payload).stocktakeId, '盘点会话 ID')
    })
  ),
  'stocktakes.createLine': protectedRoute('stockItem', 'change', async (actor, payload) => {
    const input = payloadRecord(payload);
    return stocktakes.createLine(actor, {
      stocktakeId: requiredString(input.stocktakeId, '盘点会话 ID'),
      stockItemId: requiredString(input.stockItemId, '库存实体 ID')
    });
  }),
  'stocktakes.count': protectedRoute('stockItem', 'change', async (actor, payload, requestId) => {
    const input = payloadRecord(payload);
    return stocktakes.count(actor, {
      requestId: requestIdForStockCommand(requestId),
      stocktakeId: requiredString(input.stocktakeId, '盘点会话 ID'),
      stocktakeLineId: requiredString(input.stocktakeLineId, '盘点行 ID'),
      quantity: requiredString(input.quantity, '数量'),
      reason: requiredString(input.reason, '盘点说明')
    });
  }),
  'stocktakes.close': protectedRoute(
    'stockItem',
    'change',
    async (actor, payload) => {
      const input = payloadRecord(payload);
      return stocktakes.close(actor, {
        stocktakeId: requiredString(input.stocktakeId, '盘点会话 ID'),
        expectedVersion: requiredExpectedVersion(input)
      });
    },
    { requiresRequestId: true }
  ),
  'stocktakes.get': protectedRoute('stockItem', 'view', async (actor, payload) =>
    stocktakes.get(actor, requiredString(payloadRecord(payload).stocktakeId, '盘点会话 ID'))
  ),

  'scan.resolve': protectedRoute('stockItem', 'view', async (actor, payload) =>
    query.resolveScan(actor, { code: requiredString(payloadRecord(payload).code, '扫码内容') })
  ),
  'dashboard.summary': protectedRoute('stockItem', 'view', async (actor) =>
    query.getDashboard(actor)
  ),

  'admin.groups.list': protectedRoute('admin', 'view', async (actor, payload) =>
    admin.listGroups(actor, { includeArchived: includeArchived(payload) })
  ),
  'admin.groups.save': protectedRoute(
    'admin',
    'add',
    async (actor, payload) => admin.saveGroup(actor, saveGroupInput(payload)),
    {
      resolvePermission: changePermissionForSave
    }
  ),
  'admin.groups.archive': protectedRoute('admin', 'delete', async (actor, payload) => {
    const input = archiveInput(payload);
    return admin.archiveGroup(actor, input.id, input.expectedVersion, input.reason);
  }),
  'admin.invites.list': protectedRoute('admin', 'view', async (actor, payload) =>
    admin.listInvites(actor, { includeArchived: includeArchived(payload) })
  ),
  'admin.invites.create': protectedRoute('admin', 'add', async (actor, payload) => {
    const input = payloadRecord(payload);
    return admin.createInvite(actor, {
      targetOpenid: requiredString(input.targetOpenid, '目标 OpenID'),
      groupIds: requiredStringArray(input.groupIds, '用户组 ID', 50, 128)
    });
  }),
  'admin.invites.cancel': protectedRoute('admin', 'delete', async (actor, payload) => {
    const input = payloadRecord(payload);
    return admin.cancelInvite(
      actor,
      requiredString(input.inviteId, '邀请 ID'),
      requiredExpectedVersion(input)
    );
  }),
  'admin.users.list': protectedRoute('admin', 'view', async (actor, payload) =>
    admin.listUsers(actor, { includeArchived: includeArchived(payload) })
  ),
  'admin.users.setActive': protectedRoute('admin', 'change', async (actor, payload) => {
    const input = payloadRecord(payload);
    return admin.setUserActive(actor, {
      userId: requiredString(input.userId, '用户 ID'),
      active: requiredBoolean(input.active, 'active'),
      expectedVersion: requiredExpectedVersion(input)
    });
  }),
  'admin.memberships.set': protectedRoute(
    'admin',
    'add',
    async (actor, payload) => {
      const input = payloadRecord(payload);
      const version = expectedVersion(input);
      return admin.setMembership(actor, {
        userId: requiredString(input.userId, '用户 ID'),
        groupId: requiredString(input.groupId, '用户组 ID'),
        enabled: requiredBoolean(input.enabled, 'enabled'),
        ...(version === undefined ? {} : { expectedVersion: version })
      });
    },
    { resolvePermission: changePermissionForSave }
  ),

  bootstrap: {
    handler: async () => {
      const openid = cloud.getWXContext().OPENID ?? '';
      if (!openid) throw new DomainError('AUTH_FORBIDDEN', '无法识别当前微信用户');
      const result = await bootstrap.bootstrap(openid);
      if (result.state === 'ready' && result.isOwner) {
        const actor = await authorization.actorFor(openid);
        await stockStatuses.seedDefaults(actor);
      }
      return withBootstrapIdentity(result, openid);
    }
  }
};

const router = createCoreRouter({
  getOpenid: () => cloud.getWXContext().OPENID ?? '',
  authorization,
  routes
});

export async function main(event: ApiEvent) {
  return router(event);
}
