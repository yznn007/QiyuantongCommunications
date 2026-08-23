import { describe, expect, it } from 'vitest';
import type { Category, Item } from '../miniprogram/models/api';
import {
  buildCategoryGroups,
  rootCategories,
  UNASSIGNED_ROOT_ID
} from '../miniprogram/utils/category-tree';

const category = (
  overrides: Pick<Category, 'id' | 'name'> & Partial<Omit<Category, 'id' | 'name'>>
): Category => ({
  sortOrder: 0,
  enabled: true,
  version: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides
});

const item = (
  overrides: Pick<Item, 'id' | 'name' | 'categoryId'> &
    Partial<Omit<Item, 'id' | 'name' | 'categoryId'>>
): Item => ({
  trackingMode: 'quantity',
  unit: '个',
  internalCode: `code-${overrides.id}`,
  quantity: 1,
  inStockCount: 0,
  imageFileIds: [],
  note: '',
  enabled: true,
  version: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides
});

describe('分类树投影', () => {
  it('把二级分类分组并保留一级分类直连的旧物品', () => {
    const categories = [
      category({ id: 'root', name: '网络设备' }),
      category({ id: 'cable', name: '网线', parentId: 'root' })
    ];
    const items = [
      item({ id: 'legacy-item', name: '旧网线', categoryId: 'root' }),
      item({ id: 'cable-item', name: '成品网线', categoryId: 'cable' })
    ];

    const groups = buildCategoryGroups('root', categories, items);

    expect(groups.map((group) => group.name)).toEqual(['未分组物品', '网线']);
    expect(groups[0]?.id).toBe('__legacy__');
    expect(groups[0]?.items[0]?.id).toBe('legacy-item');
    expect(groups[1]?.category?.id).toBe('cable');
  });

  it('按排序值和名称稳定排列一级与二级分类', () => {
    const categories = [
      category({ id: 'root-z', name: 'Z 根', sortOrder: 1 }),
      category({ id: 'child-b', name: 'B 子类', parentId: 'root-z', sortOrder: 2 }),
      category({ id: 'child-a', name: 'A 子类', parentId: 'root-z', sortOrder: 2 }),
      category({ id: 'root-a', name: 'A 根', sortOrder: 1 }),
      category({ id: 'child-stable-1', name: '相同名称', parentId: 'root-z', sortOrder: 2 }),
      category({ id: 'child-stable-2', name: '相同名称', parentId: 'root-z', sortOrder: 2 })
    ];

    expect(rootCategories(categories).map((value) => value.id)).toEqual(['root-a', 'root-z']);
    expect(buildCategoryGroups('root-z', categories, []).map((group) => group.id)).toEqual([
      'child-a',
      'child-b',
      'child-stable-1',
      'child-stable-2'
    ]);
  });

  it('按物品名称、内部编号或条码搜索当前一级分类内容', () => {
    const categories = [
      category({ id: 'root', name: '网络设备' }),
      category({ id: 'cable', name: '网线', parentId: 'root' })
    ];
    const items = [
      item({ id: 'name-match', name: '六类网线', categoryId: 'cable' }),
      item({ id: 'code-match', name: '水晶头', categoryId: 'cable', internalCode: 'NET-002' }),
      item({ id: 'barcode-match', name: '压线钳', categoryId: 'cable', barcode: '690123' }),
      item({ id: 'other', name: '光模块', categoryId: 'cable' })
    ];

    expect(
      buildCategoryGroups('root', categories, items, '网线')[0]?.items.map((value) => value.id)
    ).toEqual(['name-match']);
    expect(
      buildCategoryGroups('root', categories, items, 'net-002')[0]?.items.map((value) => value.id)
    ).toEqual(['code-match']);
    expect(
      buildCategoryGroups('root', categories, items, '690123')[0]?.items.map((value) => value.id)
    ).toEqual(['barcode-match']);
  });

  it('显式二级分类可在未归属虚拟入口下保留物品', () => {
    const categories = [category({ id: 'loose', name: '待整理', level: 2 })];
    const items = [item({ id: 'loose-item', name: '待整理物品', categoryId: 'loose' })];

    expect(rootCategories(categories).map((value) => value.id)).toEqual([UNASSIGNED_ROOT_ID]);
    expect(buildCategoryGroups(UNASSIGNED_ROOT_ID, categories, items)).toMatchObject([
      { id: 'loose', name: '待整理', items: [{ id: 'loose-item' }] }
    ]);
  });

  it('默认隐藏停用一级分类整棵树，管理视图可保留停用内容', () => {
    const categories = [
      category({ id: 'root', name: '网络设备', enabled: false }),
      category({ id: 'enabled-child', name: 'Enabled 子类', parentId: 'root' }),
      category({ id: 'disabled-child', name: 'Disabled 子类', parentId: 'root', enabled: false }),
      category({ id: 'other-root', name: '其他设备' })
    ];
    const items = [
      item({ id: 'legacy', name: '旧物品', categoryId: 'root' }),
      item({
        id: 'disabled-item',
        name: '停用物品',
        categoryId: 'enabled-child',
        enabled: false
      }),
      item({ id: 'enabled-item', name: '启用物品', categoryId: 'enabled-child' })
    ];

    expect(rootCategories(categories).map((value) => value.id)).toEqual(['other-root']);
    expect(buildCategoryGroups('root', categories, items)).toEqual([]);
    expect(
      buildCategoryGroups('root', categories, items, '', true).map((group) => group.id)
    ).toEqual(['__legacy__', 'disabled-child', 'enabled-child']);
    const enabledGroup = buildCategoryGroups('root', categories, items, '', true).find(
      (group) => group.id === 'enabled-child'
    );
    expect(enabledGroup?.items.map((value) => value.id)).toEqual(['disabled-item', 'enabled-item']);
  });
});
