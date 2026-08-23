# TDesign 悬浮胶囊底部导航 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 使用 TDesign Miniprogram 自定义 TabBar，把主页、分类、我的三个入口改成适配安全区的悬浮胶囊导航。

**Architecture:** `app.json` 继续声明三个微信 Tab 页面并开启 `custom: true`；标准 `custom-tab-bar` 组件只负责展示和切换。`utils/tab-bar.ts` 集中维护路径、图标、标签以及页面选中态同步，三个 Tab 页面在 `onShow` 调用它，业务加载逻辑保持不变。

**Tech Stack:** 微信原生小程序、TypeScript、TDesign Miniprogram 1.16.0、Vitest、WXML/WXSS

---

## 文件结构

- Create: `miniprogram/custom-tab-bar/index.json` — 注册 TDesign TabBar 组件。
- Create: `miniprogram/custom-tab-bar/index.wxml` — 渲染三个胶囊导航项。
- Create: `miniprogram/custom-tab-bar/index.ts` — 处理选中项与 `switchTab`。
- Create: `miniprogram/custom-tab-bar/index.wxss` — 固定定位、圆角、阴影、安全区与 TDesign 变量。
- Create: `miniprogram/utils/tab-bar.ts` — 集中声明导航项并同步页面选中态。
- Modify: `miniprogram/app.json` — 启用微信自定义 TabBar。
- Modify: `miniprogram/pages/index/index.ts` — 主页显示时同步导航。
- Modify: `miniprogram/pages/categories/index.ts` — 分类页显示时同步导航。
- Modify: `miniprogram/pages/profile/index.ts` — 我的页显示时同步导航。
- Modify: `miniprogram/pages/index/index.wxss` — 给主页内容预留胶囊高度。
- Modify: `miniprogram/pages/categories/index.wxss` — 给双栏滚动内容预留胶囊高度。
- Modify: `miniprogram/pages/profile/index.wxml` — 改用 Profile 专用 Tab 留白。
- Modify: `miniprogram/pages/profile/index.wxss` — 给 Profile 内容预留胶囊高度。
- Modify: `miniprogram/app.wxss` — 保持非 Tab 页面使用通用小留白。
- Modify: `tests/navigation.test.ts` — 更新自定义导航配置契约。
- Create: `tests/custom-tab-bar.test.ts` — 覆盖组件结构、路由、页面同步、层级与留白契约。

### Task 1: 建立自定义导航契约

**Files:**
- Modify: `tests/navigation.test.ts`
- Create: `tests/custom-tab-bar.test.ts`
- Modify: `miniprogram/app.json`

- [ ] **Step 1: 写配置失败测试**

在 `tests/navigation.test.ts` 的配置类型中加入 `custom?: boolean`，把原生导航测试改成：

```ts
it('注册主页、分类和我的三个自定义 Tab', () => {
  expect(config.tabBar?.custom).toBe(true);
  expect(config.tabBar?.list.map((item) => item.pagePath)).toEqual([
    'pages/index/index',
    'pages/categories/index',
    'pages/profile/index'
  ]);
  expect(config.tabBar?.list.map((item) => item.text)).toEqual(['主页', '分类', '我的']);
});
```

- [ ] **Step 2: 运行测试并确认失败**

Run: `npx vitest run tests/navigation.test.ts`

Expected: FAIL，提示 `custom` 不是 `true`。

- [ ] **Step 3: 开启自定义 TabBar**

在 `miniprogram/app.json` 的 `tabBar` 中加入：

```json
"custom": true
```

保留三项 `pagePath` 和 `text`；旧 PNG 字段可以保留兼容，但自定义组件不再引用。

- [ ] **Step 4: 运行配置测试并确认通过**

Run: `npx vitest run tests/navigation.test.ts`

Expected: PASS。

- [ ] **Step 5: 提交配置契约**

```bash
git add miniprogram/app.json tests/navigation.test.ts
git commit -m "test(miniprogram): 锁定自定义底部导航契约"
```

### Task 2: 实现 TDesign 悬浮胶囊组件

**Files:**
- Create: `miniprogram/utils/tab-bar.ts`
- Create: `miniprogram/custom-tab-bar/index.json`
- Create: `miniprogram/custom-tab-bar/index.wxml`
- Create: `miniprogram/custom-tab-bar/index.ts`
- Create: `miniprogram/custom-tab-bar/index.wxss`
- Create: `tests/custom-tab-bar.test.ts`

- [ ] **Step 1: 写组件和状态同步失败测试**

测试读取组件配置与模板，并直接测试同步函数：

