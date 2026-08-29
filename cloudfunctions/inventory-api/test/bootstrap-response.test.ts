import { describe, expect, it } from 'vitest';
import { withBootstrapIdentity } from '../src/api/bootstrap-response';

describe('bootstrap API 响应', () => {
  it('pendingInvite 返回当前调用者 OpenID', () => {
    expect(withBootstrapIdentity({ state: 'pendingInvite' }, 'current-openid')).toEqual({
      state: 'pendingInvite',
      openid: 'current-openid'
    });
  });

  it('ready 响应不附加 OpenID', () => {
    const result = {
      state: 'ready' as const,
      userId: 'user-1',
      isOwner: true,
      roles: { admin: ['view' as const] }
    };
    expect(withBootstrapIdentity(result, 'current-openid')).toEqual(result);
  });
});
