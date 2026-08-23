import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Category, Item } from '../miniprogram/models/api';

const { callApiMock, showApiErrorMock } = vi.hoisted(() => ({
  callApiMock: vi.fn(),
  showApiErrorMock: vi.fn()
}));

vi.mock('../miniprogram/services/cloud-api', () => ({
  callApi: callApiMock,
  showApiError: showApiErrorMock
}));

const template = readFileSync(
  resolve(import.meta.dirname, '../miniprogram/pages/disabled-content/index.wxml'),
  'utf8'
);
const config = JSON.parse(
  readFileSync(
    resolve(import.meta.dirname, '../miniprogram/pages/disabled-content/index.json'),
    'utf8'
  )
) as { usingComponents?: Record<string, string> };

const category: Category = {
  id: 'category-1',
  name: '电脑',
  sortOrder: 0,
  enabled: false,
  version: 3,
  createdAt: '',
  updatedAt: ''
};
const item: Item = {
  id: 'item-1',
  name: '显示器',
  categoryId: 'category-1',
  trackingMode: 'serialized',
  unit: '台',
  internalCode: 'MONITOR-1',
  quantity: 0,
  inStockCount: 2,
  imageFileIds: [],
  note: '',
  enabled: false,
  version: 5,
  createdAt: '',
  updatedAt: ''
};

interface DisabledPageDefinition {
  data: Record<string, unknown> & {
    disabledRoots: Category[];
    disabledChildren: Category[];
    disabledItems: Item[];
  };
  confirmDelete(): Promise<void>;
}

async function createPage(overrides: Record<string, unknown> = {}) {
  let registered: DisabledPageDefinition | undefined;
  vi.stubGlobal('Page', (definition: DisabledPageDefinition) => {
    registered = definition;
  });
  vi.stubGlobal('wx', {
    getStorageSync: vi.fn(),
    getWindowInfo: vi.fn(() => ({ statusBarHeight: 20 })),
    getMenuButtonBoundingClientRect: vi.fn(() => ({ top: 24, bottom: 56 })),
    showToast: vi.fn()
  });
  vi.resetModules();
  await import('../miniprogram/pages/disabled-content/index');
  if (!registered) throw new Error('已停用内容页未注册');
  const data = { ...structuredClone(registered.data), ...overrides };
  return {
    ...registered,
    data,
    setData(update: Record<string, unknown>) {
      Object.assign(data, update);
    },
    load: vi.fn()
  };
}

describe('已停用内容页', () => {
  it('使用 TDesign 列表、按钮与二次确认弹窗，并同时提供恢复和删除', () => {
    expect(config.usingComponents).toMatchObject({
      't-cell': 'tdesign-miniprogram/cell/cell',
      't-cell-group': 'tdesign-miniprogram/cell-group/cell-group',
      't-button': 'tdesign-miniprogram/button/button',
      't-dialog': 'tdesign-miniprogram/dialog/dialog'
    });
    expect(template).toContain('恢复');
    expect(template).toContain('永久删除');
    expect(template).toContain('confirmDelete');
  });

  it('永久删除物品时携带版本号并调用 items.delete', async () => {
    callApiMock.mockResolvedValueOnce({ ok: true, data: { id: item.id } });
    const page = await createPage({
      disabledItems: [item],
      pendingDeleteKind: 'item',
      pendingDeleteId: item.id,
      deleteDialogVisible: true
    });

    await page.confirmDelete();

    expect(callApiMock).toHaveBeenCalledWith('items.delete', {
      id: item.id,
      expectedVersion: item.version
    });
    expect(page.load).toHaveBeenCalled();
  });

  it('永久删除分类时携带版本号并调用 categories.delete', async () => {
    callApiMock.mockResolvedValueOnce({ ok: true, data: { id: category.id } });
    const page = await createPage({
      disabledRoots: [category],
      pendingDeleteKind: 'category',
      pendingDeleteId: category.id,
      deleteDialogVisible: true
    });

    await page.confirmDelete();

    expect(callApiMock).toHaveBeenCalledWith('categories.delete', {
      id: category.id,
      expectedVersion: category.version
    });
    expect(page.load).toHaveBeenCalled();
  });
});
