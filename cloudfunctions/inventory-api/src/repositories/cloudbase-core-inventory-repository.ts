import { CLOUD_COLLECTION_NAMES, type CoreCollectionMap } from '../domain/core-types';
import { DomainError } from '../domain/errors';
import type {
  CoreCollection,
  CoreInventoryRepository,
  CoreListQuery,
  CoreTransaction
} from './core-inventory-repository';

type DocumentLike = {
  get(): Promise<{ data: unknown }>;
  set(options: { data: Record<string, unknown> }): Promise<unknown>;
};

type QueryLike = {
  where(condition: unknown): QueryLike;
  orderBy(field: string, direction: 'asc' | 'desc'): QueryLike;
  limit(count: number): QueryLike;
  skip(count: number): QueryLike;
  get(): Promise<{ data: unknown[] }>;
};

type DatabaseCommandLike = {
  eq(value: unknown): unknown;
  gt(value: unknown): unknown;
  lt(value: unknown): unknown;
  in(values: readonly unknown[]): unknown;
  exists(value: boolean): unknown;
  and(...conditions: unknown[]): unknown;
  or(...conditions: unknown[]): unknown;
};

type RootCollectionLike = QueryLike & {
  doc(id: string): DocumentLike;
};

type TransactionCollectionLike = {
  doc(id: string): DocumentLike;
};

type CloudbaseDatabase = {
  command: DatabaseCommandLike;
  RegExp(options: { regexp: string; options?: string }): unknown;
  collection(name: string): RootCollectionLike;
  runTransaction<T>(
    handler: (transaction: { collection(name: string): TransactionCollectionLike }) => Promise<T>,
    retry?: number
  ): Promise<T>;
};

type TransactionOperation = <T>(operation: () => Promise<T>) => Promise<T>;

const PAGE_SIZE = 100;
const TRANSACTION_ATTEMPTS = 3;
const DOCUMENT_NOT_FOUND = /^document\.get:fail document with _id .+ does not exist$/;

function toError(error: unknown, fallbackMessage: string): Error {
  if (error instanceof Error) return error;
  const message = errorText(error).join('; ');
  return new Error(message || fallbackMessage);
}

class HandlerFailure extends Error {
  constructor(readonly original: Error) {
    super('云函数事务处理失败');
    this.name = 'HandlerFailure';
  }
}

class DatabaseFailure extends Error {
  constructor(readonly original: Error) {
    super('CloudBase 数据库访问失败');
    this.name = 'DatabaseFailure';
  }
}

function errorText(error: unknown): string[] {
  if (!error || typeof error !== 'object') return [String(error)];
  const record = error as Record<string, unknown>;
  return [record.message, record.errMsg].filter(
    (value): value is string => typeof value === 'string'
  );
}

function isDocumentNotFound(error: unknown): boolean {
  return errorText(error).some((message) => DOCUMENT_NOT_FOUND.test(message));
}

function isTransactionConflict(error: unknown): boolean {
  if (error && typeof error === 'object') {
    if ((error as Record<string, unknown>).code === 'DATABASE_TRANSACTION_CONFLICT') return true;
  }
  return errorText(error).some((message) =>
    /(?:^|[\s.:])database transaction conflict(?:$|[\s.:])/i.test(message)
  );
}

function fromDocument<T>(value: unknown): T {
  const document = { ...(value as Record<string, unknown>) };
  delete document._id;
  return document as T;
}

async function getDocument<T>(
  database: { collection(name: string): { doc(id: string): DocumentLike } },
  collection: string,
  id: string
): Promise<T | null> {
  try {
    const result = await database.collection(collection).doc(id).get();
    return result.data ? fromDocument<T>(result.data) : null;
  } catch (error) {
    if (isDocumentNotFound(error)) return null;
    throw error;
  }
}

async function setDocument(
  database: { collection(name: string): { doc(id: string): DocumentLike } },
  collection: string,
  id: string,
  value: object
): Promise<void> {
  await database
    .collection(collection)
    .doc(id)
    .set({ data: { ...(value as Record<string, unknown>) } });
}

async function queryDocuments<T>(query: QueryLike, maximum?: number): Promise<T[]> {
  const documents: T[] = [];
  while (maximum === undefined || documents.length < maximum) {
    const count =
      maximum === undefined ? PAGE_SIZE : Math.min(PAGE_SIZE, maximum - documents.length);
    if (count <= 0) break;
    const result = await query.skip(documents.length).limit(count).get();
    documents.push(...result.data.map((document) => fromDocument<T>(document)));
    if (result.data.length < count) break;
  }
  return documents;
}

