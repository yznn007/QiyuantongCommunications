import { describe, expect, it } from 'vitest';
import type {
  CatalogRegistry,
  Category,
  Item,
  ItemInstance,
  StockMovement
} from '../src/domain/types';
import type {
  InventoryRepository,
  InventoryTransaction
} from '../src/repositories/inventory-repository';
import { CatalogService, MAX_ASSOCIATED_DELETE_DOCUMENTS } from '../src/services/catalog-service';

function requiredMapValue<K, V>(map: Map<K, V>, key: K): V {
  const value = map.get(key);
  if (value === undefined) throw new Error('测试数据缺失');
  return value;
}

class MemoryRepository implements InventoryRepository {
  readonly categories = new Map<string, Category>();
  readonly items = new Map<string, Item>();
  readonly instances = new Map<string, ItemInstance>();
  readonly movements = new Map<string, StockMovement>();
  transactionRuns = 0;
  outsideCategoryGets = 0;
  outsideCategorySaves = 0;
  transactionCategoryGets = 0;
  transactionCategorySaves = 0;
  transactionRegistryGets = 0;
  transactionRegistrySaves = 0;
  catalogRegistry: CatalogRegistry | null = null;
  private transactionQueue: Promise<void> = Promise.resolve();

  listCategories(includeDisabled = false): Promise<Category[]> {
    return Promise.resolve(
      [...this.categories.values()].filter((category) => includeDisabled || category.enabled)
    );
  }

  getCategory(id: string): Promise<Category | null> {
    this.outsideCategoryGets += 1;
    return Promise.resolve(this.categories.get(id) ?? null);
  }

