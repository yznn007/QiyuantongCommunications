import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const workspaceRoot = resolve(import.meta.dirname, '..');
const appConfigPath = resolve(workspaceRoot, 'miniprogram/app.json');
const homePagePath = resolve(workspaceRoot, 'miniprogram/pages/index/index.ts');
const homeTemplatePath = resolve(workspaceRoot, 'miniprogram/pages/index/index.wxml');
const homeConfigPath = resolve(workspaceRoot, 'miniprogram/pages/index/index.json');
const config = JSON.parse(readFileSync(appConfigPath, 'utf8')) as {
  pages: string[];
  tabBar?: {
    list: Array<{ pagePath: string; text: string; iconPath: string; selectedIconPath: string }>;
  };
  window: { navigationBarTitleText: string };
};
const homePageSource = readFileSync(homePagePath, 'utf8');
const homeTemplateSource = readFileSync(homeTemplatePath, 'utf8');
const homeConfig = JSON.parse(readFileSync(homeConfigPath, 'utf8')) as {
  navigationBarTitleText: string;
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

  it('主页以启元通通讯为授权后的唯一应用标题，并通过 Tab 进入分类工作台', () => {
    expect(homeConfig.navigationBarTitleText).toBe('启元通通讯');
    expect(homeTemplateSource).toContain('<view class="masthead-title">启元通通讯</view>');
    expect(homeTemplateSource).not.toContain('物品管理');
    expect(
      homePageSource.match(/wx\.switchTab\(\{ url: '\/pages\/categories\/index' \}\)/g)
    ).toHaveLength(2);
    expect(homePageSource).not.toContain("wx.navigateTo({ url: '/pages/categories/index' })");
    expect(homePageSource).not.toContain("wx.navigateTo({ url: '/pages/items/index' })");
  });
});
