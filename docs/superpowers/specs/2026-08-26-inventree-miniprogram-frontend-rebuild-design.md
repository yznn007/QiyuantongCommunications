# InvenTree 风格小程序前端整体重构设计

**日期：** 2026-08-26
**状态：** 核心代码与本地自动化通过；视觉重构继续进行，待微信开发者工具、测试云环境与真机验收
**工作分支：** `codex/inventree-cloudbase-core`
**范围：** 以已完成的 InvenTree 风格 CloudBase 核心库存后端为目标，整体替换 `miniprogram/` 的运行时页面、客户端 DTO、导航和交互。
**切换方式：** 新前端与新后端一起切换；不兼容旧页面、旧 API 或旧数据模型。

## 1. 目标

将现有以“主页 / 分类 / 物品 / 数量库存”为中心的小程序，重建为以 InvenTree 实体关系为核心的移动库存工作台：

```text
PartCategory → Part → StockItem → StockTracking
                   ↑        ↓
              StockLocation ← 库存命令
```

用户能在手机上先定位库位或物料，再进入实际 `StockItem`，并在同一实体详情中完成收货、增加、领用、调拨、调整、合并、盘点和追溯。小程序保留微信原生操作效率与 TDesign 组件，不复制 InvenTree 的桌面侧边栏、表格布局或 React/Mantine 实现代码。

界面与交互直接参考独立仓库 `inventree/inventree-app` 的移动端实现，而不是从桌面端自行推导一套移动样式。页面骨架按其 `AppBar + TabBar + 摘要 Card/ListTile + 通栏 ListTile + BottomAppBar/SpeedDial` 映射到微信小程序：顶部实体标题与编辑入口、实体摘要块、详情级分段 Tab、整行信息项、右侧关键数量或状态、底部扫码入口、上下文库存动作菜单，以及针对窄屏组织的表单。TDesign Miniprogram 负责实现这些模式；不得把“使用 TDesign”误解成套用通用演示卡片或重新发明另一套信息架构。

第一期只交付可用的核心库存模块。采购、销售、BOM、生产、公司与价格等功能保持后端角色和领域扩展边界，但没有入口、空白页或模拟数据。

## 2. 不变边界与明确排除项

- 所有数据仍只经 `页面 → 客户端 API → inventory-api 云函数 → CloudBase` 流动；小程序不直接读写数据库。
- 库存事实来源是 `StockItem.quantityAtomic`；`Part` 详情只展示由后端聚合得到的数量，前端不维护或回写总库存。
- 所有库存数量在客户端以服务端返回的 `QuantityDto.value` 字符串展示和编辑；不得用 JavaScript 浮点数计算、比较或格式化库存。
- 写入动作必须生成一次 `requestId` 并携带目标实体 `expectedVersion`；网络重试沿用同一个 `requestId`。
- 归档替代删除。前端只发归档动作，不能提供硬删除、旧数据迁移、备份导入或旧 `item_instances` 管理入口。
- 旧页面、`miniprogram/models/api.ts` 旧 DTO、旧库存 CSV、旧备份、旧 `categories` / `items` / `stock_movements` 接口和相关测试会在新页面验证完成后删除，不提供桥接层。
- TDesign Miniprogram 是唯一组件库。Material 3 只作为颜色、间距、圆角、层级和状态反馈的视觉原则，不引入第二套组件库。

## 3. 信息架构

### 3.1 主导航

自定义 TabBar 固定为三个常驻页面，并在中间提供全局扫码入口：

| 入口 | 页面 | 作用 |
| --- | --- | --- |
| 库存 | `pages/stock/index` | 默认入口；展示库存概览、顶级库位和最近库存动作。 |
| 物料 | `pages/parts/index` | 按 `PartCategory` 浏览、搜索和维护 `Part`。 |
| 扫码 | `pages/scan/index` | 中间主操作，不是 Tab 页面；扫描后解析为 `StockItem` 或 `Part` 并直接跳转。 |
| 我的 | `pages/profile/index` | 当前账号状态和按授权范围显示的管理工具入口；不展示权限明细。 |

采购、销售、BOM、生产不出现在 TabBar、个人页或设置页。它们以后以 InvenTree 的并列模块方式接入，而不是插入现有库存页的临时开关。

### 3.2 页面树

