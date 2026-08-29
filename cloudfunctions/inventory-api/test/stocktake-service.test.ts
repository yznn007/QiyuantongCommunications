import { describe, expect, it } from 'vitest';
import { sha256 } from '../src/domain/identity';
import { StocktakeService } from '../src/services/stocktake-service';
import {
  NOW,
  createOwnerFixture,
  locationFixture,
  partFixture,
  stockItemFixture,
  stockStatusFixture
} from './support/core-fixtures';

describe('StocktakeService', () => {
  it('无地点范围的盘点通过指定库存实体建立行，并只经库存命令结算', async () => {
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
    const stocktakes = new StocktakeService(repository);

    const session = await stocktakes.open(ownerActor, {});
    expect(session).toMatchObject({ state: 'open', remainingLineCount: 0 });
    const line = await stocktakes.createLine(ownerActor, {
      stocktakeId: session.id,
      stockItemId: 'stock-1'
    });
    expect(line).toMatchObject({
      stocktakeId: session.id,
      stockItemId: 'stock-1',
      expectedVersion: 1,
      expectedAtomic: 200
    });
    const readableDetail = await stocktakes.get(ownerActor, session.id);
    expect(readableDetail.lines[0]).toMatchObject({
      partIpn: 'PART-CABLE',
      partName: '测试物料',
      partUnit: '个',
      locationName: '测试库位',
      statusName: 'available',
      expectedQuantity: { quantityAtomic: 200, precision: 2, value: '2.00' }
    });

    const counted = await stocktakes.count(ownerActor, {
      requestId: 'count-1',
      stocktakeId: session.id,
      stocktakeLineId: line.id,
      quantity: '1.50',
      reason: '实盘'
    });
    expect(counted.stockItem).toMatchObject({ quantityAtomic: 150 });
    await expect(repository.get('stocktakeLines', line.id)).resolves.toMatchObject({
      countedAtomic: 150,
      commandId: 'count-1'
    });
    const closed = await stocktakes.close(ownerActor, {
      stocktakeId: session.id,
      expectedVersion: counted.stocktake.version
    });
    expect(closed).toMatchObject({ state: 'closed', remainingLineCount: 0 });
  });

  it('地点范围盘点只为该地点的活动库存建立确定性快照行', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    await repository.runTransaction(async (transaction) => {
      await transaction.set(
        'parts',
        'cable',
        partFixture('cable', {
          quantityPrecision: 2,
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
        'shop-b',
        locationFixture('shop-b', {
          activeStockItemCount: 1
        })
      );
      await transaction.set(
        'stockStatuses',
        'available',
        stockStatusFixture('available', {
          activeStockItemCount: 2
        })
      );
      await transaction.set(
        'stockItems',
        'stock-a',
        stockItemFixture('stock-a', {
          partId: 'cable',
          locationId: 'warehouse-a',
          statusCode: 'available',
          quantityAtomic: 200
        })
      );
      await transaction.set(
        'stockItems',
        'stock-b',
        stockItemFixture('stock-b', {
          partId: 'cable',
          locationId: 'shop-b',
          statusCode: 'available',
          quantityAtomic: 300
        })
      );
    });
    const stocktakes = new StocktakeService(repository);

    const session = await stocktakes.open(ownerActor, { scopeLocationId: 'warehouse-a' });

    expect(session).toMatchObject({
      state: 'open',
      scopeLocationId: 'warehouse-a',
      remainingLineCount: 1
    });
    await expect(stocktakes.get(ownerActor, session.id)).resolves.toMatchObject({
      stocktake: {
        scopeLocationName: '测试库位',
        scopeLocationPath: '测试库位'
      }
    });
    await expect(
      repository.list('stocktakeLines', { where: { stocktakeId: session.id } })
    ).resolves.toEqual([
      expect.objectContaining({ stockItemId: 'stock-a', expectedAtomic: 200, expectedVersion: 1 })
    ]);
  });

  it('恢复准备中的地点范围盘点时只补齐缺少的确定性快照行', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const stocktakeId = 'stocktake-preparing';
    const existingLineId = sha256(`stocktake-line\0${stocktakeId}\0stock-a`);
    await repository.runTransaction(async (transaction) => {
      await transaction.set(
        'parts',
        'cable',
        partFixture('cable', {
          quantityPrecision: 2,
          activeStockItemCount: 2
        })
      );
      await transaction.set(
        'stockLocations',
        'warehouse-a',
        locationFixture('warehouse-a', {
          activeStockItemCount: 2
        })
      );
      await transaction.set(
        'stockStatuses',
        'available',
        stockStatusFixture('available', {
          activeStockItemCount: 2
        })
      );
      await transaction.set(
        'stockItems',
        'stock-a',
        stockItemFixture('stock-a', {
          partId: 'cable',
          locationId: 'warehouse-a',
          statusCode: 'available',
          quantityAtomic: 200
        })
      );
      await transaction.set(
        'stockItems',
        'stock-b',
        stockItemFixture('stock-b', {
          partId: 'cable',
          locationId: 'warehouse-a',
          statusCode: 'available',
          quantityAtomic: 300
        })
      );
      await transaction.set('stocktakes', stocktakeId, {
        id: stocktakeId,
        scopeLocationId: 'warehouse-a',
        state: 'preparing',
        openedByUserId: ownerActor.userId,
        openedAt: NOW,
        remainingLineCount: 0,
        version: 1,
        createdAt: NOW,
        createdByUserId: ownerActor.userId,
        updatedAt: NOW,
        updatedByUserId: ownerActor.userId
      });
      await transaction.set('stocktakeLines', existingLineId, {
        id: existingLineId,
        stocktakeId,
        stockItemId: 'stock-a',
        expectedVersion: 1,
        expectedAtomic: 200,
        version: 1,
        createdAt: NOW,
        createdByUserId: ownerActor.userId,
        updatedAt: NOW,
        updatedByUserId: ownerActor.userId
      });
    });
    const stocktakes = new StocktakeService(repository);

    const session = await stocktakes.resumeOpen(ownerActor, { stocktakeId });

    expect(session).toMatchObject({ state: 'open', remainingLineCount: 2 });
    await expect(repository.list('stocktakeLines', { where: { stocktakeId } })).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: existingLineId,
          stockItemId: 'stock-a',
          expectedAtomic: 200
        }),
        expect.objectContaining({ stockItemId: 'stock-b', expectedAtomic: 300 })
      ])
    );
    await expect(
      repository.list('stocktakeLines', { where: { stocktakeId } })
    ).resolves.toHaveLength(2);
  });
});
