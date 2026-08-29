import { describe, expect, it } from 'vitest';
import {
  applyLocationStockItemsPage,
  beginLocationStockItemsLoad,
  createLocationViewState
} from '../miniprogram/pages/stock-location/location-view-model';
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
    partName: '测试物料 ' + partId,
    partIpn: 'IPN-' + partId.toUpperCase(),
    locationId: 'location-child',
    statusCode,
    statusName: statusCode === 'QC' ? '质检' : '在库',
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
    const state = createLocationViewState(detail(), { canReceiveStock: true });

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
    expect(state.tabs.map((item) => item.value)).toEqual(['details', 'stockItems']);
    expect(state.childLocations.map((item) => item.id)).toEqual(['location-a', 'location-b']);
    expect(state.stockItems).toEqual([
      expect.objectContaining({
        id: 'stock-a',
        title: 'IPN-PART-A',
        subtitle: '测试物料 part-a · SN-1',
        value: '1.25'
      }),
      expect.objectContaining({
        id: 'stock-b',
        title: 'IPN-PART-A',
        subtitle: '测试物料 part-a · 未追踪库存',
        value: '10.00'
      }),
      expect.objectContaining({
        id: 'stock-c',
        title: 'IPN-PART-C',
        subtitle: '测试物料 part-c · B-2',
        value: '3.50'
      })
    ]);
    expect(state.canReceive).toBe(true);
    expect(state.canCreateChild).toBe(true);
    expect(state.canEdit).toBe(false);
    expect(state.canArchive).toBe(false);
  });

  it('按后端允许动作显示编辑与归档入口', () => {
    const state = createLocationViewState(
      detail({ allowedActions: ['view', 'add', 'change', 'delete'] })
    );

    expect(state.canEdit).toBe(true);
    expect(state.canArchive).toBe(true);
  });

  it('收货入口只由 StockItem.add 权限控制', () => {
    const state = createLocationViewState(detail(), { canReceiveStock: false });

    expect(state.canCreateChild).toBe(true);
    expect(state.canReceive).toBe(false);
  });

  it('追加库位库存项分页并去重', () => {
    const state = beginLocationStockItemsLoad(
      createLocationViewState(detail({ stockItemsNextCursor: 'stock-cursor-1' }), {
        canReceiveStock: true
      })
    );
    const next = applyLocationStockItemsPage(
      state,
      [
        stockItem('stock-a', 'part-a', 'QC', '1.25'),
        stockItem('stock-d', 'part-d', 'IN_STOCK', '4.00')
      ],
      ''
    );

    expect(next.stockItems.map((item) => item.id)).toEqual([
      'stock-a',
      'stock-b',
      'stock-c',
      'stock-d'
    ]);
    expect(next.stockItemsPage).toEqual({
      loading: false,
      error: '',
      nextCursor: '',
      hasMore: false
    });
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
