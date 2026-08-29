# InvenTree 风格 CloudBase 核心库存后端实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 以 CloudBase 云函数实现不兼容旧运行时的 `Part → StockItem → StockTracking` 核心库存后端，并提供权限、管理中心和盘点 API。

**Architecture:** 在现有旧后端旁先建立独立的核心领域、仓储和服务模块；每个新模块有自己的测试，保证中间提交可验证。最后一次切换统一替换路由与组合根、移除旧模型和旧 API，不保留运行时适配层。库存总量始终由 `stock_items` 查询汇总；为保证归档约束的并发正确性，只维护实体关系计数守卫，绝不缓存 Part 数量。

**Tech Stack:** TypeScript 6、Vitest 4、`wx-server-sdk@4`、CloudBase 文档数据库事务、原生微信小程序云函数。

---

## 范围与文件边界

本计划只改动 `cloudfunctions/inventory-api`、部署说明和与说明关联的根测试。`miniprogram/` 的现有页面、DTO 和测试保留给后续前端重设计；最终新云函数不会再支持这些页面发出的旧动作，因此不得单独部署后端。

| 路径 | 最终职责 |
| --- | --- |
| `cloudfunctions/inventory-api/src/domain/core-types.ts` | 新实体、集合映射、权限、归档与关系守卫类型。 |
| `cloudfunctions/inventory-api/src/domain/quantity.ts` | 十进制字符串与原子数量的精确转换。 |
| `cloudfunctions/inventory-api/src/domain/identity.ts` | OpenID、IPN、条码、序列号和幂等载荷的确定性哈希。 |
| `cloudfunctions/inventory-api/src/domain/permissions.ts` | 角色 CRUD 权限合并与授权判断。 |
| `cloudfunctions/inventory-api/src/domain/stock-rules.ts` | 追踪模式、库存数量、合并与归档前置条件。 |
| `cloudfunctions/inventory-api/src/repositories/core-inventory-repository.ts` | 事务内只允许按文档 ID 读写的类型化仓储接口。 |
| `cloudfunctions/inventory-api/src/repositories/cloudbase-core-inventory-repository.ts` | CloudBase 实现、分页查询和三次事务冲突重放。 |
| `cloudfunctions/inventory-api/src/auth/core-authorization.ts` | 首位所有者、邀请接受、权限装配和动作授权。 |
| `cloudfunctions/inventory-api/src/services/*.ts` | Part、参数、地点、状态、管理、库存、盘点和查询服务。 |
| `cloudfunctions/inventory-api/src/api/router.ts`、`src/index.ts` | 只注册新动作，并在服务端声明动作所需的角色权限。 |
| `cloudfunctions/inventory-api/test/support/in-memory-core-repository.ts` | 有提交/回滚语义的共享内存仓储，不复制旧测试中的八份假仓储。 |
| `cloudfunctions/inventory-api/test/support/core-fixtures.ts` | 固定时钟、Part/StockItem 夹具和所有者引导辅助函数。 |
| `cloudfunctions/inventory-api/test/support/fake-cloudbase.ts` | 仓储适配层专用的按文档 ID Fake CloudBase。 |
| `README.md`、`docs/cloud-setup.md`、`tests/readme-cutover.test.ts` | 新集合、初始化、切换和旧页面不可部署边界。 |

最终删除的旧后端文件为：

```text
src/domain/category-level.ts
src/domain/item-icons.ts
src/services/backup-service.ts
src/services/catalog-service.ts
src/services/cloud-file-cleanup.ts
src/services/inventory-migration-service.ts
src/services/query-service.ts
src/services/serializers.ts
src/services/stock-service.ts
test/backup-service.test.ts
test/catalog-service.test.ts
test/cloud-file-cleanup.test.ts
test/cloudbase-inventory-repository.test.ts
test/inventory-migration-service.test.ts
test/item-icon.test.ts
test/query-service.test.ts
test/stock-service.test.ts
tests/readme-migration.test.ts
```

`src/domain/types.ts`、`src/domain/validation.ts`、`src/domain/codes.ts`、`src/domain/errors.ts`、`src/auth/authorize.ts`、两个旧仓储文件、`src/api/contracts.ts`、`src/api/router.ts` 和 `src/index.ts` 在最终切换任务中整体改写，而不是与旧类型混用。

### Task 1: 建立新领域原语与精确数量规则

**Files:**

- Create: `cloudfunctions/inventory-api/src/domain/core-types.ts`
- Create: `cloudfunctions/inventory-api/src/domain/quantity.ts`
- Create: `cloudfunctions/inventory-api/src/domain/identity.ts`
- Create: `cloudfunctions/inventory-api/src/domain/permissions.ts`
- Create: `cloudfunctions/inventory-api/src/domain/stock-rules.ts`
- Create: `cloudfunctions/inventory-api/test/support/core-fixtures.ts`
- Create: `cloudfunctions/inventory-api/test/core-domain.test.ts`
- Modify: `cloudfunctions/inventory-api/src/domain/errors.ts`

- [ ] **Step 1: 写出数量、追踪和权限的失败测试**

```ts
import { describe, expect, it } from 'vitest';
import { parseQuantityAtomic, formatQuantityAtomic } from '../src/domain/quantity';
import { assertStockQuantity } from '../src/domain/stock-rules';

describe('核心数量规则', () => {
it.each([
  ['12', 2, 1200, '12.00'],
  ['12.5', 2, 1250, '12.50'],
  ['0.001', 3, 1, '0.001']
])('将 %s 以精度 %i 转为 %i', (value, precision, expected, formatted) => {
  expect(parseQuantityAtomic(value, precision)).toBe(expected);
  expect(formatQuantityAtomic(expected, precision)).toBe(formatted);
});

  it('拒绝超过 Part 精度、负数和不安全整数', () => {
    expect(() => parseQuantityAtomic('1.001', 2)).toThrow('精度');
    expect(() => parseQuantityAtomic('-1', 0)).toThrow('非负');
    expect(() => parseQuantityAtomic('9007199254740992', 0)).toThrow('安全整数');
  });

  it('序列号库存只能是一个完整单位，批次库存必须有批次号', () => {
    expect(() => assertStockQuantity({ trackingMode: 'serial', quantityAtomic: 99, precision: 2 })).toThrow('序列号');
    expect(() => assertStockQuantity({ trackingMode: 'batch', quantityAtomic: 1, precision: 0 })).toThrow('批次号');
  });
});
```

