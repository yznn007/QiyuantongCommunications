import type { Category, Item } from '../models/api';
import { isChildCategory, isRootCategory } from './category-level';

export interface CategoryGroup {
  id: string;
  name: string;
  category: Category | null;
  items: Item[];
}

const LEGACY_GROUP_ID = '__legacy__';
const LEGACY_GROUP_NAME = '未分组物品';
export const UNASSIGNED_ROOT_ID = '__unassigned__';
export const UNASSIGNED_ROOT_NAME = '未归属';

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
  const roots = stableSort(
    categories.filter(
      (category) => isRootCategory(category) && (includeDisabled || category.enabled)
    )
  );
  const hasUnassignedChildren = categories.some(
    (category) =>
      isChildCategory(category) && !category.parentId && (includeDisabled || category.enabled)
  );
  if (!hasUnassignedChildren) return roots;
  return [
    ...roots,
    {
      id: UNASSIGNED_ROOT_ID,
      name: UNASSIGNED_ROOT_NAME,
      level: 1,
      sortOrder: Number.MAX_SAFE_INTEGER,
      enabled: true,
      version: 0,
      createdAt: '',
      updatedAt: ''
    }
  ];
}

export function buildCategoryGroups(
  rootId: string,
  categories: Category[],
  items: Item[],
  keyword = '',
  includeDisabled = false
): CategoryGroup[] {
  const unassigned = rootId === UNASSIGNED_ROOT_ID;
  const root = categories.find((category) => category.id === rootId && isRootCategory(category));
  if (!unassigned && (!root || (!includeDisabled && !root.enabled))) return [];

  const groups: CategoryGroup[] = [];
  const legacyItems = unassigned ? [] : visibleItems(items, rootId, keyword, includeDisabled);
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
      (category) =>
        isChildCategory(category) &&
        (unassigned ? !category.parentId : category.parentId === rootId) &&
        (includeDisabled || category.enabled)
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
