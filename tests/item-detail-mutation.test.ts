import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Item, ItemDetail, StockMovement } from '../miniprogram/models/api';

const { callApiMock, showApiErrorMock } = vi.hoisted(() => ({
  callApiMock: vi.fn(),
  showApiErrorMock: vi.fn()
}));

vi.mock('../miniprogram/services/cloud-api', () => ({
  callApi: callApiMock,
  showApiError: showApiErrorMock
}));

interface DetailPageDefinition {
  data: Record<string, unknown>;
  onQuantityFocus(): void;
  onQuantityChange(event: { detail: { value: number | string } }): void;
  onQuantityBlur(event: { detail: { value: number | string } }): void;
  submitQuantity(value: number): Promise<void>;
}

interface DetailPageInstance extends DetailPageDefinition {
  setData(update: Record<string, unknown>): void;
}

const item: Item = {
  id: 'item-a',
  name: '手机膜',
  iconName: 'layers',
  categoryId: 'child-a',
  categoryName: '配件',
  trackingMode: 'quantity',
  unit: '张',
  internalCode: 'QYT-ITEM-A',
  quantity: 4,
  inStockCount: 0,
  imageFileIds: [],
  note: '',
  enabled: true,
  version: 3,
  createdAt: '2026-08-23T00:00:00.000Z',
  updatedAt: '2026-08-23T00:00:00.000Z'
};

const movement: StockMovement = {
  id: 'request-a',
  requestId: 'request-a',
  itemId: item.id,
  type: 'inbound',
  quantity: 3,
  beforeQuantity: 4,
  afterQuantity: 7,
  note: '',
  occurredAt: '2026-08-23T00:01:00.000Z'
};

async function createPage(): Promise<DetailPageInstance> {
  let definition: DetailPageDefinition | undefined;
  vi.stubGlobal('wx', {
    showToast: vi.fn().mockResolvedValue(undefined),
    navigateTo: vi.fn().mockResolvedValue(undefined)
  });
  vi.stubGlobal('Page', (value: DetailPageDefinition) => {
    definition = value;
  });
  vi.resetModules();
  await import('../miniprogram/pages/item-detail/index');
  if (!definition) throw new Error('详情页未注册');
  const data = structuredClone(definition.data);
  return {
    ...definition,
    data,
    setData(update) {
      for (const [key, value] of Object.entries(update)) {
        if (key === 'detail.item') {
          (data.detail as ItemDetail).item = value as Item;
        } else {
          data[key] = value;
        }
      }
    }
  };
}

describe('详情页数量步进器', () => {
  beforeEach(() => {
    callApiMock.mockReset();
    showApiErrorMock.mockReset();
  });

  it('直接编辑时等待失焦，再按差值写入库存流水', async () => {
    callApiMock.mockResolvedValue({
      ok: true,
      data: { item: { ...item, quantity: 7, version: 4 }, movement }
    });
    const page = await createPage();
    Object.assign(page.data, {
      detail: { item, instances: [], movements: [] },
      quantityDraft: 4,
      quantityInputFocused: false,
      quantitySubmitting: false,
      movements: []
    });

    page.onQuantityFocus();
    page.onQuantityChange({ detail: { value: 7 } });
    expect(callApiMock).not.toHaveBeenCalled();
    page.onQuantityBlur({ detail: { value: 7 } });
    await vi.waitFor(() => expect(callApiMock).toHaveBeenCalledTimes(1));

    expect(callApiMock).toHaveBeenCalledWith(
      'stock.quantity',
      { itemId: item.id, type: 'inbound', quantity: 3, expectedVersion: 3 },
      expect.any(String)
    );
    await vi.waitFor(() => expect(page.data.quantityDraft).toBe(7));
  });

  it('写入失败时恢复服务端确认的数量', async () => {
    callApiMock.mockResolvedValue({
      ok: false,
      error: { code: 'STATE_CONFLICT', message: '数据已变化' }
    });
    const page = await createPage();
    Object.assign(page.data, {
      detail: { item, instances: [], movements: [] },
      quantityDraft: 2,
      quantityInputFocused: false,
      quantitySubmitting: false
    });

    await page.submitQuantity(2);

    expect(page.data.quantityDraft).toBe(4);
    expect(showApiErrorMock).toHaveBeenCalledWith({
      code: 'STATE_CONFLICT',
      message: '数据已变化'
    });
  });
});
