import type { CrudPermission } from '../../models/core-api';

export type AdminRoles = Partial<Record<string, CrudPermission[]>>;
export type AdminMenuId = 'groups' | 'invites' | 'statuses' | 'parameters';

export interface AdminMenuEntry {
  id: AdminMenuId;
  title: string;
  description: string;
  icon: string;
  url: string;
}

const MENU_ENTRIES: Array<AdminMenuEntry & { role: string }> = [
  {
    id: 'groups',
    title: '用户组与权限',
    description: '配置领域角色和操作权限',
    icon: 'usergroup',
    url: '/pages/admin-groups/index',
    role: 'admin'
  },
  {
    id: 'invites',
    title: '邀请与成员',
    description: '邀请用户并管理成员状态',
    icon: 'user-add',
    url: '/pages/admin-invites/index',
    role: 'admin'
  },
  {
    id: 'statuses',
    title: '库存状态',
    description: '维护可用状态和默认状态',
    icon: 'check-circle',
    url: '/pages/admin-stock-statuses/index',
    role: 'stockStatus'
  },
  {
    id: 'parameters',
    title: '参数模板',
    description: '维护物料参数和分类默认值',
    icon: 'setting',
    url: '/pages/admin-parameters/index',
    role: 'parameter'
  }
];

export function hasAdminPermission(
  roles: AdminRoles,
  role: string,
  permission: CrudPermission
): boolean {
  return (roles[role] ?? []).includes(permission);
}

export function createAdminMenuState(roles: AdminRoles): { items: AdminMenuEntry[] } {
  return {
    items: MENU_ENTRIES.filter(({ role }) => hasAdminPermission(roles, role, 'view')).map(
      ({ id, title, description, icon, url }) => ({ id, title, description, icon, url })
    )
  };
}