```ts
expect(componentConfig.usingComponents).toEqual({
  't-tab-bar': 'tdesign-miniprogram/tab-bar/tab-bar',
  't-tab-bar-item': 'tdesign-miniprogram/tab-bar-item/tab-bar-item'
});
expect(template).toContain('shape="round"');
expect(template).toContain('theme="tag"');
expect(template).toContain('bindchange="onChange"');

const setData = vi.fn();
syncCustomTabBar({ getTabBar: () => ({ setData }) }, '/pages/categories/index');
expect(setData).toHaveBeenCalledWith({ value: '/pages/categories/index' });
```

- [ ] **Step 2: 运行测试并确认失败**

Run: `npx vitest run tests/custom-tab-bar.test.ts`

Expected: FAIL，提示组件文件或 `syncCustomTabBar` 不存在。

- [ ] **Step 3: 实现集中导航数据与同步函数**

创建 `miniprogram/utils/tab-bar.ts`：

```ts
export const TAB_ITEMS = [
  { value: '/pages/index/index', label: '主页', icon: 'home' },
  { value: '/pages/categories/index', label: '分类', icon: 'app' },
  { value: '/pages/profile/index', label: '我的', icon: 'user' }
] as const;

export type TabPath = (typeof TAB_ITEMS)[number]['value'];

interface TabBarHost {
  getTabBar(): { setData(data: { value: TabPath }): void } | null;
}

export function syncCustomTabBar(host: TabBarHost, value: TabPath): void {
  host.getTabBar()?.setData({ value });
}
```

- [ ] **Step 4: 实现 TDesign 自定义组件**

`miniprogram/custom-tab-bar/index.json`：

```json
{
  "component": true,
  "styleIsolation": "apply-shared",
  "usingComponents": {
    "t-tab-bar": "tdesign-miniprogram/tab-bar/tab-bar",
    "t-tab-bar-item": "tdesign-miniprogram/tab-bar-item/tab-bar-item"
  }
}
```

`miniprogram/custom-tab-bar/index.wxml`：

```xml
<view class="floating-tab-shell">
  <t-tab-bar value="{{value}}" shape="round" theme="tag" fixed="{{false}}" split="{{false}}" bordered="{{false}}" safe-area-inset-bottom="{{false}}" bindchange="onChange">
    <t-tab-bar-item wx:for="{{items}}" wx:key="value" value="{{item.value}}" icon="{{item.icon}}">{{item.label}}</t-tab-bar-item>
  </t-tab-bar>
</view>
```

`miniprogram/custom-tab-bar/index.ts`：

```ts
import { TAB_ITEMS } from '../utils/tab-bar';
import type { TabPath } from '../utils/tab-bar';

Component({
  data: { value: '/pages/index/index' as TabPath, items: TAB_ITEMS },
  methods: {
    onChange(event: WechatMiniprogram.CustomEvent<{ value: TabPath }>) {
      const value = event.detail.value;
      if (value === this.data.value) return;
      this.setData({ value });
      void wx.switchTab({ url: value });
    }
  }
});
```

- [ ] **Step 5: 添加胶囊样式**

`miniprogram/custom-tab-bar/index.wxss` 使用以下核心规则：

```css
.floating-tab-shell {
  --td-tab-bar-bg-color: #fff;
  --td-tab-bar-active-bg: #e8f1ff;
  --td-tab-bar-active-color: #0756c7;
  --td-tab-bar-color: #697b93;
  --td-tab-bar-height: 104rpx;
  position: fixed;
  z-index: 1000;
  right: 24rpx;
  bottom: calc(env(safe-area-inset-bottom) + 16rpx);
  left: 24rpx;
  overflow: hidden;
  border: 1rpx solid rgb(7 86 199 / 8%);
  border-radius: 999rpx;
  background: #fff;
  box-shadow: 0 18rpx 48rpx rgb(26 48 82 / 18%);
}
```

- [ ] **Step 6: 运行组件测试并确认通过**

Run: `npx vitest run tests/custom-tab-bar.test.ts tests/navigation.test.ts`

Expected: PASS。

- [ ] **Step 7: 提交自定义组件**

```bash
git add miniprogram/custom-tab-bar miniprogram/utils/tab-bar.ts tests/custom-tab-bar.test.ts
git commit -m "feat(miniprogram): 添加TDesign悬浮胶囊导航"
```

### Task 3: 同步三个页面并避免内容遮挡

**Files:**
- Modify: `miniprogram/pages/index/index.ts`
- Modify: `miniprogram/pages/categories/index.ts`
- Modify: `miniprogram/pages/profile/index.ts`
- Modify: `miniprogram/pages/index/index.wxss`
- Modify: `miniprogram/pages/categories/index.wxss`
- Modify: `miniprogram/pages/profile/index.wxml`
- Modify: `miniprogram/pages/profile/index.wxss`
- Modify: `miniprogram/app.wxss`
- Modify: `tests/custom-tab-bar.test.ts`

- [ ] **Step 1: 写页面同步失败测试**

使用 TypeScript AST 定位三个页面的 `Page({...}).onShow`，断言第一条语句调用 `syncCustomTabBar` 并传入各自固定路径，第二条语句再调用业务加载：

