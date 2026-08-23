import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const template = readFileSync(
  resolve(import.meta.dirname, '../miniprogram/pages/appearance/index.wxml'),
  'utf8'
);
const source = readFileSync(
  resolve(import.meta.dirname, '../miniprogram/pages/appearance/index.ts'),
  'utf8'
);
const config = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../miniprogram/pages/appearance/index.json'), 'utf8')
) as { usingComponents?: Record<string, string> };

describe('外观设置页', () => {
  it('使用 TDesign 颜色选择、单选与确认组件', () => {
    expect(config.usingComponents).toMatchObject({
      't-color-picker': 'tdesign-miniprogram/color-picker/color-picker',
      't-radio-group': 'tdesign-miniprogram/radio-group/radio-group',
      't-dialog': 'tdesign-miniprogram/dialog/dialog'
    });
    expect(template).toContain('主题颜色');
    expect(template).toContain('浅色');
    expect(template).toContain('深色');
    expect(template).toContain('紧凑');
    expect(template).toContain('标准');
    expect(template).toContain('大号');
  });

  it('设置只写入本地外观存储并支持恢复默认', () => {
    expect(source).toContain('writeAppearance');
    expect(source).toContain('DEFAULT_APPEARANCE');
    expect(source).not.toContain('callApi');
  });

  it('颜色变化时持续预览，由完成按钮主动关闭选择器', () => {
    const colorHandler = source.slice(
      source.indexOf('onColorChange('),
      source.indexOf('onModeChange(')
    );
    expect(colorHandler).toContain('updateAppearance');
    expect(colorHandler).not.toContain('colorPickerVisible: false');
    expect(template).toContain('slot="footer"');
    expect(template).toContain('bind:tap="closeColorPicker">完成');
  });
});
