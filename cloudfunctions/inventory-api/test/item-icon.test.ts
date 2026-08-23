import { describe, expect, it } from 'vitest';
import type { Item } from '../src/domain/types';
import { serializeItem } from '../src/services/serializers';

function item(iconName?: string): Item {
  const now = new Date('2026-08-23T00:00:00.000Z');
  return {
    id: 'item-1',
    name: '测试物品',
    ...(iconName ? { iconName } : {}),
    categoryId: 'category-1',
    trackingMode: 'quantity',
    unit: '件',
    internalCode: 'ITEM-1',
    quantity: 0,
    imageFileIds: [],
    note: '',
    enabled: true,
    version: 1,
    createdAt: now,
    updatedAt: now
  };
}

describe('物品图标序列化', () => {
  it('旧数据缺少图标或存有无效图标时回退为 layers', () => {
    expect(serializeItem(item()).iconName).toBe('layers');
    expect(serializeItem(item('unknown-icon')).iconName).toBe('layers');
    expect(serializeItem(item('server')).iconName).toBe('server');
    expect(serializeItem(item('laptop')).iconName).toBe('laptop');
  });
});