```text
pages/
├─ access/index                  # 未获邀请、初始化等待、重新检查授权
├─ stock/index                   # Tab：库存概览与顶级库位
├─ stock-location/index          # 单个库位：祖先、子库位、库存项
├─ stock-item/index              # 单个 StockItem：详情、操作、追溯
├─ stock-command/index           # 统一库存命令表单；kind 决定字段和校验
├─ stocktake/index               # 盘点会话、盘点行与逐行结算
├─ parts/index                   # Tab：分类筛选、搜索、Part 列表
├─ part/index                    # 单个 Part：概览、库存项、历史、参数
├─ part-editor/index             # 新建或编辑 Part
├─ part-category-editor/index    # 新建、编辑或重挂 PartCategory
├─ scan/index                    # 相机扫码、手工输入和解析结果跳转
├─ profile/index                 # Tab：用户与管理入口
├─ admin/index                   # 管理中心入口
├─ admin-groups/index            # 用户组与领域权限
├─ admin-invites/index           # 邀请、成员状态
├─ admin-stock-statuses/index    # 库存状态与默认状态
└─ admin-parameters/index        # 参数模板与分类默认参数
```

`app.json` 只注册上述页面。旧 `index`、`categories`、`items`、`item-form`、`item-detail`、`data-backup`、`appearance`、`settings`、`about`、`disabled-content` 和旧 `stock` 页面不会保留在注册表中。

### 3.3 关键页面结构

#### 库存工作区

`pages/stock/index` 直接对应移动端的顶级库存位置页：顶部固定“库位 / 库存项”Tab；库位视图仅用一张摘要卡概括 Part 数、库存实体数和有库存 Part 数，之后以通栏行展示分单位库存总量、顶级库位和最近追溯；库存项视图展示全部实际库存实体。不同单位的数量不得合并成一个错误总数。

顶级库位是主要内容；每张库位卡显示名称、是否外部/结构库位、直接子库位数量和活动库存实体数量。点击进入 `stock-location`。页面提供扫码、创建库位和发起盘点快捷动作，按钮是否出现由当前权限决定。

`pages/stock-location/index` 使用移动端返回栈和可点击的祖先路径替代桌面面包屑。它分为“子库位”和“库存项”两段，库存项只显示名称、IPN、数量、批次或序列号、状态和更新时间。结构库位不显示收货入口；普通库位的新增库存动作跳转到 `stock-command?kind=receive&locationId=...`。

#### 物料工作区

`pages/parts/index` 直接对应移动端的顶级物料分类页：顶部固定“分类 / 物料”Tab；分类视图以路径、子分类数和物料数的通栏行逐级定位，点击后切换到该分类的物料列表；物料视图提供关键字与分类筛选。`Part` 行显示 IPN、名称、单位、追踪模式、聚合库存和归档状态，不显示前端计算出的库存。

`pages/part/index` 固定为四个视图：

1. 概览：主数据、追踪模式、标记和总库存；
2. 库存项：该 Part 的所有活动 `StockItem`，可按库位和状态筛选；
3. 历史：该 Part 的 `StockTracking` 时间线；
4. 参数：已应用的 Part 参数。

未来 BOM 是该详情页的预留模块位，但在 BOM API 真实可用前不显示 Tab、按钮或空状态。

#### StockItem 详情与库存命令

`pages/stock-item/index` 是实际库存的唯一操作中心。信息区展示关联 Part、库位、状态、数量、批次或序列号、条码、备注和谱系；所有关联实体均可跳转。下方的操作栏只显示当前用户有权限、当前追踪模式允许、且库存状态满足前提的动作。

库存动作统一进入 `pages/stock-command/index`，不把复杂表单堆进列表页：

| `kind` | 来源 | 必填字段 | 成功后的去向 |
| --- | --- | --- | --- |
| `receive` | Part 或库位 | Part、库位、状态、数量；批次/序列号按模式要求 | 新 StockItem 详情 |
| `add` | StockItem | 数量、版本、可选备注 | 原 StockItem 刷新 |
| `remove` | StockItem | 数量、版本、可选备注 | 原详情或归档结果 |
| `transfer` | StockItem | 目标库位、数量、版本、可选备注 | 结果 StockItem 详情 |
| `adjust` | StockItem | 精确数量、版本、必填原因 | 原详情或归档结果 |
| `merge` | 多个 StockItem | 来源、目标库位、版本、备注 | 新目标 StockItem 详情 |
| `count` | 盘点行 | 实盘数量、盘点行版本 | 盘点会话 |

表单始终由 Part 的 `trackingMode` 和 `quantity.precision` 驱动：无追踪不能填批次/序列号，批次模式必须填批次号，序列号模式数量固定为一完整单位且必须填序列号。前端仅做即时输入提示，服务端校验是唯一安全边界。

`StockTracking` 使用时间线而非桌面数据表，显示动作、增减量、操作人、时间、原因、前后数量、来源与目标库位。详情支持只读访问已归档库存项的追溯，但不提供写操作。

#### 扫码、访问与管理

`pages/scan/index` 先调用微信扫码能力，再调用 `scan.resolve`。结果为 `stockItem` 时跳转库存实体详情，结果为 `part` 时跳转物料详情；未找到、冲突或无权限在当前页明确提示，不猜测扣减对象。

