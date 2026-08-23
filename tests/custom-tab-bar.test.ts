import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { syncCustomTabBar, type TabPath } from '../miniprogram/utils/tab-bar';

const workspaceRoot = resolve(import.meta.dirname, '..');
const componentConfigPath = resolve(workspaceRoot, 'miniprogram/custom-tab-bar/index.json');
const templatePath = resolve(workspaceRoot, 'miniprogram/custom-tab-bar/index.wxml');

type ComponentContext = {
  data: { value: TabPath };
  setData(data: { value: TabPath }): void;
};

type RegisteredComponent = {
  data: { value: TabPath };
  methods: {
    onChange(
      this: ComponentContext,
      event: WechatMiniprogram.CustomEvent<{ value: TabPath }>
    ): void;
  };
};

async function loadComponent(): Promise<RegisteredComponent> {
  let definition: RegisteredComponent | undefined;
  vi.stubGlobal('Component', (options: RegisteredComponent) => {
    definition = options;
  });
  await import('../miniprogram/custom-tab-bar/index');
  if (definition === undefined) throw new Error('未注册 custom-tab-bar 组件');
  return definition;
}

describe('TDesign 悬浮胶囊底部导航', () => {
  it('注册 TDesign TabBar 并使用圆角标签外观', () => {
    const componentConfig = JSON.parse(readFileSync(componentConfigPath, 'utf8')) as {
      usingComponents: Record<string, string>;
    };
    const template = readFileSync(templatePath, 'utf8');

    expect(componentConfig.usingComponents).toEqual({
      't-tab-bar': 'tdesign-miniprogram/tab-bar/tab-bar',
      't-tab-bar-item': 'tdesign-miniprogram/tab-bar-item/tab-bar-item'
    });
    expect(template).toContain('shape="round"');
    expect(template).toContain('theme="tag"');
    expect(template).toContain('bindchange="onChange"');
  });

  it('同步选中路径，且 getTabBar 不可用或为空时安全跳过', () => {
    const setData = vi.fn();
    syncCustomTabBar({ getTabBar: () => ({ setData }) }, '/pages/categories/index');
    expect(setData).toHaveBeenCalledWith({ value: '/pages/categories/index' });

    expect(() => syncCustomTabBar({}, '/pages/index/index')).not.toThrow();
    expect(() => syncCustomTabBar({ getTabBar: () => null }, '/pages/profile/index')).not.toThrow();
  });

  it('点击当前项不跳转，点击其他项只切换一次', async () => {
    vi.resetModules();
    const switchTab = vi.fn();
    vi.stubGlobal('wx', { switchTab });
    const component = await loadComponent();
    const setData = vi.fn();
    const context: ComponentContext = {
      data: { value: '/pages/index/index' },
      setData
    };

    component.methods.onChange.call(context, {
      detail: { value: '/pages/index/index' }
    } as WechatMiniprogram.CustomEvent<{ value: TabPath }>);
    expect(setData).not.toHaveBeenCalled();
    expect(switchTab).not.toHaveBeenCalled();

    component.methods.onChange.call(context, {
      detail: { value: '/pages/categories/index' }
    } as WechatMiniprogram.CustomEvent<{ value: TabPath }>);
    expect(setData).toHaveBeenCalledTimes(1);
    expect(setData).toHaveBeenCalledWith({ value: '/pages/categories/index' });
    expect(switchTab).toHaveBeenCalledTimes(1);
    expect(switchTab).toHaveBeenCalledWith({ url: '/pages/categories/index' });
  });
});
