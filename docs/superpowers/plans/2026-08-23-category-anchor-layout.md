# 分类锚点双栏布局 Implementation Plan

> **界面修订（2026-08-23）：** 物品展示的最终实现以同名设计文档 3.5 节为准：两级新增入口只显示纯“＋”，列表改用 TDesign Cell，宫格改用 TDesign Grid，两种模式只显示图片、名称和库存；本文后续保留的旧卡片代码仅是初版实施记录，不再作为当前界面验收依据。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将分类页升级为 TDesign 两级锚点工作台，支持物品列表/宫格切换、安全永久删除、二级分类批量移动和空二级分类批量提升。

**Architecture:** 云函数新增事务内查询、分类文档删除和批量层级变更，所有删除与归属规则由服务端强制执行。小程序保留现有分类树投影，把锚点计算提取为纯函数；页面使用受控 SideBar、Tabs 和 Segmented，Tabs 固定在右侧内部滚动区外，物品列表与宫格分别采用 TDesign Cell 和 Grid 的官方结构并复用同一业务控制器，批量选择使用 TDesign Checkbox、Picker、Dialog 与 Button。停用继续走 `categories.toggle`，永久删除独立走 `categories.delete`。

**Tech Stack:** 原生微信小程序、TypeScript、TDesign Miniprogram 1.16.0、微信云开发、Vitest、微信开发者工具

---

## 文件结构

- Create: `miniprogram/pages/categories/category-navigation.ts` — 两级特殊值、锚点、选中回退和滚动映射纯函数。
- Create: `tests/category-navigation.test.ts` — 导航纯函数测试。
- Modify: `cloudfunctions/inventory-api/src/repositories/inventory-repository.ts` — 暴露事务内分类/物品查询与分类删除。
- Modify: `cloudfunctions/inventory-api/src/repositories/cloudbase-inventory-repository.ts` — 使用事务句柄分页查询和删除分类文档。
- Modify: `cloudfunctions/inventory-api/test/cloudbase-inventory-repository.test.ts` — 锁定事务句柄查询、删除和回滚行为。
- Modify: `cloudfunctions/inventory-api/src/services/catalog-service.ts` — 实现安全硬删除和批量归属事务。
- Modify: `cloudfunctions/inventory-api/src/index.ts` — 注册 `categories.delete` 与 `categories.reparentMany`。
- Modify: `cloudfunctions/inventory-api/test/catalog-service.test.ts` — 覆盖关联保护、名称占用、版本冲突和批量原子性。
- Modify: `miniprogram/pages/categories/index.json` — 注册 TDesign SideBar、Tabs、Segmented、Checkbox、Picker、PickerItem、Dialog，并修正标题。
- Modify: `miniprogram/pages/categories/index.ts` — 受控导航、视图模式、折叠、滚动同步、永久删除和批量操作。
- Modify: `miniprogram/pages/categories/index.wxml` — TDesign 双栏布局、物品双视图、批量选择与危险确认。
- Modify: `miniprogram/pages/categories/index.wxss` — 仅处理外层布局、双列宫格、折叠轨道、批量操作条和安全区。
- Modify: `tests/category-template.test.ts` — 锁定组件路径、模板结构和原生样式约束。
- Modify: `tests/category-mutation-contract.test.ts` — 锁定页面交互和 API 动作分离。

### Task 1: 扩展云端事务仓储能力

**Files:**
- Modify: `cloudfunctions/inventory-api/src/repositories/inventory-repository.ts`
- Modify: `cloudfunctions/inventory-api/src/repositories/cloudbase-inventory-repository.ts`
- Modify: `cloudfunctions/inventory-api/test/cloudbase-inventory-repository.test.ts`
- Modify: `cloudfunctions/inventory-api/test/catalog-service.test.ts`
- Modify: `cloudfunctions/inventory-api/test/stock-service.test.ts`

- [ ] **Step 1: 写事务查询与删除失败测试**

在 `cloudfunctions/inventory-api/test/cloudbase-inventory-repository.test.ts` 的 `CloudBase 仓储事务适配` describe 中加入：

```ts
it('分类依赖查询与删除全部使用事务句柄', async () => {
  const database = new AtomicRootDatabase({
    categories: [category('root', '器材'), { ...category('child', '工具'), parentId: 'root' }],
    items: []
  });
  const repository = new CloudbaseInventoryRepository(database);

  await repository.runTransaction(async (transaction) => {
    await expect(transaction.listCategories(true)).resolves.toHaveLength(2);
    await expect(transaction.listItems(true)).resolves.toEqual([]);
    await transaction.deleteCategory('child');
  });

  expect(database.collections.categories?.map((row) => row.id)).toEqual(['root']);
  expect(database.rootCollectionCalls).toBe(0);
});
```

给 `AtomicRootDatabase` 增加 `rootCollectionCalls = 0`，其根级 `collection()` 每次递增。把事务对象的 `collection(name)` 改为返回带原有文档读写钩子的 `FakeQuery`：

```ts
collection: (name: string) =>
  Object.assign(new FakeQuery((working[name] ??= [])), {
    doc: (id: string) => ({
      get: () => {
        this.readAttempts.push(`${name}/${id}`);
        this.getHook?.(name, id);
        return Promise.resolve({ data: working[name]?.find((row) => row.id === id) });
      },
      set: ({ data }: { data: Row }) => {
        this.writeAttempts.push(`${name}/${id}`);
        this.setHook?.(name, id, data);
        const rows = (working[name] ??= []);
        const index = rows.findIndex((row) => row.id === id);
        const next = { id, ...data };
        if (index < 0) rows.push(next);
        else rows[index] = next;
        return Promise.resolve();
      },
      remove: () => {
        const rows = (working[name] ??= []);
        const index = rows.findIndex((row) => row.id === id);
        if (index >= 0) rows.splice(index, 1);
        return Promise.resolve();
      }
    })
  })
```

同样让 `FakeQuery.doc` 和 `TransactionDocumentDatabase.collection` 返回的文档对象实现 `remove()`；前者直接从其 `rows` 删除 ID，后者从 `collections[name]` 删除 ID。`TransactionDocumentDatabase.collection` 用 `Object.assign(new FakeQuery(rows), { doc })` 保留查询链能力。

- [ ] **Step 2: 运行测试并确认失败**

Run: `npm --prefix cloudfunctions/inventory-api test -- cloudbase-inventory-repository.test.ts`

Expected: FAIL，`InventoryTransaction` 没有 `listCategories`、`listItems` 或 `deleteCategory`。

- [ ] **Step 3: 扩展事务接口**

把 `cloudfunctions/inventory-api/src/repositories/inventory-repository.ts` 的 `InventoryTransaction` 改为：

```ts
export interface InventoryTransaction {
  listCategories(includeDisabled?: boolean): Promise<Category[]>;
  getCategory(id: string): Promise<Category | null>;
  saveCategory(category: Category): Promise<void>;
  deleteCategory(id: string): Promise<void>;
  getCatalogRegistry(): Promise<CatalogRegistry | null>;
  saveCatalogRegistry(registry: CatalogRegistry): Promise<void>;
  listItems(includeDisabled?: boolean): Promise<Item[]>;
  getItem(id: string): Promise<Item | null>;
  saveItem(item: Item): Promise<void>;
  getInstance(id: string): Promise<ItemInstance | null>;
  saveInstance(instance: ItemInstance): Promise<void>;
  getMovement(id: string): Promise<StockMovement | null>;
  saveMovement(movement: StockMovement): Promise<void>;
}
```

- [ ] **Step 4: 实现事务句柄查询与删除**

在 `cloudbase-inventory-repository.ts` 中让 `DocumentDatabaseLike.collection` 返回 `CollectionLike`，给 `DocumentLike` 增加 `remove(): Promise<unknown>`，再增加：

```ts
async function deleteDocument(
  database: DocumentDatabaseLike,
  collection: string,
  id: string
): Promise<void> {
  await database.collection(collection).doc(id).remove();
}

function listCategoriesFrom(
  database: DocumentDatabaseLike,
  includeDisabled: boolean
): Promise<Category[]> {
  const collection = database.collection(COLLECTIONS.categories);
  const query = includeDisabled ? collection : collection.where({ enabled: true });
  return queryDocuments<Category>(query.orderBy('sortOrder', 'asc').orderBy('id', 'asc'));
}

function listItemsFrom(database: DocumentDatabaseLike, includeDisabled: boolean): Promise<Item[]> {
  const collection = database.collection(COLLECTIONS.items);
  const query = includeDisabled ? collection : collection.where({ enabled: true });
  return queryDocuments<Item>(query.orderBy('updatedAt', 'desc').orderBy('id', 'asc'));
}
```

让公开 `listCategories`、`listItems` 调用上述函数；在 `runTransaction` 的对象中加入：

```ts
listCategories: (includeDisabled = false) => listCategoriesFrom(database, includeDisabled),
deleteCategory: (id) => deleteDocument(database, COLLECTIONS.categories, id),
listItems: (includeDisabled = false) => listItemsFrom(database, includeDisabled),
```

