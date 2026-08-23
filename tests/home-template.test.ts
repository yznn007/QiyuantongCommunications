import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const pageDirectory = resolve(import.meta.dirname, '../miniprogram/pages/index');
const template = readFileSync(resolve(pageDirectory, 'index.wxml'), 'utf8');
const style = readFileSync(resolve(pageDirectory, 'index.wxss'), 'utf8');

describe('紧凑主页品牌区', () => {
  it('品牌条包含动态安全区且不重复应用名称', () => {
    expect(template).toContain('class="masthead compact-masthead"');
    expect(template).toContain('padding-top: {{topInsetPx}}px');
    expect(template.match(/class="masthead-title"/g)).toHaveLength(1);
  });

  it('压缩品牌区并只保留常用操作中的一个扫码入口', () => {
    expect(style).toMatch(/\.compact-masthead\s*\{[^}]*min-height:\s*168rpx/s);
    expect(style).toMatch(/\.masthead-logo\s*\{[^}]*width:\s*72rpx/s);
    expect(template).not.toContain('class="scan-button"');
    expect(style).not.toContain('.scan-button');
    expect(template.match(/bind:tap="scan"/g)).toHaveLength(1);
  });
});
