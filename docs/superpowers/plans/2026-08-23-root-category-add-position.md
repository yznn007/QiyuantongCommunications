# 一级分类新增入口位置调整 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把一级分类新增入口从侧栏列表末尾移动到顶部原“一级分类”文字位置，并保持折叠状态简洁可用。

**Architecture:** 继续复用分类页现有 `openRootEditor` 事件，不新增状态或数据接口。模板只移动 TDesign 新增按钮，样式删除已失效的标题文字规则，模板测试锁定入口唯一性与位置。

**Tech Stack:** 原生微信小程序、WXML、WXSS、TDesign Miniprogram、Vitest

---

### Task 1: 移动一级分类新增入口

**Files:**
- Modify: `tests/category-template.test.ts`
- Modify: `miniprogram/pages/categories/index.wxml:29-52`
- Modify: `miniprogram/pages/categories/index.wxss:130-148`

- [ ] **Step 1: 写入失败的模板回归测试**

在 `使用可折叠一级侧栏、二级选项卡和滚动锚点` 测试中，把原先对侧栏末尾新增项的断言：

```ts
expect(template).toContain('value="__add_root__" label="＋"');
```

替换为：

```ts
expect(template).not.toContain('value="__add_root__" label="＋"');
expect(template).toMatch(
  /class="sidebar-toggle-row"[\s\S]*?aria-label="新增一级分类"[\s\S]*?bind:tap="openRootEditor"/
);
expect(template).not.toContain('<text wx:if="{{!sidebarCollapsed}}">一级分类</text>');
```

- [ ] **Step 2: 运行测试并确认失败**

Run:

```bash
npm test -- --run tests/category-template.test.ts
```

Expected: `使用可折叠一级侧栏、二级选项卡和滚动锚点` 失败，因为新增入口仍位于侧栏列表末尾。

- [ ] **Step 3: 使用 TDesign 按钮移动新增入口**

把 `sidebar-toggle-row` 改为：

```xml
<view class="sidebar-toggle-row">
  <t-button
    wx:if="{{!sidebarCollapsed}}"
    variant="text"
    shape="circle"
    size="small"
    icon="add"
    aria-label="新增一级分类"
    bind:tap="openRootEditor"
  />
  <t-button
    variant="text"
    shape="circle"
    size="small"
    icon="{{sidebarCollapsed ? 'chevron-right' : 'chevron-left'}}"
    aria-label="{{sidebarCollapsed ? '展开一级分类' : '收起一级分类'}}"
    bind:tap="toggleRootSidebar"
  />
</view>
```

同时从 `t-side-bar` 中删除：

```xml
<t-side-bar-item value="__add_root__" label="＋" />
```

删除已经没有消费者的样式：

```css
.sidebar-toggle-row > text {
  padding-left: 14rpx;
  white-space: nowrap;
}
```

保留 `.root-sidebar-shell.collapsed .sidebar-toggle-row { justify-content: center; }`，确保折叠时仅有展开按钮居中。

- [ ] **Step 4: 运行模板测试并确认通过**

Run:

```bash
npm test -- --run tests/category-template.test.ts
```

Expected: 分类模板测试全部通过。

- [ ] **Step 5: 运行全量验证**

Run:

```bash
npm run verify
git diff --check
```

Expected: TypeScript、ESLint、Stylelint、Prettier、前端测试、云函数测试与云函数构建全部通过，`git diff --check` 无输出。

- [ ] **Step 6: 在微信开发者工具中验证交互**

在分类页依次检查：

1. 展开一级侧栏时，顶部左侧显示新增图标，右侧显示收起图标。
2. 侧栏列表末尾不再显示重复的“＋”。
3. 点击新增图标打开一级分类编辑器，不保存测试数据。
4. 收起侧栏后仅显示居中的展开图标。
5. 重新展开后新增图标恢复，一级分类选择保持不变。

- [ ] **Step 7: 提交实现**

```bash
git add miniprogram/pages/categories/index.wxml miniprogram/pages/categories/index.wxss tests/category-template.test.ts
git commit -m "refactor(categories): 移动一级分类新增入口"
```
