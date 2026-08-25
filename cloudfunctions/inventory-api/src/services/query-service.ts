import { isChildCategory, isRootCategory } from '../domain/category-level';
import { normalizeCode } from '../domain/codes';
import { DomainError } from '../domain/errors';
import { asRecord, booleanValue, optionalString, requiredString } from '../domain/validation';
import type { InventoryRepository } from '../repositories/inventory-repository';
import { serializeItem, serializeMovement } from './serializers';

export class QueryService {
  constructor(private readonly repository: InventoryRepository) {}

  async listItems(payload: unknown) {
    const input = asRecord(payload);
    const keyword = optionalString(input.keyword, 100).toUpperCase();
    const categoryId = optionalString(input.categoryId, 64);
    const includeDisabled = booleanValue(input.includeDisabled);
    const [items, categories] = await Promise.all([
      this.repository.listItems(includeDisabled),
      this.repository.listCategories(true)
    ]);
    const categoryNames = new Map(categories.map((category) => [category.id, category.name]));
    const categoryById = new Map(categories.map((category) => [category.id, category]));
    const childIds = new Set(
      categories
        .filter((category) => isChildCategory(category) && category.parentId === categoryId)
        .map((category) => category.id)
    );
    return items
      .filter(
        (item) => !categoryId || item.categoryId === categoryId || childIds.has(item.categoryId)
      )
      .filter((item) => {
        if (includeDisabled) return true;
        const category = categoryById.get(item.categoryId);
        return (
          category?.enabled === true &&
          (isRootCategory(category) ||
            !category.parentId ||
            categoryById.get(category.parentId)?.enabled === true)
        );
      })
      .filter((item) => {
        if (!keyword) return true;
        return [item.name, item.internalCode, item.barcode ?? ''].some((value) =>
          value.toUpperCase().includes(keyword)
        );
      })
      .map((item) => serializeItem(item, categoryNames.get(item.categoryId)));
  }

  async getItemDetail(payload: unknown) {
    const input = asRecord(payload);
    const itemId = optionalString(input.id, 64);
    if (!itemId) throw new DomainError('VALIDATION_FAILED', '缺少物品 ID');
    const item = await this.repository.getItem(itemId);
    if (!item) throw new DomainError('NOT_FOUND', '物品不存在');
    const [category, movements] = await Promise.all([
      this.repository.getCategory(item.categoryId),
      this.repository.listMovements(item.id, 50)
    ]);
    return {
      item: serializeItem(item, category?.name),
      movements: movements.map(serializeMovement)
    };
  }

  async resolveScan(payload: unknown) {
    const input = asRecord(payload);
    const raw = requiredString(input.code, '未识别到有效条码', 256);
    const code = normalizeCode(raw);
    const item = await this.repository.findItemByCode(code);
    if (item) return { kind: 'item' as const, id: item.id };
    throw new DomainError('NOT_FOUND', '未找到对应物品');
  }

  async getDashboard() {
    const items = await this.repository.listItems();
    return {
      itemTypes: items.length,
      quantityTotal: items.reduce((sum, item) => sum + item.quantity, 0),
      stockedItemTypes: items.filter((item) => item.quantity > 0).length
    };
  }
}
