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
      't-segmented': 'tdesign-miniprogram/segmented/segmented',
      't-action-sheet': 'tdesign-miniprogram/action-sheet/action-sheet',
      't-popover': 'tdesign-miniprogram/popover/popover',
      't-checkbox': 'tdesign-miniprogram/checkbox/checkbox',
      't-checkbox-group': 'tdesign-miniprogram/checkbox-group/checkbox-group',
      't-picker': 'tdesign-miniprogram/picker/picker',
      't-picker-item': 'tdesign-miniprogram/picker-item/picker-item',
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
    expect(toggleRowContent).toContain('bind:tap="openRootActionSheet"');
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
    expect(template).toContain('wx:if="{{tabsVisible}}"');
    expect(template).toContain('wx:for="{{groupTabs}}"');
    expect(template).not.toContain('<t-tab-panel value="__add_child__"');
    expect(template).not.toContain('>新增一级分类</t-button>');
    expect(template).not.toContain('>新增第一件</view>');
    expect(template.indexOf('<t-tabs')).toBeLessThan(template.indexOf('<scroll-view'));
    expect(template).not.toContain('scroll-into-view="{{scrollIntoView}}"');
    expect(template).not.toContain('id="category-group-{{group.id}}"');
    expect(template).toContain('wx:for="{{visibleItems}}"');
    expect(template).toContain('bind:tap="toggleRootSidebar"');
  });

  it('提供分类停用、永久删除和二级分类批量归属操作', () => {
    expect(template).toContain('bind:tap="disableCategory"');
    expect(template).toContain('bind:tap="openDeleteDialog"');
    expect(template).toContain('<t-checkbox-group');
    expect(template).toContain('bind:tap="openTargetPicker"');
    expect(template).toContain('bind:tap="openDetachDialog"');
    expect(template).toContain('bind:tap="openBatchDeleteDialog"');
    expect(template).toContain('保留为无一级归属');
    expect(template).toContain('直接删除');
    expect(template.match(/<t-dialog/g)).toHaveLength(3);
  });

  it('物品列表与三列宫格使用对应的 TDesign 原生结构', () => {
    expect(template).toContain('<t-segmented');
    expect(template).toContain('value="{{itemViewMode}}"');
    expect(template).toContain('bind:change="onItemViewChange"');
    expect(template).toContain('<t-cell-group wx:elif="{{itemViewMode === \'list\'}}"');
    expect(template).toContain('<t-grid wx:else column="3"');
    expect(template).not.toContain('stockItem.imageFileIds');
    expect(template).toContain('name="{{stockItem.iconName || \'layers\'}}"');
    expect(template).toContain('text="{{stockItem.name}}"');
    expect(template.match(/wx:for="{{visibleItems}}"/g)).toHaveLength(2);
    expect(style).toContain('--td-segmented-bg-color: var(--qyt-surface-muted)');
    expect(style).toContain('--td-segmented-item-active-bg: var(--qyt-brand)');
  });

  it('一级分类摘要与视图切换位于同一行，一级管理使用 TDesign 操作面板', () => {
    expect(template).toContain('group-toolbar-main');
    expect(template).toContain('<t-action-sheet');
    expect(template).toContain('items="{{rootActionItems}}"');
    expect(template).toContain('bind:selected="onRootActionSelected"');
    expect(source).toContain('rootActionSheetVisible');
    expect(source).toContain('if (this.data.rootActionItems[actionIndex]?.disabled) return;');
    const toolbarStart = template.indexOf('<view class="group-toolbar group-toolbar-main">');
    const tabsStart = template.indexOf('<t-tabs', toolbarStart);
    const toolbar = template.slice(toolbarStart, tabsStart);
    expect(toolbar).not.toContain('aria-label="管理一级分类"');
    expect(template).not.toContain('class="group-toolbar-controls"');
    expect(template).not.toContain('class="root-manage-actions"');
    expect(style).not.toContain('.group-toolbar-controls');
    expect(style).not.toContain('.root-manage-actions');
  });

  it('分类页只显示物品身份与库存，完整档案进入详情查看', () => {
    expect(template).not.toContain('{{stockItem.internalCode}}');
    expect(template).not.toContain('{{stockItem.barcode}}');
    expect(template).not.toContain('editItem');
    expect(template).not.toContain('removeItem');
    expect(template).not.toContain('serializedStock');
    expect(template.match(/bind:click="openItem"/g)).toHaveLength(2);
    expect(template).not.toContain('changeQuantity');
    expect(template).not.toContain('compact-quantity');
    expect(template).not.toContain('arrow="{{true}}"');
    expect(template).not.toContain('class="inventory-tile"');
  });

  it('新增物品入口位于全部和二级分类的列表或宫格末尾，不占用一级分类工具栏', () => {
    expect(template).toContain('aria-label="管理二级分类"');
    expect(template).toContain('bind:tap="openGroupMenu"');
    expect(template).toContain('wx:if="{{selectedGroup && selectedGroup.category && !batchMode}}"');
    expect(template).toContain('<t-checkbox-group\n          wx:elif="{{batchMode}}"');
    const toolbarStart = template.indexOf('<view class="group-toolbar-actions">');
    const tabsStart = template.indexOf('<t-tabs', toolbarStart);
    const toolbar = template.slice(toolbarStart, tabsStart);
    expect(toolbar).not.toContain('aria-label="新增物品"');
    expect(template.match(/aria-label="新增物品"/g)).toHaveLength(2);
    expect(template.match(/wx:if="\{\{selectableChildCount > 0 && !batchMode\}\}"/g)).toHaveLength(
      2
    );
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

  it('分类操作菜单使用视口定位，避免在滚动区域中越界裁剪', () => {
    expect(template.match(/<t-popover[\s\S]*?fixed="\{\{true\}\}"[\s\S]*?>/g)).toHaveLength(1);
  });

  it('不覆盖 TDesign 组件内部结构样式', () => {
    expect(style).not.toMatch(/\.t-(?:side-bar|tabs|segmented)(?:__|--)/);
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
