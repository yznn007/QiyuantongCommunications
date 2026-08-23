import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import {
  setCustomTabBarHidden,
  TAB_ITEMS,
  syncCustomTabBar,
  type TabPath
} from '../miniprogram/utils/tab-bar';

const workspaceRoot = resolve(import.meta.dirname, '..');
const componentConfigPath = resolve(workspaceRoot, 'miniprogram/custom-tab-bar/index.json');
const templatePath = resolve(workspaceRoot, 'miniprogram/custom-tab-bar/index.wxml');
const componentStylePath = resolve(workspaceRoot, 'miniprogram/custom-tab-bar/index.wxss');
const appConfigPath = resolve(workspaceRoot, 'miniprogram/app.json');
const homePagePath = resolve(workspaceRoot, 'miniprogram/pages/index/index.ts');
const categoryPagePath = resolve(workspaceRoot, 'miniprogram/pages/categories/index.ts');
const profilePagePath = resolve(workspaceRoot, 'miniprogram/pages/profile/index.ts');
const appStylePath = resolve(workspaceRoot, 'miniprogram/app.wxss');
const homeStylePath = resolve(workspaceRoot, 'miniprogram/pages/index/index.wxss');
const categoryStylePath = resolve(workspaceRoot, 'miniprogram/pages/categories/index.wxss');
const profileStylePath = resolve(workspaceRoot, 'miniprogram/pages/profile/index.wxss');
const profileTemplatePath = resolve(workspaceRoot, 'miniprogram/pages/profile/index.wxml');
const itemDetailTemplatePath = resolve(workspaceRoot, 'miniprogram/pages/item-detail/index.wxml');

