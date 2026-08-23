# TDesign Miniprogram 组件约束

本项目固定使用 `tdesign-miniprogram@1.16.0`。新增或修改界面时，先检查本清单并组合官方组件；没有合适组件时才补充微信原生结构。TDesign MCP 用于查询当前组件 API 和示例，但不进入小程序包体。

## 组件清单

按当前已安装版本的公开组件目录归类如下：

- 基础：`button`、`icon`、`link`、`text`、`divider`、`fab`。
- 布局：`row`、`col`、`grid`、`grid-item`、`cell`、`cell-group`、`scroll-view`、`sticky`。
- 导航：`navbar`、`tab-bar`、`tab-bar-item`、`tabs`、`tab-panel`、`side-bar`、`side-bar-item`、`indexes`、`indexes-anchor`、`back-top`、`footer`。
- 输入与选择：`form`、`form-item`、`input`、`textarea`、`search`、`checkbox`、`checkbox-group`、`radio`、`radio-group`、`switch`、`slider`、`stepper`、`rate`、`picker`、`picker-item`、`date-time-picker`、`cascader`、`tree-select`、`color-picker`、`upload`、`attachments`、`segmented`、`check-tag`。
- 数据展示：`avatar`、`avatar-group`、`badge`、`tag`、`image`、`image-viewer`、`qrcode`、`table`、`progress`、`count-down`、`steps`、`step-item`、`collapse`、`collapse-panel`、`swiper`、`swiper-nav`、`paragraph`、`title`、`watermark`。
- 反馈与浮层：`loading`、`skeleton`、`empty`、`result`、`toast`、`message`、`message-item`、`notice-bar`、`dialog`、`popup`、`overlay`、`drawer`、`popover`、`action-sheet`、`dropdown-menu`、`dropdown-item`、`guide`、`pull-down-refresh`、`swipe-cell`、`transition`、`calendar`。
- 对话场景：`chat-list`、`chat-message`、`chat-content`、`chat-sender`、`chat-actionbar`、`chat-loading`、`chat-markdown`、`chat-record`、`chat-thinking`。
- 全局配置：`config-provider`。

`common`、`locale`、`mixins` 和组件包内部的 `miniprogram_npm` 属于实现基础设施，不作为页面组件直接注册。

## 强制选择顺序

1. 先使用已有页面中已注册的 TDesign 组件。
2. 再从上方清单选择语义匹配的官方组件，并通过 `usingComponents` 按需注册。
3. 只使用官方属性、事件、插槽、外部样式类和 CSS 变量做必要调整。
4. 官方组件无法表达业务内容时，才使用微信原生 `view`、`scroll-view`、`image`、`input` 等结构承载业务数据。
5. 自制通用组件前必须确认 TDesign 没有等价组件，并在设计文档中记录原因。

## 样式边界

- 不复制或改写 TDesign 源码，不修改 `miniprogram_npm`。
- 不用深层选择器依赖 `.t-xxx__element`、`.t-xxx--state` 等内部 DOM 和类名。
- 不为了视觉差异重做 Button、Tabs、SideBar、Dialog、Picker、Search、Segmented、Checkbox 等已有交互组件。
- 页面样式只负责业务布局、容器尺寸、间距、滚动区域和安全区；组件颜色、字号、状态与动效优先保留官方默认值。
- 需要品牌化时优先使用项目设计变量和 TDesign 官方 CSS 变量，不使用大范围 `!important`。
- 图标优先使用 `t-icon` 官方图标名，不自行绘制同义 SVG 或字符图标。

## 当前业务映射

- 底部导航：`t-tab-bar`、`t-tab-bar-item`，外层只负责悬浮胶囊位置和安全区。
- 分类一级导航：`t-side-bar`、`t-side-bar-item`。
- 分类二级导航：`t-tabs`、`t-tab-panel`。
- 一级分类紧凑管理菜单：`t-popover` 内组合 `t-button`，不额外占用工具栏行。
- 物品列表/宫格切换：`t-segmented`；列表使用 `t-cell-group`、`t-cell`，三列宫格使用 `t-grid`、`t-grid-item`。分类浏览只显示受控的 `t-icon`、名称和数量，不显示物品图片。
- 物品图标选择：使用 `t-popup`、`t-grid`、`t-grid-item`、`t-icon`；只允许项目白名单内且经 TDesign MCP 确认存在的官方图标名。图片仅在物品详情展示。
- 分类批量选择与归属：`t-checkbox-group`、`t-checkbox`、`t-picker`、`t-picker-item`。
- 个人中心：`t-avatar`、`t-tag`、`t-cell-group`、`t-cell`。
- 外观设置：`t-color-picker`、`t-radio-group`、`t-radio`、`t-button`、`t-dialog`；设置只写入本地存储。
- 已停用内容：`t-cell-group`、`t-cell`、`t-button`、`t-dialog`、`t-empty`，恢复与永久删除必须分开。
- 危险操作确认：`t-dialog`；普通停用确认使用微信原生模态框仅为兼容现有流程，后续改造时优先统一到 `t-dialog`。
- 搜索、按钮、加载和空状态：`t-search`、`t-button`、`t-loading`、`t-empty` 或 `t-result`。

## 开发检查

- 新增组件前确认 `miniprogram/pages/**/index.json` 使用官方包路径。
- 事件以当前安装版本实现和 TDesign MCP 文档为准，受控组件必须回写 `value`。
- 页面业务容器只使用 `--qyt-*` 语义颜色、字号、间距和圆角令牌；不得写死白色容器破坏深色模式。
- 修改后执行 `npm run verify`，并在微信开发者工具执行“工具 → 构建 npm”后重新编译。
