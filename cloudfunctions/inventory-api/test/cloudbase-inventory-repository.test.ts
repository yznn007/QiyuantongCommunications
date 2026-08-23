import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { CatalogRegistry, Category } from '../src/domain/types';
import { CloudbaseInventoryRepository } from '../src/repositories/cloudbase-inventory-repository';
import { CatalogService } from '../src/services/catalog-service';

type Row = Record<string, unknown>;

class FakeQuery {
  constructor(
    private readonly rows: Row[],
    private readonly offset = 0,
    private readonly pageSize = 100,
    private readonly ordering: Array<{ field: string; direction: 'asc' | 'desc' }> = []
  ) {}

  doc(id: string) {
    return {
      get: () => Promise.resolve({ data: this.rows.find((row) => row.id === id) }),
      set: ({ data }: { data: Row }) => {
        const index = this.rows.findIndex((row) => row.id === id);
        const next = { id, ...data };
        if (index < 0) this.rows.push(next);
        else this.rows[index] = next;
        return Promise.resolve();
      },
      remove: () => {
        const index = this.rows.findIndex((row) => row.id === id);
        if (index >= 0) this.rows.splice(index, 1);
        return Promise.resolve();
      }
    };
  }

  where(condition: Row) {
    return new FakeQuery(
      this.rows.filter((row) =>
        Object.entries(condition).every(([key, value]) => row[key] === value)
      ),
      this.offset,
      this.pageSize,
      this.ordering
    );
  }

  orderBy(field: string, direction: 'asc' | 'desc') {
    return new FakeQuery(this.rows, this.offset, this.pageSize, [
      ...this.ordering,
      { field, direction }
    ]);
  }

  limit(count: number) {
    return new FakeQuery(this.rows, this.offset, count, this.ordering);
  }

  skip(count: number) {
    return new FakeQuery(this.rows, count, this.pageSize, this.ordering);
  }

  get() {
    const rows = [...this.rows].sort((left, right) => {
      for (const { field, direction } of this.ordering) {
        const leftValue = field === '_id' ? (left._id ?? left.id) : left[field];
        const rightValue = field === '_id' ? (right._id ?? right.id) : right[field];
        const comparison =
          typeof leftValue === 'number' && typeof rightValue === 'number'
            ? leftValue - rightValue
            : String(leftValue).localeCompare(String(rightValue));
        if (comparison !== 0) return direction === 'asc' ? comparison : -comparison;
      }
      return 0;
    });
    return Promise.resolve({ data: rows.slice(this.offset, this.offset + this.pageSize) });
  }
}

class FakeDatabase {
  constructor(private readonly collections: Record<string, Row[]>) {}

  collection(name: string) {
    return new FakeQuery(this.collections[name] ?? []);
  }

  runTransaction<T>(handler: (transaction: FakeDatabase) => Promise<T>): Promise<T> {
    return handler(this);
  }
}

class TransactionDocumentDatabase {
  readonly reads: string[] = [];
  readonly writes: string[] = [];

  constructor(private readonly collections: Record<string, Row[]>) {}

  collection(name: string) {
    const rows = (this.collections[name] ??= []);
    return Object.assign(new FakeQuery(rows), {
      doc: (id: string) => ({
        get: () => {
          this.reads.push(`${name}/${id}`);
          return Promise.resolve({
            data: this.collections[name]?.find((row) => row.id === id)
          });
        },
        set: ({ data }: { data: Row }) => {
          this.writes.push(`${name}/${id}`);
          const rows = (this.collections[name] ??= []);
          const index = rows.findIndex((row) => row.id === id);
          const next = { id, ...data };
          if (index < 0) rows.push(next);
          else rows[index] = next;
          return Promise.resolve();
        },
        remove: () => {
          const index = rows.findIndex((row) => row.id === id);
          if (index >= 0) rows.splice(index, 1);
          return Promise.resolve();
        }
      })
    });
  }
}

class RootTransactionDatabase {
  rootCollectionCalls = 0;

  constructor(private readonly transaction: TransactionDocumentDatabase) {}

  collection() {
    this.rootCollectionCalls += 1;
    return new FakeQuery([]);
  }

  runTransaction<T>(handler: (transaction: TransactionDocumentDatabase) => Promise<T>): Promise<T> {
    return handler(this.transaction);
  }
}

type TransactionHook = (collection: string, id: string, data?: Row) => void;

class AtomicRootDatabase {
  transactionRuns = 0;
  readonly retryBudgets: Array<number | undefined> = [];
  readonly readAttempts: string[] = [];
  readonly writeAttempts: string[] = [];
  getHook: TransactionHook | undefined;
  setHook: TransactionHook | undefined;

