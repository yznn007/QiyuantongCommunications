import { randomUUID } from 'node:crypto';
import { CoreAuthorization } from '../auth/core-authorization';
import type {
  Actor,
  CrudPermission,
  Role,
  RolePermissions,
  User,
  UserGroup,
  UserGroupMembership,
  UserInvite
} from '../domain/core-types';
import { DomainError } from '../domain/errors';
import { hashOpenid } from '../domain/identity';
import type { CoreInventoryRepository } from '../repositories/core-inventory-repository';

const ROLE_NAMES: readonly Role[] = [
  'admin',
  'part',
  'partCategory',
  'stockItem',
  'stockLocation',
  'stockStatus',
  'parameter',
  'company',
  'purchaseOrder',
  'salesOrder',
  'bom',
  'build'
];
const CRUD_PERMISSIONS: readonly CrudPermission[] = ['view', 'add', 'change', 'delete'];

export interface SaveGroupInput {
  id?: string;
  name: string;
  rolePermissions: RolePermissions;
  expectedVersion?: number;
}

function isArchived(record: { archivedAt?: Date }): boolean {
  return record.archivedAt !== undefined;
}

function assertExpectedVersion(actual: number, expected: number | undefined): void {
  if (expected !== actual) {
    throw new DomainError('STATE_CONFLICT', '数据已被修改，请刷新后重试');
  }
}

function normalizedName(value: string): string {
  const name = value.trim();
  if (!name) throw new DomainError('VALIDATION_FAILED', '用户组名称不能为空');
  return name;
}

function normalizedGroupIds(groupIds: readonly string[]): string[] {
  if (groupIds.length === 0) throw new DomainError('VALIDATION_FAILED', '邀请至少需要一个用户组');
  const uniqueIds = [...new Set(groupIds.map((groupId) => groupId.trim()))];
  if (uniqueIds.some((groupId) => !groupId)) {
    throw new DomainError('VALIDATION_FAILED', '用户组 ID 不能为空');
  }
  if (uniqueIds.length !== groupIds.length) {
    throw new DomainError('VALIDATION_FAILED', '邀请不能包含重复用户组');
  }
  return uniqueIds;
}

function normalizedRolePermissions(value: RolePermissions): RolePermissions {
  const result: RolePermissions = {};
  for (const [role, permissions] of Object.entries(value)) {
    if (!(ROLE_NAMES as readonly string[]).includes(role) || !permissions) {
      throw new DomainError('VALIDATION_FAILED', '用户组角色权限无效');
    }
    const values = [...new Set(permissions)];
    if (
      values.some((permission) => !(CRUD_PERMISSIONS as readonly string[]).includes(permission))
    ) {
      throw new DomainError('VALIDATION_FAILED', '用户组操作权限无效');
    }
    result[role as Role] = CRUD_PERMISSIONS.filter((permission) => values.includes(permission));
  }
  return result;
}

function membershipIdFor(userId: string, groupId: string): string {
  return `${userId}:${groupId}`;
}

export class AdminService {
  private readonly authorization: CoreAuthorization;

  constructor(private readonly repository: CoreInventoryRepository) {
    this.authorization = new CoreAuthorization(repository);
  }

  async listGroups(
    actor: Actor,
    options: { includeArchived?: boolean } = {}
  ): Promise<UserGroup[]> {
    await this.requireAdmin(actor, 'view');
    const groups = await this.repository.list('userGroups', {
      orderBy: [
        ['name', 'asc'],
        ['id', 'asc']
      ]
    });
    return options.includeArchived ? groups : groups.filter((group) => !isArchived(group));
  }

  async listInvites(
    actor: Actor,
    options: { includeArchived?: boolean } = {}
  ): Promise<UserInvite[]> {
    await this.requireAdmin(actor, 'view');
    const invites = await this.repository.list('userInvites', {
      orderBy: [
        ['createdAt', 'desc'],
        ['id', 'asc']
      ]
    });
    return options.includeArchived ? invites : invites.filter((invite) => !isArchived(invite));
  }

