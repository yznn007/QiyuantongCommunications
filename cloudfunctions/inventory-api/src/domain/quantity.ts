import { DomainError } from './errors';

function assertPrecision(precision: number): void {
  if (!Number.isInteger(precision) || precision < 0 || precision > 6) {
    throw new DomainError('VALIDATION_FAILED', '数量精度无效');
  }
}

export function parseQuantityAtomic(value: unknown, precision: number): number {
  assertPrecision(precision);
  if (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value)) {
    throw new DomainError('VALIDATION_FAILED', '数量必须是非负十进制字符串');
  }

  const [wholeText, fractionText = ''] = value.split('.');
  if (fractionText.length > precision) {
    throw new DomainError('VALIDATION_FAILED', '数量小数位超过物料精度');
  }

  const scale = 10 ** precision;
  const whole = Number(wholeText);
  const fraction = Number(fractionText.padEnd(precision, '0'));
  const atomic = whole * scale + fraction;
  if (!Number.isSafeInteger(atomic)) {
    throw new DomainError('VALIDATION_FAILED', '数量超过安全整数范围');
  }
  return atomic;
}

export function formatQuantityAtomic(quantityAtomic: number, precision: number): string {
  assertPrecision(precision);
  if (!Number.isSafeInteger(quantityAtomic) || quantityAtomic < 0) {
    throw new DomainError('VALIDATION_FAILED', '数量必须是非负安全整数');
  }

  if (precision === 0) {
    return String(quantityAtomic);
  }

  const scale = 10 ** precision;
  const whole = Math.floor(quantityAtomic / scale);
  const fraction = String(quantityAtomic % scale).padStart(precision, '0');
  return `${String(whole)}.${fraction}`;
}
