import { describe, expect, it } from 'vitest';
import type { StockTracking, User, UserGroup, UserGroupMembership } from '../src/domain/core-types';
import { CoreAuthorization } from '../src/auth/core-authorization';
import { CoreQueryService } from '../src/services/core-query-service';
import { createCoreInternalCode, serializeStockTracking } from '../src/services/core-serializers';
import {
  createOwnerFixture,
  NOW,
  locationFixture,
  partFixture,
  stockItemFixture,
  stockStatusFixture
} from './support/core-fixtures';

describe('CoreQueryService', () => {
  function trackingFixture(id: string, occurredAt: Date): StockTracking {
    return {
      id,
      commandId: 'command-1',
      lineNo: 1,
      stockItemId: 'stock-1',
      partId: 'part-1',
      kind: 'receive',
      deltaAtomic: 200,
      beforeAtomic: 0,
      afterAtomic: 200,
      note: '',
      actorUserId: 'user-owner',
      occurredAt,
      version: 1,
      createdAt: NOW,
      createdByUserId: 'user-owner',
      updatedAt: NOW,
      updatedByUserId: 'user-owner'
    };
  }

  it('按库存实体降序返回追溯并拒绝歧义范围', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    await repository.runTransaction(async (transaction) => {
      await transaction.set(
        'stockTracking',
        'track-2',
        trackingFixture('track-2', new Date('2026-08-25T00:00:01.000Z'))
      );
      await transaction.set('stockTracking', 'track-1', trackingFixture('track-1', NOW));
    });
    const query = new CoreQueryService(repository);

    const result = await query.listStockTracking(ownerActor, { stockItemId: 'stock-1' });
    expect(result.items.map((item) => item.id)).toEqual(['track-2', 'track-1']);
    expect(result.items[0]).toEqual(
      serializeStockTracking(trackingFixture('track-2', new Date('2026-08-25T00:00:01.000Z')))
    );
    expect(() => query.listStockTracking(ownerActor, {})).rejects.toMatchObject({
      code: 'VALIDATION_FAILED'
    });
    expect(() =>
      query.listStockTracking(ownerActor, {
        stockItemId: 'stock-1',
        partId: 'part-1'
      })
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('返回库位关系、最近追溯和权限动作', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    await repository.runTransaction(async (transaction) => {
      await transaction.set(
        'parts',
        'part-1',
        partFixture('part-1', {
          activeStockItemCount: 1
        })
      );
      await transaction.set(
        'stockLocations',
        'parent',
        locationFixture('parent', {
          name: '父库位',
          activeChildCount: 1,
          activeStockItemCount: 1
        })
      );
      await transaction.set(
        'stockLocations',
        'child',
        locationFixture('child', {
          name: '子库位',
          parentId: 'parent'
        })
      );
      await transaction.set('stockStatuses', 'available', stockStatusFixture('available'));
      await transaction.set(
        'stockItems',
        'stock-1',
        stockItemFixture('stock-1', {
          locationId: 'child',
          quantityAtomic: 200
        })
      );
      await transaction.set('stockTracking', 'track-1', trackingFixture('track-1', NOW));

      const readerUser: User = {
        id: 'user-reader',
        displayName: '只读用户',
        active: true,
        version: 1,
        createdAt: NOW,
        createdByUserId: 'user-owner',
        updatedAt: NOW,
        updatedByUserId: 'user-owner'
      };
      const readerGroup: UserGroup = {
        id: 'reader-group',
        name: '只读用户组',
        rolePermissions: {
          part: ['view'],
          partCategory: ['view'],
          stockItem: ['view'],
          stockLocation: ['view'],
          stockStatus: ['view']
        },
        version: 1,
        createdAt: NOW,
        createdByUserId: 'user-owner',
        updatedAt: NOW,
        updatedByUserId: 'user-owner'
      };
      const membership: UserGroupMembership = {
        id: 'user-reader:reader-group',
        userId: 'user-reader',
        groupId: 'reader-group',
        enabled: true,
        version: 1,
        createdAt: NOW,
        createdByUserId: 'user-owner',
        updatedAt: NOW,
        updatedByUserId: 'user-owner'
      };
      await transaction.set('users', readerUser.id, readerUser);
      await transaction.set('userGroups', readerGroup.id, readerGroup);
      await transaction.set('userGroupMemberships', membership.id, membership);
    });
    const query = new CoreQueryService(repository);
    const authorization = new CoreAuthorization(repository);
    const readerActor = await authorization.actorForUserId('user-reader');

    const location = await query.getStockLocation(ownerActor, 'child');
    expect(location.location.name).toBe('子库位');
    expect(location.ancestors.map((item) => item.id)).toEqual(['parent']);
    expect(location.childLocations).toEqual([]);
    expect(location.stockItems[0]?.quantity.value).toBe('2.00');
    expect(location.allowedActions).toContain('view');

    const dashboard = await query.getDashboard(ownerActor);
    expect(dashboard.topLocations.map((item) => item.id)).toEqual(['parent']);
    expect(dashboard.recentTracking.map((item) => item.id)).toEqual(['track-1']);

    const ownerPart = await query.getPart(ownerActor, 'part-1');
    expect(ownerPart.allowedActions).toEqual(['view', 'add', 'change', 'delete']);
    const readerLocation = await query.getStockLocation(readerActor, 'child');
    expect(readerLocation.allowedActions).toEqual(['view']);
  });

  it('扫码优先返回 StockItem，再返回 Part', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    await repository.runTransaction(async (transaction) => {
      await transaction.set(
        'parts',
        'part-1',
        partFixture('part-1', {
          ipn: 'PART-IPN',
          barcode: 'PART-BARCODE',
          activeStockItemCount: 1
        })
      );
      await transaction.set(
        'stockLocations',
        'warehouse-a',
        locationFixture('warehouse-a', {
          activeStockItemCount: 1
        })
      );
      await transaction.set(
        'stockStatuses',
        'available',
        stockStatusFixture('available', {
          activeStockItemCount: 1
        })
      );
      await transaction.set(
        'stockItems',
        'stock-1',
        stockItemFixture('stock-1', {
          partId: 'part-1',
          locationId: 'warehouse-a',
          statusCode: 'available',
          barcode: 'STOCK-BARCODE'
        })
      );
    });
    const query = new CoreQueryService(repository);

    await expect(query.resolveScan(ownerActor, { code: 'stock-barcode' })).resolves.toEqual({
      kind: 'stockItem',
      id: 'stock-1'
    });
    await expect(
      query.resolveScan(ownerActor, {
        code: createCoreInternalCode('stockItem', 'stock-1')
      })
    ).resolves.toEqual({ kind: 'stockItem', id: 'stock-1' });
    await expect(query.resolveScan(ownerActor, { code: 'part-ipn' })).resolves.toEqual({
      kind: 'part',
      id: 'part-1'
    });
  });

  it('Part 总库存只由非归档 StockItem 汇总', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    await repository.runTransaction(async (transaction) => {
      await transaction.set(
        'parts',
        'part-1',
        partFixture('part-1', {
          quantityPrecision: 2,
          activeStockItemCount: 1
        })
      );
      await transaction.set(
        'stockItems',
        'active',
        stockItemFixture('active', {
          partId: 'part-1',
          quantityAtomic: 200
        })
      );
      await transaction.set(
        'stockItems',
        'archived',
        stockItemFixture('archived', {
          partId: 'part-1',
          quantityAtomic: 999,
          archivedAt: new Date('2026-08-25T00:00:00.000Z'),
          archivedByUserId: ownerActor.userId,
          archiveReason: '已出库'
        })
      );
    });
    const query = new CoreQueryService(repository);

    await expect(query.getPart(ownerActor, 'part-1')).resolves.toMatchObject({
      stock: { quantityAtomic: 200, precision: 2, value: '2.00' }
    });
    await expect(query.getDashboard(ownerActor)).resolves.toMatchObject({
      partCount: 1,
      stockItemCount: 1,
      stockedPartCount: 1,
      quantities: [
        {
          unit: '个',
          quantityAtomic: 200,
          precision: 2,
          value: '2.00'
        }
      ]
    });
  });

  it('同一序列号无法唯一定位库存实体时明确返回冲突', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    await repository.runTransaction(async (transaction) => {
      await transaction.set(
        'parts',
        'part-a',
        partFixture('part-a', {
          trackingMode: 'serial',
          quantityPrecision: 0,
          activeStockItemCount: 1
        })
      );
      await transaction.set(
        'parts',
        'part-b',
        partFixture('part-b', {
          trackingMode: 'serial',
          quantityPrecision: 0,
          activeStockItemCount: 1
        })
      );
      await transaction.set(
        'stockItems',
        'stock-a',
        stockItemFixture('stock-a', {
          partId: 'part-a',
          quantityAtomic: 1,
          serialNumber: 'SERIAL-1'
        })
      );
      await transaction.set(
        'stockItems',
        'stock-b',
        stockItemFixture('stock-b', {
          partId: 'part-b',
          quantityAtomic: 1,
          serialNumber: 'SERIAL-1'
        })
      );
    });
    const query = new CoreQueryService(repository);

    await expect(query.resolveScan(ownerActor, { code: 'serial-1' })).rejects.toMatchObject({
      code: 'STATE_CONFLICT'
    });
  });
});
