# Inline Category Batch Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将物品批量出入库与二级分类批量管理直接嵌入现有分类工作台，取消批量 Popup 和独立页面层级。

**Architecture:** 分类页继续持有完整分类与物品快照，并新增只负责选择草稿的纯状态模块；一级、二级切换仍调用现有投影逻辑，批量选择通过实体 ID 独立保存，因此跨筛选不丢失。WXML 在普通模式和两个批量子模式间原地切换，批量 API 仍通过 `cloud-api.ts` 调用现有云函数接口。

**Tech Stack:** 原生微信小程序、TypeScript、TDesign Miniprogram 1.16、Vitest、CloudBase API

---

## 文件结构

- 新建 `miniprogram/pages/categories/batch-workbench-state.ts`：纯函数管理物品数量草稿、二级分类选择和提交载荷。
- 修改 `miniprogram/pages/categories/index.ts`：持有页内批量模式、调用批量 API、刷新现有工作台。
- 修改 `miniprogram/pages/categories/index.wxml`：在原工作台中渲染批量状态栏、勾选控件和操作栏。
- 修改 `miniprogram/pages/categories/index.wxss`：仅补充页内模式布局与选中态。
- 修改 `miniprogram/pages/categories/index.json`：注册 TDesign Checkbox、Stepper、Picker，移除业务 Popup 组件。
- 删除 `miniprogram/components/batch-operations/`：移除错误的批量 Popup 容器。
- 修改 `tests/batch-stock-page.test.ts`：验证没有 Popup/页面跳转且批量 UI 原地存在。
- 修改 `tests/batch-category-mutation.test.ts`：验证分类页直接调用批量库存与分类 API。
- 新建 `tests/category-batch-workbench-state.test.ts`：覆盖跨分类持久选择、数量校验和全选当前结果。

### Task 1: 建立与筛选解耦的批量草稿状态

**Files:**
- Create: `miniprogram/pages/categories/batch-workbench-state.ts`
- Create: `tests/category-batch-workbench-state.test.ts`

- [ ] **Step 1: 写失败测试，覆盖跨筛选选择与提交校验**

```ts
import { describe, expect, it } from 'vitest';
import {
  buildSelectedStockEntries,
  setBatchItemQuantity,
  setBatchItemSelected,
  setVisibleItemsSelected,
  toggleCategorySelected
} from '../miniprogram/pages/categories/batch-workbench-state';

describe('分类页原地批量状态', () => {
  it('切换可见范围不会丢失其他分类的选择', () => {
    let drafts = setBatchItemSelected({}, 'item-a', true);
    drafts = setVisibleItemsSelected(drafts, ['item-b'], true);
    expect(Object.keys(drafts).sort()).toEqual(['item-a', 'item-b']);
  });

  it('数量可直接修改并生成带版本的提交项', () => {
    let drafts = setBatchItemSelected({}, 'item-a', true);
    drafts = setBatchItemQuantity(drafts, 'item-a', 3);
    expect(buildSelectedStockEntries([{ id: 'item-a', version: 4, quantity: 8 }], drafts, 'outbound'))
      .toEqual({ ok: true, entries: [{ itemId: 'item-a', quantity: 3, expectedVersion: 4 }] });
  });

  it('二级分类选择按 ID 保存', () => {
    expect(toggleCategorySelected({}, 'child-a', true)).toEqual({ 'child-a': true });
  });
});
```

- [ ] **Step 2: 运行测试并确认因模块不存在而失败**

Run: `npx vitest run tests/category-batch-workbench-state.test.ts`

Expected: FAIL，提示无法解析 `batch-workbench-state`。

- [ ] **Step 3: 实现最小纯状态模块**

