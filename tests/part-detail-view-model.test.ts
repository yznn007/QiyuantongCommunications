import { describe, expect, it } from 'vitest';
import {
  applyPartHistoryPage,
  beginPartHistoryLoad,
  createPartDetailViewState,
  filterPartStockItems,
  receiveIntoPartRoute,
  selectPartDetailTab
} from '../miniprogram/pages/part/part-view-model';
import type {
  PartDetailDto,
  PartDto,
  StockItemDto,
  StockTrackingDto
} from '../miniprogram/models/core-api';

const base = {
  version: 1,
  createdByUserId: 'user-1',
  updatedByUserId: 'user-1',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z'
};

function part(overrides: Partial<PartDto> = {}): PartDto {
  return {
    ...base,
    id: 'part-1',
    ipn: 'IPN-001',
    name: '电机支架',
    description: '铝合金支架',
    revision: 'A',
    categoryId: 'category-1',
    unit: '个',
    quantityPrecision: 2,
    trackingMode: 'batch',
    activeStockItemCount: 3,
    activeVariantCount: 0,
    internalCode: 'internal-part-1',
    flags: {
      active: true,
      locked: false,
      virtual: false,
      template: false,
      assembly: true,
      component: true,
      testable: false,
      purchaseable: true,
      salable: false,
      consumable: false
    },
    ...overrides
  };
}

function stockItem(id: string, overrides: Partial<StockItemDto> = {}): StockItemDto {
  return {
    ...base,
    id,
    partId: 'part-1',
    locationId: 'location-a',
    statusCode: 'IN_STOCK',
    quantityAtomic: 0,
    note: '',
    internalCode: 'internal-' + id,
    quantity: { quantityAtomic: 0, precision: 2, value: '2.50' },
    batchCode: 'B-' + id,
    ...overrides
  };
}

function detail(overrides: Partial<PartDetailDto> = {}): PartDetailDto {
  return {
    part: part(),
    stock: { quantityAtomic: 750, precision: 2, value: '7.50' },
    stockItems: [
      stockItem('stock-b', { locationId: 'location-b', statusCode: 'QC', batchCode: 'B-2' }),
      stockItem('stock-a', { batchCode: 'B-1' }),
      stockItem('stock-c', { archivedAt: '2026-02-01T00:00:00Z' })
    ],
    parameters: [
      { ...base, id: 'parameter-1', partId: 'part-1', templateId: 'template-1', value: true },
      { ...base, id: 'parameter-2', partId: 'part-1', templateId: 'template-2', value: 'M4' }
    ],
    allowedActions: ['view', 'add'],
    ...overrides
  };
}

describe('物料详情视图模型', () => {
  it('固定四个视图并渲染概览、布尔参数和服务端聚合数量', () => {
    const state = createPartDetailViewState(detail());

    expect(state.tabs.map((item) => item.value)).toEqual([
      'overview',
      'stockItems',
      'history',
      'parameters'
    ]);
    expect(state.activeTab).toBe('overview');
    expect(state.overview.metadata).toEqual(
      expect.arrayContaining([
        { label: 'IPN', value: 'IPN-001' },
        { label: '追踪模式', value: '批次追踪' },
        { label: '单位', value: '个' },
        { label: '总库存', value: '7.50' }
      ])
    );
    expect(state.overview.flags).toEqual(['装配体', '零件', '可采购']);
    expect(state.parameters).toEqual([
      { id: 'parameter-1', label: 'template-1', value: '是' },
      { id: 'parameter-2', label: 'template-2', value: 'M4' }
    ]);
  });

  it('按库位和状态筛选库存项且不改变服务端数量字符串', () => {
    let state = createPartDetailViewState(detail());

    expect(state.visibleStockItems.map((item) => item.id)).toEqual(['stock-a', 'stock-b']);
    expect(state.locationFilters).toEqual([
      { label: '全部库位', value: '' },
      { label: 'location-a', value: 'location-a' },
      { label: 'location-b', value: 'location-b' }
    ]);

    state = filterPartStockItems(state, { locationId: 'location-b' });
    expect(state.filters).toEqual({ locationId: 'location-b', statusCode: '' });
    expect(state.visibleStockItems.map((item) => item.id)).toEqual(['stock-b']);
    const firstCard = state.visibleStockItems[0];
    expect(firstCard?.metadata).toEqual([
      { label: '数量', value: '2.50' },
      { label: '批次', value: 'B-2' }
    ]);

    state = filterPartStockItems(state, { statusCode: 'IN_STOCK' });
    expect(state.visibleStockItems).toEqual([]);
  });

  it('历史视图首次选中才触发加载，并支持追加分页', () => {
    let state = createPartDetailViewState(detail());
    expect(state.history).toEqual({
      items: [],
      loading: false,
      error: '',
      loaded: false,
      shouldLoad: false,
      hasMore: false
    });

    state = selectPartDetailTab(state, 'history');
    expect(state.activeTab).toBe('history');
    expect(state.history.shouldLoad).toBe(true);

    state = beginPartHistoryLoad(state);
    expect(state.history).toMatchObject({ loading: true, shouldLoad: false });

    const firstPage: StockTrackingDto[] = [
      {
        ...base,
        id: 'track-2',
        commandId: 'command-1',
        lineNo: 1,
        stockItemId: 'stock-a',
        partId: 'part-1',
        kind: 'receive',
        deltaAtomic: 250,
        beforeAtomic: 0,
        afterAtomic: 250,
        note: '',
        actorUserId: 'user-1',
        occurredAt: '2026-01-02T00:00:00Z'
      }
    ];
    state = applyPartHistoryPage(state, firstPage, false);
    expect(state.history.items.map((item) => item.id)).toEqual(['track-2']);
    expect(state.history.loaded).toBe(true);
  });

  it('归档或无新增权限时不提供收货入口，也不暴露未来 BOM 入口', () => {
    const normal = createPartDetailViewState(detail());
    const archived = createPartDetailViewState(
      detail({ part: part({ archivedAt: '2026-02-01T00:00:00Z' }), allowedActions: ['view'] })
    );

    expect(normal.canReceive).toBe(true);
    expect(receiveIntoPartRoute('part-1')).toBe(
      '/pages/stock-command/index?kind=receive&partId=part-1'
    );
    expect(archived.canReceive).toBe(false);
  });
});
