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

  listInstances(): Promise<ItemInstance[]> {
    return Promise.resolve([]);
  }

  getInstance(): Promise<ItemInstance | null> {
    return Promise.resolve(null);
  }

  saveInstance(): Promise<void> {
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
    trackingMode: 'quantity',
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

describe('物品查询分类范围', () => {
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
});
