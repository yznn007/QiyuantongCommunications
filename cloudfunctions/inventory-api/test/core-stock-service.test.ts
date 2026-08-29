import { describe, expect, it } from 'vitest';
import { CoreStockService } from '../src/services/core-stock-service';
import {
  NOW,
  createOwnerFixture,
  locationFixture,
  partFixture,
  stockItemFixture,
  stockStatusFixture
} from './support/core-fixtures';

describe('CoreStockService 库存命令', () => {
  it('收货始终创建新 StockItem，并在同一事务写入命令、追踪和关系计数', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    await repository.runTransaction(async (transaction) => {
      await transaction.set(
        'parts',
        'cable',
        partFixture('cable', { trackingMode: 'batch', quantityPrecision: 2 })
      );
      await transaction.set('stockLocations', 'warehouse-a', locationFixture('warehouse-a'));
      await transaction.set('stockStatuses', 'available', stockStatusFixture('available'));
    });
    const stock = new CoreStockService(repository);

    const result = await stock.receive(ownerActor, {
      requestId: 'receive-1',
      partId: 'cable',
      locationId: 'warehouse-a',
      statusCode: 'available',
      quantity: '12.50',
      batchCode: ' lot-20260825 '
    });

    expect(result.stockItem).toMatchObject({
      partId: 'cable',
      locationId: 'warehouse-a',
      statusCode: 'available',
      quantityAtomic: 1250,
      batchCode: 'LOT-20260825'
    });
    await expect(
      repository.list('stockItems', { where: { partId: 'cable' } })
    ).resolves.toHaveLength(1);
    await expect(repository.get('stockCommands', 'receive-1')).resolves.toMatchObject({
      id: 'receive-1',
      kind: 'receive'
    });
    await expect(
      repository.list('stockTracking', { where: { commandId: 'receive-1' } })
    ).resolves.toEqual([
      expect.objectContaining({
        stockItemId: result.stockItem.id,
        beforeAtomic: 0,
        afterAtomic: 1250,
        deltaAtomic: 1250
      })
    ]);
    await expect(repository.get('parts', 'cable')).resolves.toMatchObject({
      activeStockItemCount: 1
    });
    await expect(repository.get('stockLocations', 'warehouse-a')).resolves.toMatchObject({
      activeStockItemCount: 1
    });
    await expect(repository.get('stockStatuses', 'available')).resolves.toMatchObject({
      activeStockItemCount: 1
    });
  });

  it('相同 requestId 只执行一次，不同载荷复用 requestId 必须失败', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    await repository.runTransaction(async (transaction) => {
      await transaction.set(
        'parts',
        'cable',
        partFixture('cable', { trackingMode: 'batch', quantityPrecision: 2 })
      );
      await transaction.set('stockLocations', 'warehouse-a', locationFixture('warehouse-a'));
      await transaction.set('stockStatuses', 'available', stockStatusFixture('available'));
    });
    const stock = new CoreStockService(repository);
    const input = {
      requestId: 'receive-idempotent',
      partId: 'cable',
      locationId: 'warehouse-a',
      statusCode: 'available',
      quantity: '1.0',
      batchCode: 'LOT-1'
    };

    const first = await stock.receive(ownerActor, input);
    await expect(stock.receive(ownerActor, { ...input, quantity: '1.00' })).resolves.toMatchObject({
      stockItem: { id: first.stockItem.id }
    });
    await expect(
      repository.list('stockItems', { where: { partId: 'cable' } })
    ).resolves.toHaveLength(1);
    await expect(stock.receive(ownerActor, { ...input, quantity: '2.00' })).rejects.toMatchObject({
      code: 'STATE_CONFLICT'
    });
  });

  it('加量使用精确数量、当前版本，并写入前后值追踪', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    await repository.runTransaction(async (transaction) => {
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
          partId: 'cable',
          locationId: 'warehouse-a',
          statusCode: 'available',
          quantityAtomic: 200
        })
      );
      await transaction.set(
        'parts',
        'cable',
        partFixture('cable', {
          quantityPrecision: 2,
          activeStockItemCount: 1
        })
      );
    });
    const stock = new CoreStockService(repository);

    const result = await stock.add(ownerActor, {
      requestId: 'add-1',
      stockItemId: 'stock-1',
      quantity: '0.50',
      expectedVersion: 1
    });

    expect(result.stockItem).toMatchObject({ quantityAtomic: 250, version: 2 });
    await expect(repository.get('stockItems', 'stock-1')).resolves.toMatchObject({
      quantityAtomic: 250,
      version: 2
    });
    await expect(
      repository.list('stockTracking', { where: { commandId: 'add-1' } })
    ).resolves.toEqual([
      expect.objectContaining({ beforeAtomic: 200, afterAtomic: 250, deltaAtomic: 50 })
    ]);
  });

  it('新增和移除数量必须为正数，零数量不得生成命令', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    await repository.runTransaction(async (transaction) => {
      await transaction.set(
        'parts',
        'cable',
        partFixture('cable', {
          quantityPrecision: 2,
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
          partId: 'cable',
          locationId: 'warehouse-a',
          statusCode: 'available',
          quantityAtomic: 200
        })
      );
    });
    const stock = new CoreStockService(repository);

    await expect(
      stock.add(ownerActor, {
        requestId: 'add-zero',
        stockItemId: 'stock-1',
        quantity: '0',
        expectedVersion: 1
      })
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(
      stock.remove(ownerActor, {
        requestId: 'remove-zero',
        stockItemId: 'stock-1',
        quantity: '0',
        expectedVersion: 1
      })
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(repository.get('stockItems', 'stock-1')).resolves.toMatchObject({
      quantityAtomic: 200,
      version: 1
    });
    await expect(repository.get('stockCommands', 'add-zero')).resolves.toBeNull();
    await expect(repository.get('stockCommands', 'remove-zero')).resolves.toBeNull();
  });

  it('库存不足时不写命令、不写追踪也不改变数量', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    await repository.runTransaction(async (transaction) => {
      await transaction.set(
        'parts',
        'cable',
        partFixture('cable', {
          quantityPrecision: 2,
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
          partId: 'cable',
          locationId: 'warehouse-a',
          statusCode: 'available',
          quantityAtomic: 200
        })
      );
    });
    const stock = new CoreStockService(repository);

    await expect(
      stock.remove(ownerActor, {
        requestId: 'remove-too-much',
        stockItemId: 'stock-1',
        quantity: '999',
        expectedVersion: 1
      })
    ).rejects.toMatchObject({ code: 'STOCK_INSUFFICIENT' });
    await expect(repository.get('stockCommands', 'remove-too-much')).resolves.toBeNull();
    await expect(
      repository.list('stockTracking', { where: { commandId: 'remove-too-much' } })
    ).resolves.toEqual([]);
    await expect(repository.get('stockItems', 'stock-1')).resolves.toMatchObject({
      quantityAtomic: 200,
      version: 1
    });
  });

  it('移除至零时归档库存实体并递减所有直接关系计数', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    await repository.runTransaction(async (transaction) => {
      await transaction.set(
        'parts',
        'cable',
        partFixture('cable', {
          quantityPrecision: 2,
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
          partId: 'cable',
          locationId: 'warehouse-a',
          statusCode: 'available',
          quantityAtomic: 200
        })
      );
    });
    const stock = new CoreStockService(repository);

    const result = await stock.remove(ownerActor, {
      requestId: 'remove-all',
      stockItemId: 'stock-1',
      quantity: '2.00',
      expectedVersion: 1,
      note: '领用完毕'
    });

    expect(result.stockItem.quantityAtomic).toBe(0);
    expect(result.stockItem.archivedAt).toBeInstanceOf(Date);
    expect(result.stockItem.archiveReason).toBe('领用完毕');
    await expect(repository.get('parts', 'cable')).resolves.toMatchObject({
      activeStockItemCount: 0
    });
    await expect(repository.get('stockLocations', 'warehouse-a')).resolves.toMatchObject({
      activeStockItemCount: 0
    });
    await expect(repository.get('stockStatuses', 'available')).resolves.toMatchObject({
      activeStockItemCount: 0
    });
  });

  it('部分调拨保留来源并产生带谱系的新库存实体', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    await repository.runTransaction(async (transaction) => {
      await transaction.set(
        'parts',
        'cable',
        partFixture('cable', {
          quantityPrecision: 2,
          trackingMode: 'batch',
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
      await transaction.set('stockLocations', 'shop-b', locationFixture('shop-b'));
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
          partId: 'cable',
          locationId: 'warehouse-a',
          statusCode: 'available',
          quantityAtomic: 500,
          batchCode: 'LOT-1'
        })
      );
    });
    const stock = new CoreStockService(repository);

    const result = await stock.transfer(ownerActor, {
      requestId: 'transfer-1',
      stockItemId: 'stock-1',
      toLocationId: 'shop-b',
      quantity: '2',
      expectedVersion: 1
    });

    await expect(repository.get('stockItems', 'stock-1')).resolves.toMatchObject({
      quantityAtomic: 300,
      locationId: 'warehouse-a'
    });
    expect(result.createdStockItem).toMatchObject({
      sourceStockItemId: 'stock-1',
      locationId: 'shop-b',
      quantityAtomic: 200,
      batchCode: 'LOT-1'
    });
    await expect(repository.get('parts', 'cable')).resolves.toMatchObject({
      activeStockItemCount: 2
    });
    await expect(repository.get('stockLocations', 'shop-b')).resolves.toMatchObject({
      activeStockItemCount: 1
    });
    await expect(repository.get('stockStatuses', 'available')).resolves.toMatchObject({
      activeStockItemCount: 2
    });
    await expect(
      repository.list('stockTracking', { where: { commandId: 'transfer-1' } })
    ).resolves.toHaveLength(2);
  });

  it('全量调拨只更新现有实体的地点和两端地点计数', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    await repository.runTransaction(async (transaction) => {
      await transaction.set(
        'parts',
        'cable',
        partFixture('cable', {
          quantityPrecision: 2,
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
      await transaction.set('stockLocations', 'shop-b', locationFixture('shop-b'));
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
          partId: 'cable',
          locationId: 'warehouse-a',
          statusCode: 'available',
          quantityAtomic: 500
        })
      );
    });
    const stock = new CoreStockService(repository);

    const result = await stock.transfer(ownerActor, {
      requestId: 'transfer-all',
      stockItemId: 'stock-1',
      toLocationId: 'shop-b',
      quantity: '5',
      expectedVersion: 1
    });

    expect(result).toMatchObject({ stockItem: { id: 'stock-1', locationId: 'shop-b' } });
    expect(result.createdStockItem).toBeUndefined();
    await expect(
      repository.list('stockItems', { where: { partId: 'cable' } })
    ).resolves.toHaveLength(1);
    await expect(repository.get('stockLocations', 'warehouse-a')).resolves.toMatchObject({
      activeStockItemCount: 0
    });
    await expect(repository.get('stockLocations', 'shop-b')).resolves.toMatchObject({
      activeStockItemCount: 1
    });
    await expect(repository.get('parts', 'cable')).resolves.toMatchObject({
      activeStockItemCount: 1
    });
    await expect(repository.get('stockStatuses', 'available')).resolves.toMatchObject({
      activeStockItemCount: 1
    });
  });

  it('调整必须填写原因，归零时沿用库存实体归档规则', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    await repository.runTransaction(async (transaction) => {
      await transaction.set(
        'parts',
        'cable',
        partFixture('cable', {
          quantityPrecision: 2,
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
          partId: 'cable',
          locationId: 'warehouse-a',
          statusCode: 'available',
          quantityAtomic: 200
        })
      );
    });
    const stock = new CoreStockService(repository);

    await expect(
      stock.adjust(ownerActor, {
        requestId: 'adjust-without-reason',
        stockItemId: 'stock-1',
        quantity: '0',
        expectedVersion: 1,
        reason: ' '
      })
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    const result = await stock.adjust(ownerActor, {
      requestId: 'adjust-zero',
      stockItemId: 'stock-1',
      quantity: '0',
      expectedVersion: 1,
      reason: '盘亏'
    });

    expect(result.stockItem.quantityAtomic).toBe(0);
    expect(result.stockItem.archivedAt).toBeInstanceOf(Date);
    await expect(
      repository.list('stockTracking', { where: { commandId: 'adjust-zero' } })
    ).resolves.toEqual([
      expect.objectContaining({
        deltaAtomic: -200,
        beforeAtomic: 200,
        afterAtomic: 0,
        note: '盘亏'
      })
    ]);
    await expect(repository.get('parts', 'cable')).resolves.toMatchObject({
      activeStockItemCount: 0
    });
  });

  it('合并同物料、同状态、同批次库存，归档来源并保留谱系和追踪', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    await repository.runTransaction(async (transaction) => {
      await transaction.set(
        'parts',
        'cable',
        partFixture('cable', {
          quantityPrecision: 2,
          trackingMode: 'batch',
          activeStockItemCount: 2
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
        'stockLocations',
        'warehouse-b',
        locationFixture('warehouse-b', {
          activeStockItemCount: 1
        })
      );
      await transaction.set('stockLocations', 'warehouse-c', locationFixture('warehouse-c'));
      await transaction.set(
        'stockStatuses',
        'available',
        stockStatusFixture('available', {
          activeStockItemCount: 2
        })
      );
      await transaction.set(
        'stockItems',
        'stock-1',
        stockItemFixture('stock-1', {
          partId: 'cable',
          locationId: 'warehouse-a',
          statusCode: 'available',
          quantityAtomic: 200,
          batchCode: 'LOT-1'
        })
      );
      await transaction.set(
        'stockItems',
        'stock-2',
        stockItemFixture('stock-2', {
          partId: 'cable',
          locationId: 'warehouse-b',
          statusCode: 'available',
          quantityAtomic: 300,
          batchCode: 'LOT-1'
        })
      );
    });
    const stock = new CoreStockService(repository);

    const result = await stock.merge(ownerActor, {
      requestId: 'merge-1',
      sourceStockItems: [
        { stockItemId: 'stock-2', expectedVersion: 1 },
        { stockItemId: 'stock-1', expectedVersion: 1 }
      ],
      toLocationId: 'warehouse-c',
      note: '同批次合并'
    });

    expect(result.stockItem).toMatchObject({
      partId: 'cable',
      locationId: 'warehouse-c',
      statusCode: 'available',
      quantityAtomic: 500,
      batchCode: 'LOT-1',
      mergedFromStockItemIds: ['stock-1', 'stock-2']
    });
    await expect(
      stock.merge(ownerActor, {
        requestId: 'merge-1',
        sourceStockItems: [
          { stockItemId: 'stock-1', expectedVersion: 1 },
          { stockItemId: 'stock-2', expectedVersion: 1 }
        ],
        toLocationId: 'warehouse-c',
        note: '同批次合并'
      })
    ).resolves.toMatchObject({ stockItem: { id: result.stockItem.id } });
    const mergedSourceOne = await repository.get('stockItems', 'stock-1');
    expect(mergedSourceOne?.quantityAtomic).toBe(0);
    expect(mergedSourceOne?.archivedAt).toBeInstanceOf(Date);
    expect(mergedSourceOne?.archiveReason).toBe('同批次合并');
    const mergedSourceTwo = await repository.get('stockItems', 'stock-2');
    expect(mergedSourceTwo?.quantityAtomic).toBe(0);
    expect(mergedSourceTwo?.archivedAt).toBeInstanceOf(Date);
    expect(mergedSourceTwo?.archiveReason).toBe('同批次合并');
    await expect(repository.get('parts', 'cable')).resolves.toMatchObject({
      activeStockItemCount: 1
    });
    await expect(repository.get('stockLocations', 'warehouse-a')).resolves.toMatchObject({
      activeStockItemCount: 0
    });
    await expect(repository.get('stockLocations', 'warehouse-b')).resolves.toMatchObject({
      activeStockItemCount: 0
    });
    await expect(repository.get('stockLocations', 'warehouse-c')).resolves.toMatchObject({
      activeStockItemCount: 1
    });
    await expect(repository.get('stockStatuses', 'available')).resolves.toMatchObject({
      activeStockItemCount: 1
    });
    await expect(
      repository.list('stockTracking', { where: { commandId: 'merge-1' } })
    ).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ stockItemId: 'stock-1', beforeAtomic: 200, afterAtomic: 0 }),
        expect.objectContaining({ stockItemId: 'stock-2', beforeAtomic: 300, afterAtomic: 0 }),
        expect.objectContaining({
          stockItemId: result.stockItem.id,
          beforeAtomic: 0,
          afterAtomic: 500
        })
      ])
    );
  });

  it('盘点在同一事务中按当前库存结算盘点行、会话计数与追踪', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    await repository.runTransaction(async (transaction) => {
      await transaction.set(
        'parts',
        'cable',
        partFixture('cable', {
          quantityPrecision: 2,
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
          partId: 'cable',
          locationId: 'warehouse-a',
          statusCode: 'available',
          quantityAtomic: 300,
          version: 2
        })
      );
      await transaction.set('stocktakes', 'stocktake-1', {
        id: 'stocktake-1',
        state: 'open',
        openedByUserId: ownerActor.userId,
        openedAt: NOW,
        remainingLineCount: 1,
        version: 1,
        createdAt: NOW,
        createdByUserId: ownerActor.userId,
        updatedAt: NOW,
        updatedByUserId: ownerActor.userId
      });
      await transaction.set('stocktakeLines', 'line-1', {
        id: 'line-1',
        stocktakeId: 'stocktake-1',
        stockItemId: 'stock-1',
        expectedVersion: 2,
        expectedAtomic: 300,
        version: 1,
        createdAt: NOW,
        createdByUserId: ownerActor.userId,
        updatedAt: NOW,
        updatedByUserId: ownerActor.userId
      });
    });
    const stock = new CoreStockService(repository);

    const result = await stock.count(ownerActor, {
      requestId: 'count-1',
      stocktakeId: 'stocktake-1',
      stocktakeLineId: 'line-1',
      quantity: '2.50',
      reason: '实盘'
    });

    expect(result.stockItem).toMatchObject({ quantityAtomic: 250, version: 3 });
    await expect(repository.get('stocktakeLines', 'line-1')).resolves.toMatchObject({
      countedAtomic: 250,
      commandId: 'count-1',
      version: 2
    });
    await expect(repository.get('stocktakes', 'stocktake-1')).resolves.toMatchObject({
      remainingLineCount: 0,
      version: 2
    });
    await expect(repository.get('stockCommands', 'count-1')).resolves.toMatchObject({
      kind: 'count'
    });
    await expect(
      repository.list('stockTracking', { where: { commandId: 'count-1' } })
    ).resolves.toEqual([
      expect.objectContaining({
        beforeAtomic: 300,
        afterAtomic: 250,
        deltaAtomic: -50,
        note: '实盘'
      })
    ]);
  });

  it('盘点拒绝用陈旧快照覆盖盘点后发生变更的库存', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    await repository.runTransaction(async (transaction) => {
      await transaction.set('parts', 'cable', partFixture('cable', { quantityPrecision: 2 }));
      await transaction.set(
        'stockItems',
        'stock-1',
        stockItemFixture('stock-1', {
          partId: 'cable',
          locationId: 'warehouse-a',
          statusCode: 'available',
          quantityAtomic: 300,
          version: 2
        })
      );
      await transaction.set('stocktakes', 'stocktake-stale', {
        id: 'stocktake-stale',
        state: 'open',
        openedByUserId: ownerActor.userId,
        openedAt: NOW,
        remainingLineCount: 1,
        version: 1,
        createdAt: NOW,
        createdByUserId: ownerActor.userId,
        updatedAt: NOW,
        updatedByUserId: ownerActor.userId
      });
      await transaction.set('stocktakeLines', 'line-stale', {
        id: 'line-stale',
        stocktakeId: 'stocktake-stale',
        stockItemId: 'stock-1',
        expectedVersion: 1,
        expectedAtomic: 200,
        version: 1,
        createdAt: NOW,
        createdByUserId: ownerActor.userId,
        updatedAt: NOW,
        updatedByUserId: ownerActor.userId
      });
    });
    const stock = new CoreStockService(repository);

    await expect(
      stock.count(ownerActor, {
        requestId: 'count-stale',
        stocktakeId: 'stocktake-stale',
        stocktakeLineId: 'line-stale',
        quantity: '2.50',
        reason: '陈旧实盘'
      })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
    await expect(repository.get('stockItems', 'stock-1')).resolves.toMatchObject({
      quantityAtomic: 300,
      version: 2
    });
    const staleLine = await repository.get('stocktakeLines', 'line-stale');
    expect(staleLine).toMatchObject({ version: 1 });
    expect(staleLine).not.toHaveProperty('countedAtomic');
    expect(staleLine).not.toHaveProperty('commandId');
    await expect(repository.get('stockCommands', 'count-stale')).resolves.toBeNull();
    await expect(
      repository.list('stockTracking', { where: { commandId: 'count-stale' } })
    ).resolves.toEqual([]);
  });
});
