import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const template = readFileSync(
  resolve(import.meta.dirname, '../miniprogram/pages/categories/index.wxml'),
  'utf8'
);

describe('分类工作台模板', () => {
  it('条件兜底分支与列表循环使用独立节点，保持 wx:else 紧邻 wx:if', () => {
    expect(template).not.toMatch(/<[^>]+\bwx:else\b[^>]+\bwx:for\b[^>]*>/);
    expect(template).not.toMatch(/<[^>]+\bwx:for\b[^>]+\bwx:else\b[^>]*>/);
  });
});
