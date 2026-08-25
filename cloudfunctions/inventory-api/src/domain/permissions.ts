import type { CrudPermission, RolePermissions } from './core-types';

const CRUD_PERMISSION_ORDER: readonly CrudPermission[] = ['view', 'add', 'change', 'delete'];

export function mergeRolePermissions(
  rolePermissionsByActiveGroup: readonly RolePermissions[]
): RolePermissions {
  const merged: RolePermissions = {};

  for (const permissions of rolePermissionsByActiveGroup) {
    for (const [role, granted] of Object.entries(permissions) as [
      keyof RolePermissions,
      CrudPermission[] | undefined
    ][]) {
      if (granted === undefined) {
        continue;
      }
      const existing = new Set(merged[role] ?? []);
      for (const permission of granted) {
        existing.add(permission);
      }
      merged[role] = CRUD_PERMISSION_ORDER.filter((permission) => existing.has(permission));
    }
  }

  return merged;
}
