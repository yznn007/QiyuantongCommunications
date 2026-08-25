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
import { BackupService, type InventoryBackup } from '../src/services/backup-service';

class MemoryBackupRepository implements InventoryRepository {
  readonly categories = new Map<string, Category>();
  readonly items = new Map<string, Item>();
  readonly instances = new Map<string, ItemInstance>();
  readonly movements = new Map<string, StockMovement>();
  registry: CatalogRegistry | null = null;

  listCategories(includeDisabled = false): Promise<Category[]> {
    return Promise.resolve(
      [...this.categories.values()].filter((entry) => includeDisabled || entry.enabled)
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
      [...this.items.values()].filter((entry) => includeDisabled || entry.enabled)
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
      [...this.instances.values()].filter((entry) => !itemId || entry.itemId === itemId)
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
    return Promise.resolve([...this.movements.values()].filter((entry) => entry.itemId === itemId));
  }
  listAllMovements(itemId: string): Promise<StockMovement[]> {
    return this.listMovements(itemId);
  }
  runTransaction<T>(handler: (transaction: InventoryTransaction) => Promise<T>): Promise<T> {
    return handler({
      listCategories: (includeDisabled = false) => this.listCategories(includeDisabled),
      getCategory: (id) => this.getCategory(id),
      saveCategory: (entry) => this.saveCategory(entry),
      deleteCategory: (id) => {
        this.categories.delete(id);
        return Promise.resolve();
      },
      getCatalogRegistry: () => Promise.resolve(this.registry),
      saveCatalogRegistry: (registry) => {
        this.registry = registry;
        return Promise.resolve();
      },
      listItems: (includeDisabled = false) => this.listItems(includeDisabled),
      getItem: (id) => this.getItem(id),
      saveItem: (entry) => this.saveItem(entry),
      deleteItem: (id) => {
        this.items.delete(id);
        return Promise.resolve();
      },
      listInstances: (itemId) => this.listInstances(itemId),
      getInstance: (id) => this.getInstance(id),
      saveInstance: (entry) => this.saveInstance(entry),
      deleteInstance: (id) => {
        this.instances.delete(id);
        return Promise.resolve();
      },
      listMovements: (itemId) => this.listMovements(itemId),
      getMovement: (id) => Promise.resolve(this.movements.get(id) ?? null),
      saveMovement: (entry) => {
        this.movements.set(entry.id, entry);
        return Promise.resolve();
      },
      deleteMovement: (id) => {
        this.movements.delete(id);
        return Promise.resolve();
      }
    });
  }
}

const createdAt = new Date('2026-08-25T00:00:00.000Z');

function category(id = 'category-1'): Category {
  return {
    id,
    name: id,
    level: 1,
    sortOrder: 0,
    enabled: true,
    version: 1,
    createdAt,
    updatedAt: createdAt
  };
}

function item(id: string, quantity: number, categoryId = 'category-1'): Item {
  return {
    id,
    name: id,
    categoryId,
    unit: '件',
    internalCode: `QYT-${id}`,
    quantity,
    imageFileIds: [],
    note: '',
    enabled: true,
    version: 1,
    createdAt,
    updatedAt: createdAt
  };
}

async function comparisonFixture() {
  const repository = new MemoryBackupRepository();
  repository.categories.set('category-1', category());
  repository.items.set('item-1', item('item-1', 1));
  repository.items.set('item-current', item('item-current', 3));
  const service = new BackupService(repository);
  const backup: InventoryBackup = await service.exportBackup();
  backup.data.items = [item('item-1', 9), item('item-new', 2)].map((entry) => ({
    ...entry,
    iconName: 'layers' as const,
    createdAt: entry.createdAt.toISOString(),
    updatedAt: entry.updatedAt.toISOString()
  }));
  return { repository, service, backup };
}

describe('数据库备份服务', () => {
  it('导出版本化 JSON 数据并包含停用内容与完整流水', async () => {
    const repository = new MemoryBackupRepository();
    repository.categories.set('category-1', { ...category(), enabled: false });
    repository.items.set('item-1', { ...item('item-1', 4), enabled: false });
    repository.movements.set('movement-1', {
      id: 'movement-1',
      requestId: 'request-1',
      itemId: 'item-1',
      type: 'inbound',
      quantity: 4,
      beforeQuantity: 0,
      afterQuantity: 4,
      note: '',
      occurredAt: createdAt
    });

    const backup = await new BackupService(repository).exportBackup();

    expect(backup).toMatchObject({
      format: 'qyt-inventory-backup',
      schemaVersion: 1,
      data: {
        categories: [{ id: 'category-1', enabled: false }],
        items: [{ id: 'item-1', enabled: false }],
        movements: [{ id: 'movement-1', occurredAt: createdAt.toISOString() }]
      }
    });
  });

  it('比较新增、仅当前存在、冲突与相同记录', async () => {
    const { service, backup } = await comparisonFixture();

    const preview = await service.compareBackup({ backup });

    expect(preview.summary).toEqual({ added: 1, removed: 1, conflicted: 1, unchanged: 1 });
    expect(preview.conflicts).toEqual([
      expect.objectContaining({ key: 'item:item-1', kind: 'item', name: 'item-1' })
    ]);
    expect(preview.currentSignature).toMatch(/^[a-f0-9]{64}$/);
  });

  it('合并恢复会保留仅当前存在的数据，并按选择处理冲突', async () => {
    const { repository, service, backup } = await comparisonFixture();
    const preview = await service.compareBackup({ backup });

    await service.importBackup({
      backup,
      mode: 'merge',
      expectedCurrentSignature: preview.currentSignature,
      resolutions: [{ key: 'item:item-1', choice: 'current' }]
    });

    expect(repository.items.get('item-1')?.quantity).toBe(1);
    expect(repository.items.get('item-new')?.quantity).toBe(2);
    expect(repository.items.get('item-current')?.quantity).toBe(3);
  });

  it('覆盖恢复会删除仅当前存在的数据，并可采用备份冲突版本', async () => {
    const { repository, service, backup } = await comparisonFixture();
    const preview = await service.compareBackup({ backup });

    await service.importBackup({
      backup,
      mode: 'replace',
      expectedCurrentSignature: preview.currentSignature,
      resolutions: [{ key: 'item:item-1', choice: 'backup' }]
    });

    expect(repository.items.get('item-1')?.quantity).toBe(9);
    expect(repository.items.get('item-new')?.quantity).toBe(2);
    expect(repository.items.has('item-current')).toBe(false);
  });

  it('预览后当前数据库变化时拒绝恢复', async () => {
    const { repository, service, backup } = await comparisonFixture();
    const preview = await service.compareBackup({ backup });
    repository.items.set('item-current', item('item-current', 8));

    await expect(
      service.importBackup({
        backup,
        mode: 'merge',
        expectedCurrentSignature: preview.currentSignature,
        resolutions: [{ key: 'item:item-1', choice: 'backup' }]
      })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
  });

  it('旧单件备份导入时自动折算为统一数量库存', async () => {
    const repository = new MemoryBackupRepository();
    repository.categories.set('category-1', category());
    const service = new BackupService(repository);
    const legacyItem = {
      ...item('legacy-item', 0),
      trackingMode: 'serialized',
      iconName: 'layers',
      createdAt: createdAt.toISOString(),
      updatedAt: createdAt.toISOString()
    };
    const legacyInstance = (id: string, status: 'in_stock' | 'out_of_stock') => ({
      id,
      itemId: 'legacy-item',
      internalCode: `INSTANCE-${id}`,
      status,
      imageFileIds: [],
      note: '',
      version: 1,
      createdAt: createdAt.toISOString(),
      updatedAt: createdAt.toISOString()
    });
    const backup = {
      format: 'qyt-inventory-backup',
      schemaVersion: 1,
      generatedAt: createdAt.toISOString(),
      data: {
        categories: [
          {
            ...category(),
            level: 1,
            createdAt: createdAt.toISOString(),
            updatedAt: createdAt.toISOString()
          }
        ],
        items: [legacyItem],
        instances: [
          legacyInstance('a', 'in_stock'),
          legacyInstance('b', 'in_stock'),
          legacyInstance('c', 'out_of_stock')
        ],
        movements: []
      }
    } as const;

    const preview = await service.compareBackup({ backup });
    await service.importBackup({
      backup,
      mode: 'merge',
      expectedCurrentSignature: preview.currentSignature,
      resolutions: []
    });

    expect(repository.items.get('legacy-item')).toMatchObject({ quantity: 2 });
    expect(repository.items.get('legacy-item')).not.toHaveProperty('trackingMode');
    expect(repository.instances).toHaveLength(0);
  });
});
