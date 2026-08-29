import { describe, expect, it } from 'vitest';
import { AdminService } from '../src/services/admin-service';
import { BootstrapService } from '../src/services/bootstrap-service';
import { StockLocationService } from '../src/services/stock-location-service';
import type {
  CoreCollection,
  CoreInventoryRepository,
  CoreListQuery,
  CoreTransaction
} from '../src/repositories/core-inventory-repository';
import type { CoreCollectionMap } from '../src/domain/core-types';
import { createOwnerFixture } from './support/core-fixtures';

class FirstLocationReadHiddenRepository implements CoreInventoryRepository {
  private firstTargetRead = true;

  constructor(
    private readonly inner: CoreInventoryRepository,
    private readonly targetId: string
  ) {}

  async get<C extends CoreCollection>(
    collection: C,
    id: string
  ): Promise<CoreCollectionMap[C] | null> {
    if (this.firstTargetRead && collection === 'stockLocations' && id === this.targetId) {
      this.firstTargetRead = false;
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

describe('库位服务', () => {
  it('用同一请求 ID 重放库位创建且拒绝不同载荷复用', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const locations = new StockLocationService(repository);
    const input = { requestId: 'create-location-1', name: 'A 区' };

    const location = await locations.saveLocation(ownerActor, input);
    const replayed = await locations.saveLocation(ownerActor, input);

    expect(replayed.id).toBe(location.id);
    await expect(repository.list('stockLocations', {})).resolves.toHaveLength(1);
    await expect(
      locations.saveLocation(ownerActor, { ...input, name: 'B 区' })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
  });

  it('创建子库位时维护父级的直接活动子级计数', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const locations = new StockLocationService(repository);

    const warehouse = await locations.saveLocation(ownerActor, {
      id: 'warehouse',
      name: '总仓'
    });
    const shelf = await locations.saveLocation(ownerActor, {
      id: 'shelf-a',
      name: 'A 货架',
      parentId: warehouse.id
    });

    expect(shelf).toMatchObject({ parentId: warehouse.id, activeChildCount: 0 });
    await expect(repository.get('stockLocations', warehouse.id)).resolves.toMatchObject({
      activeChildCount: 1
    });
  });

  it('有活动库存的库位不能改为结构库位', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const locations = new StockLocationService(repository);
    const location = await locations.saveLocation(ownerActor, {
      id: 'stocked-location',
      name: '有库存库位'
    });
    await repository.runTransaction(async (transaction) => {
      await transaction.set('stockLocations', location.id, {
        ...location,
        activeStockItemCount: 1
      });
    });

    await expect(
      locations.saveLocation(ownerActor, {
        id: location.id,
        name: location.name,
        isStructural: true,
        expectedVersion: location.version
      })
    ).rejects.toMatchObject({
      code: 'STATE_CONFLICT',
      message: '结构库位不能包含活动库存'
    });
  });

  it('支持深层重挂、拒绝环并维护旧新父级计数', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const locations = new StockLocationService(repository);
    const root = await locations.saveLocation(ownerActor, { id: 'root', name: '根库位' });
    const branch = await locations.saveLocation(ownerActor, {
      id: 'branch',
      name: '分区',
      parentId: root.id
    });
    const leaf = await locations.saveLocation(ownerActor, {
      id: 'leaf',
      name: '货架',
      parentId: branch.id
    });
    const otherRoot = await locations.saveLocation(ownerActor, {
      id: 'other-root',
      name: '另一根库位'
    });
    const currentRoot = await repository.get('stockLocations', root.id);
    if (!currentRoot) throw new Error('根库位缺失');

    await expect(
      locations.reparentLocation(ownerActor, root.id, leaf.id, currentRoot.version)
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });

    await expect(
      locations.reparentLocation(ownerActor, leaf.id, otherRoot.id, leaf.version)
    ).resolves.toMatchObject({ parentId: otherRoot.id });
    await expect(repository.get('stockLocations', branch.id)).resolves.toMatchObject({
      activeChildCount: 0
    });
    await expect(repository.get('stockLocations', otherRoot.id)).resolves.toMatchObject({
      activeChildCount: 1
    });
  });