```ts
import type { Category, Item } from '../../models/api';

export type StockBatchType = 'inbound' | 'outbound';
export interface BatchItemDraft { selected: boolean; quantity: number }
export type BatchItemDrafts = Record<string, BatchItemDraft>;
export type BatchCategorySelection = Record<string, boolean>;
export interface BatchVisibleItem extends Item { batchSelected: boolean; batchQuantity: number }
export interface BatchVisibleCategory extends Category { batchSelected: boolean }
export type StockBatchEntriesResult =
  | { ok: true; entries: Array<{ itemId: string; quantity: number; expectedVersion: number }> }
  | { ok: false; message: string };

export function setBatchItemSelected(
  drafts: BatchItemDrafts,
  itemId: string,
  selected: boolean
): BatchItemDrafts {
  if (!selected) return Object.fromEntries(Object.entries(drafts).filter(([id]) => id !== itemId));
  return { ...drafts, [itemId]: { selected: true, quantity: drafts[itemId]?.quantity ?? 1 } };
}

export function setBatchItemQuantity(
  drafts: BatchItemDrafts,
  itemId: string,
  quantity: number
): BatchItemDrafts {
  return { ...drafts, [itemId]: { selected: true, quantity } };
}

export function setVisibleItemsSelected(
  drafts: BatchItemDrafts,
  itemIds: string[],
  selected: boolean
): BatchItemDrafts {
  return itemIds.reduce(
    (next, itemId) => setBatchItemSelected(next, itemId, selected),
    drafts
  );
}

export function toggleCategorySelected(
  selected: BatchCategorySelection,
  categoryId: string,
  checked: boolean
): BatchCategorySelection {
  if (checked) return { ...selected, [categoryId]: true };
  return Object.fromEntries(Object.entries(selected).filter(([id]) => id !== categoryId));
}

export function decorateBatchItems(items: Item[], drafts: BatchItemDrafts): BatchVisibleItem[] {
  return items.map((item) => ({
    ...item,
    batchSelected: Boolean(drafts[item.id]?.selected),
    batchQuantity: drafts[item.id]?.quantity ?? 1
  }));
}

export function decorateBatchCategories(
  categories: Category[],
  selected: BatchCategorySelection
): BatchVisibleCategory[] {
  return categories.map((category) => ({
    ...category,
    batchSelected: Boolean(selected[category.id])
  }));
}

export function selectedChildCategories(
  categories: Category[],
  selected: BatchCategorySelection
): Category[] {
  return categories.filter((category) => category.level === 2 && selected[category.id]);
}

export function buildSelectedStockEntries(
  items: Array<Pick<Item, 'id' | 'version' | 'quantity'>>,
  drafts: BatchItemDrafts,
  type: StockBatchType
): StockBatchEntriesResult {
  const entries = items
    .filter((item) => drafts[item.id]?.selected)
    .map((item) => ({
      itemId: item.id,
      quantity: drafts[item.id]?.quantity ?? 1,
      expectedVersion: item.version,
      available: item.quantity
    }));
  if (entries.length === 0) return { ok: false, message: '请选择物品' };
  if (entries.some(({ quantity }) => !Number.isInteger(quantity) || quantity <= 0)) {
    return { ok: false, message: '请输入有效数量' };
  }
  if (type === 'outbound' && entries.some(({ quantity, available }) => quantity > available)) {
    return { ok: false, message: '出库数量超过库存' };
  }
  return {
    ok: true,
    entries: entries.map(({ itemId, quantity, expectedVersion }) => ({
      itemId,
      quantity,
      expectedVersion
    }))
  };
}
```

- [ ] **Step 4: 运行测试并确认通过**

Run: `npx vitest run tests/category-batch-workbench-state.test.ts`

Expected: PASS。

### Task 2: 将分类页控制器改为原地批量模式

**Files:**
- Modify: `miniprogram/pages/categories/index.ts`
- Modify: `tests/batch-category-mutation.test.ts`

- [ ] **Step 1: 将现有组件测试改写为分类页测试并确认失败**

测试通过 stub `Page` 捕获页面定义，断言：

```ts
expect(page.data.batchMode).toBe('none');
page.enterBatchMode();
expect(page.data.batchMode).toBe('items');
await page.submitStockBatch();
expect(callApiMock).toHaveBeenCalledWith(
  'stock.batchQuantity',
  expect.objectContaining({ type: 'inbound' }),
  expect.any(String)
);
```

分类测试分别断言 `categories.reparentMany` 与 `categories.deleteMany` 收到全部选中二级分类的 `id` 和 `expectedVersion`。

- [ ] **Step 2: 运行控制器测试并确认旧 Popup 接口导致失败**

Run: `npx vitest run tests/batch-category-mutation.test.ts`

Expected: FAIL，页面尚无 `batchMode`、`enterBatchMode` 与原地提交方法。

- [ ] **Step 3: 添加页面状态与模式生命周期**

在 `data` 中替换 `batchOperationsVisible`：

```ts
batchMode: 'none' as 'none' | 'items' | 'categories',
batchStockType: 'inbound' as StockBatchType,
batchItemDrafts: {} as BatchItemDrafts,
batchCategorySelection: {} as BatchCategorySelection,
batchVisibleItems: [] as BatchVisibleItem[],
batchVisibleCategories: [] as BatchVisibleCategory[],
batchSelectedItemCount: 0,
batchSelectedCategoryCount: 0,
batchSubmitting: false,
targetPickerVisible: false,
targetPickerValue: [] as string[],
detachDialogVisible: false,
categoryDeleteDialogVisible: false
```

