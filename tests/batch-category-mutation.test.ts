import { describe, expect, it, vi } from 'vitest';
import type { Category, Item } from '../miniprogram/models/api';

const { callApiMock, showApiErrorMock, requestIdMock } = vi.hoisted(() => ({
  callApiMock: vi.fn(),
  showApiErrorMock: vi.fn(),
  requestIdMock: vi.fn(() => 'request-batch-1')
}));

vi.mock('../miniprogram/services/cloud-api', () => ({
  callApi: callApiMock,
  showApiError: showApiErrorMock
}));

vi.mock('../miniprogram/utils/request-id', () => ({ createRequestId: requestIdMock }));

interface CategoryPageData {
  [key: string]: unknown;
  batchMode: 'none' | 'items' | 'categories';
  batchStockType: 'inbound' | 'outbound';
  batchItemDrafts: Record<string, { selected: boolean; quantity: number }>;
  batchCategorySelection: Record<string, boolean>;
  batchCategoryDeleteDialogVisible: boolean;
  allItems: Item[];
  allCategories: Category[];
}

interface CategoryPageDefinition {
  data: CategoryPageData;
  [key: string]: unknown;
}

interface CategoryPageInstance {
  data: CategoryPageData;
  loadEpoch: number;
  setData(update: Record<string, unknown>, callback?: () => void): void;
  enterBatchMode(mode: 'items' | 'categories'): void;
  exitBatchMode(): void;
  submitStockBatch(type: 'inbound' | 'outbound'): Promise<void>;
  submitCategoryReparent(parentId: string): Promise<void>;
  confirmDeleteBatchCategories(): Promise<void>;
  load(showLoading?: boolean): Promise<void>;
}

const category = (input: Partial<Category> & Pick<Category, 'id' | 'name'>): Category => ({
  id: input.id,
  name: input.name,
  level: input.level ?? 2,
  ...(input.parentId ? { parentId: input.parentId } : {}),
  sortOrder: input.sortOrder ?? 0,
  enabled: input.enabled ?? true,
  version: input.version ?? 1,
  createdAt: input.createdAt ?? '2026-08-25T00:00:00.000Z',
  updatedAt: input.updatedAt ?? '2026-08-25T00:00:00.000Z'
});

const item = (id: string, quantity: number, version: number): Item => ({
  id,
  name: id,
  categoryId: 'child-a',
  categoryName: '手机',
  unit: '件',
  internalCode: `CODE-${id}`,
  quantity,
  imageFileIds: [],
  note: '',
  enabled: true,
  version,
  createdAt: '2026-08-25T00:00:00.000Z',
  updatedAt: '2026-08-25T00:00:00.000Z'
});

async function createCategoryPage(): Promise<CategoryPageInstance> {
  let definition: CategoryPageDefinition | undefined;
  vi.stubGlobal('wx', {
    showToast: vi.fn().mockResolvedValue(undefined),
    showModal: vi.fn().mockResolvedValue({ confirm: true, cancel: false }),
    getStorageSync: vi.fn(),
    setStorageSync: vi.fn(),
    getWindowInfo: vi.fn(() => ({})),
    getMenuButtonBoundingClientRect: vi.fn(() => ({})),
    nextTick: (callback: () => void) => callback()
  });
  vi.stubGlobal('getApp', () => ({ globalData: {} }));
  vi.stubGlobal('Page', (value: CategoryPageDefinition) => {
    definition = value;
  });
  vi.resetModules();
  await import('../miniprogram/pages/categories/index');
  if (!definition) throw new Error('分类页未注册');
  const data: CategoryPageData = structuredClone(definition.data);
  return {
    ...definition,
    data,
    loadEpoch: 0,
    setData(update, callback) {
      Object.assign(data, update);
      callback?.();
    }
  } as CategoryPageInstance;
}

describe('分类页原地批量操作', () => {
  it('进入和退出批量模式不使用页面跳转或弹层状态', async () => {
    const page = await createCategoryPage();

    expect(page.data.batchMode).toBe('none');
    page.enterBatchMode('items');
    expect(page.data.batchMode).toBe('items');
    page.exitBatchMode();
    page.enterBatchMode('categories');
    expect(page.data.batchMode).toBe('categories');
    page.exitBatchMode();
    expect(page.data.batchMode).toBe('none');
    expect(page.data.batchItemDrafts).toEqual({});
    expect(page.data.batchCategorySelection).toEqual({});
  });

  it('批量入库直接调用现有原子接口', async () => {
    const page = await createCategoryPage();
    const source = item('item-a', 2, 4);
    Object.assign(page.data, {
      allItems: [source],
      batchMode: 'items',
      batchStockType: 'inbound',
      batchItemDrafts: { 'item-a': { selected: true, quantity: 3 } }
    });
    page.load = vi.fn().mockResolvedValue(undefined);
    callApiMock.mockResolvedValueOnce({ ok: true, data: { type: 'inbound', entries: [] } });

    await page.submitStockBatch('inbound');

    expect(callApiMock).toHaveBeenCalledWith(
      'stock.batchQuantity',
      {
        type: 'inbound',
        entries: [{ itemId: 'item-a', quantity: 3, expectedVersion: 4 }],
        note: ''
      },
      'request-batch-1'
    );
    expect(page.data.batchItemDrafts).toEqual({});
  });

  it('跨一级选择的二级分类可统一设为无归属', async () => {
    const page = await createCategoryPage();
    const childA = category({ id: 'child-a', name: '路由器', parentId: 'root-a', version: 2 });
    const childB = category({ id: 'child-b', name: '交换机', parentId: 'root-b', version: 4 });
    Object.assign(page.data, {
      allCategories: [childA, childB],
      batchMode: 'categories',
      batchCategorySelection: { 'child-a': true, 'child-b': true }
    });
    page.load = vi.fn().mockResolvedValue(undefined);
    callApiMock.mockResolvedValueOnce({ ok: true, data: [childA, childB] });

    await page.submitCategoryReparent('');

    expect(callApiMock).toHaveBeenCalledWith('categories.reparentMany', {
      categories: [
        { id: 'child-a', expectedVersion: 2 },
        { id: 'child-b', expectedVersion: 4 }
      ],
      parentId: '',
      level: 2
    });
  });

  it('批量删除携带所有二级分类版本', async () => {
    const page = await createCategoryPage();
    const childA = category({ id: 'child-a', name: '路由器', parentId: 'root-a', version: 2 });
    const childB = category({ id: 'child-b', name: '交换机', parentId: 'root-b', version: 4 });
    Object.assign(page.data, {
      allCategories: [childA, childB],
      batchMode: 'categories',
      batchCategorySelection: { 'child-a': true, 'child-b': true },
      batchCategoryDeleteDialogVisible: true
    });
    page.load = vi.fn().mockResolvedValue(undefined);
    callApiMock.mockResolvedValueOnce({ ok: true, data: { ids: ['child-a', 'child-b'] } });

    await page.confirmDeleteBatchCategories();

    expect(callApiMock).toHaveBeenCalledWith('categories.deleteMany', {
      categories: [
        { id: 'child-a', expectedVersion: 2 },
        { id: 'child-b', expectedVersion: 4 }
      ]
    });
  });
});
