# InvenTree 风格 CloudBase 核心库存后端重构设计

**状态：** 已确认，待用户审阅本文档后编写实施计划
**范围：** `inventory-api` 云函数与其 CloudBase 数据模型；不实现新的小程序界面
**切换方式：** 新建模式，不兼容旧运行时和旧数据

## 1. 目标与边界

将当前以 `categories`、`items.quantity`、`item_instances` 和 `stock_movements` 为中心的单管理员库存后端，替换为 CloudBase 部署的 InvenTree 风格核心模型。真实库存的事实来源改为 `StockItem`；`Part` 只描述物料主数据，其库存总量由关联 `StockItem` 汇总得到。

本期交付以下后端能力：

- 层级 `PartCategory`、`Part`、模板与变体、通用参数。
- 层级 `StockLocation`、可配置 `StockStatus`、`StockItem` 与不可变 `StockTracking`。
- 收货、新增数量、领用、调拨、调整、显式合并、盘点，以及全链路幂等和负库存保护。
- 微信 OpenID 对应的用户、用户组、领域角色 CRUD 权限、首位所有者初始化与邀请入组。
- InvenTree 风格条码解析：先定位 `StockItem`，再定位 `Part`。

本期明确不实现采购单、销售单、BOM、生产单、报价/价格、币种、库存预警、到期/FEFO、离线写入、参数单位换算或新的小程序 UI。未来这些模块只能通过本设计的领域边界接入，不得重新引入 `Part.quantity` 作为库存事实来源。

`Company`、`Contact`、供应商料号、订单、BOM 与库存占用属于已确认的后续原生扩展模型；当前不会创建伪造的占用数量或临时保管模型。外借、维修和外部持有在本期统一用 `isExternal: true` 的库存地点表示，不维护预计归还日。

## 2. 已排除的方案

| 方案 | 结论 | 原因 |
| --- | --- | --- |
| 在旧 `Item` / `item_instances` 上追加 `trackingMode`、地点和权限字段 | 不采用 | 会同时保留两套库存事实来源，后续采购、销售、BOM 必然继续受旧模型约束。 |
| 部署一个外部 InvenTree 实例，小程序仅作客户端 | 不采用 | 后端必须完全由微信云开发部署和运维。 |
| CloudBase 原生实现 InvenTree 核心概念，并对事务与身份机制做适配 | 采用 | 保留 `Part → StockItem → Tracking`、地点、状态、权限和参数的领域边界，同时满足云函数与文档数据库限制。 |

## 3. 与现有后端的断裂点

| 现有模型 | 新模型 | 结论 |
| --- | --- | --- |
| 固定两级 `Category` | 任意层级 `PartCategory` | 移除 `level` 和“物料必须在二级分类”的约束。 |
| `Item.quantity` 为库存事实来源 | `Part` 的库存由多个 `StockItem` 汇总 | `Part` 不保存可写的总库存字段。 |
| `item_instances` 是旧设备分支 | 序列号模式下每一个 `StockItem` 是数量为一的实体 | 删除旧设备模型及迁移服务。 |
| `StockMovement` 只关联 `Item` | `StockTracking` 关联具体 `StockItem` 和库存命令 | 所有变动记录操作者、原因、前后值与来源。 |
| 单一 `ADMIN_OPENID` | OpenID → 用户 → 用户组 → 角色领域 CRUD 权限 | 所有业务动作由服务端授权。 |
| 条码只返回 `item` | `stockItem` 优先，`part` 次之 | 扫码直接进入可操作的实物库存。 |
| 停用加部分永久删除 | 全部业务记录只归档 | 不提供硬删除 API。 |

旧集合 `categories`、`items`、`item_instances`、`stock_movements` 与旧备份格式都不会被新代码读取、写入或迁移。部署新版本时，旧小程序页面会与新 API 不兼容；必须与用户自行设计的新前端同时切换。旧云端数据的导出、保留或物理清除属于单独的生产运维操作，需在明确指定环境并再次授权后执行，不能由云函数自动完成。

## 4. 领域模型

所有业务文档使用以下公共审计字段：`id`、`version`、`createdAt`、`createdByUserId`、`updatedAt`、`updatedByUserId`。可归档实体额外使用 `archivedAt`、`archivedByUserId` 和 `archiveReason`。`StockTracking` 与 `StockCommand` 永远不可修改或归档。

