import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';

const workspaceRoot = resolve(import.meta.dirname, '..');
const pageSource = readFileSync(
  resolve(workspaceRoot, 'miniprogram/pages/item-form/index.ts'),
  'utf8'
);
const pageTemplate = readFileSync(
  resolve(workspaceRoot, 'miniprogram/pages/item-form/index.wxml'),
  'utf8'
);
const pageConfig = JSON.parse(
  readFileSync(resolve(workspaceRoot, 'miniprogram/pages/item-form/index.json'), 'utf8')
) as { usingComponents: Record<string, string> };
const pageAst = ts.createSourceFile(
  resolve(workspaceRoot, 'miniprogram/pages/item-form/index.ts'),
  pageSource,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TS
);

function findItemSavePayload(): ts.ObjectLiteralExpression {
  let payload: ts.ObjectLiteralExpression | undefined;
  const visit = (node: ts.Node): void => {
    const action = ts.isCallExpression(node) ? node.arguments[0] : undefined;
    const input = ts.isCallExpression(node) ? node.arguments[1] : undefined;
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'callApi' &&
      action !== undefined &&
      ts.isStringLiteral(action) &&
      action.text === 'items.save' &&
      input !== undefined &&
      ts.isObjectLiteralExpression(input)
    ) {
      payload = input;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(pageAst);
  if (payload === undefined) throw new Error('未找到 items.save payload');
  return payload;
}

describe('物品表单分类页导航', () => {
  it('分类 picker 展示完整路径，选择后仍保存分类 ID', () => {
    expect(pageTemplate).toContain('range-key="pathName"');
    expect(pageTemplate).toContain('categories[categoryIndex].pathName');
    expect(pageSource).toContain("categoryId: this.data.categories[categoryIndex]?.id ?? ''");

    const categoryId = findItemSavePayload().properties.find(
      (property): property is ts.PropertyAssignment =>
        ts.isPropertyAssignment(property) &&
        ts.isIdentifier(property.name) &&
        property.name.text === 'categoryId'
    );
    expect(categoryId?.initializer.getText(pageAst)).toBe('this.data.categoryId');
  });

  it('使用 switchTab 前往分类页且不依赖表单回流刷新', () => {
    expect(pageSource).toMatch(
      /wx\.switchTab\(\{\s*url: ['"]\/pages\/categories\/index['"]\s*\}\)/
    );
    expect(pageSource).not.toContain('needsCategoryRefresh');
    expect(pageSource).not.toMatch(
      /wx\.navigateTo\(\{\s*url: ['"]\/pages\/categories\/index['"]\s*\}\)/
    );
    expect(pageTemplate).toContain('当前表单将关闭');
  });

  it('使用紧凑的纯图标 TDesign 选择器，并将所选图标随物品保存', () => {
    expect(pageConfig.usingComponents).toMatchObject({
      't-popup': 'tdesign-miniprogram/popup/popup',
      't-grid': 'tdesign-miniprogram/grid/grid',
      't-grid-item': 'tdesign-miniprogram/grid-item/grid-item',
      't-icon': 'tdesign-miniprogram/icon/icon'
    });
    expect(pageTemplate).toContain('visible="{{iconPickerVisible}}"');
    expect(pageTemplate).toContain('class="name-field-row"');
    expect(pageTemplate).toContain('class="name-icon-picker"');
    expect(pageTemplate).toContain('<view class="name-field-row"><view class="name-icon-picker"');
    expect(pageTemplate).toContain('wx:for="{{itemIconOptions}}"');
    expect(pageTemplate).not.toContain('<t-tabs');
    expect(pageTemplate).not.toContain('text="{{icon.label}}"');
    expect(pageTemplate).not.toContain('选择分类页显示的图标');
    expect(pageTemplate.match(/selectItemIcon/g)).toHaveLength(1);
    expect(pageSource).toContain('itemIconOptions: ITEM_ICON_OPTIONS');
    expect(pageTemplate).toContain('仅在物品详情展示');
    expect(pageSource).toContain('iconName: item.iconName || DEFAULT_ITEM_ICON_NAME');
    expect(pageSource).toContain('itemIconWasPersisted(this.data.iconName, result.data)');
    expect(pageSource).toContain('云端 inventory-api 版本过旧');
    expect(pageSource).toMatch(/callApi<Record<string, unknown>, Item>/);

    const iconName = findItemSavePayload().properties.find(
      (property): property is ts.PropertyAssignment =>
        ts.isPropertyAssignment(property) &&
        ts.isIdentifier(property.name) &&
        property.name.text === 'iconName'
    );
    expect(iconName?.initializer.getText(pageAst)).toBe('this.data.iconName');
  });
});
