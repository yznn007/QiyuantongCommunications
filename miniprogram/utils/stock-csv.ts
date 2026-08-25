import type { BatchStockResult } from '../models/api';

function escapeCsvCell(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function buildStockBatchCsv(result: BatchStockResult): string {
  const rows: Array<Array<string | number>> = [
    [
      '操作',
      '物品',
      '分类',
      '内部编号',
      '商品条码',
      '数量',
      '单位',
      '操作前库存',
      '操作后库存',
      '操作时间',
      '备注'
    ]
  ];
  for (const { item, movement } of result.entries) {
    rows.push([
      result.type === 'inbound' ? '入库' : '出库',
      item.name,
      item.categoryName ?? '',
      item.internalCode,
      item.barcode ?? '',
      movement.quantity,
      item.unit,
      movement.beforeQuantity,
      movement.afterQuantity,
      movement.occurredAt,
      movement.note
    ]);
  }
  return rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}
