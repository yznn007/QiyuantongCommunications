import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';

const workspaceRoot = resolve(import.meta.dirname, '..');
const appConfigPath = resolve(workspaceRoot, 'miniprogram/app.json');
const homePagePath = resolve(workspaceRoot, 'miniprogram/pages/index/index.ts');
const homeTemplatePath = resolve(workspaceRoot, 'miniprogram/pages/index/index.wxml');
const homeConfigPath = resolve(workspaceRoot, 'miniprogram/pages/index/index.json');
const config = JSON.parse(readFileSync(appConfigPath, 'utf8')) as {
  pages: string[];
  tabBar?: {
    list: Array<{ pagePath: string; text: string; iconPath: string; selectedIconPath: string }>;
  };
  window: { navigationBarTitleText: string };
};
const homePageSource = readFileSync(homePagePath, 'utf8');
const homeTemplateSource = readFileSync(homeTemplatePath, 'utf8');
const homeConfig = JSON.parse(readFileSync(homeConfigPath, 'utf8')) as {
  navigationBarTitleText: string;
};
const homePageAst = ts.createSourceFile(
  homePagePath,
  homePageSource,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TS
);

function namedProperty(property: ts.ObjectLiteralElementLike, name: string): boolean {
  return 'name' in property && ts.isIdentifier(property.name) && property.name.text === name;
}

function getPageObject(source: ts.SourceFile): ts.ObjectLiteralExpression {
  let pageObject: ts.ObjectLiteralExpression | undefined;
  const visit = (node: ts.Node): void => {
    if (!ts.isCallExpression(node)) {
      ts.forEachChild(node, visit);
      return;
    }
    const pageOptions = node.arguments[0];
    if (
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'Page' &&
      pageOptions !== undefined &&
      ts.isObjectLiteralExpression(pageOptions)
    ) {
      pageObject = pageOptions;
      return;
    }
    ts.forEachChild(node, visit);
  };

  visit(source);
  if (pageObject === undefined) throw new Error('未找到 Page({...})');
  return pageObject;
}

type PageMethod = ts.MethodDeclaration & { body: ts.Block };

function getPageMethod(source: ts.SourceFile, name: string): PageMethod {
  const method = getPageObject(source).properties.find(
    (property): property is PageMethod =>
      ts.isMethodDeclaration(property) &&
      namedProperty(property, name) &&
      property.body !== undefined
  );
  if (method === undefined) throw new Error(`未找到 ${name} 方法体`);
  return method;
}

function isWxCall(node: ts.Node, method: string): node is ts.CallExpression {
  return (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    ts.isIdentifier(node.expression.expression) &&
    node.expression.expression.text === 'wx' &&
    node.expression.name.text === method
  );
}

function getWxCalls(root: ts.Node, method: string): ts.CallExpression[] {
  const calls: ts.CallExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (isWxCall(node, method)) calls.push(node);
    ts.forEachChild(node, visit);
  };
  visit(root);
  return calls;
}

function getStaticString(node: ts.Expression): string | undefined {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = getStaticString(node.left);
    const right = getStaticString(node.right);
    return left === undefined || right === undefined ? undefined : left + right;
  }
  return undefined;
}

function getNavigationUrl(call: ts.CallExpression): string | undefined {
  const options = call.arguments[0];
  if (options === undefined || !ts.isObjectLiteralExpression(options)) return undefined;
  const url = options.properties.find(
    (property): property is ts.PropertyAssignment =>
      ts.isPropertyAssignment(property) && namedProperty(property, 'url')
  );
  return url === undefined ? undefined : getStaticString(url.initializer);
}

describe('原生底部导航', () => {
  it('注册主页、分类和我的三个带本地图标的 Tab', () => {
    expect(config.pages).toContain('pages/profile/index');
    expect(config.tabBar?.list.map((item) => item.pagePath)).toEqual([
      'pages/index/index',
      'pages/categories/index',
      'pages/profile/index'
    ]);
    expect(config.tabBar?.list.map((item) => item.text)).toEqual(['主页', '分类', '我的']);

    const iconPaths = config.tabBar?.list.flatMap((item) => [item.iconPath, item.selectedIconPath]);
    expect(iconPaths).toHaveLength(6);
    for (const iconPath of iconPaths ?? []) {
      expect(existsSync(resolve(workspaceRoot, 'miniprogram', iconPath))).toBe(true);
    }
  });

  it('使用启元通通讯作为全局顶部标题', () => {
    expect(config.window.navigationBarTitleText).toBe('启元通通讯');
  });

  it('主页以启元通通讯为授权后的唯一应用标题，并通过 Tab 进入分类工作台', () => {
    expect(homeConfig.navigationBarTitleText).toBe('启元通通讯');
    expect(homeTemplateSource).toContain('<view class="masthead-title">启元通通讯</view>');
    expect(homeTemplateSource).not.toContain('物品管理');

    for (const methodName of ['goItems', 'goCategories']) {
      const method = getPageMethod(homePageAst, methodName);
      expect(getWxCalls(method.body, 'switchTab').map(getNavigationUrl)).toEqual([
        '/pages/categories/index'
      ]);
      expect(getWxCalls(method.body, 'navigateTo')).toHaveLength(0);
    }
  });

  it('不通过 navigateTo 打开任何 tabBar 页面', () => {
    const tabBarPagePaths = config.tabBar?.list.map((item) => item.pagePath) ?? [];
    const navigateToUrls = getWxCalls(homePageAst, 'navigateTo').map(getNavigationUrl);

    for (const url of navigateToUrls) expect(tabBarPagePaths).not.toContain(url);
  });
});
