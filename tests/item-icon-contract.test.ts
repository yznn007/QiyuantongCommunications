import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ITEM_ICON_NAME,
  ITEM_ICON_GROUPS,
  ITEM_ICON_OPTIONS
} from '../miniprogram/config/item-icons';
import { ITEM_ICON_NAMES } from '../cloudfunctions/inventory-api/src/domain/item-icons';

const workspaceRoot = resolve(import.meta.dirname, '..');

describe('物品图标契约', () => {
  it('提供五组不少于 50 个不重复图标', () => {
    expect(ITEM_ICON_GROUPS.map((group) => group.label)).toEqual([
      '常用',
      '数码',
      '办公',
      '仓储',
      '生活'
    ]);
    expect(ITEM_ICON_OPTIONS.length).toBeGreaterThanOrEqual(50);
    expect(new Set(ITEM_ICON_OPTIONS.map((option) => option.name)).size).toBe(
      ITEM_ICON_OPTIONS.length
    );
    expect(ITEM_ICON_OPTIONS.some((option) => option.name === DEFAULT_ITEM_ICON_NAME)).toBe(true);
  });

  it('前端选项与云函数白名单完全一致', () => {
    expect(ITEM_ICON_OPTIONS.map((option) => option.name)).toEqual([...ITEM_ICON_NAMES]);
  });

  it('所有图标名都存在于当前 TDesign 版本', () => {
    const iconStyles = readFileSync(
      resolve(workspaceRoot, 'node_modules/tdesign-miniprogram/miniprogram_dist/icon/icon.wxss'),
      'utf8'
    );
    const availableNames = new Set(
      [...iconStyles.matchAll(/\.t-icon-([^:,{\s]+):before/g)].map((match) => match[1])
    );

    for (const option of ITEM_ICON_OPTIONS) {
      expect(availableNames.has(option.name), `TDesign 缺少图标 ${option.name}`).toBe(true);
    }
  });
});
