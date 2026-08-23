import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
const settingsTemplate = readFileSync(
  resolve(root, 'miniprogram/pages/settings/index.wxml'),
  'utf8'
);
const settingsSource = readFileSync(resolve(root, 'miniprogram/pages/settings/index.ts'), 'utf8');
const settingsConfig = JSON.parse(
  readFileSync(resolve(root, 'miniprogram/pages/settings/index.json'), 'utf8')
) as { navigationBarTitleText?: string; usingComponents?: Record<string, string> };
const aboutTemplate = readFileSync(resolve(root, 'miniprogram/pages/about/index.wxml'), 'utf8');
const aboutSource = readFileSync(resolve(root, 'miniprogram/pages/about/index.ts'), 'utf8');
const aboutConfig = JSON.parse(
  readFileSync(resolve(root, 'miniprogram/pages/about/index.json'), 'utf8')
) as { navigationBarTitleText?: string; usingComponents?: Record<string, string> };

describe('设置与关于页面分层', () => {
  it('设置页使用 TDesign 原生列表承载四项职责', () => {
    expect(settingsConfig.navigationBarTitleText).toBe('设置');
    expect(settingsConfig.usingComponents).toMatchObject({
      't-cell': 'tdesign-miniprogram/cell/cell',
      't-cell-group': 'tdesign-miniprogram/cell-group/cell-group'
    });
    for (const title of ['外观设置', '云环境', '管理员授权', '关于']) {
      expect(settingsTemplate).toContain(`title="${title}"`);
    }
    expect(settingsTemplate).not.toContain('已停用内容');
    expect(settingsTemplate).not.toContain('title="开源许可证"');
    expect(settingsTemplate).not.toContain('title="源码仓库"');
    expect(settingsTemplate).toContain('note="v{{appInfo.version}}"');
    expect(settingsSource).toContain(
      "callApi<Record<string, never>, BootstrapData>('bootstrap', {})"
    );
    expect(settingsSource).toContain("url: '/pages/appearance/index'");
    expect(settingsSource).toContain("url: '/pages/about/index'");
  });

  it('关于页集中展示应用、版本、许可证和源码仓库', () => {
    expect(aboutConfig.navigationBarTitleText).toBe('关于');
    expect(aboutConfig.usingComponents).toMatchObject({
      't-avatar': 'tdesign-miniprogram/avatar/avatar',
      't-cell': 'tdesign-miniprogram/cell/cell',
      't-cell-group': 'tdesign-miniprogram/cell-group/cell-group'
    });
    expect(aboutTemplate).toContain('{{appInfo.name}}');
    expect(aboutTemplate).toContain('title="版本"');
    expect(aboutTemplate).toContain('title="开源许可证"');
    expect(aboutTemplate).toContain('note="{{appInfo.license}}"');
    expect(aboutTemplate).toContain('title="源码仓库"');
    expect(aboutTemplate).toContain('bind:click="copyRepositoryUrl"');
    expect(aboutSource).toContain('APP_INFO.repositoryUrl');
    expect(aboutSource).toContain('wx.setClipboardData');
    expect(aboutSource).not.toContain('callApi');
  });
});
