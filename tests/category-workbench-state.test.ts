import { describe, expect, it } from 'vitest';
import type { Category, Item } from '../miniprogram/models/api';
import {
  applyCategoryMutation,
  applyItemMutation,
  buildItemCategorySelection,
  buildQuantityMutation,
  isCurrentLoad,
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
  unit: '个',
  internalCode: `QYT-${overrides.id}`,
  quantity: 1,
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
      category({ id: 'disabled-root', name: '停用根分类', enabled: false }),
      category({
        id: 'other-first',
        name: '其他分类',
        parentId: 'other-root',
        sortOrder: 0
      }),
      category({ id: 'switch', name: '交换机', parentId: 'root', sortOrder: 2 }),
      category({ id: 'router', name: '路由器', parentId: 'root', sortOrder: 1 }),
      category({ id: 'disabled', name: '停用子类', parentId: 'root', enabled: false }),
      category({ id: 'orphan', name: '父链停用', parentId: 'disabled-root' })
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
    expect(legacySelection.categoryId).toBe('');
    expect(legacySelection.categoryIndex).toBe(-1);
    expect(legacySelection.categories.some((value) => value.id === 'root')).toBe(false);

    const rootWithoutChild = buildItemCategorySelection(categories, '', 'other-root');
    expect(rootWithoutChild.categoryId).toBe('');
    expect(rootWithoutChild.categoryIndex).toBe(-1);

    const categoriesWithoutOwnChild = categories.filter((value) => value.id !== 'other-first');
    const missingOwnChild = buildItemCategorySelection(categoriesWithoutOwnChild, '', 'other-root');
    expect(missingOwnChild.categoryId).toBe('');
    expect(missingOwnChild.categoryIndex).toBe(-1);

    const disabledCurrent = buildItemCategorySelection(categories, '', 'disabled');
    expect(disabledCurrent.categoryId).toBe('');
    expect(disabledCurrent.categoryIndex).toBe(-1);
    expect(disabledCurrent.categories.some((value) => value.id === 'disabled')).toBe(false);

    const unavailableCurrent = buildItemCategorySelection(categories, '', 'orphan');
    expect(unavailableCurrent.categoryId).toBe('');
    expect(unavailableCurrent.categoryIndex).toBe(-1);

    const missingCurrent = buildItemCategorySelection(categories, '', 'missing');
    expect(missingCurrent.categoryId).toBe('');
    expect(missingCurrent.categoryIndex).toBe(-1);
  });

  it('物品分类选项用完整路径区分跨一级的同名二级分类', () => {
    const categories = [
      category({ id: 'network', name: '网络设备' }),
      category({ id: 'office', name: '办公设备' }),
      category({ id: 'network-parts', name: '配件', parentId: 'network' }),
      category({ id: 'office-parts', name: '配件', parentId: 'office' })
    ];

    const selection = buildItemCategorySelection(categories, 'network-parts');

    expect(selection.categories).toMatchObject([
      { id: 'network-parts', pathName: '网络设备 / 配件' },
      { id: 'office-parts', pathName: '办公设备 / 配件' }
    ]);
    expect(selection.categoryId).toBe('network-parts');
  });

  it('物品分类选项包含无一级归属的二级分类', () => {
    const selection = buildItemCategorySelection(
      [category({ id: 'loose', name: '待整理', level: 2 })],
      'loose'
    );

    expect(selection.categories).toMatchObject([
      { id: 'loose', level: 2, pathName: '未归属 / 待整理' }
    ]);
    expect(selection.categoryId).toBe('loose');
  });

  it('把快捷加减库存映射为数量入库或出库请求', () => {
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
    expect(buildQuantityMutation(available, 1)).toEqual({
      action: 'stock.quantity',
      payload: { itemId: 'cable', type: 'inbound', quantity: 1, expectedVersion: 7 }
    });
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

  it('依次合并不同物品的写返回值时保留各自库存和版本', () => {
    const categories = [
      category({ id: 'root', name: '设备' }),
      category({ id: 'child', name: '配件', parentId: 'root' })
    ];
    const first = item({
      id: 'item-a',
      name: '网线',
      categoryId: 'child',
      categoryName: '配件'
    });
    const second = item({ id: 'item-b', name: '模块', categoryId: 'child' });

    const afterFirst = applyItemMutation(
      'root',
      categories,
      [first, second],
      '',
      item({
        id: 'item-a',
        name: '网线',
        categoryId: 'child',
        quantity: 2,
        version: 2
      })
    );
    const afterSecond = applyItemMutation(
      afterFirst.selectedRootId,
      afterFirst.allCategories,
      afterFirst.allItems,
      '',
      { ...second, quantity: 4, version: 3 }
    );

    expect(afterSecond.allItems).toMatchObject([
      { id: 'item-a', categoryName: '配件', quantity: 2, version: 2 },
      { id: 'item-b', quantity: 4, version: 3 }
    ]);
  });

  it('合并分类停用返回值后立即从投影隐藏 child 或整棵 root 树', () => {
    const root = category({ id: 'root', name: '设备', sortOrder: 0 });
    const child = category({ id: 'child', name: '配件', parentId: 'root' });
    const otherRoot = category({ id: 'other-root', name: '其他', sortOrder: 1 });
    const otherChild = category({
      id: 'other-child',
      name: '其他配件',
      parentId: 'other-root'
    });
    const categories = [root, child, otherRoot, otherChild];
    const items = [
      item({ id: 'item-a', name: '网线', categoryId: 'child' }),
      item({ id: 'item-b', name: '模块', categoryId: 'other-child' })
    ];

    const childDisabled = applyCategoryMutation('root', categories, items, '', {
      ...child,
      enabled: false,
      version: 2
    });
    expect(childDisabled.groups).toEqual([]);
    expect(childDisabled.allCategories.find((value) => value.id === 'child')).toMatchObject({
      enabled: false,
      version: 2
    });

    const rootDisabled = applyCategoryMutation('root', categories, items, '', {
      ...root,
      enabled: false,
      version: 2
    });
    expect(rootDisabled.roots.map((value) => value.id)).toEqual(['other-root']);
    expect(rootDisabled.selectedRootId).toBe('other-root');
    expect(rootDisabled.groups[0]?.items[0]?.id).toBe('item-b');
  });

  it('重叠加载只允许最新 token 写入页面状态', () => {
    expect(isCurrentLoad(2, 2)).toBe(true);
    expect(isCurrentLoad(1, 2)).toBe(false);
  });
});
