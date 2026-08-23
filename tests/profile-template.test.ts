import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const template = readFileSync(
  resolve(import.meta.dirname, '../miniprogram/pages/profile/index.wxml'),
  'utf8'
);
const source = readFileSync(
  resolve(import.meta.dirname, '../miniprogram/pages/profile/index.ts'),
  'utf8'
);
const config = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../miniprogram/pages/profile/index.json'), 'utf8')
) as { usingComponents?: Record<string, string> };

describe('个人中心界面契约', () => {
  it('使用 TDesign 身份与管理入口组件，不再内嵌停用内容长列表', () => {
    expect(config.usingComponents).toMatchObject({
      't-avatar': 'tdesign-miniprogram/avatar/avatar',
      't-cell': 'tdesign-miniprogram/cell/cell',
      't-cell-group': 'tdesign-miniprogram/cell-group/cell-group',
      't-tag': 'tdesign-miniprogram/tag/tag'
    });
    expect(template).toContain('assets/QiyuantongCommunications.png');
    expect(template).toContain('管理员');
    expect(template).toContain('<view class="profile-section-label">管理</view>');
    expect(template).toContain('已停用内容');
    expect(template).not.toContain('restore-row');
    expect(template).not.toContain('恢复后会重新出现在可用范围内');
  });

  it('只保留停用内容管理和唯一设置入口', () => {
    expect(template).toContain('title="设置"');
    expect(template).toContain('bind:click="openSettings"');
    expect(template).not.toContain('title="外观设置"');
    expect(template).not.toContain('title="云环境"');
    expect(template).not.toContain('title="管理员授权"');
    expect(template).not.toContain('title="关于"');
    expect(template).not.toContain('title="开源许可证"');
    expect(template).not.toContain('title="源码仓库"');
    expect(source).toContain("url: '/pages/disabled-content/index'");
    expect(source).toContain("url: '/pages/settings/index'");
    expect(source).not.toContain("url: '/pages/appearance/index'");
    expect(source).not.toContain('copyRepositoryUrl');
  });
});
