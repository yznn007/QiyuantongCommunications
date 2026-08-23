import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_INFO } from '../miniprogram/config/app-info';

const workspaceRoot = resolve(import.meta.dirname, '..');
const packageConfig = JSON.parse(readFileSync(resolve(workspaceRoot, 'package.json'), 'utf8')) as {
  version: string;
};
const appConfig = JSON.parse(
  readFileSync(resolve(workspaceRoot, 'miniprogram/app.json'), 'utf8')
) as { window: { navigationBarTitleText: string } };
const projectConfig = JSON.parse(
  readFileSync(resolve(workspaceRoot, 'project.config.json'), 'utf8')
) as { description: string };
const aboutTemplate = readFileSync(
  resolve(workspaceRoot, 'miniprogram/pages/about/index.wxml'),
  'utf8'
);

describe('应用信息', () => {
  it('共享名称与真实版本，并在关于页展示', () => {
    expect(APP_INFO.name).toBe('启源通通讯');
    expect(APP_INFO.name).toBe(appConfig.window.navigationBarTitleText);
    expect(projectConfig.description).toContain(APP_INFO.name);
    expect(projectConfig.description).not.toContain('启元通');
    expect(APP_INFO.version).toBe(packageConfig.version);
    expect(aboutTemplate).toContain('{{appInfo.name}}');
    expect(aboutTemplate).toContain('v{{appInfo.version}}');
  });
});
