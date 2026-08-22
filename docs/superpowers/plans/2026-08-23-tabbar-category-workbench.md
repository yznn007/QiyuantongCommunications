# TabBar 与分级库存工作台 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为启元通通讯小程序增加“主页、分类、我的”底部导航、两级分类工作台、快捷停用/恢复和列表内库存增减。

**Architecture:** 保留单一 `inventory-api` 云函数和现有库存事务，在分类模型中加入可选 `parentId` 表达两级树。客户端使用原生 `tabBar`，分类页通过纯函数把分类和物品投影为侧栏与分组内容，“我的”负责恢复逻辑删除的数据。

**Tech Stack:** 微信小程序 TypeScript/WXML/WXSS、TDesign MiniProgram、CloudBase、Vitest、ESLint、Stylelint、Prettier。

---

## 文件结构

- `cloudfunctions/inventory-api/src/domain/types.ts`：分类父子关系类型。
- `cloudfunctions/inventory-api/src/services/catalog-service.ts`：两级分类保存、恢复和同级唯一性规则。
- `cloudfunctions/inventory-api/src/services/query-service.ts`：按一级分类查询整个子树物品。
- `cloudfunctions/inventory-api/test/catalog-service.test.ts`：分类层级服务测试。
- `cloudfunctions/inventory-api/test/query-service.test.ts`：分类子树查询与旧数据兼容测试。
- `miniprogram/models/api.ts`：前端分类模型。
- `miniprogram/utils/category-tree.ts`：分类工作台的纯数据投影。
- `tests/category-tree.test.ts`：分类投影测试。
- `miniprogram/app.json`：页面注册与原生底部导航。
- `miniprogram/assets/tab-*.png`：底部导航普通态与选中态图标。
- `miniprogram/pages/categories/index.*`：两级分类与物品工作台。
- `miniprogram/pages/item-form/index.ts`：从工作台预选二级分类。
- `miniprogram/pages/profile/index.*`：管理员状态与停用内容恢复。
- `miniprogram/pages/index/index.*`：主页名称和 Tab 跳转。

### Task 1: 分类层级领域规则

**Files:**
- Modify: `cloudfunctions/inventory-api/src/domain/types.ts`
- Modify: `cloudfunctions/inventory-api/src/services/catalog-service.ts`
- Create: `cloudfunctions/inventory-api/test/catalog-service.test.ts`

- [ ] **Step 1: 写失败测试**

测试必须构造内存仓库并覆盖：一级分类、二级分类、三级分类拒绝、停用父级拒绝、同级重名拒绝、不同父级同名允许、恢复二级分类时父级必须启用。

```ts
it('只允许两级分类且二级分类必须挂到启用的一级分类', async () => {
  const root = await service.saveCategory({ name: '线材', sortOrder: 0 });
  const child = await service.saveCategory({ name: '网线', parentId: root.id, sortOrder: 0 });
  await expect(
    service.saveCategory({ name: '六类线', parentId: child.id, sortOrder: 0 })
  ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
});
```

- [ ] **Step 2: 运行测试并确认失败**

Run: `npm --prefix cloudfunctions/inventory-api test -- catalog-service.test.ts`

Expected: FAIL，返回对象缺少 `parentId` 或服务未拒绝三级分类。

- [ ] **Step 3: 增加分类父级类型和校验**

```ts
export interface Category {
  id: string;
  name: string;
  parentId?: string;
  sortOrder: number;
  enabled: boolean;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}
```

`saveCategory` 读取 `parentId`，父分类必须存在、启用且没有 `parentId`；重名比较键为 `category.parentId ?? ''`。编辑一级分类为二级分类或反向变更时，若已有子分类或关联物品则返回 `STATE_CONFLICT`。`toggleCategory` 恢复二级分类时校验父级启用。

- [ ] **Step 4: 运行分类测试**

Run: `npm --prefix cloudfunctions/inventory-api test -- catalog-service.test.ts`

Expected: 新增测试全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add cloudfunctions/inventory-api/src/domain/types.ts cloudfunctions/inventory-api/src/services/catalog-service.ts cloudfunctions/inventory-api/test/catalog-service.test.ts
git commit -m "feat(api): 支持两级分类"
```

### Task 2: 分类子树物品查询

**Files:**
- Modify: `cloudfunctions/inventory-api/src/services/query-service.ts`
- Create: `cloudfunctions/inventory-api/test/query-service.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
it('按一级分类返回二级分类物品和直接关联的旧物品', async () => {
  const result = await service.listItems({ categoryId: 'root' });
  expect(result.map((item) => item.id)).toEqual(['legacy-item', 'child-item']);
});
```

再覆盖普通 `items.list` 默认隐藏位于停用一级分类或停用二级分类下的物品；`includeDisabled: true` 返回全部数据用于恢复页面。

- [ ] **Step 2: 运行测试并确认失败**

Run: `npm --prefix cloudfunctions/inventory-api test -- query-service.test.ts`

Expected: FAIL，当前查询只匹配完全相同的 `categoryId`。

- [ ] **Step 3: 实现分类子树过滤**

```ts
const categoryById = new Map(categories.map((category) => [category.id, category]));
const childIds = new Set(
  categories.filter((category) => category.parentId === categoryId).map((category) => category.id)
);
const inRequestedTree = (item: Item) =>
  !categoryId || item.categoryId === categoryId || childIds.has(item.categoryId);