- [ ] **Step 2: 运行测试确认新模块尚不存在**

Run: `npm --prefix cloudfunctions/inventory-api run test -- test/core-domain.test.ts`
Expected: FAIL，提示无法解析 `../src/domain/quantity`。

- [ ] **Step 3: 实现不可变核心类型和数量函数**

在 `core-types.ts` 定义以下固定名称，后续任务不得重命名：

```ts
export type CrudPermission = 'view' | 'add' | 'change' | 'delete';
export type Role =
  | 'admin'
  | 'part'
  | 'partCategory'
  | 'stockItem'
  | 'stockLocation'
  | 'stockStatus'
  | 'parameter'
  | 'company'
  | 'purchaseOrder'
  | 'salesOrder'
  | 'bom'
  | 'build';
export type TrackingMode = 'none' | 'batch' | 'serial';
export type StockCommandKind =
  | 'receive'
  | 'add'
  | 'remove'
  | 'transfer'
  | 'adjust'
  | 'merge'
  | 'count';

export interface ArchivedRecord {
  archivedAt?: Date;
  archivedByUserId?: string;
  archiveReason?: string;
}

export interface Part extends ArchivedRecord {
  id: string;
  ipn: string;
  name: string;
  description: string;
  revision: string;
  categoryId?: string;
  unit: string;
  quantityPrecision: number;
  trackingMode: TrackingMode;
  variantOfPartId?: string;
  imageFileId?: string;
  activeStockItemCount: number;
  flags: Record<'active' | 'locked' | 'virtual' | 'template' | 'assembly' | 'component' | 'testable' | 'purchaseable' | 'salable' | 'consumable', boolean>;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface StockItem extends ArchivedRecord {
  id: string;
  partId: string;
  locationId: string;
  statusCode: string;
  quantityAtomic: number;
  batchCode?: string;
  serialNumber?: string;
  barcode?: string;
  note: string;
  sourceStockItemId?: string;
  mergedFromStockItemIds?: string[];
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CoreCollectionMap {
  inventoryMeta: InventoryMeta;
  users: User;
  userGroups: UserGroup;
  userGroupMemberships: UserGroupMembership;
  userInvites: UserInvite;
  identityClaims: IdentityClaim;
  partCategories: PartCategory;
  parts: Part;
  parameterTemplates: ParameterTemplate;
  categoryParameterDefaults: CategoryParameterDefault;
  partParameters: PartParameter;
  stockLocations: StockLocation;
  stockStatuses: StockStatus;
  stockItems: StockItem;
  stockCommands: StockCommand;
  stockTracking: StockTracking;
  stocktakes: Stocktake;
  stocktakeLines: StocktakeLine;
}

export const CLOUD_COLLECTION_NAMES: Record<keyof CoreCollectionMap, string> = {
  inventoryMeta: 'inventory_meta', users: 'users', userGroups: 'user_groups',
  userGroupMemberships: 'user_group_memberships', userInvites: 'user_invites',
  identityClaims: 'identity_claims', partCategories: 'part_categories', parts: 'parts',
  parameterTemplates: 'parameter_templates', categoryParameterDefaults: 'category_parameter_defaults',
  partParameters: 'part_parameters', stockLocations: 'stock_locations',
  stockStatuses: 'stock_statuses', stockItems: 'stock_items', stockCommands: 'stock_commands',
  stockTracking: 'stock_tracking', stocktakes: 'stocktakes', stocktakeLines: 'stocktake_lines'
};
```

在 `quantity.ts` 使用字符串拆分而不是 `Number(value)` 解析小数：

```ts
export function parseQuantityAtomic(value: unknown, precision: number): number {
  if (!Number.isInteger(precision) || precision < 0 || precision > 6) {
    throw new DomainError('VALIDATION_FAILED', '数量精度无效');
  }
  if (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value)) {
    throw new DomainError('VALIDATION_FAILED', '数量必须是非负十进制字符串');
  }
  const [wholeText, fractionText = ''] = value.split('.');
  if (fractionText.length > precision) {
    throw new DomainError('VALIDATION_FAILED', '数量小数位超过物料精度');
  }
  const scale = 10 ** precision;
  const whole = Number(wholeText);
  const fraction = Number(fractionText.padEnd(precision, '0'));
  const atomic = whole * scale + fraction;
  if (!Number.isSafeInteger(atomic)) {
    throw new DomainError('VALIDATION_FAILED', '数量超过安全整数范围');
  }
  return atomic;
}
```

补充完整的 `PartCategory`、`StockLocation`、`StockStatus`、`StockCommand`、`StockTracking`、`Stocktake`、`StocktakeLine`、`User`、`UserGroup`、`UserGroupMembership`、`UserInvite`、`ParameterTemplate`、`CategoryParameterDefault`、`PartParameter`、`IdentityClaim` 和 `InventoryMeta` 接口。`StocktakeLine` 必须包含 `stocktakeId`、`stockItemId`、`expectedVersion`、`expectedAtomic`、`countedAtomic?` 和 `commandId?`，以固定会话打开时的账面快照并保留结算引用。`PartCategory`、`StockLocation`、`StockStatus` 分别保存直接活动子/关联计数守卫；这些守卫只用于事务归档约束，不能包含或派生总数量。

`formatQuantityAtomic` 始终按 `precision` 补足小数位（精度为零时不带小数点），从而使每个 API 的 `value` 字段具有唯一表示；不得从客户端原始输入中保留可变格式。

`InventoryMeta` 是唯一的组织范围文档；本期所有领域文档都不得写入 `organizationId`，也不得实现多组织过滤。`PartCategory` 与 `Part` 保留可选 `imageFileId`，但本期不提供文件上传或文件清理副作用。