  it('归档拒绝活动库存或子级，并写入审计字段和父级计数', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const locations = new StockLocationService(repository);
    const parent = await locations.saveLocation(ownerActor, { id: 'parent', name: '父级' });
    const child = await locations.saveLocation(ownerActor, {
      id: 'child',
      name: '子级',
      parentId: parent.id
    });
    const currentParent = await repository.get('stockLocations', parent.id);
    if (!currentParent) throw new Error('父级库位缺失');

    await expect(
      locations.archiveLocation(ownerActor, parent.id, currentParent.version, '停用')
    ).rejects.toMatchObject({ code: 'ARCHIVE_CONFLICT' });

    await repository.runTransaction(async (transaction) => {
      await transaction.set('stockLocations', child.id, {
        ...child,
        activeStockItemCount: 1
      });
    });
    await expect(
      locations.archiveLocation(ownerActor, child.id, child.version, '停用')
    ).rejects.toMatchObject({ code: 'ARCHIVE_CONFLICT' });

    await repository.runTransaction(async (transaction) => {
      await transaction.set('stockLocations', child.id, {
        ...child,
        activeStockItemCount: 0
      });
    });
    await expect(
      locations.archiveLocation(ownerActor, child.id, child.version, ' 停用 ')
    ).resolves.toMatchObject({
      archivedByUserId: ownerActor.userId,
      archiveReason: '停用'
    });
    await expect(repository.get('stockLocations', parent.id)).resolves.toMatchObject({
      activeChildCount: 0
    });
  });

  it('外部标记不继承，并以刷新后的权限和版本保护读写', async () => {
    const { repository, authorization, ownerActor } = await createOwnerFixture();
    const locations = new StockLocationService(repository);
    const external = await locations.saveLocation(ownerActor, {
      id: 'external',
      name: '维修点',
      isExternal: true
    });
    const child = await locations.saveLocation(ownerActor, {
      id: 'external-child',
      name: '维修架',
      parentId: external.id
    });
    const structural = await locations.saveLocation(ownerActor, {
      id: 'structural',
      name: '结构节点',
      isStructural: true
    });

    expect(child.isExternal).toBe(false);
    expect(structural).toMatchObject({ isStructural: true, activeStockItemCount: 0 });
    await expect(
      locations.saveLocation(ownerActor, {
        id: external.id,
        name: '维修点（旧版本）',
        expectedVersion: external.version
      })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
    await expect(
      locations.saveLocation(ownerActor, {
        id: 'versioned-new-location',
        name: '错误新建',
        expectedVersion: 1
      })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });

    const admin = new AdminService(repository);
    await admin.saveGroup(ownerActor, {
      id: 'location-viewer',
      name: '库位查看者',
      rolePermissions: { stockLocation: ['view'] }
    });
    await admin.createInvite(ownerActor, {
      targetOpenid: 'location-viewer-openid',
      groupIds: ['location-viewer']
    });
    await new BootstrapService(repository).bootstrap('location-viewer-openid');
    const viewer = await authorization.actorFor('location-viewer-openid');

    await expect(locations.listLocations(viewer)).resolves.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: external.id })])
    );
    await expect(
      locations.saveLocation(viewer, { id: 'forbidden-location', name: '无权写入' })
    ).rejects.toMatchObject({ code: 'AUTH_FORBIDDEN' });
  });

  it('仅有 add 权限的用户不能借由事务外伪造空读更新已有库位', async () => {
    const { repository, authorization, ownerActor } = await createOwnerFixture();
    const ownerLocations = new StockLocationService(repository);
    const existing = await ownerLocations.saveLocation(ownerActor, {
      id: 'protected-location',
      name: '受保护库位'
    });
    const admin = new AdminService(repository);
    await admin.saveGroup(ownerActor, {
      id: 'location-adder',
      name: '库位创建者',
      rolePermissions: { stockLocation: ['add'] }
    });
    await admin.createInvite(ownerActor, {
      targetOpenid: 'location-adder-openid',
      groupIds: ['location-adder']
    });
    await new BootstrapService(repository).bootstrap('location-adder-openid');
    const adder = await authorization.actorFor('location-adder-openid');
    const locations = new StockLocationService(
      new FirstLocationReadHiddenRepository(repository, existing.id)
    );

    await expect(
      locations.saveLocation(adder, {
        id: existing.id,
        name: '越权改写',
        expectedVersion: existing.version
      })
    ).rejects.toMatchObject({ code: 'AUTH_FORBIDDEN' });
    await expect(repository.get('stockLocations', existing.id)).resolves.toMatchObject({
      name: existing.name,
      version: existing.version
    });
  });
});