应用启动先调用 `bootstrap`。无有效用户或邀请时只显示 `access` 页面及“等待管理员邀请 / 重新检查”操作；已授权用户才能进入 TabBar。根据后续确认的 `2026-08-27-pending-invite-openid-design.md`，`access` 页面可在首次所有者配置或等待邀请时显示并复制当前 OpenID；这是唯一例外，业务页面和本地会话不得显示或保存原始 OpenID。

管理页由领域权限逐项控制，首期包括用户组、邀请/成员、库存状态、参数模板与分类默认参数。前端可隐藏无权限入口，但云函数授权结果始终优先于任何本地显示逻辑。

## 4. 客户端代码边界

新前端保留原生小程序 + TypeScript，不引入 React、Taro、uni-app 或全局状态框架。目录按业务与职责拆分：

```text
miniprogram/
├─ app.ts                         # CloudBase 初始化、bootstrap 和访问分流
├─ app.json                       # 新页面注册和三项 TabBar
├─ models/
│  └─ core-api.ts                 # 云函数 DTO、权限、数量、分页和命令类型
├─ services/
│  ├─ cloud-api.ts                # 通用 wx.cloud.callFunction 包装与网络错误映射
│  └─ core-inventory-api.ts       # 唯一的类型化动作包装，不暴露集合字段
├─ state/
│  └─ session.ts                  # 当前 bootstrap、权限和刷新生命周期
├─ utils/
│  ├─ request-id.ts               # 一次用户提交生成一次请求 ID
│  ├─ quantity.ts                 # 仅校验和显示服务端数量字符串
│  ├─ routes.ts                   # 实体 ID 到页面路径的唯一映射
│  ├─ scan.ts                     # 相机/手工扫码统一入口
│  └─ tab-bar.ts                  # 三项 TabBar 选中态与中间扫码动作
├─ components/
│  ├─ entity-card/                # Part、库位、StockItem 的可复用摘要卡
│  ├─ quantity-field/             # 精确十进制字符串输入
│  ├─ permission-actions/         # 允许动作的统一呈现和防重复提交
│  ├─ tracking-timeline/          # 不可变库存追溯记录
│  ├─ hierarchy-path/             # 分类或库位的移动端路径
│  └─ empty-state/                # 无数据、无权限、归档和错误状态
└─ pages/                          # 仅包含第 3.2 节的新页面树
```

每一个页面只管理其 `data`、加载状态、筛选状态和事件处理；可测试的数据转换放在同目录的 `*-state.ts` 或 `*-view-model.ts` 中。组件不调用云函数，服务层不调用 `setData`，页面也不拼接库存命令 payload。

## 5. API 与 DTO 契约

现有核心后端的写入命名空间作为唯一命令入口：`stock.receive`、`stock.add`、`stock.remove`、`stock.transfer`、`stock.adjust`、`stock.merge`、`stocktakes.*` 和 `scan.resolve`。客户端只经 `core-inventory-api.ts` 调用它们。

在开始页面实现前，后端读模型必须补全为前端 DTO，而不是让页面从多个原始文档拼装领域关系：

| 读动作 | 必须返回的内容 | 使用页面 |
| --- | --- | --- |
| `stockLocations.get` | 当前库位、祖先路径、直接子库位摘要、直接 StockItem 摘要与允许动作 | 库位详情 |
| `stockItems.get` | StockItem、关联 Part、库位、状态、数量、谱系和允许动作 | 库存实体详情 |
| `stockTracking.list` | 精确指定 `stockItemId` 或 `partId` 的降序、游标分页追溯 DTO | StockItem / Part 历史 |
| `parts.get` | Part、聚合库存、库存项摘要、参数、允许动作 | Part 详情 |
| `parts.list` / `stockItems.list` | 可筛选的摘要 DTO，包含显示所需的关联名称和格式化数量 | 物料 / 库存列表 |
| `dashboard.summary` | 不同单位分组的数量、实体计数、顶级库位摘要和最近追溯项 | 库存主页 |

每个摘要和详情 DTO 都包含 `id`、`version`、`archivedAt?`、格式化数量、可跳转关联 ID 与 `allowedActions`。原始数据库集合名、原始日期对象和原子数量计算细节不得泄漏到页面层；OpenID 仅允许按上一节定义的访问页例外展示。

客户端把云函数错误映射为固定交互：