### 4.1 物料与参数

| 集合 | 关键字段 | 不变量 |
| --- | --- | --- |
| `part_categories` | `name`、`parentId?`、`description`、`imageFileId?`、活动关系计数 | 任意层级；不得形成环；归档前必须没有活动子分类、Part 或分类默认参数。 |
| `parts` | `ipn`、`name`、`description`、`revision`、`categoryId?`、`unit`、`quantityPrecision`、`trackingMode`、`variantOfPartId?`、`barcode?`、`flags`、`activeVariantCount`、`imageFileId?` | `ipn` 全局唯一；`quantityPrecision` 为 0–6；模板自身不持有库存，`activeVariantCount` 防止模板降级或归档，变体各自持有库存。 |
| `parameter_templates` | `name`、`modelType`、`description`、`unit?`、`choices?`、`isCheckbox`、`uniqueScope`、活动引用计数 | 参数只存元数据，不能驱动库存业务规则；有活动默认值或 Part 参数时不能归档或改变结构。 |
| `category_parameter_defaults` | `categoryId`、`templateId`、`defaultValue` | 新建 Part 时从本分类及祖先分类应用非唯一模板默认值。 |
| `part_parameters` | `partId`、`templateId`、`value` | 依据模板校验选项、布尔值和唯一性；不实现单位换算。 |

`Part.flags` 保留 InvenTree 的 `active`、`locked`、`virtual`、`template`、`assembly`、`component`、`testable`、`purchaseable`、`salable`、`consumable` 语义。库存核心 UI 只启用必要字段；BOM、采购和销售相关标志在对应模块上线前不触发业务流程。`trackingMode` 是 CloudBase 的明确实现字段：`none`、`batch`、`serial`；接口返回的 `trackable` 由它派生，避免两份可变状态。

### 4.2 库存地点、状态与实物库存

| 集合 | 关键字段 | 不变量 |
| --- | --- | --- |
| `stock_locations` | `name`、`parentId?`、`description`、`isExternal`、`isStructural` | 任意层级；`isExternal` 不向子地点继承；结构地点不能直接存放活动 `StockItem`。 |
| `stock_statuses` | `code`、`name`、`color`、`isAvailable`、`isDefault` | 系统初始化至少提供可用与隔离状态；唯一默认状态由 `inventory_meta/stockStatusDefault` 指针维护，管理员可在管理中心切换。 |
| `stock_items` | `partId`、`locationId`、`statusCode`、`quantityAtomic`、`batchCode?`、`serialNumber?`、`barcode?`、`note`、`sourceStockItemId?`、`mergedFromStockItemIds?` | 代表特定地点内的物理数量；批次模式必须有批次号；序列号模式数量必须恰为一个单位；数量始终大于零。 |
| `stock_commands` | `id=requestId`、`kind`、`payloadHash`、`actorUserId`、`result`、`occurredAt` | 为一次用户提交提供幂等边界；同一请求号但内容不同必须失败。 |
| `stock_tracking` | `commandId`、`lineNo`、`stockItemId`、`partId`、`kind`、`deltaAtomic`、`beforeAtomic`、`afterAtomic`、`fromLocationId?`、`toLocationId?`、`note`、`actorUserId`、`occurredAt` | 仅追加；每个成功的库存命令至少产生一条记录。 |
| `stocktakes` | `scopeLocationId?`、`state`、`openedByUserId`、`openedAt`、`closedAt?` | 正式盘点会话，不把整次大盘点放进单个事务。 |
| `stocktake_lines` | `stocktakeId`、`stockItemId`、`expectedVersion`、`expectedAtomic`、`countedAtomic?`、`commandId?` | 每一条差异通过独立的、可重试的库存命令结算。 |

数量绝不使用 JavaScript 浮点数。客户端提交十进制字符串，服务端按 `Part.quantityPrecision` 精确转换为 `quantityAtomic`；响应同时返回原子值、精度和格式化字符串。所有原子数量必须是安全整数。序列号模式的 `quantityAtomic` 必须等于 `10 ^ quantityPrecision`；批次和无追踪模式必须为正数。追踪模式一旦存在活动 `StockItem` 即不可修改。

`Part` 的库存总量由非归档 `StockItem` 按 `partId` 在查询时汇总；地点库存同理按 `locationId` 汇总。第一期不维护可写的汇总缓存，因此不会出现“物料总量”和实物库存不同步的问题。

