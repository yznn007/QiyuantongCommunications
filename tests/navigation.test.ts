import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';

const workspaceRoot = resolve(import.meta.dirname, '..');
const appConfigPath = resolve(workspaceRoot, 'miniprogram/app.json');
const homePagePath = resolve(workspaceRoot, 'miniprogram/pages/index/index.ts');
const profilePagePath = resolve(workspaceRoot, 'miniprogram/pages/profile/index.ts');
const categoryConfigPath = resolve(workspaceRoot, 'miniprogram/pages/categories/index.json');
const profileConfigPath = resolve(workspaceRoot, 'miniprogram/pages/profile/index.json');
const itemDetailConfigPath = resolve(workspaceRoot, 'miniprogram/pages/item-detail/index.json');
const homeTemplatePath = resolve(workspaceRoot, 'miniprogram/pages/index/index.wxml');
const homeConfigPath = resolve(workspaceRoot, 'miniprogram/pages/index/index.json');
const config = JSON.parse(readFileSync(appConfigPath, 'utf8')) as {
  pages: string[];
  tabBar?: {
    custom?: boolean;
    list: Array<{ pagePath: string; text: string; iconPath: string; selectedIconPath: string }>;
  };
  window: { navigationBarTitleText: string };
};
const homePageSource = readFileSync(homePagePath, 'utf8');
const homeTemplateSource = readFileSync(homeTemplatePath, 'utf8');
const homeConfig = JSON.parse(readFileSync(homeConfigPath, 'utf8')) as {
  navigationBarTitleText: string;
  navigationStyle?: string;
};
const categoryConfig = JSON.parse(readFileSync(categoryConfigPath, 'utf8')) as {
  navigationStyle?: string;
};
const profileConfig = JSON.parse(readFileSync(profileConfigPath, 'utf8')) as {
  navigationStyle?: string;
};
const itemDetailConfig = JSON.parse(readFileSync(itemDetailConfigPath, 'utf8')) as {
  navigationStyle?: string;
};
const homePageAst = ts.createSourceFile(
  homePagePath,
  homePageSource,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TS
);
const profilePageAst = ts.createSourceFile(
  profilePagePath,
  readFileSync(profilePagePath, 'utf8'),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TS
);
const pageSources = readdirSync(resolve(workspaceRoot, 'miniprogram/pages'), {
  withFileTypes: true
})
  .filter((entry) => entry.isDirectory())
  .map((entry) => resolve(workspaceRoot, 'miniprogram/pages', entry.name, 'index.ts'))
  .filter(existsSync)
  .map((path) => ({
    path,
    ast: ts.createSourceFile(
      path,
      readFileSync(path, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS
    )
  }));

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

function hasStaticQueryOrHash(value: string): boolean {
  return value.includes('?') || value.includes('#');
}

function getStaticPrefixes(node: ts.Expression): string[] | undefined {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text];
  if (ts.isTemplateExpression(node)) {
    return hasStaticQueryOrHash(node.head.text) ? [node.head.text] : undefined;
  }
  if (ts.isParenthesizedExpression(node)) return getStaticPrefixes(node.expression);
  if (ts.isConditionalExpression(node)) {
    const whenTrue = getStaticPrefixes(node.whenTrue);
    const whenFalse = getStaticPrefixes(node.whenFalse);
    return whenTrue === undefined || whenFalse === undefined
      ? undefined
      : [...whenTrue, ...whenFalse];
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = getStaticPrefixes(node.left);
    const right = getStaticPrefixes(node.right);
    if (left === undefined) return undefined;
    if (right === undefined) {
      return left.every(hasStaticQueryOrHash) ? left : undefined;
    }
    return left.flatMap((leftValue) => right.map((rightValue) => leftValue + rightValue));
  }
  return undefined;
}

function getNavigationUrls(call: ts.CallExpression): string[] {
  const options = call.arguments[0];
  if (options === undefined || !ts.isObjectLiteralExpression(options)) return [];
  const url = options.properties.find(
    (property): property is ts.PropertyAssignment =>
      ts.isPropertyAssignment(property) && namedProperty(property, 'url')
  );
  return url === undefined ? [] : (getStaticPrefixes(url.initializer) ?? []);
}

