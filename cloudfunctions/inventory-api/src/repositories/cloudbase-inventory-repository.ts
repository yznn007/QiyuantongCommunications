import type { InventoryRepository, InventoryTransaction } from './inventory-repository';
import type { CatalogRegistry, Category, Item, ItemInstance, StockMovement } from '../domain/types';
import { DomainError } from '../domain/errors';

type DatabaseLike = {
  collection(name: string): CollectionLike;
  runTransaction<T>(
    handler: (transaction: DocumentDatabaseLike) => Promise<T>,
    retry?: number
  ): Promise<T>;
};

type DocumentDatabaseLike = {
  collection(name: string): CollectionLike;
};

type DocumentCollectionLike = {
  doc(id: string): DocumentLike;
};

type CollectionLike = DocumentCollectionLike & {
  where(condition: Record<string, unknown>): QueryLike;
  orderBy(field: string, direction: 'asc' | 'desc'): QueryLike;
  limit(count: number): QueryLike;
  skip(count: number): QueryLike;
  get(): Promise<{ data: unknown[] }>;
};

type QueryLike = CollectionLike;

type DocumentLike = {
  get(): Promise<{ data: unknown }>;
  set(options: { data: Record<string, unknown> }): Promise<unknown>;
  remove(): Promise<unknown>;
};

const COLLECTIONS = {
  categories: 'categories',
  items: 'items',
  instances: 'item_instances',
  movements: 'stock_movements',
  systemState: 'system_state'
} as const;

const CATALOG_REGISTRY_ID = 'catalog_registry';
const TRANSACTION_ATTEMPTS = 3;
const DOCUMENT_NOT_FOUND = /^document\.get:fail document with _id .+ does not exist$/;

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
    const code = (error as Record<string, unknown>).code;
    if (code === 'DATABASE_TRANSACTION_CONFLICT') return true;
  }
  // wx-server-sdk 4.0.2 会丢掉事务冲突的 code，但保留服务端 message。
  return errorText(error).some((message) =>
    /(?:^|[\s.:])database transaction conflict(?:$|[\s.:])/i.test(message)
  );
}

function fromDocument<T>(value: unknown): T {
  const record = value as Record<string, unknown>;
  const document = { ...record };
  delete document._id;
  return document as T;
}

function toDocument(value: object): Record<string, unknown> {
  return { ...(value as Record<string, unknown>) };
}

async function getDocument<T>(
  database: DocumentDatabaseLike,
  collection: string,
  id: string
): Promise<T | null> {
  try {
    const result = await database.collection(collection).doc(id).get();
    if (!result.data) return null;
    return fromDocument<T>(result.data);
  } catch (error) {
    if (isDocumentNotFound(error)) return null;
    throw error;
  }
}

async function saveDocument(
  database: DocumentDatabaseLike,
  collection: string,
  id: string,
  value: object
): Promise<void> {
  await database
    .collection(collection)
    .doc(id)
    .set({ data: toDocument(value) });
}

async function deleteDocument(
  database: DocumentDatabaseLike,
  collection: string,
  id: string
): Promise<void> {
  await database.collection(collection).doc(id).remove();
}

async function queryDocuments<T>(query: QueryLike, maxItems?: number): Promise<T[]> {
  const documents: T[] = [];
  while (maxItems === undefined || documents.length < maxItems) {
    const pageSize = maxItems === undefined ? 100 : Math.min(100, maxItems - documents.length);
    if (pageSize <= 0) break;
    const result = await query.skip(documents.length).limit(pageSize).get();
    documents.push(...result.data.map((value) => fromDocument<T>(value)));
    if (result.data.length < pageSize) break;
  }
  return documents;
}

function listCategoriesFrom(
  database: DocumentDatabaseLike,
  includeDisabled: boolean
): Promise<Category[]> {
  const collection = database.collection(COLLECTIONS.categories);
  const query = includeDisabled ? collection : collection.where({ enabled: true });
  return queryDocuments<Category>(query.orderBy('sortOrder', 'asc').orderBy('id', 'asc'));
}

function listItemsFrom(database: DocumentDatabaseLike, includeDisabled: boolean): Promise<Item[]> {
  const collection = database.collection(COLLECTIONS.items);
  const query = includeDisabled ? collection : collection.where({ enabled: true });
  return queryDocuments<Item>(query.orderBy('updatedAt', 'desc').orderBy('id', 'asc'));
}

export class CloudbaseInventoryRepository implements InventoryRepository {
  constructor(private readonly database: DatabaseLike) {}

  listCategories(includeDisabled = false): Promise<Category[]> {
    return listCategoriesFrom(this.database, includeDisabled);
  }

  getCategory(id: string): Promise<Category | null> {
    return getDocument<Category>(this.database, COLLECTIONS.categories, id);
  }

  saveCategory(category: Category): Promise<void> {
    return saveDocument(this.database, COLLECTIONS.categories, category.id, category);
  }

  listItems(includeDisabled = false): Promise<Item[]> {
    return listItemsFrom(this.database, includeDisabled);
  }

