# 待邀请页面显示当前 OpenID

## 目标

当库存小程序尚未完成首位所有者初始化，或当前用户尚未被邀请时，在“等待使用邀请”页面显示当前云函数运行上下文的 OpenID，并提供复制入口，方便配置 `INITIAL_OWNER_OPENID` 或向管理员提交邀请信息。

## 方案

复用现有 `bootstrap` 调用链：云函数在返回 `pendingInvite` 时把本次请求的 OpenID 一并返回；小程序访问页读取该字段并显示。`ready` 响应不返回 OpenID，避免在正常工作台响应中扩大身份信息暴露范围。

返回类型调整为：

```ts
type BootstrapResult =
  | { state: 'pendingInvite'; openid: string }
  | { state: 'ready'; userId: string; isOwner: boolean; roles: RolePermissions };
```

访问页只在 `pendingInvite` 状态展示 OpenID 和“复制 OpenID”按钮。复制使用微信小程序 `wx.setClipboardData`，成功后给出轻提示；复制失败不影响重新检查权限。页面重新检查时始终以最新 `bootstrap` 响应覆盖旧值。

## 数据流与边界

1. `cloud.getWXContext().OPENID` 获取当前云函数调用者身份。
2. `BootstrapService` 继续负责首位所有者初始化和邀请状态判断。
3. 云函数 handler 仅在 `pendingInvite` 结果上附加 OpenID。
4. 前端 `BootstrapDto` 与访问页状态保存该 OpenID。
5. 不把 OpenID 写入日志，不新增独立调试路由，不改变 `ADMIN_OPENID` 的兼容配置。

## 验收标准

- 没有首位所有者时，页面显示当前调用实例的完整 OpenID。
- 页面可将显示的 OpenID 复制到剪贴板。
- 首位所有者初始化成功后，`ready` 响应和工作台页面不显示该字段。
- 现有 bootstrap、邀请、权限和访问页测试继续通过。
- 本地 `npm run verify` 通过；云函数重新部署和微信开发者工具中的实际显示单独验证，不以本地测试代替线上验收。
