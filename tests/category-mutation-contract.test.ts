import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const workspaceRoot = resolve(import.meta.dirname, '..');
const pageSource = readFileSync(
  resolve(workspaceRoot, 'miniprogram/pages/categories/index.ts'),
  'utf8'
);
const stateSource = readFileSync(
  resolve(workspaceRoot, 'miniprogram/pages/categories/workbench-state.ts'),
  'utf8'
);

describe('分类工作台 mutation 契约', () => {
  it('写操作使用返回实体更新快照，不再触发 loadUntilCurrent', () => {
    expect(pageSource).not.toContain('loadUntilCurrent');
    expect(stateSource).not.toContain('loadUntilCurrent');
    expect(pageSource).toContain('applyItemMutation');
    expect(pageSource).toContain('applyCategoryMutation');
  });
});
