import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../miniprogram/pages');
const formTemplate = readFileSync(resolve(root, 'item-form/index.wxml'), 'utf8');
const formSource = readFileSync(resolve(root, 'item-form/index.ts'), 'utf8');
const categoryTemplate = readFileSync(resolve(root, 'categories/index.wxml'), 'utf8');
const stockTemplate = readFileSync(resolve(root, 'stock/index.wxml'), 'utf8');
const homeTemplate = readFileSync(resolve(root, 'index/index.wxml'), 'utf8');

describe('统一库存界面', () => {
  it('新建和编辑物品不再要求选择库存管理方式', () => {
    expect(formTemplate).not.toContain('库存管理方式');
    expect(formTemplate).not.toContain('<t-radio');
    expect(formSource).not.toContain('trackingMode');
  });

  it('分类列表和库存操作只显示统一的物品数量', () => {
    expect(categoryTemplate).not.toContain('trackingMode');
    expect(categoryTemplate).not.toContain('inStockCount}} 台在库');
    expect(stockTemplate).not.toContain('trackingMode');
    expect(stockTemplate).toContain('当前库存 {{detail.item.quantity}}{{detail.item.unit}}');
  });

  it('所有物品都只显示统一数量库存', () => {
    expect(stockTemplate).not.toContain('单件');
    expect(homeTemplate).toContain('库存总数');
    expect(homeTemplate).toContain('有库存');
    expect(homeTemplate).not.toContain('已建单件');
  });
});
