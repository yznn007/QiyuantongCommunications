import type { TrackingMode } from './core-types';
import { DomainError } from './errors';

export interface StockQuantityInput {
  trackingMode: TrackingMode;
  quantityAtomic: number;
  precision: number;
  batchCode?: string;
  serialNumber?: string;
}

function isNormalizedTrackingValue(value: string | undefined): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value === value.trim() &&
    value === value.toUpperCase()
  );
}

function trackingViolation(message: string): never {
  throw new DomainError('TRACKING_RULE_VIOLATION', `追踪规则：${message}`);
}

export function assertStockQuantity(input: StockQuantityInput): void {
  const { trackingMode, quantityAtomic, precision, batchCode, serialNumber } = input;
  if (
    !Number.isInteger(precision) ||
    precision < 0 ||
    precision > 6 ||
    !Number.isSafeInteger(quantityAtomic) ||
    quantityAtomic <= 0
  ) {
    trackingViolation('库存数量必须是与物料精度匹配的正安全整数');
  }

  if (trackingMode === 'none') {
    if (batchCode !== undefined || serialNumber !== undefined) {
      trackingViolation('不追踪库存不得包含批次号或序列号');
    }
    return;
  }

  if (trackingMode === 'batch') {
    if (!isNormalizedTrackingValue(batchCode) || serialNumber !== undefined) {
      trackingViolation('批次追踪库存必须包含规范化批次号且不得包含序列号');
    }
    return;
  }

  if (
    !isNormalizedTrackingValue(serialNumber) ||
    batchCode !== undefined ||
    quantityAtomic !== 10 ** precision
  ) {
    trackingViolation('序列号库存必须包含规范化序列号且数量为一个完整单位');
  }
}

export function assertStockItemArchivable(quantityAtomic: number): void {
  if (quantityAtomic !== 0) {
    throw new DomainError('ARCHIVE_CONFLICT', '归档库存项前数量必须为零');
  }
}
