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
  const categoryById = new Map(categories?.map((category) => [category.id, category]) ?? []);
  return {
    loadFailed: !accessResult.ok || !categoryResult.ok || !itemResult.ok,
    access: accessResult.ok ? accessResult.data : previous.access,
    disabledRoots:
      categories?.filter((category) => !category.parentId && !category.enabled) ??
      previous.disabledRoots,
    disabledChildren:
      categories?.filter(
        (category) =>
          Boolean(category.parentId) &&
          !category.enabled &&
          categoryById.get(category.parentId ?? '')?.enabled === true
      ) ?? previous.disabledChildren,
    disabledItems: itemResult.ok
      ? itemResult.data.filter((item) => !item.enabled)
      : previous.disabledItems
  };
}
