import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const pageDirectory = resolve(import.meta.dirname, '../miniprogram/pages/categories');
const template = readFileSync(resolve(pageDirectory, 'index.wxml'), 'utf8');
const style = readFileSync(resolve(pageDirectory, 'index.wxss'), 'utf8');
const source = readFileSync(resolve(pageDirectory, 'index.ts'), 'utf8');
const config = JSON.parse(readFileSync(resolve(pageDirectory, 'index.json'), 'utf8')) as {
  navigationBarTitleText: string;
  navigationStyle?: string;
  usingComponents: Record<string, string>;
};

describe('分类工作台模板', () => {
  it('条件兜底分支与列表循环使用独立节点，保持 wx:else 紧邻 wx:if', () => {
    expect(template).not.toMatch(/<[^>]+\bwx:else\b[^>]+\bwx:for\b[^>]*>/);
    expect(template).not.toMatch(/<[^>]+\bwx:for\b[^>]+\bwx:else\b[^>]*>/);
  });

  it('注册并优先使用 TDesign 分类工作台组件', () => {
    expect(config.usingComponents).toMatchObject({
      't-cell': 'tdesign-miniprogram/cell/cell',
      't-cell-group': 'tdesign-miniprogram/cell-group/cell-group',
      't-grid': 'tdesign-miniprogram/grid/grid',
      't-grid-item': 'tdesign-miniprogram/grid-item/grid-item',
      't-side-bar': 'tdesign-miniprogram/side-bar/side-bar',
      't-side-bar-item': 'tdesign-miniprogram/side-bar-item/side-bar-item',
      't-tabs': 'tdesign-miniprogram/tabs/tabs',
      't-tab-panel': 'tdesign-miniprogram/tab-panel/tab-panel',
      't-checkbox': 'tdesign-miniprogram/checkbox/checkbox',
      't-stepper': 'tdesign-miniprogram/stepper/stepper',
      't-picker': 'tdesign-miniprogram/picker/picker',
      't-picker-item': 'tdesign-miniprogram/picker-item/picker-item',
      't-popup': 'tdesign-miniprogram/popup/popup',
      't-dialog': 'tdesign-miniprogram/dialog/dialog'
    });
  });

  it('使用可折叠一级侧栏、全部优先的二级选项卡和筛选内容区', () => {
    expect(template).toContain('<t-side-bar');
    expect(template).toContain('bind:change="onRootCategoryClick"');
    const toggleRow = template.match(
      /<view class="sidebar-toggle-row">([\s\S]*?)<\/view>\s*<t-side-bar/
    );
    expect(toggleRow).not.toBeNull();
    const toggleRowContent = toggleRow?.[1] ?? '';
    expect(toggleRowContent).not.toBe('');
    expect(toggleRowContent).not.toContain('<t-popover');
    expect(toggleRowContent).toContain('aria-label="管理一级分类"');
    expect(toggleRowContent).toContain('bind:tap="openRootMenu"');
    expect(toggleRowContent).toContain('bind:tap="toggleRootSidebar"');
    expect(toggleRowContent).not.toContain('aria-label="新增一级分类"');
    const sidebar = template.match(/<t-side-bar\b[\s\S]*?<\/t-side-bar>/)?.[0] ?? '';
    expect(sidebar).toContain('value="__add_root__"');
    expect(sidebar).toContain('label="＋"');
    expect(sidebar).toContain('aria-label="新增一级分类"');
    expect(sidebar).not.toContain('class="root-add-skeleton"');
    expect(style).not.toContain('.root-add-skeleton');
    expect(sidebar.indexOf('value="__add_root__"')).toBeGreaterThan(
      sidebar.indexOf('wx:for="{{roots}}"')
    );
    expect(template).not.toContain('<text wx:if="{{!sidebarCollapsed}}">一级分类</text>');
    expect(template).toContain('<t-tabs');
    expect(template).toContain('wx:if="{{tabsVisible && batchMode !== \'categories\'}}"');
    expect(template).toContain('wx:for="{{groupTabs}}"');
    expect(template).not.toContain('<t-tab-panel value="__add_child__"');
    expect(template).not.toContain('>新增一级分类</t-button>');
    expect(template).not.toContain('>新增第一件</view>');
    expect(template.indexOf('<t-tabs')).toBeLessThan(template.indexOf('<scroll-view'));
    expect(template).not.toContain('scroll-into-view="{{scrollIntoView}}"');
    expect(template).not.toContain('id="category-group-{{group.id}}"');
    expect(template).toContain(
      'wx:for="{{batchMode === \'items\' ? batchVisibleItems : visibleItems}}"'
    );
    expect(template).toContain('bind:tap="toggleRootSidebar"');
  });

  it('分类页通过两个明确入口直接进入对应批量模式', () => {
    expect(template).toContain('data-action="disable-root"');
    expect(template).toContain('data-action="delete-root"');
    expect(template).toContain('title="批量库存"');
    expect(template).toContain('title="批量分类"');
    expect(template).toContain('data-action="batch-items"');
    expect(template).toContain('data-action="batch-categories"');
    expect(template).not.toContain('data-action="batch-operations"');
    expect(source).toContain("batchMode: 'none' as BatchMode");
    expect(source).toContain("this.enterBatchMode('items')");
    expect(source).toContain("this.enterBatchMode('categories')");
    expect(source).not.toContain('switchBatchMode(');
    expect(source).not.toContain("wx.navigateTo({ url: '/pages/batch-stock/index' })");
    expect(template).not.toContain('<qyt-batch-operations');
    expect(template).not.toContain('class="inline-batch-status"');
    expect(template).not.toContain('class="batch-selection-toolbar"');
    expect(template).toContain('class="inline-batch-actions"');
    expect(template).toContain('bind:tap="exitBatchMode"');
    expect(template).toContain('icon="close"');
    expect(template).not.toContain('<t-checkbox-group');
    expect(template).not.toContain('class="batch-action-panel"');
    expect(template).not.toContain('data-action="batch-children"');
    expect(template.match(/<t-dialog/g)).toHaveLength(3);
  });

  it('物品列表与三列宫格使用对应的 TDesign 原生结构', () => {
    expect(template).toContain('class="root-view-buttons"');
    expect(template).toContain('wx:for="{{itemViewOptions}}"');
    expect(template).toContain('icon="{{item.icon}}"');
    expect(template).toContain('bind:tap="onItemViewButtonTap"');
    expect(template).toContain("theme=\"{{itemViewMode === item.value ? 'primary' : 'default'}}\"");
    expect(template).not.toContain('<t-segmented');
    expect(source).toContain('const ITEM_VIEW_OPTIONS');
    expect(source).not.toContain("action: 'toggle-view'");
    expect(template).toContain('<t-cell-group wx:if="{{itemViewMode === \'list\'}}"');
    expect(template).toContain('<t-grid wx:else column="3"');
    expect(template).not.toContain('stockItem.imageFileIds');
    expect(template).toContain('name="{{stockItem.iconName || \'layers\'}}"');
    expect(template).toContain('text="{{stockItem.name}}"');
    expect(
      template.match(/wx:for="\{\{batchMode === 'items' \? batchVisibleItems : visibleItems\}\}"/g)
    ).toHaveLength(2);
  });

  it('一级、二级和两类批量操作各自成组', () => {
    expect(template).toContain('<t-popup');
    expect(template).toContain('visible="{{rootMenuVisible}}"');
    expect(template).toContain('class="root-menu-view"');
    expect(template).toContain('一级 · {{selectedRootName}}');
    expect(template).toContain(
      "二级{{selectedGroup && selectedGroup.category ? ' · ' + selectedGroup.name : ''}}"
    );
    expect(template).toContain('bind:click="onRootMenuAction"');
    expect(template).not.toContain('<t-action-sheet');
    expect(template).not.toContain('items="{{rootActionItems}}"');
    expect(template).not.toContain('bind:selected="onRootActionSelected"');
    expect(source).toContain('rootMenuVisible');
    expect(source).not.toContain('buildRootActionItems');
    expect(source).not.toContain('rootActionItems');
    expect(template).toContain('data-action="edit-child"');
    expect(template).toContain('data-action="delete-child"');
    const batchSectionStart = template.indexOf('<view class="root-menu-section-title">批量</view>');
    const rootSectionStart = template.indexOf('一级 · {{selectedRootName}}');
    const childSectionStart = template.indexOf(
      "二级{{selectedGroup && selectedGroup.category ? ' · ' + selectedGroup.name : ''}}"
    );
    const batchSection = template.slice(batchSectionStart, rootSectionStart);
    const rootSection = template.slice(rootSectionStart, childSectionStart);
    const childSection = template.slice(childSectionStart, template.indexOf('</t-popup>'));
    expect(rootSection).toContain('data-action="edit-root"');
    expect(rootSection).toContain('data-action="disable-root"');
    expect(rootSection).toContain('data-action="delete-root"');
    expect(batchSection).toContain('data-action="batch-items"');
    expect(batchSection).toContain('data-action="batch-categories"');
    expect(rootSection).not.toContain('data-action="batch-items"');
    expect(rootSection).not.toContain('data-action="batch-categories"');
    expect(childSection).not.toContain('data-action="batch-items"');
    expect(childSection).not.toContain('data-action="batch-categories"');
    expect(childSection).toContain('data-action="edit-child"');
    expect(childSection).toContain('data-action="disable-child"');
    expect(childSection).toContain('data-action="delete-child"');
    expect(template).not.toContain('group-toolbar');
    expect(template).not.toContain('<t-popover');
    expect(style).not.toContain('.group-toolbar');
    expect(style).not.toContain('.item-view-switch');
    expect(style).not.toContain('.root-view-segmented');
    expect(style).toContain('.root-view-buttons');
    expect(template).not.toContain('class="root-menu-danger"');
    expect(style).not.toContain('.root-menu-danger');
    expect(style).toContain('.danger-cell');
  });

  it('分类页只显示物品身份与库存，完整档案进入详情查看', () => {
    expect(template).not.toContain('{{stockItem.internalCode}}');
    expect(template).not.toContain('{{stockItem.barcode}}');
    expect(template).not.toContain('editItem');
    expect(template).not.toContain('removeItem');
    expect(template).not.toContain('serializedStock');
    expect(template.match(/bind:click="onWorkbenchItemTap"/g)).toHaveLength(2);
    expect(source).toContain("if (this.data.batchMode === 'items')");
    expect(source).toContain('this.openItem(event)');
    expect(template).not.toContain('changeQuantity');
    expect(template).not.toContain('compact-quantity');
    expect(template).not.toContain('arrow="{{true}}"');
    expect(template).not.toContain('class="inventory-tile"');
  });

  it('批量数量只在物品选中后显示且库存动作一步提交', () => {
    expect(
      template.match(/wx:if="\{\{batchMode === 'items' && stockItem\.batchSelected\}\}"/g)
    ).toHaveLength(2);
    expect(template).toContain('data-type="inbound"');
    expect(template).toContain('data-type="outbound"');
    expect(template.match(/bind:tap="submitStockBatchByType"/g)).toHaveLength(2);
    expect(template).not.toContain('>执行</t-button>');
    expect(source).not.toContain('onBatchStockTypeTap(');
  });

  it('批量物品行使用紧凑透明勾选框，并在内容区展开大号步进器', () => {
    expect(template).toContain('class="batch-inline-check"');
    expect(template).toContain('block="{{false}}"');
    expect(template).toContain('borderless');
    expect(template).toContain('class="item-list-meta"');
    expect(template).toContain('库存 {{stockItem.quantity}}{{stockItem.unit}}');
    expect(template).not.toContain('slot="note" class="batch-stepper"');
    expect(template).toMatch(/class="batch-stepper"[\s\S]*?<t-stepper[\s\S]*?size="large"/);
    expect(template).toMatch(/class="batch-grid-stepper"[\s\S]*?<t-stepper[\s\S]*?size="small"/);
    expect(style).toMatch(/\.batch-inline-check[\s\S]*--td-checkbox-bg-color:\s*transparent/);
    expect(style).toMatch(/\.item-list-copy[\s\S]*flex-direction:\s*column/);
    expect(style).toContain('.item-list-meta');
  });

  it('新增物品入口位于全部和二级分类的列表或宫格末尾，不占用一级分类工具栏', () => {
    expect(template.match(/aria-label="新增物品"/g)).toHaveLength(2);
    expect(
      template.match(/wx:if="\{\{batchMode === 'none' && selectableChildCount > 0\}\}"/g)
    ).toHaveLength(2);
    expect(
      template.match(
        /data-category-id="\{\{selectedGroup && selectedGroup.category \? selectedGroup.id : ''\}\}"/g
      )
    ).toHaveLength(2);
    expect(template).toMatch(/class="[^"]*item-add-shell[^"]*list-item-icon"/);
    expect(template).toMatch(/class="[^"]*item-add-shell[^"]*grid-item-icon"/);
    expect(template).toContain('visibleItems.length === 0 && selectableChildCount === 0');
    expect(source).toContain(
      "const categoryId = String(event.currentTarget.dataset.categoryId ?? '');"
    );
    expect(source).toContain("void wx.navigateTo({ url: '/pages/item-form/index' });");
    expect(source).toContain(
      'url: `/pages/item-form/index?categoryId=${encodeURIComponent(categoryId)}`'
    );
    expect(style).toContain('.item-add-shell');
    expect(style).toContain('border: 2rpx dashed var(--qyt-border)');
    expect(template).not.toContain('aria-label="编辑二级分类"');
    expect(template).not.toContain('aria-label="停用二级分类"');
    expect(template).not.toContain('aria-label="删除二级分类"');
  });

  it('分类操作不依赖滚动区域内的浮层菜单', () => {
    expect(template).not.toContain('<t-popover');
    expect(source).not.toContain('groupMenuVisibleId');
    expect(source).not.toContain('openGroupMenu');
  });

  it('不覆盖 TDesign 组件内部结构样式', () => {
    expect(style).not.toMatch(/\.t-(?:side-bar|tabs)(?:__|--)/);
    expect(template).not.toMatch(/t-class-(?:item|active|track)=/);
    expect(style).not.toContain('.root-entry');
    expect(style).not.toContain('.sidebar-add');
  });

  it('隐藏原生标题栏并移除重复的页面标题块', () => {
    expect(config.navigationStyle).toBe('custom');
    expect(template).not.toContain('class="workbench-header"');
    expect(template).not.toContain('<view class="header-title">分类</view>');
    expect(template).toContain('{{appearanceStyle}}');
  });
});
