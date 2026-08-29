import { beforeEach, describe, expect, it, vi } from 'vitest';

const { callFunction } = vi.hoisted(() => ({
  callFunction: vi.fn()
}));

async function loadApi() {
  vi.resetModules();
  await import('../miniprogram/services/core-inventory-api');
  return import('../miniprogram/services/core-inventory-api');
}

function sentData(callIndex: number): Record<string, unknown> {
  const call = (callFunction.mock.calls as unknown as Array<[unknown]>)[callIndex]?.[0];
  const data = typeof call === 'object' && call !== null && 'data' in call ? call.data : {};
  return typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
}

describe('核心库存客户端', () => {
  beforeEach(() => {
    callFunction.mockReset();
    vi.stubGlobal('wx', {
      cloud: {
        callFunction
      }
    });
  });

  it('写入动作复用同一次请求 ID', async () => {
    callFunction.mockResolvedValue({
      result: { ok: true, data: { stockItemId: 'stock-1' } }
    });
    const api = await loadApi();
    const payload = { stockItemId: 'stock-1', quantity: '1', expectedVersion: 2 };

    const first = await api.coreInventoryApi.add({ requestId: 'request-1', payload });
    const second = await api.coreInventoryApi.add({ requestId: 'request-1', payload });

    expect(first.requestId).toBe('request-1');
    expect(second.requestId).toBe('request-1');
    expect(callFunction).toHaveBeenCalledTimes(2);
    expect(sentData(0)).toMatchObject({
      action: 'stock.add',
      requestId: 'request-1'
    });
    expect(sentData(1)).toMatchObject({
      action: 'stock.add',
      requestId: 'request-1'
    });
  });

  it('读取动作发送显式后端 action', async () => {
    callFunction.mockResolvedValue({
      result: { ok: true, data: { state: 'pendingInvite', openid: 'current-openid' } }
    });
    const api = await loadApi();

    await api.coreInventoryApi.bootstrap();

    expect(callFunction).toHaveBeenCalledWith({
      name: 'inventory-api',
      data: { action: 'bootstrap', payload: {} }
    });
  });

  it('分页读取发送游标和筛选条件', async () => {
    callFunction.mockResolvedValue({
      result: { ok: true, data: { items: [], nextCursor: 'next-1' } }
    });
    const api = await loadApi();

    await api.coreInventoryApi.listPartsPage({
      categoryId: 'cat-1',
      keyword: 'usb',
      cursor: 'cursor-1',
      limit: 20
    });
    await api.coreInventoryApi.listStockItemsPage({
      locationId: 'loc-1',
      cursor: 'cursor-2',
      limit: 20
    });

    expect(sentData(0)).toMatchObject({
      action: 'parts.page',
      payload: {
        categoryId: 'cat-1',
        keyword: 'usb',
        cursor: 'cursor-1',
        limit: 20
      }
    });
    expect(sentData(1)).toMatchObject({
      action: 'stockItems.page',
      payload: { locationId: 'loc-1', cursor: 'cursor-2', limit: 20 }
    });
  });

  it('写入动作缺省时生成请求 ID', async () => {
    callFunction.mockResolvedValue({
      result: { ok: true, data: { commandId: 'command-1', stockItem: { id: 'stock-1' } } }
    });
    const api = await loadApi();

    const result = await api.coreInventoryApi.receive({
      payload: { partId: 'part-1', locationId: 'loc-1', statusCode: 'ST', quantity: '1' }
    });

    expect(result.requestId).toMatch(/^\d+-\d{6}$/);
    expect(sentData(0).requestId).toBe(result.requestId);
  });

  it('保留后端错误并把传输异常映射为网络错误', async () => {
    const api = await loadApi();
    callFunction.mockResolvedValueOnce({
      result: { ok: false, error: { code: 'STOCK_INSUFFICIENT', message: '库存不足' } }
    });
    callFunction.mockRejectedValueOnce(new Error('offline'));

    await expect(
      api.coreInventoryApi.remove({
        requestId: 'request-2',
        payload: {
          stockItemId: 'stock-1',
          quantity: '99',
          expectedVersion: 1
        }
      })
    ).resolves.toEqual({
      ok: false,
      error: { code: 'STOCK_INSUFFICIENT', message: '库存不足' },
      requestId: 'request-2'
    });
    await expect(
      api.coreInventoryApi.remove({
        requestId: 'request-3',
        payload: {
          stockItemId: 'stock-1',
          quantity: '99',
          expectedVersion: 1
        }
      })
    ).resolves.toMatchObject({ ok: false, error: { code: 'NETWORK_ERROR' } });
  });
});
