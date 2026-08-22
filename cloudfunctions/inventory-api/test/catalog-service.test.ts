import { describe, expect, it } from 'vitest';
import type { Category, Item, ItemInstance, StockMovement } from '../src/domain/types';
import type {
  InventoryRepository,
  InventoryTransaction
} from '../src/repositories/inventory-repository';
import { CatalogService } from '../src/services/catalog-service';

class MemoryRepository implements InventoryRepository {
  readonly categories = new Map<string, Category>();
  readonly items = new Map<string, Item>();
  readonly instances = new Map<string, ItemInstance>();
  readonly movements = new Map<string, StockMovement>();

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

  listMovements(itemId: string): Promise<StockMovement[]> {
    return Promise.resolve(
      [...this.movements.values()].filter((movement) => movement.itemId === itemId)
    );
  }

  runTransaction<T>(handler: (transaction: InventoryTransaction) => Promise<T>): Promise<T> {
    return handler({
      getItem: (id) => this.getItem(id),
      saveItem: (item) => this.saveItem(item),
      getInstance: (id) => this.getInstance(id),
      saveInstance: (instance) => this.saveInstance(instance),
      getMovement: (id) => Promise.resolve(this.movements.get(id) ?? null),
      saveMovement: (movement) => {
        this.movements.set(movement.id, movement);
        return Promise.resolve();
      }
    });
  }
}

describe('分类层级', () => {
  it('不允许将新物品关联到一级分类', async () => {
    const service = new CatalogService(new MemoryRepository());
    const root = await service.saveCategory({ name: '线材', sortOrder: 0 });

    await expect(
      service.saveItem({
        name: '旧网线',
        categoryId: root.id,
        trackingMode: 'quantity',
        unit: '条',
        imageFileIds: [],
        note: ''
      })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
  });

  it('仅允许挂到启用一级分类下的启用二级分类', async () => {
    const service = new CatalogService(new MemoryRepository());
    const root = await service.saveCategory({ name: '线材', sortOrder: 0 });
    const child = await service.saveCategory({ name: '网线', parentId: root.id, sortOrder: 0 });
    const payload = {
      name: '六类网线',
      categoryId: child.id,
      trackingMode: 'quantity' as const,
      unit: '条',
      imageFileIds: [],
      note: ''
    };

    await expect(service.saveItem(payload)).resolves.toMatchObject({ categoryId: child.id });
    await service.toggleCategory({ id: root.id, enabled: false });
    await expect(service.saveItem(payload)).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
  });

  it('只允许两级分类且二级分类必须挂到启用的一级分类', async () => {
    const service = new CatalogService(new MemoryRepository());
    const root = await service.saveCategory({ name: '线材', sortOrder: 0 });
    const child = await service.saveCategory({ name: '网线', parentId: root.id, sortOrder: 0 });

    await expect(
      service.saveCategory({ name: '六类线', parentId: child.id, sortOrder: 0 })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
  });

  it('不允许在已停用的一级分类下创建二级分类', async () => {
    const service = new CatalogService(new MemoryRepository());
    const root = await service.saveCategory({ name: '辅材', sortOrder: 0 });
    await service.toggleCategory({ id: root.id, enabled: false });

    await expect(
      service.saveCategory({ name: '扎带', parentId: root.id, sortOrder: 0 })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
  });

  it('仅拒绝同一父级下的同名分类', async () => {
    const service = new CatalogService(new MemoryRepository());
    const cable = await service.saveCategory({ name: '线材', sortOrder: 0 });
    const equipment = await service.saveCategory({ name: '设备', sortOrder: 1 });
    await service.saveCategory({ name: '网线', parentId: cable.id, sortOrder: 0 });

    await expect(
      service.saveCategory({ name: '网线', parentId: cable.id, sortOrder: 1 })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
    await expect(
      service.saveCategory({ name: '网线', parentId: equipment.id, sortOrder: 0 })
    ).resolves.toMatchObject({ parentId: equipment.id });
  });

  it('恢复二级分类时要求父级仍启用', async () => {
    const service = new CatalogService(new MemoryRepository());
    const root = await service.saveCategory({ name: '器材', sortOrder: 0 });
    const child = await service.saveCategory({ name: '工具', parentId: root.id, sortOrder: 0 });
    await service.toggleCategory({ id: child.id, enabled: false });
    await service.toggleCategory({ id: root.id, enabled: false });

    await expect(service.toggleCategory({ id: child.id, enabled: true })).rejects.toMatchObject({
      code: 'STATE_CONFLICT'
    });
  });

  it('分类层级转换不能破坏已有子分类或关联物品', async () => {
    const service = new CatalogService(new MemoryRepository());
    const parent = await service.saveCategory({ name: '物料', sortOrder: 0 });
    const root = await service.saveCategory({ name: '耗材', sortOrder: 1 });
    await service.saveCategory({ name: '胶带', parentId: root.id, sortOrder: 0 });

    await expect(
      service.saveCategory({ id: root.id, name: root.name, parentId: parent.id, sortOrder: 1 })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });

    const child = await service.saveCategory({ name: '螺丝', parentId: parent.id, sortOrder: 0 });
    await service.saveItem({
      name: '六角螺丝',
      categoryId: child.id,
      trackingMode: 'quantity',
      unit: '包',
      imageFileIds: [],
      note: ''
    });

    await expect(
      service.saveCategory({ id: child.id, name: child.name, parentId: '', sortOrder: 0 })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
  });
});
