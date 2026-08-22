import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const workspaceRoot = resolve(import.meta.dirname, '..');
const pageSource = readFileSync(
  resolve(workspaceRoot, 'miniprogram/pages/item-form/index.ts'),
  'utf8'
);
const pageTemplate = readFileSync(
  resolve(workspaceRoot, 'miniprogram/pages/item-form/index.wxml'),
  'utf8'
);

describe('物品表单分类页导航', () => {
  it('使用 switchTab 前往分类页且不依赖表单回流刷新', () => {
    expect(pageSource).toMatch(
      /wx\.switchTab\(\{\s*url: ['"]\/pages\/categories\/index['"]\s*\}\)/
    );
    expect(pageSource).not.toContain('needsCategoryRefresh');
    expect(pageSource).not.toMatch(
      /wx\.navigateTo\(\{\s*url: ['"]\/pages\/categories\/index['"]\s*\}\)/
    );
    expect(pageTemplate).toContain('当前表单将关闭');
  });
});
