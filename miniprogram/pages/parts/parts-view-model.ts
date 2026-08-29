import type { CrudPermission, PartCategoryDto, PartDto, TrackingMode } from '../../models/core-api';

type WorkspaceRoles = Partial<Record<string, CrudPermission[]>>;

export interface CategoryOption {
  value: string;
  label: string;
}

export interface CategoryCard {
  id: string;
  title: string;
  subtitle: string;
  icon: string;
  value: string;
  metadata: Array<{ label: string; value: string }>;
  actions: Array<{ id: string; label: string }>;
  archived: boolean;
}

export interface PartCard {
  id: string;
  title: string;
  subtitle: string;
  image: string;
  icon: string;
  value: string;
  metadata: Array<{ label: string; value: string }>;
  actions: Array<{ id: string; label: string }>;
  archived: boolean;
}

export interface PartsWorkspaceState {
  keyword: string;
  selectedCategoryId: string;
  selectedCategoryLabel: string;
  categoryOptions: CategoryOption[];
  categoryCards: CategoryCard[];
  partCards: PartCard[];
  permissions: {
    canCreateCategory: boolean;
    canEditCategory: boolean;
    canCreatePart: boolean;
  };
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
  roles?: WorkspaceRoles;
}): PartsWorkspaceState {
  const keyword = input.keyword?.trim().toLowerCase() ?? '';
  const selectedCategoryId = input.selectedCategoryId ?? 'all';
  const roles = input.roles ?? {};
  const permissions = {
    canCreateCategory: (roles.partCategory ?? []).includes('add'),
    canEditCategory: (roles.partCategory ?? []).includes('change'),
    canCreatePart: (roles.part ?? []).includes('add')
  };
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
      title: item.ipn || item.name,
      subtitle: item.name + (item.revision ? ' · ' + item.revision : ''),
      image: item.imageFileId ?? '',
      icon: 'app',
      value: item.stock ? item.stock.value + ' ' + item.unit : '库存待加载',
      metadata: [
        { label: '单位', value: item.unit },
        { label: '追踪方式', value: TRACKING_LABELS[item.trackingMode] }
      ],
      actions: [{ id: 'open', label: '查看' }],
      archived: item.archivedAt !== undefined
    }));
  const categoryOptions: CategoryOption[] = [{ value: 'all', label: '全部分类' }];
  for (const category of input.categories) {
    categoryOptions.push({
      value: category.id,
      label: categoryPath(category.id, categoriesById).join(' / ')
    });
  }
  const categoryCards = input.categories
    .map((category) => ({
      id: category.id,
      title: category.name,
      subtitle: categoryPath(category.id, categoriesById).join(' / '),
      icon: 'folder-open',
      value: String(category.activePartCount),
      metadata: [{ label: '子分类', value: String(category.activeChildCount) }],
      actions: permissions.canEditCategory ? [{ id: 'edit', label: '编辑' }] : [],
      archived: category.archivedAt !== undefined
    }))
    .sort((left, right) => left.subtitle.localeCompare(right.subtitle, 'zh-Hans-CN'));
  const selectedCategoryLabel =
    categoryOptions.find((option) => option.value === selectedCategoryId)?.label ?? '全部分类';

  return {
    keyword,
    selectedCategoryId,
    selectedCategoryLabel,
    categoryOptions,
    categoryCards,
    partCards,
    permissions
  };
}
