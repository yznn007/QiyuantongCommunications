import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
const miniprogramRoot = resolve(root, 'miniprogram');
const appConfig = JSON.parse(readFileSync(resolve(miniprogramRoot, 'app.json'), 'utf8')) as {
  pages: string[];
  tabBar?: {
    custom?: boolean;
    list?: Array<{ pagePath: string; text: string }>;
  };
};

const EXPECTED_PAGES = [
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

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(json|ts|wxml|wxss)$/.test(entry.name) ? [path] : [];
  });
}

describe('核心库存前端切换', () => {
  it('app.json 只注册新页面树', () => {
    expect(appConfig.pages).toEqual(EXPECTED_PAGES);
    for (const page of EXPECTED_PAGES) {
      expect(existsSync(resolve(miniprogramRoot, page + '.json'))).toBe(true);
    }
  });

  it('源码不再依赖旧页面、旧 DTO、旧备份和 CSV 运行时', () => {
    const source = sourceFiles(miniprogramRoot)
      .filter((path) => !path.includes('/node_modules/'))
      .map((path) => readFileSync(path, 'utf8'))
      .join('\n');
    expect(source).not.toContain('pages/categories');
    expect(source).not.toContain('pages/items');
    expect(source).not.toContain('models/api');
    expect(source).not.toContain('stock-csv');
    expect(source).not.toContain('backup.');
    expect(existsSync(resolve(miniprogramRoot, 'models/api.ts'))).toBe(false);
    expect(existsSync(resolve(miniprogramRoot, 'utils/stock-csv.ts'))).toBe(false);
  });

  it('保留三项 TabBar 和中央扫码入口', () => {
    expect(appConfig.tabBar?.custom).toBe(true);
    expect(appConfig.tabBar?.list?.map(({ pagePath, text }) => ({ pagePath, text }))).toEqual([
      { pagePath: 'pages/stock/index', text: '库存' },
      { pagePath: 'pages/parts/index', text: '物料' },
      { pagePath: 'pages/profile/index', text: '我的' }
    ]);
    const tabBar = readFileSync(resolve(miniprogramRoot, 'custom-tab-bar/index.wxml'), 'utf8');
    const tabBarSource = readFileSync(resolve(miniprogramRoot, 'custom-tab-bar/index.ts'), 'utf8');
    expect(tabBar).toContain('bindchange="onChange"');
    expect(tabBarSource).toContain("label: '扫码'");
    expect(tabBarSource).toContain('/pages/scan/index');
  });

  it('启动时由 bootstrap 决定访问分流', () => {
    const appSource = readFileSync(resolve(miniprogramRoot, 'app.ts'), 'utf8');
    const navigationSource = readFileSync(
      resolve(miniprogramRoot, 'state/session-navigation.ts'),
      'utf8'
    );
    expect(appSource).toContain('bootstrap');
    expect(appSource).toContain('navigationForSession');
    expect(navigationSource).toContain('/pages/access/index');
    expect(navigationSource).toContain('/pages/stock/index');
  });
});
