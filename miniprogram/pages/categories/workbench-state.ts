import type { Category, Item } from '../../models/api';
import {
  buildCategoryGroups,
  rootCategories,
  UNASSIGNED_ROOT_NAME,
  type CategoryGroup
} from '../../utils/category-tree';
import { isChildCategory, isRootCategory } from '../../utils/category-level';

export interface CategoryWorkbenchProjection {
  roots: Category[];
  selectedRootId: string;
  groups: CategoryGroup[];
}

export interface CategoryWorkbenchSnapshot extends CategoryWorkbenchProjection {
  allCategories: Category[];
  allItems: Item[];
  selectedRootName: string;
  visibleItemCount: number;
}

export interface ItemCategoryOption extends Category {
  pathName: string;
}

export interface ItemCategorySelection {
  categories: ItemCategoryOption[];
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

export function setKeyedFlag(
  flags: Readonly<Record<string, boolean>>,
  key: string,
  active: boolean
): Record<string, boolean> {
  if (active) return { ...flags, [key]: true };
  return Object.fromEntries(Object.entries(flags).filter(([entryKey]) => entryKey !== key));
}

export function isCurrentLoad(requestEpoch: number, latestEpoch: number): boolean {
  return requestEpoch === latestEpoch;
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

export function mergeEntityById<T extends { id: string }>(entities: T[], next: T): T[] {
  if (!entities.some((entity) => entity.id === next.id)) return [...entities, next];
  return entities.map((entity) => (entity.id === next.id ? { ...entity, ...next } : entity));
}

export function buildWorkbenchSnapshot(
  previousRootId: string,
  categories: Category[],
  items: Item[],
  keyword: string
): CategoryWorkbenchSnapshot {
  const projection = projectCategoryWorkbench(previousRootId, categories, items, keyword);
  return {
    allCategories: categories,
    allItems: items,
    ...projection,
    selectedRootName:
      projection.roots.find((category) => category.id === projection.selectedRootId)?.name ?? '',
    visibleItemCount: projection.groups.reduce((total, group) => total + group.items.length, 0)
  };
}

export function applyItemMutation(
  previousRootId: string,
  categories: Category[],
  items: Item[],
  keyword: string,
  nextItem: Item
): CategoryWorkbenchSnapshot {
  return buildWorkbenchSnapshot(
    previousRootId,
    categories,
    mergeEntityById(items, nextItem),
    keyword
  );
}

export function applyCategoryMutation(
  previousRootId: string,
  categories: Category[],
  items: Item[],
  keyword: string,
  nextCategory: Category
): CategoryWorkbenchSnapshot {
  return buildWorkbenchSnapshot(
    previousRootId,
    mergeEntityById(categories, nextCategory),
    items,
    keyword
  );
}

export function buildItemCategorySelection(
  allCategories: Category[],
  preferredCategoryId: string,
  currentCategoryId = ''
): ItemCategorySelection {
  const current = allCategories.find((category) => category.id === currentCategoryId);
  const enabledRootIds = new Set(
    allCategories
      .filter((category) => isRootCategory(category) && category.enabled)
      .map((category) => category.id)
  );
  const rootNames = new Map(
    allCategories
      .filter((category) => isRootCategory(category))
      .map((category) => [category.id, category.name])
  );
  const categories = allCategories
    .filter(
      (category) =>
        isChildCategory(category) &&
        (!category.parentId || enabledRootIds.has(category.parentId)) &&
        category.enabled
    )
    .map((category) => ({
      ...category,
      pathName: `${category.parentId ? (rootNames.get(category.parentId) ?? '') : UNASSIGNED_ROOT_NAME} / ${category.name}`
    }))
    .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name));
  if (currentCategoryId) {
    const currentIndex = categories.findIndex((category) => category.id === current?.id);
    if (!current || !isChildCategory(current) || currentIndex < 0) {
      return { categories, categoryId: '', categoryIndex: -1 };
    }
    return {
      categories,
      categoryId: current.id,
      categoryIndex: currentIndex
    };
  }
  const preferredIndex = categories.findIndex((category) => category.id === preferredCategoryId);
  const categoryIndex = preferredCategoryId ? preferredIndex : categories.length ? 0 : -1;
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
