import { describe, expect, it } from 'vitest';
import type { Category, Item } from '../miniprogram/models/api';
import {
  buildItemCategorySelection,
  buildQuantityMutation,
  isCurrentLoad,
  loadUntilCurrent,
  projectCategoryWorkbench,
  setKeyedFlag
} from '../miniprogram/pages/categories/workbench-state';

const category = (
  overrides: Pick<Category, 'id' | 'name'> & Partial<Omit<Category, 'id' | 'name'>>
): Category => ({
  sortOrder: 0,
  enabled: true,
  version: 1,
  createdAt: '2026-08-23T00:00:00.000Z',
  updatedAt: '2026-08-23T00:00:00.000Z',
  ...overrides
});

const item = (
  overrides: Pick<Item, 'id' | 'name' | 'categoryId'> &
    Partial<Omit<Item, 'id' | 'name' | 'categoryId'>>
): Item => ({
  trackingMode: 'quantity',
  unit: '个',
  internalCode: `QYT-${overrides.id}`,
  quantity: 1,
  inStockCount: 0,
  imageFileIds: [],
  note: '',
  enabled: true,
  version: 1,
  createdAt: '2026-08-23T00:00:00.000Z',
  updatedAt: '2026-08-23T00:00:00.000Z',
  ...overrides
});

describe('分类工作台状态', () => {
  it('刷新数据时保留仍然有效的一级分类选择', () => {
    const categories = [
      category({ id: 'root-a', name: '线材', sortOrder: 1 }),
      category({ id: 'root-b', name: '设备', sortOrder: 0 }),
      category({ id: 'child-b', name: '交换机', parentId: 'root-b' })
    ];
    const items = [item({ id: 'switch', name: '交换机', categoryId: 'child-b' })];

    const state = projectCategoryWorkbench('root-b', categories, items, '');

    expect(state.selectedRootId).toBe('root-b');
    expect(state.roots.map((root) => root.id)).toEqual(['root-b', 'root-a']);
    expect(state.groups[0]?.items[0]?.id).toBe('switch');
  });

  it('新建物品时只列启用二级分类并预选 URL 指定项', () => {
    const categories = [
      category({ id: 'root', name: '设备' }),
      category({ id: 'other-root', name: '其他' }),
      category({
        id: 'other-first',
        name: '其他分类',
        parentId: 'other-root',
        sortOrder: 0
      }),
      category({ id: 'switch', name: '交换机', parentId: 'root', sortOrder: 2 }),
      category({ id: 'router', name: '路由器', parentId: 'root', sortOrder: 1 }),
      category({ id: 'disabled', name: '停用子类', parentId: 'root', enabled: false })
    ];

    const selection = buildItemCategorySelection(categories, 'router');

    expect(selection.categories.map((value) => value.id)).toEqual([
      'other-first',
      'router',
      'switch'
    ]);
    expect(selection.categoryId).toBe('router');
    expect(selection.categoryIndex).toBe(1);

    const legacySelection = buildItemCategorySelection(categories, '', 'root');
    expect(legacySelection.categoryId).toBe('router');
    expect(legacySelection.categories.some((value) => value.id === 'root')).toBe(false);

    const rootWithoutChild = buildItemCategorySelection(categories, '', 'other-root');
    expect(rootWithoutChild.categoryId).toBe('other-first');

    const categoriesWithoutOwnChild = categories.filter((value) => value.id !== 'other-first');
    const missingOwnChild = buildItemCategorySelection(categoriesWithoutOwnChild, '', 'other-root');
    expect(missingOwnChild.categoryId).toBe('');
    expect(missingOwnChild.categoryIndex).toBe(-1);

    const disabledCurrent = buildItemCategorySelection(categories, '', 'disabled');
    expect(disabledCurrent.categoryId).toBe('disabled');
    expect(disabledCurrent.categories.some((value) => value.id === 'disabled')).toBe(true);
  });

  it('把快捷加减库存映射为单件入库或出库请求', () => {
    const available = item({ id: 'cable', name: '网线', categoryId: 'child', version: 7 });

    expect(buildQuantityMutation(available, 1)).toEqual({
      action: 'stock.quantity',
      payload: { itemId: 'cable', type: 'inbound', quantity: 1, expectedVersion: 7 }
    });
    expect(buildQuantityMutation(available, -1)).toEqual({
      action: 'stock.quantity',
      payload: { itemId: 'cable', type: 'outbound', quantity: 1, expectedVersion: 7 }
    });
    expect(buildQuantityMutation({ ...available, quantity: 0 }, -1)).toBeNull();
    expect(buildQuantityMutation({ ...available, trackingMode: 'serialized' }, 1)).toBeNull();
  });

  it('按物品 ID 独立加锁和解锁，不覆盖其他请求状态', () => {
    const firstBusy = setKeyedFlag({}, 'item-a', true);
    const bothBusy = setKeyedFlag(firstBusy, 'item-b', true);
    const onlySecondBusy = setKeyedFlag(bothBusy, 'item-a', false);

    expect(firstBusy).toEqual({ 'item-a': true });
    expect(bothBusy).toEqual({ 'item-a': true, 'item-b': true });
    expect(onlySecondBusy).toEqual({ 'item-b': true });
    expect(bothBusy).toEqual({ 'item-a': true, 'item-b': true });
  });

  it('重叠加载只允许最新 token 写入页面状态', () => {
    expect(isCurrentLoad(2, 2)).toBe(true);
    expect(isCurrentLoad(1, 2)).toBe(false);
  });

  it('操作刷新被更新 token 淘汰时会等待下一次有效快照', async () => {
    const outcomes = ['stale', 'applied'] as const;
    let calls = 0;

    const result = await loadUntilCurrent(() => Promise.resolve(outcomes[calls++] ?? 'failed'));

    expect(result).toBe('applied');
    expect(calls).toBe(2);
  });
});