- [ ] **Step 5: 更新服务测试的内存事务替身**

在 `catalog-service.test.ts` 的事务对象中加入：

```ts
listCategories: (includeDisabled = false) =>
  Promise.resolve(
    [...categories.values()].filter((category) => includeDisabled || category.enabled)
  ),
deleteCategory: (id) => {
  categories.delete(id);
  return Promise.resolve();
},
listItems: (includeDisabled = false) =>
  Promise.resolve([...items.values()].filter((item) => includeDisabled || item.enabled)),
```

在 `stock-service.test.ts` 的事务对象中加入：

```ts
listCategories: () => Promise.resolve([]),
deleteCategory: () => Promise.resolve(),
listItems: (includeDisabled = false) =>
  Promise.resolve(
    [...this.items.values()].filter((item) => includeDisabled || item.enabled)
  ),
```

- [ ] **Step 6: 运行云端测试和类型检查**

Run: `npm --prefix cloudfunctions/inventory-api run typecheck && npm --prefix cloudfunctions/inventory-api test -- cloudbase-inventory-repository.test.ts`

Expected: TypeScript 无错误，仓储测试全部 PASS。

- [ ] **Step 7: 提交事务仓储扩展**

```bash
git add cloudfunctions/inventory-api/src/repositories/inventory-repository.ts cloudfunctions/inventory-api/src/repositories/cloudbase-inventory-repository.ts cloudfunctions/inventory-api/test/cloudbase-inventory-repository.test.ts cloudfunctions/inventory-api/test/catalog-service.test.ts cloudfunctions/inventory-api/test/stock-service.test.ts
git commit -m "feat(cloud): 扩展分类事务仓储能力"
```

### Task 2: 实现安全的分类永久删除

**Files:**
- Modify: `cloudfunctions/inventory-api/src/services/catalog-service.ts`
- Modify: `cloudfunctions/inventory-api/src/index.ts`
- Modify: `cloudfunctions/inventory-api/test/catalog-service.test.ts`

- [ ] **Step 1: 写硬删除领域失败测试**

在 `catalog-service.test.ts` 加入：

```ts
describe('分类永久删除', () => {
  it('删除空二级分类并释放名称占用', async () => {
    const repository = new MemoryRepository();
    const service = new CatalogService(repository);
    const root = await service.saveCategory({ name: '器材', sortOrder: 0 });
    const child = await service.saveCategory({ name: '工具', parentId: root.id, sortOrder: 0 });

    await expect(
      service.deleteCategory({ id: child.id, expectedVersion: child.version })
    ).resolves.toEqual({ id: child.id });
    await expect(repository.getCategory(child.id)).resolves.toBeNull();
    await expect(
      service.saveCategory({ name: '工具', parentId: root.id, sortOrder: 0 })
    ).resolves.toMatchObject({ name: '工具', parentId: root.id });
  });

  it('拒绝删除仍有二级分类的一级分类', async () => {
    const service = new CatalogService(new MemoryRepository());
    const root = await service.saveCategory({ name: '器材', sortOrder: 0 });
    const child = await service.saveCategory({ name: '工具', parentId: root.id, sortOrder: 0 });
    await service.toggleCategory({ id: child.id, enabled: false, expectedVersion: child.version });

    await expect(
      service.deleteCategory({ id: root.id, expectedVersion: root.version })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT', message: '请先处理该一级分类下的二级分类' });
  });

  it('拒绝删除仍有关联物品的二级分类', async () => {
    const service = new CatalogService(new MemoryRepository());
    const root = await service.saveCategory({ name: '器材', sortOrder: 0 });
    const child = await service.saveCategory({ name: '工具', parentId: root.id, sortOrder: 0 });
    const item = await service.saveItem({
      name: '螺丝刀', categoryId: child.id, trackingMode: 'quantity', unit: '把',
      imageFileIds: [], note: ''
    });
    await service.toggleItem({ id: item.id, enabled: false, expectedVersion: item.version });

    await expect(
      service.deleteCategory({ id: child.id, expectedVersion: child.version })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT', message: '请先处理该二级分类下的物品' });
  });
});
```

- [ ] **Step 2: 运行测试并确认失败**

Run: `npm --prefix cloudfunctions/inventory-api test -- catalog-service.test.ts`

Expected: FAIL，`CatalogService.deleteCategory` 不存在。

- [ ] **Step 3: 实现硬删除事务**

在 `CatalogService` 中紧跟 `toggleCategory` 添加：

```ts
async deleteCategory(payload: unknown) {
  const input = asRecord(payload);
  const id = requiredString(input.id, '缺少分类 ID', 64);
  const requiredVersion = expectedVersion(input.expectedVersion);
  const initialCategories = await this.repository.listCategories(true);

  return this.repository.runTransaction(async (transaction) => {
    const now = new Date();
    const [registry, current, categories, items] = await Promise.all([
      loadCatalogRegistry(transaction, initialCategories, now),
      transaction.getCategory(id),
      transaction.listCategories(true),
      transaction.listItems(true)
    ]);
    if (!current) throw new DomainError('NOT_FOUND', '分类不存在');
    assertVersion(current.version, requiredVersion);
    if (!current.parentId && categories.some((category) => category.parentId === current.id)) {
      throw new DomainError('STATE_CONFLICT', '请先处理该一级分类下的二级分类');
    }
    if (current.parentId && items.some((item) => item.categoryId === current.id)) {
      throw new DomainError('STATE_CONFLICT', '请先处理该二级分类下的物品');
    }

    const claims = current.enabled
      ? releaseCategoryClaim(
          categoryClaimState(registry),
          categoryClaimKey(current.parentId, current.name),
          current.id
        )
      : categoryClaimState(registry);
    await transaction.deleteCategory(current.id);
    await transaction.saveCatalogRegistry({
      ...claims,
      version: registry.version + 1,
      updatedAt: now
    });
    return { id: current.id };
  });
}
```

- [ ] **Step 4: 注册云函数动作**

在 `cloudfunctions/inventory-api/src/index.ts` 的分类动作中加入：

```ts
'categories.delete': (payload) => catalog.deleteCategory(payload),
```

- [ ] **Step 5: 验证并提交硬删除**

Run: `npm --prefix cloudfunctions/inventory-api run verify`

Expected: 云函数类型检查、测试和构建全部 PASS。

```bash
git add cloudfunctions/inventory-api/src/services/catalog-service.ts cloudfunctions/inventory-api/src/index.ts cloudfunctions/inventory-api/test/catalog-service.test.ts
git commit -m "feat(cloud): 添加分类永久删除"
```

### Task 3: 实现二级分类批量归属事务

**Files:**
- Modify: `cloudfunctions/inventory-api/src/services/catalog-service.ts`
- Modify: `cloudfunctions/inventory-api/src/index.ts`
- Modify: `cloudfunctions/inventory-api/test/catalog-service.test.ts`

- [ ] **Step 1: 写批量移动与提升失败测试**

在 `catalog-service.test.ts` 加入：

