import type { Category, Item } from '../../models/api';
import { buildCategoryGroups, rootCategories, type CategoryGroup } from '../../utils/category-tree';

export interface CategoryWorkbenchProjection {
  roots: Category[];
  selectedRootId: string;
  groups: CategoryGroup[];
}

export interface ItemCategorySelection {
  categories: Category[];
  categoryId: string;
  categoryIndex: number;
}

export interface QuantityMutation {
  action: 'stock.quantity';
  payload: {
    itemId: string;
    type: 'inbound' | 'outbound';
    quantity: 1;
    expectedVersion: number;
  };
}

export function projectCategoryWorkbench(
  previousRootId: string,
  categories: Category[],
  items: Item[],
  keyword: string
): CategoryWorkbenchProjection {
  const roots = rootCategories(categories);
  const selectedRootId = roots.some((category) => category.id === previousRootId)
    ? previousRootId
    : (roots[0]?.id ?? '');
  return {
    roots,
    selectedRootId,
    groups: buildCategoryGroups(selectedRootId, categories, items, keyword)
  };
}

export function buildItemCategorySelection(
  allCategories: Category[],
  preferredCategoryId: string,
  currentCategoryId = ''
): ItemCategorySelection {
  const current = allCategories.find((category) => category.id === currentCategoryId);
  const enabledRootIds = new Set(
    allCategories
      .filter((category) => !category.parentId && category.enabled)
      .map((category) => category.id)
  );
  const categories = allCategories
    .filter(
      (category) =>
        Boolean(category.parentId) &&
        enabledRootIds.has(category.parentId ?? '') &&
        (category.enabled || category.id === current?.id)
    )
    .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name));
  const requestedId = current?.parentId ? current.id : preferredCategoryId;
  const categoryIndex = Math.max(
    0,
    categories.findIndex((category) => category.id === requestedId)
  );
  return {
    categories,
    categoryId: categories[categoryIndex]?.id ?? '',
    categoryIndex
  };
}

export function buildQuantityMutation(
  item: Item | undefined,
  delta: number
): QuantityMutation | null {
  if (
    !item ||
    item.trackingMode !== 'quantity' ||
    delta === 0 ||
    (delta < 0 && item.quantity === 0)
  ) {
    return null;
  }
  return {
    action: 'stock.quantity',
    payload: {
      itemId: item.id,
      type: delta > 0 ? 'inbound' : 'outbound',
      quantity: 1,
      expectedVersion: item.version
    }
  };
}
