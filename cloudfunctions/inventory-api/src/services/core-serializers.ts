import type {
  ArchivedRecord,
  AuditedRecord,
  Part,
  PartParameter,
  StockLocation,
  StockStatus,
  StockTracking,
  StockItem
} from '../domain/core-types';
import { formatQuantityAtomic } from '../domain/quantity';

export type CoreInternalCodeKind = 'stockItem' | 'part';

export interface QuantityDto {
  quantityAtomic: number;
  precision: number;
  value: string;
}

function serializeDates<Record extends AuditedRecord & ArchivedRecord>(record: Record) {
  return {
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    ...(record.archivedAt === undefined ? {} : { archivedAt: record.archivedAt.toISOString() })
  };
}

export function createCoreInternalCode(kind: CoreInternalCodeKind, id: string): string {
  const tag = kind === 'stockItem' ? 'S' : 'P';
  return `QYT:V1:${tag}:${Buffer.from(id, 'utf8').toString('base64url')}`;
}

export function parseCoreInternalCode(
  value: string
): { kind: CoreInternalCodeKind; id: string } | null {
  const match = /^qyt:v1:([sp]):([A-Za-z0-9_-]+)$/i.exec(value.trim());
  if (!match) return null;
  const tag = match[1]?.toUpperCase();
  const encodedId = match[2];
  if (!encodedId) return null;
  const id = Buffer.from(encodedId, 'base64url').toString('utf8');
  if (!id || Buffer.from(id, 'utf8').toString('base64url') !== encodedId) return null;
  return { kind: tag === 'S' ? 'stockItem' : 'part', id };
}

export function serializeQuantity(quantityAtomic: number, precision: number): QuantityDto {
  return {
    quantityAtomic,
    precision,
    value: formatQuantityAtomic(quantityAtomic, precision)
  };
}

export function serializePart(part: Part) {
  return {
    ...part,
    internalCode: createCoreInternalCode('part', part.id),
    ...serializeDates(part)
  };
}

export function serializeStockItem(stockItem: StockItem, precision: number) {
  return {
    ...stockItem,
    internalCode: createCoreInternalCode('stockItem', stockItem.id),
    quantity: serializeQuantity(stockItem.quantityAtomic, precision),
    ...serializeDates(stockItem)
  };
}

export function serializeStockTracking(stockTracking: StockTracking) {
  return {
    ...stockTracking,
    createdAt: stockTracking.createdAt.toISOString(),
    updatedAt: stockTracking.updatedAt.toISOString(),
    occurredAt: stockTracking.occurredAt.toISOString()
  };
}

export function serializePartParameter(partParameter: PartParameter) {
  return { ...partParameter, ...serializeDates(partParameter) };
}

export function serializeStockLocation(stockLocation: StockLocation) {
  return { ...stockLocation, ...serializeDates(stockLocation) };
}

export function serializeStockStatus(stockStatus: StockStatus) {
  return { ...stockStatus, ...serializeDates(stockStatus) };
}
