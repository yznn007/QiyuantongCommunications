import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const directory = resolve(import.meta.dirname, '../miniprogram/pages/item-detail');
const template = readFileSync(resolve(directory, 'index.wxml'), 'utf8');
const source = readFileSync(resolve(directory, 'index.ts'), 'utf8');
const stockDirectory = resolve(import.meta.dirname, '../miniprogram/pages/stock');
const stockTemplate = readFileSync(resolve(stockDirectory, 'index.wxml'), 'utf8');
const stockSource = readFileSync(resolve(stockDirectory, 'index.ts'), 'utf8');
const config = JSON.parse(readFileSync(resolve(directory, 'index.json'), 'utf8')) as {
  usingComponents: Record<string, string>;
};

describe('物品详情布局', () => {
  it('按图片、名称、数量、简介和识别信息排序', () => {
    const image = template.indexOf('class="detail-visual"');
    const name = template.indexOf('class="detail-name"');
    const quantity = template.indexOf('class="quantity-panel"');
    const identification = template.indexOf('识别信息');
    const intro = template.indexOf('物品简介');
    expect(image).toBeGreaterThan(-1);
    expect(image).toBeLessThan(name);
    expect(name).toBeLessThan(quantity);
    expect(quantity).toBeLessThan(intro);
    expect(intro).toBeLessThan(identification);
  });

  it('数量卡展示当前库存，并使用一致的 TDesign 入库与出库按钮', () => {
    expect(config.usingComponents).not.toHaveProperty('t-stepper');
    expect(template).not.toContain('<t-stepper');
    expect(template).toContain('{{detail.item.quantity}}');
    expect(template).toContain('{{detail.item.unit}}');
    expect(template).toContain('data-type="inbound"');
    expect(template).toContain('data-type="outbound"');
    expect(template.match(/bind:tap="openStock"/g)).toHaveLength(2);
    expect(template).toContain('variant="outline"');
    expect(template).toContain('theme="danger"');
    expect(template).not.toContain('data-type="adjustment" bind:tap="stock"');
    expect(template).not.toContain('trackingMode');
    expect(template).not.toContain('管理模式');
    expect(source).not.toContain("'stock.quantity'");
    expect(source).not.toContain('createRequestId()');
    expect(source).toContain('/pages/stock/index?itemId=');
  });

  it('无图片时使用物品选择的 TDesign 图标', () => {
    expect(template).toContain('name="{{detail.item.iconName || \'layers\'}}"');
  });

  it('档案编辑与停用操作使用一致的描边按钮', () => {
    const manageRow = template.match(/<view class="manage-row">[\s\S]*?<\/view>/)?.[0] ?? '';
    expect(manageRow.match(/variant="outline"/g)).toHaveLength(2);
    expect(manageRow).not.toContain('variant="text"');
    expect(manageRow).toContain("theme=\"{{detail.item.enabled ? 'danger' : 'primary'}}\"");
  });

  it('不再内置生成或展示内部二维码，识别信息仅保留编号与条码', () => {
    expect(config.usingComponents).not.toHaveProperty('qyt-scroll-safe-qrcode');
    expect(template).not.toContain('<qyt-scroll-safe-qrcode');
    expect(template).not.toContain('showItemQr');
    expect(template).not.toContain('showInstanceQr');
    expect(template).not.toContain('name="qrcode"');
    expect(source).not.toContain('qyt:v1:');
  });

  it('详情与库存操作不再包含单件管理入口', () => {
    expect(template).not.toContain('单件');
    expect(source).not.toContain('Device');
    expect(source).not.toContain('instances');
    expect(stockSource).not.toContain('Device');
    expect(stockSource).not.toContain("'devices.");
    expect(stockTemplate).not.toContain('单件');
  });
});
