import type { CoreAuthorization } from '../auth/core-authorization';
import type { Actor, CrudPermission, Role } from '../domain/core-types';
import { DomainError } from '../domain/errors';
import type { ApiEvent, ApiResult } from './contracts';

export interface CoreRoute {
  permission: { role: Role; permission: CrudPermission };
  resolvePermission?: (payload: unknown) => CrudPermission;
  requiresRequestId?: boolean;
  handler: (actor: Actor, payload: unknown, requestId?: string) => Promise<unknown>;
}

export interface BootstrapRoute {
  permission?: undefined;
  handler: (payload: unknown, requestId?: string) => Promise<unknown>;
}

export type CoreRoutes = Record<string, CoreRoute | BootstrapRoute>;

export interface CoreRouterOptions {
  getOpenid: () => string;
  authorization: Pick<CoreAuthorization, 'actorFor' | 'requireActor'>;
  routes: CoreRoutes;
}

function requestIdFor(event: ApiEvent): string | undefined {
  if (event.requestId === undefined || event.requestId === null) return undefined;
  if (typeof event.requestId !== 'string') {
    throw new DomainError('VALIDATION_FAILED', '请求 ID 必须是字符串');
  }
  const requestId = event.requestId.trim();
  if (!requestId) throw new DomainError('VALIDATION_FAILED', '请求 ID 不能为空');
  return requestId;
}

export function createCoreRouter(options: CoreRouterOptions) {
  return async (event: ApiEvent): Promise<ApiResult<unknown>> => {
    try {
      if (typeof event.action !== 'string' || !event.action.trim()) {
        throw new DomainError('VALIDATION_FAILED', '缺少有效的操作名称');
      }
      const action = event.action.trim();
      const route = options.routes[action];
      if (!route) throw new DomainError('NOT_FOUND', '未知操作');
      const requestId = requestIdFor(event);
      const payload = event.payload ?? {};
      if (!route.permission) {
        if (action !== 'bootstrap') {
          throw new DomainError('STATE_CONFLICT', '只有 bootstrap 可以不声明权限');
        }
        return { ok: true, data: await route.handler(payload, requestId) };
      }
      const openid = options.getOpenid();
      if (!openid) throw new DomainError('AUTH_FORBIDDEN', '无法识别当前微信用户');
      const actor = await options.authorization.actorFor(openid);
      const permission = route.resolvePermission?.(payload) ?? route.permission.permission;
      const currentActor = await options.authorization.requireActor(
        actor,
        route.permission.role,
        permission
      );
      if (route.requiresRequestId && requestId === undefined) {
        throw new DomainError('VALIDATION_FAILED', '该写操作必须提供请求 ID');
      }
      return { ok: true, data: await route.handler(currentActor, payload, requestId) };
    } catch (error) {
      if (error instanceof DomainError) {
        return { ok: false, error: { code: error.code, message: error.message } };
      }
      return { ok: false, error: { code: 'INTERNAL_ERROR', message: '服务暂时不可用' } };
    }
  };
}
