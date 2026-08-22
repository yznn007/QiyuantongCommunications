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
});
