import type { InventoryRepository, InventoryTransaction } from './inventory-repository';
import type { Category, Item, ItemInstance, StockMovement } from '../domain/types';

type DatabaseLike = {
  collection(name: string): CollectionLike;
  runTransaction<T>(handler: (transaction: DatabaseLike) => Promise<T>): Promise<T>;
};

type CollectionLike = {
  doc(id: string): DocumentLike;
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
};

const COLLECTIONS = {
  categories: 'categories',
  items: 'items',
  instances: 'item_instances',
  movements: 'stock_movements'
} as const;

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
  database: DatabaseLike,
  collection: string,
  id: string
): Promise<T | null> {
  try {
    const result = await database.collection(collection).doc(id).get();
    if (!result.data) return null;
    return fromDocument<T>(result.data);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('not exist') || message.includes('not found') || message.includes('-1'))
      return null;
    throw error;
  }
}

async function saveDocument(
  database: DatabaseLike,
  collection: string,
  id: string,
  value: object
): Promise<void> {
  await database
    .collection(collection)
    .doc(id)
    .set({ data: toDocument(value) });
}

async function queryDocuments<T>(query: QueryLike, maxItems = 1000): Promise<T[]> {
  const documents: T[] = [];
  while (documents.length < maxItems) {
    const pageSize = Math.min(100, maxItems - documents.length);
    const result = await query.skip(documents.length).limit(pageSize).get();
    documents.push(...result.data.map((value) => fromDocument<T>(value)));
    if (result.data.length < pageSize) break;
  }
  return documents;
}

export class CloudbaseInventoryRepository implements InventoryRepository {
  constructor(private readonly database: DatabaseLike) {}

  listCategories(includeDisabled = false): Promise<Category[]> {
    const collection = this.database.collection(COLLECTIONS.categories);
    const query = includeDisabled ? collection : collection.where({ enabled: true });
    return queryDocuments<Category>(query.orderBy('sortOrder', 'asc'));
  }

  getCategory(id: string): Promise<Category | null> {
    return getDocument<Category>(this.database, COLLECTIONS.categories, id);
  }

  saveCategory(category: Category): Promise<void> {
    return saveDocument(this.database, COLLECTIONS.categories, category.id, category);
  }

  listItems(includeDisabled = false): Promise<Item[]> {
    const collection = this.database.collection(COLLECTIONS.items);
    const query = includeDisabled ? collection : collection.where({ enabled: true });
    return queryDocuments<Item>(query.orderBy('updatedAt', 'desc'));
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
    return queryDocuments<ItemInstance>(query.orderBy('updatedAt', 'desc'));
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
        .orderBy('occurredAt', 'desc'),
      limit
    );
  }

  runTransaction<T>(handler: (transaction: InventoryTransaction) => Promise<T>): Promise<T> {
    return this.database.runTransaction(async (database) =>
      handler({
        getItem: (id) => getDocument<Item>(database, COLLECTIONS.items, id),
        saveItem: (item) => saveDocument(database, COLLECTIONS.items, item.id, item),
        getInstance: (id) => getDocument<ItemInstance>(database, COLLECTIONS.instances, id),
        saveInstance: (instance) =>
          saveDocument(database, COLLECTIONS.instances, instance.id, instance),
        getMovement: (id) => getDocument<StockMovement>(database, COLLECTIONS.movements, id),
        saveMovement: (movement) =>
          saveDocument(database, COLLECTIONS.movements, movement.id, movement)
      })
    );
  }
}
