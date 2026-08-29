import type {
  AdjustStockPayload,
  ChangeStockPayload,
  CountStocktakePayload,
  MergeStockPayload,
  ReceiveStockPayload,
  StockCommandKind,
  TrackingMode,
  TransferStockPayload
} from '../../models/core-api';
import { createRequestId } from '../../utils/request-id';

export type StockCommandField =
  | 'sources'
  | 'locationId'
  | 'statusCode'
  | 'quantity'
  | 'batchCode'
  | 'serialNumber'
  | 'toLocationId'
  | 'reason'
  | 'note';

export type StockSourceInput = {
  stockItemId: string;
  expectedVersion: string;
};

export interface StockCommandInput {
  kind: StockCommandKind;
  trackingMode: TrackingMode;
  precision: number;
  partId?: string;
  stockItemId?: string;
  stockItemVersion?: number;
  stocktakeId?: string;
  stocktakeLineId?: string;
  stocktakeLineExpectedVersion?: number;
  availableQuantityAtomic?: bigint;
  statusAvailable?: boolean;
}

export interface StockCommandState extends StockCommandInput {
  fields: StockCommandField[];
  values: Partial<Record<Exclude<StockCommandField, 'sources'>, string>>;
  sources: StockSourceInput[];
  requestId?: string | undefined;
  submitting: boolean;
}

type FieldValues = Partial<Record<Exclude<StockCommandField, 'sources'>, string>>;
type ValidationResult =
  | { ok: true; values: FieldValues }
  | { ok: false; errors: Partial<Record<StockCommandField | 'sources' | 'form', string>> };
type BuildResult =
  | {
      ok: true;
      payload:
        | ReceiveStockPayload
        | ChangeStockPayload
        | TransferStockPayload
        | AdjustStockPayload
        | MergeStockPayload
        | CountStocktakePayload;
    }
  | { ok: false; errors: Partial<Record<StockCommandField | 'sources' | 'form', string>> };

const FIELD_LABELS: Record<StockCommandField, string> = {
  sources: '合并来源',
  locationId: '库位',
  statusCode: '库存状态',
  quantity: '数量',
  batchCode: '批次号',
  serialNumber: '序列号',
  toLocationId: '目标库位',
  reason: '原因',
  note: '备注'
};

function requiredFields(kind: StockCommandKind, mode: TrackingMode): StockCommandField[] {
  if (kind === 'receive') {
    const fields: StockCommandField[] = ['locationId', 'statusCode', 'quantity'];
    if (mode === 'batch') return [...fields, 'batchCode'];
    if (mode === 'serial') return [...fields, 'serialNumber'];
    return fields;
  }
  if (kind === 'add' || kind === 'remove') return ['quantity', 'note'];
  if (kind === 'transfer') return ['toLocationId', 'quantity', 'note'];
  if (kind === 'adjust') return ['quantity', 'reason'];
  if (kind === 'merge') return ['sources', 'toLocationId', 'note'];
  return ['quantity', 'reason'];
}

export function fieldsFor(mode: TrackingMode, kind: StockCommandKind): StockCommandField[] {
  return requiredFields(kind, mode);
}

export function serialQuantityLocked(mode: TrackingMode): boolean {
  return mode === 'serial';
}

function requiresOneSerialUnit(kind: StockCommandKind): boolean {
  return kind === 'receive' || kind === 'remove' || kind === 'transfer' || kind === 'count';
}

export function createStockCommandState(input: StockCommandInput): StockCommandState {
  return {
    ...input,
    fields: requiredFields(input.kind, input.trackingMode),
    values:
      input.trackingMode === 'serial' && requiresOneSerialUnit(input.kind) ? { quantity: '1' } : {},
    sources:
      input.kind === 'merge'
        ? [
            { stockItemId: '', expectedVersion: '' },
            { stockItemId: '', expectedVersion: '' }
          ]
        : [],
    submitting: false
  };
}

function atomic(value: string, precision: number): bigint | null {
  const match = /^(0|[1-9]\d*)(?:\.(\d+))?$/.exec(value.trim());
  if (!match || !Number.isSafeInteger(precision) || precision < 0 || precision > 6) return null;
  const fraction = (match[2] ?? '').padEnd(precision, '0').slice(0, precision);
  return BigInt((match[1] ?? '0') + fraction);
}

function isOneUnit(value: string): boolean {
  return /^1(?:\.0+)?$/.test(value.trim());
}

function validateRequired(field: StockCommandField, value: string): string | null {
  const optional = field === 'note';
  if (optional || value.trim()) return null;
  return '请填写' + FIELD_LABELS[field];
}

