import { describe, expect, it } from 'vitest';
import type { Category, Item, ItemInstance, StockMovement } from '../src/domain/types';
import type {
  InventoryRepository,
  InventoryTransaction
} from '../src/repositories/inventory-repository';
import { QueryService } from '../src/services/query-service';

class MemoryRepository implements InventoryRepository {
  readonly categories = new Map<string, Category>();
  readonly items = new Map<string, Item>();
  readonly instances = new Map<string, ItemInstance>();

  listCategories(includeDisabled = false): Promise<Category[]> {
    return Promise.resolve(
      [...this.categories.values()].filter((category) => includeDisabled || category.enabled)
    );
  }

  getCategory(id: string): Promise<Category | null> {
    return Promise.resolve(this.categories.get(id) ?? null);
  }

  saveCategory(category: Category): Promise<void> {
    this.categories.set(category.id, category);
    return Promise.resolve();
  }

  listItems(includeDisabled = false): Promise<Item[]> {
    return Promise.resolve(
      [...this.items.values()].filter((item) => includeDisabled || item.enabled)
    );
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

  findItemByCode(): Promise<Item | null> {
    return Promise.resolve(null);
  }

  findInstanceByCode(): Promise<ItemInstance | null> {
    return Promise.resolve(null);
  }

  listMovements(): Promise<StockMovement[]> {
    return Promise.resolve([]);
  }

  listAllMovements(): Promise<StockMovement[]> {
    return Promise.resolve([]);
  }

  runTransaction<T>(handler: (transaction: InventoryTransaction) => Promise<T>): Promise<T> {
    void handler;
    throw new Error('QueryService 不使用事务');
  }
}

function category(id: string, enabled = true, parentId?: string): Category {
  const now = new Date('2026-08-23T00:00:00Z');
  return {
    id,
    name: id,
    ...(parentId ? { parentId } : {}),
    sortOrder: 0,
    enabled,
    version: 1,
    createdAt: now,
    updatedAt: now
  };
}

function item(id: string, categoryId: string, enabled = true): Item {
  const now = new Date('2026-08-23T00:00:00Z');
  return {
    id,
    name: id,
    categoryId,
    unit: '件',
    internalCode: `QYT-${id}`,
    quantity: 0,
    imageFileIds: [],
    note: '',
    enabled,
    version: 1,
    createdAt: now,
    updatedAt: now
  };
}

function instance(id: string, itemId: string, status: ItemInstance['status']): ItemInstance {
  const now = new Date('2026-08-23T00:00:00Z');
  return {
    id,
    itemId,
    internalCode: `QYT-${id}`,
    status,
    imageFileIds: [],
    note: '',
    version: 1,
    createdAt: now,
    updatedAt: now
  };
}

describe('物品查询分类范围', () => {
  it('不再将系统内部二维码载荷解析为物品详情', async () => {
    const repository = new MemoryRepository();
    repository.items.set('item_1', item('item_1', 'category'));

    await expect(
      new QueryService(repository).resolveScan({ code: 'qyt:v1:item:item_1' })
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('按一级分类返回二级分类物品和直接关联的旧物品', async () => {
    const repository = new MemoryRepository();
    repository.categories.set('root', category('root'));
    repository.categories.set('child', category('child', true, 'root'));
    repository.items.set('legacy-item', item('legacy-item', 'root'));
    repository.items.set('child-item', item('child-item', 'child'));

    const result = await new QueryService(repository).listItems({ categoryId: 'root' });

    expect(result.map((value) => value.id)).toEqual(['legacy-item', 'child-item']);
  });

  it('默认隐藏停用分类及其父级停用的物品，恢复页返回全部数据', async () => {
    const repository = new MemoryRepository();
    repository.categories.set('root', category('root'));
    repository.categories.set('child', category('child', true, 'root'));
    repository.categories.set('disabled-root', category('disabled-root', false));
    repository.categories.set(
      'child-of-disabled-root',
      category('child-of-disabled-root', true, 'disabled-root')
    );
    repository.categories.set('disabled-child', category('disabled-child', false, 'root'));
    repository.items.set('root-item', item('root-item', 'root'));
    repository.items.set('child-item', item('child-item', 'child'));
    repository.items.set('disabled-root-item', item('disabled-root-item', 'disabled-root'));
    repository.items.set(
      'disabled-parent-item',
      item('disabled-parent-item', 'child-of-disabled-root')
    );
    repository.items.set('disabled-child-item', item('disabled-child-item', 'disabled-child'));
    repository.items.set('disabled-item', item('disabled-item', 'child', false));
    const service = new QueryService(repository);

    await expect(service.listItems({})).resolves.toMatchObject([
      { id: 'root-item' },
      { id: 'child-item' }
    ]);
    await expect(service.listItems({ includeDisabled: true })).resolves.toMatchObject([
      { id: 'root-item' },
      { id: 'child-item' },
      { id: 'disabled-root-item' },
      { id: 'disabled-parent-item' },
      { id: 'disabled-child-item' },
      { id: 'disabled-item' }
    ]);
  });

  it('列表、详情和看板只读取物品数量', async () => {
    const repository = new MemoryRepository();
    repository.categories.set('root', category('root'));
    repository.categories.set('child', category('child', true, 'root'));
    repository.items.set('legacy-item', {
      ...item('legacy-item', 'child'),
      unit: '台',
      quantity: 2
    });
    repository.instances.set('instance-a', instance('instance-a', 'legacy-item', 'in_stock'));
    repository.instances.set('instance-b', instance('instance-b', 'legacy-item', 'in_stock'));
    repository.instances.set('instance-c', instance('instance-c', 'legacy-item', 'out_of_stock'));
    const service = new QueryService(repository);

    await expect(service.listItems({})).resolves.toMatchObject([
      { id: 'legacy-item', quantity: 2 }
    ]);
    await expect(service.getItemDetail({ id: 'legacy-item' })).resolves.toMatchObject({
      item: { quantity: 2 }
    });
    await expect(service.getDashboard()).resolves.toMatchObject({
      quantityTotal: 2,
      stockedItemTypes: 1
    });
  });
});