实现 `enterBatchMode`、`switchBatchMode`、`exitBatchMode`。入口只关闭一级菜单，不隐藏自定义底部导航；退出在提交期间不可执行，并清空全部未提交草稿。

```ts
enterBatchMode() {
  this.setData({ rootMenuVisible: false, batchMode: 'items' }, () =>
    this.applyBatchProjection()
  );
},
switchBatchMode(event: WechatMiniprogram.CustomEvent<{ value: string | number }>) {
  const value = String(event.detail.value);
  if (value !== 'items' && value !== 'categories') return;
  this.setData({ batchMode: value }, () => this.applyBatchProjection());
},
exitBatchMode() {
  if (this.data.batchSubmitting) return;
  this.setData({
    batchMode: 'none',
    batchItemDrafts: {},
    batchCategorySelection: {},
    batchSelectedItemCount: 0,
    batchSelectedCategoryCount: 0
  });
}
```

- [ ] **Step 4: 在现有投影更新后同步批量可见数据**

`applySnapshot` 与 `onGroupTabClick` 在得到 `visibleItems` 后调用统一的 `applyBatchProjection`：

```ts
applyBatchProjection(visibleItems: Item[] = this.data.visibleItems) {
  const batchVisibleItems = decorateBatchItems(visibleItems, this.data.batchItemDrafts);
  const batchVisibleCategories = decorateBatchCategories(
    this.data.groups.flatMap((group) => group.category ? [group.category] : []),
    this.data.batchCategorySelection
  );
  this.setData({ batchVisibleItems, batchVisibleCategories });
}
```

- [ ] **Step 5: 移植物品出入库与二级分类提交逻辑**

物品提交继续调用：

```ts
callApi('stock.batchQuantity', {
  type: this.data.batchStockType,
  entries,
  note: ''
}, createRequestId())
```

分类移动、无归属与删除使用以下完整载荷；请求失败保留草稿，成功后清空对应选择并 `await this.load(false)`：

```ts
const categories = selectedChildCategories(
  this.data.allCategories,
  this.data.batchCategorySelection
).map(({ id, version }) => ({ id, expectedVersion: version }));

await callApi('categories.reparentMany', {
  categories,
  parentId: targetRootId,
  level: 2
});

await callApi('categories.deleteMany', { categories });
```

- [ ] **Step 6: 运行控制器测试并确认通过**

Run: `npx vitest run tests/batch-category-mutation.test.ts tests/category-batch-workbench-state.test.ts`

Expected: PASS。

### Task 3: 在现有工作台原地渲染批量交互

**Files:**
- Modify: `miniprogram/pages/categories/index.json`
- Modify: `miniprogram/pages/categories/index.wxml`
- Modify: `tests/batch-stock-page.test.ts`

- [ ] **Step 1: 写模板契约测试并确认失败**

```ts
expect(template).not.toContain('<qyt-batch-operations');
expect(template).not.toContain('batchOperationsVisible');
expect(template).toContain('wx:if="{{batchMode !== \'none\'}}"');
expect(template).toContain('bind:tap="exitBatchMode"');
expect(template).toContain('<t-checkbox');
expect(template).toContain('<t-stepper');
expect(template).toContain('bind:tap="submitStockBatch"');
expect(template).toContain('bind:tap="openTargetPicker"');
```

配置测试断言 `t-checkbox`、`t-stepper`、`t-picker` 已注册，并且 `qyt-batch-operations` 已移除。

- [ ] **Step 2: 运行模板测试并确认失败**

Run: `npx vitest run tests/batch-stock-page.test.ts`

Expected: FAIL，模板仍引用 Popup 业务组件。

- [ ] **Step 3: 添加紧凑页内状态栏**

搜索栏下方、工作台上方新增：

```xml
<view wx:if="{{batchMode !== 'none'}}" class="inline-batch-status">
  <t-tabs value="{{batchMode}}" bind:change="switchBatchMode">
    <t-tab-panel value="items" label="物品" />
    <t-tab-panel value="categories" label="二级" />
  </t-tabs>
  <t-button variant="text" size="small" bind:tap="exitBatchMode">退出</t-button>
</view>
```

