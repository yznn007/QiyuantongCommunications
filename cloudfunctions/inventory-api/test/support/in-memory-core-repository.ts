import type { CoreCollectionMap } from '../../src/domain/core-types';
import type {
  CoreCollection,
  CoreInventoryRepository,
  CoreListQuery,
  CoreTransaction
} from '../../src/repositories/core-inventory-repository';

type CoreSeed = Partial<{
  [Collection in CoreCollection]: readonly CoreCollectionMap[Collection][];
}>;
type CoreValue = CoreCollectionMap[CoreCollection];
type CoreStore = Record<CoreCollection, Map<string, CoreValue>>;

function copy<T>(value: T): T {
  return structuredClone(value);
}

function transactionConflict(): Error {
  return Object.assign(new Error('database transaction conflict'), {
    code: 'DATABASE_TRANSACTION_CONFLICT'
  });
}

function emptyStore(): CoreStore {
  return {
    inventoryMeta: new Map(),
    users: new Map(),
    userGroups: new Map(),
    userGroupMemberships: new Map(),
    userInvites: new Map(),
    identityClaims: new Map(),
    partCategories: new Map(),
    parts: new Map(),
    parameterTemplates: new Map(),
    categoryParameterDefaults: new Map(),
    partParameters: new Map(),
    stockLocations: new Map(),
    stockStatuses: new Map(),
    stockItems: new Map(),
    mutationCommands: new Map(),
    stockCommands: new Map(),
    stockTracking: new Map(),
    stocktakes: new Map(),
    stocktakeLines: new Map()
  };
}

function cloneStore(store: CoreStore): CoreStore {
  const next = emptyStore();
  for (const collection of Object.keys(store) as CoreCollection[]) {
    for (const [id, value] of store[collection]) {
      next[collection].set(id, copy(value));
    }
  }
  return next;
}

function matches(value: Record<string, unknown>, query: CoreListQuery): boolean {
  if (
    query.where &&
    !Object.entries(query.where).every(([key, expected]) => value[key] === expected)
  ) {
    return false;
  }
  if (
    query.whereIn &&
    !Object.entries(query.whereIn).every(([key, expected]) => expected.includes(value[key]))
  ) {
    return false;
  }
  if (query.whereMissing && !query.whereMissing.every((key) => value[key] === undefined)) {
    return false;
  }
  if (query.search) {
    const keyword = query.search.keyword.trim().toUpperCase();
    if (
      keyword &&
      !query.search.fields.some((field) =>
        searchableText(value[field]).toUpperCase().includes(keyword)
      )
    ) {
      return false;
    }
  }
  return true;
}

function searchableText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value instanceof Date) return value.toISOString();
  return '';
}

function compareValues(left: unknown, right: unknown): number {
  if (left === right) return 0;
  if (left === undefined) return -1;
  if (right === undefined) return 1;
  if (typeof left === 'number' && typeof right === 'number') return left - right;
  return comparableText(left).localeCompare(comparableText(right));
}

function compareByOrdering(
  left: Record<string, unknown>,
  right: readonly unknown[],
  orderBy: readonly [string, 'asc' | 'desc'][]
): number {
  for (const [index, [field, direction]] of orderBy.entries()) {
    const comparison = compareValues(left[field], right[index]);
    if (comparison !== 0) return direction === 'asc' ? comparison : -comparison;
  }
  return 0;
}

function comparableText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value instanceof Date) return value.toISOString();
  if (value === null) return 'null';
  throw new Error('内存仓储排序字段必须是原始值或日期');
}

function listFrom<C extends CoreCollection>(
  store: CoreStore,
  collection: C,
  query: CoreListQuery
): CoreCollectionMap[C][] {
  const values = [...store[collection].values()].filter((value) =>
    matches(value as unknown as Record<string, unknown>, query)
  );
  for (const [field, direction] of [...(query.orderBy ?? [])].reverse()) {
    values.sort((left, right) => {
      const comparison = compareValues(
        (left as unknown as Record<string, unknown>)[field],
        (right as unknown as Record<string, unknown>)[field]
      );
      return direction === 'asc' ? comparison : -comparison;
    });
  }
  const after = query.after;
  const orderBy = query.orderBy ?? [];
  if (after && after.length !== orderBy.length) {
    throw new Error('分页起点必须与排序字段一一对应');
  }
  const visibleValues = after
    ? values.filter(
        (value) =>
          compareByOrdering(value as unknown as Record<string, unknown>, after, orderBy) > 0
      )
    : values;
  return copy(
    query.limit === undefined ? visibleValues : visibleValues.slice(0, query.limit)
  ) as unknown as CoreCollectionMap[C][];
}

function transactionFor(store: CoreStore): CoreTransaction {
  return {
    get<C extends CoreCollection>(collection: C, id: string): Promise<CoreCollectionMap[C] | null> {
      const value = store[collection].get(id);
      return Promise.resolve(value === undefined ? null : (copy(value) as CoreCollectionMap[C]));
    },
    set<C extends CoreCollection>(
      collection: C,
      id: string,
      value: CoreCollectionMap[C]
    ): Promise<void> {
      return Promise.resolve().then(() => {
        store[collection].set(id, copy(value));
      });
    }
  };
}

export class InMemoryCoreRepository implements CoreInventoryRepository {
  private store: CoreStore;
  private revision = 0;

  constructor(seed: CoreSeed = {}) {
    this.store = emptyStore();
    for (const collection of Object.keys(seed) as CoreCollection[]) {
      for (const value of seed[collection] ?? []) {
        this.store[collection].set(value.id, copy(value));
      }
    }
  }

  get<C extends CoreCollection>(collection: C, id: string): Promise<CoreCollectionMap[C] | null> {
    const value = this.store[collection].get(id);
    return Promise.resolve(value === undefined ? null : (copy(value) as CoreCollectionMap[C]));
  }

  list<C extends CoreCollection>(
    collection: C,
    query: CoreListQuery
  ): Promise<CoreCollectionMap[C][]> {
    return Promise.resolve(listFrom(this.store, collection, query));
  }

  async runTransaction<T>(handler: (transaction: CoreTransaction) => Promise<T>): Promise<T> {
    const startRevision = this.revision;
    const working = cloneStore(this.store);
    const result = await handler(transactionFor(working));
    if (startRevision !== this.revision) throw transactionConflict();
    this.store = working;
    this.revision += 1;
    return result;
  }
}
