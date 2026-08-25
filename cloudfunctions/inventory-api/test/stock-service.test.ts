import { describe, expect, it } from 'vitest';
import { getAccess, requireAdmin } from '../src/auth/authorize';
import type { Category, Item, ItemInstance, StockMovement } from '../src/domain/types';
import type {
  InventoryRepository,
  InventoryTransaction
} from '../src/repositories/inventory-repository';
import { StockService } from '../src/services/stock-service';

class MemoryRepository implements InventoryRepository {
  readonly items = new Map<string, Item>();
  readonly instances = new Map<string, ItemInstance>();
  readonly movements = new Map<string, StockMovement>();

  listCategories(): Promise<Category[]> {
    return Promise.resolve([]);
  }
  getCategory(): Promise<Category | null> {
    return Promise.resolve(null);
  }
  saveCategory(): Promise<void> {
    return Promise.resolve();
  }
  listItems(): Promise<Item[]> {
    return Promise.resolve([...this.items.values()]);
  }
  getItem(id: string): Promise<Item | null> {
    return Promise.resolve(this.items.get(id) ?? null);
  }
  saveItem(item: Item): Promise<void> {
    this.items.set(item.id, item);
    return Promise.resolve();
  }
  listInstances(itemId?: string): Promise<ItemInstance[]> {
    return Promise.resolve(
      [...this.instances.values()].filter((value) => !itemId || value.itemId === itemId)
    );
  }
  getInstance(id: string): Promise<ItemInstance | null> {
    return Promise.resolve(this.instances.get(id) ?? null);
  }
  saveInstance(instance: ItemInstance): Promise<void> {
    this.instances.set(instance.id, instance);
    return Promise.resolve();
  }
  findItemByCode(): Promise<Item | null> {
    return Promise.resolve(null);
  }
  findInstanceByCode(): Promise<ItemInstance | null> {
    return Promise.resolve(null);
  }
  listMovements(itemId: string): Promise<StockMovement[]> {
    return Promise.resolve([...this.movements.values()].filter((value) => value.itemId === itemId));
  }
  listAllMovements(itemId: string): Promise<StockMovement[]> {
    return this.listMovements(itemId);
  }
  runTransaction<T>(handler: (transaction: InventoryTransaction) => Promise<T>): Promise<T> {
    return handler({
      listCategories: () => Promise.resolve([]),
      getCategory: () => this.getCategory(),
      saveCategory: () => this.saveCategory(),
      deleteCategory: () => Promise.resolve(),
      getCatalogRegistry: () => Promise.resolve(null),
      saveCatalogRegistry: () => Promise.resolve(),
      listItems: (includeDisabled = false) =>
        Promise.resolve([...this.items.values()].filter((item) => includeDisabled || item.enabled)),
      getItem: (id) => this.getItem(id),
      saveItem: (item) => this.saveItem(item),
      deleteItem: () => Promise.resolve(),
      listInstances: (itemId) => this.listInstances(itemId),
      getInstance: (id) => this.getInstance(id),
      saveInstance: (instance) => this.saveInstance(instance),
      deleteInstance: () => Promise.resolve(),
      listMovements: (itemId) => this.listMovements(itemId),
      getMovement: (id) => Promise.resolve(this.movements.get(id) ?? null),
      saveMovement: (movement) => {
        this.movements.set(movement.id, movement);
        return Promise.resolve();
      },
      deleteMovement: () => Promise.resolve()
    });
  }
}

function quantityItem(quantity = 5, id = 'item-1', name = '网线'): Item {
  const now = new Date('2026-08-23T00:00:00Z');
  return {
    id,
    name,
    categoryId: 'category-1',
    unit: '条',
    internalCode: 'QYT-ITEM-1',
    quantity,
    imageFileIds: [],
    note: '',
    enabled: true,
    version: 1,
    createdAt: now,
    updatedAt: now
  };
}

describe('管理员鉴权', () => {
  it('只有与云端配置完全相同的 OpenID 才被授权', () => {
    expect(getAccess('admin', 'admin').authorized).toBe(true);
    expect(getAccess('other', 'admin').authorized).toBe(false);
    expect(() => {
      requireAdmin(getAccess('other', 'admin'));
    }).toThrow('无管理权限');
  });
});

