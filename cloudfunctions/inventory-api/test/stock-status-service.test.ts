import { describe, expect, it } from 'vitest';
import { AdminService } from '../src/services/admin-service';
import { BootstrapService } from '../src/services/bootstrap-service';
import { StockStatusService } from '../src/services/stock-status-service';
import type { CoreCollectionMap } from '../src/domain/core-types';
import type {
  CoreCollection,
  CoreInventoryRepository,
  CoreListQuery,
  CoreTransaction
} from '../src/repositories/core-inventory-repository';
import { createOwnerFixture } from './support/core-fixtures';

class HideFirstStatusReadRepository implements CoreInventoryRepository {
  private hasHiddenStatus = false;

  constructor(
    private readonly inner: CoreInventoryRepository,
    private readonly hiddenCode: string
  ) {}

  async get<C extends CoreCollection>(
    collection: C,
    id: string
  ): Promise<CoreCollectionMap[C] | null> {
    if (!this.hasHiddenStatus && collection === 'stockStatuses' && id === this.hiddenCode) {
      this.hasHiddenStatus = true;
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

describe('库存状态服务', () => {
  it('只在 statusSeed 元数据不存在时创建默认状态', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const statuses = new StockStatusService(repository);

    await expect(statuses.seedDefaults(ownerActor)).resolves.toMatchObject({
      seeded: true,
      available: { id: 'available', code: 'available', isAvailable: true, isDefault: true },
      quarantine: { id: 'quarantine', code: 'quarantine', isAvailable: false, isDefault: false }
    });
    await expect(repository.get('inventoryMeta', 'statusSeed')).resolves.toMatchObject({
      statusSeedVersion: 1
    });
    await expect(repository.get('inventoryMeta', 'stockStatusDefault')).resolves.toMatchObject({
      defaultStockStatusCode: 'available'
    });

    await expect(statuses.seedDefaults(ownerActor)).resolves.toMatchObject({ seeded: false });
    await expect(repository.get('stockStatuses', 'available')).resolves.toMatchObject({
      version: 1
    });
    await expect(repository.get('stockStatuses', 'quarantine')).resolves.toMatchObject({
      version: 1
    });
  });

  it('拒绝已有种子元数据但默认指针缺失的存储状态', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const statuses = new StockStatusService(repository);

    await repository.runTransaction(async (transaction) => {
      await transaction.set('inventoryMeta', 'statusSeed', {
        id: 'statusSeed',
        statusSeedVersion: 1,
        version: 1,
        createdAt: new Date(),
        createdByUserId: ownerActor.userId,
        updatedAt: new Date(),
        updatedByUserId: ownerActor.userId
      });
    });

    await expect(statuses.seedDefaults(ownerActor)).rejects.toMatchObject({
      code: 'STATE_CONFLICT'
    });
  });

  it('拒绝已有种子元数据和默认指针但种子状态不完整的存储状态', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const statuses = new StockStatusService(repository);
    await statuses.seedDefaults(ownerActor);
    const quarantine = await repository.get('stockStatuses', 'quarantine');
    if (!quarantine) throw new Error('隔离状态不存在');
    await repository.runTransaction(async (transaction) => {
      await transaction.set('stockStatuses', quarantine.id, {
        ...quarantine,
        archivedAt: new Date(),
        archivedByUserId: ownerActor.userId,
        archiveReason: '模拟异常状态'
      });
    });

    await expect(statuses.seedDefaults(ownerActor)).rejects.toMatchObject({
      code: 'STATE_CONFLICT'
    });
  });

  it('以规范代码作为确定性 ID，并要求现有状态的准确版本', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const service = new StockStatusService(repository);

    const created = await service.saveStatus(ownerActor, {
      code: ' On-Hold ',
      name: '待处置',
      isAvailable: false
    });
    expect(created).toMatchObject({ id: 'on-hold', code: 'on-hold', version: 1 });
    await expect(
      service.saveStatus(ownerActor, { code: 'on-hold', name: '重复创建', isAvailable: false })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
    const updated = await service.saveStatus(ownerActor, {
      code: 'on-hold',
      name: '待处置（修改）',
      isAvailable: false,
      expectedVersion: created.version
    });
    expect(updated.version).toBe(2);
    await expect(
      service.saveStatus(ownerActor, {
        code: 'on-hold',
        name: '旧版本覆盖',
        isAvailable: true,
        expectedVersion: created.version
      })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
    await expect(
      service.saveStatus(ownerActor, {
        code: 'versioned-new-status',
        name: '错误新建',
        expectedVersion: 1
      })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
  });

  it('设置新默认状态时替换旧默认，且当前默认不能取消或归档', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const statuses = new StockStatusService(repository);
    await statuses.seedDefaults(ownerActor);

    const inspection = await statuses.saveStatus(ownerActor, {
      code: 'inspection',
      name: '待检验',
      isAvailable: false,
      isDefault: true
    });

    await expect(repository.get('inventoryMeta', 'stockStatusDefault')).resolves.toMatchObject({
      defaultStockStatusCode: inspection.code
    });
    await expect(repository.get('stockStatuses', 'available')).resolves.toMatchObject({
      isDefault: false,
      version: 2
    });
    await expect(
      statuses.saveStatus(ownerActor, {
        code: inspection.code,
        name: inspection.name,
        isDefault: false,
        expectedVersion: inspection.version
      })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
    await expect(
      statuses.archiveStatus(ownerActor, inspection.code, inspection.version, '禁止归档默认状态')
    ).rejects.toMatchObject({ code: 'ARCHIVE_CONFLICT' });
  });

  it('归档状态时拒绝活动库存，并保留归档审计', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const statuses = new StockStatusService(repository);
    const status = await statuses.saveStatus(ownerActor, {
      code: 'inspection',
      name: '待检验'
    });
    await repository.runTransaction(async (transaction) => {
      await transaction.set('stockStatuses', status.id, {
        ...status,
        activeStockItemCount: 1
      });
    });

    await expect(
      statuses.archiveStatus(ownerActor, status.code, status.version, '流程调整')
    ).rejects.toMatchObject({ code: 'ARCHIVE_CONFLICT' });

    await repository.runTransaction(async (transaction) => {
      await transaction.set('stockStatuses', status.id, {
        ...status,
        activeStockItemCount: 0
      });
    });
    await expect(
      statuses.archiveStatus(ownerActor, status.code, status.version, ' 流程调整 ')
    ).resolves.toMatchObject({
      archivedByUserId: ownerActor.userId,
      archiveReason: '流程调整'
    });
  });

  it('仅允许当前拥有查看权限的用户读取，且写入权限按刷新后的 Actor 判定', async () => {
    const { repository, authorization, ownerActor } = await createOwnerFixture();
    const statuses = new StockStatusService(repository);
    const status = await statuses.saveStatus(ownerActor, {
      code: 'viewer-visible',
      name: '可查看状态'
    });
    const admin = new AdminService(repository);
    await admin.saveGroup(ownerActor, {
      id: 'status-viewer',
      name: '状态查看者',
      rolePermissions: { stockStatus: ['view'] }
    });
    await admin.createInvite(ownerActor, {
      targetOpenid: 'status-viewer-openid',
      groupIds: ['status-viewer']
    });
    const bootstrap = await new BootstrapService(repository).bootstrap('status-viewer-openid');
    if (bootstrap.state !== 'ready') throw new Error('查看者初始化失败');
    const viewer = await authorization.actorFor('status-viewer-openid');

    await expect(statuses.listStatuses(viewer)).resolves.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: status.id })])
    );
    await expect(
      statuses.saveStatus(viewer, { code: 'forbidden-status', name: '无权写入' })
    ).rejects.toMatchObject({ code: 'AUTH_FORBIDDEN' });

    const membership = await repository.get(
      'userGroupMemberships',
      `${bootstrap.userId}:status-viewer`
    );
    if (!membership) throw new Error('查看者成员关系缺失');
    await admin.setMembership(ownerActor, {
      userId: bootstrap.userId,
      groupId: 'status-viewer',
      enabled: false,
      expectedVersion: membership.version
    });
    await expect(statuses.listStatuses(viewer)).rejects.toMatchObject({ code: 'AUTH_FORBIDDEN' });
  });

  it('仅有新增权限的用户不能借由陈旧读取更新既有状态', async () => {
    const { repository, authorization, ownerActor } = await createOwnerFixture();
    const ownerStatuses = new StockStatusService(repository);
    const existing = await ownerStatuses.saveStatus(ownerActor, {
      code: 'race-protected',
      name: '竞争保护'
    });
    const admin = new AdminService(repository);
    await admin.saveGroup(ownerActor, {
      id: 'status-adder',
      name: '状态新增者',
      rolePermissions: { stockStatus: ['add'] }
    });
    await admin.createInvite(ownerActor, {
      targetOpenid: 'status-adder-openid',
      groupIds: ['status-adder']
    });
    const bootstrap = await new BootstrapService(repository).bootstrap('status-adder-openid');
    if (bootstrap.state !== 'ready') throw new Error('状态新增者初始化失败');
    const adder = await authorization.actorFor('status-adder-openid');
    const statuses = new StockStatusService(
      new HideFirstStatusReadRepository(repository, existing.code)
    );

    await expect(
      statuses.saveStatus(adder, {
        code: existing.code,
        name: '不应覆盖',
        expectedVersion: existing.version
      })
    ).rejects.toMatchObject({ code: 'AUTH_FORBIDDEN' });
    await expect(repository.get('stockStatuses', existing.code)).resolves.toMatchObject({
      name: existing.name,
      version: existing.version
    });
  });
});
