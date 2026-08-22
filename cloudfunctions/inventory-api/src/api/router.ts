import { getAccess, requireAdmin } from '../auth/authorize';
import { DomainError } from '../domain/errors';
import type { Action, ApiEvent, ApiResult } from './contracts';

export function createRouter(
  getOpenid: () => string,
  getAdminOpenid: () => string | undefined,
  actions: Record<string, Action>
) {
  return async (event: ApiEvent): Promise<ApiResult<unknown>> => {
    try {
      if (typeof event.action !== 'string') {
        throw new DomainError('VALIDATION_FAILED', '缺少有效的操作名称');
      }
      const openid = getOpenid();
      if (!openid) throw new DomainError('AUTH_FORBIDDEN', '无法识别当前微信用户');
      const access = getAccess(openid, getAdminOpenid());
      if (event.action === 'bootstrap') return { ok: true, data: access };
      requireAdmin(access);
      const action = actions[event.action];
      if (!action) throw new DomainError('NOT_FOUND', '未知操作');
      const requestId = typeof event.requestId === 'string' ? event.requestId.trim() : undefined;
      return { ok: true, data: await action(event.payload ?? {}, requestId) };
    } catch (error) {
      if (error instanceof DomainError) {
        return { ok: false, error: { code: error.code, message: error.message } };
      }
      return { ok: false, error: { code: 'INTERNAL_ERROR', message: '服务暂时不可用' } };
    }
  };
}
