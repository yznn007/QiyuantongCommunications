import { DomainError } from '../domain/errors';
import { hashOpenid } from '../domain/identity';
import { mergeRolePermissions } from '../domain/permissions';
import type { Actor, CrudPermission, Role } from '../domain/core-types';
import type { CoreInventoryRepository } from '../repositories/core-inventory-repository';

const SYSTEM_OWNERS_GROUP_ID = 'system-owners';

function isArchived(record: { archivedAt?: Date }): boolean {
  return record.archivedAt !== undefined;
}

export class CoreAuthorization {
  constructor(private readonly repository: CoreInventoryRepository) {}

  can(actor: Actor, role: Role, permission: CrudPermission): boolean {
    return actor.permissions[role]?.includes(permission) ?? false;
  }

  async actorFor(openid: string): Promise<Actor> {
    return this.actorForUserId(hashOpenid(openid));
  }

  async actorForUserId(userId: string): Promise<Actor> {
    const user = await this.repository.get('users', userId);
    if (!user || !user.active || isArchived(user)) {
      throw new DomainError('AUTH_FORBIDDEN', '当前用户没有访问权限');
    }

    const memberships = await this.repository.list('userGroupMemberships', { where: { userId } });
    const activeMemberships = memberships.filter(
      (membership) => membership.enabled && !isArchived(membership)
    );
    const groups = await Promise.all(
      activeMemberships.map((membership) => this.repository.get('userGroups', membership.groupId))
    );
    const activeGroups = groups.filter(
      (group): group is NonNullable<typeof group> => group !== null && !isArchived(group)
    );
    const permissions = mergeRolePermissions(activeGroups.map((group) => group.rolePermissions));

    return {
      userId,
      permissions,
      isOwner: activeGroups.some((group) => group.id === SYSTEM_OWNERS_GROUP_ID)
    };
  }

  async require(openid: string, role: Role, permission: CrudPermission): Promise<Actor> {
    return this.requireActor(await this.actorFor(openid), role, permission);
  }

  async requireActor(actor: Actor, role: Role, permission: CrudPermission): Promise<Actor> {
    const current = await this.actorForUserId(actor.userId);
    if (!current.permissions[role]?.includes(permission)) {
      throw new DomainError('AUTH_FORBIDDEN', '当前用户没有所需权限');
    }
    return current;
  }
}