`identity.ts` 必须以 `sha256(kind + '\0' + scope + '\0' + normalizedValue)` 生成确定性 `identity_claims` 文档 ID，并以字段名排序的稳定 JSON 生成 `payloadHash`。`permissions.ts` 将用户所有活动组中同一角色的权限取并集。`stock-rules.ts` 必须验证三种模式的完整字段约束：`none` 不得带批次号或序列号，`batch` 必须带规范化批次号且不得带序列号，`serial` 必须带规范化序列号、不得带批次号且数量恰为 `10 ** precision`；归档前数量必须为零。

在 `test/support/core-fixtures.ts` 固定导出 `NOW`、`partFixture(id, patch?)`、`stockItemFixture(id, patch?)`、`stockStatusFixture(code, patch?)` 和 `locationFixture(id, patch?)`。所有夹具必须使用 `NOW = new Date('2026-08-25T00:00:00.000Z')`、`version: 1`、`quantityPrecision: 2`，使后续测试的 `200` 始终表示 `2.00`。

- [ ] **Step 4: 运行新领域测试和云函数类型检查**

Run: `npm --prefix cloudfunctions/inventory-api run test -- test/core-domain.test.ts && npm --prefix cloudfunctions/inventory-api run typecheck`
Expected: PASS，且不存在浮点数量断言。

- [ ] **Step 5: 提交独立领域基线**

```bash
git add cloudfunctions/inventory-api/src/domain cloudfunctions/inventory-api/test/core-domain.test.ts cloudfunctions/inventory-api/test/support/core-fixtures.ts
git commit -m "feat(inventory): 添加核心库存领域规则"
```

### Task 2: 建立按文档 ID 事务化的核心仓储

**Files:**

- Create: `cloudfunctions/inventory-api/src/repositories/core-inventory-repository.ts`
- Create: `cloudfunctions/inventory-api/src/repositories/cloudbase-core-inventory-repository.ts`
- Create: `cloudfunctions/inventory-api/test/support/in-memory-core-repository.ts`
- Create: `cloudfunctions/inventory-api/test/support/fake-cloudbase.ts`
- Create: `cloudfunctions/inventory-api/test/core-inventory-repository.test.ts`

- [ ] **Step 1: 写出仓储事务边界的失败测试**

```ts
it('事务句柄只暴露按文档 ID 的 get 和 set，冲突最多重放三次', async () => {
  const database = new AtomicFakeDatabase({ parts: [] });
  database.failWithConflictForRuns = 2;
  const repository = new CloudbaseCoreInventoryRepository(database);

  await repository.runTransaction(async (tx) => {
    expect('list' in tx).toBe(false);
    await tx.set('parts', 'part-1', partFixture('part-1'));
  });

  expect(database.transactionRuns).toBe(3);
  expect(database.rows('parts')).toContainEqual(expect.objectContaining({ id: 'part-1' }));
});
```

- [ ] **Step 2: 运行测试确认仓储尚不存在**

Run: `npm --prefix cloudfunctions/inventory-api run test -- test/core-inventory-repository.test.ts`
Expected: FAIL，提示无法解析 `cloudbase-core-inventory-repository`。

- [ ] **Step 3: 实现类型化集合和事务接口**

`core-inventory-repository.ts` 必须包含如下接口形状；`CoreTransaction` 不得定义 `list`、`where`、`orderBy` 或批量删除方法：

```ts
export type CoreCollection = keyof CoreCollectionMap;

export interface CoreTransaction {
  get<C extends CoreCollection>(
    collection: C,
    id: string
  ): Promise<CoreCollectionMap[C] | null>;
  set<C extends CoreCollection>(
    collection: C,
    id: string,
    value: CoreCollectionMap[C]
  ): Promise<void>;
}

export interface CoreInventoryRepository {
  get<C extends CoreCollection>(collection: C, id: string): Promise<CoreCollectionMap[C] | null>;
  list<C extends CoreCollection>(
    collection: C,
    query: { where?: Record<string, unknown>; orderBy?: readonly [string, 'asc' | 'desc'][]; limit?: number }
  ): Promise<CoreCollectionMap[C][]>;
  runTransaction<T>(handler: (transaction: CoreTransaction) => Promise<T>): Promise<T>;
}
```

`cloudbase-core-inventory-repository.ts` 复用现有的分页读取、文档不存在识别和冲突重放模式，但集合名称只能来自 `CoreCollectionMap`。事务实现只调用 `transaction.collection(name).doc(id).get()` 和 `.set()`；事务重试预算传 `0` 并由外层循环控制三次。共享内存仓储必须在 `runTransaction` 开始时深拷贝所有 Map，只有 handler 成功后才替换原 Map，从而让服务测试可断言回滚。

`test/support/fake-cloudbase.ts` 必须导出 `AtomicFakeDatabase`，其构造参数为 `Partial<Record<string, Record<string, unknown>[]>>`，提供 `transactionRuns`、`failWithConflictForRuns`、`rows(collection)`；事务句柄禁止 `where`，`doc(id).get()` 与 `doc(id).set()` 在工作副本上操作，冲突时抛出包含 `database transaction conflict` 的错误。`core-inventory-repository.test.ts` 从 `core-fixtures.ts` 导入 `partFixture` 和 `stockItemFixture`，不在测试文件重复创建业务实体。

- [ ] **Step 4: 增加分页、回滚与冲突测试后运行云函数测试**

```ts
it('handler 抛错时不会提交部分库存实体或追踪记录', async () => {
  const repository = new InMemoryCoreRepository();
  await expect(
    repository.runTransaction(async (tx) => {
      await tx.set('stockItems', 'stock-1', stockItemFixture('stock-1'));
      throw new Error('rollback');
    })
  ).rejects.toThrow('rollback');
  await expect(repository.get('stockItems', 'stock-1')).resolves.toBeNull();
});
```

Run: `npm --prefix cloudfunctions/inventory-api run test -- test/core-inventory-repository.test.ts && npm --prefix cloudfunctions/inventory-api run typecheck`
Expected: PASS。

- [ ] **Step 5: 提交仓储层**

