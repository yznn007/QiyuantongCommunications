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

function quantityItem(quantity = 5): Item {
  const now = new Date('2026-08-23T00:00:00Z');
  return {
    id: 'item-1',
    name: '网线',
    categoryId: 'category-1',
    trackingMode: 'quantity',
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
