# Minimal Inline Batch Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将分类页批量交互重构为两个直接入口、按选择渐进显示数量和一步提交的轻量原地模式。

**Architecture:** 保留现有批量状态模块和云函数接口，只重排分类页入口、模板与控制器。一级分类菜单直接设置 `batchMode`；筛选和跨分类选择仍由现有 ID 草稿保存；底部操作栏直接传入库存动作类型。

**Tech Stack:** 原生微信小程序、TypeScript、WXML/WXSS、TDesign Miniprogram、Vitest。

---

### Task 1: 锁定精简交互契约

**Files:**
- Modify: `tests/category-template.test.ts`
- Modify: `tests/batch-stock-page.test.ts`
- Modify: `tests/batch-category-mutation.test.ts`
- Modify: `tests/design-token-contract.test.ts`

- [ ] **Step 1: 更新模板契约测试**

断言菜单包含 `batch-items` 与 `batch-categories`，且不再包含 `batch-operations`、`inline-batch-status`、`switchBatchMode` 和独立 `batch-selection-toolbar`。断言 Stepper 同时受 `batchMode === 'items'` 与 `stockItem.batchSelected` 控制，底部直接提供带 `data-type` 的入库、出库按钮。

- [ ] **Step 2: 更新控制器行为测试**

分别调用 `enterBatchMode('items')` 和 `enterBatchMode('categories')` 验证直接进入；通过 `submitStockBatchByType` 验证按钮动作类型直接传给 `stock.batchQuantity`。

- [ ] **Step 3: 运行测试并确认旧实现失败**

Run: `npm test -- --run tests/category-template.test.ts tests/batch-stock-page.test.ts tests/batch-category-mutation.test.ts tests/design-token-contract.test.ts`

Expected: FAIL，旧模板仍包含模式切换状态栏、统一入口和常驻 Stepper。

### Task 2: 精简页面控制器

**Files:**
- Modify: `miniprogram/pages/categories/index.ts`
- Test: `tests/batch-category-mutation.test.ts`

- [ ] **Step 1: 拆分菜单动作**

将 `RootAction` 中的 `batch-operations` 替换为 `batch-items` 和 `batch-categories`；`onRootMenuAction` 根据动作调用 `enterBatchMode('items' | 'categories')`。

- [ ] **Step 2: 删除模式内切换状态**

将 `enterBatchMode` 改为接收模式并同时展开侧栏；删除 `switchBatchMode` 与 `onBatchStockTypeTap`。

- [ ] **Step 3: 增加一步库存提交入口**

新增 `submitStockBatchByType(event)`，只接受 `inbound` 或 `outbound`，然后调用 `submitStockBatch(type)`；`submitStockBatch` 使用显式参数构建与提交请求，并据此显示反馈。

- [ ] **Step 4: 运行控制器测试**

Run: `npm test -- --run tests/batch-category-mutation.test.ts tests/category-batch-workbench-state.test.ts`

Expected: PASS。

### Task 3: 重构 WXML 为渐进式选择

**Files:**
- Modify: `miniprogram/pages/categories/index.wxml`
- Test: `tests/category-template.test.ts`
- Test: `tests/batch-stock-page.test.ts`

- [ ] **Step 1: 删除冗余行**

删除页面顶部 `inline-batch-status` 和内容区 `batch-selection-toolbar`；在侧栏原三点按钮位置按模式显示关闭按钮。

- [ ] **Step 2: 按选中状态显示数量**

列表和宫格保留 TDesign Checkbox；Stepper 条件改为 `batchMode === 'items' && stockItem.batchSelected`。

- [ ] **Step 3: 重构底部操作栏**

物品模式渲染“全选 + 已选数量 + 入库 + 出库”，两个动作直接绑定 `submitStockBatchByType`。分类模式渲染“全选 + 已选数量 + 移动 + 无归属 + 删除”。

- [ ] **Step 4: 拆分菜单入口**

将批量分组内的单个 Cell 改为“批量库存”和“批量分类”两个 TDesign Cell，不新增中间选择界面。

- [ ] **Step 5: 运行模板测试**

Run: `npm test -- --run tests/category-template.test.ts tests/batch-stock-page.test.ts`

Expected: PASS。

### Task 4: 收敛视觉层级

**Files:**
- Modify: `miniprogram/pages/categories/index.wxss`
- Test: `tests/design-token-contract.test.ts`

- [ ] **Step 1: 删除旧工具栏样式**

删除 `.inline-batch-status`、`.inline-batch-summary`、`.batch-selection-toolbar` 和 `.inline-stock-type`。

- [ ] **Step 2: 只强化已选状态**

已选行使用语义品牌浅色；Stepper 仅在选中后占位。底部栏使用主题 surface、顶部分隔线和标准安全区，不使用悬浮胶囊或宽阴影卡片。

- [ ] **Step 3: 统一底部操作布局**

全选区固定最小宽度，动作按钮平分剩余空间；分类模式允许四项在窄屏保持可读，不出现长说明文字。

- [ ] **Step 4: 运行样式契约测试**

Run: `npm test -- --run tests/design-token-contract.test.ts`

Expected: PASS。

### Task 5: 完整验证

**Files:**
- Verify: `miniprogram/pages/categories/index.ts`
- Verify: `miniprogram/pages/categories/index.wxml`
- Verify: `miniprogram/pages/categories/index.wxss`

- [ ] **Step 1: 执行差异检查**

Run: `git diff --check`

Expected: exit 0。

- [ ] **Step 2: 执行完整项目验证**

Run: `npm run verify`

Expected: 前端和云函数测试、类型检查、ESLint、Stylelint、Prettier 与云函数构建全部通过。

- [ ] **Step 3: 检查旧交互残留**

Run: `rg -n "batch-operations|inline-batch-status|switchBatchMode|onBatchStockTypeTap|batch-selection-toolbar" miniprogram/pages/categories tests`

Expected: 无旧交互实现命中，只允许测试中的反向断言字符串。
