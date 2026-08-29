import { describe, expect, it } from 'vitest';
import {
  beginStockCommandSubmit,
  buildStockCommandPayload,
  createStockCommandState,
  fieldsFor,
  serialQuantityLocked,
  updateSource,
  validateStockCommand
} from '../miniprogram/pages/stock-command/command-view-model';

function state(kind: import('../miniprogram/models/core-api').StockCommandKind, overrides = {}) {
  return createStockCommandState({
    kind,
    trackingMode: 'none',
    precision: 2,
    partId: 'part-1',
    stockItemId: 'stock-1',
    stocktakeId: 'stocktake-1',
    stocktakeLineId: 'line-1',
    stocktakeLineExpectedVersion: 4,
    availableQuantityAtomic: 250n,
    statusAvailable: true,
    ...overrides
  });
}

describe('库存命令表单矩阵', () => {
  it('按追踪模式和命令生成固定字段顺序', () => {
    expect(fieldsFor('none', 'receive')).toEqual(['locationId', 'statusCode', 'quantity']);
    expect(fieldsFor('batch', 'receive')).toEqual([
      'locationId',
      'statusCode',
      'quantity',
      'batchCode'
    ]);
    expect(fieldsFor('serial', 'receive')).toEqual([
      'locationId',
      'statusCode',
      'quantity',
      'serialNumber'
    ]);
    expect(fieldsFor('none', 'adjust')).toEqual(['quantity', 'reason']);
    expect(serialQuantityLocked('serial')).toBe(true);
    expect(serialQuantityLocked('batch')).toBe(false);
  });

  it('校验精度、序列号数量、不足数量和调整原因', () => {
    const serialReceive = validateStockCommand(
      state('receive', { trackingMode: 'serial', precision: 0 }),
      { locationId: 'loc-1', statusCode: 'IN_STOCK', quantity: '2', serialNumber: 'SN-1' }
    );
    expect(serialReceive).toMatchObject({ ok: false, errors: { quantity: '序列号数量必须为 1' } });

    const remove = validateStockCommand(state('remove'), { quantity: '3' });
    expect(remove).toMatchObject({ ok: false, errors: { quantity: '数量超过可用库存' } });

    const serialTransfer = createStockCommandState({
      kind: 'transfer',
      trackingMode: 'serial',
      precision: 0,
      stockItemId: 'serial-stock-1',
      stockItemVersion: 1,
      availableQuantityAtomic: 1n,
      statusAvailable: true
    });
    expect(serialTransfer.values.quantity).toBe('1');
    expect(
      validateStockCommand(serialTransfer, { toLocationId: 'loc-2', quantity: '0.5' })
    ).toMatchObject({ ok: false, errors: { quantity: '序列号数量必须为 1' } });

    const adjustEmptyReason = validateStockCommand(state('adjust'), {
      quantity: '2.5',
      reason: ' '
    });
    expect(adjustEmptyReason).toMatchObject({ ok: false, errors: { reason: '请填写原因' } });
  });

  it('构造合并、盘点请求并保留重试用的请求 ID', () => {
    let mergeState = state('merge');
    mergeState = updateSource(mergeState, 0, { stockItemId: 'source-1', expectedVersion: '2' });
    mergeState = updateSource(mergeState, 1, { stockItemId: 'source-2', expectedVersion: '5' });
    const merged = buildStockCommandPayload(mergeState, {
      sources: [
        { stockItemId: 'source-1', expectedVersion: '2' },
        { stockItemId: 'source-2', expectedVersion: '5' }
      ],
      toLocationId: 'location-2',
      note: '合并零散库存'
    });
    expect(merged).toEqual({
      ok: true,
      payload: {
        sourceStockItems: [
          { stockItemId: 'source-1', expectedVersion: 2 },
          { stockItemId: 'source-2', expectedVersion: 5 }
        ],
        toLocationId: 'location-2',
        note: '合并零散库存'
      }
    });

    const counted = buildStockCommandPayload(state('count'), {
      quantity: '2.50',
      reason: '实盘一致'
    });
    expect(counted).toEqual({
      ok: true,
      payload: {
        stocktakeId: 'stocktake-1',
        stocktakeLineId: 'line-1',
        quantity: '2.50',
        reason: '实盘一致'
      }
    });

    const prepared = beginStockCommandSubmit({ ...state('add'), requestId: 'request-1' });
    expect(prepared).toMatchObject({ requestId: 'request-1', submitting: true });
  });
});