```bash
git add cloudfunctions/inventory-api/src/repositories cloudfunctions/inventory-api/test/support cloudfunctions/inventory-api/test/core-inventory-repository.test.ts
git commit -m "feat(inventory): 添加 CloudBase 核心仓储"
```

### Task 3: 实现 OpenID 身份、邀请和角色授权

**Files:**

- Create: `cloudfunctions/inventory-api/src/auth/core-authorization.ts`
- Create: `cloudfunctions/inventory-api/src/services/bootstrap-service.ts`
- Create: `cloudfunctions/inventory-api/src/services/admin-service.ts`
- Create: `cloudfunctions/inventory-api/test/core-authorization.test.ts`
- Create: `cloudfunctions/inventory-api/test/admin-service.test.ts`

- [ ] **Step 1: 写出首位所有者和邀请的失败测试**

```ts
async function createOwnerFixture() {
  const repository = new InMemoryCoreRepository();
  const bootstrap = new BootstrapService(repository, 'owner-openid');
  await bootstrap.bootstrap('owner-openid');
  const authorization = new CoreAuthorization(repository);
  const ownerActor = await authorization.require('owner-openid', 'admin', 'add');
  return { repository, authorization, ownerActor };
}

it('只允许 INITIAL_OWNER_OPENID 在未初始化时创建系统所有者', async () => {
  const repository = new InMemoryCoreRepository();
  const service = new BootstrapService(repository, 'owner-openid');

  await expect(service.bootstrap('other-openid')).resolves.toMatchObject({ state: 'pendingInvite' });
  await expect(service.bootstrap('owner-openid')).resolves.toMatchObject({ state: 'ready', isOwner: true });
  await expect(service.bootstrap('second-openid')).resolves.toMatchObject({ state: 'pendingInvite' });
});

it('邀请用户首次 bootstrap 时原子加入指定用户组', async () => {
  const { repository, ownerActor } = await createOwnerFixture();
  const admin = new AdminService(repository);
  await admin.saveGroup(ownerActor, {
    id: 'stock-clerk',
    name: '库存员',
    rolePermissions: { stockItem: ['view', 'add', 'change'] }
  });
  await admin.createInvite(ownerActor, {
    targetOpenid: 'member-openid',
    groupIds: ['stock-clerk']
  });

  await expect(new BootstrapService(repository).bootstrap('member-openid')).resolves.toMatchObject({
    state: 'ready',
    roles: expect.objectContaining({ stockItem: ['view', 'add', 'change'] })
  });
});
```

- [ ] **Step 2: 运行测试确认服务尚不存在**

Run: `npm --prefix cloudfunctions/inventory-api run test -- test/core-authorization.test.ts test/admin-service.test.ts`
Expected: FAIL，提示无法解析新授权服务。

- [ ] **Step 3: 实现授权服务和管理中心服务**

`BootstrapService.bootstrap(openid)` 的处理顺序固定为：计算 `openidHash` → 在事务内读取 `inventoryMeta/authBootstrap` 与 `users/<hash>` → 未初始化且原 OpenID 等于 `INITIAL_OWNER_OPENID` 时创建所有者用户、`system-owners` 组、全角色四项权限和成员关系 → 已初始化的有效邀请自动接受并建立用户/成员关系 → 返回 `ready` 或 `pendingInvite`。返回 DTO 不得包含原始 OpenID。

`CoreAuthorization.require(openid, role, permission)` 必须读取用户、该用户的所有成员关系和对应用户组；用户归档、组归档或缺少权限均抛出 `AUTH_FORBIDDEN`。所有者组仍走同一权限矩阵，不增加绕过路由的 `ADMIN_OPENID` 分支。

`AdminService` 必须实现以下方法，并全部使用 `admin` 角色权限：

```ts
createInvite(actor: Actor, input: { targetOpenid: string; groupIds: string[] }): Promise<UserInvite>;
cancelInvite(actor: Actor, inviteId: string, expectedVersion: number): Promise<UserInvite>;
saveGroup(actor: Actor, input: SaveGroupInput): Promise<UserGroup>;
archiveGroup(actor: Actor, id: string, expectedVersion: number, reason: string): Promise<UserGroup>;
setMembership(actor: Actor, input: { userId: string; groupId: string; enabled: boolean }): Promise<UserGroupMembership>;
setUserActive(actor: Actor, input: { userId: string; active: boolean; expectedVersion: number }): Promise<User>;
```

将上述 `createOwnerFixture` 移入 `test/support/core-fixtures.ts`，并在此任务中扩展该文件以导出它；Task 4 到 Task 7 的所有服务测试均从该辅助函数获得活动所有者，不再伪造绕过权限的 Actor。

- [ ] **Step 4: 覆盖权限并集、停用和重复初始化后运行测试**

```ts
it('多个用户组的同一角色权限取并集，停用用户立即失权', async () => {
  const actor = await authorization.actorFor('member-openid');
  expect(actor.permissions.stockItem).toEqual(expect.arrayContaining(['view', 'change']));
  await admin.setUserActive(ownerActor, { userId: actor.userId, active: false, expectedVersion: 1 });
  await expect(authorization.require('member-openid', 'stockItem', 'view')).rejects.toMatchObject({ code: 'AUTH_FORBIDDEN' });
});
```

Run: `npm --prefix cloudfunctions/inventory-api run test -- test/core-authorization.test.ts test/admin-service.test.ts && npm --prefix cloudfunctions/inventory-api run typecheck`
Expected: PASS。

- [ ] **Step 5: 提交授权与管理模型**

```bash
git add cloudfunctions/inventory-api/src/auth cloudfunctions/inventory-api/src/services/bootstrap-service.ts cloudfunctions/inventory-api/src/services/admin-service.ts cloudfunctions/inventory-api/test/core-authorization.test.ts cloudfunctions/inventory-api/test/admin-service.test.ts
git commit -m "feat(auth): 添加用户组角色权限与邀请"
```

### Task 4: 实现 Part、参数、地点和库存状态服务

**Files:**