```ts
describe('二级分类批量归属', () => {
  it('整批移动到另一个一级分类并保留物品关联', async () => {
    const repository = new MemoryRepository();
    const service = new CatalogService(repository);
    const source = await service.saveCategory({ name: '原分类', sortOrder: 0 });
    const target = await service.saveCategory({ name: '目标分类', sortOrder: 1 });
    const first = await service.saveCategory({ name: '工具', parentId: source.id, sortOrder: 0 });
    const second = await service.saveCategory({ name: '耗材', parentId: source.id, sortOrder: 1 });
    const item = await service.saveItem({
      name: '螺丝刀', categoryId: first.id, trackingMode: 'quantity', unit: '把',
      imageFileIds: [], note: ''
    });

    const result = await service.reparentCategories({
      categories: [
        { id: first.id, expectedVersion: first.version },
        { id: second.id, expectedVersion: second.version }
      ],
      parentId: target.id
    });

    expect(result).toEqual([
      expect.objectContaining({ id: first.id, parentId: target.id, version: first.version + 1 }),
      expect.objectContaining({ id: second.id, parentId: target.id, version: second.version + 1 })
    ]);
    await expect(repository.getItem(item.id)).resolves.toMatchObject({ categoryId: first.id });
  });

  it('只允许没有任何关联物品的二级分类提升为一级', async () => {
    const repository = new MemoryRepository();
    const service = new CatalogService(repository);
    const root = await service.saveCategory({ name: '器材', sortOrder: 0 });
    const empty = await service.saveCategory({ name: '工具', parentId: root.id, sortOrder: 0 });
    const used = await service.saveCategory({ name: '耗材', parentId: root.id, sortOrder: 1 });
    await service.saveItem({
      name: '扎带', categoryId: used.id, trackingMode: 'quantity', unit: '包',
      imageFileIds: [], note: ''
    });

    await expect(
      service.reparentCategories({
        categories: [
          { id: empty.id, expectedVersion: empty.version },
          { id: used.id, expectedVersion: used.version }
        ],
        parentId: ''
      })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT', message: '含物品的二级分类不能提升为一级分类' });
    await expect(repository.getCategory(empty.id)).resolves.toMatchObject({ parentId: root.id });
  });

  it('目标层级重名时整批回滚', async () => {
    const repository = new MemoryRepository();
    const service = new CatalogService(repository);
    const source = await service.saveCategory({ name: '原分类', sortOrder: 0 });
    const target = await service.saveCategory({ name: '目标分类', sortOrder: 1 });
    const first = await service.saveCategory({ name: '工具', parentId: source.id, sortOrder: 0 });
    const second = await service.saveCategory({ name: '耗材', parentId: source.id, sortOrder: 1 });
    await service.saveCategory({ name: '工具', parentId: target.id, sortOrder: 0 });

    await expect(
      service.reparentCategories({
        categories: [
          { id: first.id, expectedVersion: first.version },
          { id: second.id, expectedVersion: second.version }
        ],
        parentId: target.id
      })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT', message: '目标层级已存在同名分类' });
    await expect(repository.getCategory(first.id)).resolves.toMatchObject({ parentId: source.id });
    await expect(repository.getCategory(second.id)).resolves.toMatchObject({ parentId: source.id });
  });

  it('任一版本冲突时整批回滚', async () => {
    const repository = new MemoryRepository();
    const service = new CatalogService(repository);
    const source = await service.saveCategory({ name: '原分类', sortOrder: 0 });
    const target = await service.saveCategory({ name: '目标分类', sortOrder: 1 });
    const first = await service.saveCategory({ name: '工具', parentId: source.id, sortOrder: 0 });
    const second = await service.saveCategory({ name: '耗材', parentId: source.id, sortOrder: 1 });

    await expect(
      service.reparentCategories({
        categories: [
          { id: first.id, expectedVersion: first.version },
          { id: second.id, expectedVersion: second.version + 1 }
        ],
        parentId: target.id
      })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
    await expect(repository.getCategory(first.id)).resolves.toMatchObject({ parentId: source.id });
    await expect(repository.getCategory(second.id)).resolves.toMatchObject({ parentId: source.id });
  });
});
```

- [ ] **Step 2: 运行测试并确认失败**

Run: `npm --prefix cloudfunctions/inventory-api test -- catalog-service.test.ts`

Expected: FAIL，`CatalogService.reparentCategories` 不存在。

- [ ] **Step 3: 添加严格的批量输入解析**

在 `catalog-service.ts` 的类定义前增加：

```ts
interface CategoryVersionInput {
  id: string;
  expectedVersion: number;
}

function categoryVersionInputs(value: unknown): CategoryVersionInput[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 50) {
    throw new DomainError('VALIDATION_FAILED', '请选择 1 至 50 个二级分类');
  }
  const result = value.map((entry) => {
    const input = asRecord(entry);
    const version = expectedVersion(input.expectedVersion);
    if (version === undefined) throw new DomainError('VALIDATION_FAILED', '数据版本无效');
    return {
      id: requiredString(input.id, '缺少分类 ID', 64),
      expectedVersion: version
    };
  });
  if (new Set(result.map((entry) => entry.id)).size !== result.length) {
    throw new DomainError('VALIDATION_FAILED', '分类不能重复选择');
  }
  return result;
}
```

- [ ] **Step 4: 实现批量归属事务**

在 `CatalogService` 中加入：

```ts
async reparentCategories(payload: unknown) {
  const input = asRecord(payload);
  const requested = categoryVersionInputs(input.categories);
  const parentId = optionalString(input.parentId, 64) || undefined;
  const initialCategories = await this.repository.listCategories(true);

  return this.repository.runTransaction(async (transaction) => {
    const now = new Date();
    const registry = await loadCatalogRegistry(transaction, initialCategories, now);
    const target = parentId ? await transaction.getCategory(parentId) : null;
    const items = parentId ? [] : await transaction.listItems(true);
    const selected = await Promise.all(
      requested.map((entry) => transaction.getCategory(entry.id))
    );
    if (selected.some((category) => !category)) {
      throw new DomainError('NOT_FOUND', '所选分类不存在');
    }
    const categories = selected as Category[];
    categories.forEach((category, index) => {
      const entry = requested[index];
      assertVersion(category.version, entry?.expectedVersion);
      if (!category.enabled || !category.parentId) {
        throw new DomainError('STATE_CONFLICT', '只能调整启用的二级分类');
      }
    });
    const sourceParentIds = new Set(categories.map((category) => category.parentId));
    if (sourceParentIds.size !== 1) {
      throw new DomainError('STATE_CONFLICT', '所选二级分类必须来自同一个一级分类');
    }
    const sourceParentId = categories[0]?.parentId ?? '';
    if (parentId) {
      if (!target?.enabled || target.parentId) {
        throw new DomainError('STATE_CONFLICT', '目标必须是启用的一级分类');
      }
      if (parentId === sourceParentId) {
        throw new DomainError('STATE_CONFLICT', '分类已经位于该一级分类下');
      }
    } else {
      const selectedIds = new Set(categories.map((category) => category.id));
      if (items.some((item) => selectedIds.has(item.categoryId))) {
        throw new DomainError('STATE_CONFLICT', '含物品的二级分类不能提升为一级分类');
      }
    }

    let claims = categoryClaimState(registry);
    for (const category of categories) {
      claims = releaseCategoryClaim(
        claims,
        categoryClaimKey(category.parentId, category.name),
        category.id
      );
    }
    for (const category of categories) {
      const nextKey = categoryClaimKey(parentId, category.name);
      if (categoryClaimOwners(claims, nextKey).length > 0) {
        throw new DomainError('STATE_CONFLICT', '目标层级已存在同名分类');
      }
      claims = reserveCategoryClaim(claims, nextKey, category.id);
    }

    const updated = categories.map<Category>((category) => ({
      id: category.id,
      name: category.name,
      ...(parentId ? { parentId } : {}),
      sortOrder: category.sortOrder,
      enabled: category.enabled,
      version: category.version + 1,
      createdAt: category.createdAt,
      updatedAt: now
    }));
    await Promise.all(updated.map((category) => transaction.saveCategory(category)));
    await transaction.saveCatalogRegistry({
      ...claims,
      version: registry.version + 1,
      updatedAt: now
    });
    return updated.map(serializeCategory);
  });
}
```

- [ ] **Step 5: 注册动作并验证**

在 `cloudfunctions/inventory-api/src/index.ts` 加入：

```ts
'categories.reparentMany': (payload) => catalog.reparentCategories(payload),
```

Run: `npm --prefix cloudfunctions/inventory-api run verify`

Expected: 云函数类型检查、全部测试和构建通过；新增批量测试全部 PASS。

- [ ] **Step 6: 提交批量归属事务**

```bash
git add cloudfunctions/inventory-api/src/services/catalog-service.ts cloudfunctions/inventory-api/src/index.ts cloudfunctions/inventory-api/test/catalog-service.test.ts
git commit -m "feat(cloud): 添加分类批量归属"
```

### Task 4: 建立分类锚点纯状态

**Files:**
- Create: `miniprogram/pages/categories/category-navigation.ts`
- Create: `tests/category-navigation.test.ts`

- [ ] **Step 1: 写纯函数失败测试**

创建 `tests/category-navigation.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import type { CategoryGroup } from '../miniprogram/utils/category-tree';
import {
  ADD_CHILD_CATEGORY_VALUE,
  ADD_ROOT_CATEGORY_VALUE,
  findActiveGroupId,
  groupAnchorId,
  resolveActiveGroupId,
  type GroupOffset
} from '../miniprogram/pages/categories/category-navigation';

const group = (id: string): CategoryGroup => ({ id, name: id, category: null, items: [] });

describe('分类锚点导航', () => {
  it('固定区分两级新增入口', () => {
    expect(ADD_ROOT_CATEGORY_VALUE).toBe('__add_root__');
    expect(ADD_CHILD_CATEGORY_VALUE).toBe('__add_child__');
  });
  it('保留有效二级选择并回退首组', () => {
    const groups = [group('__legacy__'), group('child-a')];
    expect(resolveActiveGroupId(groups, 'child-a')).toBe('child-a');
    expect(resolveActiveGroupId(groups, 'missing')).toBe('__legacy__');
    expect(resolveActiveGroupId([], 'child-a')).toBe('');
  });
  it('生成锚点并按滚动阈值反选分组', () => {
    const offsets: GroupOffset[] = [
      { id: 'child-a', top: 0 },
      { id: 'child-b', top: 260 }
    ];
    expect(groupAnchorId('child-a')).toBe('category-group-child-a');
    expect(findActiveGroupId(offsets, 250, 16)).toBe('child-b');
    expect(findActiveGroupId([], 250, 16)).toBe('');
  });
});
```

- [ ] **Step 2: 运行测试并确认失败**