function normalizePagePath(url: string): string {
  return url.split(/[?#]/, 1)[0]?.replace(/^\/+/, '') ?? '';
}

function getSnippetNavigationUrls(urlExpression: string): string[] {
  const source = ts.createSourceFile(
    'navigation-snippet.ts',
    `wx.navigateTo({ url: ${urlExpression} });`,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS
  );
  const call = getWxCalls(source, 'navigateTo')[0];
  if (call === undefined) throw new Error('未找到测试跳转调用');
  return getNavigationUrls(call);
}

describe('自定义底部导航', () => {
  it('注册主页、分类和我的三个自定义 Tab', () => {
    expect(config.tabBar?.custom).toBe(true);
    expect(config.pages).toContain('pages/profile/index');
    expect(config.pages).not.toContain('pages/batch-stock/index');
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

  it('注册设置与关于二级页面', () => {
    expect(config.pages).toContain('pages/settings/index');
    expect(config.pages).toContain('pages/about/index');
    expect(config.tabBar?.list.map((item) => item.pagePath)).not.toContain('pages/settings/index');
    expect(config.tabBar?.list.map((item) => item.pagePath)).not.toContain('pages/about/index');
  });

  it('使用启源通通讯作为全局顶部标题', () => {
    expect(config.window.navigationBarTitleText).toBe('启源通通讯');
  });

  it('三个 Tab 根页面隐藏原生标题栏，普通功能页保留原生导航', () => {
    expect(homeConfig.navigationStyle).toBe('custom');
    expect(categoryConfig.navigationStyle).toBe('custom');
    expect(profileConfig.navigationStyle).toBe('custom');
    expect(itemDetailConfig.navigationStyle).not.toBe('custom');
  });

  it('主页以页面内品牌作为唯一应用标题，并通过 Tab 进入分类工作台', () => {
    expect(homeTemplateSource).toContain('<view class="masthead-title">{{appInfo.name}}</view>');
    expect(homeTemplateSource).toContain('style="{{appearanceStyle}}"');
    expect(homeTemplateSource).toContain('padding-top: {{topInsetPx}}px');
    expect(homeTemplateSource).not.toContain('物品管理');

    for (const methodName of ['goItems', 'goCategories']) {
      const method = getPageMethod(homePageAst, methodName);
      expect(getWxCalls(method.body, 'switchTab').flatMap(getNavigationUrls)).toEqual([
        '/pages/categories/index'
      ]);
      expect(getWxCalls(method.body, 'navigateTo')).toHaveLength(0);
    }
  });

  it('主页和我的页不再运行时设置原生品牌标题', () => {
    for (const pageAst of [homePageAst, profilePageAst]) {
      const calls = getWxCalls(getPageMethod(pageAst, 'onShow').body, 'setNavigationBarTitle');
      expect(calls).toHaveLength(0);
    }
  });

  it('遍历所有页面 TS，统一路径格式后校验注册与 Tab 跳转', () => {
    const registeredPages = new Set(config.pages);
    const tabBarPagePaths = new Set(
      (config.tabBar?.list ?? []).map((item) => normalizePagePath(item.pagePath))
    );

    for (const { path, ast } of pageSources) {
      for (const method of ['switchTab', 'navigateTo', 'redirectTo', 'reLaunch']) {
        for (const call of getWxCalls(ast, method)) {
          const urls = getNavigationUrls(call);
          expect(urls, `${path} 中 ${method} 的 url 必须可静态解析`).not.toHaveLength(0);
          for (const url of urls) {
            const pagePath = normalizePagePath(url);
            expect(registeredPages, `${path} 跳转到未注册页面 ${pagePath}`).toContain(pagePath);
            if (method === 'switchTab') expect(tabBarPagePaths).toContain(pagePath);
            if (method === 'navigateTo' || method === 'redirectTo') {
              expect(tabBarPagePaths).not.toContain(pagePath);
            }
          }
        }
      }
    }
  });

  it('静态路径解析拒绝动态路径后缀和不可解析的条件分支', () => {
    expect(getSnippetNavigationUrls("ok ? '/pages/index/index' : dynamicUrl")).toHaveLength(0);
    expect(getSnippetNavigationUrls('`/pages/index/index${suffix}`')).toHaveLength(0);
    expect(getSnippetNavigationUrls('`/pages/item-detail/index?id=${id}`')).toEqual([
      '/pages/item-detail/index?id='
    ]);
  });

  it('不再注册已无入口的旧平铺库存页', () => {
    expect(config.pages).not.toContain('pages/items/index');
  });
});
