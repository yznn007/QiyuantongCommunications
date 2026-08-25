import { describe, expect, it } from 'vitest';
import { AdminService } from '../src/services/admin-service';
import { BootstrapService } from '../src/services/bootstrap-service';
import { hashOpenid } from '../src/domain/identity';
import type { CoreCollectionMap } from '../src/domain/core-types';
import type {
  CoreCollection,
  CoreInventoryRepository,
  CoreListQuery,
  CoreTransaction
} from '../src/repositories/core-inventory-repository';
import { createOwnerFixture } from './support/core-fixtures';

class HideFirstTargetReadRepository implements CoreInventoryRepository {
  private hasHiddenTarget = false;

  constructor(
    private readonly inner: CoreInventoryRepository,
    private readonly targetCollection: CoreCollection,
    private readonly targetId: string
  ) {}

  async get<C extends CoreCollection>(
    collection: C,
    id: string
  ): Promise<CoreCollectionMap[C] | null> {
    if (!this.hasHiddenTarget && collection === this.targetCollection && id === this.targetId) {
      this.hasHiddenTarget = true;
      return null;
    }
    return this.inner.get(collection, id);
  }

  list<C extends CoreCollection>(
    collection: C,
    query: CoreListQuery
  ): Promise<CoreCollectionMap[C][]> {
    return this.inner.list(collection, query);
  }

  runTransaction<T>(handler: (transaction: CoreTransaction) => Promise<T>): Promise<T> {
    return this.inner.runTransaction(handler);
  }
}

