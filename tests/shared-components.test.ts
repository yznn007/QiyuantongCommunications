import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
const componentsRoot = resolve(root, 'miniprogram/components');

const COMPONENTS = [
  'entity-card',
  'detail-hero',
  'empty-state',
  'hierarchy-path',
  'permission-actions',
  'quantity-field',
  'tracking-timeline'
] as const;

function readComponent(name: string, file: string): string {
  return readFileSync(resolve(componentsRoot, name, file), 'utf8');
}

function propertiesOf(name: string): Set<string> {
  const source = ts.createSourceFile(
    resolve(componentsRoot, name, 'index.ts'),
    readComponent(name, 'index.ts'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS
  );
  const keys = new Set<string>();
  const visit = (node: ts.Node): void => {
    const options = ts.isCallExpression(node) ? node.arguments[0] : undefined;
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'Component' &&
      options !== undefined &&
      ts.isObjectLiteralExpression(options)
    ) {
      for (const property of options.properties) {
        if (
          ts.isPropertyAssignment(property) &&
          ts.isIdentifier(property.name) &&
          property.name.text === 'properties' &&
          ts.isObjectLiteralExpression(property.initializer)
        ) {
          for (const item of property.initializer.properties) {
            if (ts.isPropertyAssignment(item) && ts.isIdentifier(item.name))
              keys.add(item.name.text);
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return keys;
}

describe('库存共享组件', () => {
  it.each(COMPONENTS)('%s 包含完整小程序组件四件套', (name) => {
    for (const extension of ['ts', 'json', 'wxml', 'wxss']) {
      expect(existsSync(resolve(componentsRoot, name, `index.${extension}`))).toBe(true);
    }
  });

  it('实体卡暴露摘要、动作与归档状态', () => {
    const properties = propertiesOf('entity-card');
    expect([...properties]).toEqual(
      expect.arrayContaining([
        'title',
        'subtitle',
        'image',
        'icon',
        'value',
        'metadata',
        'actions',
        'archived'
      ])
    );
    expect(readComponent('entity-card', 'index.wxml')).toContain('bindtap="onTap"');
    expect(readComponent('entity-card', 'index.wxml')).toContain('catch:tap="onAction"');
  });

  it('实体详情摘要覆盖图片、状态和可点击关联', () => {
    const properties = propertiesOf('detail-hero');
    expect([...properties]).toEqual(
      expect.arrayContaining(['title', 'subtitle', 'description', 'image', 'icon', 'status'])
    );
    const template = readComponent('detail-hero', 'index.wxml');
    expect(template).toContain('<t-image');
    expect(template).toContain('<t-tag');
  });

  it('数量输入使用字符串变更事件并执行精度校验', () => {
    const properties = propertiesOf('quantity-field');
    expect([...properties]).toEqual(expect.arrayContaining(['value', 'precision', 'disabled']));
    const source = readComponent('quantity-field', 'index.ts');
    expect(source).toContain("emit('change'");
    expect(source).toContain('validateQuantityInput');
  });

  it('权限动作统一触发 action 且禁用态生效', () => {
    const properties = propertiesOf('permission-actions');
    expect([...properties]).toEqual(expect.arrayContaining(['actions', 'disabled']));
    expect(readComponent('permission-actions', 'index.wxml')).toContain('bindtap="onAction"');
    expect(readComponent('permission-actions', 'index.wxss')).toMatch(/min-height:\s*88rpx/);
  });

  it('追溯记录只渲染格式化数量、动作名称和移动端时间', () => {
    expect(propertiesOf('tracking-timeline').has('items')).toBe(true);
    const template = readComponent('tracking-timeline', 'index.wxml');
    expect(template).toContain('{{item.title}}');
    expect(template).toContain('{{item.time}}');
    expect(template).toContain('{{item.delta}}');
    expect(template).not.toContain('{{item.occurredAt}}');
    expect(template).not.toContain('{{item.deltaAtomic}}');
  });

  it('层级路径支持祖先点击', () => {
    expect(propertiesOf('hierarchy-path').has('path')).toBe(true);
    expect(readComponent('hierarchy-path', 'index.wxml')).toContain('bindtap="onSelect"');
  });

  it('空状态覆盖四类业务状态并支持重试', () => {
    const properties = propertiesOf('empty-state');
    expect([...properties]).toEqual(
      expect.arrayContaining(['state', 'title', 'description', 'retryText'])
    );
    const template = readComponent('empty-state', 'index.wxml');
    for (const state of ['empty', 'forbidden', 'archived', 'error']) {
      expect(template).toContain(state);
    }
    expect(template).toContain('bindtap="onRetry"');
  });
});
