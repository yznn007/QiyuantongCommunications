import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');

function read(relativePath: string): string {
  return readFileSync(resolve(root, relativePath), 'utf8');
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : [path];
  });
}

describe('InvenTree Mobile 界面契约', () => {
  it('设计规范将 InvenTree Mobile App 定义为直接参考', () => {
    const design = read(
      'docs/superpowers/specs/2026-08-26-inventree-miniprogram-frontend-rebuild-design.md'
    );
    expect(design).toContain('界面与交互直接参考独立仓库 `inventree/inventree-app`');
    expect(design).toContain('AppBar + TabBar + 摘要 Card/ListTile + 通栏 ListTile');
    expect(design).toContain('不得向用户展示裸 `partId`、`locationId`、`statusCode`');
  });

  it.each(['stock-location', 'stock-item', 'part'])('%s 使用 TDesign 实体级分段导航', (page) => {
    const template = read(`miniprogram/pages/${page}/index.wxml`);
    const config = read(`miniprogram/pages/${page}/index.json`);
    expect(template).toContain('<t-tabs');
    expect(template).toContain('<t-tab-panel');
    expect(config).toContain('tdesign-miniprogram/tabs/tabs');
    expect(config).toContain('tdesign-miniprogram/tab-panel/tab-panel');
  });

  it('StockItem 使用移动端摘要、信息行和上下文动作面板', () => {
    const template = read('miniprogram/pages/stock-item/index.wxml');
    const config = read('miniprogram/pages/stock-item/index.json');
    expect(template).toContain('<qyt-detail-hero');
    expect(template).toContain('<t-cell-group');
    expect(template).toContain('<t-fab');
    expect(template).toContain('<t-action-sheet');
    expect(config).toContain('tdesign-miniprogram/action-sheet/action-sheet');
  });

  it('核心列表使用 TDesign 搜索和移动端整行实体项', () => {
    const parts = read('miniprogram/pages/parts/index.wxml');
    const stock = read('miniprogram/pages/stock/index.wxml');
    expect(parts).toContain('<t-search');
    expect(parts).toContain('qyt-entity-card');
    expect(stock).toContain('qyt-entity-card');
    expect(read('miniprogram/components/entity-card/index.wxml')).toContain('<t-cell');
  });

  it('库存与物料入口直接采用移动端顶部 Tab、摘要卡和通栏列表', () => {
    const stock = read('miniprogram/pages/stock/index.wxml');
    const parts = read('miniprogram/pages/parts/index.wxml');
    for (const template of [stock, parts]) {
      expect(template).toContain('<t-tabs');
      expect(template).toContain('<t-tab-panel');
      expect(template).toContain('<qyt-detail-hero');
      expect(template).toContain('<qyt-entity-card');
      expect(template.indexOf('<t-tabs')).toBeLessThan(template.indexOf('<qyt-detail-hero'));
      expect(template).not.toContain('theme="card"');
    }
    expect(stock).not.toContain('INVENTORY');
    expect(stock).toContain('value="locations" label="库位"');
    expect(stock).toContain('value="stockItems" label="库存项"');
    expect(parts).toContain('value="categories" label="分类"');
    expect(parts).toContain('value="parts" label="物料"');
  });

  it('库存数据就绪后直接挂载可激活的顶部 Tab，不能只留下悬浮操作', () => {
    const stock = read('miniprogram/pages/stock/index.wxml');

    expect(stock).toContain('<t-tabs\n    wx:else');
    expect(stock).not.toContain('<block wx:elif="{{workspace}}">');
  });

  it.each(['stock-location', 'stock-item', 'part'])(
    '%s 的顶部 Tab 位于摘要卡之前，信息行不再套卡片主题',
    (page) => {
      const template = read(`miniprogram/pages/${page}/index.wxml`);
      const detailMarker = '<block wx:elif="{{view}}">';
      const detailTemplate = template.includes(detailMarker)
        ? template.slice(template.indexOf(detailMarker))
        : template;
      expect(detailTemplate.indexOf('<t-tabs')).toBeLessThan(
        detailTemplate.indexOf('<qyt-detail-hero')
      );
      expect(template).not.toContain('theme="card"');
    }
  );

  it('规范内长列表提供明确的加载更多入口', () => {
    for (const page of ['stock', 'parts', 'stock-location', 'part', 'stock-item']) {
      expect(read(`miniprogram/pages/${page}/index.wxml`), page).toContain('加载更多');
    }
  });

  it('库位新建编辑复用详情页并只使用 TDesign 表单控件', () => {
    const template = read('miniprogram/pages/stock-location/index.wxml');
    const source = read('miniprogram/pages/stock-location/index.ts');
    expect(template).toContain("mode !== 'view'");
    expect(template).toContain('<t-input');
    expect(template).toContain('<t-textarea');
    expect(template).toContain('<t-switch');
    expect(source).toContain('saveLocation');
    expect(source).toContain('reparentLocation');
    expect(source).toContain('archiveLocation');
    expect(source).not.toContain('id=new');
  });

  it('个人中心不渲染权限明细或内部账号标识', () => {
    const template = read('miniprogram/pages/profile/index.wxml');
    const viewModel = read('miniprogram/pages/profile/profile-view-model.ts');
    expect(template).not.toContain('permissionLabels');
    expect(template).not.toContain('title="权限"');
    expect(viewModel).not.toContain('permissionLabels');
    expect(viewModel).not.toContain('bootstrap.userId');
  });

  it('库存操作和盘点以选择、扫码代替裸 ID 与版本输入', () => {
    const command = read('miniprogram/pages/stock-command/index.wxml');
    const stocktake = read('miniprogram/pages/stocktake/index.wxml');
    for (const template of [command, stocktake]) {
      expect(template).not.toContain('库存实体 ID');
      expect(template).not.toContain('placeholder="版本"');
    }
    expect(command).toContain('<t-input');
    expect(command).toContain('<t-checkbox-group');
    expect(stocktake).toContain('bind:click="onScanStockItem"');
  });

  it('全部业务页面与共享组件使用 TDesign 表单控件，不混用原生控件', () => {
    const pagesRoot = resolve(root, 'miniprogram/pages');
    const pages = readdirSync(pagesRoot, { withFileTypes: true }).filter((entry) =>
      entry.isDirectory()
    );
    for (const page of pages) {
      const template = read(`miniprogram/pages/${page.name}/index.wxml`);
      expect(template, page.name).not.toMatch(/<(?:button|input|textarea|switch)(?:\s|>)/);
    }
    const componentsRoot = resolve(root, 'miniprogram/components');
    const components = readdirSync(componentsRoot, { withFileTypes: true }).filter((entry) =>
      entry.isDirectory()
    );
    for (const component of components) {
      const template = read(`miniprogram/components/${component.name}/index.wxml`);
      expect(template, component.name).not.toMatch(/<(?:button|input|textarea|switch)(?:\s|>)/);
    }
    expect(read('miniprogram/pages/access/index.wxml')).toContain('<t-button');
    expect(read('miniprogram/components/quantity-field/index.wxml')).toContain('<t-input');
  });

  it('每个页面使用的 TDesign 与共享组件都已显式注册', () => {
    const pagesRoot = resolve(root, 'miniprogram/pages');
    const pages = readdirSync(pagesRoot, { withFileTypes: true }).filter((entry) =>
      entry.isDirectory()
    );
    for (const page of pages) {
      const template = read(`miniprogram/pages/${page.name}/index.wxml`);
      const config = JSON.parse(read(`miniprogram/pages/${page.name}/index.json`)) as {
        usingComponents?: Record<string, string>;
      };
      const componentTags = new Set(
        [...template.matchAll(/<(t-[a-z0-9-]+|qyt-[a-z0-9-]+)(?:\s|>)/g)]
          .map((match) => match[1])
          .filter((tag): tag is string => Boolean(tag))
      );
      for (const tag of componentTags) {
        expect(config.usingComponents?.[tag], `${page.name} 缺少 ${tag} 注册`).toBeTruthy();
      }
    }

    const componentsRoot = resolve(root, 'miniprogram/components');
    const components = readdirSync(componentsRoot, { withFileTypes: true }).filter((entry) =>
      entry.isDirectory()
    );
    for (const component of components) {
      const template = read(`miniprogram/components/${component.name}/index.wxml`);
      const config = JSON.parse(read(`miniprogram/components/${component.name}/index.json`)) as {
        usingComponents?: Record<string, string>;
      };
      const componentTags = new Set(
        [...template.matchAll(/<(t-[a-z0-9-]+|qyt-[a-z0-9-]+)(?:\s|>)/g)]
          .map((match) => match[1])
          .filter((tag): tag is string => Boolean(tag))
      );
      for (const tag of componentTags) {
        expect(config.usingComponents?.[tag], `${component.name} 缺少 ${tag} 注册`).toBeTruthy();
      }
    }
  });

  it('TDesign Cell 与 FAB 使用组件公开的 click 事件', () => {
    const pagesRoot = resolve(root, 'miniprogram/pages');
    const pages = readdirSync(pagesRoot, { withFileTypes: true }).filter((entry) =>
      entry.isDirectory()
    );
    for (const page of pages) {
      const template = read(`miniprogram/pages/${page.name}/index.wxml`);
      expect(template, page.name).not.toMatch(/<t-(?:cell|fab)\b[^>]*\bbindtap=/);
    }
    expect(read('miniprogram/pages/stock-item/index.wxml')).toContain('bind:click="onOpenActions"');
  });

  it('静态与视图模型图标名存在于当前 TDesign 版本', () => {
    const iconStyles = read('node_modules/tdesign-miniprogram/miniprogram_dist/icon/icon.wxss');
    const sourcePaths = [
      ...sourceFiles(resolve(root, 'miniprogram/pages')),
      ...sourceFiles(resolve(root, 'miniprogram/components')),
      resolve(root, 'miniprogram/custom-tab-bar/index.ts'),
      resolve(root, 'miniprogram/custom-tab-bar/index.wxml')
    ].filter((path) => /(?:\.wxml|view-model\.ts|state\.ts|custom-tab-bar\/index\.ts)$/.test(path));
    for (const path of sourcePaths) {
      const source = readFileSync(path, 'utf8');
      const names = [
        ...source.matchAll(/(?:icon|left-icon|right-icon)="([a-z][a-z0-9-]*)"/g),
        ...source.matchAll(/\bicon:\s*'([a-z][a-z0-9-]*)'/g)
      ]
        .map((match) => match[1])
        .filter((name): name is string => Boolean(name));
      for (const name of names) {
        expect(iconStyles, `${path} 使用了不存在的图标 ${name}`).toContain(
          `.t-icon-${name}:before`
        );
      }
    }
  });
});
