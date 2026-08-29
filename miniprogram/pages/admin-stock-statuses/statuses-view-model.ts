import type { StockStatusDto } from '../../models/core-api';
import { hasAdminPermission, type AdminRoles } from '../admin/admin-view-model';

export interface StatusFormState {
  code: string;
  name: string;
  color: string;
  isAvailable: boolean;
  isDefault: boolean;
}

export interface StatusCard {
  id: string;
  title: string;
  subtitle: string;
  color: string;
  metadata: Array<{ label: string; value: string }>;
  archived: boolean;
  canEdit: boolean;
  canArchive: boolean;
  version: number;
}

export interface StatusesViewState {
  items: StatusCard[];
  canCreate: boolean;
  canEdit: boolean;
  canArchive: boolean;
}

export function initializeStatusForm(status: StockStatusDto | null): StatusFormState {
  return {
    code: status?.code ?? '',
    name: status?.name ?? '',
    color: status?.color ?? '#03a9f4',
    isAvailable: status?.isAvailable ?? true,
    isDefault: status?.isDefault ?? false
  };
}

export function buildStatusSavePayload(
  form: StatusFormState,
  editingStatus: StockStatusDto | null
):
  | {
      ok: true;
      payload: {
        code: string;
        name: string;
        color: string;
        isAvailable: boolean;
        isDefault: boolean;
        expectedVersion?: number;
      };
    }
  | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  if (!form.code.trim()) errors.code = '请填写状态代码';
  if (!form.name.trim()) errors.name = '请填写状态名称';
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    payload: {
      code: form.code.trim(),
      name: form.name.trim(),
      color: form.color.trim(),
      isAvailable: form.isAvailable,
      isDefault: form.isDefault,
      ...(editingStatus ? { expectedVersion: editingStatus.version } : {})
    }
  };
}

export function createStatusesViewState(
  statuses: StockStatusDto[],
  roles: AdminRoles
): StatusesViewState {
  const canEdit = hasAdminPermission(roles, 'stockStatus', 'change');
  const canArchive = hasAdminPermission(roles, 'stockStatus', 'delete');
  return {
    items: statuses.map((status) => ({
      id: status.id,
      title: status.name,
      subtitle: status.code,
      color: status.color,
      metadata: [
        { label: '可用性', value: status.isAvailable ? '可用' : '不可用' },
        { label: '默认', value: status.isDefault ? '是' : '否' },
        { label: '关联库存', value: String(status.activeStockItemCount) }
      ],
      archived: status.archivedAt !== undefined,
      canEdit: canEdit && status.archivedAt === undefined,
      canArchive: canArchive && status.archivedAt === undefined,
      version: status.version
    })),
    canCreate: hasAdminPermission(roles, 'stockStatus', 'add'),
    canEdit,
    canArchive
  };
}
