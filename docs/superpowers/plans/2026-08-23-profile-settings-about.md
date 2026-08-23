# “我的 / 设置 / 关于”分层 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把“我的”页中的设置与开源信息迁移到独立设置页和关于页，并保留停用内容管理入口。

**Architecture:** “我的”页保留身份与管理摘要；设置页独立读取 `bootstrap` 并承载四个设置入口/状态；关于页只读取静态 `APP_INFO`。三个页面统一复用现有外观同步工具和 TDesign 原生组件。

**Tech Stack:** 原生微信小程序、TypeScript、TDesign Miniprogram、Vitest

---

### Task 1: 建立页面分层契约

**Files:**
- Modify: `tests/profile-template.test.ts`
- Modify: `tests/license-contract.test.ts`
- Modify: `tests/navigation.test.ts`

- [ ] **Step 1: 写入失败测试**

断言“我的”页只保留停用内容和设置入口；设置页包含外观、云环境、管理员授权、关于；关于页包含应用、版本、许可证、仓库；`app.json` 注册两个新路由。

- [ ] **Step 2: 验证测试失败**

Run: `npx vitest run tests/profile-template.test.ts tests/license-contract.test.ts tests/navigation.test.ts`

Expected: FAIL，因为设置页、关于页和新导航尚不存在。

### Task 2: 精简“我的”页

**Files:**
- Modify: `miniprogram/pages/profile/index.ts`
- Modify: `miniprogram/pages/profile/index.wxml`

- [ ] **Step 1: 增加设置导航**

新增：

```ts
openSettings() {
  void wx.navigateTo({ url: '/pages/settings/index' });
}
```

删除“我的”页不再需要的 `openAppearance` 与 `copyRepositoryUrl`。

- [ ] **Step 2: 调整模板**

“管理”组只保留“已停用内容”，新增单独“设置”组，并删除旧“状态与关于”组。

- [ ] **Step 3: 运行个人页契约测试**

Run: `npx vitest run tests/profile-template.test.ts`

Expected: PASS。

### Task 3: 新增设置页

**Files:**
- Create: `miniprogram/pages/settings/index.ts`
- Create: `miniprogram/pages/settings/index.wxml`
- Create: `miniprogram/pages/settings/index.wxss`
- Create: `miniprogram/pages/settings/index.json`

- [ ] **Step 1: 实现状态与导航**

设置页同步外观状态，调用 `bootstrap` 读取 `configured` 与 `authorized`，提供：

```ts
openAppearance() {
  void wx.navigateTo({ url: '/pages/appearance/index' });
},
openAbout() {
  void wx.navigateTo({ url: '/pages/about/index' });
}
```

- [ ] **Step 2: 使用 TDesign 组件构建页面**

通过 `t-cell-group` 与四个 `t-cell` 展示外观、云环境、管理员授权、关于；只给可进入的外观和关于显示箭头。

- [ ] **Step 3: 注册组件**

`index.json` 注册 `t-cell`、`t-cell-group`，并使用原生“设置”标题栏提供返回按钮。

### Task 4: 新增关于页并迁移开源信息

**Files:**
- Create: `miniprogram/pages/about/index.ts`
- Create: `miniprogram/pages/about/index.wxml`
- Create: `miniprogram/pages/about/index.wxss`
- Create: `miniprogram/pages/about/index.json`

- [ ] **Step 1: 绑定静态应用信息**

页面数据包含 `APP_INFO` 和现有外观样式；仓库复制方法为：

```ts
copyRepositoryUrl() {
  void wx.setClipboardData({ data: APP_INFO.repositoryUrl });
}
```

- [ ] **Step 2: 使用 TDesign 展示关于内容**

复用 `t-avatar`、`t-cell`、`t-cell-group`，展示应用名称、版本、许可证和源码仓库。

`index.json` 使用原生“关于”标题栏提供返回按钮。

### Task 5: 注册路由并验证

**Files:**
- Modify: `miniprogram/app.json`

- [ ] **Step 1: 注册新页面**

在页面数组中加入：

```json
"pages/settings/index",
"pages/about/index"
```

- [ ] **Step 2: 运行聚焦测试**

Run: `npx vitest run tests/profile-template.test.ts tests/license-contract.test.ts tests/navigation.test.ts`

Expected: PASS。

- [ ] **Step 3: 运行完整校验**

Run: `npm run verify`

Expected: 类型检查、Lint、格式检查、小程序测试、云函数测试和构建全部通过。

- [ ] **Step 4: 微信开发者工具验证**

从“我的”进入设置，依次验证外观、状态和关于；进入关于后复制仓库地址；不修改云端数据。
