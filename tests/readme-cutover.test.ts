import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const readme = readFileSync(resolve(import.meta.dirname, '../README.md'), 'utf8');

describe('核心库存切换说明', () => {
  it('要求新集合、一次性所有者初始化和前端同步切换', () => {
    expect(readme).toContain('INITIAL_OWNER_OPENID');
    expect(readme).toContain('Part → StockItem → StockTracking');
    expect(readme).toContain('必须与新前端同时切换');
    expect(readme).not.toContain('ADMIN_OPENID');
    expect(readme).not.toContain('item_instances');
  });
});
