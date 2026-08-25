import type { Category, Item } from '../../models/api';
import { isChildCategory } from '../../utils/category-level';

export type StockBatchType = 'inbound' | 'outbound';

export interface BatchItemDraft {
  selected: boolean;
  quantity: number;
}

export type BatchItemDrafts = Record<string, BatchItemDraft>;
export type BatchCategorySelection = Record<string, boolean>;

export interface BatchVisibleItem extends Item {
  batchSelected: boolean;
  batchQuantity: number;
}

export interface BatchVisibleCategory extends Category {
  batchSelected: boolean;
}

export type StockBatchEntriesResult =
  | {
      ok: true;
      entries: Array<{ itemId: string; quantity: number; expectedVersion: number }>;
    }
  | { ok: false; message: string };

export function setBatchItemSelected(
  drafts: BatchItemDrafts,
  itemId: string,
  selected: boolean
): BatchItemDrafts {
  if (!selected) {
    return Object.fromEntries(Object.entries(drafts).filter(([id]) => id !== itemId));
  }
  return {
    ...drafts,
    [itemId]: {
      selected: true,
      quantity: drafts[itemId]?.quantity ?? 1
    }
  };
}

export function setBatchItemQuantity(
  drafts: BatchItemDrafts,
  itemId: string,
  quantity: number
): BatchItemDrafts {
  return { ...drafts, [itemId]: { selected: true, quantity } };
}

export function setVisibleItemsSelected(
  drafts: BatchItemDrafts,
  itemIds: string[],
  selected: boolean
): BatchItemDrafts {
  return itemIds.reduce((next, itemId) => setBatchItemSelected(next, itemId, selected), drafts);
}

export function toggleCategorySelected(
  selected: BatchCategorySelection,
  categoryId: string,
  checked: boolean
): BatchCategorySelection {
  if (checked) return { ...selected, [categoryId]: true };
  return Object.fromEntries(Object.entries(selected).filter(([id]) => id !== categoryId));
}

export function decorateBatchItems(items: Item[], drafts: BatchItemDrafts): BatchVisibleItem[] {
  return items.map((item) => ({
    ...item,
    batchSelected: Boolean(drafts[item.id]?.selected),
    batchQuantity: drafts[item.id]?.quantity ?? 1
  }));
}

export function decorateBatchCategories(
  categories: Category[],
  selected: BatchCategorySelection
): BatchVisibleCategory[] {
  return categories.map((category) => ({
    ...category,
    batchSelected: Boolean(selected[category.id])
  }));
}

export function selectedChildCategories(
  categories: Category[],
  selected: BatchCategorySelection
): Category[] {
  return categories.filter((category) => isChildCategory(category) && selected[category.id]);
}

export function buildSelectedStockEntries(
  items: Array<Pick<Item, 'id' | 'version' | 'quantity'>>,
  drafts: BatchItemDrafts,
  type: StockBatchType
): StockBatchEntriesResult {
  const entries = items
    .filter((item) => drafts[item.id]?.selected)
    .map((item) => ({
      itemId: item.id,
      quantity: drafts[item.id]?.quantity ?? 1,
      expectedVersion: item.version,
      available: item.quantity
    }));

  if (entries.length === 0) return { ok: false, message: '请选择物品' };
  if (entries.some(({ quantity }) => !Number.isInteger(quantity) || quantity <= 0)) {
    return { ok: false, message: '请输入有效数量' };
  }
  if (type === 'outbound' && entries.some(({ quantity, available }) => quantity > available)) {
    return { ok: false, message: '出库数量超过库存' };
  }
  return {
    ok: true,
    entries: entries.map(({ itemId, quantity, expectedVersion }) => ({
      itemId,
      quantity,
      expectedVersion
    }))
  };
}