Run: `npx vitest run tests/category-navigation.test.ts`

Expected: FAIL，模块不存在。

- [ ] **Step 3: 创建纯导航模块**

创建 `miniprogram/pages/categories/category-navigation.ts`：

```ts
import type { CategoryGroup } from '../../utils/category-tree';

export const ADD_ROOT_CATEGORY_VALUE = '__add_root__';
export const ADD_CHILD_CATEGORY_VALUE = '__add_child__';

export interface GroupOffset { id: string; top: number }

export function resolveActiveGroupId(groups: readonly CategoryGroup[], preferredId: string): string {
  return groups.some((group) => group.id === preferredId) ? preferredId : (groups[0]?.id ?? '');
}

export function groupAnchorId(groupId: string): string {
  return `category-group-${groupId}`;
}

export function findActiveGroupId(
  offsets: readonly GroupOffset[],
  scrollTop: number,
  threshold = 16
): string {
  let activeId = offsets[0]?.id ?? '';
  for (const offset of offsets) {
    if (offset.top > scrollTop + threshold) break;
    activeId = offset.id;
  }
  return activeId;
}

```

- [ ] **Step 4: 验证并提交**

Run: `npx vitest run tests/category-navigation.test.ts`

Expected: 3 个测试全部 PASS。

```bash
git add miniprogram/pages/categories/category-navigation.ts tests/category-navigation.test.ts
git commit -m "feat(miniprogram): 添加分类锚点导航状态"
```

### Task 5: 注册 TDesign 组件并锁定页面契约

**Files:**
- Modify: `miniprogram/pages/categories/index.json`
- Modify: `tests/category-template.test.ts`

- [ ] **Step 1: 写配置与样式约束失败测试**

在 `tests/category-template.test.ts` 的 `template` 常量后加入：

```ts
const style = readFileSync(
  resolve(import.meta.dirname, '../miniprogram/pages/categories/index.wxss'),
  'utf8'
);
const config = JSON.parse(
  readFileSync(
    resolve(import.meta.dirname, '../miniprogram/pages/categories/index.json'),
    'utf8'
  )
) as {
  navigationBarTitleText: string;
  usingComponents: Record<string, string>;
};
```

然后加入测试：

```ts
it('注册分类工作台所需的 TDesign 官方组件', () => {
  expect(config.navigationBarTitleText).toBe('分类');
  expect(config.usingComponents).toMatchObject({
    't-side-bar': 'tdesign-miniprogram/side-bar/side-bar',
    't-side-bar-item': 'tdesign-miniprogram/side-bar-item/side-bar-item',
    't-tabs': 'tdesign-miniprogram/tabs/tabs',
    't-tab-panel': 'tdesign-miniprogram/tab-panel/tab-panel',
    't-segmented': 'tdesign-miniprogram/segmented/segmented',
    't-checkbox': 'tdesign-miniprogram/checkbox/checkbox',
    't-checkbox-group': 'tdesign-miniprogram/checkbox-group/checkbox-group',
    't-picker': 'tdesign-miniprogram/picker/picker',
    't-picker-item': 'tdesign-miniprogram/picker-item/picker-item',
    't-dialog': 'tdesign-miniprogram/dialog/dialog'
  });
});

it('不覆盖 SideBar 与 Tabs 内部结构', () => {
  expect(style).not.toMatch(/\.t-(side-bar|tabs|segmented)(?:__|--)/);
  expect(template).not.toMatch(/t-class-(item|active|track)=/);
});
```

- [ ] **Step 2: 运行测试并确认失败**

Run: `npx vitest run tests/category-template.test.ts`

Expected: FAIL，标题或新增 TDesign 组件尚未配置。

- [ ] **Step 3: 更新页面组件配置**

把 `miniprogram/pages/categories/index.json` 改为：

```json
{
  "navigationBarTitleText": "分类",
  "enablePullDownRefresh": true,
  "backgroundTextStyle": "dark",
  "usingComponents": {
    "t-button": "tdesign-miniprogram/button/button",
    "t-icon": "tdesign-miniprogram/icon/icon",
    "t-loading": "tdesign-miniprogram/loading/loading",
    "t-search": "tdesign-miniprogram/search/search",
    "t-side-bar": "tdesign-miniprogram/side-bar/side-bar",
    "t-side-bar-item": "tdesign-miniprogram/side-bar-item/side-bar-item",
    "t-tabs": "tdesign-miniprogram/tabs/tabs",
    "t-tab-panel": "tdesign-miniprogram/tab-panel/tab-panel",
    "t-segmented": "tdesign-miniprogram/segmented/segmented",
    "t-checkbox": "tdesign-miniprogram/checkbox/checkbox",
    "t-checkbox-group": "tdesign-miniprogram/checkbox-group/checkbox-group",
    "t-picker": "tdesign-miniprogram/picker/picker",
    "t-picker-item": "tdesign-miniprogram/picker-item/picker-item",
    "t-dialog": "tdesign-miniprogram/dialog/dialog"
  }
}
```

- [ ] **Step 4: 验证并提交配置**

Run: `npx vitest run tests/category-template.test.ts`

Expected: 新配置测试 PASS；现有 `wx:else` 邻接回归测试继续 PASS。

```bash
git add miniprogram/pages/categories/index.json tests/category-template.test.ts
git commit -m "feat(miniprogram): 注册分类工作台组件"
```

### Task 6: 实现受控导航、折叠和滚动同步

**Files:**
- Modify: `miniprogram/pages/categories/index.ts`
- Modify: `tests/category-mutation-contract.test.ts`

- [ ] **Step 1: 写页面交互失败测试**

把测试接口扩展为：

```ts
interface CategoryPageDefinition {
  data: Record<string, unknown>;
  groupOffsets: Array<{ id: string; top: number }>;
  scrollSyncLocked: boolean;
  saveCategory(): Promise<void>;
  closeEditor(): void;
  toggleRootSidebar(): void;
  onRootCategoryClick(event: WechatMiniprogram.CustomEvent<{ value: string }>): void;
  onGroupTabClick(event: WechatMiniprogram.CustomEvent<{ value: string }>): void;
  onGroupScroll(event: WechatMiniprogram.CustomEvent<{ scrollTop: number }>): void;
  onItemViewChange(event: WechatMiniprogram.CustomEvent<{ value: string | number }>): void;
  measureGroupOffsets(): void;
}

interface CategoryPageInstance extends CategoryPageDefinition {
  setData(update: Record<string, unknown>, callback?: () => void): void;
  getTabBar(): null;
}
```

把 `createCategoryPage` 返回对象中的页面宿主实现改为：

```ts
return {
  ...definition,
  data,
  getTabBar: () => null,
  setData(update, callback) {
    Object.assign(data, update);
    callback?.();
  }
};
```

然后加入：

```ts
it('折叠侧栏不改变两级选择', async () => {
  const page = await createCategoryPage();
  Object.assign(page.data, { sidebarCollapsed: false, selectedRootId: 'root-a', activeGroupId: 'child-a' });
  page.toggleRootSidebar();
  expect(page.data).toMatchObject({ sidebarCollapsed: true, selectedRootId: 'root-a', activeGroupId: 'child-a' });
});

it('两级新增特殊项不污染受控选择', async () => {
  const page = await createCategoryPage();
  Object.assign(page.data, { selectedRootId: 'root-a', activeGroupId: 'child-a', saving: false });
  page.onRootCategoryClick({ detail: { value: '__add_root__' } } as WechatMiniprogram.CustomEvent<{ value: string }>);
  expect(page.data).toMatchObject({ selectedRootId: 'root-a', editorVisible: true, editorLevel: 'root' });
  page.closeEditor();
  page.onGroupTabClick({ detail: { value: '__add_child__' } } as WechatMiniprogram.CustomEvent<{ value: string }>);
  expect(page.data).toMatchObject({ activeGroupId: 'child-a', editorLevel: 'child', editorParentId: 'root-a' });
});

it('普通 Tab 定位锚点，用户滚动反向同步 Tab', async () => {
  const page = await createCategoryPage();
  Object.assign(page.data, { groups: [{ id: 'child-a' }, { id: 'child-b' }], activeGroupId: 'child-a' });
  page.onGroupTabClick({ detail: { value: 'child-b' } } as WechatMiniprogram.CustomEvent<{ value: string }>);
  expect(page.data).toMatchObject({ activeGroupId: 'child-b', scrollIntoView: 'category-group-child-b' });
  page.scrollSyncLocked = false;
  page.groupOffsets = [{ id: 'child-a', top: 0 }, { id: 'child-b', top: 220 }];
  page.onGroupScroll({ detail: { scrollTop: 10 } } as WechatMiniprogram.CustomEvent<{ scrollTop: number }>);
  expect(page.data).toMatchObject({ activeGroupId: 'child-a', scrollIntoView: '' });
});

it('物品视图默认列表并在切换宫格后保留导航和搜索状态', async () => {
  const page = await createCategoryPage();
  const measure = vi.spyOn(page, 'measureGroupOffsets').mockImplementation(() => undefined);
  Object.assign(page.data, {
    selectedRootId: 'root-a',
    activeGroupId: 'child-a',
    keyword: '网线'
  });

  expect(page.data.itemViewMode).toBe('list');
  page.onItemViewChange({
    detail: { value: 'grid' }
  } as WechatMiniprogram.CustomEvent<{ value: string }>);

  expect(page.data).toMatchObject({
    itemViewMode: 'grid',
    selectedRootId: 'root-a',
    activeGroupId: 'child-a',
    keyword: '网线'
  });
  expect(measure).toHaveBeenCalledTimes(1);
});
```

