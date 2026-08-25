import { describe, expect, it } from 'vitest';
import { CoreAuthorization } from '../src/auth/core-authorization';
import { BootstrapService } from '../src/services/bootstrap-service';
import { AdminService } from '../src/services/admin-service';
import { hashOpenid } from '../src/domain/identity';
import { createOwnerFixture } from './support/core-fixtures';
import { InMemoryCoreRepository } from './support/in-memory-core-repository';

describe('OpenID 身份初始化', () => {
  it('只允许 INITIAL_OWNER_OPENID 在未初始化时创建系统所有者', async () => {
    const service = new BootstrapService(new InMemoryCoreRepository(), 'owner-openid');

    await expect(service.bootstrap('other-openid')).resolves.toMatchObject({
      state: 'pendingInvite'
    });
    await expect(service.bootstrap('owner-openid')).resolves.toMatchObject({
      state: 'ready',
      isOwner: true
    });
    await expect(service.bootstrap('second-openid')).resolves.toMatchObject({
      state: 'pendingInvite'
    });
  });

  it('authBootstrap 文档已存在时绝不创建第二个所有者', async () => {
    const repository = new InMemoryCoreRepository();
    const now = new Date('2026-08-25T00:00:00.000Z');
    await repository.runTransaction(async (transaction) => {
      await transaction.set('inventoryMeta', 'authBootstrap', {
        id: 'authBootstrap',
        schemaVersion: 1,
        version: 1,
        createdAt: now,
        createdByUserId: 'prior-owner',
        updatedAt: now,
        updatedByUserId: 'prior-owner'
      });
    });

    await expect(
      new BootstrapService(repository, 'owner-openid').bootstrap('owner-openid')
    ).resolves.toEqual({
      state: 'pendingInvite'
    });
    await expect(repository.get('users', hashOpenid('owner-openid'))).resolves.toBeNull();
  });

  it('停用用户不能消耗有效邀请', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const admin = new AdminService(repository);
    const openid = 'disabled-member-openid';
    const userId = hashOpenid(openid);
    const now = new Date('2026-08-25T00:00:00.000Z');
    await repository.runTransaction(async (transaction) => {
      await transaction.set('users', userId, {
        id: userId,
        displayName: '已停用用户',
        active: false,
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
    const invite = await admin.createInvite(ownerActor, {
      targetOpenid: openid,
      groupIds: ['part-viewer']
    });

    await expect(new BootstrapService(repository).bootstrap(openid)).rejects.toMatchObject({
      code: 'AUTH_FORBIDDEN'
    });
    await expect(repository.get('userInvites', invite.id)).resolves.toMatchObject({
      state: 'pending',
      version: invite.version
    });
  });

  it('多个用户组的同一角色权限取并集，停用用户立即失权', async () => {
    const { repository, authorization, ownerActor } = await createOwnerFixture();
    const admin = new AdminService(repository);
    await admin.saveGroup(ownerActor, {
      id: 'stock-viewer',
      name: '库存查看员',
      rolePermissions: { stockItem: ['view'] }
    });
    await admin.saveGroup(ownerActor, {
      id: 'stock-editor',
      name: '库存编辑员',
      rolePermissions: { stockItem: ['change'] }
    });
    await admin.createInvite(ownerActor, {
      targetOpenid: 'member-openid',
      groupIds: ['stock-viewer', 'stock-editor']
    });
    await new BootstrapService(repository).bootstrap('member-openid');

    const actor = await authorization.actorFor('member-openid');
    expect(actor.permissions.stockItem).toEqual(expect.arrayContaining(['view', 'change']));
    await admin.setUserActive(ownerActor, {
      userId: actor.userId,
      active: false,
      expectedVersion: 1
    });
    await expect(authorization.require('member-openid', 'stockItem', 'view')).rejects.toMatchObject(
      {
        code: 'AUTH_FORBIDDEN'
      }
    );
  });

  it('停用成员关系或归档用户组后立即按当前矩阵失权', async () => {
    const { repository, authorization, ownerActor } = await createOwnerFixture();
    const admin = new AdminService(repository);
    await admin.saveGroup(ownerActor, {
      id: 'part-viewer',
      name: '物料查看员',
      rolePermissions: { part: ['view'] }
    });
    await admin.createInvite(ownerActor, {
      targetOpenid: 'member-openid',
      groupIds: ['part-viewer']
    });
    await new BootstrapService(repository).bootstrap('member-openid');
    const member = await authorization.require('member-openid', 'part', 'view');

    const disabledMembership = await admin.setMembership(ownerActor, {
      userId: member.userId,
      groupId: 'part-viewer',
      enabled: false,
      expectedVersion: 1
    });
    await expect(authorization.require('member-openid', 'part', 'view')).rejects.toMatchObject({
      code: 'AUTH_FORBIDDEN'
    });
    await admin.setMembership(ownerActor, {
      userId: member.userId,
      groupId: 'part-viewer',
      enabled: true,
      expectedVersion: disabledMembership.version
    });
    await admin.archiveGroup(ownerActor, 'part-viewer', 1, '职责调整');
    await expect(authorization.require('member-openid', 'part', 'view')).rejects.toMatchObject({
      code: 'AUTH_FORBIDDEN'
    });
  });
});
