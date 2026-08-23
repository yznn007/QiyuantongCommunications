import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { ApiResult, BootstrapData, Category, Item } from '../miniprogram/models/api';
import {
  buildProfileLoadState,
  type ProfileLoadState
} from '../miniprogram/pages/profile/profile-state';

const { callApiMock, showApiErrorMock } = vi.hoisted(() => ({
  callApiMock: vi.fn(),
  showApiErrorMock: vi.fn()
}));

vi.mock('../miniprogram/services/cloud-api', () => ({
  callApi: callApiMock,
  showApiError: showApiErrorMock
}));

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
const profileTemplate = readFileSync(
  resolve(import.meta.dirname, '../miniprogram/pages/profile/index.wxml'),
  'utf8'
);

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolvePromise: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => {
    resolvePromise = resolve;
  });
  return {
    promise,
    resolve(value) {
      if (resolvePromise === undefined) throw new Error('deferred 尚未初始化');
      resolvePromise(value);
    }
  };
}

interface ProfilePageData extends ProfileLoadState {
  loading: boolean;
  refreshing: boolean;
  loadFailed: boolean;
}

interface ProfilePageDefinition {
  loadEpoch: number;
  data: ProfilePageData;
  loadData(refreshing?: boolean): Promise<void>;
}

interface ProfilePageInstance extends ProfilePageDefinition {
  setData(update: Partial<ProfilePageData>): void;
}

async function createProfilePage(): Promise<ProfilePageInstance> {
  let registeredPage: unknown;
  vi.stubGlobal('Page', (definition: unknown) => {
    registeredPage = definition;
  });
  vi.resetModules();
  await import('../miniprogram/pages/profile/index');
  if (registeredPage === undefined) throw new Error('我的页未注册');

  const definition = registeredPage as ProfilePageDefinition;
  const data = structuredClone(definition.data);
  return {
    ...definition,
    data,
    setData(update) {
      Object.assign(data, update);
    }
  };
}

describe('我的页加载状态', () => {
  it('停用一级分类下的停用二级分类仍进入独立删除列表', () => {
    const root = category({ id: 'root', enabled: false });
    const child = category({ id: 'child', parentId: root.id, enabled: false });
    const next = buildProfileLoadState(
      { access: null, disabledRoots: [], disabledChildren: [], disabledItems: [] },
      { ok: true, data: { openid: '', configured: true, authorized: true } },
      { ok: true, data: [root, child] },
      { ok: true, data: [] }
    );

    expect(next.disabledRoots).toEqual([root]);
    expect(next.disabledChildren).toEqual([child]);
  });

  it('部分请求失败时仍保留独立管理入口与已有数量摘要', () => {
    expect(profileTemplate).not.toContain('wx:elif="{{loadFailed}}"');
    expect(profileTemplate).toMatch(/已停用内容[\s\S]*disabledTotal[\s\S]*loadFailed/);
  });

  it('重叠加载逆序完成时只允许最新请求写入页面状态', async () => {
    callApiMock.mockReset();
    showApiErrorMock.mockReset();
    const firstAccess = deferred<ApiResult<BootstrapData>>();
    const firstCategories = deferred<ApiResult<Category[]>>();
    const firstItems = deferred<ApiResult<Item[]>>();
    const secondAccess = deferred<ApiResult<BootstrapData>>();
    const secondCategories = deferred<ApiResult<Category[]>>();
    const secondItems = deferred<ApiResult<Item[]>>();
    for (const pending of [
      firstAccess,
      firstCategories,
      firstItems,
      secondAccess,
      secondCategories,
      secondItems
    ]) {
      callApiMock.mockReturnValueOnce(pending.promise);
    }
    const page = await createProfilePage();

    const firstLoad = page.loadData();
    const secondLoad = page.loadData();
    const currentAccess: BootstrapData = {
      openid: 'current',
      configured: true,
      authorized: true
    };
    const currentCategory = category({ id: 'current-category' });
    const currentItem = item({ id: 'current-item' });
    secondAccess.resolve({ ok: true, data: currentAccess });
    secondCategories.resolve({ ok: true, data: [currentCategory] });
    secondItems.resolve({ ok: true, data: [currentItem] });
    await secondLoad;

    firstAccess.resolve({
      ok: true,
      data: { openid: 'stale', configured: false, authorized: false }
    });
    firstCategories.resolve({ ok: true, data: [category({ id: 'stale-category' })] });
    firstItems.resolve({ ok: true, data: [item({ id: 'stale-item' })] });
    await firstLoad;

    expect(page.data.access).toEqual(currentAccess);
    expect(page.data.disabledRoots).toEqual([currentCategory]);
    expect(page.data.disabledItems).toEqual([currentItem]);
    expect(showApiErrorMock).not.toHaveBeenCalled();
  });

  it('物品列表失败时仍合并成功的授权态和分类列表', () => {
    const nextAccess: BootstrapData = {
      openid: 'new-hidden',
      configured: true,
      authorized: false
    };
    const next = buildProfileLoadState(
      previous,
      { ok: true, data: nextAccess },
      { ok: true, data: [category({ id: 'new-root' })] },
      { ok: false, error: { code: 'NETWORK_ERROR', message: '网络异常' } }
    );

    expect(next).toEqual({
      loadFailed: true,
      access: nextAccess,
      disabledRoots: [category({ id: 'new-root' })],
      disabledChildren: [],
      disabledItems: previous.disabledItems
    });
  });

  it('受保护列表失败时不抹掉成功的 bootstrap', () => {
    const access: BootstrapData = {
      openid: 'current-user',
      configured: true,
      authorized: false
    };

    const next = buildProfileLoadState(
      { ...previous, access: null },
      { ok: true, data: access },
      { ok: false, error: { code: 'AUTH_FORBIDDEN', message: '无管理权限' } },
      { ok: false, error: { code: 'AUTH_FORBIDDEN', message: '无管理权限' } }
    );

    expect(next.access).toEqual(access);
    expect(next.disabledRoots).toEqual(previous.disabledRoots);
    expect(next.disabledItems).toEqual(previous.disabledItems);
    expect(next.loadFailed).toBe(true);
  });

  it('分类列表失败时保留旧分类，成功的空物品列表仍会清空旧值', () => {
    const next = buildProfileLoadState(
      previous,
      { ok: false, error: { code: 'NETWORK_ERROR', message: '网络异常' } },
      { ok: false, error: { code: 'NETWORK_ERROR', message: '网络异常' } },
      { ok: true, data: [] }
    );

    expect(next.access).toEqual(previous.access);
    expect(next.disabledRoots).toEqual(previous.disabledRoots);
    expect(next.disabledChildren).toEqual(previous.disabledChildren);
    expect(next.disabledItems).toEqual([]);
    expect(next.loadFailed).toBe(true);
  });
});