- [ ] **Step 2: 运行测试并确认失败**

Run: `npx vitest run tests/category-mutation-contract.test.ts`

Expected: FAIL，导航、滚动或物品视图切换方法不存在。

- [ ] **Step 3: 添加导航状态和完整事件方法**

在 `index.ts` 的 `EditorLevel` 后增加固定视图类型和 TDesign Segmented 选项：

```ts
type ItemViewMode = 'list' | 'grid';

const ITEM_VIEW_OPTIONS: Array<{ label: string; value: ItemViewMode }> = [
  { label: '列表', value: 'list' },
  { label: '宫格', value: 'grid' }
];
```

导入 Task 4 的纯函数与 `CategoryWorkbenchSnapshot`，为 Page 增加实例字段：

```ts
groupOffsets: [] as GroupOffset[],
lastGroupScrollTop: 0,
scrollSyncLocked: false,
scrollUnlockTimer: undefined as ReturnType<typeof setTimeout> | undefined,
```

在 data 中加入：

```ts
sidebarCollapsed: false,
activeGroupId: '',
scrollIntoView: '',
selectableChildCount: 0,
itemViewMode: 'list' as ItemViewMode,
itemViewOptions: ITEM_VIEW_OPTIONS,
```

加入以下方法：

```ts
toggleRootSidebar() {
  this.setData({ sidebarCollapsed: !this.data.sidebarCollapsed });
},
onItemViewChange(event: WechatMiniprogram.CustomEvent<{ value: string | number }>) {
  const value = String(event.detail.value);
  if (value !== 'list' && value !== 'grid') return;
  if (value === this.data.itemViewMode) return;
  this.setData({ itemViewMode: value as ItemViewMode }, () => this.measureGroupOffsets());
},
onRootCategoryClick(event: WechatMiniprogram.CustomEvent<{ value: string }>) {
  const value = String(event.detail.value);
  if (value === ADD_ROOT_CATEGORY_VALUE) return this.openRootEditor();
  if (value !== this.data.selectedRootId) {
    this.setData({ activeGroupId: '' });
    this.applyProjection(value);
  }
},
onGroupTabClick(event: WechatMiniprogram.CustomEvent<{ value: string }>) {
  const value = String(event.detail.value);
  if (value === ADD_CHILD_CATEGORY_VALUE) return this.openChildEditor();
  if (!this.data.groups.some((group) => group.id === value)) return;
  this.lockGroupScrollSync();
  this.setData({ activeGroupId: value, scrollIntoView: groupAnchorId(value) });
},
lockGroupScrollSync() {
  this.scrollSyncLocked = true;
  if (this.scrollUnlockTimer !== undefined) clearTimeout(this.scrollUnlockTimer);
  this.scrollUnlockTimer = setTimeout(() => {
    this.scrollSyncLocked = false;
    this.scrollUnlockTimer = undefined;
  }, 400);
},
onGroupScroll(event: WechatMiniprogram.CustomEvent<{ scrollTop: number }>) {
  this.lastGroupScrollTop = event.detail.scrollTop;
  if (this.scrollSyncLocked) return;
  const activeGroupId = findActiveGroupId(this.groupOffsets, event.detail.scrollTop, 16);
  if (activeGroupId && activeGroupId !== this.data.activeGroupId) {
    this.setData({ activeGroupId, scrollIntoView: '' });
  }
},
measureGroupOffsets() {
  if (typeof wx.createSelectorQuery !== 'function' || this.data.groups.length === 0) {
    this.groupOffsets = [];
    return;
  }
  const query = wx.createSelectorQuery().in(this);
  query.select('.group-scroll').boundingClientRect();
  query.selectAll('.category-group').boundingClientRect();
  query.exec((results) => {
    const scrollRect = results[0] as WechatMiniprogram.BoundingClientRectCallbackResult | undefined;
    const groupRects = results[1] as WechatMiniprogram.BoundingClientRectCallbackResult[] | undefined;
    if (!scrollRect || !groupRects || groupRects.length !== this.data.groups.length) {
      this.groupOffsets = [];
      return;
    }
    this.groupOffsets = groupRects
      .map((rect, index) => ({
        id: this.data.groups[index]?.id ?? '',
        top: rect.top - scrollRect.top + this.lastGroupScrollTop
      }))
      .filter((offset) => Boolean(offset.id));
  });
},
```

- [ ] **Step 4: 统一快照写入并释放计时器**

新增：

```ts
applySnapshot(snapshot: CategoryWorkbenchSnapshot, keyword = this.data.keyword) {
  const activeGroupId = resolveActiveGroupId(snapshot.groups, this.data.activeGroupId);
  this.setData(
    {
      loading: false,
      loadFailed: false,
      ...snapshot,
      keyword,
      activeGroupId,
      scrollIntoView: activeGroupId ? groupAnchorId(activeGroupId) : '',
      selectableChildCount: snapshot.groups.filter((group) => Boolean(group.category)).length
    },
    () => this.measureGroupOffsets()
  );
},
onUnload() {
  if (this.scrollUnlockTimer !== undefined) clearTimeout(this.scrollUnlockTimer);
},
```

把 `load` 成功分支最后的 `this.setData(...)` 改为 `this.applySnapshot(snapshot)`；并把三个本地投影方法改为：

```ts
applyProjection(selectedRootId?: string, keyword?: string) {
  const nextRootId = selectedRootId ?? this.data.selectedRootId;
  const nextKeyword = keyword ?? this.data.keyword;
  this.applySnapshot(
    buildWorkbenchSnapshot(
      nextRootId,
      this.data.allCategories,
      this.data.allItems,
      nextKeyword
    ),
    nextKeyword
  );
},
applyItemResult(item: Item) {
  this.loadEpoch += 1;
  this.applySnapshot(
    applyItemMutation(
      this.data.selectedRootId,
      this.data.allCategories,
      this.data.allItems,
      this.data.keyword,
      item
    )
  );
},
applyCategoryResult(category: Category) {
  this.loadEpoch += 1;
  this.applySnapshot(
    applyCategoryMutation(
      this.data.selectedRootId,
      this.data.allCategories,
      this.data.allItems,
      this.data.keyword,
      category
    )
  );
},
```

- [ ] **Step 5: 验证并提交导航控制器**

Run: `npx vitest run tests/category-navigation.test.ts tests/category-mutation-contract.test.ts tests/category-workbench-state.test.ts && npm run typecheck`

Expected: 三个测试文件和类型检查全部 PASS；视图切换只修改 `itemViewMode` 并重新测量锚点。

```bash
git add miniprogram/pages/categories/index.ts tests/category-mutation-contract.test.ts
git commit -m "feat(miniprogram): 实现分类导航与物品视图状态"
```

### Task 7: 实现停用、永久删除与批量归属页面控制器

**Files:**
- Modify: `miniprogram/pages/categories/index.ts`
- Modify: `tests/category-mutation-contract.test.ts`

- [ ] **Step 1: 写动作分离和批量状态失败测试**

给 `CategoryPageDefinition` 增加：

```ts
openDeleteDialog(event: WechatMiniprogram.BaseEvent): void;
confirmDeleteCategory(): Promise<void>;
submitBatchReparent(): Promise<void>;
```

然后在 mutation 测试加入：

```ts
it('停用和永久删除调用不同动作', async () => {
  callApiMock
    .mockResolvedValueOnce({ ok: true, data: { id: 'child-a' } })
    .mockResolvedValueOnce({ ok: true, data: [] })
    .mockResolvedValueOnce({ ok: true, data: [] });
  const page = await createCategoryPage();
  Object.assign(page.data, {
    allCategories: [{ id: 'child-a', name: '工具', parentId: 'root-a', version: 2 }],
    busyCategories: {}, confirmingCategories: {}
  });
  page.openDeleteDialog({ currentTarget: { dataset: { id: 'child-a' } } } as never);
  expect(page.data).toMatchObject({ deleteDialogVisible: true, pendingDeleteId: 'child-a' });
  await page.confirmDeleteCategory();
  expect(callApiMock).toHaveBeenCalledWith('categories.delete', { id: 'child-a', expectedVersion: 2 });
});

it('批量勾选后提交版本化分类列表和目标一级分类', async () => {
  callApiMock
    .mockResolvedValueOnce({ ok: true, data: [] })
    .mockResolvedValueOnce({ ok: true, data: [] })
    .mockResolvedValueOnce({ ok: true, data: [] });
  const page = await createCategoryPage();
  Object.assign(page.data, {
    allCategories: [
      { id: 'child-a', name: '工具', parentId: 'root-a', version: 2, enabled: true },
      { id: 'child-b', name: '耗材', parentId: 'root-a', version: 3, enabled: true }
    ],
    selectedChildIds: ['child-a', 'child-b'], targetPickerValue: ['root-b'], batchSubmitting: false
  });
  await page.submitBatchReparent();
  expect(callApiMock).toHaveBeenCalledWith('categories.reparentMany', {
    categories: [
      { id: 'child-a', expectedVersion: 2 },
      { id: 'child-b', expectedVersion: 3 }
    ],
    parentId: 'root-b'
  });
});
```

