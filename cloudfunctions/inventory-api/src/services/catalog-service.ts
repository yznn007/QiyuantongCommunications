import { createHash } from 'node:crypto';
import { categoryLevel, isChildCategory, isRootCategory } from '../domain/category-level';
import { createId, createInternalCode } from '../domain/codes';
import { DomainError } from '../domain/errors';
import type { CatalogRegistry, Category, Item } from '../domain/types';
import {
  asRecord,
  assertVersion,
  booleanValue,
  expectedVersion,
  itemIconName,
  integer,
  optionalCode,
  optionalString,
  requiredString,
  stringArray,
  trackingMode
} from '../domain/validation';
import type {
  InventoryRepository,
  InventoryTransaction
} from '../repositories/inventory-repository';
import { serializeCategory, serializeItem } from './serializers';

export const MAX_ASSOCIATED_DELETE_DOCUMENTS = 98;

function categoryClaimKey(level: 1 | 2, parentId: string | undefined, name: string): string {
  return createHash('sha256')
    .update(level === 1 ? 'root:' : `child:${parentId ?? 'unassigned'}`)
    .update('\0')
    .update(name.trim().toLowerCase())
    .digest('hex');
}

interface CategoryClaimState {
  activeCategoryClaims: Record<string, string>;
  conflictingCategoryClaims: Record<string, string[]>;
}

function categoryClaimState(registry: CatalogRegistry): CategoryClaimState {
  return {
    activeCategoryClaims: { ...registry.activeCategoryClaims },
    conflictingCategoryClaims: Object.fromEntries(
      Object.entries(registry.conflictingCategoryClaims ?? {}).map(([key, owners]) => [
        key,
        [...owners]
      ])
    )
  };
}

function categoryClaimOwners(state: CategoryClaimState, claimKey: string): string[] {
  const conflicts = state.conflictingCategoryClaims[claimKey];
  if (conflicts) return [...conflicts];
  const owner = state.activeCategoryClaims[claimKey];
  return owner ? [owner] : [];
}

function setCategoryClaimOwners(
  state: CategoryClaimState,
  claimKey: string,
  owners: string[]
): CategoryClaimState {
  const activeCategoryClaims = Object.fromEntries(
    Object.entries(state.activeCategoryClaims).filter(([key]) => key !== claimKey)
  );
  const conflictingCategoryClaims = Object.fromEntries(
    Object.entries(state.conflictingCategoryClaims).filter(([key]) => key !== claimKey)
  );
  const uniqueOwners = [...new Set(owners)].sort();
  if (uniqueOwners.length === 1) activeCategoryClaims[claimKey] = uniqueOwners[0] ?? '';
  if (uniqueOwners.length > 1) conflictingCategoryClaims[claimKey] = uniqueOwners;
  return { activeCategoryClaims, conflictingCategoryClaims };
}

function releaseCategoryClaim(
  state: CategoryClaimState,
  claimKey: string,
  categoryId: string
): CategoryClaimState {
  return setCategoryClaimOwners(
    state,
    claimKey,
    categoryClaimOwners(state, claimKey).filter((owner) => owner !== categoryId)
  );
}

function reserveCategoryClaim(
  state: CategoryClaimState,
  claimKey: string,
  categoryId: string
): CategoryClaimState {
  return setCategoryClaimOwners(state, claimKey, [
    ...categoryClaimOwners(state, claimKey),
    categoryId
  ]);
}

function initializeCatalogRegistry(categories: Category[], now: Date): CatalogRegistry {
  let state: CategoryClaimState = {
    activeCategoryClaims: {},
    conflictingCategoryClaims: {}
  };
  for (const category of categories) {
    if (!category.enabled) continue;
    const key = categoryClaimKey(categoryLevel(category), category.parentId, category.name);
    state = reserveCategoryClaim(state, key, category.id);
  }
  return { ...state, version: 0, updatedAt: now };
}

