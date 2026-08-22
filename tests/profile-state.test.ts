import { describe, expect, it } from 'vitest';
import type { BootstrapData, Category, Item } from '../miniprogram/models/api';
import {
  buildProfileLoadState,
  type ProfileLoadState
} from '../miniprogram/pages/profile/profile-state';

const category = (overrides: Partial<Category> = {}): Category => ({
  id: 'category-1',
  name: '网线',
  sortOrder: 0,
  enabled: false,
  version: 1,
  createdAt: '2026-08-23T00:00:00.000Z',
  updatedAt: '2026-08-23T00:00:00.000Z',
  ...overrides
});

const item = (overrides: Partial<Item> = {}): Item => ({
  id: 'item-1',
  name: '水晶头',
  categoryId: 'category-1',
  trackingMode: 'quantity',
  unit: '个',
  internalCode: 'ITEM-1',
  quantity: 0,
  inStockCount: 0,
  imageFileIds: [],
  note: '',
  enabled: false,
  version: 1,
  createdAt: '2026-08-23T00:00:00.000Z',
  updatedAt: '2026-08-23T00:00:00.000Z',
  ...overrides
});

const previous: ProfileLoadState = {
  access: { openid: 'hidden', configured: true, authorized: true },
  disabledRoots: [category({ id: 'root' })],
  disabledChildren: [category({ id: 'child', parentId: 'root' })],
  disabledItems: [item()]
};

describe('我的页加载状态', () => {
  it('任一请求失败时保留上次成功内容并进入失败态', () => {
    const next = buildProfileLoadState(
      previous,
      { ok: true, data: previous.access as BootstrapData },
      { ok: true, data: [category({ id: 'new-root' })] },
      { ok: false, error: { code: 'NETWORK_ERROR', message: '网络异常' } }
    );

    expect(next).toEqual({ ...previous, loadFailed: true });
  });
});
