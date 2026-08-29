import { describe, expect, it } from 'vitest';
import {
  applyPartHistoryPage,
  applyPartStockItemsPage,
  beginPartStockItemsLoad,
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
    locationName: '一号库位',
    locationPath: '主仓 / 一号库位',
    statusName: '在库',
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
      stockItem('stock-b', {
        locationId: 'location-b',
        locationName: '二号库位',
        locationPath: '主仓 / 二号库位',
        statusCode: 'QC',
        statusName: '质检',
        batchCode: 'B-2'
      }),
      stockItem('stock-a', { batchCode: 'B-1' }),
      stockItem('stock-c', { archivedAt: '2026-02-01T00:00:00Z' })
    ],
    stockItemLocationFilters: [
      { value: 'location-a', label: '主仓 / 一号库位' },
      { value: 'location-b', label: '主仓 / 二号库位' }
    ],
    stockItemStatusFilters: [
      { value: 'IN_STOCK', label: '在库' },
      { value: 'QC', label: '质检' }
    ],
    parameters: [
      {
        ...base,
        id: 'parameter-1',
        partId: 'part-1',
        templateId: 'template-1',
        templateName: '是否防水',
        templateDescription: '是否具备防水能力',
        value: true
      },
      {
        ...base,
        id: 'parameter-2',
        partId: 'part-1',
        templateId: 'template-2',
        templateName: '额定电压',
        templateDescription: '额定输入电压',
        templateUnit: 'V',
        value: '12'
      }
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
      'parameters',
      'history'
    ]);
    expect(state.activeTab).toBe('overview');
    expect(state.stockLabel).toBe('7.50 个');
    expect(state.overview.metadata).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'ipn', label: '内部料号', value: 'IPN-001' }),
        expect.objectContaining({ id: 'tracking', label: '追踪模式', value: '批次追踪' }),
        expect.objectContaining({ id: 'unit', label: '计量单位', value: '个' }),
        expect.objectContaining({ id: 'stock', label: '可用库存', value: '7.50 个' })
      ])
    );
    expect(state.overview.flags).toEqual(['装配体', '零件']);
    expect(state.parameters).toEqual([
      {
        id: 'parameter-1',
        label: '是否防水',
        description: '是否具备防水能力',
        value: '是'
      },
      {
        id: 'parameter-2',
        label: '额定电压',
        description: '额定输入电压',
        value: '12 V'
      }
    ]);
  });

  it('按库位和状态筛选库存项且不改变服务端数量字符串', () => {
    let state = createPartDetailViewState(detail({ stockItemsNextCursor: 'stock-cursor-1' }));

    expect(state.stockItemsPage).toEqual({
      loading: false,
      error: '',
      nextCursor: 'stock-cursor-1',
      hasMore: true
    });

    expect(state.visibleStockItems.map((item) => item.id)).toEqual(['stock-a', 'stock-b']);
    expect(state.locationFilters).toEqual([
      { label: '全部库位', value: '' },
      { label: '主仓 / 一号库位', value: 'location-a' },
      { label: '主仓 / 二号库位', value: 'location-b' }
    ]);
    expect(state.statusFilters).toEqual([
      { label: '全部状态', value: '' },
      { label: '在库', value: 'IN_STOCK' },
      { label: '质检', value: 'QC' }
    ]);

    state = filterPartStockItems(state, { locationId: 'location-b' });
    expect(state.filters).toEqual({ locationId: 'location-b', statusCode: '' });
    expect(state.visibleStockItems.map((item) => item.id)).toEqual(['stock-b']);
    const firstCard = state.visibleStockItems[0];
    expect(firstCard?.value).toBe('2.50');
    expect(firstCard?.metadata).toEqual([{ label: '批次', value: 'B-2' }]);

    state = filterPartStockItems(state, { statusCode: 'IN_STOCK' });
    expect(state.visibleStockItems).toEqual([]);
  });

  it('追加 Part 库存项分页并去重', () => {
    const state = beginPartStockItemsLoad(
      createPartDetailViewState(detail({ stockItemsNextCursor: 'stock-cursor-1' }))
    );
    const next = applyPartStockItemsPage(
      state,
      [stockItem('stock-a'), stockItem('stock-d', { locationName: '三号库位' })],
      ''
    );

    expect(next.allStockItems.map((item) => item.id)).toEqual(['stock-b', 'stock-a', 'stock-d']);
    expect(next.stockItemsPage).toEqual({
      loading: false,
      error: '',
      nextCursor: '',
      hasMore: false
    });
  });

  it('历史视图首次选中才触发加载，并支持追加分页', () => {
    let state = createPartDetailViewState(detail());
    expect(state.history).toEqual({
      items: [],
      loading: false,
      error: '',
      loaded: false,
      shouldLoad: false,
      hasMore: false,
      nextCursor: ''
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
    state = applyPartHistoryPage(state, firstPage, 'cursor-1');
    expect(state.history.items.map((item) => item.id)).toEqual(['track-2']);
    expect(state.history.loaded).toBe(true);
    expect(state.history.hasMore).toBe(true);
    expect(state.history.nextCursor).toBe('cursor-1');
  });

  it('归档或无新增权限时不提供收货入口，也不暴露未来 BOM 入口', () => {
    const normal = createPartDetailViewState(detail(), { canReceiveStock: true });
    const archived = createPartDetailViewState(
      detail({ part: part({ archivedAt: '2026-02-01T00:00:00Z' }), allowedActions: ['view'] })
    );

    expect(normal.canReceive).toBe(true);
    expect(normal.canEdit).toBe(false);
    expect(receiveIntoPartRoute('part-1')).toBe(
      '/pages/stock-command/index?kind=receive&partId=part-1'
    );
    expect(archived.canReceive).toBe(false);
  });

  it('物料编辑看 Part.change，收货看 StockItem.add', () => {
    const state = createPartDetailViewState(detail({ allowedActions: ['view', 'change'] }), {
      canReceiveStock: false
    });

    expect(state.canEdit).toBe(true);
    expect(state.canReceive).toBe(false);
  });
});