async function loadCatalogRegistry(
  transaction: InventoryTransaction,
  initialCategories: Category[],
  now: Date
): Promise<CatalogRegistry> {
  return (
    (await transaction.getCatalogRegistry()) ?? initializeCatalogRegistry(initialCategories, now)
  );
}

interface CategoryVersionInput {
  id: string;
  expectedVersion: number;
}

function categoryVersionInputs(value: unknown): CategoryVersionInput[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 50) {
    throw new DomainError('VALIDATION_FAILED', '请选择 1 至 50 个二级分类');
  }
  const result = value.map((entry) => {
    const input = asRecord(entry);
    const version = expectedVersion(input.expectedVersion);
    if (version === undefined) throw new DomainError('VALIDATION_FAILED', '数据版本无效');
    return {
      id: requiredString(input.id, '缺少分类 ID', 64),
      expectedVersion: version
    };
  });
  if (new Set(result.map((entry) => entry.id)).size !== result.length) {
    throw new DomainError('VALIDATION_FAILED', '分类不能重复选择');
  }
  return result;
}

export class CatalogService {
  constructor(private readonly repository: InventoryRepository) {}

  async listCategories(payload: unknown) {
    const input = asRecord(payload);
    const includeDisabled = booleanValue(input.includeDisabled);
    const categories = await this.repository.listCategories(true);
    const categoryById = new Map(categories.map((category) => [category.id, category]));
    return categories
      .filter((category) => {
        if (includeDisabled) return true;
        if (!category.enabled) return false;
        if (isRootCategory(category) || !category.parentId) return true;
        const parent = categoryById.get(category.parentId);
        return parent?.enabled === true && isRootCategory(parent);
      })
      .map(serializeCategory);
  }

  async saveCategory(payload: unknown) {
    const input = asRecord(payload);
    const requestedId = optionalString(input.id, 64);
    const id = requestedId || createId();
    const name = requiredString(input.name, '请输入分类名称', 40);
    const parentId = optionalString(input.parentId, 64) || undefined;
    const requestedLevel = input.level === 2 || parentId ? 2 : 1;
    const sortOrder = integer(input.sortOrder ?? 0, '排序值必须是非负整数');
    const requiredVersion = expectedVersion(input.expectedVersion);
    const initialCategories = await this.repository.listCategories(true);

    return this.repository.runTransaction(async (transaction) => {
      const now = new Date();
      const [registry, current, parent] = await Promise.all([
        loadCatalogRegistry(transaction, initialCategories, now),
        requestedId ? transaction.getCategory(requestedId) : Promise.resolve(null),
        parentId ? transaction.getCategory(parentId) : Promise.resolve(null)
      ]);
      if (requestedId && !current) throw new DomainError('NOT_FOUND', '分类不存在');
      if (current) assertVersion(current.version, requiredVersion);
      if (parentId && !parent) throw new DomainError('NOT_FOUND', '父分类不存在');
      if (parentId && (!parent?.enabled || !isRootCategory(parent) || parent.id === current?.id)) {
        throw new DomainError('STATE_CONFLICT', '二级分类必须挂到启用的一级分类');
      }
      if (requestedLevel === 1 && parentId) {
        throw new DomainError('VALIDATION_FAILED', '一级分类不能设置父分类');
      }
      if (current && categoryLevel(current) !== requestedLevel) {
        throw new DomainError('STATE_CONFLICT', '现有分类不能变更一级或二级层级');
      }

      let claims = categoryClaimState(registry);
      const nextClaimKey = categoryClaimKey(requestedLevel, parentId, name);
      if (current?.enabled) {
        const currentClaimKey = categoryClaimKey(
          categoryLevel(current),
          current.parentId,
          current.name
        );
        claims = releaseCategoryClaim(claims, currentClaimKey, current.id);
      }
      const enabled = current?.enabled ?? true;
      const claimOwners = categoryClaimOwners(claims, nextClaimKey);
      if (enabled && claimOwners.some((owner) => owner !== id)) {
        throw new DomainError('STATE_CONFLICT', '已存在同名分类');
      }
      if (enabled) claims = reserveCategoryClaim(claims, nextClaimKey, id);

      const category: Category = {
        id,
        name,
        level: requestedLevel,
        ...(parentId ? { parentId } : {}),
        sortOrder,
        enabled,
        version: (current?.version ?? 0) + 1,
        createdAt: current?.createdAt ?? now,
        updatedAt: now
      };
      await transaction.saveCategory(category);
      await transaction.saveCatalogRegistry({
        ...claims,
        version: registry.version + 1,
        updatedAt: now
      });
      return serializeCategory(category);
    });
  }

