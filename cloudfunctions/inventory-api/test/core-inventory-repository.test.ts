import { describe, expect, it } from 'vitest';
import { DomainError } from '../src/domain/errors';
import { CloudbaseCoreInventoryRepository } from '../src/repositories/cloudbase-core-inventory-repository';
import { partFixture, stockItemFixture } from './support/core-fixtures';
import { AtomicFakeDatabase } from './support/fake-cloudbase';
import { InMemoryCoreRepository } from './support/in-memory-core-repository';

function createBarrier(participants: number): { arriveAndWait(): Promise<void> } {
  let arrivals = 0;
  let release: (() => void) | undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    async arriveAndWait(): Promise<void> {
      arrivals += 1;
      if (arrivals === participants) {
        if (!release) throw new Error('屏障尚未初始化');
        release();
      }
      await released;
    }
  };
}

function requireRejectedError(result: PromiseSettledResult<unknown> | undefined): Error {
  if (!result || result.status !== 'rejected' || !(result.reason instanceof Error)) {
    throw new Error('预期收到 Error 类型的拒绝结果');
  }
  return result.reason;
}

function hasErrorCode(error: Error): error is Error & { code: unknown } {
  return 'code' in error;
}

describe('核心库存仓储事务', () => {
  it('事务句柄只暴露按文档 ID 的 get 和 set，冲突最多重放三次', async () => {
    const database = new AtomicFakeDatabase({ parts: [] });
    database.failWithConflictForRuns = 2;
    const repository = new CloudbaseCoreInventoryRepository(database);

    await repository.runTransaction(async (transaction) => {
      expect('list' in transaction).toBe(false);
      expect('where' in transaction).toBe(false);
      expect('orderBy' in transaction).toBe(false);
      expect('delete' in transaction).toBe(false);
      await transaction.set('parts', 'part-1', partFixture('part-1'));
    });

    expect(database.transactionRuns).toBe(3);
    expect(database.retryBudgets).toEqual([0, 0, 0]);
    expect(database.rows('parts')).toContainEqual(expect.objectContaining({ id: 'part-1' }));
  });

  it('业务 handler 的冲突形异常原样返回且绝不触发重放', async () => {
    const errors = [
      new DomainError('STATE_CONFLICT', 'database transaction conflict'),
      Object.assign(new Error('业务错误'), { code: 'DATABASE_TRANSACTION_CONFLICT' })
    ];

    for (const originalError of errors) {
      const database = new AtomicFakeDatabase();
      const repository = new CloudbaseCoreInventoryRepository(database);
      let calls = 0;

      await expect(
        repository.runTransaction(() => {
          calls += 1;
          return Promise.reject(originalError);
        })
      ).rejects.toBe(originalError);

      expect(calls).toBe(1);
      expect(database.transactionRuns).toBe(1);
    }
  });

  it('tx.set 直接抛出的真实数据库冲突会被重放并在下一次成功', async () => {
    const database = new AtomicFakeDatabase();
    database.failWithConflictOnSetForRuns = 1;
    const repository = new CloudbaseCoreInventoryRepository(database);
    let calls = 0;

    await repository.runTransaction(async (transaction) => {
      calls += 1;
      await transaction.set('parts', 'part-1', partFixture('part-1'));
    });

    expect(calls).toBe(2);
    expect(database.transactionRuns).toBe(2);
    expect(database.rows('parts')).toContainEqual(expect.objectContaining({ id: 'part-1' }));
  });

  it('非事务查询按条件和排序分页读取全部库存实体', async () => {
    const parts = Array.from({ length: 205 }, (_, index) => {
      const sequence = String(204 - index).padStart(3, '0');
      return partFixture(`part-${sequence}`, {
        ipn: `IPN-${sequence}`,
        trackingMode: index % 2 === 0 ? 'batch' : 'none'
      });
    });
    const repository = new CloudbaseCoreInventoryRepository(
      new AtomicFakeDatabase({ parts: parts as unknown as Record<string, unknown>[] })
    );

    const result = await repository.list('parts', {
      where: { trackingMode: 'batch' },
      orderBy: [['ipn', 'asc']]
    });

    expect(result).toHaveLength(103);
    expect(result.map((part) => part.ipn)).toEqual(
      [...result].map((part) => part.ipn).sort((left, right) => left.localeCompare(right))
    );
  });

  it('事务 handler 抛错时不会提交部分库存实体或追踪记录', async () => {
    const repository = new InMemoryCoreRepository();

    await expect(
      repository.runTransaction(async (transaction) => {
        await transaction.set('stockItems', 'stock-1', stockItemFixture('stock-1'));
        throw new Error('rollback');
      })
    ).rejects.toThrow('rollback');

    await expect(repository.get('stockItems', 'stock-1')).resolves.toBeNull();
  });

  it('内存仓储对事务工作副本和读取结果均作深拷贝隔离', async () => {
    const repository = new InMemoryCoreRepository({ parts: [partFixture('part-1')] });

    await expect(
      repository.runTransaction(async (transaction) => {
        const part = await transaction.get('parts', 'part-1');
        if (!part) throw new Error('fixture missing');
        part.flags.active = false;
        throw new Error('rollback');
      })
    ).rejects.toThrow('rollback');

    const externalCopy = await repository.get('parts', 'part-1');
    if (!externalCopy) throw new Error('fixture missing');
    externalCopy.flags.active = false;

    await expect(repository.get('parts', 'part-1')).resolves.toMatchObject({
      flags: { active: true }
    });
  });

  it('内存仓储拒绝基于同一快照的交叠提交，且保留已提交数据', async () => {
    const repository = new InMemoryCoreRepository();
    const barrier = createBarrier(2);
    const write = (description: string) =>
      repository.runTransaction(async (transaction) => {
        await transaction.set('parts', 'part-1', partFixture('part-1', { description }));
        await barrier.arriveAndWait();
      });

    const results = await Promise.allSettled([write('first'), write('second')]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const rejected = requireRejectedError(results.find((result) => result.status === 'rejected'));
    expect(hasErrorCode(rejected) ? rejected.code : undefined).toBe(
      'DATABASE_TRANSACTION_CONFLICT'
    );
    expect(rejected.message).toBe('database transaction conflict');
    const storedPart = await repository.get('parts', 'part-1');
    if (!storedPart) throw new Error('事务提交后的物料缺失');
    expect(['first', 'second']).toContain(storedPart.description);
  });

  it('AtomicFakeDatabase 拒绝基于同一快照的交叠提交', async () => {
    const database = new AtomicFakeDatabase();
    const barrier = createBarrier(2);
    const write = (description: string) =>
      database.runTransaction(async (transaction) => {
        await transaction
          .collection('parts')
          .doc('part-1')
          .set({
            data: partFixture('part-1', { description }) as unknown as Record<string, unknown>
          });
        await barrier.arriveAndWait();
      }, 0);

    const results = await Promise.allSettled([write('first'), write('second')]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const rejected = requireRejectedError(results.find((result) => result.status === 'rejected'));
    expect(hasErrorCode(rejected) ? rejected.code : undefined).toBe(
      'DATABASE_TRANSACTION_CONFLICT'
    );
    expect(rejected.message).toBe('database transaction conflict');
    expect(database.rows('parts')).toHaveLength(1);
    const [storedPart] = database.rows('parts');
    if (!storedPart || typeof storedPart.description !== 'string') {
      throw new Error('事务提交后的物料缺失');
    }
    expect(['first', 'second']).toContain(storedPart.description);
  });

  it('CloudBase 适配器重放交叠冲突事务，并以新快照提交重试写入', async () => {
    const database = new AtomicFakeDatabase();
    const repository = new CloudbaseCoreInventoryRepository(database);
    const barrier = createBarrier(2);
    const calls = new Map<string, number>();
    const write = (description: string) =>
      repository.runTransaction(async (transaction) => {
        calls.set(description, (calls.get(description) ?? 0) + 1);
        await transaction.set('parts', 'part-1', partFixture('part-1', { description }));
        await barrier.arriveAndWait();
      });

    await expect(Promise.all([write('first'), write('second')])).resolves.toEqual([
      undefined,
      undefined
    ]);

    expect(database.transactionRuns).toBe(3);
    expect(calls).toEqual(
      new Map([
        ['first', 1],
        ['second', 2]
      ])
    );
    expect(database.rows('parts')).toContainEqual(
      expect.objectContaining({ id: 'part-1', description: 'second' })
    );
  });

  it('读取不存在的文档返回 null，且 Fake 事务集合不暴露查询能力', async () => {
    const database = new AtomicFakeDatabase();
    const repository = new CloudbaseCoreInventoryRepository(database);

    await expect(repository.get('parts', 'missing')).resolves.toBeNull();
    await database.runTransaction((transaction) => {
      const collection = transaction.collection('parts');
      expect('where' in collection).toBe(false);
      expect('orderBy' in collection).toBe(false);
      expect('delete' in collection.doc('part-1')).toBe(false);
      return Promise.resolve();
    }, 0);
  });

  it('第三次真实冲突后归一化为状态冲突且不提交数据', async () => {
    const database = new AtomicFakeDatabase({ parts: [] });
    database.failWithConflictForRuns = 3;
    const repository = new CloudbaseCoreInventoryRepository(database);

    await expect(
      repository.runTransaction(async (transaction) => {
        await transaction.set('parts', 'part-1', partFixture('part-1'));
      })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });

    expect(database.transactionRuns).toBe(3);
    expect(database.rows('parts')).toEqual([]);
  });
});