- Create: `cloudfunctions/inventory-api/src/services/part-catalog-service.ts`
- Create: `cloudfunctions/inventory-api/src/services/parameter-service.ts`
- Create: `cloudfunctions/inventory-api/src/services/stock-location-service.ts`
- Create: `cloudfunctions/inventory-api/src/services/stock-status-service.ts`
- Create: `cloudfunctions/inventory-api/test/part-catalog-service.test.ts`
- Create: `cloudfunctions/inventory-api/test/parameter-service.test.ts`
- Create: `cloudfunctions/inventory-api/test/stock-location-service.test.ts`
- Create: `cloudfunctions/inventory-api/test/stock-status-service.test.ts`

- [ ] **Step 1: 写出分类层级、追踪模式和归档守卫的失败测试**

```ts
it('拒绝把分类重挂到自己的后代，并允许任意深度树', async () => {
  const { repository, ownerActor } = await createOwnerFixture();
  const parts = new PartCatalogService(repository);
  const root = await parts.saveCategory(ownerActor, { name: '器材' });
  const child = await parts.saveCategory(ownerActor, { name: '网线', parentId: root.id });
  const grandchild = await parts.saveCategory(ownerActor, { name: '超六类', parentId: child.id });
  await expect(parts.reparentCategory(ownerActor, root.id, grandchild.id, root.version)).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
});

it('有活动 StockItem 的 Part 不能改变追踪模式或归档', async () => {
  const { repository, ownerActor } = await createOwnerFixture();
  const parts = new PartCatalogService(repository);
  await repository.seed('parts', [partFixture('part-1', { trackingMode: 'batch', activeStockItemCount: 1 })]);
  const part = await repository.get('parts', 'part-1');
  if (!part) throw new Error('测试 Part 缺失');
  await expect(parts.savePart(ownerActor, { ...part, trackingMode: 'serial', expectedVersion: part.version })).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
  await expect(parts.archivePart(ownerActor, part.id, part.version, '停用')).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
});
```

- [ ] **Step 2: 运行失败测试**

Run: `npm --prefix cloudfunctions/inventory-api run test -- test/part-catalog-service.test.ts test/parameter-service.test.ts test/stock-location-service.test.ts test/stock-status-service.test.ts`
Expected: FAIL，提示对应服务模块不存在。

- [ ] **Step 3: 实现服务和关系守卫更新**

`PartCatalogService` 以 `part_categories` 的 `activeChildCount` 与 `activePartCount` 防止并发归档冲突；创建、归档和重新归属 Part 时，在同一事务内读写直接分类。`Part.activeStockItemCount` 由库存命令维护，Part 服务只能读取并据此判断归档与追踪模式锁定，不能写数量总计。

`StockLocationService` 使用 `activeChildCount` 和 `activeStockItemCount`，拒绝环、拒绝将活动库存写入 `isStructural` 地点、拒绝归档有直接库存或活动子地点的地点。创建、归档、重挂地点时同时更新旧父地点与新父地点的计数。`isExternal: true` 只表示外借、维修等外部持有地点；它不向子地点继承，也不引入预计归还日、保管人或占用数量模型。

`StockStatusService.seedDefaults()` 仅在 `inventory_meta/statusSeed` 不存在时创建代码为 `available`（`isAvailable: true`）和 `quarantine`（`isAvailable: false`）的状态，并写入种子版本。状态归档必须拒绝 `activeStockItemCount > 0`。

`ParameterService` 使用 `parameter_templates`、`category_parameter_defaults` 与 `part_parameters`：模板选择值、复选值和唯一范围由服务端校验；新建 Part 时按祖先到子类的顺序应用默认值，遇到唯一模板时跳过默认值；参数值绝不参与库存规则。

`PartCatalogService.savePart` 必须通过 `identity_claims` 在同一事务内声明 `ipn`，并验证模板/变体关系：变体必须指向 `flags.template === true` 的 Part；模板不得建立活动库存；序列号唯一范围使用模板根 ID。

- [ ] **Step 4: 运行服务测试和云函数类型检查**

```ts
it('新建 Part 继承非唯一分类参数默认值，但不复制唯一模板', async () => {
  await parameters.saveTemplate(actor, { name: '颜色', modelType: 'part', choices: ['黑', '白'], uniqueScope: 'none' });
  await parameters.saveTemplate(actor, { name: '资产号', modelType: 'part', uniqueScope: 'model' });
  await parameters.saveCategoryDefault(actor, { categoryId: 'cables', templateId: '颜色', defaultValue: '黑' });
  const part = await parts.savePart(actor, partInput({ categoryId: 'cables' }));
  await expect(parameters.listPartParameters(actor, part.id)).resolves.toEqual([
    expect.objectContaining({ value: '黑' })
  ]);
});
```

Run: `npm --prefix cloudfunctions/inventory-api run test -- test/part-catalog-service.test.ts test/parameter-service.test.ts test/stock-location-service.test.ts test/stock-status-service.test.ts && npm --prefix cloudfunctions/inventory-api run typecheck`
Expected: PASS。

- [ ] **Step 5: 提交物料和库存结构模型**

```bash
git add cloudfunctions/inventory-api/src/services/part-catalog-service.ts cloudfunctions/inventory-api/src/services/parameter-service.ts cloudfunctions/inventory-api/src/services/stock-location-service.ts cloudfunctions/inventory-api/src/services/stock-status-service.ts cloudfunctions/inventory-api/test/part-catalog-service.test.ts cloudfunctions/inventory-api/test/parameter-service.test.ts cloudfunctions/inventory-api/test/stock-location-service.test.ts cloudfunctions/inventory-api/test/stock-status-service.test.ts
git commit -m "feat(inventory): 添加物料地点状态与参数服务"
```

### Task 5: 实现库存命令、追踪、谱系和幂等

**Files:**

- Create: `cloudfunctions/inventory-api/src/services/core-stock-service.ts`
- Create: `cloudfunctions/inventory-api/test/core-stock-service.test.ts`

- [ ] **Step 1: 写出命令行为的失败测试**

