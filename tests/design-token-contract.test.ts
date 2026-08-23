import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
const pagesRoot = resolve(root, 'miniprogram/pages');
const pageNames = readdirSync(pagesRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

describe('全局外观与尺寸约束', () => {
  it('每个页面都绑定本地外观变量并在控制器中同步', () => {
    for (const pageName of pageNames) {
      const template = readFileSync(resolve(pagesRoot, pageName, 'index.wxml'), 'utf8');
      const source = readFileSync(resolve(pagesRoot, pageName, 'index.ts'), 'utf8');
      expect(template, pageName).toContain('style="{{appearanceStyle}}');
      expect(source, pageName).toContain('syncAppearance');
    }
  });

  it('页面容器不固定为白底，深色模式统一消费语义表面色', () => {
    for (const pageName of pageNames) {
      const style = readFileSync(resolve(pagesRoot, pageName, 'index.wxss'), 'utf8');
      expect(style, pageName).not.toMatch(/background:\s*#(?:fff|ffffff);/i);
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

  it('悬浮胶囊导航跟随主题变量且外壳保持透明单层', () => {
    const style = readFileSync(resolve(root, 'miniprogram/custom-tab-bar/index.wxss'), 'utf8');
    expect(style).toContain('--td-tab-bar-bg-color: var(--qyt-surface)');
    expect(style).toContain('--td-tab-bar-active-color: var(--qyt-brand)');
    expect(style).toMatch(/\.floating-tab-shell[\s\S]*background:\s*transparent/);
  });
});
