import { describe, expect, it } from 'vitest';
import type { Category, Item, ItemInstance, StockMovement } from '../src/domain/types';
import type {
  InventoryRepository,
  InventoryTransaction
} from '../src/repositories/inventory-repository';
import { InventoryMigrationService } from '../src/services/inventory-migration-service';

type LegacyItem = Item & { trackingMode?: 'quantity' | 'serialized' };

class MemoryRepository implements InventoryRepository {
  readonly items = new Map<string, Item>();
  readonly instances = new Map<string, ItemInstance>();
  failTransactions = false;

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
      [...this.instances.values()].filter((instance) => !itemId || instance.itemId === itemId)
    );
  }
  getInstance(id: string): Promise<ItemInstance | null> {
    return Promise.resolve(this.instances.get(id) ?? null);
  }
  saveInstance(instance: ItemInstance): Promise<void> {
    this.instances.set(instance.id, instance);
    return Promise.resolve();
  }
  findItemByCode(code: string): Promise<Item | null> {
    return Promise.resolve(
      [...this.items.values()].find(
        (item) => item.internalCode === code || item.barcode === code
      ) ?? null
    );
  }
  findInstanceByCode(code: string): Promise<ItemInstance | null> {
    return Promise.resolve(
      [...this.instances.values()].find(
        (instance) => instance.internalCode === code || instance.externalBarcode === code
      ) ?? null
    );
  }
  listMovements(): Promise<StockMovement[]> {
    return Promise.resolve([]);
  }
  listAllMovements(): Promise<StockMovement[]> {
    return Promise.resolve([]);
  }
  async runTransaction<T>(handler: (transaction: InventoryTransaction) => Promise<T>): Promise<T> {
    const items = new Map(this.items);
    const instances = new Map(this.instances);
    const transaction = {
      listCategories: () => Promise.resolve([]),
      getCategory: () => Promise.resolve(null),
      saveCategory: () => Promise.resolve(),
      deleteCategory: () => Promise.resolve(),
      getCatalogRegistry: () => Promise.resolve(null),
      saveCatalogRegistry: () => Promise.resolve(),
      listItems: () => Promise.resolve([...items.values()]),
      getItem: (id: string) => Promise.resolve(items.get(id) ?? null),
      saveItem: (item: Item) => {
        items.set(item.id, item);
        return Promise.resolve();
      },
      deleteItem: () => Promise.resolve(),
      listInstances: (itemId: string) =>
        Promise.resolve([...instances.values()].filter((entry) => entry.itemId === itemId)),
      getInstance: (id: string) => Promise.resolve(instances.get(id) ?? null),
      saveInstance: (instance: ItemInstance) => {
        instances.set(instance.id, instance);
        return Promise.resolve();
      },
      deleteInstance: (id: string) => {
        instances.delete(id);
        return Promise.resolve();
      },
      listMovements: () => Promise.resolve([]),
      getMovement: () => Promise.resolve(null),
      saveMovement: () => Promise.resolve(),
      deleteMovement: () => Promise.resolve()
    } satisfies InventoryTransaction;
    const result = await handler(transaction);
    if (this.failTransactions) throw new Error('模拟事务失败');
    this.items.clear();
    items.forEach((value, key) => this.items.set(key, value));
    this.instances.clear();
    instances.forEach((value, key) => this.instances.set(key, value));
    return result;
  }
}

function item(id: string, mode: 'quantity' | 'serialized', quantity: number): Item {
  const now = new Date('2026-08-25T00:00:00.000Z');
  return {
    id,
    name: id,
    categoryId: 'category-1',
    trackingMode: mode,
    unit: '件',
    internalCode: `ITEM-${id}`,
    quantity,
    imageFileIds: [],
    note: '',
    enabled: true,
    version: 1,
    createdAt: now,
    updatedAt: now
  } as LegacyItem;
}

function instance(
  id: string,
  itemId: string,
  status: ItemInstance['status'],
  externalBarcode?: string
): ItemInstance {
  const now = new Date('2026-08-25T00:00:00.000Z');
  return {
    id,
    itemId,
    internalCode: `INSTANCE-${id}`,
    ...(externalBarcode ? { externalBarcode } : {}),
    status,
    imageFileIds: [],
    note: '',
    version: 1,
    createdAt: now,
    updatedAt: now
  };
}

