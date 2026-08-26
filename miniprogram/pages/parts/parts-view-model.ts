import type { PartCategoryDto, PartDto, TrackingMode } from '../../models/core-api';

export interface CategoryOption {
  id: string;
  label: string;
}

export interface PartCard {
  id: string;
  title: string;
  subtitle: string;
  metadata: Array<{ label: string; value: string }>;
  actions: Array<{ id: string; label: string }>;
  archived: boolean;
}

export interface PartsWorkspaceState {
  keyword: string;
  selectedCategoryId: string;
  categoryOptions: CategoryOption[];
  partCards: PartCard[];
}

const TRACKING_LABELS: Record<TrackingMode, string> = {
  none: '不追踪',
  batch: '批次追踪',
  serial: '序列号追踪'
};

function categoryPath(
  categoryId: string,
  categoriesById: Map<string, PartCategoryDto>,
  seen = new Set<string>()
): string[] {
  if (seen.has(categoryId)) return [];
  const category = categoriesById.get(categoryId);
  if (!category) return [];
  seen.add(categoryId);
  const parentPath = category.parentId ? categoryPath(category.parentId, categoriesById, seen) : [];
  return [...parentPath, category.name];
}

function descendantIds(categoryId: string, categories: PartCategoryDto[]): Set<string> {
  const childrenByParent = new Map<string, string[]>();
  for (const category of categories) {
    if (!category.parentId) continue;
    const children = childrenByParent.get(category.parentId) ?? [];
    children.push(category.id);
    childrenByParent.set(category.parentId, children);
  }

  const result = new Set<string>([categoryId]);
  const pending = [categoryId];
  while (pending.length > 0) {
    const current = pending.pop();
    if (!current) continue;
    const children = childrenByParent.get(current) ?? [];
    for (const child of children) {
      if (!result.has(child)) {
        result.add(child);
        pending.push(child);
      }
    }
  }
  return result;
}

export function createPartsWorkspaceState(input: {
  categories: PartCategoryDto[];
  parts: PartDto[];
  keyword?: string;
  selectedCategoryId?: string;
}): PartsWorkspaceState {
  const keyword = input.keyword?.trim().toLowerCase() ?? '';
  const selectedCategoryId = input.selectedCategoryId ?? 'all';
  const categoriesById = new Map(input.categories.map((category) => [category.id, category]));
  const allowedCategories =
    selectedCategoryId === 'all' ? undefined : descendantIds(selectedCategoryId, input.categories);
  const partCards = input.parts
    .filter(
      (item) => !allowedCategories || (item.categoryId && allowedCategories.has(item.categoryId))
    )
    .filter((item) => {
      if (!keyword) return true;
      return [item.name, item.ipn, item.description, item.internalCode, item.barcode ?? ''].some(
        (value) => value.toLowerCase().includes(keyword)
      );
    })
    .map((item) => ({
      id: item.id,
      title: item.name,
      subtitle: item.ipn + ' · ' + item.revision,
      metadata: [
        { label: '单位', value: item.unit },
        { label: '库存实体', value: String(item.activeStockItemCount) },
        { label: '追踪方式', value: TRACKING_LABELS[item.trackingMode] }
      ],
      actions: [{ id: 'open', label: '查看' }],
      archived: item.archivedAt !== undefined
    }));
  const categoryOptions: CategoryOption[] = [{ id: 'all', label: '全部分类' }];
  for (const category of input.categories) {
    categoryOptions.push({
      id: category.id,
      label: categoryPath(category.id, categoriesById).join(' / ')
    });
  }

  return { keyword, selectedCategoryId, categoryOptions, partCards };
}
