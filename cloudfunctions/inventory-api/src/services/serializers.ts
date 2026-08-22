import type { Category, Item, ItemInstance, StockMovement } from '../domain/types';

export function serializeDate(value: Date): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function serializeCategory(category: Category) {
  return {
    ...category,
    createdAt: serializeDate(category.createdAt),
    updatedAt: serializeDate(category.updatedAt)
  };
}

export function serializeItem(item: Item, categoryName?: string, inStockCount = 0) {
  return {
    ...item,
    ...(categoryName ? { categoryName } : {}),
    inStockCount,
    createdAt: serializeDate(item.createdAt),
    updatedAt: serializeDate(item.updatedAt)
  };
}

export function serializeInstance(instance: ItemInstance) {
  return {
    ...instance,
    createdAt: serializeDate(instance.createdAt),
    updatedAt: serializeDate(instance.updatedAt)
  };
}

export function serializeMovement(movement: StockMovement) {
  return { ...movement, occurredAt: serializeDate(movement.occurredAt) };
}
