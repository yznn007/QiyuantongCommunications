import { DomainError } from './errors';
import type { MovementType, TrackingMode } from './types';
import { normalizeCode } from './codes';
import { DEFAULT_ITEM_ICON_NAME, isItemIconName, type ItemIconName } from './item-icons';

export type UnknownRecord = Record<string, unknown>;

export function asRecord(value: unknown): UnknownRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new DomainError('VALIDATION_FAILED', '请求参数格式错误');
  }
  return value as UnknownRecord;
}

export function requiredString(value: unknown, message: string, maxLength = 100): string {
  if (typeof value !== 'string') throw new DomainError('VALIDATION_FAILED', message);
  const normalized = value.trim();
  if (!normalized) throw new DomainError('VALIDATION_FAILED', message);
  if (normalized.length > maxLength) {
    throw new DomainError('VALIDATION_FAILED', `内容不能超过 ${String(maxLength)} 个字符`);
  }
  return normalized;
}

export function optionalString(value: unknown, maxLength = 500): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new DomainError('VALIDATION_FAILED', '文本格式错误');
  const normalized = value.trim();
  if (normalized.length > maxLength) {
    throw new DomainError('VALIDATION_FAILED', `内容不能超过 ${String(maxLength)} 个字符`);
  }
  return normalized;
}

export function optionalCode(value: unknown): string | undefined {
  const raw = optionalString(value, 128);
  return raw ? normalizeCode(raw) : undefined;
}

export function itemIconName(value: unknown): ItemIconName {
  if (value === undefined || value === null || value === '') return DEFAULT_ITEM_ICON_NAME;
  if (!isItemIconName(value)) {
    throw new DomainError('VALIDATION_FAILED', '请选择有效的物品图标');
  }
  return value;
}

export function stringArray(value: unknown, maxItems = 6): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > maxItems) {
    throw new DomainError('VALIDATION_FAILED', '图片列表格式错误');
  }
  const result: string[] = [];
  for (const item of value as unknown[]) {
    if (typeof item !== 'string') {
      throw new DomainError('VALIDATION_FAILED', '图片列表格式错误');
    }
    const normalized = item.trim();
    if (normalized) result.push(normalized);
  }
  return result;
}

export function integer(value: unknown, message: string, minimum = 0): number {
  const number = typeof value === 'string' && value.trim() ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isInteger(number) || number < minimum) {
    throw new DomainError('VALIDATION_FAILED', message);
  }
  return number;
}

export function expectedVersion(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  return integer(value, '数据版本无效', 1);
}

export function trackingMode(value: unknown): TrackingMode {
  if (value !== 'quantity' && value !== 'serialized') {
    throw new DomainError('VALIDATION_FAILED', '请选择正确的库存管理模式');
  }
  return value;
}

export function movementType(value: unknown): MovementType {
  if (value !== 'inbound' && value !== 'outbound' && value !== 'adjustment') {
    throw new DomainError('VALIDATION_FAILED', '库存操作类型错误');
  }
  return value;
}

export function booleanValue(value: unknown, defaultValue = false): boolean {
  return typeof value === 'boolean' ? value : defaultValue;
}

export function assertVersion(actual: number, expected: number | undefined): void {
  if (expected !== undefined && actual !== expected) {
    throw new DomainError('STATE_CONFLICT', '数据已发生变化，请刷新后重试');
  }
}