```ts
it('收货始终创建新 StockItem，并原子写入命令和追踪', async () => {
  const result = await stock.receive(actor, {
    requestId: 'receive-1',
    partId: 'cable',
    locationId: 'warehouse-a',
    statusCode: 'available',
    quantity: '12.50',
    batchCode: 'LOT-20260825'
  });

  expect(result.stockItem.quantityAtomic).toBe(1250);
  expect(await repository.list('stockItems', { where: { partId: 'cable' } })).toHaveLength(1);
  expect(await repository.get('stockCommands', 'receive-1')).toMatchObject({ kind: 'receive' });
  expect(await repository.list('stockTracking', { where: { commandId: 'receive-1' } })).toHaveLength(1);
});

it('相同 requestId 只执行一次，不同载荷使用同一 requestId 必须失败', async () => {
  await stock.remove(actor, { requestId: 'remove-1', stockItemId: 'stock-1', quantity: '1' });
  await expect(stock.remove(actor, { requestId: 'remove-1', stockItemId: 'stock-1', quantity: '2' })).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
});
```

- [ ] **Step 2: 运行失败测试**

Run: `npm --prefix cloudfunctions/inventory-api run test -- test/core-stock-service.test.ts`
Expected: FAIL，提示 `core-stock-service` 不存在。

- [ ] **Step 3: 实现七种库存命令**

`CoreStockService` 暴露以下稳定方法，所有写方法都先计算规范载荷哈希，然后在一个仓储事务中处理 `stockCommands/<requestId>`：

```ts
receive(actor: Actor, input: ReceiveStockInput): Promise<StockCommandResult>;
add(actor: Actor, input: ChangeStockInput): Promise<StockCommandResult>;
remove(actor: Actor, input: ChangeStockInput): Promise<StockCommandResult>;
transfer(actor: Actor, input: TransferStockInput): Promise<StockCommandResult>;
adjust(actor: Actor, input: AdjustStockInput): Promise<StockCommandResult>;
merge(actor: Actor, input: MergeStockInput): Promise<StockCommandResult>;
count(actor: Actor, input: CountStockInput): Promise<StockCommandResult>;
```

所有方法遵循同一个事务顺序：读取命令文档 → 同 ID 同哈希直接返回持久化结果、不同哈希报 `STATE_CONFLICT` → 读取 Part、地点、状态、库存实体和所需 `identity_claims`（`count` 还读取 `stocktakes` 与 `stocktake_lines`）→ 校验 `expectedVersion`、权限、非归档状态、数量和追踪模式 → 写 `stock_items`、Part/地点/状态关系计数守卫、`stock_commands` 与每条 `stock_tracking`。`count` 在同一事务中还必须写入盘点行结果并递减会话 `remainingLineCount`。

实现以下精确规则：

- `receive` 从不自动合并；`batch` 必须提供规范化批次号，`serial` 必须提供序列号并写入模板根范围的唯一声明。
- `add` 和 `remove` 使用十进制字符串；`remove` 不能低于零；归零时归档实体并同步减少 Part、地点、状态的活动实体计数。
- `transfer` 全量仅更新地点和追踪位置；部分调拨创建新实体并保存 `sourceStockItemId`，目标地点活动计数加一。
- `adjust` 需要非空 `reason`，将数量设为精确目标值；归零遵循 `remove` 的归档规则。
- `merge` 最多接受 20 个来源，要求同 Part、同状态、同追踪模式；批次模式要求同批次号，序列号模式拒绝；创建一个新实体，来源归档并写 `mergedFromStockItemIds`，一条来源对应一条追踪记录。
- `count` 输入必须携带 `stocktakeId` 与 `stocktakeLineId`；它在自身事务内验证会话为 `open`、盘点行从属且尚未结算，再将行的 `countedAtomic`、`commandId` 与会话的 `remainingLineCount` 和库存命令一起提交。不提供无会话盘点入口。盘点行的 `expectedVersion` 与 `expectedAtomic` 是开启盘点时的审计快照；实际结算以事务中读到的当前库存为准，并由追踪行记录真实前后值。

- [ ] **Step 4: 添加负库存、部分调拨、合并谱系和事务回滚测试**

```ts
it('部分调拨保留来源并产生带谱系的新库存实体', async () => {
  const result = await stock.transfer(actor, {
    requestId: 'transfer-1',
    stockItemId: 'stock-1',
    toLocationId: 'shop-b',
    quantity: '2'
  });
  expect(await repository.get('stockItems', 'stock-1')).toMatchObject({ quantityAtomic: 300 });
  expect(result.createdStockItem).toMatchObject({ sourceStockItemId: 'stock-1', locationId: 'shop-b', quantityAtomic: 200 });
});

it('库存不足时不写命令、不写追踪也不改变数量', async () => {
  await expect(stock.remove(actor, { requestId: 'remove-too-much', stockItemId: 'stock-1', quantity: '999' })).rejects.toMatchObject({ code: 'STOCK_INSUFFICIENT' });
  await expect(repository.get('stockCommands', 'remove-too-much')).resolves.toBeNull();
  await expect(repository.list('stockTracking', { where: { commandId: 'remove-too-much' } })).resolves.toEqual([]);
});
```

Run: `npm --prefix cloudfunctions/inventory-api run test -- test/core-stock-service.test.ts && npm --prefix cloudfunctions/inventory-api run typecheck`
Expected: PASS。

- [ ] **Step 5: 提交库存命令内核**

```bash
git add cloudfunctions/inventory-api/src/services/core-stock-service.ts cloudfunctions/inventory-api/test/core-stock-service.test.ts
git commit -m "feat(stock): 添加可追溯库存命令"
```

### Task 6: 实现盘点、查询、汇总和扫码

**Files:**

- Create: `cloudfunctions/inventory-api/src/services/stocktake-service.ts`
- Create: `cloudfunctions/inventory-api/src/services/core-query-service.ts`
- Create: `cloudfunctions/inventory-api/src/services/core-serializers.ts`
- Create: `cloudfunctions/inventory-api/test/stocktake-service.test.ts`
- Create: `cloudfunctions/inventory-api/test/core-query-service.test.ts`

- [ ] **Step 1: 写出盘点行和扫码优先级的失败测试**