export function updateSource(
  state: StockCommandState,
  index: number,
  patch: Partial<StockSourceInput>
): StockCommandState {
  const sources = state.sources.map((source, sourceIndex) =>
    sourceIndex === index ? { ...source, ...patch } : source
  );
  while (sources.length < Math.max(index + 1, 2)) {
    sources.push({ stockItemId: '', expectedVersion: '' });
  }
  return { ...state, sources };
}

export function validateStockCommand(
  state: StockCommandState,
  patch: FieldValues
): ValidationResult {
  const values = { ...state.values, ...patch };
  const errors: Partial<Record<StockCommandField | 'sources' | 'form', string>> = {};

  for (const field of state.fields) {
    if (field === 'sources') continue;
    const value = values[field] ?? '';
    const requiredError = validateRequired(field, value);
    if (requiredError) {
      errors[field] = requiredError;
      continue;
    }
    if (field === 'quantity') {
      if (/^0(?:\.0+)?$/.test(value) && state.kind !== 'count') {
        errors.quantity = '数量必须大于零';
      } else if (
        serialQuantityLocked(state.trackingMode) &&
        requiresOneSerialUnit(state.kind) &&
        !isOneUnit(value)
      ) {
        errors.quantity = '序列号数量必须为 1';
      } else if (
        (state.kind === 'remove' || state.kind === 'transfer') &&
        state.statusAvailable !== false &&
        state.availableQuantityAtomic !== undefined
      ) {
        const requested = atomic(value, state.precision);
        if (requested === null || requested > state.availableQuantityAtomic) {
          errors.quantity = '数量超过可用库存';
        }
      }
    }
  }

  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, values };
}

function expectedVersion(value: string): number | null {
  const normalized = value.trim();
  return /^[1-9]\d*$/.test(normalized) ? Number(normalized) : null;
}

export function buildStockCommandPayload(
  state: StockCommandState,
  values: FieldValues & { sources?: StockSourceInput[] }
): BuildResult {
  const text = (field: Exclude<StockCommandField, 'sources'>) => values[field]?.trim() ?? '';
  const note = () => {
    const value = text('note');
    return value ? { note: value } : {};
  };

  if (state.kind === 'receive') {
    return {
      ok: true,
      payload: {
        partId: state.partId ?? '',
        locationId: text('locationId'),
        statusCode: text('statusCode'),
        quantity: text('quantity'),
        ...(text('batchCode') ? { batchCode: text('batchCode') } : {}),
        ...(text('serialNumber') ? { serialNumber: text('serialNumber') } : {}),
        ...note()
      }
    };
  }

  if (state.kind === 'add' || state.kind === 'remove') {
    return {
      ok: true,
      payload: {
        stockItemId: state.stockItemId ?? '',
        quantity: text('quantity'),
        expectedVersion: state.stockItemVersion ?? 0,
        ...note()
      }
    };
  }

  if (state.kind === 'transfer') {
    return {
      ok: true,
      payload: {
        stockItemId: state.stockItemId ?? '',
        toLocationId: text('toLocationId'),
        quantity: text('quantity'),
        expectedVersion: state.stockItemVersion ?? 0,
        ...note()
      }
    };
  }

  if (state.kind === 'adjust') {
    return {
      ok: true,
      payload: {
        stockItemId: state.stockItemId ?? '',
        quantity: text('quantity'),
        expectedVersion: state.stockItemVersion ?? 0,
        reason: text('reason')
      }
    };
  }

  if (state.kind === 'merge') {
    const sourceStockItems = (values.sources ?? state.sources)
      .map((source) => ({
        stockItemId: source.stockItemId.trim(),
        expectedVersion: expectedVersion(source.expectedVersion)
      }))
      .filter((source): source is { stockItemId: string; expectedVersion: number } =>
        Boolean(source.stockItemId && source.expectedVersion !== null)
      );
    if (sourceStockItems.length < 2)
      return { ok: false, errors: { sources: '至少需要两个有效来源' } };
    return {
      ok: true,
      payload: {
        sourceStockItems,
        toLocationId: text('toLocationId'),
        ...note()
      }
    };
  }

  return {
    ok: true,
    payload: {
      stocktakeId: state.stocktakeId ?? '',
      stocktakeLineId: state.stocktakeLineId ?? '',
      quantity: text('quantity'),
      reason: text('reason')
    }
  };
}

export function beginStockCommandSubmit(state: StockCommandState): StockCommandState {
  return {
    ...state,
    requestId: state.requestId ?? createRequestId(),
    submitting: true
  };
}

export function finishStockCommandSubmit(state: StockCommandState): StockCommandState {
  return { ...state, submitting: false };
}
