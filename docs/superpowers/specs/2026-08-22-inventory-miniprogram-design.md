# 启元通店内物品管理小程序设计

## 1. 背景与目标

本项目当前只有微信开发者工具配置和三份启元通 Logo，尚无业务代码与 Git 提交。首个版本采用原生微信小程序、TypeScript、TDesign Miniprogram 和微信云开发，交付一个单店、单管理员可使用的店内物品管理 MVP，同时建立可持续扩展的工程基线。

MVP 需要完成以下闭环：

- 管理物品、分类、图片和备注。
- 同时支持“同类物品合并计数”和“每件设备独立建档”两种库存模型。
- 支持入库、出库和库存调整，并保留不可修改的库存流水。
- 支持扫描已有商品条码和系统生成的内部二维码。
- 由云端配置的唯一管理员 OpenID 控制全部业务访问。
- 提供代码检查、格式化、测试、环境配置示例和部署文档。

## 2. 非目标

本期不实现以下能力：

- 多员工、审批、角色权限和操作人管理。
- 多门店及门店间调拨。
- 采购、销售、供应商、客户或财务模块。
- 离线写入及离线数据合并。
- Excel 导入导出、库存预警和统计报表。
- 自动打印标签；本期只负责生成并展示可扫描的内部二维码。

## 3. 技术方案

### 3.1 前端

- 使用原生微信小程序和 TypeScript。
- 使用 TDesign Miniprogram，并按页面声明所需组件，避免无关组件进入包体。
- 使用微信开发者工具当前的 WebView 渲染配置，不启用 Skyline。
- 不引入额外状态管理库。页面通过类型化服务层调用云函数，并在页面内维护展示状态。
- 保留现有 AppID、`project.config.json`、`project.private.config.json` 和 Logo 文件。

### 3.2 服务端

- 使用一个名为 `inventory-api` 的 Node.js 云函数作为业务入口。
- 云函数内部按认证、分类、物品、库存、扫码和概览模块拆分，而不是把所有逻辑写在入口文件中。
- 小程序不直接读写业务数据库；所有业务查询和变更都通过云函数完成。
- 库存数量或设备状态与库存流水在同一个服务端数据库事务中写入。

### 3.3 开发辅助

- 在仓库中提供项目级 Codex MCP 配置，接入 TDesign MCP Server。
- MCP 只在开发阶段提供组件列表、组件文档、DOM 结构和变更记录，不参与小程序运行和打包。
- MCP Server 使用实现时核验的稳定版本，并在项目配置中锁定明确版本，不使用浮动的 `latest`。

## 4. 目录边界

计划采用以下目录：

```text
.
├── .codex/                  # 项目级 TDesign MCP 配置
├── cloudfunctions/
│   └── inventory-api/      # 云函数入口、领域模块与数据访问层
├── docs/                    # 设计、部署及维护文档
├── logo/                    # 保留的原始品牌素材
├── miniprogram/
│   ├── assets/              # 小程序使用的压缩后品牌素材
│   ├── components/          # 项目通用组件
│   ├── config/              # 可提交示例配置与被忽略的本地配置
│   ├── models/              # 前端领域类型
│   ├── pages/               # 页面
│   ├── services/            # 类型化云函数客户端
│   ├── styles/              # 主题变量与公共样式
│   └── utils/               # 扫码、校验、错误映射等纯函数
├── tests/                   # 前端与共享逻辑测试
├── package.json
└── README.md
```

各模块只通过公开类型和服务接口通信。数据库访问只存在于云函数的数据访问层，页面不能引用云数据库 SDK。

## 5. 页面与交互

### 5.1 启动与权限页

应用启动后调用 `bootstrap`。该操作返回：

- 当前调用者自己的 OpenID。
- 云端是否已设置 `ADMIN_OPENID`。
- 当前调用者是否为管理员。

当未配置管理员时，页面显示当前用户自己的 OpenID 和云端配置步骤，不开放任何业务入口。配置完成后，非管理员只看到无权限状态；管理员进入首页。OpenID 不写入仓库、不写入日志，也不向其他用户展示。

### 5.2 首页

首页使用启元通 Logo 的蓝色与青绿色作为品牌色，展示：

- 物品类型数量、在库总量和独立设备数量。
- 扫码、入库、新增物品和物品列表快捷入口。
- 空数据、加载失败和正常数据三种明确状态。

