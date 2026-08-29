import { describe, expect, it, vi } from 'vitest';
import { createSessionStore } from '../miniprogram/state/session';
import { navigationForSession } from '../miniprogram/state/session-navigation';
import { validateQuantityInput } from '../miniprogram/utils/quantity';
import type { BootstrapDto } from '../miniprogram/models/core-api';

describe('核心会话状态', () => {
  it('授权用户进入 ready 状态并保存权限', async () => {
    const bootstrap: BootstrapDto = {
      state: 'ready',
      userId: 'user-1',
      isOwner: true,
      roles: { admin: ['view', 'add'] }
    };
    const store = createSessionStore(vi.fn().mockResolvedValue(bootstrap));

    await store.refresh();

    expect(store.getState()).toEqual({
      status: 'ready',
      bootstrap,
      error: undefined
    });
  });

  it('未邀请用户进入 pendingInvite 状态', async () => {
    const store = createSessionStore(
      vi.fn().mockResolvedValue({
        state: 'pendingInvite',
        openid: 'current-openid'
      } satisfies BootstrapDto)
    );

    await store.refresh();

    expect(store.getState()).toMatchObject({ status: 'pendingInvite' });
  });

  it('加载失败保持可重试并且重试能恢复', async () => {
    const load = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({
        state: 'pendingInvite',
        openid: 'current-openid'
      } satisfies BootstrapDto);
    const store = createSessionStore(load);

    await store.refresh();
    expect(store.getState()).toMatchObject({
      status: 'error',
      error: { message: 'offline' }
    });

    await store.refresh();
    expect(store.getState()).toMatchObject({ status: 'pendingInvite' });
  });

  it('并发刷新复用同一次请求', async () => {
    const load = vi.fn().mockResolvedValue({
      state: 'pendingInvite',
      openid: 'current-openid'
    } satisfies BootstrapDto);
    const store = createSessionStore(load);

    await Promise.all([store.refresh(), store.refresh(), store.refresh()]);

    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('会话导航', () => {
  it('授权后只从访问页进入默认库存页，不劫持详情与编辑页面', () => {
    expect(navigationForSession('ready', 'pages/access/index')).toEqual({
      method: 'switchTab',
      url: '/pages/stock/index'
    });
    expect(navigationForSession('ready', 'pages/stock-item/index')).toBeNull();
    expect(navigationForSession('ready', 'pages/stocktake/index')).toBeNull();
    expect(navigationForSession('ready', 'pages/scan/index')).toBeNull();
  });

  it('未授权时把业务页送回访问页', () => {
    expect(navigationForSession('pendingInvite', 'pages/part/index')).toEqual({
      method: 'redirectTo',
      url: '/pages/access/index'
    });
    expect(navigationForSession('error', 'pages/access/index')).toBeNull();
  });
});

describe('数量输入契约', () => {
  it('保留十进制字符串并拒绝超精度或负数', () => {
    expect(validateQuantityInput('1.00', 2)).toEqual({ ok: true, value: '1.00' });
    expect(validateQuantityInput('0', 0)).toEqual({ ok: true, value: '0' });
    expect(validateQuantityInput('1.001', 2)).toMatchObject({ ok: false });
    expect(validateQuantityInput('-1', 2)).toMatchObject({ ok: false });
    expect(validateQuantityInput('', 2)).toMatchObject({ ok: false });
    expect(validateQuantityInput('1e3', 2)).toMatchObject({ ok: false });
  });
});