  async toggleCategory(payload: unknown) {
    const input = asRecord(payload);
    const id = requiredString(input.id, '缺少分类 ID', 64);
    const requiredVersion = expectedVersion(input.expectedVersion);
    const requestedEnabled = typeof input.enabled === 'boolean' ? input.enabled : undefined;
    const initialCategories = await this.repository.listCategories(true);

    return this.repository.runTransaction(async (transaction) => {
      const now = new Date();
      const [registry, current] = await Promise.all([
        loadCatalogRegistry(transaction, initialCategories, now),
        transaction.getCategory(id)
      ]);
      if (!current) throw new DomainError('NOT_FOUND', '分类不存在');
      assertVersion(current.version, requiredVersion);
      const enabled = requestedEnabled ?? !current.enabled;
      if (enabled && isChildCategory(current) && current.parentId) {
        const parent = await transaction.getCategory(current.parentId);
        if (!parent?.enabled || !isRootCategory(parent)) {
          throw new DomainError('STATE_CONFLICT', '父分类未启用，不能恢复二级分类');
        }
      }

      let claims = categoryClaimState(registry);
      const claimKey = categoryClaimKey(categoryLevel(current), current.parentId, current.name);
      if (enabled) {
        claims = releaseCategoryClaim(claims, claimKey, current.id);
        if (categoryClaimOwners(claims, claimKey).length > 0) {
          throw new DomainError('STATE_CONFLICT', '已有同名的启用分类');
        }
        claims = reserveCategoryClaim(claims, claimKey, current.id);
      } else {
        claims = releaseCategoryClaim(claims, claimKey, current.id);
      }

      const category = {
        ...current,
        enabled,
        version: current.version + 1,
        updatedAt: now
      };
      await transaction.saveCategory(category);
      await transaction.saveCatalogRegistry({
        ...claims,
        version: registry.version + 1,
        updatedAt: now
      });
      return serializeCategory(category);
    });
  }

  async deleteCategory(payload: unknown) {
    const input = asRecord(payload);
    const id = requiredString(input.id, '缺少分类 ID', 64);
    const requiredVersion = expectedVersion(input.expectedVersion);
    const initialCategories = await this.repository.listCategories(true);

    return this.repository.runTransaction(async (transaction) => {
      const now = new Date();
      const [registry, current, categories, items] = await Promise.all([
        loadCatalogRegistry(transaction, initialCategories, now),
        transaction.getCategory(id),
        transaction.listCategories(true),
        transaction.listItems(true)
      ]);
      if (!current) throw new DomainError('NOT_FOUND', '分类不存在');
      assertVersion(current.version, requiredVersion);
      if (
        isRootCategory(current) &&
        categories.some((category) => category.parentId === current.id)
      ) {
        throw new DomainError('STATE_CONFLICT', '请先处理该一级分类下的二级分类');
      }
      if (isChildCategory(current) && items.some((item) => item.categoryId === current.id)) {
        throw new DomainError('STATE_CONFLICT', '请先处理该二级分类下的物品');
      }

      const claims = current.enabled
        ? releaseCategoryClaim(
            categoryClaimState(registry),
            categoryClaimKey(categoryLevel(current), current.parentId, current.name),
            current.id
          )
        : categoryClaimState(registry);
      await transaction.deleteCategory(current.id);
      await transaction.saveCatalogRegistry({
        ...claims,
        version: registry.version + 1,
        updatedAt: now
      });
      return { id: current.id };
    });
  }