```ts
it('盘点只通过一条库存命令结算一条盘点行', async () => {
  const session = await stocktakes.open(actor, {});
  const line = await stocktakes.createLine(actor, { stocktakeId: session.id, stockItemId: 'stock-1' });
  await stocktakes.count(actor, { requestId: 'count-1', stocktakeId: session.id, stocktakeLineId: line.id, quantity: '7', reason: '实盘' });
  await expect(repository.get('stocktakeLines', line.id)).resolves.toMatchObject({ commandId: 'count-1', countedAtomic: 700 });
  await expect(repository.get('stockCommands', 'count-1')).resolves.toMatchObject({ kind: 'count' });
});

it('扫码先返回 StockItem，再返回 Part', async () => {
  await expect(query.resolveScan(actor, { code: 'STOCK-BARCODE' })).resolves.toEqual({ kind: 'stockItem', id: 'stock-1' });
  await expect(query.resolveScan(actor, { code: 'PART-IPN' })).resolves.toEqual({ kind: 'part', id: 'part-1' });
});
```

- [ ] **Step 2: 运行失败测试**

Run: `npm --prefix cloudfunctions/inventory-api run test -- test/stocktake-service.test.ts test/core-query-service.test.ts`
Expected: FAIL，提示对应服务文件不存在。

- [ ] **Step 3: 实现有界盘点和只读查询**

`StocktakeService.open` 创建 `preparing` 会话，按地点在事务外分页读取活动库存实体，并以 `sha256('stocktake-line\0' + stocktakeId + '\0' + stockItemId)` 作为确定性盘点行 ID；每行保存读取瞬间的 `expectedVersion` 与 `expectedAtomic`。全部行写入成功后用事务将状态改为 `open` 并写入 `remainingLineCount`。若行创建中断，保留 `preparing` 会话，`resumeOpen` 对当前范围重新分页并只补齐缺少的确定性行 ID，不能重复已有行。`createLine` 只用于无地点范围的指定库存实体盘点；它在同一事务中读取库存实体、写入该快照行，并将 `remainingLineCount` 加一。`count` 仅委托 `CoreStockService.count`，因为该服务负责在唯一事务中同步写库存实体、库存命令、追踪记录、盘点行和会话计数；`close` 仅在 `remainingLineCount === 0` 时成功。

`CoreQueryService` 在事务外分页读取：

```ts
listParts(actor: Actor, input: ListPartsInput): Promise<PartListEntry[]>;
getPart(actor: Actor, id: string): Promise<PartDetail>;
listStockItems(actor: Actor, input: { partId?: string; locationId?: string; includeArchived?: boolean }): Promise<StockItemDto[]>;
getDashboard(actor: Actor): Promise<DashboardSummary>;
resolveScan(actor: Actor, input: { code: string }): Promise<{ kind: 'stockItem' | 'part'; id: string }>;
```

`getPart` 和 `getDashboard` 只能以 `stock_items` 汇总数量；不得写 Part 数量缓存。`resolveScan` 固定按内部 StockItem 码 → StockItem 条码 → 可唯一定位的序列号 → 内部 Part 码 → Part 条码 → IPN 顺序，多个序列号结果返回 `STATE_CONFLICT`。

- [ ] **Step 4: 运行盘点、查询和汇总测试**

```ts
it('Part 总库存只由非归档 StockItem 汇总', async () => {
  await repository.seed('stockItems', [
    stockItemFixture('available', { partId: 'part-1', quantityAtomic: 200 }),
    stockItemFixture('archived', { partId: 'part-1', quantityAtomic: 999, archivedAt: new Date() })
  ]);
  await expect(query.getPart(actor, 'part-1')).resolves.toMatchObject({ stock: { quantityAtomic: 200, value: '2.00' } });
});
```

Run: `npm --prefix cloudfunctions/inventory-api run test -- test/stocktake-service.test.ts test/core-query-service.test.ts && npm --prefix cloudfunctions/inventory-api run typecheck`
Expected: PASS。

- [ ] **Step 5: 提交盘点与查询服务**

```bash
git add cloudfunctions/inventory-api/src/services/stocktake-service.ts cloudfunctions/inventory-api/src/services/core-query-service.ts cloudfunctions/inventory-api/src/services/core-serializers.ts cloudfunctions/inventory-api/test/stocktake-service.test.ts cloudfunctions/inventory-api/test/core-query-service.test.ts
git commit -m "feat(stock): 添加盘点查询与扫码解析"
```

### Task 7: 切换云函数路由并移除旧运行时

**Files:**

- Modify: `cloudfunctions/inventory-api/src/api/contracts.ts`
- Modify: `cloudfunctions/inventory-api/src/api/router.ts`
- Modify: `cloudfunctions/inventory-api/src/index.ts`
- Modify: `cloudfunctions/inventory-api/src/domain/errors.ts`
- Modify: `cloudfunctions/inventory-api/src/domain/validation.ts`
- Modify: `cloudfunctions/inventory-api/src/domain/codes.ts`
- Delete: 本计划“范围与文件边界”中列出的旧后端源文件与旧云函数测试文件
- Create: `cloudfunctions/inventory-api/test/core-router.test.ts`

- [ ] **Step 1: 写出路由权限和旧动作移除的失败测试**

```ts
it('路由按声明的角色权限调用处理器，不接受旧 items 动作', async () => {
  const router = createCoreRouter({ getOpenid: () => 'clerk-openid', authorization, routes });

  await expect(router({ action: 'parts.list', payload: {} })).resolves.toMatchObject({ ok: true });
  await expect(router({ action: 'parts.save', payload: {} })).resolves.toMatchObject({
    ok: false,
    error: { code: 'AUTH_FORBIDDEN' }
  });
  await expect(router({ action: 'items.list', payload: {} })).resolves.toMatchObject({
    ok: false,
    error: { code: 'NOT_FOUND' }
  });
});
```

- [ ] **Step 2: 运行失败测试**

Run: `npm --prefix cloudfunctions/inventory-api run test -- test/core-router.test.ts`
Expected: FAIL，旧路由没有 `createCoreRouter`。

- [ ] **Step 3: 注册唯一的新 API 动作集**

`api/router.ts` 的路由定义必须把 handler 和必需权限放在同一个对象中：

