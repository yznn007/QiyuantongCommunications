# 微信云开发配置

本说明用于新的核心库存后端。它不会迁移、转换或清空旧版遗留集合；任何生产数据清理都必须另行获得明确授权。

新后端与旧小程序页面不兼容。发布顺序必须是：先部署 `inventory-api`，再在微信开发者工具构建 npm 并上传体验版，最后完成真机验收；自动化验证不能替代这些步骤。请先在测试环境完成新前端联调和真机验收，只有两者准备完成后才可以同步切换生产环境。

## 1. 创建测试云环境

在微信开发者工具中打开本项目，进入“云开发”，创建或选择一个**测试**云环境。项目默认使用小程序当前关联环境；如需固定环境，复制 `miniprogram/config/env.example.ts` 为被 Git 忽略的 `env.local.ts`，填写环境 ID。

不要先在生产环境执行以下步骤。

## 2. 创建集合、规则和索引

在测试环境创建以下空集合，不要手工创建业务文档：

- 初始化与访问控制：`inventory_meta`、`users`、`user_groups`、`user_group_memberships`、`user_invites`、`identity_claims`
- 物料与参数：`part_categories`、`parts`、`parameter_templates`、`category_parameter_defaults`、`part_parameters`
- 库存：`stock_locations`、`stock_statuses`、`stock_items`、`mutation_commands`、`stock_commands`、`stock_tracking`
- 盘点：`stocktakes`、`stocktake_lines`

把每一个集合的客户端权限设为“所有用户不可读写”。根目录 [database.rules.json](../database.rules.json) 必须保持：

```json
{
  "read": false,
  "write": false
}
```

不要为新前端增加数据库直连规则。云函数以服务端身份执行访问控制、事务和审计。

按云开发控制台的索引格式创建下列普通或组合索引；其中 `_id` 可用文档 ID 的默认索引替代：

| 集合                          | 字段（顺序）                                                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                       | `displayName`, `_id`                                                                                                                              |
| `user_groups`                 | `name`, `_id`                                                                                                                                     |
| `user_group_memberships`      | `userId`                                                                                                                                          |
| `user_invites`                | `createdAt` 降序，`_id`                                                                                                                           |
| `part_categories`             | `name`, `_id`                                                                                                                                     |
| `parts`                       | `name`, `_id`；`barcode`；`ipn`                                                                                                                   |
| `parameter_templates`         | `name`, `_id`                                                                                                                                     |
| `category_parameter_defaults` | `categoryId`, `templateId`, `_id`                                                                                                                 |
| `part_parameters`             | `partId`, `_id`                                                                                                                                   |
| `stock_locations`             | `name`, `_id`                                                                                                                                     |
| `stock_statuses`              | `code`, `_id`                                                                                                                                     |
| `stock_items`                 | `updatedAt` 降序，`_id`；`partId`, `updatedAt` 降序，`_id`；`locationId`, `updatedAt` 降序，`_id`；`locationId`, `_id`；`barcode`；`serialNumber` |
| `stocktake_lines`             | `stocktakeId`, `_id`                                                                                                                              |

若控制台在首次查询时报告缺少索引，按报错中给出的字段顺序补充该索引；不要把查询改为前端直连。

## 3. 临时设置首位所有者

在测试环境的 `inventory-api` 云函数环境变量中设置：

- 变量名：`INITIAL_OWNER_OPENID`
- 变量值：计划成为首位所有者的完整微信 OpenID

该值只在尚未初始化时有效。不要写入代码、配置文件、截图或 Git 提交。未匹配的用户首次调用 `bootstrap` 只会得到待邀请状态。

## 4. 构建并部署云函数

在本地安装云函数依赖并构建：

```bash
npm --prefix cloudfunctions/inventory-api install
npm run build:cloud
```

在微信开发者工具中右键 `cloudfunctions/inventory-api`，选择“上传并部署：云端安装依赖”。入口保持 `index.main`；根目录的 `index.js` 会加载已构建的 `dist/index.js`。

部署后，用配置的首位所有者账号进入**新前端**。首次 `bootstrap` 会创建系统所有者、系统所有者组、完整角色权限，以及默认的可用和隔离库存状态。

## 5. 构建并上传小程序体验版

云函数部署成功后，在微信开发者工具中执行“构建 npm”，确认构建产物更新，再上传小程序体验版。体验版必须连接同一个测试云环境，并使用新前端页面树；不要只上传小程序代码而跳过云函数部署。

## 6. 立即移除初始化变量

确认首位所有者已经成功进入后，从云函数环境变量中删除 `INITIAL_OWNER_OPENID`，并重新部署云函数使配置生效。

之后的用户由管理员创建邀请、分配用户组和管理角色权限；不要重新设置该变量来获得管理员权限。

## 7. 真机验收

在测试环境真机验证以下项目：

1. 未设置初始化变量时，普通用户只能得到待邀请状态。
2. 所有者可邀请成员、设置用户组权限、停用成员；权限在下一次云函数调用生效。
3. 创建不追踪、批次追踪和序列号追踪物料，分别进行收货、调拨、出库、调整、合并和盘点，并核对每笔 `stock_tracking`。
4. 扫描库存内部码、库存条码、物料内部码、物料条码和 IPN，确认解析顺序。
5. 在弱网或重复点击下重放同一库存命令请求 ID，确认数量与追踪不重复；对同一库存实体做并发修改，确认得到可重试冲突。
6. 验证客户端无法直接读写任何业务集合。

完成这些步骤和新前端验收前，不要把新云函数部署到生产环境。
