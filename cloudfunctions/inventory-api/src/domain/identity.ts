import { createHash } from 'node:crypto';
import { DomainError } from './errors';

function compareUnicodeCodePoints(left: string, right: string): number {
  const leftPoints = Array.from(left);
  const rightPoints = Array.from(right);
  const length = Math.min(leftPoints.length, rightPoints.length);

  for (let index = 0; index < length; index += 1) {
    const comparison =
      (leftPoints[index]?.codePointAt(0) ?? 0) - (rightPoints[index]?.codePointAt(0) ?? 0);
    if (comparison !== 0) {
      return comparison;
    }
  }
  return leftPoints.length - rightPoints.length;
}

function stableJson(value: unknown, ancestors: Set<object>): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new DomainError('VALIDATION_FAILED', '幂等载荷不能包含非有限数字');
    }
    return JSON.stringify(value);
  }
  if (typeof value === 'undefined' || typeof value === 'function' || typeof value === 'symbol') {
    throw new DomainError('VALIDATION_FAILED', '幂等载荷包含不支持的值');
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new DomainError('VALIDATION_FAILED', '幂等载荷包含无效日期');
    }
    return JSON.stringify(value.toISOString());
  }
  if (typeof value !== 'object') {
    throw new DomainError('VALIDATION_FAILED', '幂等载荷包含不支持的值');
  }
  if (ancestors.has(value)) {
    throw new DomainError('VALIDATION_FAILED', '幂等载荷不能包含循环引用');
  }

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return `[${value.map((entry) => stableJson(entry, ancestors)).join(',')}]`;
    }

    const entries = Object.keys(value)
      .sort(compareUnicodeCodePoints)
      .map((key) => `${JSON.stringify(key)}:${stableJson(value[key as keyof object], ancestors)}`);
    return `{${entries.join(',')}}`;
  } finally {
    ancestors.delete(value);
  }
}

export function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function normalizeIdentityValue(value: string): string {
  const normalized = value.trim().toUpperCase();
  if (normalized.length === 0) {
    throw new DomainError('VALIDATION_FAILED', '身份标识不能为空');
  }
  return normalized;
}

export function createIdentityClaimId(
  kind: string,
  scope: string,
  normalizedValue: string
): string {
  return sha256(`${kind}\0${scope}\0${normalizedValue}`);
}

export function hashOpenid(openid: string): string {
  if (openid.length === 0) {
    throw new DomainError('VALIDATION_FAILED', 'OpenID 不能为空');
  }
  return sha256(openid);
}

export function stablePayloadHash(payload: unknown): string {
  return sha256(stableJson(payload, new Set<object>()));
}
