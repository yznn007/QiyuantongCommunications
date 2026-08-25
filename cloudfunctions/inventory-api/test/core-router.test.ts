import { describe, expect, it } from 'vitest';
import { createCoreRouter, type CoreRoute } from '../src/api/router';
import type { Actor } from '../src/domain/core-types';
import { DomainError } from '../src/domain/errors';

describe('createCoreRouter', () => {
  it('路由按声明的角色权限调用处理器，不接受旧 items 动作', async () => {
    const actor: Actor = {
      userId: 'clerk-user',
      isOwner: false,
      permissions: { part: ['view'] }
    };
    const authorization = {
      actorFor: () => Promise.resolve(actor),
      requireActor: (
        current: Actor,
        role: keyof Actor['permissions'],
        permission: 'view' | 'add' | 'change' | 'delete'
      ) => {
        if (!current.permissions[role]?.includes(permission)) {
          return Promise.reject(new DomainError('AUTH_FORBIDDEN', '当前用户没有所需权限'));
        }
        return Promise.resolve(current);
      }
    };
    const routes: Record<string, CoreRoute> = {
      'parts.list': {
        permission: { role: 'part', permission: 'view' },
        handler: (currentActor) => Promise.resolve({ userId: currentActor.userId })
      },
      'parts.save': {
        permission: { role: 'part', permission: 'add' },
        handler: () => Promise.resolve({})
      }
    };
    const router = createCoreRouter({
      getOpenid: () => 'clerk-openid',
      authorization,
      routes
    });

    await expect(router({ action: 'parts.list', payload: {} })).resolves.toMatchObject({
      ok: true,
      data: { userId: 'clerk-user' }
    });
    await expect(router({ action: 'parts.save', payload: {} })).resolves.toMatchObject({
      ok: false,
      error: { code: 'AUTH_FORBIDDEN' }
    });
    await expect(router({ action: 'items.list', payload: {} })).resolves.toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' }
    });
  });
});