function getCssDeclaration(source: string, selector: string, property: string): string {
  const blocks = [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  const block = blocks.find((match) =>
    match[1]
      ?.split(',')
      .map((value) => value.trim())
      .includes(selector)
  )?.[2];
  if (block === undefined) throw new Error(`未找到样式规则 ${selector}`);
  const value = new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`).exec(block)?.[1];
  if (value === undefined) throw new Error(`${selector} 未声明属性 ${property}`);
  return value.trim();
}

function getCssNumber(source: string, selector: string, property: string): number {
  const value = /^-?\d+/.exec(getCssDeclaration(source, selector, property))?.[0];
  if (value === undefined) throw new Error(`${selector} 的 ${property} 不是数值`);
  return Number(value);
}

function getSafeAreaOffset(source: string, selector: string, property: string): number {
  const value = getCssDeclaration(source, selector, property);
  const offset = /env\(safe-area-inset-bottom\)\s*\+\s*(\d+)rpx/.exec(value)?.[1];
  if (offset === undefined) throw new Error(`${selector} 的 ${property} 未包含安全区加法`);
  return Number(offset);
}

function getOpeningTag(template: string, name: string): string {
  const tag = new RegExp(`<${name}\\b[^>]*>`).exec(template)?.[0];
  if (tag === undefined) throw new Error(`模板缺少 <${name}>`);
  return tag;
}

function getPageMethod(
  path: string,
  methodName: string
): ts.MethodDeclaration & { body: ts.Block } {
  const source = ts.createSourceFile(
    path,
    readFileSync(path, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS
  );
  let result: (ts.MethodDeclaration & { body: ts.Block }) | undefined;
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'Page'
    ) {
      const options = node.arguments[0];
      if (options !== undefined && ts.isObjectLiteralExpression(options)) {
        const method = options.properties.find(
          (property): property is ts.MethodDeclaration & { body: ts.Block } =>
            ts.isMethodDeclaration(property) &&
            property.body !== undefined &&
            ts.isIdentifier(property.name) &&
            property.name.text === methodName
        );
        if (method !== undefined) result = method;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  if (result === undefined) throw new Error(`${path} 缺少 ${methodName} 方法`);
  return result;
}

function getStatementCall(statement: ts.Statement): ts.CallExpression {
  if (!ts.isExpressionStatement(statement)) throw new Error('语句不是调用表达式');
  const expression = ts.isVoidExpression(statement.expression)
    ? statement.expression.expression
    : statement.expression;
  if (!ts.isCallExpression(expression)) throw new Error('语句不是函数调用');
  return expression;
}

function expectOnShowContract(path: string, value: TabPath): void {
  const statements = getPageMethod(path, 'onShow').body.statements;
  const syncStatement = statements[0];
  const loadStatement = statements[1];
  if (syncStatement === undefined || loadStatement === undefined) {
    throw new Error(`${path} 的 onShow 缺少同步或加载调用`);
  }

  const syncCall = getStatementCall(syncStatement);
  expect(ts.isIdentifier(syncCall.expression) ? syncCall.expression.text : undefined).toBe(
    'syncCustomTabBar'
  );
  expect(syncCall.arguments[0]?.kind).toBe(ts.SyntaxKind.ThisKeyword);
  const valueArgument = syncCall.arguments[1];
  expect(
    valueArgument !== undefined && ts.isStringLiteral(valueArgument)
      ? valueArgument.text
      : undefined
  ).toBe(value);

  const loadCall = getStatementCall(loadStatement);
  expect(
    ts.isPropertyAccessExpression(loadCall.expression) &&
      loadCall.expression.expression.kind === ts.SyntaxKind.ThisKeyword
      ? loadCall.expression.name.text
      : undefined
  ).toBe('load');
}

type ComponentContext = {
  data: { value: TabPath; switching: boolean };
  setData(data: Partial<{ value: TabPath; switching: boolean }>): void;
};

type RegisteredComponent = {
  data: { value: TabPath; switching: boolean };
  methods: {
    onChange(
      this: ComponentContext,
      event: WechatMiniprogram.CustomEvent<{ value: TabPath }>
    ): void;
  };
};

type SwitchTabOptions = WechatMiniprogram.SwitchTabOption;

type CategoryPageDefinition = {
  data: { editorVisible: boolean; saving: boolean };
  openRootEditor(): void;
  closeEditor(): void;
};

type CategoryPageInstance = CategoryPageDefinition & {
  getTabBar(): { setData(data: { hidden: boolean }): void };
  setData(data: Partial<CategoryPageDefinition['data']>): void;
};

function createComponentHarness(value: TabPath) {
  const data = { value, switching: false };
  const setData = vi.fn((patch: Partial<{ value: TabPath; switching: boolean }>) => {
    Object.assign(data, patch);
  });
  const context: ComponentContext = { data, setData };
  return { context, setData };
}

async function loadComponent(): Promise<RegisteredComponent> {
  vi.resetModules();
  let definition: RegisteredComponent | undefined;
  vi.stubGlobal('Component', (options: RegisteredComponent) => {
    definition = options;
  });
  await import('../miniprogram/custom-tab-bar/index');
  if (definition === undefined) throw new Error('未注册 custom-tab-bar 组件');
  return definition;
}

async function loadCategoryPage(): Promise<CategoryPageDefinition> {
  vi.resetModules();
  let definition: CategoryPageDefinition | undefined;
  vi.stubGlobal('Page', (options: CategoryPageDefinition) => {
    definition = options;
  });
  await import('../miniprogram/pages/categories/index');
  if (definition === undefined) throw new Error('未注册分类页');
  return definition;
}

describe('TDesign 悬浮胶囊底部导航', () => {
  it('注册 TDesign TabBar 并使用圆角标签外观', () => {
    const componentConfig = JSON.parse(readFileSync(componentConfigPath, 'utf8')) as {
      component?: boolean;
      usingComponents: Record<string, string>;
    };
    const template = readFileSync(templatePath, 'utf8');
    const tabBarTag = getOpeningTag(template, 't-tab-bar');
    const tabBarItemTag = getOpeningTag(template, 't-tab-bar-item');

    expect(componentConfig.component).toBe(true);
    expect(componentConfig.usingComponents).toEqual({
      't-tab-bar': 'tdesign-miniprogram/tab-bar/tab-bar',
      't-tab-bar-item': 'tdesign-miniprogram/tab-bar-item/tab-bar-item'
    });
    expect(tabBarTag).toContain('value="{{value}}"');
    expect(tabBarTag).toContain('shape="round"');
    expect(tabBarTag).toContain('theme="tag"');
    expect(tabBarTag).toContain('bindchange="onChange"');
    expect(template).toContain('wx:if="{{!hidden}}"');
    expect(template).toContain('style="{{appearanceStyle}}"');
    expect(tabBarItemTag).toContain('wx:for="{{items}}"');
    expect(tabBarItemTag).toContain('value="{{item.value}}"');
    expect(tabBarItemTag).toContain('icon="{{item.icon}}"');
    expect(template).toMatch(/<t-tab-bar-item\b[^>]*>\s*\{\{item\.label\}\}\s*<\/t-tab-bar-item>/);
  });

  it('只由 TDesign 绘制一层悬浮胶囊表面', () => {
    const template = readFileSync(templatePath, 'utf8');
    const style = readFileSync(componentStylePath, 'utf8');
    const tabBarTag = getOpeningTag(template, 't-tab-bar');

    expect(tabBarTag).toContain('t-class="floating-tab-bar"');
    expect(getCssDeclaration(style, '.floating-tab-shell', 'background')).toBe('transparent');
    expect(getCssDeclaration(style, '.floating-tab-shell', 'border')).toBe('0');
    expect(getCssDeclaration(style, '.floating-tab-shell', 'border-radius')).toBe('0');
    expect(getCssDeclaration(style, '.floating-tab-shell', 'box-shadow')).toBe('none');
    expect(getCssDeclaration(style, '.floating-tab-shell', 'overflow')).toBe('visible');
    expect(getCssDeclaration(style, '.floating-tab-bar', 'margin')).toBe('0 !important');
  });

  it('集中导航数据与 app.json 的三个 Tab 路径和文字交叉一致', () => {
    const appConfig = JSON.parse(readFileSync(appConfigPath, 'utf8')) as {
      tabBar?: { list: Array<{ pagePath: string; text: string }> };
    };

    expect(
      TAB_ITEMS.map(({ value, label }) => ({ pagePath: value.replace(/^\//, ''), text: label }))
    ).toEqual(appConfig.tabBar?.list.map(({ pagePath, text }) => ({ pagePath, text })));
  });

  it('同步选中路径，且 getTabBar 不可用或为空时安全跳过', () => {
    const setData = vi.fn();
    syncCustomTabBar({ getTabBar: () => ({ setData }) }, '/pages/categories/index');
    expect(setData).toHaveBeenCalledWith({
      value: '/pages/categories/index',
      hidden: false
    });

    expect(() => syncCustomTabBar({}, '/pages/index/index')).not.toThrow();
    expect(() => syncCustomTabBar({ getTabBar: () => null }, '/pages/profile/index')).not.toThrow();
  });

  it('分类编辑器打开时隐藏底部导航，关闭后恢复', async () => {
    const tabBarSetData = vi.fn();
    const definition = await loadCategoryPage();
    const data = structuredClone(definition.data);
    const page: CategoryPageInstance = {
      ...definition,
      data,
      getTabBar: () => ({ setData: tabBarSetData }),
      setData(update) {
        Object.assign(data, update);
      }
    };

    definition.openRootEditor.call(page);
    expect(page.data.editorVisible).toBe(true);
    expect(tabBarSetData).toHaveBeenLastCalledWith({ hidden: true });

    definition.closeEditor.call(page);
    expect(page.data.editorVisible).toBe(false);
    expect(tabBarSetData).toHaveBeenLastCalledWith({ hidden: false });

    expect(() => setCustomTabBarHidden({}, true)).not.toThrow();
    expect(() => setCustomTabBarHidden({ getTabBar: () => null }, false)).not.toThrow();
  });

  it('三个 Tab 页面的 onShow 先同步自身选中路径，再调用业务加载', () => {
    expectOnShowContract(homePagePath, '/pages/index/index');
    expectOnShowContract(categoryPagePath, '/pages/categories/index');
    expectOnShowContract(profilePagePath, '/pages/profile/index');
  });

  it('Tab 页面使用专用留白，非 Tab 详情页保留通用小留白', () => {
    const appStyle = readFileSync(appStylePath, 'utf8');
    const homeStyle = readFileSync(homeStylePath, 'utf8');
    const categoryStyle = readFileSync(categoryStylePath, 'utf8');
    const profileStyle = readFileSync(profileStylePath, 'utf8');
    const profileTemplate = readFileSync(profileTemplatePath, 'utf8');
    const itemDetailTemplate = readFileSync(itemDetailTemplatePath, 'utf8');

    expect(getSafeAreaOffset(appStyle, '.safe-bottom', 'height')).toBe(24);
    expect(getSafeAreaOffset(homeStyle, '.home-page', 'padding')).toBeGreaterThanOrEqual(176);
    expect(getSafeAreaOffset(categoryStyle, '.sidebar-safe', 'height')).toBeGreaterThanOrEqual(160);
    expect(getSafeAreaOffset(categoryStyle, '.content-safe', 'height')).toBeGreaterThanOrEqual(160);
    expect(getSafeAreaOffset(profileStyle, '.profile-tab-safe', 'height')).toBeGreaterThanOrEqual(
      160
    );
    expect(profileTemplate).toContain('class="profile-tab-safe"');
    expect(profileTemplate).not.toContain('class="safe-bottom"');
    expect(itemDetailTemplate).toContain('class="safe-bottom"');
  });

  it('分类编辑遮罩的层级高于自定义底部导航', () => {
    const navigationZIndex = getCssNumber(
      readFileSync(componentStylePath, 'utf8'),
      '.floating-tab-shell',
      'z-index'
    );
    const modalZIndex = getCssNumber(
      readFileSync(categoryStylePath, 'utf8'),
      '.editor-mask',
      'z-index'
    );

    expect(navigationZIndex).toBeLessThan(modalZIndex);
  });

  it.each([
    ['/pages/profile/index', TAB_ITEMS[0].value],
    ['/pages/index/index', TAB_ITEMS[1].value],
    ['/pages/categories/index', TAB_ITEMS[2].value]
  ] satisfies ReadonlyArray<readonly [TabPath, TabPath]>)(
    '%s 切换到 %s 成功后才提交选中态',
    async (from, to) => {
      let switchOptions: SwitchTabOptions | undefined;
      const switchTab = vi.fn((options: SwitchTabOptions) => {
        switchOptions = options;
      });
      vi.stubGlobal('wx', { switchTab });
      const component = await loadComponent();
      const { context, setData } = createComponentHarness(from);

      component.methods.onChange.call(context, {
        detail: { value: to }
      } as WechatMiniprogram.CustomEvent<{ value: TabPath }>);

      expect(switchTab).toHaveBeenCalledTimes(1);
      expect(context.data).toEqual({ value: from, switching: true });
      expect(setData).toHaveBeenCalledWith({ switching: true });
      expect(switchOptions?.url).toBe(to);

      switchOptions?.success?.({ errMsg: 'switchTab:ok' });

      expect(context.data).toEqual({ value: to, switching: false });
      expect(setData).toHaveBeenLastCalledWith({ value: to, switching: false });
    }
  );

  it('切页失败时保留原选中态并解除切换锁', async () => {
    let switchOptions: SwitchTabOptions | undefined;
    const switchTab = vi.fn((options: SwitchTabOptions) => {
      switchOptions = options;
    });
    vi.stubGlobal('wx', { switchTab });
    const component = await loadComponent();
    const { context, setData } = createComponentHarness('/pages/categories/index');

    component.methods.onChange.call(context, {
      detail: { value: '/pages/profile/index' }
    } as WechatMiniprogram.CustomEvent<{ value: TabPath }>);
    switchOptions?.fail?.({ errMsg: 'switchTab:fail' });

    expect(context.data).toEqual({ value: '/pages/categories/index', switching: false });
    expect(setData).toHaveBeenLastCalledWith({
      value: '/pages/categories/index',
      switching: false
    });

    component.methods.onChange.call(context, {
      detail: { value: '/pages/profile/index' }
    } as WechatMiniprogram.CustomEvent<{ value: TabPath }>);
    expect(switchTab).toHaveBeenCalledTimes(2);
  });

  it.each(TAB_ITEMS)('点击当前项 $value 时不触发切页', async ({ value }) => {
    const switchTab = vi.fn();
    vi.stubGlobal('wx', { switchTab });
    const component = await loadComponent();
    const { context, setData } = createComponentHarness(value);

    component.methods.onChange.call(context, {
      detail: { value }
    } as WechatMiniprogram.CustomEvent<{ value: TabPath }>);

    expect(setData).not.toHaveBeenCalled();
    expect(switchTab).not.toHaveBeenCalled();
  });

  it('切换进行中忽略快速连点，结束后允许下一次切换', async () => {
    const pending: SwitchTabOptions[] = [];
    const switchTab = vi.fn((options: SwitchTabOptions) => {
      pending.push(options);
    });
    vi.stubGlobal('wx', { switchTab });
    const component = await loadComponent();
    const { context } = createComponentHarness('/pages/index/index');

    component.methods.onChange.call(context, {
      detail: { value: '/pages/categories/index' }
    } as WechatMiniprogram.CustomEvent<{ value: TabPath }>);
    component.methods.onChange.call(context, {
      detail: { value: '/pages/profile/index' }
    } as WechatMiniprogram.CustomEvent<{ value: TabPath }>);

    expect(switchTab).toHaveBeenCalledTimes(1);
    expect(pending[0]?.url).toBe('/pages/categories/index');

    pending[0]?.success?.({ errMsg: 'switchTab:ok' });
    component.methods.onChange.call(context, {
      detail: { value: '/pages/profile/index' }
    } as WechatMiniprogram.CustomEvent<{ value: TabPath }>);

    expect(switchTab).toHaveBeenCalledTimes(2);
    expect(pending[1]?.url).toBe('/pages/profile/index');
  });
});
