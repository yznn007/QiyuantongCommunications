import type { StockLocationDto } from '../../models/core-api';

export interface LocationFormState {
  id: string;
  version: number;
  name: string;
  description: string;
  parentId: string;
  isExternal: boolean;
  isStructural: boolean;
}

export interface LocationParentOption {
  id: string;
  name: string;
}

export interface LocationSavePayload {
  id?: string;
  name: string;
  parentId?: string;
  description: string;
  isExternal: boolean;
  isStructural: boolean;
  expectedVersion?: number;
}

export function initializeLocationForm(
  location: StockLocationDto | null,
  defaultParentId: string
): LocationFormState {
  return {
    id: location?.id ?? '',
    version: location?.version ?? 0,
    name: location?.name ?? '',
    description: location?.description ?? '',
    parentId: location?.parentId ?? defaultParentId,
    isExternal: location?.isExternal ?? false,
    isStructural: location?.isStructural ?? false
  };
}

function descendantIds(locationId: string, locations: StockLocationDto[]): Set<string> {
  const childrenByParent = new Map<string, string[]>();
  for (const location of locations) {
    if (!location.parentId) continue;
    const children = childrenByParent.get(location.parentId) ?? [];
    children.push(location.id);
    childrenByParent.set(location.parentId, children);
  }

  const descendants = new Set<string>();
  const pending = [...(childrenByParent.get(locationId) ?? [])];
  while (pending.length > 0) {
    const current = pending.pop();
    if (!current || descendants.has(current)) continue;
    descendants.add(current);
    pending.push(...(childrenByParent.get(current) ?? []));
  }
  return descendants;
}

export function buildLocationParentOptions(
  locations: StockLocationDto[],
  currentLocationId = ''
): LocationParentOption[] {
  const blocked = currentLocationId
    ? descendantIds(currentLocationId, locations)
    : new Set<string>();
  if (currentLocationId) blocked.add(currentLocationId);
  return [
    { id: '', name: '无父库位' },
    ...locations
      .filter((location) => !location.archivedAt && !blocked.has(location.id))
      .sort((left, right) => left.name.localeCompare(right.name, 'zh-Hans-CN'))
      .map((location) => ({ id: location.id, name: location.name }))
  ];
}

export function validateLocationForm(
  form: LocationFormState,
  locations: StockLocationDto[]
): { ok: true } | { ok: false; error: string } {
  if (!form.name.trim()) return { ok: false, error: '请填写库位名称' };
  if (!form.parentId) return { ok: true };
  if (form.parentId === form.id) return { ok: false, error: '不能选择自己作为父库位' };
  if (form.id && descendantIds(form.id, locations).has(form.parentId)) {
    return { ok: false, error: '不能选择下级库位作为父库位' };
  }
  return { ok: true };
}

export function buildLocationSavePayload(
  form: LocationFormState,
  original: StockLocationDto | null
): LocationSavePayload {
  const common = {
    name: form.name.trim(),
    description: form.description.trim(),
    isExternal: form.isExternal,
    isStructural: form.isStructural
  };
  if (!original) {
    return {
      ...common,
      ...(form.parentId ? { parentId: form.parentId } : {})
    };
  }
  return {
    id: original.id,
    ...common,
    expectedVersion: original.version
  };
}

export function validateArchiveReason(
  reason: string
): { ok: true; reason: string } | { ok: false; error: string } {
  const normalized = reason.trim();
  return normalized ? { ok: true, reason: normalized } : { ok: false, error: '请填写归档原因' };
}
