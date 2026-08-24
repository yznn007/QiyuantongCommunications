import type { CategoryGroup } from '../../utils/category-tree';

export const ALL_GROUP_VALUE = '__all__';
export const ADD_ROOT_CATEGORY_VALUE = '__add_root__';
export const ADD_CHILD_CATEGORY_VALUE = '__add_child__';

export interface GroupTab {
  id: string;
  name: string;
}

export function buildGroupTabs(groups: readonly CategoryGroup[]): GroupTab[] {
  return [
    { id: ALL_GROUP_VALUE, name: '全部' },
    ...groups.map((group) => ({ id: group.id, name: group.name })),
    { id: ADD_CHILD_CATEGORY_VALUE, name: '＋' }
  ];
}

export function resolveActiveGroupId(
  groups: readonly CategoryGroup[],
  preferredId: string
): string {
  if (preferredId === ALL_GROUP_VALUE || groups.some((group) => group.id === preferredId)) {
    return preferredId;
  }
  return ALL_GROUP_VALUE;
}

export function selectVisibleGroups(
  groups: readonly CategoryGroup[],
  activeGroupId: string
): CategoryGroup[] {
  if (activeGroupId === ALL_GROUP_VALUE) return [...groups];
  return groups.filter((group) => group.id === activeGroupId);
}
