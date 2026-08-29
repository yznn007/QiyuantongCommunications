import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const template = readFileSync('miniprogram/pages/access/index.wxml', 'utf8');
const page = readFileSync('miniprogram/pages/access/index.ts', 'utf8');

describe('访问等待页 OpenID 展示', () => {
  it('只在需要时显示并支持复制当前 OpenID', () => {
    expect(template).toContain('accessState.showRawIdentity');
    expect(template).toContain('accessState.openid');
    expect(template).toContain('bindtap="copyOpenid"');
    expect(page).toContain('wx.setClipboardData');
  });
});