### 5.3 物品列表与详情

物品列表支持关键词搜索、分类筛选和库存模型筛选。详情页展示主档、图片、当前库存、独立设备列表和按时间倒序排列的库存流水。

存在库存流水的物品不可物理删除，只能停用。停用物品默认不出现在列表中，但可以通过筛选查看。

### 5.4 新增与编辑

表单字段包括名称、分类、管理模式、计量单位、已有商品条码、图片和备注。管理模式分为：

- `quantity`：同类物品合并计数。
- `serialized`：每件设备独立建档。

物品产生库存流水后，不允许直接切换管理模式，防止历史数据失去含义。

新建物品的初始库存固定为零。需要录入现有库存时，必须随后执行入库操作，以确保每次库存变化都有对应流水。

### 5.5 出入库

- 数量型物品填写变动数量和备注。
- 独立设备逐件新增、入库、出库或通过扫码定位后操作。
- 数量型入库和出库使用正整数变动量；库存调整使用非负目标数量并强制填写原因。
- 新增独立设备视为一次入库，在同一事务中创建设备档案和入库流水。
- 出库前必须验证库存充足或设备处于在库状态。
- 所有提交按钮在请求期间禁用，并通过唯一请求编号实现幂等。

### 5.6 扫码与内部二维码

扫码结果按以下顺序解析：

1. 带版本的内部二维码，例如 `qyt:v1:item:<id>` 或 `qyt:v1:instance:<id>`。
2. 独立设备已有条码。
3. 物品已有商品条码。

匹配成功后进入对应详情；未匹配时进入新增页并预填扫码值。内部编号由服务端生成，二维码由小程序按固定内容格式生成并展示，保证二维码中不包含 OpenID 或其他敏感数据。

### 5.7 图片

前端选择图片后先压缩，再上传到云存储的受控目录。存储安全规则只允许指定管理员 OpenID 写入，数据库只保存云文件 ID。业务记录保存失败时，客户端尝试清理本次尚未关联的上传文件；清理失败记录日志供后续维护。

## 6. 数据模型

### 6.1 `categories`

- `_id`
- `name`
- `sortOrder`
- `enabled`
- `createdAt`
- `updatedAt`

分类名称在启用记录中必须唯一。

### 6.2 `items`

- `_id`
- `name`
- `categoryId`
- `trackingMode`: `quantity | serialized`
- `unit`
- `internalCode`
- `barcode`，可选
- `quantity`，仅数量型物品使用
- `imageFileIds`
- `note`
- `enabled`
- `version`
- `createdAt`
- `updatedAt`

`internalCode` 必须唯一；已填写的 `barcode` 也必须唯一。独立设备型物品不把 `quantity` 作为库存事实来源。普通物品编辑接口不得直接修改 `quantity`。

### 6.3 `item_instances`

- `_id`
- `itemId`
- `internalCode`
- `externalBarcode`，可选
- `status`: `in_stock | out_of_stock`
- `imageFileIds`
- `note`
- `version`
- `createdAt`
- `updatedAt`

独立设备的库存以 `status` 为唯一事实来源。`internalCode` 必须唯一；已填写的 `externalBarcode` 也必须唯一。普通设备编辑接口不得修改 `status`。

### 6.4 `stock_movements`

- `_id`
- `requestId`
- `itemId`
- `instanceId`，数量型物品为空
- `type`: `inbound | outbound | adjustment`
- `quantity`
- `beforeQuantity`
- `afterQuantity`
- `note`
- `occurredAt`

流水创建后禁止更新和删除。`requestId` 建立唯一索引，用于阻止重复库存操作。服务端在创建和更新物品时统一检查编码冲突，物品条码、设备条码和内部编码在整个可扫描范围内不得重复；单管理员模型不支持并发多人编辑。

## 7. 云函数接口

云函数接收 `{ action, payload, requestId? }`，返回统一结果：

```ts
type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string } };
```

计划提供以下动作：

- `bootstrap`
- `dashboard.summary`
- `category.list`
- `category.save`
- `category.disable`
- `item.list`
- `item.get`
- `item.create`
- `item.update`
- `item.disable`
- `instance.create`
- `instance.update`
- `stock.change`
- `scan.resolve`

除 `bootstrap` 外，所有动作首先从云函数上下文读取调用者 OpenID，并与环境变量 `ADMIN_OPENID` 做恒等比较。客户端传入的 OpenID 永远不作为鉴权依据。

