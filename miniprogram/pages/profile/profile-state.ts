import type { ApiResult, BootstrapData, Category, Item } from '../../models/api';
import { isChildCategory, isRootCategory } from '../../utils/category-level';

export interface ProfileLoadState {
  access: BootstrapData | null;
  disabledRoots: Category[];
  disabledChildren: Category[];
  disabledItems: Item[];
}

export interface ProfileLoadResult extends ProfileLoadState {
  loadFailed: boolean;
}

export function splitDisabledContent(
  categories: Category[],
  items: Item[]
): Omit<ProfileLoadState, 'access'> {
  return {
    disabledRoots: categories.filter((category) => isRootCategory(category) && !category.enabled),
    disabledChildren: categories.filter(
      (category) => isChildCategory(category) && !category.enabled
    ),
    disabledItems: items.filter((item) => !item.enabled)
  };
}

export function isCurrentProfileLoad(requestEpoch: number, latestEpoch: number): boolean {
  return requestEpoch === latestEpoch;
}

export function buildProfileLoadState(
  previous: ProfileLoadState,
  accessResult: ApiResult<BootstrapData>,
  categoryResult: ApiResult<Category[]>,
  itemResult: ApiResult<Item[]>
): ProfileLoadResult {
  const categories = categoryResult.ok ? categoryResult.data : null;
  const disabled = categories
    ? splitDisabledContent(categories, itemResult.ok ? itemResult.data : previous.disabledItems)
    : null;
  return {
    loadFailed: !accessResult.ok || !categoryResult.ok || !itemResult.ok,
    access: accessResult.ok ? accessResult.data : previous.access,
    disabledRoots: disabled?.disabledRoots ?? previous.disabledRoots,
    disabledChildren: disabled?.disabledChildren ?? previous.disabledChildren,
    disabledItems: itemResult.ok
      ? itemResult.data.filter((item) => !item.enabled)
      : previous.disabledItems
  };
}