```ts
expectOnShowContract(homePagePath, '/pages/index/index');
expectOnShowContract(categoryPagePath, '/pages/categories/index');
expectOnShowContract(profilePagePath, '/pages/profile/index');
```

同时验证通用 `.safe-bottom` 保持 `24rpx + safe-area`，主页保持 `176rpx + safe-area`，分类双栏和 Profile 专用留白均至少为 `160rpx + safe-area`；Profile 不再使用通用类，非 Tab 详情页继续使用通用类。

- [ ] **Step 2: 运行测试并确认失败**

Run: `npx vitest run tests/custom-tab-bar.test.ts`

Expected: FAIL，提示页面尚未按顺序同步导航，或 Tab 页面留白契约未满足。

- [ ] **Step 3: 在三个页面同步选中态**

每个页面导入 `syncCustomTabBar`，并在现有 `onShow` 的业务加载前调用：

```ts
onShow() {
  syncCustomTabBar(this, '/pages/index/index');
  void this.load();
}
```

分类页和我的页分别使用自身路径，保留原有加载、epoch 与恢复逻辑。

- [ ] **Step 4: 调整页面底部留白**

- `app.wxss`：通用 `.safe-bottom` 保持 `calc(env(safe-area-inset-bottom) + 24rpx)`，避免非 Tab 详情页出现额外空白。
- `pages/index/index.wxss`：主页底部 padding 使用 `calc(env(safe-area-inset-bottom) + 176rpx)`。
- `pages/categories/index.wxss`：`.sidebar-safe, .content-safe` 高度使用 `calc(env(safe-area-inset-bottom) + 160rpx)`。
- `pages/profile/index.wxml`：把通用 `.safe-bottom` 替换为 Profile 专用 `.profile-tab-safe`。
- `pages/profile/index.wxss`：`.profile-tab-safe` 高度使用 `calc(env(safe-area-inset-bottom) + 160rpx)`。

- [ ] **Step 5: 运行聚焦测试和完整验证**

Run: `npx vitest run tests/custom-tab-bar.test.ts tests/navigation.test.ts`

Expected: PASS。

Run: `npm run verify`

Expected: TypeScript、ESLint、Stylelint、Prettier、前端测试、云函数测试及云函数构建全部通过。

- [ ] **Step 6: 微信开发者工具验收**

重新编译并依次点击主页、分类、我的：

- 三页均显示同一白色悬浮胶囊。
- 当前项显示浅蓝圆角选中态。
- iPhone 模拟器底部安全区无遮挡。
- 分类双栏列表和我的恢复列表可滚动到胶囊上方。
- 控制台没有 WXML、组件路径或 `getTabBar` 错误。

- [ ] **Step 7: 提交页面集成**

```bash
git add miniprogram/app.wxss miniprogram/pages/index miniprogram/pages/categories miniprogram/pages/profile tests/custom-tab-bar.test.ts
git commit -m "feat(miniprogram): 接入悬浮导航页面状态"
```

### Task 4: 最终审查与交付

**Files:**
- Review: `miniprogram/custom-tab-bar/**`
- Review: `miniprogram/utils/tab-bar.ts`
- Review: `miniprogram/app.json`
- Review: `miniprogram/pages/{index,categories,profile}/**`
- Review: `tests/custom-tab-bar.test.ts`
- Review: `tests/navigation.test.ts`

- [ ] **Step 1: 检查需求映射**

确认 TDesign `shape="round"`、悬浮胶囊外观、三入口、文字、选中态、安全区、页面留白和 `switchTab` 全部有代码及测试证据。

- [ ] **Step 2: 运行最终验证**

Run: `npm run verify && git diff --check && git status --short`

Expected: 验证通过、diff 检查无输出、仅存在已知计划内提交或工作树干净。

- [ ] **Step 3: 记录最终提交**

Run: `git log --oneline -5`

Expected: 能看到配置契约、TDesign 组件和页面集成的细粒度提交。

### Task 5: 修复分类编辑器与自定义导航的点击穿透

开发者工具运行验收发现，分类编辑器与微信自定义 TabBar 不共享普通页面层叠上下文，仅比较 CSS `z-index` 不能阻止底部导航响应点击。

- [x] 新增回归测试：分类编辑器打开时隐藏导航，关闭时恢复。
- [x] `syncCustomTabBar` 同步路径时恢复默认可见状态，并提供 `setCustomTabBarHidden` 安全控制可见性。
- [x] 分类页所有编辑器打开入口隐藏导航，关闭入口恢复导航。
- [x] `custom-tab-bar` 使用 `wx:if="{{!hidden}}"` 从视图中移除隐藏导航，避免点击穿透。
- [x] 在微信开发者工具复测弹窗开关，以及“分类 → 我的 → 主页”切换。
