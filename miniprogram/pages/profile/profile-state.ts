import type { ApiResult, BootstrapData, Category, Item } from '../../models/api';

export interface ProfileLoadState {
  access: BootstrapData | null;
  disabledRoots: Category[];
  disabledChildren: Category[];
  disabledItems: Item[];
}

export interface ProfileLoadResult extends ProfileLoadState {
  loadFailed: boolean;
}

export function buildProfileLoadState(
  previous: ProfileLoadState,
  accessResult: ApiResult<BootstrapData>,
  categoryResult: ApiResult<Category[]>,
  itemResult: ApiResult<Item[]>
): ProfileLoadResult {
  if (!accessResult.ok || !categoryResult.ok || !itemResult.ok) {
    return { ...previous, loadFailed: true };
  }

  const categoryById = new Map(categoryResult.data.map((category) => [category.id, category]));
  return {
    loadFailed: false,
    access: accessResult.data,
    disabledRoots: categoryResult.data.filter(
      (category) => !category.parentId && !category.enabled
    ),
    disabledChildren: categoryResult.data.filter(
      (category) =>
        Boolean(category.parentId) &&
        !category.enabled &&
        categoryById.get(category.parentId ?? '')?.enabled === true
    ),
    disabledItems: itemResult.data.filter((item) => !item.enabled)
  };
}
