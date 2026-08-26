export type QuantityValidationResult =
  | { ok: true; value: string }
  | { ok: false; reason: 'empty' | 'format' | 'precision' | 'precision-limit' };

const MAX_PRECISION = 6;

export function validateQuantityInput(input: string, precision: number): QuantityValidationResult {
  if (!Number.isSafeInteger(precision) || precision < 0 || precision > MAX_PRECISION) {
    return { ok: false, reason: 'precision-limit' };
  }

  const value = input.trim();
  if (!value) return { ok: false, reason: 'empty' };

  const match = /^(0|[1-9]\d*)(?:\.(\d+))?$/.exec(value);
  if (match === null) return { ok: false, reason: 'format' };

  const fraction = match[2] ?? '';
  if (fraction.length > precision) return { ok: false, reason: 'precision' };
  return { ok: true, value };
}
