import { DomainError } from '../domain/errors';

export interface AccessState {
  openid: string;
  configured: boolean;
  authorized: boolean;
}

export function getAccess(openid: string, configuredOpenid: string | undefined): AccessState {
  const admin = configuredOpenid?.trim();
  return {
    openid,
    configured: Boolean(admin),
    authorized: Boolean(admin) && openid === admin
  };
}

export function requireAdmin(access: AccessState): void {
  if (!access.configured) throw new DomainError('AUTH_NOT_CONFIGURED', '尚未配置管理员');
  if (!access.authorized) throw new DomainError('AUTH_FORBIDDEN', '当前微信用户无管理权限');
}
