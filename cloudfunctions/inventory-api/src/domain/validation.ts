import { DomainError } from './errors';

export type PayloadRecord = Record<string, unknown>;

export function asRecord(value: unknown, label = '请求参数'): PayloadRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new DomainError('VALIDATION_FAILED', `${label}必须是对象`);
  }
  return value as PayloadRecord;
}

export function optionalString(
  value: unknown,
  label: string,
  maximumLength = 500
): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new DomainError('VALIDATION_FAILED', `${label}必须是字符串`);
  const normalized = value.trim();
  if (normalized.length > maximumLength) {
    throw new DomainError('VALIDATION_FAILED', `${label}不能超过 ${String(maximumLength)} 个字符`);
  }
  return normalized;
}

export function requiredString(value: unknown, label: string, maximumLength = 500): string {
  const normalized = optionalString(value, label, maximumLength);
  if (!normalized) throw new DomainError('VALIDATION_FAILED', `${label}不能为空`);
  return normalized;
}

export function optionalInteger(
  value: unknown,
  label: string,
  minimum = 0,
  maximum = Number.MAX_SAFE_INTEGER
): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    throw new DomainError('VALIDATION_FAILED', `${label}必须是有效整数`);
  }
  return value;
}

export function requiredInteger(
  value: unknown,
  label: string,
  minimum = 0,
  maximum = Number.MAX_SAFE_INTEGER
): number {
  const result = optionalInteger(value, label, minimum, maximum);
  if (result === undefined) throw new DomainError('VALIDATION_FAILED', `${label}不能为空`);
  return result;
}

export function optionalBoolean(value: unknown, label: string): boolean | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'boolean')
    throw new DomainError('VALIDATION_FAILED', `${label}必须是布尔值`);
  return value;
}

export function requiredBoolean(value: unknown, label: string): boolean {
  const result = optionalBoolean(value, label);
  if (result === undefined) throw new DomainError('VALIDATION_FAILED', `${label}不能为空`);
  return result;
}

export function optionalStringArray(
  value: unknown,
  label: string,
  maximumItems = 100,
  maximumItemLength = 500
): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || value.length > maximumItems) {
    throw new DomainError(
      'VALIDATION_FAILED',
      `${label}必须是长度不超过 ${String(maximumItems)} 的字符串数组`
    );
  }
  return value.map((item, index) =>
    requiredString(item, `${label}[${String(index)}]`, maximumItemLength)
  );
}

export function requiredStringArray(
  value: unknown,
  label: string,
  maximumItems = 100,
  maximumItemLength = 500
): string[] {
  const result = optionalStringArray(value, label, maximumItems, maximumItemLength);
  if (!result || result.length === 0)
    throw new DomainError('VALIDATION_FAILED', `${label}不能为空`);
  return result;
}

export function enumValue<Value extends string>(
  value: unknown,
  label: string,
  choices: readonly Value[]
): Value {
  if (typeof value !== 'string' || !(choices as readonly string[]).includes(value)) {
    throw new DomainError('VALIDATION_FAILED', `${label}无效`);
  }
  return value as Value;
}