describe('邀请管理', () => {
  it('邀请用户首次 bootstrap 时原子加入指定用户组且不回显原始 OpenID', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const admin = new AdminService(repository);
    await admin.saveGroup(ownerActor, {
      id: 'stock-clerk',
      name: '库存员',
      rolePermissions: { stockItem: ['view', 'add', 'change'] }
    });
    const invite = await admin.createInvite(ownerActor, {
      targetOpenid: 'member-openid',
      groupIds: ['stock-clerk']
    });

    expect(JSON.stringify(invite)).not.toContain('member-openid');
    await expect(
      new BootstrapService(repository).bootstrap('member-openid')
    ).resolves.toMatchObject({
      state: 'ready',
      roles: expect.objectContaining({ stockItem: ['view', 'add', 'change'] })
    });
  });

  it('接受邀请时复用既有用户并原子补齐成员关系', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const admin = new AdminService(repository);
    const userId = hashOpenid('existing-member-openid');
    await repository.runTransaction(async (transaction) => {
      const now = new Date('2026-08-25T00:00:00.000Z');
      await transaction.set('users', userId, {
        id: userId,
        displayName: '既有用户',
        active: true,
        version: 1,
        createdAt: now,
        createdByUserId: ownerActor.userId,
        updatedAt: now,
        updatedByUserId: ownerActor.userId
      });
    });
    await admin.saveGroup(ownerActor, {
      id: 'part-viewer',
      name: '物料查看员',
      rolePermissions: { part: ['view'] }
    });
    await admin.createInvite(ownerActor, {
      targetOpenid: 'existing-member-openid',
      groupIds: ['part-viewer']
    });

    await expect(
      new BootstrapService(repository).bootstrap('existing-member-openid')
    ).resolves.toMatchObject({
      state: 'ready',
      roles: expect.objectContaining({ part: ['view'] })
    });
  });

  it('取消邀请后可以向同一 OpenID 重新发出邀请', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const admin = new AdminService(repository);
    await admin.saveGroup(ownerActor, {
      id: 'stock-clerk',
      name: '库存员',
      rolePermissions: { stockItem: ['view'] }
    });
    const firstInvite = await admin.createInvite(ownerActor, {
      targetOpenid: 'reinvite-member-openid',
      groupIds: ['stock-clerk']
    });
    const cancelled = await admin.cancelInvite(
      ownerActor,
      firstInvite.id,
      firstInvite.version
    );

    await expect(
      admin.createInvite(ownerActor, {
        targetOpenid: 'reinvite-member-openid',
        groupIds: ['stock-clerk']
      })
    ).resolves.toMatchObject({
      id: firstInvite.id,
      state: 'pending',
      version: cancelled.version + 1
    });
  });

  it('成员关系的旧版本不能覆盖已生效的权限变更', async () => {
    const { repository, authorization, ownerActor } = await createOwnerFixture();
    const admin = new AdminService(repository);
    await admin.saveGroup(ownerActor, {
      id: 'part-viewer',
      name: '物料查看员',
      rolePermissions: { part: ['view'] }
    });
    await admin.createInvite(ownerActor, {
      targetOpenid: 'membership-version-member-openid',
      groupIds: ['part-viewer']
    });
    const bootstrap = await new BootstrapService(repository).bootstrap(
      'membership-version-member-openid'
    );
    if (bootstrap.state !== 'ready') throw new Error('受邀用户应完成初始化');
    const membership = await repository.get(
      'userGroupMemberships',
      `${bootstrap.userId}:part-viewer`
    );
    if (!membership) throw new Error('成员关系应已创建');

    const disabled = await admin.setMembership(ownerActor, {
      userId: bootstrap.userId,
      groupId: 'part-viewer',
      enabled: false,
      expectedVersion: membership.version
    });
    await expect(
      admin.setMembership(ownerActor, {
        userId: bootstrap.userId,
        groupId: 'part-viewer',
        enabled: true,
        expectedVersion: membership.version
      })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
    expect(disabled.enabled).toBe(false);
    await expect(
      authorization.require('membership-version-member-openid', 'part', 'view')
    ).rejects.toMatchObject({ code: 'AUTH_FORBIDDEN' });
  });

  it('仅有 admin:add 的用户不能借由目标空读更新用户组或成员关系', async () => {
    const { repository, authorization, ownerActor } = await createOwnerFixture();
    const ownerAdmin = new AdminService(repository);
    const addOnlyGroup = await ownerAdmin.saveGroup(ownerActor, {
      id: 'admin-add-only',
      name: '仅可新增管理员',
      rolePermissions: { admin: ['add'] }
    });
    const protectedGroup = await ownerAdmin.saveGroup(ownerActor, {
      id: 'protected-group',
      name: '受保护用户组',
      rolePermissions: { part: ['view'] }
    });
    await ownerAdmin.createInvite(ownerActor, {
      targetOpenid: 'admin-add-only-openid',
      groupIds: [addOnlyGroup.id]
    });
    const bootstrap = await new BootstrapService(repository).bootstrap('admin-add-only-openid');
    if (bootstrap.state !== 'ready') throw new Error('受邀用户应完成初始化');
    const addOnlyActor = await authorization.actorFor('admin-add-only-openid');

    const groupService = new AdminService(
      new HideFirstTargetReadRepository(repository, 'userGroups', protectedGroup.id)
    );
    await expect(
      groupService.saveGroup(addOnlyActor, {
        id: protectedGroup.id,
        name: '越权修改',
        rolePermissions: { part: ['change'] },
        expectedVersion: protectedGroup.version
      })
    ).rejects.toMatchObject({ code: 'AUTH_FORBIDDEN' });
    expect(await repository.get('userGroups', protectedGroup.id)).toMatchObject({
      name: protectedGroup.name,
      version: protectedGroup.version,
      rolePermissions: protectedGroup.rolePermissions
    });

    const membershipId = `${bootstrap.userId}:${addOnlyGroup.id}`;
    const membership = await repository.get('userGroupMemberships', membershipId);
    if (!membership) throw new Error('受邀用户应已加入管理员用户组');
    const membershipService = new AdminService(
      new HideFirstTargetReadRepository(repository, 'userGroupMemberships', membership.id)
    );
    await expect(
      membershipService.setMembership(addOnlyActor, {
        userId: bootstrap.userId,
        groupId: addOnlyGroup.id,
        enabled: false,
        expectedVersion: membership.version
      })
    ).rejects.toMatchObject({ code: 'AUTH_FORBIDDEN' });
    expect(await repository.get('userGroupMemberships', membership.id)).toMatchObject({
      enabled: true,
      version: membership.version
    });
  });

  it('管理操作强制当前 admin 权限、版本与归档语义', async () => {
    const { repository, authorization, ownerActor } = await createOwnerFixture();
    const admin = new AdminService(repository);
    const group = await admin.saveGroup(ownerActor, {
      id: 'limited-member',
      name: '受限成员',
      rolePermissions: { stockItem: ['view'] }
    });
    await admin.createInvite(ownerActor, {
      targetOpenid: 'limited-member-openid',
      groupIds: [group.id]
    });
    await new BootstrapService(repository).bootstrap('limited-member-openid');
    const limitedActor = await authorization.actorFor('limited-member-openid');
    await expect(
      admin.saveGroup(limitedActor, {
        id: 'forbidden-group',
        name: '无权创建',
        rolePermissions: {}
      })
    ).rejects.toMatchObject({ code: 'AUTH_FORBIDDEN' });

    await expect(
      admin.saveGroup(ownerActor, {
        id: group.id,
        name: '受限成员（修改）',
        rolePermissions: { stockItem: ['view', 'change'] }
      })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
    const updated = await admin.saveGroup(ownerActor, {
      id: group.id,
      name: '受限成员（修改）',
      rolePermissions: { stockItem: ['view', 'change'] },
      expectedVersion: 1
    });
    const archived = await admin.archiveGroup(ownerActor, group.id, updated.version, '职责调整');
    expect(archived).toMatchObject({
      archivedByUserId: ownerActor.userId,
      archiveReason: '职责调整'
    });
    expect(await repository.get('userGroups', group.id)).toMatchObject({
      archivedAt: expect.any(Date)
    });

    const invite = await admin.createInvite(ownerActor, {
      targetOpenid: 'cancelled-member-openid',
      groupIds: ['system-owners']
    });
    const cancelled = await admin.cancelInvite(ownerActor, invite.id, invite.version);
    expect(cancelled).toMatchObject({ state: 'cancelled', version: 2 });
    await expect(
      new BootstrapService(repository).bootstrap('cancelled-member-openid')
    ).resolves.toEqual({
      state: 'pendingInvite'
    });
  });
});