  async reparentCategories(payload: unknown) {
    const input = asRecord(payload);
    const requested = categoryVersionInputs(input.categories);
    const parentId = optionalString(input.parentId, 64) || undefined;
    if (input.level !== 2) {
      throw new DomainError('VALIDATION_FAILED', '批量调整仅支持二级分类');
    }
    const initialCategories = await this.repository.listCategories(true);

    return this.repository.runTransaction(async (transaction) => {
      const now = new Date();
      const registry = await loadCatalogRegistry(transaction, initialCategories, now);
      const target = parentId ? await transaction.getCategory(parentId) : null;
      const selected = await Promise.all(
        requested.map((entry) => transaction.getCategory(entry.id))
      );
      if (selected.some((category) => !category)) {
        throw new DomainError('NOT_FOUND', '所选分类不存在');
      }
      const categories = selected as Category[];
      categories.forEach((category, index) => {
        assertVersion(category.version, requested[index]?.expectedVersion);
        if (!category.enabled || !isChildCategory(category)) {
          throw new DomainError('STATE_CONFLICT', '只能调整启用的二级分类');
        }
      });
      const sourceParentIds = new Set(categories.map((category) => category.parentId));
      if (sourceParentIds.size !== 1) {
        throw new DomainError('STATE_CONFLICT', '所选二级分类必须来自同一个一级分类');
      }
      const sourceParentId = categories[0]?.parentId;
      if (parentId) {
        if (!target?.enabled || !isRootCategory(target)) {
          throw new DomainError('STATE_CONFLICT', '目标必须是启用的一级分类');
        }
        if (parentId === sourceParentId) {
          throw new DomainError('STATE_CONFLICT', '分类已经位于该一级分类下');
        }
      }

      let claims = categoryClaimState(registry);
      for (const category of categories) {
        claims = releaseCategoryClaim(
          claims,
          categoryClaimKey(2, category.parentId, category.name),
          category.id
        );
      }
      for (const category of categories) {
        const nextKey = categoryClaimKey(2, parentId, category.name);
        if (categoryClaimOwners(claims, nextKey).length > 0) {
          throw new DomainError('STATE_CONFLICT', '目标层级已存在同名分类');
        }
        claims = reserveCategoryClaim(claims, nextKey, category.id);
      }

      const updated = categories.map<Category>((category) => ({
        id: category.id,
        name: category.name,
        level: 2,
        ...(parentId ? { parentId } : {}),
        sortOrder: category.sortOrder,
        enabled: category.enabled,
        version: category.version + 1,
        createdAt: category.createdAt,
        updatedAt: now
      }));
      for (const category of updated) await transaction.saveCategory(category);
      await transaction.saveCatalogRegistry({
        ...claims,
        version: registry.version + 1,
        updatedAt: now
      });
      return updated.map(serializeCategory);
    });
  }

