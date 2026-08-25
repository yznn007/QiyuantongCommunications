import { CoreAuthorization } from '../auth/core-authorization';
import type {
  CrudPermission,
  IdentityClaim,
  InventoryMeta,
  Role,
  RolePermissions,
  User,
  UserGroup,
  UserGroupMembership,
  UserInvite
} from '../domain/core-types';
import { DomainError } from '../domain/errors';
import { createIdentityClaimId, hashOpenid } from '../domain/identity';
import type {
  CoreInventoryRepository,
  CoreTransaction
} from '../repositories/core-inventory-repository';

const AUTH_BOOTSTRAP_ID = 'authBootstrap';
const SYSTEM_OWNERS_GROUP_ID = 'system-owners';
const CRUD_PERMISSIONS: CrudPermission[] = ['view', 'add', 'change', 'delete'];
const ALL_ROLES: Role[] = [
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

export type BootstrapResult =
  | { state: 'pendingInvite' }
  | { state: 'ready'; userId: string; isOwner: boolean; roles: RolePermissions };

type BootstrapTransactionResult = { state: 'pendingInvite' } | { state: 'ready' };

function inviteIdFor(openidHash: string): string {
  return `invite:${openidHash}`;
}

function membershipIdFor(userId: string, groupId: string): string {
  return `${userId}:${groupId}`;
}

function isArchived(record: { archivedAt?: Date }): boolean {
  return record.archivedAt !== undefined;
}

function fullRolePermissions(): RolePermissions {
  return Object.fromEntries(
    ALL_ROLES.map((role) => [role, [...CRUD_PERMISSIONS]])
  ) as RolePermissions;
}

function userRecord(id: string, now: Date): User {
  return {
    id,
    displayName: '',
    active: true,
    version: 1,
    createdAt: now,
    createdByUserId: id,
    updatedAt: now,
    updatedByUserId: id
  };
}

function openidClaimRecord(ownerId: string, now: Date): IdentityClaim {
  return {
    id: createIdentityClaimId('openid', 'global', ownerId),
    kind: 'openid',
    scope: 'global',
    normalizedValue: ownerId,
    ownerId,
    version: 1,
    createdAt: now,
    createdByUserId: ownerId,
    updatedAt: now,
    updatedByUserId: ownerId
  };
}

async function ensureOpenidClaim(
  transaction: CoreTransaction,
  userId: string,
  now: Date
): Promise<void> {
  const claim = openidClaimRecord(userId, now);
  const existing = await transaction.get('identityClaims', claim.id);
  if (existing && existing.ownerId !== userId) {
    throw new DomainError('IDENTITY_CONFLICT', 'OpenID 身份已关联到其他用户');
  }
  if (!existing) await transaction.set('identityClaims', claim.id, claim);
}

export class BootstrapService {
  constructor(
    private readonly repository: CoreInventoryRepository,
    private readonly initialOwnerOpenid?: string
  ) {}

  async bootstrap(openid: string): Promise<BootstrapResult> {
    const openidHash = hashOpenid(openid);
    const result = await this.repository.runTransaction(async (transaction) => {
      return this.bootstrapInTransaction(transaction, openid, openidHash);
    });
    if (result.state === 'pendingInvite') return result;

    const actor = await new CoreAuthorization(this.repository).actorFor(openid);
    return {
      state: 'ready',
      userId: actor.userId,
      isOwner: actor.isOwner,
      roles: actor.permissions
    };
  }

  private async bootstrapInTransaction(
    transaction: CoreTransaction,
    openid: string,
    openidHash: string
  ): Promise<BootstrapTransactionResult> {
    const [meta, currentUser] = await Promise.all([
      transaction.get('inventoryMeta', AUTH_BOOTSTRAP_ID),
      transaction.get('users', openidHash)
    ]);
    if (!meta && openid === this.initialOwnerOpenid) {
      await this.createSystemOwner(transaction, openidHash, new Date());
      return { state: 'ready' };
    }

    if (!meta) return { state: 'pendingInvite' };

    const invite = await transaction.get('userInvites', inviteIdFor(openidHash));
    if (invite && invite.state === 'pending' && !isArchived(invite)) {
      await this.acceptInvite(transaction, invite, openidHash, new Date());
      return { state: 'ready' };
    }
    return currentUser ? { state: 'ready' } : { state: 'pendingInvite' };
  }

  private async createSystemOwner(
    transaction: CoreTransaction,
    userId: string,
    now: Date
  ): Promise<void> {
    const user = userRecord(userId, now);
    const ownerGroup: UserGroup = {
      id: SYSTEM_OWNERS_GROUP_ID,
      name: '系统所有者',
      rolePermissions: fullRolePermissions(),
      version: 1,
      createdAt: now,
      createdByUserId: userId,
      updatedAt: now,
      updatedByUserId: userId
    };
    const membership: UserGroupMembership = {
      id: membershipIdFor(userId, SYSTEM_OWNERS_GROUP_ID),
      userId,
      groupId: SYSTEM_OWNERS_GROUP_ID,
      enabled: true,
      version: 1,
      createdAt: now,
      createdByUserId: userId,
      updatedAt: now,
      updatedByUserId: userId
    };
    const meta: InventoryMeta = {
      id: AUTH_BOOTSTRAP_ID,
      authBootstrap: { ownerUserId: userId, initializedAt: now },
      version: 1,
      createdAt: now,
      createdByUserId: userId,
      updatedAt: now,
      updatedByUserId: userId
    };
    await transaction.set('users', userId, user);
    await transaction.set('userGroups', ownerGroup.id, ownerGroup);
    await transaction.set('userGroupMemberships', membership.id, membership);
    await ensureOpenidClaim(transaction, userId, now);
    await transaction.set('inventoryMeta', AUTH_BOOTSTRAP_ID, meta);
  }

  private async acceptInvite(
    transaction: CoreTransaction,
    invite: UserInvite,
    userId: string,
    now: Date
  ): Promise<void> {
    const groups = await Promise.all(
      invite.groupIds.map((groupId) => transaction.get('userGroups', groupId))
    );
    if (groups.some((group) => !group || isArchived(group))) {
      throw new DomainError('STATE_CONFLICT', '邀请包含不可用用户组');
    }
    const existingUser = await transaction.get('users', userId);
    if (existingUser && (!existingUser.active || isArchived(existingUser))) {
      throw new DomainError('AUTH_FORBIDDEN', '当前用户没有访问权限');
    }
    if (!existingUser) {
      await transaction.set('users', userId, userRecord(userId, now));
      await ensureOpenidClaim(transaction, userId, now);
    }
    for (const groupId of invite.groupIds) {
      const membershipId = membershipIdFor(userId, groupId);
      const existingMembership = await transaction.get('userGroupMemberships', membershipId);
      const membership: UserGroupMembership = existingMembership
        ? {
            ...existingMembership,
            enabled: true,
            version: existingMembership.version + 1,
            updatedAt: now,
            updatedByUserId: userId
          }
        : {
            id: membershipId,
            userId,
            groupId,
            enabled: true,
            version: 1,
            createdAt: now,
            createdByUserId: userId,
            updatedAt: now,
            updatedByUserId: userId
          };
      await transaction.set('userGroupMemberships', membershipId, membership);
    }
    await transaction.set('userInvites', invite.id, {
      ...invite,
      state: 'accepted',
      acceptedAt: now,
      acceptedByUserId: userId,
      version: invite.version + 1,
      updatedAt: now,
      updatedByUserId: userId
    });
  }
}
