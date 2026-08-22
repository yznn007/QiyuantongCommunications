import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const workspaceRoot = resolve(import.meta.dirname, '..');
const appConfigPath = resolve(workspaceRoot, 'miniprogram/app.json');
const config = JSON.parse(readFileSync(appConfigPath, 'utf8')) as {
  pages: string[];
  tabBar?: {
    list: Array<{ pagePath: string; text: string; iconPath: string; selectedIconPath: string }>;
  };
  window: { navigationBarTitleText: string };
};

describe('原生底部导航', () => {
  it('注册主页、分类和我的三个带本地图标的 Tab', () => {
    expect(config.pages).toContain('pages/profile/index');
    expect(config.tabBar?.list.map((item) => item.pagePath)).toEqual([
      'pages/index/index',
      'pages/categories/index',
      'pages/profile/index'
    ]);
    expect(config.tabBar?.list.map((item) => item.text)).toEqual(['主页', '分类', '我的']);

    const iconPaths = config.tabBar?.list.flatMap((item) => [item.iconPath, item.selectedIconPath]);
    expect(iconPaths).toHaveLength(6);
    for (const iconPath of iconPaths ?? []) {
      expect(existsSync(resolve(workspaceRoot, 'miniprogram', iconPath))).toBe(true);
    }
  });

  it('使用启元通通讯作为全局顶部标题', () => {
    expect(config.window.navigationBarTitleText).toBe('启元通通讯');
  });
});
