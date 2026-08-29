import type { CrudPermission } from '../../models/core-api';
import type {
  AdminRole,
  RolePermissions,
  SaveUserGroupPayload,
  UserGroupDto
} from '../../models/core-admin-api';
import { hasAdminPermission, type AdminRoles } from '../admin/admin-view-model';

export interface GroupFormState {
  name: string;
  rolePermissions: RolePermissions;
}

export interface GroupCard {
  id: string;
  title: string;
  subtitle: string;
  permissions: string;
  version: number;
  archived: boolean;
  canEdit: boolean;
  canArchive: boolean;
}

export interface GroupsViewState {
  items: GroupCard[];
  canCreate: boolean;
  canEdit: boolean;
  canArchive: boolean;
}

const ROLE_LABELS: Record<string, string> = {
  admin: '管理',
  part: '物料',
  partCategory: '物料分类',
  stockItem: '库存实体',
  stockLocation: '库位',
  stockStatus: '库存状态',
  parameter: '参数',
  company: '公司',
  purchaseOrder: '采购单',
  salesOrder: '销售单',
  bom: 'BOM',
  build: '生产'
};

const PERMISSION_LABELS: Record<CrudPermission, string> = {
  view: '查看',
  add: '新增',
  change: '修改',
  delete: '删除'
};

const PERMISSION_ORDER: CrudPermission[] = ['view', 'add', 'change', 'delete'];

function clonePermissions(permissions: RolePermissions): RolePermissions {
  return Object.fromEntries(
    Object.entries(permissions).map(([role, values]) => [role, [...values]])
  ) as RolePermissions;
}

function permissionSummary(permissions: RolePermissions): string {
  const values = Object.entries(permissions)
    .filter(([, rolePermissions]) => rolePermissions.length > 0)
    .map(
      ([role, rolePermissions]) =>
        `${ROLE_LABELS[role] ?? role}：${rolePermissions
          .map((permission) => PERMISSION_LABELS[permission])
          .join('、')}`
    );
  return values.join('；') || '未配置权限';
}

export function initializeGroupForm(group: UserGroupDto | null): GroupFormState {
  return {
    name: group?.name ?? '',
    rolePermissions: clonePermissions(group?.rolePermissions ?? {})
  };
}

export function toggleGroupPermission(
  form: GroupFormState,
  role: AdminRole,
  permission: CrudPermission
): GroupFormState {
  const current = form.rolePermissions[role] ?? [];
  const next = current.includes(permission)
    ? current.filter((value) => value !== permission)
    : [...current, permission].sort(
        (left, right) => PERMISSION_ORDER.indexOf(left) - PERMISSION_ORDER.indexOf(right)
      );
  const rolePermissions = clonePermissions(form.rolePermissions);
  const nextRolePermissions = Object.fromEntries(
    Object.entries(rolePermissions)
      .filter(([roleName]) => roleName !== role)
      .map(([roleName, permissions]) => [roleName, [...permissions]])
  ) as RolePermissions;
  if (next.length > 0) nextRolePermissions[role] = next;
  return { ...form, rolePermissions: nextRolePermissions };
}

export function buildGroupSavePayload(
  form: GroupFormState,
  editingGroup: UserGroupDto | null
): { ok: true; payload: SaveUserGroupPayload } | { ok: false; errors: Record<string, string> } {
  const name = form.name.trim();
  if (!name) return { ok: false, errors: { name: '请填写用户组名称' } };
  return {
    ok: true,
    payload: {
      ...(editingGroup ? { id: editingGroup.id, expectedVersion: editingGroup.version } : {}),
      name,
      rolePermissions: clonePermissions(form.rolePermissions)
    }
  };
}

export function createGroupsViewState(groups: UserGroupDto[], roles: AdminRoles): GroupsViewState {
  const canEdit = hasAdminPermission(roles, 'admin', 'change');
  const canArchive = hasAdminPermission(roles, 'admin', 'delete');
  return {
    canCreate: hasAdminPermission(roles, 'admin', 'add'),
    canEdit,
    canArchive,
    items: groups.map((group) => ({
      id: group.id,
      title: group.name,
      subtitle: group.archivedAt ? '已归档' : '可用',
      permissions: permissionSummary(group.rolePermissions),
      version: group.version,
      archived: group.archivedAt !== undefined,
      canEdit: canEdit && group.archivedAt === undefined,
      canArchive: canArchive && group.archivedAt === undefined
    }))
  };
}