- [ ] **Step 4: 在原列表和宫格中增加选择与数量控件**

普通模式继续使用 `visibleItems`；物品批量模式使用 `batchVisibleItems`。每项使用 TDesign Checkbox 与 Stepper，点击容器只切换选中态，不调用 `openItem`。批量模式隐藏“新增物品”骨架，并提供“全选当前”。

- [ ] **Step 5: 在原内容区增加二级分类选择列表**

`batchMode === 'categories'` 时，保留左侧一级分类栏，右侧使用 `t-cell-group` 渲染 `batchVisibleCategories`，每行包含分类图标、名称、物品数与 Checkbox；切换一级分类只更新该列表，不清空已选 ID。

- [ ] **Step 6: 添加贴边页内操作栏和必要确认组件**

物品栏显示入库/出库图标切换、已选数量、执行；二级栏显示移动、无归属、删除。Picker 与两个 Dialog 仅用于目标选择和危险确认，不承载批量列表。

- [ ] **Step 7: 运行模板测试并确认通过**

Run: `npx vitest run tests/batch-stock-page.test.ts`

Expected: PASS。

### Task 4: 统一批量模式视觉与底部安全区

**Files:**
- Modify: `miniprogram/pages/categories/index.wxss`
- Test: `tests/design-token-contract.test.ts`

- [ ] **Step 1: 补充样式契约测试**

断言新增样式只使用现有 `--qyt-*` 主题变量，且包含：

```ts
expect(style).toContain('.inline-batch-status');
expect(style).toContain('.inline-batch-actions');
expect(style).toContain('.batch-item-selected');
expect(style).not.toMatch(/#[0-9a-f]{3,8}/i);
```

- [ ] **Step 2: 运行样式测试并确认失败**

Run: `npx vitest run tests/design-token-contract.test.ts`

Expected: FAIL，页内批量样式尚未存在。

- [ ] **Step 3: 实现普通矩形操作栏和选中态**

```css
.group-pane { position: relative; }

.inline-batch-status {
  display: flex;
  min-height: var(--qyt-control-height);
  align-items: center;
  justify-content: space-between;
  border-bottom: 1rpx solid var(--qyt-border);
  background: var(--qyt-surface);
}

.inline-batch-actions {
  position: absolute;
  right: 0;
  bottom: calc(env(safe-area-inset-bottom) + 144rpx);
  left: 0;
  border-top: 1rpx solid var(--qyt-border);
  background: var(--qyt-surface);
}

.batch-item-selected { background: var(--qyt-brand-soft); }
```

为滚动区增加与操作栏等高的尾部安全区，确保最后一项、操作栏和自定义底部导航互不遮挡；暗色模式完全依赖主题变量。

- [ ] **Step 4: 运行样式与主题测试并确认通过**

Run: `npx vitest run tests/design-token-contract.test.ts tests/category-template.test.ts`

Expected: PASS。

### Task 5: 删除旧 Popup 并完成全量验证

**Files:**
- Delete: `miniprogram/components/batch-operations/index.ts`
- Delete: `miniprogram/components/batch-operations/index.wxml`
- Delete: `miniprogram/components/batch-operations/index.wxss`
- Delete: `miniprogram/components/batch-operations/index.json`
- Modify: `tests/tdesign-registration.test.ts`
- Modify: `docs/superpowers/specs/2026-08-25-in-page-batch-operations-design.md`

- [ ] **Step 1: 删除旧组件并扫描残留引用**

Run: `rg -n "qyt-batch-operations|batchOperationsVisible|openBatchOperations|closeBatchOperations" miniprogram tests`

Expected: 无输出。

- [ ] **Step 2: 运行批量功能相关测试**

Run: `npx vitest run tests/category-batch-workbench-state.test.ts tests/batch-stock-page.test.ts tests/batch-category-mutation.test.ts tests/category-template.test.ts tests/category-workbench-state.test.ts`

Expected: PASS。

- [ ] **Step 3: 运行前端完整验证**

Run: `npm run typecheck && npm run lint:ts && npm run lint:style && npm run format:check && npm test`

Expected: 所有命令退出码为 0。

- [ ] **Step 4: 运行云函数验证**

Run: `npm run verify:cloud`

Expected: 云函数类型检查、测试与构建全部通过；本功能不修改云端接口。

- [ ] **Step 5: 检查补丁质量与变更范围**

Run: `git diff --check && git status --short`

Expected: `git diff --check` 无输出；只报告本功能文件和工作区原有未提交文件，不提交、不推送、不部署。