  getItem(id: string): Promise<Item | null> {
    return getDocument<Item>(this.database, COLLECTIONS.items, id);
  }

  saveItem(item: Item): Promise<void> {
    return saveDocument(this.database, COLLECTIONS.items, item.id, item);
  }

  listInstances(itemId?: string): Promise<ItemInstance[]> {
    const collection = this.database.collection(COLLECTIONS.instances);
    const query = itemId ? collection.where({ itemId }) : collection;
    return queryDocuments<ItemInstance>(query.orderBy('updatedAt', 'desc').orderBy('id', 'asc'));
  }

  getInstance(id: string): Promise<ItemInstance | null> {
    return getDocument<ItemInstance>(this.database, COLLECTIONS.instances, id);
  }

  saveInstance(instance: ItemInstance): Promise<void> {
    return saveDocument(this.database, COLLECTIONS.instances, instance.id, instance);
  }

  async findItemByCode(code: string): Promise<Item | null> {
    const [internal, external] = await Promise.all([
      queryDocuments<Item>(
        this.database.collection(COLLECTIONS.items).where({ internalCode: code }),
        1
      ),
      queryDocuments<Item>(this.database.collection(COLLECTIONS.items).where({ barcode: code }), 1)
    ]);
    return internal[0] ?? external[0] ?? null;
  }

  async findInstanceByCode(code: string): Promise<ItemInstance | null> {
    const [internal, external] = await Promise.all([
      queryDocuments<ItemInstance>(
        this.database.collection(COLLECTIONS.instances).where({ internalCode: code }),
        1
      ),
      queryDocuments<ItemInstance>(
        this.database.collection(COLLECTIONS.instances).where({ externalBarcode: code }),
        1
      )
    ]);
    return internal[0] ?? external[0] ?? null;
  }

  listMovements(itemId: string, limit = 30): Promise<StockMovement[]> {
    return queryDocuments<StockMovement>(
      this.database
        .collection(COLLECTIONS.movements)
        .where({ itemId })
        .orderBy('occurredAt', 'desc')
        .orderBy('id', 'asc'),
      limit
    );
  }

  listAllMovements(itemId: string): Promise<StockMovement[]> {
    return queryDocuments<StockMovement>(
      this.database
        .collection(COLLECTIONS.movements)
        .where({ itemId })
        .orderBy('occurredAt', 'desc')
        .orderBy('id', 'asc')
    );
  }

  async runTransaction<T>(handler: (transaction: InventoryTransaction) => Promise<T>): Promise<T> {
    for (let attempt = 1; attempt <= TRANSACTION_ATTEMPTS; attempt += 1) {
      try {
        return await this.database.runTransaction(
          async (database) =>
            handler({
              listCategories: (includeDisabled = false) =>
                listCategoriesFrom(database, includeDisabled),
              getCategory: (id) => getDocument<Category>(database, COLLECTIONS.categories, id),
              saveCategory: (category) =>
                saveDocument(database, COLLECTIONS.categories, category.id, category),
              deleteCategory: (id) => deleteDocument(database, COLLECTIONS.categories, id),
              getCatalogRegistry: () =>
                getDocument<CatalogRegistry>(
                  database,
                  COLLECTIONS.systemState,
                  CATALOG_REGISTRY_ID
                ),
              saveCatalogRegistry: (registry) =>
                saveDocument(database, COLLECTIONS.systemState, CATALOG_REGISTRY_ID, registry),
              listItems: (includeDisabled = false) => listItemsFrom(database, includeDisabled),
              getItem: (id) => getDocument<Item>(database, COLLECTIONS.items, id),
              saveItem: (item) => saveDocument(database, COLLECTIONS.items, item.id, item),
              deleteItem: (id) => deleteDocument(database, COLLECTIONS.items, id),
              listInstances: (itemId) =>
                queryDocuments<ItemInstance>(
                  database.collection(COLLECTIONS.instances).where({ itemId })
                ),
              getInstance: (id) => getDocument<ItemInstance>(database, COLLECTIONS.instances, id),
              saveInstance: (instance) =>
                saveDocument(database, COLLECTIONS.instances, instance.id, instance),
              deleteInstance: (id) => deleteDocument(database, COLLECTIONS.instances, id),
              listMovements: (itemId) =>
                queryDocuments<StockMovement>(
                  database.collection(COLLECTIONS.movements).where({ itemId })
                ),
              getMovement: (id) => getDocument<StockMovement>(database, COLLECTIONS.movements, id),
              saveMovement: (movement) =>
                saveDocument(database, COLLECTIONS.movements, movement.id, movement),
              deleteMovement: (id) => deleteDocument(database, COLLECTIONS.movements, id)
            }),
          0 // 统一由外层控制整笔事务的三次重放预算。
        );
      } catch (error) {
        if (!isTransactionConflict(error)) throw error;
        if (attempt === TRANSACTION_ATTEMPTS) {
          throw new DomainError('STATE_CONFLICT', '数据正在被其他操作更新，请重试');
        }
      }
    }
    throw new DomainError('STATE_CONFLICT', '数据正在被其他操作更新，请重试');
  }
}
