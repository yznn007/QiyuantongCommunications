import type { CatalogRegistry, Category, Item, ItemInstance, StockMovement } from '../domain/types';

export interface InventoryTransaction {
  listCategories(includeDisabled?: boolean): Promise<Category[]>;
  getCategory(id: string): Promise<Category | null>;
  saveCategory(category: Category): Promise<void>;
  deleteCategory(id: string): Promise<void>;
  getCatalogRegistry(): Promise<CatalogRegistry | null>;
  saveCatalogRegistry(registry: CatalogRegistry): Promise<void>;
  listItems(includeDisabled?: boolean): Promise<Item[]>;
  getItem(id: string): Promise<Item | null>;
  saveItem(item: Item): Promise<void>;
  deleteItem(id: string): Promise<void>;
  listInstances(itemId: string): Promise<ItemInstance[]>;
  getInstance(id: string): Promise<ItemInstance | null>;
  saveInstance(instance: ItemInstance): Promise<void>;
  deleteInstance(id: string): Promise<void>;
  listMovements(itemId: string): Promise<StockMovement[]>;
  getMovement(id: string): Promise<StockMovement | null>;
  saveMovement(movement: StockMovement): Promise<void>;
  deleteMovement(id: string): Promise<void>;
}

export interface InventoryRepository {
  listCategories(includeDisabled?: boolean): Promise<Category[]>;
  getCategory(id: string): Promise<Category | null>;
  saveCategory(category: Category): Promise<void>;

  listItems(includeDisabled?: boolean): Promise<Item[]>;
  getItem(id: string): Promise<Item | null>;
  saveItem(item: Item): Promise<void>;

  listInstances(itemId?: string): Promise<ItemInstance[]>;
  getInstance(id: string): Promise<ItemInstance | null>;
  saveInstance(instance: ItemInstance): Promise<void>;

  findItemByCode(code: string): Promise<Item | null>;
  findInstanceByCode(code: string): Promise<ItemInstance | null>;
  listMovements(itemId: string, limit?: number): Promise<StockMovement[]>;
  listAllMovements(itemId: string): Promise<StockMovement[]>;
  runTransaction<T>(handler: (transaction: InventoryTransaction) => Promise<T>): Promise<T>;
}
