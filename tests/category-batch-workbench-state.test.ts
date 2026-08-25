import { describe, expect, it } from 'vitest';
import type { Category, Item } from '../miniprogram/models/api';
import {
  buildSelectedStockEntries,
  decorateBatchCategories,
  decorateBatchItems,
  selectedChildCategories,
  setBatchItemQuantity,
  setBatchItemSelected,
  setVisibleItemsSelected,
  toggleCategorySelected
} from '../miniprogram/pages/categories/batch-workbench-state';

const item = (id: string, quantity: number, version: number): Item => ({
  id,
  name: id,
  categoryId: 'child-a',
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

const category = (id: string, level: 1 | 2): Category => ({
  id,
  name: id,
  level,
  ...(level === 2 ? { parentId: 'root-a' } : {}),
  sortOrder: 0,
  enabled: true,
  version: 1,
  createdAt: '2026-08-25T00:00:00.000Z',
  updatedAt: '2026-08-25T00:00:00.000Z'
});

describe('分类页原地批量状态', () => {
  it('切换当前可见范围不会丢失其他分类的物品选择', () => {
    let drafts = setBatchItemSelected({}, 'item-a', true);
    drafts = setVisibleItemsSelected(drafts, ['item-b'], true);

    expect(Object.keys(drafts).sort()).toEqual(['item-a', 'item-b']);
    expect(decorateBatchItems([item('item-b', 2, 1)], drafts)).toMatchObject([
      { id: 'item-b', batchSelected: true, batchQuantity: 1 }
    ]);
  });

  it('全选当前结果不会清除当前不可见的草稿', () => {
    let drafts = setBatchItemSelected({}, 'item-a', true);
    drafts = setVisibleItemsSelected(drafts, ['item-b', 'item-c'], true);
    drafts = setVisibleItemsSelected(drafts, ['item-b'], false);

    expect(Object.keys(drafts).sort()).toEqual(['item-a', 'item-c']);
  });

  it('数量可直接修改并生成带版本的提交项', () => {
    let drafts = setBatchItemSelected({}, 'item-a', true);
    drafts = setBatchItemQuantity(drafts, 'item-a', 3);

    expect(buildSelectedStockEntries([item('item-a', 8, 4)], drafts, 'outbound')).toEqual({
      ok: true,
      entries: [{ itemId: 'item-a', quantity: 3, expectedVersion: 4 }]
    });
  });

  it('拒绝无选择、非正整数和超过库存的出库数量', () => {
    const source = [item('item-a', 2, 4)];
    expect(buildSelectedStockEntries(source, {}, 'inbound')).toEqual({
      ok: false,
      message: '请选择物品'
    });

    let drafts = setBatchItemQuantity({}, 'item-a', 1.5);
    expect(buildSelectedStockEntries(source, drafts, 'inbound')).toEqual({
      ok: false,
      message: '请输入有效数量'
    });

    drafts = setBatchItemQuantity({}, 'item-a', 3);
    expect(buildSelectedStockEntries(source, drafts, 'outbound')).toEqual({
      ok: false,
      message: '出库数量超过库存'
    });
  });

  it('二级分类选择按 ID 保存并忽略一级分类', () => {
    const selection = toggleCategorySelected({}, 'child-a', true);
    const categories = [category('root-a', 1), category('child-a', 2)];

    expect(decorateBatchCategories(categories.slice(1), selection)).toMatchObject([
      { id: 'child-a', batchSelected: true }
    ]);
    expect(selectedChildCategories(categories, selection).map(({ id }) => id)).toEqual(['child-a']);
  });
});
