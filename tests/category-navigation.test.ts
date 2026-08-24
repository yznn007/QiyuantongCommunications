import { describe, expect, it } from 'vitest';
import type { CategoryGroup } from '../miniprogram/utils/category-tree';
import {
  ADD_CHILD_CATEGORY_VALUE,
  ADD_ROOT_CATEGORY_VALUE,
  ALL_GROUP_VALUE,
  buildGroupTabs,
  resolveActiveGroupId,
  selectVisibleGroups
} from '../miniprogram/pages/categories/category-navigation';

const group = (id: string): CategoryGroup => ({ id, name: id, category: null, items: [] });

describe('分类锚点导航', () => {
  it('固定区分两级新增入口', () => {
    expect(ADD_ROOT_CATEGORY_VALUE).toBe('__add_root__');
    expect(ADD_CHILD_CATEGORY_VALUE).toBe('__add_child__');
  });

  it('全部标签位于最左侧，二级分类加号始终位于末尾', () => {
    expect(buildGroupTabs([group('child-a'), group('child-b')])).toEqual([
      { id: ALL_GROUP_VALUE, name: '全部' },
      { id: 'child-a', name: 'child-a' },
      { id: 'child-b', name: 'child-b' },
      { id: ADD_CHILD_CATEGORY_VALUE, name: '＋' }
    ]);
    expect(buildGroupTabs([])).toEqual([
      { id: ALL_GROUP_VALUE, name: '全部' },
      { id: ADD_CHILD_CATEGORY_VALUE, name: '＋' }
    ]);
  });

  it('保留有效二级选择，并默认回退到全部', () => {
    const groups = [group('__legacy__'), group('child-a')];
    expect(resolveActiveGroupId(groups, 'child-a')).toBe('child-a');
    expect(resolveActiveGroupId(groups, ALL_GROUP_VALUE)).toBe(ALL_GROUP_VALUE);
    expect(resolveActiveGroupId(groups, 'missing')).toBe(ALL_GROUP_VALUE);
    expect(resolveActiveGroupId([], 'child-a')).toBe(ALL_GROUP_VALUE);
  });

  it('全部展示全部二级分类，指定标签只展示对应分类', () => {
    const groups = [group('child-a'), group('child-b')];
    expect(selectVisibleGroups(groups, ALL_GROUP_VALUE)).toEqual(groups);
    expect(selectVisibleGroups(groups, 'child-b')).toEqual([group('child-b')]);
  });
});
