import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
const template = readFileSync(resolve(root, 'miniprogram/pages/categories/index.wxml'), 'utf8');
const source = readFileSync(resolve(root, 'miniprogram/pages/categories/index.ts'), 'utf8');
const config = JSON.parse(
  readFileSync(resolve(root, 'miniprogram/pages/categories/index.json'), 'utf8')
) as { usingComponents: Record<string, string> };
const appConfig = JSON.parse(readFileSync(resolve(root, 'miniprogram/app.json'), 'utf8')) as {
  pages: string[];
  tabBar: { list: Array<{ pagePath: string; text: string }> };
};

describe('分类页原地统一批量操作', () => {
  it('不使用业务 Popup 或独立批量页面', () => {
    expect(template).not.toContain('<qyt-batch-operations');
    expect(template).not.toContain('batchOperationsVisible');
    expect(config.usingComponents).not.toHaveProperty('qyt-batch-operations');
    expect(appConfig.pages).not.toContain('pages/batch-stock/index');
    expect(appConfig.tabBar.list.map(({ pagePath, text }) => ({ pagePath, text }))).toEqual([
      { pagePath: 'pages/index/index', text: '主页' },
      { pagePath: 'pages/categories/index', text: '分类' },
      { pagePath: 'pages/profile/index', text: '我的' }
    ]);
  });

  it('在现有分类工作台直接进入物品或分类批量模式', () => {
    expect(template).toContain('bind:tap="exitBatchMode"');
    expect(template).toContain('data-action="batch-items"');
    expect(template).toContain('data-action="batch-categories"');
    expect(template).not.toContain('value="items" label="物品"');
    expect(template).not.toContain('value="categories" label="二级"');
    expect(template).not.toContain('class="inline-batch-status"');
    expect(template).not.toContain('class="batch-selection-toolbar"');
    expect(template).toContain('<t-checkbox');
    expect(template).toContain('<t-stepper');
    expect(template.match(/bind:tap="submitStockBatchByType"/g)).toHaveLength(2);
    expect(template).toContain('bind:tap="openTargetPicker"');
    expect(template).toContain('bind:tap="openDetachDialog"');
    expect(template).toContain('bind:tap="openBatchCategoryDeleteDialog"');
  });

  it('注册所需 TDesign 原生组件并复用现有批量 API', () => {
    expect(config.usingComponents).toMatchObject({
      't-checkbox': 'tdesign-miniprogram/checkbox/checkbox',
      't-stepper': 'tdesign-miniprogram/stepper/stepper',
      't-picker': 'tdesign-miniprogram/picker/picker'
    });
    expect(source).toContain("'stock.batchQuantity'");
    expect(source).toContain("'categories.reparentMany'");
    expect(source).toContain("'categories.deleteMany'");
    expect(source).not.toContain("wx.navigateTo({ url: '/pages/batch-stock/index' });");
  });
});
