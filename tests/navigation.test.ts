import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TAB_ITEMS } from '../miniprogram/utils/tab-bar';
import { routes } from '../miniprogram/utils/routes';
import { routeForScanResult } from '../miniprogram/utils/scan';

const root = resolve(import.meta.dirname, '..');
const appConfig = JSON.parse(readFileSync(resolve(root, 'miniprogram/app.json'), 'utf8')) as {
  pages: string[];
  tabBar?: { custom?: boolean; list: Array<{ pagePath: string; text: string }> };
};

const NEW_PAGES = [
  'pages/access/index',
  'pages/stock/index',
  'pages/stock-location/index',
  'pages/stock-item/index',
  'pages/stock-command/index',
  'pages/stocktake/index',
  'pages/parts/index',
  'pages/part/index',
  'pages/part-editor/index',
  'pages/part-category-editor/index',
  'pages/scan/index',
  'pages/profile/index',
  'pages/admin/index',
  'pages/admin-groups/index',
  'pages/admin-invites/index',
  'pages/admin-stock-statuses/index',
  'pages/admin-parameters/index'
];

describe('核心导航基座', () => {
  it('TabBar 固定为库存、物料和我的三项', () => {
    expect(TAB_ITEMS.map((item) => item.value)).toEqual([
      '/pages/stock/index',
      '/pages/parts/index',
      '/pages/profile/index'
    ]);
    expect(TAB_ITEMS.map((item) => item.label)).toEqual(['库存', '物料', '我的']);
    expect(appConfig.tabBar?.custom).toBe(true);
    expect(appConfig.tabBar?.list.map((item) => item.pagePath)).toEqual([
      'pages/stock/index',
      'pages/parts/index',
      'pages/profile/index'
    ]);
    expect(appConfig.tabBar?.list.map((item) => item.text)).toEqual(['库存', '物料', '我的']);
    expect(readFileSync(resolve(root, 'miniprogram/custom-tab-bar/index.wxml'), 'utf8')).toContain(
      'bindchange="onChange"'
    );
    expect(readFileSync(resolve(root, 'miniprogram/custom-tab-bar/index.ts'), 'utf8')).toContain(
      "label: '扫码'"
    );
  });

  it('只注册核心库存新页面树', () => {
    expect(appConfig.pages).toEqual(NEW_PAGES);
  });

  it('生成实体详情路径', () => {
    expect(routes.part('p1')).toBe('/pages/part/index?id=p1');
    expect(routes.stockItem('s/1')).toBe('/pages/stock-item/index?id=s%2F1');
    expect(routes.stockLocation('l1')).toBe('/pages/stock-location/index?id=l1');
    expect(routes.partCategoryEditor('c1', { parentId: 'p1' })).toBe(
      '/pages/part-category-editor/index?id=c1&parentId=p1'
    );
  });

  it('扫码结果只跳转库存实体或物料详情', () => {
    expect(routeForScanResult({ kind: 'stockItem', id: 'stock-1' })).toBe(
      '/pages/stock-item/index?id=stock-1'
    );
    expect(routeForScanResult({ kind: 'part', id: 'part-1' })).toBe('/pages/part/index?id=part-1');
  });
});
