import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
const app = JSON.parse(readFileSync(resolve(root, 'miniprogram/app.json'), 'utf8')) as {
  pages: string[];
};
const settingsTemplate = readFileSync(
  resolve(root, 'miniprogram/pages/settings/index.wxml'),
  'utf8'
);
const settingsSource = readFileSync(resolve(root, 'miniprogram/pages/settings/index.ts'), 'utf8');
const pageRoot = resolve(root, 'miniprogram/pages/data-backup');

describe('设置中的数据备份', () => {
  it('从设置页进入独立备份页面', () => {
    expect(app.pages).toContain('pages/data-backup/index');
    expect(settingsTemplate).toContain('title="数据备份"');
    expect(settingsTemplate).toContain('bind:click="openDataBackup"');
    expect(settingsSource).toContain("'/pages/data-backup/index'");
  });

  it('导出在 PC 使用保存位置选择，手机使用微信文件分享', () => {
    const source = readFileSync(resolve(pageRoot, 'index.ts'), 'utf8');

    expect(source).toContain("'backup.export'");
    expect(source).toContain('wx.saveFileToDisk');
    expect(source).toContain('wx.shareFileMessage');
    expect(source).toContain('wx.getDeviceInfo().platform');
  });

  it('导入先比较，再由用户选择模式和每条冲突版本', () => {
    const source = readFileSync(resolve(pageRoot, 'index.ts'), 'utf8');
    const template = readFileSync(resolve(pageRoot, 'index.wxml'), 'utf8');

    expect(source).toContain('wx.chooseMessageFile');
    expect(source).toContain("'backup.compare'");
    expect(source).toContain("'backup.import'");
    expect(template).toContain('新增');
    expect(template).toContain('仅当前');
    expect(template).toContain('冲突');
    expect(template).toContain('相同');
    expect(template).toContain('合并');
    expect(template).toContain('覆盖');
    expect(template).toContain('保留当前');
    expect(template).toContain('使用备份');
  });

  it('页面明确说明手机文件能力与图片备份边界', () => {
    const template = readFileSync(resolve(pageRoot, 'index.wxml'), 'utf8');

    expect(template).toContain('手机端由微信打开文件分享');
    expect(template).toContain('云存储图片文件不包含在内');
  });

  it('提供旧库存预览与管理员确认迁移入口', () => {
    const source = readFileSync(resolve(pageRoot, 'index.ts'), 'utf8');
    const template = readFileSync(resolve(pageRoot, 'index.wxml'), 'utf8');

    expect(source).toContain("'maintenance.inventoryMigrationPreview'");
    expect(source).toContain("'maintenance.inventoryMigrationRun'");
    expect(source).toContain('请先导出备份');
    expect(template).toContain('统一旧库存');
    expect(template).toContain('单件统一为可增减数量');
  });
});
