import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const pageDirectory = resolve(import.meta.dirname, '../miniprogram/pages/categories');
const template = readFileSync(resolve(pageDirectory, 'index.wxml'), 'utf8');
const style = readFileSync(resolve(pageDirectory, 'index.wxss'), 'utf8');
const config = JSON.parse(readFileSync(resolve(pageDirectory, 'index.json'), 'utf8')) as {
  navigationBarTitleText: string;
  usingComponents: Record<string, string>;
};

describe('分类工作台模板', () => {
  it('条件兜底分支与列表循环使用独立节点，保持 wx:else 紧邻 wx:if', () => {
    expect(template).not.toMatch(/<[^>]+\bwx:else\b[^>]+\bwx:for\b[^>]*>/);
    expect(template).not.toMatch(/<[^>]+\bwx:for\b[^>]+\bwx:else\b[^>]*>/);
  });

  it('注册并优先使用 TDesign 分类工作台组件', () => {
    expect(config.usingComponents).toMatchObject({
      't-side-bar': 'tdesign-miniprogram/side-bar/side-bar',
      't-side-bar-item': 'tdesign-miniprogram/side-bar-item/side-bar-item',
      't-tabs': 'tdesign-miniprogram/tabs/tabs',
      't-tab-panel': 'tdesign-miniprogram/tab-panel/tab-panel',
      't-segmented': 'tdesign-miniprogram/segmented/segmented',
      't-checkbox': 'tdesign-miniprogram/checkbox/checkbox',
      't-checkbox-group': 'tdesign-miniprogram/checkbox-group/checkbox-group',
      't-picker': 'tdesign-miniprogram/picker/picker',
      't-picker-item': 'tdesign-miniprogram/picker-item/picker-item',
      't-dialog': 'tdesign-miniprogram/dialog/dialog'
    });
  });

  it('使用可折叠一级侧栏、二级选项卡和滚动锚点', () => {
    expect(template).toContain('<t-side-bar');
    expect(template).toContain('bind:change="onRootCategoryClick"');
    expect(template).toContain('value="__add_root__"');
    expect(template).toContain('<t-tabs');
    expect(template).toContain('value="__add_child__"');
    expect(template.indexOf('<t-tabs')).toBeLessThan(template.indexOf('<scroll-view'));
    expect(template).toContain('scroll-into-view="{{scrollIntoView}}"');
    expect(template).toContain('id="category-group-{{group.id}}"');
    expect(template).toContain('bind:tap="toggleRootSidebar"');
  });

  it('提供分类停用、永久删除和二级分类批量归属操作', () => {
    expect(template).toContain('bind:tap="disableCategory"');
    expect(template).toContain('bind:tap="openDeleteDialog"');
    expect(template).toContain('<t-checkbox-group');
    expect(template).toContain('bind:tap="openTargetPicker"');
    expect(template).toContain('bind:tap="openPromoteDialog"');
    expect(template.match(/<t-dialog/g)).toHaveLength(2);
  });

  it('物品列表与双列宫格复用同一份数据循环', () => {
    expect(template).toContain('<t-segmented');
    expect(template).toContain('value="{{itemViewMode}}"');
    expect(template).toContain('bind:change="onItemViewChange"');
    expect(template.match(/wx:for="{{group\.items}}"/g)).toHaveLength(1);
    expect(style).toMatch(/\.item-stack\.grid\s*\{[^}]*grid-template-columns:\s*repeat\(2,/s);
    expect(style).not.toMatch(/grid-template-columns:\s*repeat\(3,/);
  });

  it('不覆盖 TDesign 组件内部结构样式', () => {
    expect(style).not.toMatch(/\.t-(?:side-bar|tabs|segmented)(?:__|--)/);
    expect(template).not.toMatch(/t-class-(?:item|active|track)=/);
    expect(style).not.toContain('.root-entry');
    expect(style).not.toContain('.sidebar-add');
  });

  it('统一使用“分类”作为页面标题', () => {
    expect(config.navigationBarTitleText).toBe('分类');
    expect(template).toContain('<view class="header-title">分类</view>');
  });
});
