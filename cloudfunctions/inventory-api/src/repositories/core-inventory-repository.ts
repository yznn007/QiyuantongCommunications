import type { CoreCollectionMap } from '../domain/core-types';

export type CoreCollection = keyof CoreCollectionMap;

export interface CoreTransaction {
  get<C extends CoreCollection>(collection: C, id: string): Promise<CoreCollectionMap[C] | null>;
  set<C extends CoreCollection>(
    collection: C,
    id: string,
    value: CoreCollectionMap[C]
  ): Promise<void>;
}

export interface CoreListQuery {
  where?: Record<string, unknown>;
  whereIn?: Record<string, readonly unknown[]>;
  whereMissing?: readonly string[];
  search?: { fields: readonly string[]; keyword: string };
  orderBy?: readonly [string, 'asc' | 'desc'][];
  after?: readonly unknown[];
  limit?: number;
}

export interface CoreInventoryRepository {
  get<C extends CoreCollection>(collection: C, id: string): Promise<CoreCollectionMap[C] | null>;
  list<C extends CoreCollection>(
    collection: C,
    query: CoreListQuery
  ): Promise<CoreCollectionMap[C][]>;
  runTransaction<T>(handler: (transaction: CoreTransaction) => Promise<T>): Promise<T>;
}
