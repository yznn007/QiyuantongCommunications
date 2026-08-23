import { describe, expect, it } from 'vitest';
import type { CategoryGroup } from '../miniprogram/utils/category-tree';
import {
  ADD_CHILD_CATEGORY_VALUE,
  ADD_ROOT_CATEGORY_VALUE,
  buildGroupTabs,
  findActiveGroupId,
  groupAnchorId,
  resolveActiveGroupId,
  type GroupOffset
} from '../miniprogram/pages/categories/category-navigation';

const group = (id: string): CategoryGroup => ({ id, name: id, category: null, items: [] });

describe('分类锚点导航', () => {
  it('固定区分两级新增入口', () => {
    expect(ADD_ROOT_CATEGORY_VALUE).toBe('__add_root__');
    expect(ADD_CHILD_CATEGORY_VALUE).toBe('__add_child__');
  });

  it('二级分类加号始终位于完整 TabPanel 数据末尾', () => {
    expect(buildGroupTabs([group('child-a'), group('child-b')])).toEqual([
      { id: 'child-a', name: 'child-a' },
      { id: 'child-b', name: 'child-b' },
      { id: ADD_CHILD_CATEGORY_VALUE, name: '＋' }
    ]);
    expect(buildGroupTabs([])).toEqual([{ id: ADD_CHILD_CATEGORY_VALUE, name: '＋' }]);
  });

  it('保留有效二级选择并回退首组', () => {
    const groups = [group('__legacy__'), group('child-a')];
    expect(resolveActiveGroupId(groups, 'child-a')).toBe('child-a');
    expect(resolveActiveGroupId(groups, 'missing')).toBe('__legacy__');
    expect(resolveActiveGroupId([], 'child-a')).toBe('');
  });

  it('生成锚点并按滚动阈值反选分组', () => {
    const offsets: GroupOffset[] = [
      { id: 'child-a', top: 0 },
      { id: 'child-b', top: 260 }
    ];
    expect(groupAnchorId('child-a')).toBe('category-group-child-a');
    expect(findActiveGroupId(offsets, 250, 16)).toBe('child-b');
    expect(findActiveGroupId([], 250, 16)).toBe('');
  });
});