| 错误 | 行为 |
| --- | --- |
| `NETWORK_ERROR` | 保留表单和原请求 ID，提供重试。 |
| `STATE_CONFLICT` | 告知数据已更新，重新加载详情后让用户确认。 |
| `STOCK_INSUFFICIENT` | 保留输入，标明可用库存不足。 |
| `ARCHIVE_CONFLICT` | 展示未满足的活动关联，不尝试强制归档。 |
| `AUTH_FORBIDDEN` | 返回访问页或刷新 bootstrap，不把权限失败伪装为网络错误。 |
| `VALIDATION_FAILED` | 将服务端字段错误显示在对应表单项。 |

## 6. 视觉与交互规则

- InvenTree Mobile App 是直接的页面结构与交互参考。库位详情采用“详情 / 库存项”，Part 详情采用“详情 / 库存 / 参数 / 历史”，StockItem 采用“详情 / 操作 / 历史”；微信小程序可根据已实现功能调整 Tab 数量，但不能把这些实体关系压成无层级的卡片堆。
- 页面只允许实体摘要使用单张 Card；摘要之后必须是无独立圆角、无独立阴影的通栏信息行。顶部 Tab 使用主色背景并与原生导航栏形成连续的移动端页头，实体上下文操作集中到右下角 FAB 和动作面板。
- 实体详情顶部必须先显示图片或实体图标、主名称、说明和状态；下方信息采用整行列表，左侧图标，中间标签与补充说明，右侧显示数量、状态或进入箭头。Part、库位和 StockItem 关联必须可点击，不得向用户展示裸 `partId`、`locationId`、`statusCode` 或模板 ID。
- 库位、Part 和库存项列表沿用移动端的高信息密度行：左侧缩略图或类型图标，中间名称与路径/说明，右侧数量或计数。列表项之间使用分隔线，不得每条都包成独立阴影卡片。
- 全局扫码和当前实体动作放在底部易触达区域。StockItem 的增加、领用、调拨、调整、合并和盘点通过上下文动作面板集中展示；危险动作使用明确颜色、影响说明和二次确认。
- 使用 TDesign 的导航、搜索、输入、选择器、弹层、标签、列表、空状态和加载态；同一控件不同时使用 TDesign 与 WeUI/Vant。
- 视觉使用 Material 3 式的清晰层级：页面背景、中性卡片、单一主操作色、状态色、16–24 rpx 间距和可触达的 88 rpx 操作高度。不能将桌面多列表格压缩进手机屏幕。
- 状态以颜色加文字表达，不能只用颜色；批次、序列号、归档、外部库位、结构库位和不可用库存状态均有明确标签。
- 所有危险动作先显示实体、数量和影响；归档和调整必须二次确认，调整与盘点原因不能为空。
- 长列表先提供关键词、分类/库位/状态筛选，再提供分页或“加载更多”；不能一次把全量库存渲染到页面。
- 页面进入、`onShow`、写入成功和扫码返回后按页面数据依赖局部刷新，不依赖旧全局 `items` 缓存。

## 7. 测试、验收与切换

自动化测试必须随重构替换，不保留对旧页面文案或路径的快照断言：

1. `core-inventory-api`：每个动作 payload、`requestId` 复用、`expectedVersion` 传递和错误映射；
2. 页面 view-model：库位树、分类路径、Part/StockItem 卡片、不同追踪模式表单字段、数量字符串、权限动作和归档态；
3. 扫码：`stockItem`、`part`、未找到、冲突和无权限路径；
4. 页面注册与 TabBar：新三项导航、全局扫码、旧页面和旧资产不再被引用；
5. TDesign 注册：每个新页面和组件的 `usingComponents` 都可解析；
6. 回归：`npm run typecheck`、`npm run lint:ts`、`npm run lint:style`、`npm run format:check`、`npm test` 与 `npm run verify:cloud` 全部通过。

真机和测试云环境验收必须验证：首位所有者与邀请状态、普通成员与管理员可见性、相机扫码、三种追踪模式、弱网重试幂等、版本冲突、负库存拒绝、库存归档、库位调拨、盘点逐行结算与追溯可见性。

切换顺序固定为：完成新的后端读 DTO → 完成新小程序与自动化测试 → 在测试云环境部署新云函数并构建 npm → 真机验收 → 与新小程序一同发布。旧前端不能连接新后端；旧云端集合的导出、保留或物理清除仍是独立生产运维操作，必须单独授权。

## 8. 参考

- [InvenTree Mobile 源码](https://github.com/inventree/inventree-app)
- [InvenTree Mobile App](https://docs.inventree.org/en/latest/app/)
- [InvenTree 用户界面](https://docs.inventree.org/en/latest/concepts/ui/)
- [InvenTree 库存视图](https://docs.inventree.org/en/stable/app/stock/)
- [InvenTree 物料视图](https://docs.inventree.org/en/stable/part/views/)
- [InvenTree 库存追溯](https://docs.inventree.org/en/stable/stock/tracking/)
