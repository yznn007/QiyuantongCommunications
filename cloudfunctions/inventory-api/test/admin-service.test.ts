import { describe, expect, it } from 'vitest';
import { AdminService } from '../src/services/admin-service';
import { BootstrapService } from '../src/services/bootstrap-service';
import { hashOpenid } from '../src/domain/identity';
import { createOwnerFixture } from './support/core-fixtures';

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