## 8. 一致性与错误处理

- 数量型出入库在事务中读取物品、检查版本与库存、更新数量并创建流水。
- 独立设备出入库在事务中读取设备、检查状态、更新状态并创建流水。
- 事务冲突由服务端进行有限次数重试；最终失败时返回可重试错误。
- `requestId` 已存在时返回原操作结果，不重复改变库存。
- 页面统一处理加载、空数据、无权限、校验失败、库存不足、条码冲突、记录不存在、事务冲突、网络失败和未知错误。
- 用户可安全重试网络或事务错误；校验、权限和库存不足错误必须先修正原因。

稳定错误码至少包括：

- `AUTH_NOT_CONFIGURED`
- `AUTH_FORBIDDEN`
- `VALIDATION_FAILED`
- `NOT_FOUND`
- `BARCODE_CONFLICT`
- `STOCK_INSUFFICIENT`
- `STATE_CONFLICT`
- `NETWORK_ERROR`
- `INTERNAL_ERROR`

## 9. 云端安全配置

- 云函数环境变量保存 `ADMIN_OPENID`，真实值不进入 Git。
- 数据库集合设置为仅管理端可读写，阻止小程序客户端绕过云函数直接操作。
- 云函数允许已登录的小程序用户调用，但除 `bootstrap` 外均在函数内再次执行管理员校验。
- 云存储安全规则使用同一个管理员 OpenID 限制写入；README 明确指出环境变量与存储规则需要同步配置。
- 日志不输出 OpenID、图片临时地址或完整业务请求体。

## 10. 工程质量

- npm 管理依赖并提交锁文件。
- TypeScript 开启严格检查。
- ESLint 检查 TypeScript，Stylelint 检查 WXSS，Prettier 检查可格式化文件，EditorConfig 统一编辑器行为。
- 测试数据库通过适配层注入内存实现，不访问真实云环境。
- 不把真实云环境 ID、管理员 OpenID、密钥或上传私钥提交到仓库。

单元测试至少覆盖：

- 管理员配置、管理员通过和非管理员拒绝。
- 表单字段与状态转换校验。
- 商品条码、内部二维码及无效扫码内容解析。
- 数量型物品入库、出库、调整和库存不足。
- 独立设备入库、出库和非法重复操作。
- 幂等请求、条码冲突、事务回滚和统一错误映射。

真机或开发者工具验收覆盖：

- 未配置管理员。
- 非管理员访问。
- 管理员空数据首页。
- 新增两种库存物品。
- 上传与展示图片。
- 商品条码和内部二维码扫码。
- 完整出入库及流水查看。

## 11. 配置与部署

由于当前尚未创建云环境，仓库提供可提交的示例配置和被 Git 忽略的本地配置。README 按顺序说明：

1. 安装 Node.js 和 npm 依赖。
2. 在微信开发者工具中导入项目。
3. 创建并关联微信云开发环境。
4. 填写本地云环境 ID。
5. 部署 `inventory-api` 云函数。
6. 通过首次启动页取得当前用户自己的 OpenID。
7. 在云函数环境变量和云存储安全规则中配置管理员 OpenID。
8. 创建集合、索引和数据库安全规则。
9. 在微信开发者工具中构建 npm。
10. 运行类型检查、代码检查和测试。

## 12. 验收标准

以下条件全部满足才视为 MVP 完成：

- npm 安装可复现，类型检查、代码检查和自动化测试全部通过。
- 微信开发者工具能够编译并打开小程序。
- 未配置、无权限、空数据和正常业务状态均有明确界面。
- 管理员能够管理分类、数量型物品和独立设备。
- 图片上传、商品条码、内部二维码、搜索和筛选可用。
- 出入库与库存流水在失败、重试和重复提交时保持一致。
- 真实凭据和标识未进入 Git。
- README 能让新开发者从空云环境完成部署和验证。

## 13. 参考资料

- [TDesign Miniprogram](https://github.com/Tencent/tdesign-miniprogram)
- [TDesign MCP Server](https://cnb.cool/tencent/tdesign/tdesign-mcp-server/-/blob/main/README.md)
- [在微信小程序中调用 CloudBase 云函数](https://docs.cloudbase.net/recipes/add-cloud-function-wechat-miniprogram)
- [CloudBase 数据库事务](https://docs.cloudbase.net/database/transaction)
