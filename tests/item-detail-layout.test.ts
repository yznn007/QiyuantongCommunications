import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const directory = resolve(import.meta.dirname, '../miniprogram/pages/item-detail');
const template = readFileSync(resolve(directory, 'index.wxml'), 'utf8');
const source = readFileSync(resolve(directory, 'index.ts'), 'utf8');
const config = JSON.parse(readFileSync(resolve(directory, 'index.json'), 'utf8')) as {
  usingComponents: Record<string, string>;
};

describe('物品详情布局', () => {
  it('按图片、名称、数量、识别信息和简介排序', () => {
    const image = template.indexOf('class="detail-visual"');
    const name = template.indexOf('class="detail-name"');
    const quantity = template.indexOf('class="quantity-panel"');
    const identification = template.indexOf('识别信息');
    const intro = template.indexOf('物品简介');
    expect(image).toBeGreaterThan(-1);
    expect(image).toBeLessThan(name);
    expect(name).toBeLessThan(quantity);
    expect(quantity).toBeLessThan(identification);
    expect(identification).toBeLessThan(intro);
  });

  it('数量型物品使用可输入的大号 TDesign Stepper 替换旧操作按钮', () => {
    expect(config.usingComponents).toMatchObject({
      't-stepper': 'tdesign-miniprogram/stepper/stepper'
    });
    expect(template).toContain('<t-stepper');
    expect(template).toContain('size="large"');
    expect(template).toContain('theme="filled"');
    expect(template).toContain('bind:focus="onQuantityFocus"');
    expect(template).toContain('bind:blur="onQuantityBlur"');
    expect(template).not.toContain('data-type="inbound" bind:tap="stock"');
    expect(template).not.toContain('data-type="outbound" bind:tap="stock"');
    expect(template).not.toContain('data-type="adjustment" bind:tap="stock"');
    expect(source).toContain("'stock.quantity'");
    expect(source).toContain('createRequestId()');
  });

  it('无图片时使用物品选择的 TDesign 图标', () => {
    expect(template).toContain('name="{{detail.item.iconName || \'layers\'}}"');
  });
});
