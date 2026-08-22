import { createId, createInternalCode } from '../domain/codes';
import { DomainError } from '../domain/errors';
import type { Category, Item } from '../domain/types';
import {
  asRecord,
  assertVersion,
  booleanValue,
  expectedVersion,
  integer,
  optionalCode,
  optionalString,
  requiredString,
  stringArray,
  trackingMode
} from '../domain/validation';
import type { InventoryRepository } from '../repositories/inventory-repository';
import { serializeCategory, serializeItem } from './serializers';

export class CatalogService {
  constructor(private readonly repository: InventoryRepository) {}

  async listCategories(payload: unknown) {
    const input = asRecord(payload);
    return (await this.repository.listCategories(booleanValue(input.includeDisabled))).map(
      serializeCategory
    );
  }

  async saveCategory(payload: unknown) {
    const input = asRecord(payload);
    const id = optionalString(input.id, 64);
    const now = new Date();
    const current = id ? await this.repository.getCategory(id) : null;
    if (id && !current) throw new DomainError('NOT_FOUND', '分类不存在');
    if (current) assertVersion(current.version, expectedVersion(input.expectedVersion));
    const name = requiredString(input.name, '请输入分类名称', 40);
    const parentId = optionalString(input.parentId, 64) || undefined;
    if (parentId) {
      const parent = await this.repository.getCategory(parentId);
      if (!parent) throw new DomainError('NOT_FOUND', '父分类不存在');
      if (!parent.enabled || parent.parentId || parent.id === current?.id) {
        throw new DomainError('STATE_CONFLICT', '二级分类必须挂到启用的一级分类');
      }
    }
    if (current && Boolean(current.parentId) !== Boolean(parentId)) {
      const [categories, items] = await Promise.all([
        this.repository.listCategories(true),
        this.repository.listItems(true)
      ]);
      if (
        categories.some((category) => category.parentId === current.id) ||
        items.some((item) => item.categoryId === current.id)
      ) {
        throw new DomainError('STATE_CONFLICT', '已有子分类或关联物品，不能变更分类层级');
      }
    }
    const duplicate = (await this.repository.listCategories(true)).find(
      (category) =>
        category.id !== current?.id &&
        category.name.toLocaleLowerCase() === name.toLocaleLowerCase() &&
        (category.parentId ?? '') === (parentId ?? '') &&
        category.enabled
    );
    if (duplicate) throw new DomainError('STATE_CONFLICT', '已存在同名分类');
    const category: Category = {
      id: current?.id ?? createId(),
      name,
      ...(parentId ? { parentId } : {}),
      sortOrder: integer(input.sortOrder ?? 0, '排序值必须是非负整数'),
      enabled: current?.enabled ?? true,
      version: (current?.version ?? 0) + 1,
      createdAt: current?.createdAt ?? now,
      updatedAt: now
    };
    await this.repository.saveCategory(category);
    return serializeCategory(category);
  }

  async toggleCategory(payload: unknown) {
    const input = asRecord(payload);
    const id = requiredString(input.id, '缺少分类 ID', 64);
    const current = await this.repository.getCategory(id);
    if (!current) throw new DomainError('NOT_FOUND', '分类不存在');
    assertVersion(current.version, expectedVersion(input.expectedVersion));
    const enabled = booleanValue(input.enabled, !current.enabled);
    if (enabled) {
      if (current.parentId) {
        const parent = await this.repository.getCategory(current.parentId);
        if (!parent || !parent.enabled) {
          throw new DomainError('STATE_CONFLICT', '父分类未启用，不能恢复二级分类');
        }
      }
      const duplicate = (await this.repository.listCategories(true)).find(
        (category) =>
          category.id !== current.id &&
          category.enabled &&
          category.name.toLocaleLowerCase() === current.name.toLocaleLowerCase() &&
          (category.parentId ?? '') === (current.parentId ?? '')
      );
      if (duplicate) throw new DomainError('STATE_CONFLICT', '已有同名的启用分类');
    }
    const category = {
      ...current,
      enabled,
      version: current.version + 1,
      updatedAt: new Date()
    };
    await this.repository.saveCategory(category);
    return serializeCategory(category);
  }

  async saveItem(payload: unknown) {
    const input = asRecord(payload);
    const id = optionalString(input.id, 64);
    const now = new Date();
    const current = id ? await this.repository.getItem(id) : null;
    if (id && !current) throw new DomainError('NOT_FOUND', '物品不存在');
    if (current) assertVersion(current.version, expectedVersion(input.expectedVersion));
    const categoryId = requiredString(input.categoryId, '请选择分类', 64);
    const category = await this.repository.getCategory(categoryId);
    if (!category) throw new DomainError('NOT_FOUND', '分类不存在');
    if (!category.parentId) throw new DomainError('STATE_CONFLICT', '物品必须关联到二级分类');
    const parent = await this.repository.getCategory(category.parentId);
    if (!parent || !parent.enabled) {
      throw new DomainError('STATE_CONFLICT', '二级分类的父分类未启用');
    }
    if (!category.enabled && current?.categoryId !== categoryId) {
      throw new DomainError('STATE_CONFLICT', '该分类已停用，请选择其他分类');
    }
    const mode = trackingMode(input.trackingMode);
    if (current && current.trackingMode !== mode) {
      const instances = await this.repository.listInstances(current.id);
      if (current.quantity !== 0 || instances.length > 0) {
        throw new DomainError('STATE_CONFLICT', '已有库存记录，不能切换管理模式');
      }
    }
    const barcode = optionalCode(input.barcode);
    if (barcode) {
      const [itemMatch, instanceMatch] = await Promise.all([
        this.repository.findItemByCode(barcode),
        this.repository.findInstanceByCode(barcode)
      ]);
      if ((itemMatch && itemMatch.id !== current?.id) || instanceMatch) {
        throw new DomainError('BARCODE_CONFLICT', '条码已被其他物品使用');
      }
    }
    const item: Item = {
      id: current?.id ?? createId(),
      name: requiredString(input.name, '请输入物品名称', 80),
      categoryId,
      trackingMode: mode,
      unit: requiredString(input.unit, '请输入计量单位', 16),
      internalCode: current?.internalCode ?? createInternalCode('ITEM'),
      ...(barcode ? { barcode } : {}),
      quantity: current?.quantity ?? 0,
      imageFileIds: stringArray(input.imageFileIds),
      note: optionalString(input.note, 500),
      enabled: current?.enabled ?? true,
      version: (current?.version ?? 0) + 1,
      createdAt: current?.createdAt ?? now,
      updatedAt: now
    };
    await this.repository.saveItem(item);
    return serializeItem(item);
  }

  async toggleItem(payload: unknown) {
    const input = asRecord(payload);
    const id = requiredString(input.id, '缺少物品 ID', 64);
    const current = await this.repository.getItem(id);
    if (!current) throw new DomainError('NOT_FOUND', '物品不存在');
    assertVersion(current.version, expectedVersion(input.expectedVersion));
    const item = {
      ...current,
      enabled: booleanValue(input.enabled, !current.enabled),
      version: current.version + 1,
      updatedAt: new Date()
    };
    await this.repository.saveItem(item);
    return serializeItem(item);
  }
}
