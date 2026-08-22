import type { Category, Item } from '../models/api';

export interface CategoryGroup {
  id: string;
  name: string;
  category: Category | null;
  items: Item[];
}

const LEGACY_GROUP_ID = '__legacy__';
const LEGACY_GROUP_NAME = '未分组物品';

function stableSort<T extends { sortOrder: number; name: string }>(values: T[]): T[] {
  return values
    .map((value, index) => ({ value, index }))
    .sort((left, right) => {
      const order = left.value.sortOrder - right.value.sortOrder;
      if (order !== 0) return order;
      const name = left.value.name.localeCompare(right.value.name);
      return name !== 0 ? name : left.index - right.index;
    })
    .map(({ value }) => value);
}

function matchesKeyword(item: Item, keyword: string): boolean {
  if (!keyword) return true;
  const normalized = keyword.trim().toLocaleUpperCase();
  if (!normalized) return true;
  return [item.name, item.internalCode, item.barcode ?? ''].some((value) =>
    value.toLocaleUpperCase().includes(normalized)
  );
}

function visibleItems(
  items: Item[],
  categoryId: string,
  keyword: string,
  includeDisabled: boolean
) {
  return items.filter(
    (item) =>
      item.categoryId === categoryId &&
      (includeDisabled || item.enabled) &&
      matchesKeyword(item, keyword)
  );
}

export function rootCategories(categories: Category[], includeDisabled = false): Category[] {
  return stableSort(
    categories.filter((category) => !category.parentId && (includeDisabled || category.enabled))
  );
}

export function buildCategoryGroups(
  rootId: string,
  categories: Category[],
  items: Item[],
  keyword = '',
  includeDisabled = false
): CategoryGroup[] {
  const root = categories.find((category) => category.id === rootId);
  if (!root || (!includeDisabled && !root.enabled)) return [];

  const groups: CategoryGroup[] = [];
  const legacyItems = visibleItems(items, rootId, keyword, includeDisabled);
  if (legacyItems.length > 0) {
    groups.push({
      id: LEGACY_GROUP_ID,
      name: LEGACY_GROUP_NAME,
      category: null,
      items: legacyItems
    });
  }

  const children = stableSort(
    categories.filter(
      (category) => category.parentId === rootId && (includeDisabled || category.enabled)
    )
  );
  groups.push(
    ...children.map((category) => ({
      id: category.id,
      name: category.name,
      category,
      items: visibleItems(items, category.id, keyword, includeDisabled)
    }))
  );
  return groups;
}