function physicalName(collection: CoreCollection): string {
  return CLOUD_COLLECTION_NAMES[collection];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function seekCondition(
  command: DatabaseCommandLike,
  orderBy: readonly [string, 'asc' | 'desc'][],
  after: readonly unknown[]
): unknown {
  if (orderBy.length === 0 || orderBy.length !== after.length) {
    throw new DomainError('VALIDATION_FAILED', '分页起点必须与排序字段一一对应');
  }
  const branches = orderBy.map(([field, direction], index) => {
    const prefix = orderBy.slice(0, index).map(([prefixField], prefixIndex) => ({
      [prefixField]: command.eq(after[prefixIndex])
    }));
    const comparison = {
      [field]: direction === 'asc' ? command.gt(after[index]) : command.lt(after[index])
    };
    return prefix.length > 0 ? command.and(...prefix, comparison) : comparison;
  });
  return branches.length === 1 ? branches[0] : command.or(...branches);
}

function buildQueryCondition(database: CloudbaseDatabase, query: CoreListQuery): unknown {
  const conditions: unknown[] = [];
  if (query.where && Object.keys(query.where).length > 0) conditions.push(query.where);
  for (const [field, values] of Object.entries(query.whereIn ?? {})) {
    conditions.push({ [field]: database.command.in(values) });
  }
  for (const field of query.whereMissing ?? []) {
    conditions.push({ [field]: database.command.exists(false) });
  }
  if (query.search?.keyword.trim()) {
    const pattern = database.RegExp({
      regexp: escapeRegExp(query.search.keyword.trim()),
      options: 'i'
    });
    const searchConditions = query.search.fields.map((field) => ({ [field]: pattern }));
    if (searchConditions.length > 0) conditions.push(database.command.or(...searchConditions));
  }
  if (query.after) {
    conditions.push(seekCondition(database.command, query.orderBy ?? [], query.after));
  }
  if (conditions.length === 0) return null;
  return conditions.length === 1 ? conditions[0] : database.command.and(...conditions);
}

function serializeTransactionOperations(): TransactionOperation {
  // CloudBase 事务不支持同时发起多个读写请求；串行化可避免 Promise.all 触发 TransactionBusy。
  let tail = Promise.resolve();
  return <T>(operation: () => Promise<T>): Promise<T> => {
    const result = tail.then(operation);
    tail = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  };
}

export class CloudbaseCoreInventoryRepository implements CoreInventoryRepository {
  constructor(private readonly database: CloudbaseDatabase) {}

  get<C extends CoreCollection>(collection: C, id: string): Promise<CoreCollectionMap[C] | null> {
    return getDocument<CoreCollectionMap[C]>(this.database, physicalName(collection), id);
  }

  async list<C extends CoreCollection>(
    collection: C,
    query: CoreListQuery
  ): Promise<CoreCollectionMap[C][]> {
    let cloudQuery: QueryLike = this.database.collection(physicalName(collection));
    const condition = buildQueryCondition(this.database, query);
    if (condition) cloudQuery = cloudQuery.where(condition);
    for (const [field, direction] of query.orderBy ?? []) {
      cloudQuery = cloudQuery.orderBy(field, direction);
    }
    return queryDocuments<CoreCollectionMap[C]>(cloudQuery, query.limit);
  }

  async runTransaction<T>(handler: (transaction: CoreTransaction) => Promise<T>): Promise<T> {
    for (let attempt = 1; attempt <= TRANSACTION_ATTEMPTS; attempt += 1) {
      try {
        return await this.database.runTransaction(async (database) => {
          const serialize = serializeTransactionOperations();
          try {
            return await handler({
              get: (collection, id) =>
                serialize(async () => {
                  try {
                    return await getDocument(database, physicalName(collection), id);
                  } catch (error) {
                    throw new DatabaseFailure(toError(error, '读取数据库失败'));
                  }
                }),
              set: (collection, id, value) =>
                serialize(async () => {
                  try {
                    await setDocument(database, physicalName(collection), id, value);
                  } catch (error) {
                    throw new DatabaseFailure(toError(error, '写入数据库失败'));
                  }
                })
            });
          } catch (error) {
            if (error instanceof DatabaseFailure) throw error;
            throw new HandlerFailure(toError(error, '事务处理失败'));
          }
        }, 0);
      } catch (error) {
        if (error instanceof HandlerFailure) throw error.original;
        const databaseError =
          error instanceof DatabaseFailure ? error.original : toError(error, '数据库事务失败');
        if (!isTransactionConflict(databaseError)) throw databaseError;
        if (attempt === TRANSACTION_ATTEMPTS) {
          throw new DomainError('STATE_CONFLICT', '数据正在被其他操作更新，请重试');
        }
      }
    }
    throw new DomainError('STATE_CONFLICT', '数据正在被其他操作更新，请重试');
  }
}