- [ ] **Step 2: 运行测试并确认失败**

Run: `npx vitest run tests/category-mutation-contract.test.ts`

Expected: FAIL，`openDeleteDialog`、`confirmDeleteCategory` 或批量方法不存在。

- [ ] **Step 3: 添加批量页面状态**

在 data 中加入：

```ts
batchMode: false,
selectedChildIds: [] as string[],
targetRootOptions: [] as Array<{ label: string; value: string }>,
targetPickerValue: [] as string[],
targetPickerVisible: false,
batchSubmitting: false,
deleteDialogVisible: false,
pendingDeleteId: '',
deleteDialogTitle: '',
deleteDialogContent: '',
promoteDialogVisible: false,
deleteConfirmButton: { content: '永久删除', theme: 'danger' },
```

把 `onRootCategoryClick` 普通一级分类分支中的 `this.setData({ activeGroupId: '' })` 改为：

```ts
this.setData({
  activeGroupId: '',
  batchMode: false,
  selectedChildIds: [],
  targetPickerValue: [],
  targetPickerVisible: false,
  promoteDialogVisible: false
});
```

加入批量状态方法：

```ts
enterBatchMode() {
  const selectable = this.data.groups.filter((group) => group.category);
  if (selectable.length === 0) return;
  this.setData({ batchMode: true, selectedChildIds: [], targetPickerValue: [] });
},
cancelBatchMode() {
  if (this.data.batchSubmitting) return;
  this.setData({
    batchMode: false,
    selectedChildIds: [],
    targetPickerValue: [],
    targetPickerVisible: false,
    promoteDialogVisible: false
  });
},
onBatchSelectionChange(
  event: WechatMiniprogram.CustomEvent<{ value: Array<string | number | boolean> }>
) {
  const selectableIds = new Set(
    this.data.groups.flatMap((group) => (group.category ? [group.id] : []))
  );
  const selectedChildIds = event.detail.value
    .map(String)
    .filter((id) => selectableIds.has(id));
  this.setData({ selectedChildIds });
},
openTargetPicker() {
  if (this.data.selectedChildIds.length === 0) {
    void wx.showToast({ title: '请先选择二级分类', icon: 'none' });
    return;
  }
  const targetRootOptions = this.data.roots
    .filter((root) => root.id !== this.data.selectedRootId)
    .map((root) => ({ label: root.name, value: root.id }));
  if (targetRootOptions.length === 0) {
    void wx.showToast({ title: '没有其他一级分类', icon: 'none' });
    return;
  }
  this.setData({
    targetRootOptions,
    targetPickerValue: [targetRootOptions[0]?.value ?? ''],
    targetPickerVisible: true
  });
},
onTargetPickerChange(event: WechatMiniprogram.CustomEvent<{ value: string[] }>) {
  this.setData({ targetPickerValue: event.detail.value });
},
closeTargetPicker() {
  if (!this.data.batchSubmitting) this.setData({ targetPickerVisible: false });
},
openPromoteDialog() {
  if (this.data.selectedChildIds.length === 0) {
    void wx.showToast({ title: '请先选择二级分类', icon: 'none' });
    return;
  }
  this.setData({ promoteDialogVisible: true });
},
closePromoteDialog() {
  if (!this.data.batchSubmitting) this.setData({ promoteDialogVisible: false });
},
confirmPromoteSelectedCategories() {
  this.setData({ promoteDialogVisible: false, targetPickerValue: [] });
  void this.submitBatchReparent();
},
```

- [ ] **Step 4: 添加真实删除和批量提交方法**

把现有 `removeCategory` 重命名为 `disableCategory`，保留其 `categories.toggle` 逻辑；新增：

```ts
openDeleteDialog(event: WechatMiniprogram.BaseEvent) {
  const id = String(event.currentTarget.dataset.id);
  const category = this.data.allCategories.find((entry) => entry.id === id);
  if (!category || this.data.busyCategories[id] || this.data.confirmingCategories[id]) return;
  this.setData({
    deleteDialogVisible: true,
    pendingDeleteId: id,
    deleteDialogTitle: `永久删除${category.parentId ? '二级' : '一级'}分类？`,
    deleteDialogContent: category.parentId
      ? '仅没有任何关联物品时可以删除，此操作无法恢复。'
      : '仅没有任何二级分类时可以删除，此操作无法恢复。'
  });
},
closeDeleteDialog() {
  if (!this.data.pendingDeleteId || this.data.busyCategories[this.data.pendingDeleteId]) return;
  this.setData({ deleteDialogVisible: false, pendingDeleteId: '' });
},
async confirmDeleteCategory() {
  const id = this.data.pendingDeleteId;
  const category = this.data.allCategories.find((entry) => entry.id === id);
  if (!category || this.data.busyCategories[id]) return;
  this.setData({ deleteDialogVisible: false, pendingDeleteId: '' });
  this.setCategoryBusy(id, true);
  try {
    const result = await callApi<{ id: string; expectedVersion: number }, { id: string }>(
      'categories.delete',
      { id, expectedVersion: category.version }
    );
    if (!result.ok) return showApiError(result.error);
    await this.load(false);
  } finally {
    this.setCategoryBusy(id, false);
  }
},
async submitBatchReparent() {
  if (this.data.batchSubmitting || this.data.selectedChildIds.length === 0) return;
  const selected = this.data.selectedChildIds
    .map((id) => this.data.allCategories.find((category) => category.id === id))
    .filter((category): category is Category => Boolean(category));
  if (selected.length !== this.data.selectedChildIds.length) {
    void wx.showToast({ title: '分类数据已变化，请刷新', icon: 'none' });
    return;
  }
  this.setData({ batchSubmitting: true });
  try {
    const result = await callApi<
      { categories: Array<{ id: string; expectedVersion: number }>; parentId: string },
      Category[]
    >('categories.reparentMany', {
      categories: selected.map((category) => ({ id: category.id, expectedVersion: category.version })),
      parentId: this.data.targetPickerValue[0] ?? ''
    });
    if (!result.ok) return showApiError(result.error);
    await this.load(false);
    this.setData({
      batchMode: false,
      selectedChildIds: [],
      targetPickerValue: [],
      targetPickerVisible: false
    });
  } finally {
    this.setData({ batchSubmitting: false });
  }
},
```

- [ ] **Step 5: 验证并提交页面业务控制器**

Run: `npx vitest run tests/category-mutation-contract.test.ts tests/category-workbench-state.test.ts && npm run typecheck`

Expected: 动作分离、批量请求、既有保存防重和投影测试全部 PASS。

```bash
git add miniprogram/pages/categories/index.ts tests/category-mutation-contract.test.ts
git commit -m "feat(miniprogram): 添加分类删除与批量归属交互"
```

### Task 8: 完成 TDesign 原生优先模板和布局

**Files:**
- Modify: `miniprogram/pages/categories/index.wxml`
- Modify: `miniprogram/pages/categories/index.wxss`
- Modify: `tests/category-template.test.ts`

- [ ] **Step 1: 写最终模板结构失败测试**

在 `category-template.test.ts` 加入：