### 4.3 身份与权限

| 集合 | 关键字段 | 用途 |
| --- | --- | --- |
| `users` | `id=openidHash`、`displayName`、`active` | 微信 OpenID 在云函数内哈希为内部用户 ID，不向其他用户返回原始 OpenID。 |
| `user_groups` | `name`、`rolePermissions` | 一个组持有按领域角色划分的 View / Add / Change / Delete 权限。 |
| `user_group_memberships` | `userId`、`groupId` | 一个用户可以加入多个组。 |
| `user_invites` | `targetOpenidHash`、`groupIds`、`state`、`createdByUserId` | 管理员向指定 OpenID 发出邀请；目标用户首次进入时原子接受并建立账户和成员关系。 |
| `inventory_meta` | `authBootstrap`、`schemaVersion`、初始化种子版本、`defaultStockStatusCode` | 保存一次性首位所有者初始化状态、系统种子版本和唯一默认库存状态指针。 |

首位所有者只在 `inventory_meta.authBootstrap` 不存在时，由环境变量 `INITIAL_OWNER_OPENID` 与当前调用者匹配后创建。该用户加入拥有全部角色权限的系统所有者组；初始化成功后部署配置应被移除，且云函数以后不再接受该变量创建第二个所有者。没有用户或有效邀请的调用者只能获得最小的未授权启动信息，不存在公开注册。

权限领域沿用 InvenTree 的组织方式：`admin`、`part`、`partCategory`、`stockItem`、`stockLocation`、`stockStatus`、`parameter` 首期可用；`company`、`purchaseOrder`、`salesOrder`、`bom`、`build` 预留，后续模块无需重构权限矩阵。

## 5. 库存命令与一致性

所有库存写入只能由云函数执行。客户端不得直接更新 `stock_items.quantityAtomic`，也不得直接写任何集合；`database.rules.json` 继续拒绝客户端读写。

| 命令 | 行为 |
| --- | --- |
| `stock.receive` | 创建新的 `StockItem`，不自动合并；按 Part 追踪规则验证批次或序列号。 |
| `stock.add` | 向指定 `StockItem` 增加数量。 |
| `stock.remove` | 从指定 `StockItem` 减少数量；不得低于零；变为零时归档该库存实体而不删除历史。 |
| `stock.transfer` | 全量调拨只更新地点；部分调拨创建带 `sourceStockItemId` 的新实体并减少源实体。 |
| `stock.adjust` | 将指定库存实体设为精确数量，必须填写原因；变为零时归档。 |
| `stock.merge` | 显式合并同一 Part、同一状态、同一追踪模式的库存实体；批次模式还必须同批次号，序列号库存不得合并；调用者指定目标地点，生成新的目标实体，来源归档并保留谱系。 |
| `stock.count` | 盘点行的精确数量调整；引用 `stocktakeId`，生成正常追踪记录。 |

每个命令在一个 CloudBase 服务端事务中依次执行：读取 `stock_commands/<requestId>` → 校验幂等内容 → 按文档 ID 读取受影响实体与版本 → 校验权限、状态、追踪模式和数量 → 写入实体、命令和追踪行。事务失败则没有任何数量或流水落盘。

CloudBase 事务仅支持服务端、事务内按文档 ID 操作，且单笔最多 100 次、最长 30 秒；因此批量命令必须限制到能容纳读取、实体更新、追踪行和命令记录的范围。盘点按行结算，不能试图把任意数量的盘点明细做成一笔巨型事务。业务查询、条码搜索和参数筛选必须在事务外完成，事务内只使用已经确定的文档 ID。

唯一性使用 `identity_claims` 集合中的确定性哈希文档在同一事务内声明：`Part.ipn`、Part 条码、内部库存条码和外部库存条码全局唯一；模型唯一参数值按模板范围唯一；序列号在模板族内唯一。声明文档不可改写，因此 IPN、已声明的 Part 条码和模型唯一参数值均不可更改（缺失的 Part 条码可补充一次）。批次号不是全局唯一键，只要求库存实体自身填写，允许不同地点或不同收货记录保留同一批号。

## 6. 查询、扫码与归档规则

新 API 使用 `parts.*`、`partCategories.*`、`stockLocations.*`、`stockItems.*`、`stock.*`、`stocktakes.*`、`admin.*`、`parameters.*` 命名空间，移除 `items.*`、`categories.*`、`stock.quantity`、`stock.batchQuantity`、旧维护迁移和旧备份导入动作。

