# 分类操作弹窗重构 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将分类页混合动作列表重构为分区清晰、支持深浅色且只使用 TDesign 原生组件的底部操作弹窗。

**Architecture:** 保留现有业务方法和确认对话框，只替换菜单展示层及动作分发方式。视图切换由两枚 TDesign 图标按钮控制，普通管理使用 `t-cell-group`，删除动作位于独立危险区；点击 Cell 时直接携带动作名，移除易错的数组索引映射。

**Tech Stack:** 原生微信小程序、TypeScript、WXML、WXSS、TDesign Miniprogram、Vitest。

---

### Task 1: 固化组件结构与交互契约

**Files:**
- Modify: `tests/category-template.test.ts`
- Modify: `tests/category-mutation-contract.test.ts`

- [ ] **Step 1: 修改模板测试，使其要求 Popup 分区结构**

```ts
expect(config.usingComponents).toMatchObject({
  't-popup': 'tdesign-miniprogram/popup/popup'
});
expect(template).toContain('<t-popup');
expect(template).toContain('class="root-view-buttons"');
expect(template).toContain('class="root-menu-danger"');
expect(template).not.toContain('<t-action-sheet');
```

- [ ] **Step 2: 修改事件测试，使操作通过显式动作名分发**

```ts
page.onRootMenuAction({ currentTarget: { dataset: { action: 'delete-root' } } });
expect(page.data.deleteDialogVisible).toBe(true);
```

- [ ] **Step 3: 运行测试确认旧实现失败**

Run: `npm test -- --run tests/category-template.test.ts tests/category-mutation-contract.test.ts`

Expected: FAIL，旧模板仍包含 `t-action-sheet` 和索引式 `onRootActionSelected`。

### Task 2: 重构菜单数据与事件分发

**Files:**
- Modify: `miniprogram/pages/categories/index.ts`

- [ ] **Step 1: 用稳定的视图选项替换动态菜单数组**

```ts
const ITEM_VIEW_OPTIONS = [
  { value: 'list', icon: 'view-list', ariaLabel: '列表视图' },
  { value: 'grid', icon: 'grid-view', ariaLabel: '宫格视图' }
] as const;
```

- [ ] **Step 2: 删除 `RootActionItem`、`buildRootActionItems` 和 `rootActionItems`**

菜单不再依赖项目顺序，因此分类状态刷新、二级选项切换和视图切换不再重建动作数组。

- [ ] **Step 3: 增加显式动作分发器**

```ts
onRootMenuAction(event: WechatMiniprogram.BaseEvent) {
  const action = String(event.currentTarget.dataset.action) as RootAction;
  this.closeRootMenu();
  // 根据 action 调用现有批量、编辑、停用和删除方法。
}
```

- [ ] **Step 4: 运行 TypeScript 与事件测试**

Run: `npm run typecheck && npm test -- --run tests/category-mutation-contract.test.ts`

Expected: PASS。

### Task 3: 使用 TDesign 原生组件重建弹窗

**Files:**
- Modify: `miniprogram/pages/categories/index.json`
- Modify: `miniprogram/pages/categories/index.wxml`
- Modify: `miniprogram/pages/categories/index.wxss`

- [ ] **Step 1: 替换组件注册**

```json
{
  "t-popup": "tdesign-miniprogram/popup/popup"
}
```

移除 `t-action-sheet` 注册，保留已经注册的 `t-cell` 和 `t-cell-group`。

- [ ] **Step 2: 使用 Popup、图标按钮和 Cell Group 分区**

```xml
<t-popup visible="{{rootMenuVisible}}" placement="bottom" prevent-scroll-through>
  <view class="root-menu-sheet">
    <view class="root-menu-header">...</view>
    <view class="root-menu-view"><t-button icon="view-list" />...</view>
    <t-cell-group>...</t-cell-group>
    <view wx:if="{{selectedGroup && selectedGroup.category}}">...</view>
    <view class="root-menu-danger">...</view>
  </view>
</t-popup>
```

- [ ] **Step 3: 使用设计变量控制密度和深浅色**

Popup 使用 `--qyt-surface`、`--qyt-surface-muted`、`--qyt-text`、`--qyt-muted`、`--qyt-border`、`--qyt-brand` 和 `--qyt-danger`。Cell 通过 TDesign CSS 变量统一为紧凑触控行，图标按钮的选中背景和图标颜色跟随主题。

- [ ] **Step 4: 运行模板和组件注册测试**

Run: `npm test -- --run tests/category-template.test.ts tests/tdesign-registration.test.ts`

Expected: PASS。

### Task 4: 全量验证

**Files:**
- Test: `tests/category-template.test.ts`
- Test: `tests/category-mutation-contract.test.ts`

- [ ] **Step 1: 运行完整项目校验**

Run: `npm run verify`

Expected: TypeScript、ESLint、Stylelint、Prettier、前端测试、云函数测试和云函数构建全部通过。

- [ ] **Step 2: 检查补丁格式**

Run: `git diff --check`

Expected: 无输出且退出码为 0。

- [ ] **Step 3: 检查范围**

Run: `git diff -- miniprogram/pages/categories tests/category-template.test.ts tests/category-mutation-contract.test.ts docs/superpowers/plans/2026-08-24-category-operation-popup.md`

Expected: 只包含本计划中的分类菜单、测试和计划文档；不覆盖工作区中其他未提交修改。

本任务不自动提交、推送或部署，保留用户当前工作区状态。
