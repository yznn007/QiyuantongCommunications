import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');

describe('开源信息', () => {
  it('仓库声明 Apache-2.0 和源码地址', () => {
    const license = readFileSync(resolve(root, 'LICENSE'), 'utf8');
    const readme = readFileSync(resolve(root, 'README.md'), 'utf8');
    const packageJson = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
      license?: string;
      repository?: { type: string; url: string };
    };
    expect(license).toContain('Apache License');
    expect(license).toContain('Version 2.0, January 2004');
    expect(packageJson.license).toBe('Apache-2.0');
    expect(packageJson.repository?.url).toContain('QiyuantongCommunications');
    expect(readme).toContain('Apache-2.0');
    expect(readme).toContain(packageJson.repository?.url);
  });

  it('小程序关于区显示许可证与仓库地址', () => {
    const template = readFileSync(resolve(root, 'miniprogram/pages/about/index.wxml'), 'utf8');
    const source = readFileSync(resolve(root, 'miniprogram/pages/about/index.ts'), 'utf8');
    expect(template).toContain('title="开源许可证"');
    expect(template).toContain('note="{{appInfo.license}}"');
    expect(template).toContain('title="源码仓库"');
    expect(template).toContain('bind:click="copyRepositoryUrl"');
    expect(source).toContain('wx.setClipboardData');
    const profileTemplate = readFileSync(
      resolve(root, 'miniprogram/pages/profile/index.wxml'),
      'utf8'
    );
    expect(profileTemplate).not.toContain('title="开源许可证"');
    expect(profileTemplate).not.toContain('title="源码仓库"');
  });
});
