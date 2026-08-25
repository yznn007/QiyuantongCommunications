# 启源通店内物品管理小程序

原生微信小程序 + TypeScript + TDesign Miniprogram + 微信云开发实现的单店库存管理工具。

## 已实现功能

- 单管理员 OpenID 云端鉴权，未配置时在首页安全展示当前用户自己的 OpenID。
- 两级分类、物品档案、图片、备注、启用与停用管理；空二级分类支持批量删除、移动到其他一级分类或保留为无一级归属。
- 所有物品统一使用可增减的整数库存；单个物品就是数量 1，不存在第二种管理方式。
- 入库、出库、库存盘点调整及不可修改的库存流水。
- 商品条码和内部编号扫码定位。
- 服务端库存事务、版本冲突保护和请求流水幂等。
- TDesign 项目级 MCP 配置、严格 TypeScript、ESLint、Stylelint 与格式检查。

## 本地开始

要求 Node.js 24 和微信开发者工具。

```bash
npm install
npm --prefix cloudfunctions/inventory-api install
```

`npm install` 会自动创建被 Git 忽略的 `miniprogram/config/env.local.ts`。不填写环境 ID 时，小程序使用开发者工具当前关联的云环境。

随后在微信开发者工具中：

1. 导入仓库根目录。
2. 选择“工具 → 构建 npm”，生成 `miniprogram/miniprogram_npm`。
3. 按 [云开发配置](docs/cloud-setup.md) 创建集合、部署云函数并设置管理员 OpenID。
4. 编译并使用管理员微信账号预览。

## 常用命令

```bash
npm run format
npm run typecheck
npm run build:cloud
npm run verify
```

云函数源码位于 `cloudfunctions/inventory-api/src`，构建产物位于被 Git 忽略的 `dist`。部署前必须先执行 `npm run build:cloud`；本次后端数据模型变更后，也必须重新执行该命令，并在微信开发者工具中重新上传、部署 `inventory-api`。

## TDesign MCP

仓库中的 `.codex/config.toml` 已锁定 `tdesign-mcp-server@0.2.4`。信任项目后重启 Codex，即可在本项目中使用 TDesign 组件文档 MCP；它只服务于开发，不进入小程序包体。

项目组件清单、选择顺序和样式边界见 [TDesign 组件约束](docs/tdesign-component-constraints.md)。新增界面默认先组合官方组件，仅在官方组件无法覆盖业务语义时补充原生结构。

## 旧数据迁移

从旧版“两种库存模型”升级时，先在“小程序 → 设置 → 数据备份”导出 JSON 备份，再重新构建并部署 `inventory-api`。部署完成后回到同一页面，依次点击“检查”和“迁移”：

- 原数量管理物品保留当前数量。
- 原单件管理物品按仍在库的单件档案数折算为数量。
- 数量 1 只是普通物品的一个库存值，之后可以正常增加或减少。
- 迁移按物品事务执行且可以重复检查，不会重复增加库存。
- 迁移完成后旧单件档案从活动数据库删除，所有出入库统一修改 `item.quantity`。

只有云函数已经部署并由管理员执行迁移后，真实云端数据才算完成转换；仅重新编译小程序前端不会修改数据库。

升级两级分类后无需批量改写既有物品或库存数据。旧版直接关联一级分类的物品会显示在该分类的“未分组物品”中；需要逐项整理时，先新建二级分类，再编辑物品并选择新分类即可。

为保证分类版本和同级名称在 CloudBase 事务中原子更新，部署时需创建空的 `system_state` 集合。其中的 `catalog_registry` 文档会在首次分类写入时自动初始化，无需手工生成或批量改写既有分类。

若旧库已经存在多个启用的同级同名分类，初始化会把全部冲突分类记录为 legacy owners，而不会锁死分类写入口。管理员可逐个重命名或停用这些分类；冲突消除前，系统会拒绝创建、恢复或改名到同一名称。

## 数据与安全边界

- 真实云环境 ID、管理员 OpenID、私钥和 `project.private.config.json` 不进入版本控制。
- 页面只调用 `inventory-api`，不直接访问数据库。
- 除 `bootstrap` 外，所有云函数动作都会从微信云函数上下文读取 OpenID 并与 `ADMIN_OPENID` 比较。
- 库存变更和流水写入在同一个服务端事务中完成。
- 分类写入和恢复通过 `system_state/catalog_registry` 串行校验版本与同级名称，分类和注册表在同一服务端事务中保存。
- 物品默认使用停用并可在“我的”中恢复；分类同时提供停用与受约束的永久删除，永久删除不级联且仅允许无下级或无关联物品的空分类；库存流水不提供修改或删除接口。

## 依赖审计说明

截至 2026-08-23，前端依赖审计为 0 个已知漏洞；官方 `wx-server-sdk@4.0.2` 的固定间接依赖仍被 npm 报告 1 个中危和 5 个高危项。npm 给出的自动方案是降级到 `wx-server-sdk@2.5.3`，会造成不合适的主版本回退，因此本项目未自动降级或强行覆盖 SDK 内部依赖。当前业务不接收用户提供的请求地址，并只把经过白名单校验的字段写入数据库；正式发布前仍应复查微信官方 SDK 的后续安全版本。

更完整的产品边界与数据模型见 [设计说明](docs/superpowers/specs/2026-08-22-inventory-miniprogram-design.md)。

## 开源许可证与源码仓库

本项目采用 [Apache-2.0](LICENSE) 许可证，软件内“我的 → 状态与关于”也会显示许可证并提供源码仓库地址。

源码仓库地址：[https://github.com/yznn007/QiyuantongCommunications](https://github.com/yznn007/QiyuantongCommunications)。当前本地仓库尚未配置 Git 远端；公开发布时需创建并绑定该地址。
