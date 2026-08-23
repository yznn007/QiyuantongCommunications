import { isChildCategory, isRootCategory } from '../domain/category-level';
import { normalizeCode, parseInternalQr } from '../domain/codes';
import { DomainError } from '../domain/errors';
import { asRecord, booleanValue, optionalString, requiredString } from '../domain/validation';
import type { InventoryRepository } from '../repositories/inventory-repository';
import { serializeInstance, serializeItem, serializeMovement } from './serializers';

export class QueryService {
  constructor(private readonly repository: InventoryRepository) {}

  async listItems(payload: unknown) {
    const input = asRecord(payload);
    const keyword = optionalString(input.keyword, 100).toUpperCase();
    const categoryId = optionalString(input.categoryId, 64);
    const includeDisabled = booleanValue(input.includeDisabled);
    const [items, categories, instances] = await Promise.all([
      this.repository.listItems(includeDisabled),
      this.repository.listCategories(true),
      this.repository.listInstances()
    ]);
    const categoryNames = new Map(categories.map((category) => [category.id, category.name]));
    const categoryById = new Map(categories.map((category) => [category.id, category]));
    const childIds = new Set(
      categories
        .filter((category) => isChildCategory(category) && category.parentId === categoryId)
        .map((category) => category.id)
    );
    const instanceCount = new Map<string, number>();
    for (const instance of instances) {
      if (instance.status === 'in_stock')
        instanceCount.set(instance.itemId, (instanceCount.get(instance.itemId) ?? 0) + 1);
    }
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
      .map((item) =>
        serializeItem(item, categoryNames.get(item.categoryId), instanceCount.get(item.id) ?? 0)
      );
  }

  async getItemDetail(payload: unknown) {
    const input = asRecord(payload);
    let itemId = optionalString(input.id, 64);
    if (!itemId && input.instanceId) {
      const instance = await this.repository.getInstance(
        requiredString(input.instanceId, '设备 ID 无效', 64)
      );
      if (!instance) throw new DomainError('NOT_FOUND', '设备不存在');
      itemId = instance.itemId;
    }
    if (!itemId) throw new DomainError('VALIDATION_FAILED', '缺少物品 ID');
    const item = await this.repository.getItem(itemId);
    if (!item) throw new DomainError('NOT_FOUND', '物品不存在');
    const [category, instances, movements] = await Promise.all([
      this.repository.getCategory(item.categoryId),
      this.repository.listInstances(item.id),
      this.repository.listMovements(item.id, 50)
    ]);
    const inStockCount = instances.filter((instance) => instance.status === 'in_stock').length;
    return {
      item: serializeItem(item, category?.name, inStockCount),
      instances: instances.map(serializeInstance),
      movements: movements.map(serializeMovement)
    };
  }

  async resolveScan(payload: unknown) {
    const input = asRecord(payload);
    const raw = requiredString(input.code, '未识别到有效条码', 256);
    const internal = parseInternalQr(raw);
    if (internal?.kind === 'item') {
      if (!(await this.repository.getItem(internal.id)))
        throw new DomainError('NOT_FOUND', '未找到对应物品');
      return internal;
    }
    if (internal?.kind === 'instance') {
      const instance = await this.repository.getInstance(internal.id);
      if (!instance) throw new DomainError('NOT_FOUND', '未找到对应设备');
      return { ...internal, itemId: instance.itemId };
    }
    const code = normalizeCode(raw);
    const instance = await this.repository.findInstanceByCode(code);
    if (instance) return { kind: 'instance' as const, id: instance.id, itemId: instance.itemId };
    const item = await this.repository.findItemByCode(code);
    if (item) return { kind: 'item' as const, id: item.id };
    throw new DomainError('NOT_FOUND', '未找到对应物品或设备');
  }

  async getDashboard() {
    const [items, instances] = await Promise.all([
      this.repository.listItems(),
      this.repository.listInstances()
    ]);
    return {
      itemTypes: items.length,
      quantityTotal: items
        .filter((item) => item.trackingMode === 'quantity')
        .reduce((sum, item) => sum + item.quantity, 0),
      devicesInStock: instances.filter((instance) => instance.status === 'in_stock').length
    };
  }
}
