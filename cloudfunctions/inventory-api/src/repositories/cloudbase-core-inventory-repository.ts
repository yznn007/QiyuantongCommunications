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
  where(condition: Record<string, unknown>): QueryLike;
  orderBy(field: string, direction: 'asc' | 'desc'): QueryLike;
  limit(count: number): QueryLike;
  skip(count: number): QueryLike;
  get(): Promise<{ data: unknown[] }>;
};

type RootCollectionLike = QueryLike & {
  doc(id: string): DocumentLike;
};

type TransactionCollectionLike = {
  doc(id: string): DocumentLike;
};

type CloudbaseDatabase = {
  collection(name: string): RootCollectionLike;
  runTransaction<T>(
    handler: (transaction: { collection(name: string): TransactionCollectionLike }) => Promise<T>,
    retry?: number
  ): Promise<T>;
};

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
    if (query.where) cloudQuery = cloudQuery.where(query.where);
    for (const [field, direction] of query.orderBy ?? []) {
      cloudQuery = cloudQuery.orderBy(field, direction);
    }
    return queryDocuments<CoreCollectionMap[C]>(cloudQuery, query.limit);
  }

  async runTransaction<T>(handler: (transaction: CoreTransaction) => Promise<T>): Promise<T> {
    for (let attempt = 1; attempt <= TRANSACTION_ATTEMPTS; attempt += 1) {
      try {
        return await this.database.runTransaction(async (database) => {
          try {
            return await handler({
              get: async (collection, id) => {
                try {
                  return await getDocument(database, physicalName(collection), id);
                } catch (error) {
                  throw new DatabaseFailure(toError(error, '读取数据库失败'));
                }
              },
              set: async (collection, id, value) => {
                try {
                  await setDocument(database, physicalName(collection), id, value);
                } catch (error) {
                  throw new DatabaseFailure(toError(error, '写入数据库失败'));
                }
              }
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