describe('数量库存事务', () => {
  it('同一请求流水只执行一次', async () => {
    const repository = new MemoryRepository();
    repository.items.set('item-1', quantityItem());
    const service = new StockService(repository);
    await service.changeQuantity(
      { itemId: 'item-1', type: 'outbound', quantity: 2, expectedVersion: 1 },
      'request-1'
    );
    await service.changeQuantity(
      { itemId: 'item-1', type: 'outbound', quantity: 2, expectedVersion: 1 },
      'request-1'
    );
    expect(repository.items.get('item-1')?.quantity).toBe(3);
    expect(repository.movements).toHaveLength(1);
  });

  it('库存不足时拒绝出库且不创建流水', async () => {
    const repository = new MemoryRepository();
    repository.items.set('item-1', quantityItem(1));
    const service = new StockService(repository);
    await expect(
      service.changeQuantity({ itemId: 'item-1', type: 'outbound', quantity: 2 }, 'request-2')
    ).rejects.toMatchObject({ code: 'STOCK_INSUFFICIENT' });
    expect(repository.items.get('item-1')?.quantity).toBe(1);
    expect(repository.movements).toHaveLength(0);
  });

  it('盘点调整必须填写原因', async () => {
    const repository = new MemoryRepository();
    repository.items.set('item-1', quantityItem());
    const service = new StockService(repository);
    await expect(
      service.changeQuantity(
        { itemId: 'item-1', type: 'adjustment', quantity: 4, note: '' },
        'request-3'
      )
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });
});

describe('批量库存事务', () => {
  it('在同一事务中批量入库并返回每项前后库存', async () => {
    const repository = new MemoryRepository();
    repository.items.set('item-1', quantityItem(2));
    repository.items.set('item-2', quantityItem(7, 'item-2', '交换机'));
    const service = new StockService(repository);

    const result = await service.changeBatchQuantity(
      {
        type: 'inbound',
        entries: [
          { itemId: 'item-1', quantity: 3, expectedVersion: 1 },
          { itemId: 'item-2', quantity: 2, expectedVersion: 1 }
        ],
        note: '到货'
      },
      'batch-inbound-1'
    );

    expect(repository.items.get('item-1')).toMatchObject({ quantity: 5, version: 2 });
    expect(repository.items.get('item-2')).toMatchObject({ quantity: 9, version: 2 });
    expect(result).toMatchObject({
      type: 'inbound',
      entries: [
        { movement: { beforeQuantity: 2, afterQuantity: 5, quantity: 3, note: '到货' } },
        { movement: { beforeQuantity: 7, afterQuantity: 9, quantity: 2, note: '到货' } }
      ]
    });
  });

  it('任一物品库存不足时整批不写入', async () => {
    const repository = new MemoryRepository();
    repository.items.set('item-1', quantityItem(8));
    repository.items.set('item-2', quantityItem(1, 'item-2', '交换机'));
    const service = new StockService(repository);

    await expect(
      service.changeBatchQuantity(
        {
          type: 'outbound',
          entries: [
            { itemId: 'item-1', quantity: 2, expectedVersion: 1 },
            { itemId: 'item-2', quantity: 2, expectedVersion: 1 }
          ]
        },
        'batch-outbound-fail'
      )
    ).rejects.toMatchObject({ code: 'STOCK_INSUFFICIENT' });

    expect(repository.items.get('item-1')).toMatchObject({ quantity: 8, version: 1 });
    expect(repository.items.get('item-2')).toMatchObject({ quantity: 1, version: 1 });
    expect(repository.movements).toHaveLength(0);
  });

  it('同一批次流水只执行一次', async () => {
    const repository = new MemoryRepository();
    repository.items.set('item-1', quantityItem(5));
    const service = new StockService(repository);
    const payload = {
      type: 'outbound',
      entries: [{ itemId: 'item-1', quantity: 2, expectedVersion: 1 }]
    };

    await service.changeBatchQuantity(payload, 'batch-idempotent');
    await service.changeBatchQuantity(payload, 'batch-idempotent');

    expect(repository.items.get('item-1')).toMatchObject({ quantity: 3, version: 2 });
    expect(repository.movements).toHaveLength(1);
  });

  it.each([
    [{ type: 'adjustment', entries: [{ itemId: 'item-1', quantity: 1 }] }, '库存操作类型错误'],
    [{ type: 'inbound', entries: [] }, '请选择物品'],
    [
      {
        type: 'inbound',
        entries: [
          { itemId: 'item-1', quantity: 1 },
          { itemId: 'item-1', quantity: 2 }
        ]
      },
      '不能重复选择同一物品'
    ],
    [{ type: 'inbound', entries: [{ itemId: 'item-1', quantity: 0 }] }, '数量必须大于 0']
  ])('拒绝无效批量参数', async (payload, message) => {
    const repository = new MemoryRepository();
    repository.items.set('item-1', quantityItem());
    const service = new StockService(repository);

    await expect(service.changeBatchQuantity(payload, 'batch-invalid')).rejects.toThrow(message);
  });
});
