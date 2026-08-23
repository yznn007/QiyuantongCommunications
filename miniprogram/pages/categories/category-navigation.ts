import type { CategoryGroup } from '../../utils/category-tree';

export const ADD_ROOT_CATEGORY_VALUE = '__add_root__';
export const ADD_CHILD_CATEGORY_VALUE = '__add_child__';

export interface GroupOffset {
  id: string;
  top: number;
}

export function resolveActiveGroupId(
  groups: readonly CategoryGroup[],
  preferredId: string
): string {
  return groups.some((group) => group.id === preferredId) ? preferredId : (groups[0]?.id ?? '');
}

export function groupAnchorId(groupId: string): string {
  return `category-group-${groupId}`;
}

export function findActiveGroupId(
  offsets: readonly GroupOffset[],
  scrollTop: number,
  threshold = 16
): string {
  let activeId = offsets[0]?.id ?? '';
  for (const offset of offsets) {
    if (offset.top > scrollTop + threshold) break;
    activeId = offset.id;
  }
  return activeId;
}