`scan.resolve` 按以下顺序解析：带版本的内部 `StockItem` 码、库存实体条码、可唯一定位的序列号、带版本的内部 `Part` 码、Part 外部条码与 IPN。成功结果为 `stockItem` 或 `part`；无法唯一定位时必须返回明确错误，而不是猜测扣减对象。

归档不是删除。Part、分类、地点、状态、参数模板、用户组、用户、库存实体和邀请均通过状态或归档字段退出日常操作。归档前必须拒绝会遗留活动关系的操作：例如非零库存或活动变体的 Part、含活动库存或子地点的地点、含活动子类、Part 或分类默认参数的分类、仍被分类默认值或 Part 参数引用的参数模板、当前默认库存状态。库存追踪、库存命令和完成的盘点永远保留。

## 7. API 与前端边界

小程序仍保持唯一调用链：页面 → `miniprogram/services/cloud-api.ts` → `inventory-api` → 鉴权 → 服务 → 仓储 → CloudBase。前端无需也不得获取数据库凭据。

后端提供类型化 DTO，而不是让小程序复用数据库文档：

- 列表和详情返回归档状态、权限允许的操作、原子数量、精度及格式化数量。
- 每个写操作强制 `requestId`；涉及既有实体时携带 `expectedVersion`。
- `bootstrap` 返回当前用户资料、已生效权限与是否需要等待邀请，不再回显 OpenID。
- 管理中心 API 覆盖成员邀请/停用、用户组/领域权限、参数模板与分类默认值、库存状态和基础初始化信息。

前端的物料工作区与库存地点工作区是并列入口；该 UI 由后续前端重设计实现。旧分类工作台、旧物品详情、旧库存操作页和旧备份页不会获得兼容适配层。

## 8. 索引、部署与验收

需要在新环境创建的集合索引至少包括：

- `parts`: `archivedAt + categoryId + updatedAt`、`ipn`。
- `part_categories`: `parentId + archivedAt + name`。
- `stock_locations`: `parentId + archivedAt + name`。
- `stock_items`: `partId + archivedAt + updatedAt`、`locationId + archivedAt + updatedAt`、`barcode`、`serialNumber`。
- `stock_tracking`: `stockItemId + occurredAt`、`partId + occurredAt`、`commandId + lineNo`。
- `stocktake_lines`: `stocktakeId + stockItemId`。
- `user_invites`: `targetOpenidHash + state`；`user_group_memberships`: `userId + groupId`。

部署顺序为：在测试云环境创建新集合与索引 → 配置一次性的 `INITIAL_OWNER_OPENID` → 部署新 `inventory-api` → 首位用户初始化并移除该环境变量 → 用新前端进行真机验收 → 经单独授权后处理旧集合。不得把真实 OpenID、环境 ID、私钥或初始化变量提交到仓库。

自动化验收必须至少覆盖：

- 无追踪、批次、序列号的全部数量不变量与唯一性。
- 负库存拒绝、精确十进制转换、版本冲突和重复请求。
- 收货不自动合并、显式合并谱系、全量/部分调拨与零数量归档。
- 追踪记录与库存实体在事务失败时同时回滚。
- 盘点逐行结算、归档约束、扫码优先级。
- 首位所有者只能初始化一次、邀请入组、停用用户，以及用户组角色 CRUD 授权。
- CloudBase 仓储的事务重试、按文档 ID 限制和批量上限。

云端与真机验收还必须验证实际数据库规则、首位初始化、管理员和普通成员权限、扫码、弱网重复提交与 CloudBase 事务冲突；本地单元测试不能替代这些验证。

## 9. 参考模型

- [InvenTree Parts](https://docs.inventree.org/en/stable/part/)
- [InvenTree Stock](https://docs.inventree.org/en/stable/stock/)
- [InvenTree Stock Tracking](https://docs.inventree.org/en/stable/stock/tracking/)
- [InvenTree Stock Adjustments](https://docs.inventree.org/en/stable/stock/adjust/)
- [InvenTree Parameters](https://docs.inventree.org/en/latest/concepts/parameters/)
- [InvenTree User Permissions](https://docs.inventree.org/en/stable/settings/permissions/)
- [CloudBase 数据库事务限制](https://docs.cloudbase.net/database/transaction)