const hasEnabledPath = (item: Item) => {
  const category = categoryById.get(item.categoryId);
  if (!category?.enabled) return false;
  return !category.parentId || categoryById.get(category.parentId)?.enabled === true;
};
```

只有 `includeDisabled` 为真时跳过 `hasEnabledPath` 和物品启用状态过滤。

- [ ] **Step 4: 运行云函数全部测试**

Run: `npm --prefix cloudfunctions/inventory-api test`

Expected: 全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add cloudfunctions/inventory-api/src/services/query-service.ts cloudfunctions/inventory-api/test/query-service.test.ts
git commit -m "feat(api): 支持分类子树查询"
```

### Task 3: 前端分类树投影

**Files:**
- Modify: `miniprogram/models/api.ts`
- Create: `miniprogram/utils/category-tree.ts`
- Create: `tests/category-tree.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
it('把二级分类分组并保留一级分类直连的旧物品', () => {
  const groups = buildCategoryGroups('root', categories, items);
  expect(groups.map((group) => group.name)).toEqual(['未分组物品', '网线']);
  expect(groups[0]?.items[0]?.id).toBe('legacy-item');
});
```

测试同时覆盖排序、搜索和停用内容过滤。

- [ ] **Step 2: 运行测试并确认失败**

Run: `npm test -- category-tree.test.ts`

Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现纯函数**

```ts
export interface CategoryGroup {
  id: string;
  name: string;
  category: Category | null;
  items: Item[];
}

export function rootCategories(categories: Category[], includeDisabled = false): Category[];
export function buildCategoryGroups(
  rootId: string,
  categories: Category[],
  items: Item[],
  keyword?: string,
  includeDisabled?: boolean
): CategoryGroup[];
```

根分类和子分类按 `sortOrder`、`name` 稳定排序；旧物品放入固定 ID `__legacy__` 的“未分组物品”组。

- [ ] **Step 4: 运行前端测试**

Run: `npm test -- category-tree.test.ts`

Expected: 全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add miniprogram/models/api.ts miniprogram/utils/category-tree.ts tests/category-tree.test.ts
git commit -m "feat(miniprogram): 添加分类树投影"
```

### Task 4: 原生底部导航与“我的”页面

**Files:**
- Modify: `miniprogram/app.json`
- Create: `miniprogram/assets/tab-home.png`
- Create: `miniprogram/assets/tab-home-active.png`
- Create: `miniprogram/assets/tab-category.png`
- Create: `miniprogram/assets/tab-category-active.png`
- Create: `miniprogram/assets/tab-profile.png`
- Create: `miniprogram/assets/tab-profile-active.png`
- Create: `miniprogram/pages/profile/index.json`
- Create: `miniprogram/pages/profile/index.ts`
- Create: `miniprogram/pages/profile/index.wxml`
- Create: `miniprogram/pages/profile/index.wxss`
- Create: `tests/navigation.test.ts`

- [ ] **Step 1: 写失败测试**

测试读取 `miniprogram/app.json`，断言三个 Tab 的页面、文字和六个图标路径均存在。

```ts
expect(config.tabBar.list.map((item) => item.text)).toEqual(['主页', '分类', '我的']);
```

- [ ] **Step 2: 运行测试并确认失败**

Run: `npm test -- navigation.test.ts`

Expected: FAIL，当前没有 `tabBar` 和 profile 页面。

- [ ] **Step 3: 注册导航和页面**

`tabBar.color` 使用 `#697386`，`selectedColor` 使用 `#0756c7`，背景为 `#ffffff`，顶部标题统一为“启元通通讯”。生成 81×81 的线性 PNG 图标，单文件小于 40KB。

- [ ] **Step 4: 实现停用内容恢复页**

`profile/index.ts` 在 `onShow` 并行请求 `bootstrap`、`categories.list(includeDisabled: true)` 和 `items.list(includeDisabled: true)`，只展示 `enabled === false` 的内容。恢复操作调用现有 `categories.toggle` 或 `items.toggle`，传入 `expectedVersion`，成功后刷新。

- [ ] **Step 5: 运行导航测试与类型检查**

Run: `npm test -- navigation.test.ts && npm run typecheck`

Expected: 全部 PASS。

- [ ] **Step 6: 提交**

