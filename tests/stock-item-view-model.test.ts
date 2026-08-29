import { describe, expect, it } from 'vitest';
import {
  applyStockItemHistoryPage,
  beginStockItemHistoryLoad,
  createStockItemViewState,
  selectStockItemTab
} from '../miniprogram/pages/stock-item/item-view-model';
import type {
  PartDto,
  StockItemDetailDto,
  StockItemDto,
  StockLocationDto,
  StockStatusDto,
  StockTrackingDto
} from '../miniprogram/models/core-api';

const base = {
  version: 3,
  createdByUserId: 'user-1',
  updatedByUserId: 'user-1',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z'
};

function detail(overrides: Partial<StockItemDetailDto> = {}): StockItemDetailDto {
  const part: PartDto = {
    ...base,
    id: 'part-1',
    ipn: 'IPN-001',
    name: '螺栓',
    description: '',
    revision: 'A',
    unit: '个',
    quantityPrecision: 2,
    trackingMode: 'batch',
    activeStockItemCount: 1,
    activeVariantCount: 0,
    internalCode: 'internal-part',
    flags: {
      active: true,
      locked: false,
      virtual: false,
      template: false,
      assembly: false,
      component: true,
      testable: false,
      purchaseable: true,
      salable: false,
      consumable: false
    }
  };
  const location: StockLocationDto = {
    ...base,
    id: 'location-1',
    name: 'A 区',
    description: '',
    isExternal: false,
    isStructural: false,
    activeChildCount: 0,
    activeStockItemCount: 1
  };
  const status: StockStatusDto = {
    ...base,
    id: 'status-1',
    code: 'IN_STOCK',
    name: '在库',
    color: '#22c55e',
    isAvailable: true,
    isDefault: true,
    activeStockItemCount: 1
  };
  const stockItem: StockItemDto = {
    ...base,
    id: 'stock-1',
    partId: 'part-1',
    locationId: 'location-1',
    statusCode: 'IN_STOCK',
    quantityAtomic: 250,
    batchCode: 'B-001',
    note: '首批',
    internalCode: 'internal-stock',
    quantity: { quantityAtomic: 250, precision: 2, value: '2.50' }
  };

  return { stockItem, part, location, status, allowedActions: ['view', 'change'], ...overrides };
}

describe('库存实体详情视图模型', () => {
  it('展示数量、批次谱系和可用操作，并固定历史懒加载', () => {
    const state = createStockItemViewState(detail());

    expect(state.header).toMatchObject({ title: 'IPN-001', subtitle: '螺栓', status: '2.50 个' });
    expect(state.metadata).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'quantity', label: '数量', value: '2.50 个' }),
        expect.objectContaining({ id: 'batch', label: '批次号', value: 'B-001' }),
        expect.objectContaining({ id: 'note', label: '备注', value: '首批' })
      ])
    );
    expect(state.commandIds).toEqual(['add', 'remove', 'transfer', 'adjust', 'merge', 'count']);
    expect(state.commandSheetItems.map((item) => item.label)).toEqual([
      '入库增加',
      '出库扣减',
      '转移库位',
      '调整数量',
      '合并库存',
      '盘点计数'
    ]);
    expect(state.activeTab).toBe('overview');
    expect(selectStockItemTab(state, 'history').history.shouldLoad).toBe(true);
  });

  it('不可用状态或无变更权限时隐藏相应命令', () => {
    const unavailable = createStockItemViewState(
      detail({ status: { ...detail().status, isAvailable: false } })
    );
    const readonly = createStockItemViewState(detail({ allowedActions: ['view'] }));

    expect(unavailable.commandIds).not.toContain('remove');
    expect(unavailable.commandIds).not.toContain('transfer');
    expect(readonly.commandIds).toEqual([]);
  });

  it('序列号库存只允许整件移出、转移、调整和盘点', () => {
    const serialDetail = detail({
      part: { ...detail().part, trackingMode: 'serial', quantityPrecision: 0 },
      stockItem: {
        ...detail().stockItem,
        quantityAtomic: 1,
        quantity: { quantityAtomic: 1, precision: 0, value: '1' },
        serialNumber: 'SN-001'
      }
    });

    const state = createStockItemViewState(serialDetail);

    expect(state.commandIds).toEqual(['remove', 'transfer', 'adjust', 'count']);
    expect(state.commandIds).not.toContain('add');
    expect(state.commandIds).not.toContain('merge');
  });

  it('归档实体只读，历史首次选中才请求且可写入结果', () => {
    const state = createStockItemViewState(
      detail({
        stockItem: { ...detail().stockItem, archivedAt: '2026-02-01T00:00:00Z' },
        allowedActions: ['view']
      })
    );
    const historyState = selectStockItemTab(state, 'history');
    const loadingState = beginStockItemHistoryLoad(historyState);
    const tracking: StockTrackingDto = {
      ...base,
      id: 'track-1',
      commandId: 'command-1',
      lineNo: 1,
      stockItemId: 'stock-1',
      partId: 'part-1',
      kind: 'receive',
      deltaAtomic: 250,
      beforeAtomic: 0,
      afterAtomic: 250,
      note: '',
      actorUserId: 'user-1',
      occurredAt: '2026-01-02T01:00:00Z'
    };
    const loaded = applyStockItemHistoryPage(loadingState, [tracking], 'cursor-1');

    expect(state.readOnly).toBe(true);
    expect(loadingState.history.loading).toBe(true);
    expect(loaded.history.items.map((item) => item.id)).toEqual(['track-1']);
    expect(loaded.history.hasMore).toBe(true);
    expect(loaded.history.nextCursor).toBe('cursor-1');
  });
});