```ts
it('使用 SideBar 与外置 Tabs，并在两级末尾提供新增项', () => {
  expect(template).toContain('<t-side-bar');
  expect(template).toContain('value="__add_root__"');
  expect(template).toContain('<t-tabs');
  expect(template).toContain('value="__add_child__"');
  expect(template.indexOf('</t-tabs>')).toBeLessThan(template.indexOf('<scroll-view class="group-scroll"'));
  expect(template).toContain('scroll-into-view="{{scrollIntoView}}"');
  expect(template).toContain('id="category-group-{{group.id}}"');
});

it('侧栏折叠、永久删除和批量归属使用 TDesign 组件', () => {
  expect(template).toContain('icon="{{sidebarCollapsed ? \'chevron-right\' : \'chevron-left\'}}"');
  expect(template).toContain('bind:tap="disableCategory"');
  expect(template).toContain('bind:tap="openDeleteDialog"');
  expect(template).toContain('<t-checkbox');
  expect(template).toContain('<t-checkbox-group');
  expect(template).toContain('<t-picker');
  expect(template).toContain('<t-picker-item');
  expect(template).toContain('<t-dialog');
  expect(template).toContain('bind:tap="openTargetPicker"');
  expect(template).toContain('bind:tap="openPromoteDialog"');
});

it('标题为分类且不保留旧自制导航', () => {
  expect(template).toContain('<view class="header-title">分类</view>');
  expect(template).not.toContain('class="header-add"');
  expect(template).not.toContain('class="root-entry');
  expect(style).not.toContain('.root-entry');
  expect(style).not.toContain('.sidebar-add');
});

it('物品双视图使用受控 TDesign Segmented 并复用同一份物品节点', () => {
  expect(template).toContain('<t-segmented');
  expect(template).toContain('value="{{itemViewMode}}"');
  expect(template).toContain('options="{{itemViewOptions}}"');
  expect(template).toContain('bind:change="onItemViewChange"');
  expect(template).toContain("class=\"item-stack {{itemViewMode === 'grid' ? 'grid' : 'list'}}\"");
  expect(template.match(/wx:for="{{group.items}}"/g)).toHaveLength(1);
  expect(style).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))');
  expect(style).not.toContain('repeat(3');
});
```

- [ ] **Step 2: 运行测试并确认失败**

Run: `npx vitest run tests/category-template.test.ts`

Expected: FAIL，当前模板仍是自制侧栏且标题为“分类与库存”。

- [ ] **Step 3: 替换双栏导航和工具栏结构**

将 `index.wxml` 第 38 至 75 行替换为以下前缀；替换后的最后一个节点是打开的 `group-scroll`，当前第 76 行的搜索空态紧接其后：

```xml
<view wx:if="{{roots.length > 0}}" class="workbench-body">
  <view class="root-sidebar-shell {{sidebarCollapsed ? 'collapsed' : ''}}">
    <view class="sidebar-toggle-row">
      <text wx:if="{{!sidebarCollapsed}}">一级分类</text>
      <t-button
        variant="text"
        shape="circle"
        size="small"
        icon="{{sidebarCollapsed ? 'chevron-right' : 'chevron-left'}}"
        aria-label="{{sidebarCollapsed ? '展开一级分类' : '收起一级分类'}}"
        bind:tap="toggleRootSidebar"
      />
    </view>
    <t-side-bar wx:if="{{!sidebarCollapsed}}" value="{{selectedRootId}}" bind:click="onRootCategoryClick">
      <t-side-bar-item wx:for="{{roots}}" wx:key="id" value="{{item.id}}" label="{{item.name}}" />
      <t-side-bar-item value="__add_root__" label="一级分类" icon="add" />
    </t-side-bar>
  </view>

  <view class="group-pane">
    <view class="group-toolbar">
      <view class="group-toolbar-copy">
        <view class="selected-root-name">{{selectedRootName}}</view>
        <view class="selected-root-meta">{{visibleItemCount}} 件匹配物品</view>
      </view>
      <view class="group-toolbar-controls">
        <t-segmented
          class="item-view-switch"
          value="{{itemViewMode}}"
          options="{{itemViewOptions}}"
          bind:change="onItemViewChange"
        />
        <view class="root-manage-actions">
          <t-button size="small" variant="text" data-id="{{selectedRootId}}" bind:tap="editCategory">编辑</t-button>
          <t-button size="small" variant="text" data-id="{{selectedRootId}}" bind:tap="disableCategory">停用</t-button>
          <t-button size="small" theme="danger" variant="text" data-id="{{selectedRootId}}" bind:tap="openDeleteDialog">删除</t-button>
          <t-button size="small" variant="outline" disabled="{{selectableChildCount === 0}}" bind:tap="enterBatchMode">批量</t-button>
        </view>
      </view>
    </view>
    <t-tabs value="{{activeGroupId}}" swipeable="{{false}}" space-evenly="{{false}}" bind:click="onGroupTabClick">
      <t-tab-panel wx:for="{{groups}}" wx:key="id" value="{{item.id}}" label="{{item.name}}" />
      <t-tab-panel value="__add_child__" label="二级分类" icon="add" />
    </t-tabs>
    <scroll-view
      class="group-scroll"
      scroll-y
      enhanced
      show-scrollbar="{{false}}"
      scroll-with-animation
      scroll-into-view="{{scrollIntoView}}"
      bind:scroll="onGroupScroll"
    >
```

把当前 `content-safe` 后的两个闭合节点改为三个，依次关闭 `group-scroll`、`group-pane` 和 `workbench-body`：

```xml
      <view class="content-safe" />
    </scroll-view>
  </view>
</view>
```

- [ ] **Step 4: 使用完整分组标题与批量操作结构**

把搜索空态和无分类空态改为两个独立判断，使搜索无结果时仍渲染全部二级分组：

```xml
<view wx:if="{{keyword && visibleItemCount === 0}}" class="search-empty-note">
  没有匹配“{{keyword}}”的物品；二级分类仍可继续管理。
</view>
<view wx:if="{{groups.length === 0}}" class="content-empty">
  <t-icon name="folder-add" size="56rpx" color="#7f91aa" />
  <view>还没有二级分类</view>
  <text>点击上方“＋”继续建立分类。</text>
</view>
```

把当前 `<block wx:else>`、`category-group` 开始节点和 `group-heading` 替换为：

```xml
<t-checkbox-group
  wx:else
  value="{{selectedChildIds}}"
  bind:change="onBatchSelectionChange"
>
  <view
    wx:for="{{groups}}"
    wx:key="id"
    wx:for-item="group"
    id="category-group-{{group.id}}"
    class="category-group {{group.id === '__legacy__' ? 'legacy' : ''}}"
  >
    <view class="group-heading">
      <t-checkbox wx:if="{{batchMode && group.category}}" value="{{group.id}}" />
      <view class="group-title-copy">
        <view class="group-title">{{group.name}}</view>
        <view class="group-count">{{group.items.length}} 件物品</view>
      </view>
      <view wx:if="{{group.category && !batchMode}}" class="group-actions">
        <t-button size="small" variant="text" data-category-id="{{group.id}}" bind:tap="createItem">物品</t-button>
        <t-button size="small" variant="text" data-id="{{group.id}}" bind:tap="editCategory">编辑</t-button>
        <t-button size="small" variant="text" data-id="{{group.id}}" bind:tap="disableCategory">停用</t-button>
        <t-button size="small" theme="danger" variant="text" data-id="{{group.id}}" bind:tap="openDeleteDialog">删除</t-button>
      </view>
      <view wx:elif="{{!group.category}}" class="legacy-note">编辑物品后迁移</view>
    </view>
```

当前 `group-empty` 到物品卡片末尾没有绑定变化，不修改其内容。把原来的分组尾部：

```xml
        </view>
      </block>
```

改为：

```xml
  </view>
</t-checkbox-group>
```

把页面标题节点精确改为 `<view class="header-title">分类</view>`，删除包含 `openRootEditor` 的整个 `header-add` 节点。

把物品循环外层精确改为下列受控模式类；其内部仍只有一个 `wx:for="{{group.items}}"`：

```xml
<view
  wx:else
  class="item-stack {{itemViewMode === 'grid' ? 'grid' : 'list'}}"
>
```

在 `workbench-body` 后、现有 `editor-mask` 前加入：

```xml
<view wx:if="{{batchMode}}" class="batch-action-bar">
  <text>已选 {{selectedChildIds.length}} 项</text>
  <t-button size="small" variant="outline" bind:tap="cancelBatchMode">取消</t-button>
  <t-button size="small" variant="outline" bind:tap="openPromoteDialog">提升为一级</t-button>
  <t-button size="small" theme="primary" bind:tap="openTargetPicker">移动到一级分类</t-button>
</view>
<t-picker
  visible="{{targetPickerVisible}}"
  value="{{targetPickerValue}}"
  title="移动到一级分类"
  bind:change="onTargetPickerChange"
  bind:confirm="submitBatchReparent"
  bind:cancel="closeTargetPicker"
>
  <t-picker-item options="{{targetRootOptions}}" />
</t-picker>
<t-dialog
  visible="{{deleteDialogVisible}}"
  title="{{deleteDialogTitle}}"
  content="{{deleteDialogContent}}"
  confirm-btn="{{deleteConfirmButton}}"
  cancel-btn="取消"
  bind:confirm="confirmDeleteCategory"
  bind:cancel="closeDeleteDialog"
/>
<t-dialog
  visible="{{promoteDialogVisible}}"
  title="提升为一级分类？"
  content="只有没有任何关联物品的二级分类可以提升；任一项不符合条件时整批不生效。"
  confirm-btn="确认提升"
  cancel-btn="取消"
  bind:confirm="confirmPromoteSelectedCategories"
  bind:cancel="closePromoteDialog"
/>
```

- [ ] **Step 5: 用外层布局样式替换旧导航样式**

删除 `.header-add`、`.root-sidebar`、`.sidebar-label`、`.root-entry*`、`.root-select`、`.root-name`、`.root-actions`、`.root-action`、`.sidebar-add`、`.child-add` 规则，加入：