```bash
git add miniprogram/app.json miniprogram/assets/tab-*.png miniprogram/pages/profile tests/navigation.test.ts
git commit -m "feat(miniprogram): 添加底部导航与我的页面"
```

### Task 5: 两级分类工作台与快捷库存

**Files:**
- Modify: `miniprogram/pages/categories/index.json`
- Modify: `miniprogram/pages/categories/index.ts`
- Modify: `miniprogram/pages/categories/index.wxml`
- Modify: `miniprogram/pages/categories/index.wxss`
- Modify: `miniprogram/pages/item-form/index.ts`

- [ ] **Step 1: 扩展页面状态和加载流程**

页面状态包含 `roots`、`selectedRootId`、`groups`、`allCategories`、`allItems`、`keyword`、`busyItemId` 和分类编辑弹层字段。`onShow` 并行读取分类与物品后调用 `buildCategoryGroups`，保留当前选中根分类。

- [ ] **Step 2: 实现分类快捷操作**

新增一级分类调用 `categories.save` 且不传 `parentId`；新增二级分类传当前 `selectedRootId`；停用前使用 `wx.showModal`，确认后调用 `categories.toggle`。编辑保留 `expectedVersion`。

- [ ] **Step 3: 实现物品快捷操作**

```ts
async changeQuantity(event: WechatMiniprogram.BaseEvent) {
  const itemId = String(event.currentTarget.dataset.id);
  const delta = Number(event.currentTarget.dataset.delta);
  const item = this.data.allItems.find((value) => value.id === itemId);
  if (!item || item.trackingMode !== 'quantity' || (delta < 0 && item.quantity === 0)) return;
  this.setData({ busyItemId: itemId });
  const result = await callApi('stock.quantity', {
    itemId,
    type: delta > 0 ? 'inbound' : 'outbound',
    quantity: 1,
    expectedVersion: item.version
  }, createRequestId());
  this.setData({ busyItemId: '' });
  if (!result.ok) showApiError(result.error);
  else await this.load();
}
```

物品停用调用 `items.toggle`；新增物品跳转 `/pages/item-form/index?categoryId=<二级分类 ID>`；独立设备跳转现有库存页。

- [ ] **Step 4: 实现双栏 WXML/WXSS**

左侧宽度固定为 `190rpx`，右侧使用独立滚动区；二级分类按组渲染，物品卡内显示图片、名称、编码、数量和按钮。空状态、加载态和安全区均可见。所有点击目标至少 72rpx。

- [ ] **Step 5: 让物品表单预选二级分类**

`onLoad` 保存查询参数 `categoryId`，`loadCategories` 只提供启用的二级分类；编辑旧物品时仍把其当前分类加入选项。新建时优先选中 URL 中的二级分类。

- [ ] **Step 6: 运行类型、样式和格式检查**

Run: `npm run typecheck && npm run lint:ts && npm run lint:style && npm run format:check`

Expected: 全部通过。

- [ ] **Step 7: 提交**

```bash
git add miniprogram/pages/categories miniprogram/pages/item-form/index.ts
git commit -m "feat(miniprogram): 实现分级库存工作台"
```

### Task 6: 主页名称、Tab 跳转与完整验收

**Files:**
- Modify: `miniprogram/pages/index/index.ts`
- Modify: `miniprogram/pages/index/index.wxml`
- Modify: `miniprogram/pages/index/index.wxss`
- Modify: `miniprogram/pages/index/index.json`
- Modify: `README.md`

- [ ] **Step 1: 调整主页名称与导航**

主页授权后的主标题只显示“启元通通讯”；分类入口使用 `wx.switchTab({ url: '/pages/categories/index' })`。不改变未配置管理员和无权限状态。

- [ ] **Step 2: 更新部署说明**

README 增加重新构建并部署 `inventory-api` 的提示，说明分类为逻辑删除以及“我的”可恢复。

- [ ] **Step 3: 运行完整校验**

Run: `npm run verify && git diff --check`

Expected: TypeScript、ESLint、Stylelint、Prettier、前端测试、云函数测试和云函数构建全部通过；`git diff --check` 无输出。

- [ ] **Step 4: 微信开发者工具运行验证**

执行“工具 → 构建 npm”和“编译”，检查：

- 底部显示“主页、分类、我的”。
- 首页标题仅为“启元通通讯”。
- 分类页为左侧一级分类、右侧二级分类与物品。
- 普通物品 `−/+` 调用后数量刷新。
- 停用内容可在“我的”恢复。

- [ ] **Step 5: 提交**

```bash
git add miniprogram/pages/index README.md
git commit -m "feat(miniprogram): 完成库存工作台导航"
```

- [ ] **Step 6: 交付核对**

Run: `git status --short && git log -7 --oneline --decorate`

Expected: 工作区干净，所有功能提交位于 `main`。
