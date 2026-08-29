import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
const pagesRoot = resolve(root, 'miniprogram/pages');
const pageNames = readdirSync(pagesRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
const appearanceRoots = [...pageNames.map((pageName) => resolve(pagesRoot, pageName))];

describe('全局外观与尺寸约束', () => {
  it('每个页面都绑定本地外观变量并在控制器中同步', () => {
    for (const directory of appearanceRoots) {
      const template = readFileSync(resolve(directory, 'index.wxml'), 'utf8');
      const source = readFileSync(resolve(directory, 'index.ts'), 'utf8');
      expect(template, directory).toContain('style="{{appearanceStyle}}');
      expect(source, directory).toContain('syncAppearance');
    }
  });

  it('页面容器不固定为白底，深色模式统一消费语义表面色', () => {
    for (const directory of appearanceRoots) {
      const style = readFileSync(resolve(directory, 'index.wxss'), 'utf8');
      expect(style, directory).not.toMatch(/background:\s*#(?:fff|ffffff);/i);
    }
  });

  it('主题输出包含页面、文字、控件与强调数字的密度变量', () => {
    const source = readFileSync(resolve(root, 'miniprogram/utils/appearance.ts'), 'utf8');
    for (const variable of [
      '--qyt-page-padding',
      '--qyt-card-padding',
      '--qyt-card-radius',
      '--qyt-title-size',
      '--qyt-section-size',
      '--qyt-body-size',
      '--qyt-small-size',
      '--qyt-control-height',
      '--qyt-number-lg',
      '--qyt-number-xl'
    ]) {
      expect(source).toContain(variable);
    }
  });

  it('移动端底部导航跟随主题变量并保持全宽单层', () => {
    const style = readFileSync(resolve(root, 'miniprogram/custom-tab-bar/index.wxss'), 'utf8');
    expect(style).toContain('--td-tab-bar-bg-color: var(--qyt-surface)');
    expect(style).toContain('--td-tab-bar-active-color: var(--qyt-brand)');
    expect(style).toMatch(/\.mobile-tab-shell[\s\S]*left:\s*0/);
    expect(style).toMatch(/\.mobile-tab-shell[\s\S]*right:\s*0/);
    expect(style).toMatch(/\.mobile-tab-shell[\s\S]*background:\s*var\(--qyt-surface\)/);
  });

  it('物料工作区的顶部 Tab、搜索与分类筛选跟随主题变量', () => {
    const template = readFileSync(resolve(root, 'miniprogram/pages/parts/index.wxml'), 'utf8');
    const config = readFileSync(resolve(root, 'miniprogram/pages/parts/index.json'), 'utf8');
    const style = readFileSync(resolve(root, 'miniprogram/pages/parts/index.wxss'), 'utf8');
    expect(template).toContain('<t-search');
    expect(template).toContain('<t-button');
    expect(template).toContain('<t-tabs');
    expect(template).toContain('<t-dropdown-menu');
    expect(config).toContain('tdesign-miniprogram/search/search');
    expect(config).toContain('tdesign-miniprogram/button/button');
    expect(config).toContain('tdesign-miniprogram/tabs/tabs');
    expect(config).toContain('tdesign-miniprogram/dropdown-menu/dropdown-menu');
    expect(style).toContain('--td-tab-nav-bg-color: var(--qyt-brand)');
    expect(style).toContain('--td-dropdown-menu-bg-color: var(--qyt-surface)');
    expect(style).not.toContain('.category-chip');
    expect(style).not.toMatch(/\.search-input[\s\S]*background:\s*#/);
  });
});
