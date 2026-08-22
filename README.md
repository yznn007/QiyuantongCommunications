# 启元通店内物品管理小程序

原生微信小程序 + TypeScript + TDesign Miniprogram + 微信云开发实现的单店库存管理工具。

## 已实现功能

- 单管理员 OpenID 云端鉴权，未配置时在首页安全展示当前用户自己的 OpenID。
- 分类、物品档案、图片、备注、启用与停用管理。
- “同类合并计数”和“每台设备独立建档”两种库存模型。
- 入库、出库、库存盘点调整及不可修改的库存流水。
- 商品条码、设备条码和内部二维码扫码定位。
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

## 数据与安全边界

- 真实云环境 ID、管理员 OpenID、私钥和 `project.private.config.json` 不进入版本控制。
- 页面只调用 `inventory-api`，不直接访问数据库。
- 除 `bootstrap` 外，所有云函数动作都会从微信云函数上下文读取 OpenID 并与 `ADMIN_OPENID` 比较。
- 库存变更和流水写入在同一个服务端事务中完成。
- 物品和分类使用停用代替物理删除；已停用内容可在“我的”中恢复，库存流水不提供修改或删除接口。

## 依赖审计说明

截至 2026-08-23，前端依赖审计为 0 个已知漏洞；官方 `wx-server-sdk@4.0.2` 的固定间接依赖仍被 npm 报告 1 个中危和 5 个高危项。npm 给出的自动方案是降级到 `wx-server-sdk@2.5.3`，会造成不合适的主版本回退，因此本项目未自动降级或强行覆盖 SDK 内部依赖。当前业务不接收用户提供的请求地址，并只把经过白名单校验的字段写入数据库；正式发布前仍应复查微信官方 SDK 的后续安全版本。

更完整的产品边界与数据模型见 [设计说明](docs/superpowers/specs/2026-08-22-inventory-miniprogram-design.md)。
