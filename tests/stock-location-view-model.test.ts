import { describe, expect, it } from 'vitest';
import { createLocationViewState } from '../miniprogram/pages/stock-location/location-view-model';
import type {
  StockItemDto,
  StockLocationDetailDto,
  StockLocationDto
} from '../miniprogram/models/core-api';

const base = {
  version: 1,
  createdByUserId: 'user-1',
  updatedByUserId: 'user-1',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z'
};

function location(
  id: string,
  name: string,
  overrides: Partial<StockLocationDto> = {}
): StockLocationDto {
  return {
    ...base,
    id,
    name,
    description: '',
    isExternal: false,
    isStructural: false,
    activeChildCount: 0,
    activeStockItemCount: 0,
    ...overrides
  };
}

function stockItem(
  id: string,
  partId: string,
  statusCode: string,
  value: string,
  overrides: Partial<StockItemDto> = {}
): StockItemDto {
  return {
    ...base,
    id,
    partId,
    locationId: 'location-child',
    statusCode,
    quantityAtomic: 0,
    note: '',
    internalCode: 'internal-' + id,
    quantity: { quantityAtomic: 0, precision: 2, value },
    ...overrides
  };
}

function detail(overrides: Partial<StockLocationDetailDto> = {}): StockLocationDetailDto {
  const current = location('location-child', 'A 区', { activeChildCount: 2 });
  return {
    location: current,
    ancestors: [location('location-root', '仓库')],
    childLocations: [
      location('location-b', 'B 区'),
      location('location-a', 'a 区', { isExternal: true })
    ],
    stockItems: [
      stockItem('stock-c', 'part-c', 'IN_STOCK', '3.50', { batchCode: 'B-2' }),
      stockItem('stock-a', 'part-a', 'QC', '1.25', { serialNumber: 'SN-1' }),
      stockItem('stock-b', 'part-a', 'IN_STOCK', '10.00')
    ],
    allowedActions: ['view', 'add'],
    ...overrides
  };
}

describe('库位详情视图模型', () => {
  it('组合祖先路径、排序子库位并保留服务端数量字符串', () => {
    const state = createLocationViewState(detail());

    expect(state.header).toMatchObject({
      id: 'location-child',
      title: 'A 区',
      subtitle: '内部库位',
      archived: false
    });
    expect(state.ancestorPath).toEqual([
      { id: 'location-root', label: '仓库' },
      { id: 'location-child', label: 'A 区' }
    ]);
    expect(state.childLocations.map((item) => item.id)).toEqual(['location-a', 'location-b']);
    expect(state.stockItems).toEqual([
      expect.objectContaining({
        id: 'stock-a',
        title: 'SN-1',
        metadata: [{ label: '数量', value: '1.25' }]
      }),
      expect.objectContaining({
        id: 'stock-b',
        title: 'part-a',
        metadata: [{ label: '数量', value: '10.00' }]
      }),
      expect.objectContaining({
        id: 'stock-c',
        title: 'B-2',
        metadata: [{ label: '数量', value: '3.50' }]
      })
    ]);
    expect(state.canReceive).toBe(true);
  });

  it('结构库位不提供收货入口并标注外部子库位', () => {
    const state = createLocationViewState(
      detail({ location: location('location-child', '结构区', { isStructural: true }) })
    );

    expect(state.canReceive).toBe(false);
    expect(state.childLocations[0]).toMatchObject({
      subtitle: '外部库位'
    });
  });

  it('归档库位进入只读状态且库存卡不再暴露打开动作', () => {
    const state = createLocationViewState(
      detail({
        location: location('location-child', '已归档区', { archivedAt: '2026-02-01T00:00:00Z' }),
        allowedActions: ['view']
      })
    );

    expect(state.header.archived).toBe(true);
    expect(state.canReceive).toBe(false);
    expect(state.stockItems.every((item) => item.actions.length === 0)).toBe(true);
  });
});
