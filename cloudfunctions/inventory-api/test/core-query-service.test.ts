import { describe, expect, it } from 'vitest';
import type {
  ParameterTemplate,
  PartParameter,
  StockTracking,
  User,
  UserGroup,
  UserGroupMembership
} from '../src/domain/core-types';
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
    expect(result.items[0]).toMatchObject({
      ...serializeStockTracking(trackingFixture('track-2', new Date('2026-08-25T00:00:01.000Z'))),
      kindLabel: '收货入库'
    });
    const firstPage = await query.listStockTracking(ownerActor, {
      stockItemId: 'stock-1',
      limit: 1
    });
    expect(firstPage.items.map((item) => item.id)).toEqual(['track-2']);
    expect(firstPage.nextCursor).toBeTypeOf('string');
    if (!firstPage.nextCursor) throw new Error('缺少追溯下一页游标');
    const secondPage = await query.listStockTracking(ownerActor, {
      stockItemId: 'stock-1',
      limit: 1,
      cursor: firstPage.nextCursor
    });
    expect(secondPage.items.map((item) => item.id)).toEqual(['track-1']);
    expect(secondPage.nextCursor).toBeUndefined();
    await expect(query.listStockTracking(ownerActor, {})).rejects.toMatchObject({
      code: 'VALIDATION_FAILED'
    });
    await expect(
      query.listStockTracking(ownerActor, {
        stockItemId: 'stock-1',
        partId: 'part-1'
      })
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('物料与库存实体使用稳定游标分页', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    await repository.runTransaction(async (transaction) => {
      for (const [id, name] of [
        ['part-c', 'C 物料'],
        ['part-a', 'A 物料'],
        ['part-b', 'B 物料']
      ] as const) {
        await transaction.set('parts', id, partFixture(id, { name }));
      }
      await transaction.set('stockLocations', 'warehouse', locationFixture('warehouse'));
      await transaction.set('stockStatuses', 'available', stockStatusFixture('available'));
      for (const id of ['stock-c', 'stock-a', 'stock-b']) {
        await transaction.set(
          'stockItems',
          id,
          stockItemFixture(id, {
            partId: 'part-a',
            locationId: 'warehouse',
            statusCode: 'available'
          })
        );
      }
    });
    const query = new CoreQueryService(repository);

    const partsPage = await query.listPartsPage(ownerActor, { limit: 2 });
    expect(partsPage.items.map((item) => item.id)).toEqual(['part-a', 'part-b']);
    expect(partsPage.nextCursor).toBeTypeOf('string');
    if (!partsPage.nextCursor) throw new Error('缺少物料下一页游标');
    const remainingParts = await query.listPartsPage(ownerActor, {
      limit: 2,
      cursor: partsPage.nextCursor
    });
    expect(remainingParts.items.map((item) => item.id)).toEqual(['part-c']);
    expect(remainingParts.nextCursor).toBeUndefined();

    const stockPage = await query.listStockItemsPage(ownerActor, { limit: 2 });
    expect(stockPage.items).toHaveLength(2);
    expect(stockPage.nextCursor).toBeTypeOf('string');
    if (!stockPage.nextCursor) throw new Error('缺少库存下一页游标');
    const remainingStock = await query.listStockItemsPage(ownerActor, {
      limit: 2,
      cursor: stockPage.nextCursor
    });
    expect(remainingStock.items).toHaveLength(1);
    expect(new Set([...stockPage.items, ...remainingStock.items].map((item) => item.id))).toEqual(
      new Set(['stock-a', 'stock-b', 'stock-c'])
    );
  });

  it('库位选择器可分页读取全部活动库位，默认仍只返回顶层', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    await repository.runTransaction(async (transaction) => {
      await transaction.set('stockLocations', 'top-b', locationFixture('top-b', { name: 'B 仓' }));
      await transaction.set('stockLocations', 'top-a', locationFixture('top-a', { name: 'A 仓' }));
      await transaction.set(
        'stockLocations',
        'child-a',
        locationFixture('child-a', { name: 'A-01', parentId: 'top-a' })
      );
    });
    const query = new CoreQueryService(repository);

    const topLevel = await query.listStockLocationsPage(ownerActor, { limit: 10 });
    expect(topLevel.items.map((item) => item.id)).toEqual(['top-a', 'top-b']);

    const firstPage = await query.listStockLocationsPage(ownerActor, {
      includeAll: true,
      limit: 2
    });
    expect(firstPage.items.map((item) => item.id)).toEqual(['child-a', 'top-a']);
    expect(firstPage.nextCursor).toBeTypeOf('string');
    if (!firstPage.nextCursor) throw new Error('缺少库位下一页游标');
    const secondPage = await query.listStockLocationsPage(ownerActor, {
      includeAll: true,
      limit: 2,
      cursor: firstPage.nextCursor
    });
    expect(secondPage.items.map((item) => item.id)).toEqual(['top-b']);
    await expect(
      query.listStockLocationsPage(ownerActor, { parentId: 'top-a', includeAll: true })
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('物料与库位详情的首屏库存只返回一页并给出续页游标', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    await repository.runTransaction(async (transaction) => {
      await transaction.set('parts', 'part-page', partFixture('part-page'));
      await transaction.set('stockLocations', 'location-page', locationFixture('location-page'));
      await transaction.set('stockStatuses', 'available', stockStatusFixture('available'));
      for (let index = 1; index <= 21; index += 1) {
        const id = `stock-page-${String(index).padStart(2, '0')}`;
        await transaction.set(
          'stockItems',
          id,
          stockItemFixture(id, { partId: 'part-page', locationId: 'location-page' })
        );
      }
    });
    const query = new CoreQueryService(repository);

    const part = await query.getPart(ownerActor, 'part-page');
    expect(part.stockItems).toHaveLength(20);
    expect(part.stockItemsNextCursor).toBeTypeOf('string');

    const location = await query.getStockLocation(ownerActor, 'location-page');
    expect(location.stockItems).toHaveLength(20);
    expect(location.stockItemsNextCursor).toBeTypeOf('string');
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

      const parameterTemplate: ParameterTemplate = {
        id: 'template-voltage',
        name: '额定电压',
        modelType: 'part',
        description: '物料额定输入电压',
        unit: 'V',
        isCheckbox: false,
        uniqueScope: 'none',
        activeCategoryDefaultCount: 0,
        activePartParameterCount: 1,
        version: 1,
        createdAt: NOW,
        createdByUserId: 'user-owner',
        updatedAt: NOW,
        updatedByUserId: 'user-owner'
      };
      const partParameter: PartParameter = {
        id: 'parameter-voltage',
        partId: 'part-1',
        templateId: parameterTemplate.id,
        value: '12',
        version: 1,
        createdAt: NOW,
        createdByUserId: 'user-owner',
        updatedAt: NOW,
        updatedByUserId: 'user-owner'
      };
      await transaction.set('parameterTemplates', parameterTemplate.id, parameterTemplate);
      await transaction.set('partParameters', partParameter.id, partParameter);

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
    expect(location.stockItems[0]).toMatchObject({
      partName: '测试物料',
      partIpn: 'PART-PART-1',
      locationName: '子库位',
      locationPath: '父库位 / 子库位',
      statusName: 'available',
      statusColor: '#2E7D32',
      statusAvailable: true
    });
    expect(location.allowedActions).toContain('view');

    await expect(query.listStockItems(ownerActor, { locationId: 'child' })).resolves.toEqual([
      expect.objectContaining({
        id: 'stock-1',
        partName: '测试物料',
        locationPath: '父库位 / 子库位',
        statusName: 'available'
      })
    ]);

    const dashboard = await query.getDashboard(ownerActor);
    expect(dashboard.topLocations.map((item) => item.id)).toEqual(['parent']);
    expect(dashboard.recentTracking.map((item) => item.id)).toEqual(['track-1']);
    expect(dashboard.recentTracking[0]).toMatchObject({
      kindLabel: '收货入库',
      partIpn: 'PART-PART-1',
      unit: '个',
      delta: { quantityAtomic: 200, precision: 2, value: '+2.00' },
      before: { quantityAtomic: 0, precision: 2, value: '0.00' },
      after: { quantityAtomic: 200, precision: 2, value: '2.00' }
    });

    const ownerPart = await query.getPart(ownerActor, 'part-1');
    expect(ownerPart.allowedActions).toEqual(['view', 'add', 'change', 'delete']);
    expect(ownerPart.parameters[0]).toMatchObject({
      id: 'parameter-voltage',
      templateName: '额定电压',
      templateDescription: '物料额定输入电压',
      templateUnit: 'V',
      value: '12'
    });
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