  saveCategory(category: Category): Promise<void> {
    this.outsideCategorySaves += 1;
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

  listAllMovements(itemId: string): Promise<StockMovement[]> {
    return this.listMovements(itemId);
  }

  runTransaction<T>(handler: (transaction: InventoryTransaction) => Promise<T>): Promise<T> {
    const execute = async () => {
      this.transactionRuns += 1;
      const categories = new Map(this.categories);
      const items = new Map(this.items);
      const instances = new Map(this.instances);
      const movements = new Map(this.movements);
      let catalogRegistry = this.catalogRegistry
        ? {
            ...this.catalogRegistry,
            activeCategoryClaims: { ...this.catalogRegistry.activeCategoryClaims }
          }
        : null;
      const result = await handler({
        listCategories: (includeDisabled = false) =>
          Promise.resolve(
            [...categories.values()].filter((category) => includeDisabled || category.enabled)
          ),
        getCategory: (id) => {
          this.transactionCategoryGets += 1;
          return Promise.resolve(categories.get(id) ?? null);
        },
        saveCategory: (category) => {
          this.transactionCategorySaves += 1;
          categories.set(category.id, category);
          return Promise.resolve();
        },
        deleteCategory: (id) => {
          categories.delete(id);
          return Promise.resolve();
        },
        getCatalogRegistry: () => {
          this.transactionRegistryGets += 1;
          return Promise.resolve(catalogRegistry);
        },
        saveCatalogRegistry: (registry) => {
          this.transactionRegistrySaves += 1;
          catalogRegistry = registry;
          return Promise.resolve();
        },
        listItems: (includeDisabled = false) =>
          Promise.resolve([...items.values()].filter((item) => includeDisabled || item.enabled)),
        getItem: (id) => Promise.resolve(items.get(id) ?? null),
        saveItem: (item) => {
          items.set(item.id, item);
          return Promise.resolve();
        },
        deleteItem: (id) => {
          items.delete(id);
          return Promise.resolve();
        },
        listInstances: (itemId) =>
          Promise.resolve([...instances.values()].filter((instance) => instance.itemId === itemId)),
        getInstance: (id) => Promise.resolve(instances.get(id) ?? null),
        saveInstance: (instance) => {
          instances.set(instance.id, instance);
          return Promise.resolve();
        },
        deleteInstance: (id) => {
          instances.delete(id);
          return Promise.resolve();
        },
        listMovements: (itemId) =>
          Promise.resolve([...movements.values()].filter((movement) => movement.itemId === itemId)),
        getMovement: (id) => Promise.resolve(movements.get(id) ?? null),
        saveMovement: (movement) => {
          movements.set(movement.id, movement);
          return Promise.resolve();
        },
        deleteMovement: (id) => {
          movements.delete(id);
          return Promise.resolve();
        }
      });
      this.categories.clear();
      categories.forEach((value, key) => this.categories.set(key, value));
      this.items.clear();
      items.forEach((value, key) => this.items.set(key, value));
      this.instances.clear();
      instances.forEach((value, key) => this.instances.set(key, value));
      this.movements.clear();
      movements.forEach((value, key) => this.movements.set(key, value));
      this.catalogRegistry = catalogRegistry;
      return result;
    };
    const result = this.transactionQueue.then(execute);
    this.transactionQueue = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }
}

describe('分类层级', () => {
  it('分类保存通过仓储事务执行', async () => {
    const repository = new MemoryRepository();

    await new CatalogService(repository).saveCategory({ name: '线材', sortOrder: 0 });

    expect(repository.transactionRuns).toBe(1);
    expect(repository.outsideCategoryGets).toBe(0);
    expect(repository.outsideCategorySaves).toBe(0);
    expect(repository.transactionCategorySaves).toBe(1);
    expect(repository.transactionRegistryGets).toBe(1);
    expect(repository.transactionRegistrySaves).toBe(1);
  });

  it('新建物品不需要选择管理方式，统一从零库存开始', async () => {
    const repository = new MemoryRepository();
    const service = new CatalogService(repository);
    const root = await service.saveCategory({ name: '设备', sortOrder: 0 });
    const child = await service.saveCategory({ name: '终端', parentId: root.id, sortOrder: 0 });

    await expect(
      service.saveItem({
        name: '测试终端',
        categoryId: child.id,
        unit: '台',
        imageFileIds: [],
        note: ''
      })
    ).resolves.toMatchObject({ quantity: 0 });
  });

  it('二级分类可保留为无一级归属且不改变层级', async () => {
    const repository = new MemoryRepository();
    const service = new CatalogService(repository);
    const root = await service.saveCategory({ name: '设备', sortOrder: 0 });
    const child = await service.saveCategory({ name: '终端', parentId: root.id, sortOrder: 0 });
    const item = await service.saveItem({
      name: '测试终端',
      categoryId: child.id,
      unit: '台',
      imageFileIds: [],
      note: ''
    });

    const [detached] = await service.reparentCategories({
      categories: [{ id: child.id, expectedVersion: child.version }],
      parentId: '',
      level: 2
    });

    expect(detached).toMatchObject({ id: child.id, level: 2 });
    expect(detached?.parentId).toBeUndefined();
    expect(repository.items.get(item.id)?.categoryId).toBe(child.id);
    await expect(
      service.saveItem({
        id: item.id,
        name: item.name,
        categoryId: child.id,
        unit: item.unit,
        imageFileIds: [],
        note: '',
        expectedVersion: item.version
      })
    ).resolves.toMatchObject({ categoryId: child.id });
  });

  it('批量删除空二级分类并拒绝仍有关联物品的选择', async () => {
    const service = new CatalogService(new MemoryRepository());
    const root = await service.saveCategory({ name: '设备', sortOrder: 0 });
    const empty = await service.saveCategory({ name: '空分类', parentId: root.id, sortOrder: 0 });
    const occupied = await service.saveCategory({
      name: '有物品分类',
      parentId: root.id,
      sortOrder: 1
    });
    await service.saveItem({
      name: '物品',
      categoryId: occupied.id,
      unit: '件',
      imageFileIds: [],
      note: ''
    });

    await expect(
      service.deleteCategories({
        categories: [{ id: occupied.id, expectedVersion: occupied.version }]
      })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
    await expect(
      service.deleteCategories({
        categories: [{ id: empty.id, expectedVersion: empty.version }]
      })
    ).resolves.toEqual({ ids: [empty.id] });
  });

  it('分类编辑与恢复的版本、父级、重名及保存均走事务句柄', async () => {
    const repository = new MemoryRepository();
    const service = new CatalogService(repository);
    const root = await service.saveCategory({ name: '线材', sortOrder: 0 });
    const child = await service.saveCategory({ name: '网线', parentId: root.id, sortOrder: 0 });
    const disabled = await service.toggleCategory({
      id: child.id,
      enabled: false,
      expectedVersion: child.version
    });
    repository.outsideCategoryGets = 0;
    repository.outsideCategorySaves = 0;
    const runsBefore = repository.transactionRuns;
    const edited = await service.saveCategory({
      id: child.id,
      name: '六类网线',
      parentId: root.id,
      sortOrder: 1,
      expectedVersion: disabled.version
    });
    await service.toggleCategory({
      id: child.id,
      enabled: true,
      expectedVersion: edited.version
    });

    expect(repository.outsideCategoryGets).toBe(0);
    expect(repository.outsideCategorySaves).toBe(0);
    expect(repository.transactionRuns - runsBefore).toBe(2);
    expect(repository.transactionCategoryGets).toBeGreaterThanOrEqual(4);
    expect(repository.transactionCategorySaves).toBeGreaterThanOrEqual(5);
    expect(repository.transactionRegistryGets).toBe(repository.transactionRuns);
    expect(repository.transactionRegistrySaves).toBe(repository.transactionRuns);
  });

  it('并发创建同父级同名分类时只允许一个成功', async () => {
    const repository = new MemoryRepository();
    const service = new CatalogService(repository);

    const results = await Promise.allSettled([
      service.saveCategory({ name: '线材', sortOrder: 0 }),
      service.saveCategory({ name: '线材', sortOrder: 1 })
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
  });

  it('并发编辑同一版本分类时只允许一个提交', async () => {
    const repository = new MemoryRepository();
    const service = new CatalogService(repository);
    const root = await service.saveCategory({ name: '线材', sortOrder: 0 });

    const results = await Promise.allSettled([
      service.saveCategory({
        id: root.id,
        name: '线材 A',
        sortOrder: 0,
        expectedVersion: root.version
      }),
      service.saveCategory({
        id: root.id,
        name: '线材 B',
        sortOrder: 0,
        expectedVersion: root.version
      })
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(repository.categories.get(root.id)?.version).toBe(2);
  });

  it('恢复与同名创建并发时最多一个分类启用', async () => {
    const repository = new MemoryRepository();
    const service = new CatalogService(repository);
    const disabled = await service.saveCategory({ name: '线材', sortOrder: 0 });
    const disabledResult = await service.toggleCategory({
      id: disabled.id,
      enabled: false,
      expectedVersion: disabled.version
    });

    const results = await Promise.allSettled([
      service.toggleCategory({
        id: disabled.id,
        enabled: true,
        expectedVersion: disabledResult.version
      }),
      service.saveCategory({ name: '线材', sortOrder: 1 })
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(
      [...repository.categories.values()].filter(
        (category) => category.enabled && category.name === '线材'
      )
    ).toHaveLength(1);
  });

  it('首次事务从既有分类初始化注册表并拦截重名', async () => {
    const repository = new MemoryRepository();
    const now = new Date('2026-08-23T00:00:00Z');
    repository.categories.set('existing', {
      id: 'existing',
      name: '既有分类',
      sortOrder: 0,
      enabled: true,
      version: 1,
      createdAt: now,
      updatedAt: now
    });
    const service = new CatalogService(repository);

    await expect(service.saveCategory({ name: '既有分类', sortOrder: 1 })).rejects.toMatchObject({
      code: 'STATE_CONFLICT'
    });
    await expect(service.saveCategory({ name: '新分类', sortOrder: 2 })).resolves.toMatchObject({
      name: '新分类'
    });
    expect(Object.values(repository.catalogRegistry?.activeCategoryClaims ?? {})).toContain(
      'existing'
    );
  });

  it('首次初始化保留既有重复 claim，并允许重命名及停用逐项修复', async () => {
    const repository = new MemoryRepository();
    const now = new Date('2026-08-23T00:00:00Z');
    for (const id of ['duplicate-a', 'duplicate-b', 'duplicate-c']) {
      repository.categories.set(id, {
        id,
        name: '重复分类',
        sortOrder: 0,
        enabled: true,
        version: 1,
        createdAt: now,
        updatedAt: now
      });
    }
    const service = new CatalogService(repository);

    await expect(
      service.saveCategory({
        id: 'duplicate-a',
        name: '已修复分类',
        sortOrder: 0,
        expectedVersion: 1
      })
    ).resolves.toMatchObject({ id: 'duplicate-a', name: '已修复分类' });
    await expect(
      service.toggleCategory({ id: 'duplicate-b', enabled: false, expectedVersion: 1 })
    ).resolves.toMatchObject({ id: 'duplicate-b', enabled: false });
    await expect(service.saveCategory({ name: '重复分类', sortOrder: 1 })).rejects.toMatchObject({
      code: 'STATE_CONFLICT'
    });

    expect(Object.values(repository.catalogRegistry?.activeCategoryClaims ?? {})).toEqual(
      expect.arrayContaining(['duplicate-a', 'duplicate-c'])
    );
  });

  it('默认列表隐藏停用一级分类下仍启用的二级分类', async () => {
    const repository = new MemoryRepository();
    const now = new Date('2026-08-23T00:00:00Z');
    repository.categories.set('root', {
      id: 'root',
      name: '线材',
      sortOrder: 0,
      enabled: false,
      version: 2,
      createdAt: now,
      updatedAt: now
    });
    repository.categories.set('child', {
      id: 'child',
      name: '网线',
      parentId: 'root',
      sortOrder: 0,
      enabled: true,
      version: 1,
      createdAt: now,
      updatedAt: now
    });
    const service = new CatalogService(repository);

    await expect(service.listCategories({})).resolves.toEqual([]);
    await expect(service.listCategories({ includeDisabled: true })).resolves.toMatchObject([
      { id: 'root', enabled: false },
      { id: 'child', parentId: 'root', enabled: true }
    ]);
  });

  it('默认列表不暴露历史异常三级分类', async () => {
    const repository = new MemoryRepository();
    const now = new Date('2026-08-23T00:00:00Z');
    repository.categories.set('root', {
      id: 'root',
      name: '线材',
      sortOrder: 0,
      enabled: true,
      version: 1,
      createdAt: now,
      updatedAt: now
    });
    repository.categories.set('child', {
      id: 'child',
      name: '网线',
      parentId: 'root',
      sortOrder: 0,
      enabled: true,
      version: 1,
      createdAt: now,
      updatedAt: now
    });
    repository.categories.set('grandchild', {
      id: 'grandchild',
      name: '六类线',
      parentId: 'child',
      sortOrder: 0,
      enabled: true,
      version: 1,
      createdAt: now,
      updatedAt: now
    });

    const result = await new CatalogService(repository).listCategories({});

    expect(result.map((category) => category.id)).toEqual(['root', 'child']);
  });

  it('不允许将新物品关联到一级分类', async () => {
    const service = new CatalogService(new MemoryRepository());
    const root = await service.saveCategory({ name: '线材', sortOrder: 0 });

    await expect(
      service.saveItem({
        name: '旧网线',
        categoryId: root.id,
        unit: '条',
        imageFileIds: [],
        note: ''
      })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
  });

  it('不允许将新物品关联到历史三级分类', async () => {
    const repository = new MemoryRepository();
    const service = new CatalogService(repository);
    const root = await service.saveCategory({ name: '线材', sortOrder: 0 });
    const child = await service.saveCategory({ name: '网线', parentId: root.id, sortOrder: 0 });
    repository.categories.set('legacy-grandchild', {
      ...requiredMapValue(repository.categories, child.id),
      id: 'legacy-grandchild',
      name: '六类线',
      parentId: child.id
    });

    await expect(
      service.saveItem({
        name: '历史三级物品',
        categoryId: 'legacy-grandchild',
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
      unit: '条',
      imageFileIds: [],
      note: ''
    };

    await expect(service.saveItem(payload)).resolves.toMatchObject({ categoryId: child.id });
    await service.toggleCategory({ id: root.id, enabled: false });
    await expect(service.saveItem(payload)).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
  });

  it('保存受控 TDesign 图标并拒绝白名单外名称', async () => {
    const service = new CatalogService(new MemoryRepository());
    const root = await service.saveCategory({ name: '设备', sortOrder: 0 });
    const child = await service.saveCategory({ name: '终端', parentId: root.id, sortOrder: 0 });
    const payload = {
      name: '测试终端',
      categoryId: child.id,
      unit: '台',
      imageFileIds: [],
      note: ''
    };

    await expect(service.saveItem({ ...payload, iconName: 'mobile' })).resolves.toMatchObject({
      iconName: 'mobile'
    });
    await expect(service.saveItem(payload)).resolves.toMatchObject({ iconName: 'layers' });
    await expect(service.saveItem({ ...payload, iconName: 'unknown-icon' })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      message: '请选择有效的物品图标'
    });
  });

  it('恢复旧版一级分类直连物品时要求分类已启用', async () => {
    const repository = new MemoryRepository();
    const now = new Date('2026-08-23T00:00:00Z');
    repository.categories.set('legacy-root', {
      id: 'legacy-root',
      name: '旧分类',
      sortOrder: 0,
      enabled: false,
      version: 1,
      createdAt: now,
      updatedAt: now
    });
    repository.items.set('legacy-item', {
      id: 'legacy-item',
      name: '旧物品',
      categoryId: 'legacy-root',
      unit: '件',
      internalCode: 'QYT-LEGACY-ITEM',
      quantity: 0,
      imageFileIds: [],
      note: '',
      enabled: false,
      version: 1,
      createdAt: now,
      updatedAt: now
    });
    const service = new CatalogService(repository);

    await expect(
      service.toggleItem({ id: 'legacy-item', enabled: true, expectedVersion: 1 })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });

    repository.categories.set('legacy-root', {
      ...requiredMapValue(repository.categories, 'legacy-root'),
      enabled: true
    });
    await expect(
      service.toggleItem({ id: 'legacy-item', enabled: true, expectedVersion: 1 })
    ).resolves.toMatchObject({ id: 'legacy-item', enabled: true });
  });

  it('恢复二级分类物品时要求二级及一级分类都已启用', async () => {
    const repository = new MemoryRepository();
    const now = new Date('2026-08-23T00:00:00Z');
    repository.categories.set('root', {
      id: 'root',
      name: '线材',
      sortOrder: 0,
      enabled: false,
      version: 1,
      createdAt: now,
      updatedAt: now
    });
    repository.categories.set('child', {
      id: 'child',
      name: '网线',
      parentId: 'root',
      sortOrder: 0,
      enabled: true,
      version: 1,
      createdAt: now,
      updatedAt: now
    });
    repository.items.set('item', {
      id: 'item',
      name: '六类线',
      categoryId: 'child',
      unit: '条',
      internalCode: 'QYT-ITEM',
      quantity: 0,
      imageFileIds: [],
      note: '',
      enabled: false,
      version: 1,
      createdAt: now,
      updatedAt: now
    });
    const service = new CatalogService(repository);

    await expect(
      service.toggleItem({ id: 'item', enabled: true, expectedVersion: 1 })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });

    repository.categories.set('root', {
      ...requiredMapValue(repository.categories, 'root'),
      enabled: true
    });
    repository.categories.set('child', {
      ...requiredMapValue(repository.categories, 'child'),
      enabled: false
    });
    await expect(
      service.toggleItem({ id: 'item', enabled: true, expectedVersion: 1 })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });

    repository.categories.set('child', {
      ...requiredMapValue(repository.categories, 'child'),
      enabled: true
    });
    await expect(
      service.toggleItem({ id: 'item', enabled: true, expectedVersion: 1 })
    ).resolves.toMatchObject({ id: 'item', enabled: true });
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
      unit: '包',
      imageFileIds: [],
      note: ''
    });

    await expect(
      service.saveCategory({ id: child.id, name: child.name, parentId: '', sortOrder: 0 })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
  });
});

describe('分类永久删除', () => {
  it('删除空二级分类并释放名称占用', async () => {
    const repository = new MemoryRepository();
    const service = new CatalogService(repository);
    const root = await service.saveCategory({ name: '器材', sortOrder: 0 });
    const child = await service.saveCategory({ name: '工具', parentId: root.id, sortOrder: 0 });

    await expect(
      service.deleteCategory({ id: child.id, expectedVersion: child.version })
    ).resolves.toEqual({ id: child.id });
    await expect(repository.getCategory(child.id)).resolves.toBeNull();
    await expect(
      service.saveCategory({ name: '工具', parentId: root.id, sortOrder: 0 })
    ).resolves.toMatchObject({ name: '工具', parentId: root.id });
  });

  it('阻止删除仍有二级分类或关联物品的分类', async () => {
    const repository = new MemoryRepository();
    const service = new CatalogService(repository);
    const root = await service.saveCategory({ name: '器材', sortOrder: 0 });
    const child = await service.saveCategory({ name: '工具', parentId: root.id, sortOrder: 0 });

    await expect(
      service.deleteCategory({ id: root.id, expectedVersion: root.version })
    ).rejects.toMatchObject({
      code: 'STATE_CONFLICT',
      message: '请先处理该一级分类下的二级分类'
    });

    const item = await service.saveItem({
      name: '螺丝刀',
      categoryId: child.id,
      unit: '把',
      imageFileIds: [],
      note: ''
    });
    await service.toggleItem({ id: item.id, enabled: false, expectedVersion: item.version });
    await expect(
      service.deleteCategory({ id: child.id, expectedVersion: child.version })
    ).rejects.toMatchObject({
      code: 'STATE_CONFLICT',
      message: '请先处理该二级分类下的物品'
    });
  });
});

describe('停用物品永久删除', () => {
  it('事务内级联删除物品、设备与库存记录并返回图片文件', async () => {
    const repository = new MemoryRepository();
    const service = new CatalogService(repository);
    const root = await service.saveCategory({ name: '器材', sortOrder: 0 });
    const child = await service.saveCategory({ name: '手机', parentId: root.id, sortOrder: 0 });
    const created = await service.saveItem({
      name: '测试手机',
      categoryId: child.id,
      unit: '台',
      imageFileIds: ['cloud://item.jpg'],
      note: ''
    });
    const item = await service.toggleItem({
      id: created.id,
      enabled: false,
      expectedVersion: created.version
    });
    const now = new Date('2026-08-23T00:00:00Z');
    for (const id of ['device-a', 'device-b']) {
      repository.instances.set(id, {
        id,
        itemId: item.id,
        internalCode: `QYT-${id}`,
        status: 'out_of_stock',
        imageFileIds: [id === 'device-a' ? 'cloud://device.jpg' : 'cloud://item.jpg'],
        note: '',
        version: 1,
        createdAt: now,
        updatedAt: now
      });
    }
    for (const id of ['movement-a', 'movement-b']) {
      repository.movements.set(id, {
        id,
        requestId: `request-${id}`,
        itemId: item.id,
        type: 'outbound',
        quantity: 1,
        beforeQuantity: 1,
        afterQuantity: 0,
        note: '',
        occurredAt: now
      });
    }

    const result = await service.deleteItem({ id: item.id, expectedVersion: item.version });

    expect(repository.items.has(item.id)).toBe(false);
    expect([...repository.instances.values()].filter((value) => value.itemId === item.id)).toEqual(
      []
    );
    expect([...repository.movements.values()].filter((value) => value.itemId === item.id)).toEqual(
      []
    );
    expect(result).toMatchObject({
      id: item.id,
      deletedInstanceCount: 2,
      deletedMovementCount: 2
    });
    expect(result.fileIds).toEqual(['cloud://item.jpg', 'cloud://device.jpg']);
  });

  it('拒绝删除启用物品与过期版本', async () => {
    const repository = new MemoryRepository();
    const service = new CatalogService(repository);
    const root = await service.saveCategory({ name: '器材', sortOrder: 0 });
    const child = await service.saveCategory({ name: '手机', parentId: root.id, sortOrder: 0 });
    const item = await service.saveItem({
      name: '测试手机',
      categoryId: child.id,
      unit: '台',
      imageFileIds: [],
      note: ''
    });

    await expect(
      service.deleteItem({ id: item.id, expectedVersion: item.version })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT', message: '请先停用物品' });
    const disabled = await service.toggleItem({
      id: item.id,
      enabled: false,
      expectedVersion: item.version
    });
    await expect(
      service.deleteItem({ id: item.id, expectedVersion: item.version })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
    expect(repository.items.get(item.id)?.version).toBe(disabled.version);
  });

  it('关联文档超过事务安全上限时不执行任何删除', async () => {
    const repository = new MemoryRepository();
    const service = new CatalogService(repository);
    const root = await service.saveCategory({ name: '器材', sortOrder: 0 });
    const child = await service.saveCategory({ name: '手机', parentId: root.id, sortOrder: 0 });
    const created = await service.saveItem({
      name: '历史记录很多的物品',
      categoryId: child.id,
      unit: '台',
      imageFileIds: [],
      note: ''
    });
    const item = await service.toggleItem({
      id: created.id,
      enabled: false,
      expectedVersion: created.version
    });
    const now = new Date('2026-08-23T00:00:00Z');
    for (let index = 0; index <= MAX_ASSOCIATED_DELETE_DOCUMENTS; index += 1) {
      repository.movements.set(`movement-${String(index)}`, {
        id: `movement-${String(index)}`,
        requestId: `request-${String(index)}`,
        itemId: item.id,
        type: 'inbound',
        quantity: 1,
        beforeQuantity: index,
        afterQuantity: index + 1,
        note: '',
        occurredAt: now
      });
    }
    const transactionRunsBeforeDelete = repository.transactionRuns;

    await expect(
      service.deleteItem({ id: item.id, expectedVersion: item.version })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
    await expect(
      service.deleteItem({ id: item.id, expectedVersion: item.version })
    ).rejects.toThrow(String(MAX_ASSOCIATED_DELETE_DOCUMENTS));
    expect(repository.transactionRuns).toBe(transactionRunsBeforeDelete);
    expect(repository.items.has(item.id)).toBe(true);
    expect(repository.movements.size).toBe(MAX_ASSOCIATED_DELETE_DOCUMENTS + 1);
  });
});

describe('二级分类批量归属', () => {
  it('整批移动到另一个一级分类并保留物品关联', async () => {
    const repository = new MemoryRepository();
    const service = new CatalogService(repository);
    const source = await service.saveCategory({ name: '原分类', sortOrder: 0 });
    const target = await service.saveCategory({ name: '目标分类', sortOrder: 1 });
    const first = await service.saveCategory({ name: '工具', parentId: source.id, sortOrder: 0 });
    const second = await service.saveCategory({ name: '耗材', parentId: source.id, sortOrder: 1 });
    const item = await service.saveItem({
      name: '螺丝刀',
      categoryId: first.id,
      unit: '把',
      imageFileIds: [],
      note: ''
    });

    await expect(
      service.reparentCategories({
        categories: [
          { id: first.id, expectedVersion: first.version },
          { id: second.id, expectedVersion: second.version }
        ],
        parentId: target.id,
        level: 2
      })
    ).resolves.toEqual([
      expect.objectContaining({ id: first.id, parentId: target.id }),
      expect.objectContaining({ id: second.id, parentId: target.id })
    ]);
    await expect(repository.getItem(item.id)).resolves.toMatchObject({ categoryId: first.id });
  });

  it('移动到目标一级分类时重名会整批回滚', async () => {
    const repository = new MemoryRepository();
    const service = new CatalogService(repository);
    const source = await service.saveCategory({ name: '原分类', sortOrder: 0 });
    const target = await service.saveCategory({ name: '目标分类', sortOrder: 1 });
    const empty = await service.saveCategory({ name: '工具', parentId: source.id, sortOrder: 0 });
    await service.saveCategory({ name: '工具', parentId: target.id, sortOrder: 0 });
    await expect(
      service.reparentCategories({
        categories: [{ id: empty.id, expectedVersion: empty.version }],
        parentId: target.id,
        level: 2
      })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT', message: '目标层级已存在同名分类' });
    await expect(repository.getCategory(empty.id)).resolves.toMatchObject({ parentId: source.id });
  });
});
