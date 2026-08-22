import { randomUUID } from 'node:crypto';

const INTERNAL_QR = /^qyt:v1:(item|instance):([A-Za-z0-9_-]+)$/;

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

export function parseInternalQr(raw: string): ScanTargetLike | null {
  const match = INTERNAL_QR.exec(raw.trim());
  if (!match) return null;
  const kind = match[1];
  const id = match[2];
  if (!id || (kind !== 'item' && kind !== 'instance')) return null;
  return { kind, id };
}

export type ScanTargetLike = { kind: 'item' | 'instance'; id: string };
