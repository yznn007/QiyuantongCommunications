import type { CrudPermission } from '../../models/core-api';
import type { UserDto, UserGroupDto, UserInviteDto } from '../../models/core-admin-api';
import { hasAdminPermission, type AdminRoles } from '../admin/admin-view-model';

export interface InviteFormState {
  targetOpenid: string;
  groupIds: string[];
}

export interface InviteCard {
  id: string;
  title: string;
  subtitle: string;
  groupText: string;
  archived: boolean;
  canCancel: boolean;
  version: number;
}

export interface UserCard {
  id: string;
  title: string;
  subtitle: string;
  activeLabel: string;
  archived: boolean;
  canToggle: boolean;
  active: boolean;
  version: number;
}

export interface InvitesViewState {
  invites: InviteCard[];
  users: UserCard[];
  canCreate: boolean;
  canCancel: boolean;
  canToggleUser: boolean;
}

const INVITE_STATE_LABELS: Record<UserInviteDto['state'], string> = {
  pending: '待接受',
  accepted: '已接受',
  cancelled: '已取消'
};

function hasPermission(roles: AdminRoles, role: string, permission: CrudPermission): boolean {
  return hasAdminPermission(roles, role, permission);
}

export function validateInviteForm(
  form: InviteFormState
): { ok: true } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  if (!form.targetOpenid.trim()) errors.targetOpenid = '请填写目标 OpenID';
  if (form.groupIds.length === 0) errors.groupIds = '至少选择一个用户组';
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true };
}

export function toggleInviteGroup(form: InviteFormState, groupId: string): InviteFormState {
  const groupIds = form.groupIds.includes(groupId)
    ? form.groupIds.filter((id) => id !== groupId)
    : [...form.groupIds, groupId];
  return { ...form, groupIds };
}

export function createInvitesViewState(
  invites: UserInviteDto[],
  users: UserDto[],
  roles: AdminRoles,
  groups: UserGroupDto[] = []
): InvitesViewState {
  const groupNames = new Map(groups.map((group) => [group.id, group.name]));
  const canCancel = hasPermission(roles, 'admin', 'delete');
  const canToggleUser = hasPermission(roles, 'admin', 'change');
  return {
    canCreate: hasPermission(roles, 'admin', 'add'),
    canCancel,
    canToggleUser,
    invites: invites.map((invite) => ({
      id: invite.id,
      title: `邀请 ${invite.targetOpenidHash}`,
      subtitle: INVITE_STATE_LABELS[invite.state],
      groupText:
        invite.groupIds.map((groupId) => groupNames.get(groupId) ?? '未知用户组').join('、') ||
        '未指定用户组',
      archived: invite.archivedAt !== undefined,
      canCancel: canCancel && invite.state === 'pending' && invite.archivedAt === undefined,
      version: invite.version
    })),
    users: users.map((user) => ({
      id: user.id,
      title: user.displayName || '未命名成员',
      subtitle: user.archivedAt ? '已归档' : '成员账号',
      activeLabel: user.active ? '已启用' : '已停用',
      archived: user.archivedAt !== undefined,
      canToggle: canToggleUser && user.archivedAt === undefined,
      active: user.active,
      version: user.version
    }))
  };
}