```ts
type Route = {
  permission?: { role: Role; permission: CrudPermission };
  handler: (actor: Actor, payload: unknown, requestId?: string) => Promise<unknown>;
};
```

`bootstrap` 是唯一没有预先授权要求的动作；它仍必须从 `getWXContext().OPENID` 获取身份。注册下列动作，且不得注册任何旧名称：

```text
parts.list                 parts.get                  parts.save
parts.archive              partCategories.list        partCategories.save
partCategories.reparent    partCategories.archive     parameters.templates.list
parameters.templates.save  parameters.defaults.list   parameters.defaults.save
parameters.parts.list      parameters.parts.save      stockLocations.list
stockLocations.save        stockLocations.reparent    stockLocations.archive
stockStatuses.list         stockStatuses.save         stockStatuses.archive
stockItems.list            stockItems.get             stock.receive
stock.add                  stock.remove               stock.transfer
stock.adjust               stock.merge                stocktakes.open
stocktakes.resumeOpen      stocktakes.createLine      stocktakes.count
stocktakes.close           stocktakes.get             scan.resolve
dashboard.summary          admin.groups.list          admin.groups.save
admin.groups.archive       admin.invites.list         admin.invites.create
admin.invites.cancel       admin.users.list           admin.users.setActive
admin.memberships.set      bootstrap
```

`index.ts` 只能实例化 `CloudbaseCoreInventoryRepository` 和新服务。移除 `ADMIN_OPENID`、`BackupService`、`InventoryMigrationService`、旧 `CatalogService`、旧 `QueryService` 和旧 `StockService` 的导入与动作。`ErrorCode` 增加 `AUTH_PENDING_INVITE`、`IDENTITY_CONFLICT`、`TRACKING_RULE_VIOLATION`、`ARCHIVE_CONFLICT`，并保持错误结果格式 `{ ok: false, error: { code, message } }`。

- [ ] **Step 4: 删除旧源/测试后运行全部云函数测试**

Run: `npm --prefix cloudfunctions/inventory-api run verify`
Expected: PASS；不再包含旧库存迁移、备份、固定二级分类或 `ADMIN_OPENID` 的云函数测试。

- [ ] **Step 5: 提交不可兼容的后端切换**

```bash
git add -A cloudfunctions/inventory-api
git commit -m "refactor(api)!: 切换 InvenTree 核心库存后端"
```

提交说明必须包含：

```text
BREAKING CHANGE: 移除旧 items、categories、stock.quantity、备份与旧库存迁移动作；必须与新前端一起部署。
```

### Task 8: 更新部署说明、替换旧说明测试并进行全量验证

**Files:**

- Modify: `README.md`
- Modify: `docs/cloud-setup.md`
- Delete: `tests/readme-migration.test.ts`
- Create: `tests/readme-cutover.test.ts`

- [ ] **Step 1: 写出新部署边界的失败测试**

```ts
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const readme = readFileSync(resolve(import.meta.dirname, '../README.md'), 'utf8');

describe('核心库存切换说明', () => {
  it('要求新集合、一次性所有者初始化和前端同步切换', () => {
    expect(readme).toContain('INITIAL_OWNER_OPENID');
    expect(readme).toContain('Part → StockItem → StockTracking');
    expect(readme).toContain('必须与新前端同时切换');
    expect(readme).not.toContain('ADMIN_OPENID');
    expect(readme).not.toContain('item_instances');
  });
});
```

- [ ] **Step 2: 运行失败测试**

Run: `npm test -- tests/readme-cutover.test.ts`
Expected: FAIL，README 仍描述旧管理员和旧库存迁移。

- [ ] **Step 3: 改写 README 与 CloudBase 配置文档**

README 必须列出新集合、核心不变量、后端/新前端同步部署边界和本地验证命令。`docs/cloud-setup.md` 必须给出以下顺序：测试环境创建集合和索引 → 所有集合客户端读写保持 false → 设置临时 `INITIAL_OWNER_OPENID` → 构建部署云函数 → 所有者首次进入 → 删除该变量 → 真机验证权限、扫码、事务与弱网重试。文档必须明确旧集合不由新函数迁移或清空，生产清理由单独授权操作处理。

将 `database.rules.json` 保持为 `{"read": false, "write": false}`，因为服务端云函数仍是唯一数据入口。不要为前端增加数据库直连规则。

- [ ] **Step 4: 运行根项目完整校验和旧引用扫描**

Run:

```bash
npm run verify
rg -n "ADMIN_OPENID|item_instances|stock_movements|maintenance\.inventoryMigration|backup\." \
  README.md docs/cloud-setup.md cloudfunctions/inventory-api/src cloudfunctions/inventory-api/test
```

Expected: `npm run verify` PASS；第二条命令无输出，证明活动云函数代码、活动部署说明和云函数测试均未保留旧运行时名称。

- [ ] **Step 5: 提交部署说明和验证测试**

```bash
git add -A -- README.md docs/cloud-setup.md tests/readme-cutover.test.ts tests/readme-migration.test.ts
git commit -m "docs(cloud): 更新核心库存部署说明"
```

## 实施完成后的手工验收

在未指定真实云环境前不得执行部署、数据删除或环境变量写入。获得部署授权后，在测试云环境按以下顺序验收：

1. 未设置 `INITIAL_OWNER_OPENID` 时普通用户只得到 `pendingInvite`。
2. 仅首次匹配的所有者能创建系统所有者组；移除变量后不能再次初始化。
3. 管理员邀请成员、设置用户组权限、停用成员；成员权限在下一次云函数调用立即生效。
4. 创建无追踪、批次、序列号 Part；分别收货、调拨、出库、调整、合并与盘点，检查每一笔 `stock_tracking`。
5. 用真机扫描 StockItem 内部码、库存条码、Part 内部码和 IPN，确认优先级。
6. 弱网下重复提交同一 `requestId`，确认数量与追踪不重复；修改相同 StockItem 的并发请求，确认收到可重试冲突。
7. 不部署旧小程序页面；只有新前端完成后才允许将新云函数切到生产环境。
