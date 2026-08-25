# 启源通店内物品管理小程序

一个基于原生微信小程序与微信云开发的单店库存系统。当前后端已切换为 InvenTree 风格的核心库存模型；小程序前端会在后续重做。

## 当前后端模型

核心关系是 `Part → StockItem → StockTracking`：

- `Part` 是物料主数据，定义单位、数量精度和追踪模式。
- `StockItem` 是实际库存实体，记录地点、状态、数量、批次或唯一序列号。
- `StockTracking` 是不可变的库存命令追踪记录；收货、增减、调拨、调整、合并和盘点结算都通过服务端事务写入。

追踪模式固定为三种：

- 不追踪：同一条件下的数量可以合并。
- 批次追踪：每个库存实体必须有批次号，数量可大于一。
- 序列号追踪：每个库存实体必须有唯一序列号，数量恒为一个完整单位。

库存总量始终由活动的 `stock_items` 汇总，不在物料上保存可漂移的数量缓存。业务数据采用归档而非物理删除；归档前必须满足对应的库存和关联关系约束。

## 云开发集合

在目标环境创建以下集合，名称必须完全一致：

- 初始化与访问控制：`inventory_meta`、`users`、`user_groups`、`user_group_memberships`、`user_invites`、`identity_claims`
- 物料与参数：`part_categories`、`parts`、`parameter_templates`、`category_parameter_defaults`、`part_parameters`
- 库存：`stock_locations`、`stock_statuses`、`stock_items`、`stock_commands`、`stock_tracking`
- 盘点：`stocktakes`、`stocktake_lines`

所有集合均由 `inventory-api` 云函数访问；客户端数据库读写规则必须保持关闭。完整配置顺序见 [云开发配置](docs/cloud-setup.md)。

## 初始化与权限

首次初始化使用临时云函数环境变量 `INITIAL_OWNER_OPENID`：它只允许与该 OpenID 匹配的第一位用户创建系统所有者、系统所有者组和完整角色权限。所有者成功进入后，立即删除该变量。

后续用户只能通过管理员创建的邀请进入。每一次业务动作都从微信云函数上下文取得 OpenID，再按用户组的角色 CRUD 权限授权；没有邀请或权限时不会获得库存数据。

## 部署边界

此后端不兼容现有小程序页面发出的旧动作。**新云函数必须与新前端同时切换**，在新前端完成前不得把它部署到正在服务旧页面的生产环境。

新云函数不会迁移、转换或清空任何旧版遗留集合；生产数据清理由单独授权的运维操作处理。当前提交只完成后端与部署说明，不代表已经在真实云环境部署或完成真机验收。

## 本地开始

要求 Node.js 24 和微信开发者工具。

```bash
npm install
npm --prefix cloudfunctions/inventory-api install
```

`npm install` 会自动创建被 Git 忽略的 `miniprogram/config/env.local.ts`。不填写环境 ID 时，小程序使用开发者工具当前关联的云环境。

构建云函数：

```bash
npm run build:cloud
```

构建产物位于被 Git 忽略的 `cloudfunctions/inventory-api/dist`。真实部署前，先完成测试环境配置与新前端联调，再在微信开发者工具中上传并部署 `inventory-api`。

## 常用命令

```bash
npm run format
npm run typecheck
npm run build:cloud
npm run verify
```

`npm run verify` 会检查小程序代码、格式、根测试和云函数的类型检查、测试与构建。

## TDesign MCP

仓库中的 `.codex/config.toml` 已锁定 `tdesign-mcp-server@0.2.4`。信任项目后重启 Codex，即可在本项目中使用 TDesign 组件文档 MCP；它只服务于开发，不进入小程序包体。

项目组件清单、选择顺序和样式边界见 [TDesign 组件约束](docs/tdesign-component-constraints.md)。新增界面默认先组合官方组件，仅在官方组件无法覆盖业务语义时补充原生结构。

## 数据与安全边界

- 真实云环境 ID、初始所有者 OpenID、私钥和 `project.private.config.json` 不进入版本控制。
- 页面只能调用 `inventory-api`，不得直接读取或写入数据库。
- [database.rules.json](database.rules.json) 保持所有客户端读写关闭；云函数是唯一数据入口。
- 库存命令使用请求 ID 防止弱网重放导致重复扣减或重复追踪；并发更新使用版本保护和有限事务重试。
- 扫码顺序固定为库存内部码、库存条码、唯一序列号、物料内部码、物料条码和 IPN。

## 依赖审计说明

截至 2026-08-23，前端依赖审计为 0 个已知漏洞；官方 `wx-server-sdk@4.0.2` 的固定间接依赖仍被 npm 报告 1 个中危和 5 个高危项。npm 给出的自动方案是降级到 `wx-server-sdk@2.5.3`，会造成不合适的主版本回退，因此本项目未自动降级或强行覆盖 SDK 内部依赖。当前业务不接收用户提供的请求地址，并只把经过白名单校验的字段写入数据库；正式发布前仍应复查微信官方 SDK 的后续安全版本。

## 开源许可证与源码仓库

本项目采用 [Apache-2.0](LICENSE) 许可证，软件内“我的 → 状态与关于”也会显示许可证并提供源码仓库地址。

源码仓库地址：[https://github.com/yznn007/QiyuantongCommunications](https://github.com/yznn007/QiyuantongCommunications)。当前本地仓库尚未配置 Git 远端；公开发布时需创建并绑定该地址。
