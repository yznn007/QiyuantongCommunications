# TDesign 悬浮胶囊底部导航设计

## 目标

把当前微信原生底部导航替换为悬浮胶囊式导航，保留“主页、分类、我的”三个一级入口，并与现有启元通通讯视觉风格保持一致。

## 组件选择

使用 TDesign Miniprogram 1.16.0：

- `t-tab-bar`：提供 `shape="round"`、`theme="tag"`、`split="false"` 和安全区适配。
- `t-tab-bar-item`：承载三个入口，并通过 `link-type="switchTab"` 切换原生 Tab 页面。
- TDesign 内置图标：主页使用 `home`，分类使用 `app`，我的使用 `user`。

微信原生 TabBar 本身不能实现真正的悬浮外边距与胶囊阴影，因此在 `app.json` 中启用自定义 TabBar，并在标准 `custom-tab-bar` 组件目录实现统一导航。

## 视觉设计

- 导航整体固定在窗口底部，左右各留 `24rpx`，底部距离由安全区与 `16rpx` 视觉间距共同决定。
- 胶囊使用白色背景、完整圆角和柔和投影，与当前浅色页面背景形成层次。
- 未选中项使用蓝灰色图标与文字；选中项使用浅蓝圆角标签底色和品牌蓝前景色。
- 保留“主页、分类、我的”短文字，避免仅靠图标造成入口歧义。
- 胶囊不会铺满屏幕底边，外部区域透明，视觉上呈悬浮状态。
- 页面底部留白统一覆盖胶囊高度和安全区，避免列表内容及按钮被遮挡。

## 结构与状态

新增 `miniprogram/custom-tab-bar/` 组件：

- `index.json` 注册 TDesign TabBar 组件。
- `index.wxml` 描述三个固定入口。
- `index.ts` 保存当前值，并在 change 事件中调用 `wx.switchTab`。
- `index.wxss` 负责悬浮定位、胶囊外观和 TDesign CSS 变量覆盖。

每个 Tab 页面在 `onShow` 中通过 `getTabBar()` 调用统一的 `syncTabBar(pagePath)` 工具同步选中项。同步逻辑只负责路径映射，不承载业务页面状态。

## 交互与异常边界

- 点击当前项不重复跳转。
- 点击其他项使用 `switchTab`，保持微信 Tab 页面语义和页面栈行为。
- `getTabBar()` 暂不可用时直接跳过，不影响页面加载。
- 自定义导航不显示徽标，不新增第四入口，不改变现有页面路由。
- 原有 PNG Tab 图标不再由运行时使用，但本次不删除，避免扩大变更范围。

## 验证

- 导航契约测试验证 `app.json` 启用 `custom: true`，三个页面和文字保持不变。
- 组件测试验证 TDesign `shape="round"`、`theme="tag"`、`switchTab` 路由以及当前项防重复跳转。
- 页面测试验证三个 Tab 页面在 `onShow` 同步各自选中值。
- 运行 `npm run verify`。
- 在微信开发者工具重新编译，依次打开主页、分类、我的，检查胶囊悬浮、安全区、选中态和页面无遮挡。