describe('旧库存统一迁移', () => {
  it('预览按在库单件数计算新库存且不修改数据', async () => {
    const repository = new MemoryRepository();
    repository.items.set('legacy', item('legacy', 'serialized', 0));
    repository.instances.set('a', instance('a', 'legacy', 'in_stock'));
    repository.instances.set('b', instance('b', 'legacy', 'in_stock'));
    repository.instances.set('c', instance('c', 'legacy', 'out_of_stock'));

    await expect(new InventoryMigrationService(repository).preview()).resolves.toMatchObject({
      legacyItemCount: 1,
      instanceCount: 3,
      items: [{ itemId: 'legacy', currentQuantity: 0, targetQuantity: 2, instanceCount: 3 }]
    });
    expect((repository.items.get('legacy') as LegacyItem).trackingMode).toBe('serialized');
    expect(repository.instances).toHaveLength(3);
  });

  it('把数量和单件旧物品都迁移为无模式字段的数量库存', async () => {
    const repository = new MemoryRepository();
    repository.items.set('single', item('single', 'serialized', 0));
    repository.items.set('many', item('many', 'serialized', 99));
    repository.items.set('quantity', item('quantity', 'quantity', 7));
    repository.instances.set('single-a', instance('single-a', 'single', 'in_stock', 'BAR-1'));
    repository.instances.set('many-a', instance('many-a', 'many', 'in_stock'));
    repository.instances.set('many-b', instance('many-b', 'many', 'in_stock'));
    repository.instances.set('many-c', instance('many-c', 'many', 'out_of_stock'));

    await expect(new InventoryMigrationService(repository).migrate()).resolves.toMatchObject({
      migratedItemCount: 3,
      deletedInstanceCount: 4,
      failures: []
    });
    expect(repository.items.get('single')).toMatchObject({ quantity: 1, barcode: 'BAR-1' });
    expect(repository.items.get('many')).toMatchObject({ quantity: 2 });
    expect(repository.items.get('quantity')).toMatchObject({ quantity: 7 });
    for (const migrated of repository.items.values()) {
      expect(migrated).not.toHaveProperty('trackingMode');
    }
    expect(repository.instances).toHaveLength(0);
  });

  it('重复执行不会再次增加库存', async () => {
    const repository = new MemoryRepository();
    repository.items.set('legacy', item('legacy', 'serialized', 0));
    repository.instances.set('a', instance('a', 'legacy', 'in_stock'));
    const service = new InventoryMigrationService(repository);

    await service.migrate();
    await expect(service.migrate()).resolves.toMatchObject({
      migratedItemCount: 0,
      deletedInstanceCount: 0,
      failures: []
    });
    expect(repository.items.get('legacy')?.quantity).toBe(1);
  });

  it('事务失败不会部分写入物品或删除单件档案', async () => {
    const repository = new MemoryRepository();
    repository.items.set('legacy', item('legacy', 'serialized', 0));
    repository.instances.set('a', instance('a', 'legacy', 'in_stock'));
    repository.failTransactions = true;

    await expect(new InventoryMigrationService(repository).migrate()).resolves.toMatchObject({
      migratedItemCount: 0,
      deletedInstanceCount: 0,
      failures: [{ itemId: 'legacy', message: '模拟事务失败' }]
    });
    expect((repository.items.get('legacy') as LegacyItem).trackingMode).toBe('serialized');
    expect(repository.instances).toHaveLength(1);
  });

  it('多个不同单件条码不会任意提升为物品条码', async () => {
    const repository = new MemoryRepository();
    repository.items.set('legacy', item('legacy', 'serialized', 0));
    repository.instances.set('a', instance('a', 'legacy', 'in_stock', 'BAR-A'));
    repository.instances.set('b', instance('b', 'legacy', 'in_stock', 'BAR-B'));

    await new InventoryMigrationService(repository).migrate();
    expect(repository.items.get('legacy')).not.toHaveProperty('barcode');
  });
});