```css
.root-sidebar-shell {
  --td-side-bar-width: 206rpx;
  display: flex;
  width: 206rpx;
  min-width: 0;
  height: 100%;
  flex: 0 0 206rpx;
  flex-direction: column;
  overflow: hidden;
  border-right: 1rpx solid var(--qyt-border);
  background: var(--td-side-bar-bg-color, #f3f5f8);
  transition: width 180ms ease, flex-basis 180ms ease;
}
.root-sidebar-shell.collapsed { width: 72rpx; flex-basis: 72rpx; }
.sidebar-toggle-row {
  display: flex;
  min-height: 72rpx;
  padding: 4rpx;
  align-items: center;
  justify-content: space-between;
  color: var(--qyt-muted);
  font-size: 20rpx;
  box-sizing: border-box;
}
.sidebar-toggle-row > text { padding-left: 14rpx; white-space: nowrap; }
.root-sidebar-shell.collapsed .sidebar-toggle-row { justify-content: center; }
.root-sidebar-shell t-side-bar { min-height: 0; flex: 1; }
.group-pane { display: flex; min-width: 0; min-height: 0; flex: 1; flex-direction: column; }
.group-pane t-tabs { flex: none; }
.group-scroll { min-width: 0; min-height: 0; flex: 1; }
.group-toolbar { flex-wrap: wrap; }
.group-toolbar-controls {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10rpx;
}
.item-view-switch { flex: none; }
.root-manage-actions {
  display: flex;
  margin-left: auto;
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 4rpx;
}
.search-empty-note {
  margin: 16rpx 18rpx 0;
  padding: 16rpx 18rpx;
  border-radius: 12rpx;
  background: #eef4fc;
  color: var(--qyt-muted);
  font-size: 21rpx;
}
.batch-action-bar {
  position: fixed;
  right: 24rpx;
  bottom: calc(132rpx + env(safe-area-inset-bottom));
  left: 24rpx;
  z-index: 110;
  display: flex;
  padding: 14rpx 18rpx;
  align-items: center;
  gap: 10rpx;
  border: 1rpx solid var(--qyt-border);
  border-radius: 20rpx;
  background: #fff;
  box-shadow: 0 12rpx 36rpx rgb(25 39 59 / 14%);
}
.batch-action-bar > text { min-width: 104rpx; color: var(--qyt-muted); font-size: 21rpx; }

.item-stack.grid {
  display: grid;
  padding: 14rpx 18rpx 0;
  gap: 14rpx;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.item-stack.grid .inventory-card {
  min-width: 0;
  padding: 12rpx;
  overflow: hidden;
  border: 1rpx solid var(--qyt-border);
  border-radius: 18rpx;
}
.item-stack.grid .inventory-card:last-child { border-bottom: 1rpx solid var(--qyt-border); }
.item-stack.grid .item-summary { display: block; min-height: 0; }
.item-stack.grid .item-photo { width: 100%; height: 180rpx; border-radius: 14rpx; }
.item-stack.grid .item-copy { margin-top: 10rpx; }
.item-stack.grid .item-summary > t-icon { display: none; }
.item-stack.grid .quantity-row,
.item-stack.grid .serialized-row {
  min-height: 0;
  flex-direction: column;
  align-items: stretch;
  gap: 8rpx;
}
.item-stack.grid .stock-caption { text-align: center; }
.item-stack.grid .quantity-controls { justify-content: space-between; gap: 4rpx; }
.item-stack.grid .quantity-action { width: 60rpx; height: 60rpx; }
.item-stack.grid .quantity-value { min-width: 0; height: 60rpx; flex: 1; }
.item-stack.grid .serialized-count { justify-content: center; }
.item-stack.grid .serialized-actions { width: 100%; }
.item-stack.grid .serialized-action { min-width: 0; height: 60rpx; flex: 1; }
.item-stack.grid .item-manage { justify-content: space-between; }
.item-stack.grid .item-manage-action { min-width: 0; height: 60rpx; flex: 1; }
```

不得添加 `.t-side-bar__*`、`.t-tabs__*`、`.t-segmented__*` 或其他 TDesign 内部 DOM 选择器。

- [ ] **Step 6: 验证并提交最终布局**

Run: `npx vitest run tests/category-template.test.ts tests/category-mutation-contract.test.ts tests/custom-tab-bar.test.ts && npm run lint:style && npm run typecheck`

Expected: 模板、物品双视图、交互、底部导航、Stylelint 和 TypeScript 全部 PASS。

```bash
git add miniprogram/pages/categories/index.wxml miniprogram/pages/categories/index.wxss tests/category-template.test.ts
git commit -m "feat(miniprogram): 完成分类锚点与物品双视图"
```

### Task 9: 完整验证与微信开发者工具验收

**Files:**
- Review: `cloudfunctions/inventory-api/src/repositories/inventory-repository.ts`
- Review: `cloudfunctions/inventory-api/src/repositories/cloudbase-inventory-repository.ts`
- Review: `cloudfunctions/inventory-api/src/services/catalog-service.ts`
- Review: `cloudfunctions/inventory-api/src/index.ts`
- Review: `miniprogram/pages/categories/category-navigation.ts`
- Review: `miniprogram/pages/categories/index.{json,ts,wxml,wxss}`

- [ ] **Step 1: 检查差异和禁止模式**

```bash
git diff --check
rg -n '分类与库存' miniprogram/pages/categories/index.json miniprogram/pages/categories/index.wxml
rg -n '\.t-(side-bar|tabs|segmented)(?:__|--)' miniprogram/pages/categories/index.wxss
rg -n 'bind:tap="removeCategory"' miniprogram/pages/categories/index.wxml
rg -n 'setStorage.*itemViewMode|itemViewMode.*setStorage' miniprogram/pages/categories/index.ts
```

Expected: 五条命令均无错误；后四条搜索无命中。

- [ ] **Step 2: 运行完整自动化验证**

Run: `npm run verify`

Expected: 根项目 TypeScript、ESLint、Stylelint、Prettier、Vitest以及云函数类型检查、Vitest、构建全部通过。

- [ ] **Step 3: 重新部署云函数**

在微信开发者工具中右键 `cloudfunctions/inventory-api`，选择“上传并部署：云端安装依赖”；等待部署成功后打开云函数日志。

Expected: 部署成功，调用 `categories.list` 不出现未知操作或初始化错误。

- [ ] **Step 4: 重新编译并验收导航**

点击“普通编译”，打开“分类”Tab，依次验证：

1. 原生标题和页面主标题均为“分类”。
2. 左侧为 TDesign SideBar，末尾纯“＋”打开一级编辑器且不改变当前选择。
3. 内嵌箭头可收起/展开左栏，右栏宽度变化且两级选择不变。
4. 右侧 TDesign Tabs 始终位于滚动内容上方；点击定位、手动滚动反选均无抖动。
5. 二级 Tabs 末尾纯“＋”在当前一级分类下打开编辑器。
6. TDesign Segmented 默认选中“列表”；切换“宫格”后所有二级分组变为双列，切回“列表”后恢复纵向卡片。
7. 切换视图不改变当前一级分类、二级 Tab、搜索词或物品顺序，收起侧栏后宫格仍保持双列。

- [ ] **Step 5: 验收停用、删除与批量归属**

使用测试分类依次验证：

1. “停用”后可以从“我的”页恢复；“删除”确认文案明确不可恢复。
2. 含二级分类的一级分类删除失败，含物品的二级分类删除失败，数据保持不变。
3. 空二级分类删除成功，并能在同一父级重新创建同名分类。
4. 勾选多个二级分类后可整体移动到另一个一级分类，原物品仍位于对应二级分类。
5. 空二级分类可批量提升为一级分类；包含物品时整批失败且其他所选分类不移动。
6. 目标重名或版本冲突时整批失败，刷新后状态与云端一致。

- [ ] **Step 6: 验收既有物品与底部导航**

分别在列表和宫格模式确认搜索、物品详情、数量快捷加减、分类编辑弹层防穿透和悬浮胶囊导航均正常；快捷按钮不误触详情，序列化入库/出库、物品编辑与停用从详情页完成，最后一个物品分组可滚动到导航上方。退出分类页再重新进入时默认恢复列表模式。

- [ ] **Step 7: 记录最终状态**

如果验收产生代码修正，按明确路径暂存并提交：

```bash
git add cloudfunctions/inventory-api/src cloudfunctions/inventory-api/test miniprogram/pages/categories tests/category-navigation.test.ts tests/category-template.test.ts tests/category-mutation-contract.test.ts
git diff --cached --check
git commit -m "fix(miniprogram): 修正分类工作台验收问题"
```

没有修正时不创建空提交。最后运行：

```bash
git status --short
git log --oneline -12
```

Expected: 工作树干净，日志包含事务仓储、永久删除、批量归属、导航状态、页面控制器和最终布局的细粒度提交。