  async deleteCategories(payload: unknown) {
    const input = asRecord(payload);
    const requested = categoryVersionInputs(input.categories);
    const initialCategories = await this.repository.listCategories(true);

    return this.repository.runTransaction(async (transaction) => {
      const now = new Date();
      const [registry, selected, items] = await Promise.all([
        loadCatalogRegistry(transaction, initialCategories, now),
        Promise.all(requested.map((entry) => transaction.getCategory(entry.id))),
        transaction.listItems(true)
      ]);
      if (selected.some((category) => !category)) {
        throw new DomainError('NOT_FOUND', '所选分类不存在');
      }
      const categories = selected as Category[];
      categories.forEach((category, index) => {
        assertVersion(category.version, requested[index]?.expectedVersion);
        if (!isChildCategory(category)) {
          throw new DomainError('STATE_CONFLICT', '只能批量删除二级分类');
        }
      });
      const selectedIds = new Set(categories.map((category) => category.id));
      if (items.some((item) => selectedIds.has(item.categoryId))) {
        throw new DomainError('STATE_CONFLICT', '请先处理所选二级分类下的物品');
      }

      let claims = categoryClaimState(registry);
      for (const category of categories) {
        if (category.enabled) {
          claims = releaseCategoryClaim(
            claims,
            categoryClaimKey(2, category.parentId, category.name),
            category.id
          );
        }
        await transaction.deleteCategory(category.id);
      }
      await transaction.saveCatalogRegistry({
        ...claims,
        version: registry.version + 1,
        updatedAt: now
      });
      return { ids: categories.map((category) => category.id) };
    });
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
    if (!isChildCategory(category)) {
      throw new DomainError('STATE_CONFLICT', '物品必须关联到二级分类');
    }
    if (category.parentId) {
      const parent = await this.repository.getCategory(category.parentId);
      if (!parent || !parent.enabled || !isRootCategory(parent)) {
        throw new DomainError('STATE_CONFLICT', '二级分类的父分类未启用');
      }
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
      iconName: itemIconName(input.iconName),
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
    const requiredVersion = expectedVersion(input.expectedVersion);
    const requestedEnabled = typeof input.enabled === 'boolean' ? input.enabled : undefined;
    return this.repository.runTransaction(async (transaction) => {
      const current = await transaction.getItem(id);
      if (!current) throw new DomainError('NOT_FOUND', '物品不存在');
      assertVersion(current.version, requiredVersion);
      const enabled = requestedEnabled ?? !current.enabled;
      if (enabled) {
        const category = await transaction.getCategory(current.categoryId);
        if (!category?.enabled) {
          throw new DomainError('STATE_CONFLICT', '物品所属分类未启用，不能恢复物品');
        }
        if (isChildCategory(category) && category.parentId) {
          const parent = await transaction.getCategory(category.parentId);
          if (!parent?.enabled || !isRootCategory(parent)) {
            throw new DomainError('STATE_CONFLICT', '物品所属一级分类未启用，不能恢复物品');
          }
        }
      }
      const item = {
        ...current,
        enabled,
        version: current.version + 1,
        updatedAt: new Date()
      };
      await transaction.saveItem(item);
      return serializeItem(item);
    });
  }

  async deleteItem(payload: unknown) {
    const input = asRecord(payload);
    const id = requiredString(input.id, '缺少物品 ID', 64);
    const requiredVersion = expectedVersion(input.expectedVersion);
    const initial = await this.repository.getItem(id);
    if (!initial) throw new DomainError('NOT_FOUND', '物品不存在');
    assertVersion(initial.version, requiredVersion);
    if (initial.enabled) throw new DomainError('STATE_CONFLICT', '请先停用物品');
    const [instances, movements] = await Promise.all([
      this.repository.listInstances(id),
      this.repository.listAllMovements(id)
    ]);
    if (instances.length + movements.length > MAX_ASSOCIATED_DELETE_DOCUMENTS) {
      throw new DomainError(
        'STATE_CONFLICT',
        `关联设备与库存流水超过单次安全删除上限（${String(MAX_ASSOCIATED_DELETE_DOCUMENTS)} 条），请联系管理员归档后重试`
      );
    }
    return this.repository.runTransaction(async (transaction) => {
      const current = await transaction.getItem(id);
      if (!current) throw new DomainError('NOT_FOUND', '物品不存在');
      assertVersion(current.version, requiredVersion);
      if (current.enabled) throw new DomainError('STATE_CONFLICT', '请先停用物品');
      const fileIds = [
        ...new Set(
          [
            ...current.imageFileIds,
            ...instances.flatMap((instance) => instance.imageFileIds)
          ].filter(Boolean)
        )
      ];
      for (const movement of movements) await transaction.deleteMovement(movement.id);
      for (const instance of instances) await transaction.deleteInstance(instance.id);
      await transaction.deleteItem(current.id);
      return {
        id: current.id,
        deletedInstanceCount: instances.length,
        deletedMovementCount: movements.length,
        fileIds
      };
    });
  }
}
