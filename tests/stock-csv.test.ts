import { describe, expect, it } from 'vitest';
import type { BatchStockResult } from '../miniprogram/models/api';
import { buildStockBatchCsv } from '../miniprogram/utils/stock-csv';

function batchResult(): BatchStockResult {
  return {
    type: 'inbound',
    entries: [
      {
        item: {
          id: 'item-1',
          name: '网线,超六类',
          categoryId: 'category-1',
          categoryName: '线材',
          unit: '条',
          internalCode: 'QYT-ITEM-1',
          barcode: '690000000001',
          quantity: 12,
          imageFileIds: [],
          note: '',
          enabled: true,
          version: 2,
          createdAt: '2026-08-25T00:00:00.000Z',
          updatedAt: '2026-08-25T01:02:03.000Z'
        },
        movement: {
          id: 'batch-1:1',
          requestId: 'batch-1:1',
          itemId: 'item-1',
          type: 'inbound',
          quantity: 2,
          beforeQuantity: 10,
          afterQuantity: 12,
          note: '到货\n已验收',
          occurredAt: '2026-08-25T01:02:03.000Z'
        }
      }
    ]
  };
}

describe('批次 CSV', () => {
  it('包含固定中文表头和完整库存字段', () => {
    const csv = buildStockBatchCsv(batchResult());
    const [header, row] = csv.split('\r\n');

    expect(header).toBe(
      '操作,物品,分类,内部编号,商品条码,数量,单位,操作前库存,操作后库存,操作时间,备注'
    );
    expect(row).toContain('入库,"网线,超六类",线材,QYT-ITEM-1,690000000001,2,条,10,12');
    expect(row).toContain('2026-08-25T01:02:03.000Z');
  });

  it('按 CSV 规则转义逗号、引号与换行', () => {
    const result = batchResult();
    const entry = result.entries[0];
    if (!entry) throw new Error('测试批次缺少物品');
    entry.item.name = '网线,"蓝色"';

    const csv = buildStockBatchCsv(result);

    expect(csv).toContain('"网线,""蓝色"""');
    expect(csv).toContain('"到货\n已验收"');
  });
});