  constructor(public collections: Record<string, Row[]>) {}

  collection(name: string) {
    return new FakeQuery(this.collections[name] ?? []);
  }

  async runTransaction<T>(
    handler: (transaction: { collection(name: string): FakeQuery }) => Promise<T>,
    retry?: number
  ): Promise<T> {
    this.transactionRuns += 1;
    this.retryBudgets.push(retry);
    const working = structuredClone(this.collections);
    const transaction = {
      collection: (name: string) =>
        Object.assign(new FakeQuery((working[name] ??= [])), {
          doc: (id: string) => ({
            get: () => {
              this.readAttempts.push(`${name}/${id}`);
              this.getHook?.(name, id);
              return Promise.resolve({ data: working[name]?.find((row) => row.id === id) });
            },
            set: ({ data }: { data: Row }) => {
              this.writeAttempts.push(`${name}/${id}`);
              this.setHook?.(name, id, data);
              const rows = (working[name] ??= []);
              const index = rows.findIndex((row) => row.id === id);
              const next = { id, ...data };
              if (index < 0) rows.push(next);
              else rows[index] = next;
              return Promise.resolve();
            },
            remove: () => {
              const rows = (working[name] ??= []);
              const index = rows.findIndex((row) => row.id === id);
              if (index >= 0) rows.splice(index, 1);
              return Promise.resolve();
            }
          })
        })
    };
    const result = await handler(transaction);
    this.collections = working;
    return result;
  }
}

function sdkError(message: string): Error {
  return Object.assign(new Error(message), { errCode: -1, errMsg: message });
}

function transactionConflictError(): Error {
  return sdkError('document.set:fail -1 system error. database transaction conflict');
}

function rootClaimKey(name: string): string {
  return createHash('sha256').update('root:').update('\0').update(name.toLowerCase()).digest('hex');
}

function category(id: string, name: string, version = 1): Category {
  const now = new Date('2026-08-23T00:00:00Z');
  return {
    id,
    name,
    sortOrder: 0,
    enabled: true,
    version,
    createdAt: now,
    updatedAt: now
  };
}

function registry(activeCategoryClaims: Record<string, string>, version = 1): CatalogRegistry {
  return {
    activeCategoryClaims,
    conflictingCategoryClaims: {},
    version,
    updatedAt: new Date('2026-08-23T00:00:00Z')
  };
}

describe('CloudBase 仓储分页', () => {
  it('默认查询以文档 ID 稳定排序并返回超过 1000 条的全部数据', async () => {
    const rows = Array.from({ length: 1005 }, (_, index) => ({
      id: `category-${String(index)}`,
      name: `分类 ${String(index)}`,
      sortOrder: 0,
      enabled: true,
      version: 1,
      createdAt: new Date('2026-08-23T00:00:00Z'),
      updatedAt: new Date('2026-08-23T00:00:00Z')
    })).reverse();
    const repository = new CloudbaseInventoryRepository(new FakeDatabase({ categories: rows }));

    const result = await repository.listCategories();

    expect(result).toHaveLength(1005);
    expect(result.map((entry) => entry.id)).toEqual(
      [...rows].map((entry) => entry.id).sort((left, right) => left.localeCompare(right))
    );
  });

  it('显式 limit 查询仍严格受限', async () => {
    const rows = Array.from({ length: 80 }, (_, index) => ({
      id: `movement-${String(index)}`,
      requestId: `request-${String(index)}`,
      itemId: 'item-1',
      type: 'inbound',
      quantity: 1,
      beforeQuantity: index,
      afterQuantity: index + 1,
      note: '',
      occurredAt: new Date('2026-08-23T00:00:00Z')
    }));
    const repository = new CloudbaseInventoryRepository(
      new FakeDatabase({ stock_movements: rows })
    );

    await expect(repository.listMovements('item-1', 50)).resolves.toHaveLength(50);
  });
});

