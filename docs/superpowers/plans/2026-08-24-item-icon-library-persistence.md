# Item Icon Library and Persistence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 扩充并分组展示 TDesign 物品图标，同时让前端识别云函数未真正保存图标的情况。

**Architecture:** 前端配置负责图标分组和选择器展示，云函数域配置负责允许值校验，两端通过契约测试保持同步。保存接口使用完整 `Item` 返回值进行回读校验，旧云函数返回缺失或默认图标时中止跳转并提示重新部署。

**Tech Stack:** 原生微信小程序、TypeScript、TDesign Miniprogram 1.16.0、微信云函数、Vitest。

---

### Task 1: 锁定扩展图标契约

**Files:**
- Modify: `miniprogram/config/item-icons.ts`
- Modify: `cloudfunctions/inventory-api/src/domain/item-icons.ts`
- Create: `tests/item-icon-contract.test.ts`
- Modify: `cloudfunctions/inventory-api/test/item-icon.test.ts`

- [ ] **Step 1: 编写失败的图标契约测试**

测试读取前端和云端配置，断言五个分组、至少 50 个唯一图标、两端名称一致，并从 `node_modules/tdesign-miniprogram/miniprogram_dist/icon/icon.wxss` 验证每个名称存在。云函数测试增加一个新增图标（如 `laptop`）能被序列化保留。

- [ ] **Step 2: 运行测试并确认失败**

Run: `npx vitest run tests/item-icon-contract.test.ts`

Expected: FAIL，因为当前仅有 15 个扁平图标且没有分组导出。

- [ ] **Step 3: 实现五组图标配置**

前端导出 `ITEM_ICON_GROUPS`、由其生成的 `ITEM_ICON_OPTIONS` 和默认名称；云端允许名称与前端扁平结果保持一致。只采用当前 TDesign 样式中存在的名称。

- [ ] **Step 4: 运行契约和云函数测试**

Run: `npx vitest run tests/item-icon-contract.test.ts && npm --prefix cloudfunctions/inventory-api test -- --run test/item-icon.test.ts`

Expected: PASS。

### Task 2: 将图标选择器改为 TDesign 分组选择器

**Files:**
- Modify: `miniprogram/pages/item-form/index.json`
- Modify: `miniprogram/pages/item-form/index.ts`
- Modify: `miniprogram/pages/item-form/index.wxml`
- Modify: `miniprogram/pages/item-form/index.wxss`
- Modify: `tests/item-form-navigation.test.ts`

- [ ] **Step 1: 编写失败的选择器结构测试**

断言页面注册 `t-tabs` 与 `t-tab-panel`，模板遍历 `itemIconGroups`，每组使用原生 `t-grid`；选择事件只绑定在一个节点上，避免嵌套点击重复触发。

- [ ] **Step 2: 运行测试并确认失败**

Run: `npx vitest run tests/item-form-navigation.test.ts`

Expected: FAIL，因为当前页面只有一个扁平网格。

- [ ] **Step 3: 实现分组选择器**

页面数据使用 `ITEM_ICON_GROUPS`，弹层中用 `t-tabs`/`t-tab-panel` 展示五组图标；保留 `t-grid`/`t-grid-item`，统一选中态颜色并使用单一 `bind:click` 事件更新 `iconName` 后关闭弹层。

- [ ] **Step 4: 运行页面测试、类型和样式检查**

Run: `npx vitest run tests/item-form-navigation.test.ts && npm run typecheck && npm run lint:style`

Expected: PASS。

### Task 3: 增加保存结果回读校验

**Files:**
- Create: `miniprogram/pages/item-form/save-result.ts`
- Create: `tests/item-form-save-result.test.ts`
- Modify: `miniprogram/pages/item-form/index.ts`
- Modify: `tests/item-form-navigation.test.ts`

- [ ] **Step 1: 编写失败的回读判断测试**

新增纯函数测试：返回图标等于所选图标时为成功；缺失或返回 `layers` 而所选不是 `layers` 时输出云函数过旧状态。

- [ ] **Step 2: 运行测试并确认失败**

Run: `npx vitest run tests/item-form-save-result.test.ts`

Expected: FAIL，因为判断模块尚不存在。

- [ ] **Step 3: 实现回读判断和页面处理**

将 `items.save` 返回类型改为 `Item`。返回图标不一致时不设置 `saved`、不清理待上传文件、不跳转，更新 `expectedVersion` 并通过模态框提示重新构建和部署 `inventory-api`；一致时沿用现有成功流程。

- [ ] **Step 4: 运行表单相关测试**

Run: `npx vitest run tests/item-form-save-result.test.ts tests/item-form-navigation.test.ts`

Expected: PASS。

### Task 4: 构建云函数并完成全量验证

**Files:**
- Modify: `cloudfunctions/inventory-api/dist/**`
- Modify: `docs/cloud-setup.md`

- [ ] **Step 1: 补充部署说明**

明确写出本次图标持久化依赖新版 `inventory-api`，需要先执行 `npm run build:cloud`，再在微信开发者工具选择“上传并部署：云端安装依赖”。

- [ ] **Step 2: 构建云函数产物**

Run: `npm run build:cloud`

Expected: `dist/domain/item-icons.js` 与服务代码更新成功。

- [ ] **Step 3: 运行完整验证**

Run: `npm run verify`

Expected: 类型检查、ESLint、Stylelint、Prettier、前端测试、云函数测试和云函数构建全部通过。

- [ ] **Step 4: 检查变更范围**

Run: `git status --short && git diff --check && git diff --stat`

Expected: 仅包含图标配置、表单选择器、保存校验、测试、部署说明与构建产物。
