# 微信云开发配置

## 1. 创建环境

在微信开发者工具中打开本项目，进入“云开发”，创建或选择一个云环境。项目默认使用小程序当前关联环境；如需固定环境，复制 `miniprogram/config/env.example.ts` 为被 Git 忽略的 `env.local.ts`，填写环境 ID。

## 2. 获取并绑定管理员 OpenID

1. 暂不配置 `ADMIN_OPENID`，先在真机或开发者工具中打开首页。
2. 首页会显示当前微信用户的 OpenID，点击即可复制。
3. 在云开发控制台打开云函数 `inventory-api`，新增环境变量：

   - 变量名：`ADMIN_OPENID`
   - 变量值：刚复制的完整 OpenID

4. 保存配置并重新部署云函数，再回到小程序下拉刷新。

OpenID 只存于云函数环境变量，不要写入代码、配置文件、截图或 Git 提交。

## 3. 创建数据库集合

在当前云环境中创建以下五个集合：

- `categories`
- `items`
- `item_instances`
- `stock_movements`
- `system_state`

所有集合权限都设为“所有用户不可读写”。仓库根目录的 `database.rules.json` 可作为规则模板。小程序不直连数据库，云函数以管理端身份访问集合。

建议建立以下普通索引以改善查询速度：

| 集合              | 字段                         |
| ----------------- | ---------------------------- |
| `categories`      | `enabled`, `sortOrder`, `id` |
| `items`           | `enabled`, `updatedAt`, `id` |
| `items`           | `internalCode`               |
| `items`           | `barcode`                    |
| `item_instances`  | `itemId`, `updatedAt`, `id`  |
| `item_instances`  | `internalCode`               |
| `item_instances`  | `externalBarcode`            |
| `stock_movements` | `itemId`, `occurredAt`, `id` |

库存流水的文档 ID 直接使用客户端请求流水号，因此重复提交不会重复改变库存。

`system_state` 不需要手工添加文档或索引。云函数会在首次分类写入时以既有启用分类初始化 `catalog_registry` 文档，之后用该文档作为分类写事务的注册表和全局写锁。

CloudBase 事务内只支持按文档 ID 读写，不能执行 `where` 查询。因此首次初始化会在事务前预载既有分类，但当前分类、父分类和注册表的最终校验及保存都使用事务句柄；共享注册表发生明确的事务写冲突时，云函数会有限重放整笔事务。旧库若已有启用的同级同名分类，注册表会保留全部冲突 owner，允许管理员逐项重命名或停用修复，不需要批量迁移。

永久删除停用物品时，云函数会先在事务外分页读取关联设备与完整库存流水，再在同一事务内按文档 ID 级联删除。受 CloudBase 单事务 100 次操作限制，当前一次最多安全删除 98 条关联文档；超过上限会保留全部数据并返回提示，不会产生部分删除。物品与设备图片在数据库提交后按每批 50 个调用云存储删除，并逐个检查结果；失败文件 ID 会写入云函数日志供排查。

## 4. 配置云存储权限

把 `storage.rules.example.json` 中的占位文本替换为同一个管理员 OpenID，再将规则内容粘贴到当前环境的云存储权限设置中。不要提交替换后的真实规则文件。

当前规则允许已登录用户读取图片，只允许指定管理员上传和删除图片。业务数据仍由云函数执行二次鉴权。

## 5. 部署云函数

先在本地安装并构建云函数依赖：

```bash
npm --prefix cloudfunctions/inventory-api install
npm run build:cloud
```

在微信开发者工具中右键 `cloudfunctions/inventory-api`，选择“上传并部署：云端安装依赖”。默认入口保持 `index.main`；根目录的 `index.js` 会加载已构建的 `dist/index.js`。

每次修改云函数后都要重新执行构建并上传 `inventory-api`。

物品图标由云函数保存和校验。若表单提示“图标未保存”，说明当前线上
`inventory-api` 仍是旧版本：重新执行 `npm run build:cloud`，再按上述方式上传并部署。
仅重新编译小程序前端不能更新云端图标保存逻辑。

## 6. 发布前检查

- 首页显示“已授权”的库存面板，而不是 OpenID 配置提示。
- 非管理员微信账号只能看到无权限页面。
- 小程序端无法直接读取五个数据库集合。
- 管理员能上传图片，非管理员不能写入云存储。
- 连续点击一次出入库按钮不会生成两条流水或重复扣减库存。