describe('CloudBase 仓储事务适配', () => {
  it('分类依赖查询与删除全部使用事务句柄', async () => {
    const database = new AtomicRootDatabase({
      categories: [
        category('root', '器材') as unknown as Row,
        { ...category('child', '工具'), parentId: 'root' }
      ],
      items: []
    });
    const repository = new CloudbaseInventoryRepository(database);

    await repository.runTransaction(async (transaction) => {
      await expect(transaction.listCategories(true)).resolves.toHaveLength(2);
      await expect(transaction.listItems(true)).resolves.toEqual([]);
      await transaction.deleteCategory('child');
    });

    expect(database.collections.categories?.map((row) => row.id)).toEqual(['root']);
  });

  it('分类与注册表的最终文档读写全部使用事务句柄', async () => {
    const now = new Date('2026-08-23T00:00:00Z');
    const transaction = new TransactionDocumentDatabase({
      categories: [
        {
          id: 'category-1',
          name: '线材',
          sortOrder: 0,
          enabled: true,
          version: 1,
          createdAt: now,
          updatedAt: now
        }
      ],
      system_state: [
        {
          id: 'catalog_registry',
          activeCategoryClaims: { existing: 'category-1' },
          version: 1,
          updatedAt: now
        }
      ]
    });
    const database = new RootTransactionDatabase(transaction);
    const repository = new CloudbaseInventoryRepository(database);

    await repository.runTransaction(async (handle) => {
      const category = await handle.getCategory('category-1');
      const registry = await handle.getCatalogRegistry();
      if (!category || !registry) throw new Error('测试数据缺失');
      await handle.saveCategory({ ...category, version: 2 });
      await handle.saveCatalogRegistry({ ...registry, version: 2 });
    });

    expect(database.rootCollectionCalls).toBe(0);
    expect(transaction.reads).toEqual(['categories/category-1', 'system_state/catalog_registry']);
    expect(transaction.writes).toEqual(['categories/category-1', 'system_state/catalog_registry']);
  });

  it('注册表仅将明确的文档不存在错误转换为空值', async () => {
    const missingDatabase = new AtomicRootDatabase({});
    missingDatabase.getHook = (collection, id) => {
      if (collection === 'system_state' && id === 'catalog_registry') {
        throw sdkError('document.get:fail document with _id catalog_registry does not exist');
      }
    };
    const missingRepository = new CloudbaseInventoryRepository(missingDatabase);

    await expect(
      missingRepository.runTransaction((handle) => handle.getCatalogRegistry())
    ).resolves.toBeNull();

    const failedDatabase = new AtomicRootDatabase({});
    failedDatabase.getHook = (collection, id) => {
      if (collection === 'system_state' && id === 'catalog_registry') {
        throw sdkError('document.get:fail -1 system error. request timeout');
      }
    };
    const failedRepository = new CloudbaseInventoryRepository(failedDatabase);

    await expect(
      failedRepository.runTransaction(async (handle) => {
        const current = await handle.getCatalogRegistry();
        if (current === null) {
          await handle.saveCategory(category('should-not-save', '不应保存'));
          await handle.saveCatalogRegistry(registry({}));
        }
      })
    ).rejects.toThrow('request timeout');
    expect(failedDatabase.writeAttempts).toEqual([]);
    expect(failedDatabase.collections).toEqual({});
  });

  it('注册表保存失败时分类写入随整笔事务回滚', async () => {
    const database = new AtomicRootDatabase({});
    database.setHook = (collection, id) => {
      if (collection === 'system_state' && id === 'catalog_registry') {
        throw sdkError('document.set:fail -1 system error. permission denied');
      }
    };
    const repository = new CloudbaseInventoryRepository(database);

    await expect(
      repository.runTransaction(async (handle) => {
        await handle.saveCategory(category('rolled-back', '回滚分类'));
        await handle.saveCatalogRegistry(registry({ [rootClaimKey('回滚分类')]: 'rolled-back' }));
      })
    ).rejects.toThrow('permission denied');
    expect(database.writeAttempts).toEqual([
      'categories/rolled-back',
      'system_state/catalog_registry'
    ]);
    expect(database.collections.categories).toBeUndefined();
    expect(database.collections.system_state).toBeUndefined();
  });

  it('同名创建在写冲突后重放事务并读取赢家 claim', async () => {
    const database = new AtomicRootDatabase({});
    let firstRegistryWrite = true;
    database.setHook = (collection, id, data) => {
      if (collection !== 'system_state' || id !== 'catalog_registry' || !firstRegistryWrite) {
        return;
      }
      firstRegistryWrite = false;
      const winner = category('winner', '线材');
      database.collections.categories = [winner as unknown as Row];
      database.collections.system_state = [
        {
          id: 'catalog_registry',
          ...registry({ [rootClaimKey('线材')]: winner.id })
        }
      ];
      if (data === undefined) throw new Error('测试注册表数据缺失');
      throw transactionConflictError();
    };
    const service = new CatalogService(new CloudbaseInventoryRepository(database));

    await expect(service.saveCategory({ name: '线材', sortOrder: 1 })).rejects.toMatchObject({
      code: 'STATE_CONFLICT'
    });
    expect(database.transactionRuns).toBe(2);
    expect(database.collections.categories).toEqual([expect.objectContaining({ id: 'winner' })]);
  });

  it('同版本编辑在写冲突重放后校验事务内最新版本', async () => {
    const database = new AtomicRootDatabase({});
    const service = new CatalogService(new CloudbaseInventoryRepository(database));
    const current = await service.saveCategory({ name: '线材', sortOrder: 0 });
    let attemptedCategory: Row | undefined;
    let firstRegistryWrite = true;
    const runsBefore = database.transactionRuns;
    database.setHook = (collection, id, data) => {
      if (collection === 'categories') attemptedCategory = { id, ...data };
      if (collection !== 'system_state' || id !== 'catalog_registry' || !firstRegistryWrite) {
        return;
      }
      firstRegistryWrite = false;
      if (attemptedCategory === undefined || data === undefined) {
        throw new Error('测试事务写入顺序异常');
      }
      database.collections.categories = [attemptedCategory];
      database.collections.system_state = [{ id: 'catalog_registry', ...data }];
      throw transactionConflictError();
    };

    await expect(
      service.saveCategory({
        id: current.id,
        name: '新线材',
        sortOrder: 0,
        expectedVersion: current.version
      })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
    expect(database.transactionRuns - runsBefore).toBe(2);
    expect(database.collections.categories?.[0]).toMatchObject({
      id: current.id,
      name: '新线材',
      version: 2
    });
  });

  it('不同名创建在共享注册表写冲突后重放并与赢家共同提交', async () => {
    const database = new AtomicRootDatabase({});
    let firstRegistryWrite = true;
    database.setHook = (collection, id) => {
      if (collection !== 'system_state' || id !== 'catalog_registry' || !firstRegistryWrite) {
        return;
      }
      firstRegistryWrite = false;
      const winner = category('winner', '设备');
      database.collections.categories = [winner as unknown as Row];
      database.collections.system_state = [
        {
          id: 'catalog_registry',
          ...registry({ [rootClaimKey('设备')]: winner.id })
        }
      ];
      throw transactionConflictError();
    };
    const service = new CatalogService(new CloudbaseInventoryRepository(database));

    await expect(service.saveCategory({ name: '线材', sortOrder: 0 })).resolves.toMatchObject({
      name: '线材'
    });
    expect(database.transactionRuns).toBe(2);
    expect(database.collections.categories).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'winner', name: '设备' }),
        expect.objectContaining({ name: '线材' })
      ])
    );
    expect(
      Object.values(
        (database.collections.system_state?.[0]?.activeCategoryClaims ?? {}) as Record<
          string,
          string
        >
      )
    ).toHaveLength(2);
  });

  it('物品关联数据在事务外分页读取，并按文档 ID 在事务内删除', async () => {
    const database = new AtomicRootDatabase({
      items: [{ id: 'item-1', enabled: false }],
      item_instances: [
        { id: 'instance-1', itemId: 'item-1' },
        { id: 'instance-other', itemId: 'item-other' }
      ],
      stock_movements: [
        { id: 'movement-1', itemId: 'item-1' },
        { id: 'movement-other', itemId: 'item-other' }
      ]
    });
    const repository = new CloudbaseInventoryRepository(database);
    const instances = await repository.listInstances('item-1');
    const movements = await repository.listAllMovements('item-1');

    await repository.runTransaction(async (handle) => {
      for (const movement of movements) await handle.deleteMovement(movement.id);
      for (const instance of instances) await handle.deleteInstance(instance.id);
      await handle.deleteItem('item-1');
    });

    expect(database.collections.items).toEqual([]);
    expect(database.collections.item_instances).toEqual([
      expect.objectContaining({ id: 'instance-other' })
    ]);
    expect(database.collections.stock_movements).toEqual([
      expect.objectContaining({ id: 'movement-other' })
    ]);
  });

  it('连续事务冲突最多重试三次并返回可操作的状态冲突', async () => {
    const database = new AtomicRootDatabase({});
    database.setHook = (collection, id) => {
      if (collection === 'system_state' && id === 'catalog_registry') {
        throw transactionConflictError();
      }
    };
    const repository = new CloudbaseInventoryRepository(database);

    await expect(
      repository.runTransaction(async (handle) => {
        await handle.saveCatalogRegistry(registry({}));
      })
    ).rejects.toMatchObject({
      code: 'STATE_CONFLICT',
      message: '数据正在被其他操作更新，请重试'
    });
    expect(database.transactionRuns).toBe(3);
    expect(database.retryBudgets).toEqual([0, 0, 0]);
    expect(database.collections).toEqual({});
  });
});