  async listUsers(
    actor: Actor,
    options: { includeArchived?: boolean } = {}
  ): Promise<User[]> {
    await this.requireAdmin(actor, 'view');
    const users = await this.repository.list('users', {
      orderBy: [
        ['displayName', 'asc'],
        ['id', 'asc']
      ]
    });
    return options.includeArchived ? users : users.filter((user) => !isArchived(user));
  }

  async createInvite(
    actor: Actor,
    input: { targetOpenid: string; groupIds: string[] }
  ): Promise<UserInvite> {
    const currentActor = await this.requireAdmin(actor, 'add');
    const targetOpenidHash = hashOpenid(input.targetOpenid);
    const groupIds = normalizedGroupIds(input.groupIds);
    const id = `invite:${targetOpenidHash}`;
    return this.repository.runTransaction(async (transaction) => {
      const existing = await transaction.get('userInvites', id);
      if (existing && (existing.state !== 'cancelled' || isArchived(existing))) {
        throw new DomainError('STATE_CONFLICT', '该用户已有邀请记录');
      }
      const groups = await Promise.all(
        groupIds.map((groupId) => transaction.get('userGroups', groupId))
      );
      if (groups.some((group) => !group || isArchived(group))) {
        throw new DomainError('NOT_FOUND', '邀请的用户组不存在或已归档');
      }
      const now = new Date();
      if (existing) {
        const reinvited: UserInvite = {
          ...existing,
          groupIds,
          state: 'pending',
          version: existing.version + 1,
          updatedAt: now,
          updatedByUserId: currentActor.userId
        };
        await transaction.set('userInvites', id, reinvited);
        return reinvited;
      }
      const invite: UserInvite = {
        id,
        targetOpenidHash,
        groupIds,
        state: 'pending',
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('userInvites', id, invite);
      return invite;
    });
  }

  async cancelInvite(actor: Actor, inviteId: string, expectedVersion: number): Promise<UserInvite> {
    const currentActor = await this.requireAdmin(actor, 'delete');
    return this.repository.runTransaction(async (transaction) => {
      const invite = await transaction.get('userInvites', inviteId);
      if (!invite) throw new DomainError('NOT_FOUND', '邀请不存在');
      if (invite.state !== 'pending' || isArchived(invite)) {
        throw new DomainError('STATE_CONFLICT', '邀请无法取消');
      }
      assertExpectedVersion(invite.version, expectedVersion);
      const now = new Date();
      const cancelled: UserInvite = {
        ...invite,
        state: 'cancelled',
        version: invite.version + 1,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('userInvites', invite.id, cancelled);
      return cancelled;
    });
  }

  async saveGroup(actor: Actor, input: SaveGroupInput): Promise<UserGroup> {
    const id = input.id?.trim() || randomUUID();
    const name = normalizedName(input.name);
    const rolePermissions = normalizedRolePermissions(input.rolePermissions);
    const isUpdate = input.expectedVersion !== undefined;
    const currentActor = await this.requireAdmin(actor, isUpdate ? 'change' : 'add');
    return this.repository.runTransaction(async (transaction) => {
      const current = await transaction.get('userGroups', id);
      const now = new Date();
      if (current) {
        if (!isUpdate) {
          throw new DomainError('STATE_CONFLICT', '已有用户组必须指定版本才能修改');
        }
        if (isArchived(current)) throw new DomainError('ARCHIVE_CONFLICT', '已归档用户组不能修改');
        assertExpectedVersion(current.version, input.expectedVersion);
        const group: UserGroup = {
          ...current,
          name,
          rolePermissions,
          version: current.version + 1,
          updatedAt: now,
          updatedByUserId: currentActor.userId
        };
        await transaction.set('userGroups', id, group);
        return group;
      }
      if (isUpdate) {
        throw new DomainError('STATE_CONFLICT', '新用户组不能指定版本');
      }
      const group: UserGroup = {
        id,
        name,
        rolePermissions,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('userGroups', id, group);
      return group;
    });
  }

  async archiveGroup(
    actor: Actor,
    id: string,
    expectedVersion: number,
    reason: string
  ): Promise<UserGroup> {
    const currentActor = await this.requireAdmin(actor, 'delete');
    const archiveReason = reason.trim();
    if (!archiveReason) throw new DomainError('VALIDATION_FAILED', '归档原因不能为空');
    return this.repository.runTransaction(async (transaction) => {
      const group = await transaction.get('userGroups', id);
      if (!group) throw new DomainError('NOT_FOUND', '用户组不存在');
      if (isArchived(group)) throw new DomainError('ARCHIVE_CONFLICT', '用户组已归档');
      assertExpectedVersion(group.version, expectedVersion);
      const now = new Date();
      const archived: UserGroup = {
        ...group,
        archivedAt: now,
        archivedByUserId: currentActor.userId,
        archiveReason,
        version: group.version + 1,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('userGroups', id, archived);
      return archived;
    });
  }

  async setMembership(
    actor: Actor,
    input: { userId: string; groupId: string; enabled: boolean; expectedVersion?: number }
  ): Promise<UserGroupMembership> {
    const id = membershipIdFor(input.userId, input.groupId);
    const isUpdate = input.expectedVersion !== undefined;
    const currentActor = await this.requireAdmin(actor, isUpdate ? 'change' : 'add');
    return this.repository.runTransaction(async (transaction) => {
      const [user, group, existing] = await Promise.all([
        transaction.get('users', input.userId),
        transaction.get('userGroups', input.groupId),
        transaction.get('userGroupMemberships', id)
      ]);
      if (!user || isArchived(user)) throw new DomainError('NOT_FOUND', '用户不存在或已归档');
      if (!group || isArchived(group)) throw new DomainError('NOT_FOUND', '用户组不存在或已归档');
      const now = new Date();
      let membership: UserGroupMembership;
      if (existing) {
        if (!isUpdate) {
          throw new DomainError('STATE_CONFLICT', '已有成员关系必须指定版本才能修改');
        }
        assertExpectedVersion(existing.version, input.expectedVersion);
        membership = {
          ...existing,
          enabled: input.enabled,
          version: existing.version + 1,
          updatedAt: now,
          updatedByUserId: currentActor.userId
        };
      } else {
        if (isUpdate) {
          throw new DomainError('STATE_CONFLICT', '新成员关系不能指定版本');
        }
        membership = {
          id,
          userId: input.userId,
          groupId: input.groupId,
          enabled: input.enabled,
          version: 1,
          createdAt: now,
          createdByUserId: currentActor.userId,
          updatedAt: now,
          updatedByUserId: currentActor.userId
        };
      }
      await transaction.set('userGroupMemberships', id, membership);
      return membership;
    });
  }

  async setUserActive(
    actor: Actor,
    input: { userId: string; active: boolean; expectedVersion: number }
  ): Promise<User> {
    const currentActor = await this.requireAdmin(actor, 'change');
    return this.repository.runTransaction(async (transaction) => {
      const user = await transaction.get('users', input.userId);
      if (!user) throw new DomainError('NOT_FOUND', '用户不存在');
      if (isArchived(user)) throw new DomainError('ARCHIVE_CONFLICT', '已归档用户不能修改');
      assertExpectedVersion(user.version, input.expectedVersion);
      const now = new Date();
      const updated: User = {
        ...user,
        active: input.active,
        version: user.version + 1,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('users', user.id, updated);
      return updated;
    });
  }

  private async requireAdmin(actor: Actor, permission: CrudPermission): Promise<Actor> {
    return this.authorization.requireActor(actor, 'admin', permission);
  }
}
