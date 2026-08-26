import type { PartDto, SavePartPayload, TrackingMode } from '../../models/core-api';

export interface PartFormState {
  ipn: string;
  name: string;
  description: string;
  revision: string;
  categoryId: string;
  unit: string;
  quantityPrecision: string;
  trackingMode: TrackingMode;
}

const DEFAULT_FLAGS: PartDto['flags'] = {
  active: true,
  locked: false,
  virtual: false,
  template: false,
  assembly: false,
  component: false,
  testable: false,
  purchaseable: false,
  salable: false,
  consumable: false
};

export function trackingModeHint(mode: TrackingMode): string {
  if (mode === 'batch') return '入库必须填写批次号';
  if (mode === 'serial') return '每个库存实体必须唯一序列号';
  return '库存可按数量合并';
}

export function initializePartForm(part: PartDto | null): PartFormState {
  return {
    ipn: part?.ipn ?? '',
    name: part?.name ?? '',
    description: part?.description ?? '',
    revision: part?.revision ?? 'A',
    categoryId: part?.categoryId ?? '',
    unit: part?.unit ?? 'pcs',
    quantityPrecision: String(part?.quantityPrecision ?? 2),
    trackingMode: part?.trackingMode ?? 'none'
  };
}

export interface TextFieldEvent {
  currentTarget: {
    dataset: {
      field?: string;
    };
  };
  detail: {
    value: string;
  };
}

type PartSaveResult =
  { ok: true; payload: SavePartPayload } | { ok: false; errors: Record<string, string> };

export function buildPartSavePayload(
  form: PartFormState,
  editingPart: PartDto | null
): PartSaveResult {
  const errors: Record<string, string> = {};
  if (!form.ipn.trim()) errors.ipn = '请填写物料编号';
  if (!form.name.trim()) errors.name = '请填写物料名称';
  if (!form.unit.trim()) errors.unit = '请填写单位';
  if (!/^[0-6]$/.test(form.quantityPrecision)) {
    errors.quantityPrecision = '精度必须是 0 到 6 的整数';
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    payload: {
      ...(editingPart ? { id: editingPart.id } : {}),
      ipn: form.ipn.trim(),
      name: form.name.trim(),
      ...(form.description.trim() ? { description: form.description.trim() } : {}),
      ...(form.revision.trim() ? { revision: form.revision.trim() } : {}),
      ...(form.categoryId.trim() ? { categoryId: form.categoryId.trim() } : {}),
      unit: form.unit.trim(),
      quantityPrecision: Number(form.quantityPrecision),
      trackingMode: form.trackingMode,
      flags: editingPart?.flags ?? DEFAULT_FLAGS,
      ...(editingPart ? { expectedVersion: editingPart.version } : {})
    }
  };
}
