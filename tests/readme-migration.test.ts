import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const readme = readFileSync(resolve(import.meta.dirname, '../README.md'), 'utf8');

describe('旧数据迁移说明', () => {
  it('明确无需批量改写并可逐项迁移一级直连物品', () => {
    expect(readme).toContain('无需批量改写');
    expect(readme).toContain('未分组物品');
    expect(readme).toMatch(/新建二级分类[\s\S]*编辑物品/);
  });

  it('说明分类事务注册表的自动初始化', () => {
    expect(readme).toContain('system_state');
    expect(readme).toContain('catalog_registry');
    expect(readme).toContain('首次分类写入时自动初始化');
  });
});
