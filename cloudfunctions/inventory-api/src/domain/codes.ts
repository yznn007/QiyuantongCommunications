import { randomUUID } from 'node:crypto';

export function createId(): string {
  return randomUUID().replaceAll('-', '');
}

export function normalizeCode(value: string): string {
  return value.trim().toUpperCase();
}

export function createInternalCode(kind: 'ITEM' | 'DEVICE', now = new Date()): string {
  const day = now.toISOString().slice(0, 10).replaceAll('-', '');
  const suffix = randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase();
  return `QYT-${kind}-${day}-${suffix}`;
}
