# 分类页物品双视图 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将分类页物品列表和宫格改成用户参考图中的简洁浏览结构。

**Architecture:** 保留现有分类投影、锚点和详情路由，替换 `categories` 页的物品模板与局部样式。列表继续使用 TDesign Cell，宫格继续使用 TDesign Grid；库存写操作从分类页控制器移除，分类管理动作折叠到 Popover。物品新增/编辑页提供 TDesign 图标选择器，云端保存受控 `iconName`，物品图片只在详情中展示。

**Tech Stack:** 微信小程序 WXML/WXSS/TypeScript、TDesign Miniprogram 1.16.0、Vitest、微信开发者工具

---

### Task 1: 锁定简洁双视图契约

**Files:**
- Modify: `tests/category-template.test.ts`
- Modify: `tests/category-mutation-contract.test.ts`

- [ ] **Step 1: 修改模板契约**

断言 `t-grid` 使用 `column="3"`，列表 Cell 不带 `arrow`，模板不包含 `imageFileIds`、`changeQuantity`、`compact-quantity` 和四个并列二级分类操作按钮；两种模式只渲染 TDesign `Icon`。

- [ ] **Step 2: 运行聚焦测试并确认失败**

Run: `npm test -- --run tests/category-template.test.ts tests/category-mutation-contract.test.ts`

Expected: 现有双列宫格和库存按钮导致断言失败。

### Task 2: 实现参考图布局

**Files:**
- Modify: `miniprogram/pages/categories/index.wxml`
- Modify: `miniprogram/pages/categories/index.wxss`
- Modify: `miniprogram/pages/categories/index.ts`

- [ ] **Step 1: 精简列表模板**

列表 Cell 只保留 TDesign 图标和一个自定义标题插槽，标题由名称与数量组成；整行调用 `openItem`。

- [ ] **Step 2: 精简三列宫格**

Grid 改成三列，GridItem 使用图标插槽、官方 `text` 与 `description` 展示图标、名称和数量，不再渲染图片或按钮。

- [ ] **Step 3: 收拢二级分类操作**

标题行保留新增按钮和 TDesign Popover；Popover 内容提供编辑、停用和永久删除。

- [ ] **Step 4: 删除分类页库存写控制器**

移除 `busyItems`、`changeQuantity`、`setItemBusy` 以及只服务于这些方法的依赖，详情页库存能力保持不变。

- [ ] **Step 5: 运行聚焦与完整验证**

Run: `npm test -- --run tests/category-template.test.ts tests/category-mutation-contract.test.ts`

Expected: 通过。

Run: `npm run verify`

Expected: 类型、规范、测试与云函数构建全部通过。

- [ ] **Step 6: 微信编译器与开发者工具验证**

使用微信开发者工具内置 WCC/WCSC 编译分类页，并在普通编译中分别切换列表与宫格，确认三列、单行列表和详情跳转正常。

### Task 3: 接入受控 TDesign 物品图标

**Files:**
- Create: `miniprogram/config/item-icons.ts`
- Modify: `miniprogram/models/api.ts`
- Modify: `miniprogram/pages/item-form/index.{json,ts,wxml,wxss}`
- Modify: `cloudfunctions/inventory-api/src/domain/types.ts`
- Modify: `cloudfunctions/inventory-api/src/domain/validation.ts`
- Modify: `cloudfunctions/inventory-api/src/services/catalog-service.ts`
- Modify: `cloudfunctions/inventory-api/src/services/serializers.ts`
- Modify: `tests/item-form-navigation.test.ts`
- Modify: `cloudfunctions/inventory-api/test/catalog-service.test.ts`

- [ ] **Step 1: 添加失败契约**

断言表单使用 TDesign Popup/Grid/Icon 选择图标、保存请求携带 `iconName`，云端拒绝白名单外名称并为旧数据回退 `layers`。

- [ ] **Step 2: 实现客户端图标选择**

使用 MCP 已确认的 TDesign 图标名建立固定白名单；表单显示当前图标，底部弹层三列选择。图片区文案明确“仅在详情展示”。

- [ ] **Step 3: 实现云端字段与兼容**

新增 `iconName` 保存与校验；旧数据库记录序列化时回退 `layers`，不要求迁移现有数据。

- [ ] **Step 4: 验证表单与云端**

运行聚焦测试、类型检查、云函数测试和完整 `npm run verify`。
