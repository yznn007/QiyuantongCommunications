import { randomUUID } from 'node:crypto';
import { CoreAuthorization } from '../auth/core-authorization';
import type { Actor, IdentityClaim, Part, PartCategory, TrackingMode } from '../domain/core-types';
import { DomainError } from '../domain/errors';
import {
  createIdentityClaimId,
  normalizeIdentityValue,
  stablePayloadHash
} from '../domain/identity';
import { createMutationCommand, existingMutationResult } from '../domain/mutation-command';
import type {
  CoreInventoryRepository,
  CoreTransaction
} from '../repositories/core-inventory-repository';
import { ParameterService } from './parameter-service';

export interface SaveCategoryInput {
  requestId?: string;
  id?: string;
  name: string;
  description?: string;
  imageFileId?: string;
  parentId?: string;
  expectedVersion?: number;
}

export interface SavePartInput {
  requestId?: string;
  id?: string;
  ipn: string;
  name: string;
  description: string;
  revision: string;
  categoryId?: string;
  unit: string;
  quantityPrecision: number;
  trackingMode: TrackingMode;
  variantOfPartId?: string;
  imageFileId?: string;
  barcode?: string;
  flags: Part['flags'];
  expectedVersion?: number;
}

function isArchived(record: { archivedAt?: Date }): boolean {
  return record.archivedAt !== undefined;
}

function assertExpectedVersion(actual: number, expected: number | undefined): void {
  if (actual !== expected) {
    throw new DomainError('STATE_CONFLICT', '数据已被修改，请刷新后重试');
  }
}

function requiredText(value: string, label: string): string {
  const normalized = value.trim();
  if (!normalized) throw new DomainError('VALIDATION_FAILED', `${label}不能为空`);
  return normalized;
}

function optionalId(value: string | undefined, label: string): string | undefined {
  if (value === undefined) return undefined;
  const normalized = value.trim();
  if (!normalized) throw new DomainError('VALIDATION_FAILED', `${label}不能为空`);
  return normalized;
}

function optionalIdentityValue(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const normalized = value.trim();
  if (!normalized) return undefined;
  return normalizeIdentityValue(normalized);
}

function assertActiveCount(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new DomainError('STATE_CONFLICT', `${label}计数异常`);
  }
}

export class PartCatalogService {
  private readonly authorization: CoreAuthorization;
  private readonly parameterService: ParameterService;

  constructor(
    private readonly repository: CoreInventoryRepository,
    parameterService: ParameterService = new ParameterService(repository)
  ) {
    this.authorization = new CoreAuthorization(repository);
    this.parameterService = parameterService;
  }

  async listCategories(
    actor: Actor,
    options: { includeArchived?: boolean } = {}
  ): Promise<PartCategory[]> {
    await this.authorization.requireActor(actor, 'partCategory', 'view');
    const categories = await this.repository.list('partCategories', {
      orderBy: [
        ['name', 'asc'],
        ['id', 'asc']
      ]
    });
    return options.includeArchived
      ? categories
      : categories.filter((category) => !isArchived(category));
  }

  async saveCategory(actor: Actor, input: SaveCategoryInput): Promise<PartCategory> {
    const requestId = input.requestId?.trim() || randomUUID();
    const id = input.id?.trim() || randomUUID();
    const name = requiredText(input.name, '分类名称');
    const parentId = optionalId(input.parentId, '父分类 ID');
    const isUpdateIntent = input.expectedVersion !== undefined;
    const currentActor = await this.requireCategory(actor, isUpdateIntent ? 'change' : 'add');
    const payloadHash = stablePayloadHash({
      action: 'partCategories.save',
      ...(input.id?.trim() ? { id: input.id.trim() } : {}),
      name,
      ...(parentId === undefined ? {} : { parentId }),
      ...(input.description === undefined ? {} : { description: input.description.trim() }),
      ...(input.imageFileId === undefined ? {} : { imageFileId: input.imageFileId.trim() }),
      ...(input.expectedVersion === undefined ? {} : { expectedVersion: input.expectedVersion })
    });

    return this.repository.runTransaction(async (transaction) => {
      const replay = existingMutationResult<PartCategory>(
        await transaction.get('mutationCommands', requestId),
        'partCategories.save',
        payloadHash,
        currentActor
      );
      if (replay) return replay;
      const current = await transaction.get('partCategories', id);
      const now = new Date();
      if (current) {
        if (!isUpdateIntent) {
          throw new DomainError('STATE_CONFLICT', '已有分类必须指定版本');
        }
        if (isArchived(current)) throw new DomainError('ARCHIVE_CONFLICT', '已归档分类不能修改');
        assertExpectedVersion(current.version, input.expectedVersion);
        if (parentId !== undefined && parentId !== current.parentId) {
          throw new DomainError('STATE_CONFLICT', '分类重挂必须使用专用操作');
        }
        const withoutImageFileId = { ...current };
        delete withoutImageFileId.imageFileId;
        const imageFileId =
          input.imageFileId === undefined
            ? current.imageFileId
            : input.imageFileId.trim() || undefined;
        const updated: PartCategory = {
          ...withoutImageFileId,
          name,
          description: input.description?.trim() ?? current.description,
          ...(imageFileId === undefined ? {} : { imageFileId }),
          version: current.version + 1,
          updatedAt: now,
          updatedByUserId: currentActor.userId
        };
        await transaction.set('partCategories', id, updated);
        await transaction.set(
          'mutationCommands',
          requestId,
          createMutationCommand(
            requestId,
            'partCategories.save',
            payloadHash,
            currentActor,
            updated,
            now
          )
        );
        return updated;
      }

      if (isUpdateIntent) {
        throw new DomainError('STATE_CONFLICT', '新分类不能指定版本');
      }
      if (parentId) {
        await this.assertUsableCategoryParent(transaction, id, parentId);
        await this.adjustCategoryChildCount(transaction, parentId, 1, currentActor.userId, now);
      }
      const category: PartCategory = {
        id,
        name,
        ...(parentId === undefined ? {} : { parentId }),
        description: input.description?.trim() ?? '',
        ...(input.imageFileId?.trim() ? { imageFileId: input.imageFileId.trim() } : {}),
        activeChildCount: 0,
        activePartCount: 0,
        activeParameterDefaultCount: 0,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('partCategories', id, category);
      await transaction.set(
        'mutationCommands',
        requestId,
        createMutationCommand(
          requestId,
          'partCategories.save',
          payloadHash,
          currentActor,
          category,
          now
        )
      );
      return category;
    });
  }

  async reparentCategory(
    actor: Actor,
    id: string,
    parentId: string | undefined,
    expectedVersion: number
  ): Promise<PartCategory> {
    const currentActor = await this.requireCategory(actor, 'change');
    const normalizedId = requiredText(id, '分类 ID');
    const nextParentId = optionalId(parentId, '父分类 ID');
    return this.repository.runTransaction(async (transaction) => {
      const category = await transaction.get('partCategories', normalizedId);
      if (!category) throw new DomainError('NOT_FOUND', '分类不存在');
      if (isArchived(category)) throw new DomainError('ARCHIVE_CONFLICT', '已归档分类不能重挂');
      assertExpectedVersion(category.version, expectedVersion);
      if (category.parentId === nextParentId) return category;

      const now = new Date();
      if (nextParentId) {
        await this.assertUsableCategoryParent(transaction, category.id, nextParentId);
      }
      if (category.parentId) {
        await this.adjustCategoryChildCount(
          transaction,
          category.parentId,
          -1,
          currentActor.userId,
          now
        );
      }
      if (nextParentId) {
        await this.adjustCategoryChildCount(transaction, nextParentId, 1, currentActor.userId, now);
      }
      const withoutParentId = { ...category };
      delete withoutParentId.parentId;
      const moved: PartCategory = {
        ...withoutParentId,
        ...(nextParentId === undefined ? {} : { parentId: nextParentId }),
        version: category.version + 1,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('partCategories', category.id, moved);
      return moved;
    });
  }

  async archiveCategory(
    actor: Actor,
    id: string,
    expectedVersion: number,
    reason: string
  ): Promise<PartCategory> {
    const currentActor = await this.requireCategory(actor, 'delete');
    const normalizedId = requiredText(id, '分类 ID');
    const archiveReason = requiredText(reason, '归档原因');
    return this.repository.runTransaction(async (transaction) => {
      const category = await transaction.get('partCategories', normalizedId);
      if (!category) throw new DomainError('NOT_FOUND', '分类不存在');
      if (isArchived(category)) throw new DomainError('ARCHIVE_CONFLICT', '分类已归档');
      assertExpectedVersion(category.version, expectedVersion);
      assertActiveCount(category.activeChildCount, '分类活动子级');
      assertActiveCount(category.activePartCount, '分类活动物料');
      assertActiveCount(category.activeParameterDefaultCount, '分类活动参数默认值');
      if (
        category.activeChildCount > 0 ||
        category.activePartCount > 0 ||
        category.activeParameterDefaultCount > 0
      ) {
        throw new DomainError('ARCHIVE_CONFLICT', '分类仍有活动子分类、物料或参数默认值，不能归档');
      }
      const now = new Date();
      if (category.parentId) {
        await this.adjustCategoryChildCount(
          transaction,
          category.parentId,
          -1,
          currentActor.userId,
          now
        );
      }
      const archived: PartCategory = {
        ...category,
        archivedAt: now,
        archivedByUserId: currentActor.userId,
        archiveReason,
        version: category.version + 1,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('partCategories', category.id, archived);
      return archived;
    });
  }

  async savePart(actor: Actor, input: SavePartInput): Promise<Part> {
    const requestId = input.requestId?.trim() || randomUUID();
    const id = input.id?.trim() || randomUUID();
    const isUpdateIntent = input.expectedVersion !== undefined;
    const currentActor = await this.requirePart(actor, isUpdateIntent ? 'change' : 'add');
    const requestedCategoryId = optionalId(input.categoryId, '分类 ID');
    const defaultPlan =
      isUpdateIntent || !requestedCategoryId
        ? undefined
        : await this.parameterService.prepareDefaultsForNewPart(requestedCategoryId);
    const ipn = normalizeIdentityValue(requiredText(input.ipn, 'IPN'));
    const requestedBarcode = optionalIdentityValue(input.barcode);
    const name = requiredText(input.name, '物料名称');
    const unit = requiredText(input.unit, '物料单位');
    if (
      !Number.isInteger(input.quantityPrecision) ||
      input.quantityPrecision < 0 ||
      input.quantityPrecision > 6
    ) {
      throw new DomainError('VALIDATION_FAILED', '物料数量精度无效');
    }
    if (!['none', 'batch', 'serial'].includes(input.trackingMode)) {
      throw new DomainError('VALIDATION_FAILED', '物料追踪模式无效');
    }
    const payloadHash = stablePayloadHash({
      action: 'parts.save',
      ...(input.id?.trim() ? { id: input.id.trim() } : {}),
      ipn,
      name,
      description: input.description.trim(),
      revision: input.revision.trim(),
      ...(requestedCategoryId === undefined ? {} : { categoryId: requestedCategoryId }),
      unit,
      quantityPrecision: input.quantityPrecision,
      trackingMode: input.trackingMode,
      ...(input.variantOfPartId?.trim() ? { variantOfPartId: input.variantOfPartId.trim() } : {}),
      ...(input.imageFileId?.trim() ? { imageFileId: input.imageFileId.trim() } : {}),
      ...(requestedBarcode === undefined ? {} : { barcode: requestedBarcode }),
      flags: input.flags,
      ...(input.expectedVersion === undefined ? {} : { expectedVersion: input.expectedVersion })
    });
    return this.repository.runTransaction(async (transaction) => {
      const replay = existingMutationResult<Part>(
        await transaction.get('mutationCommands', requestId),
        'parts.save',
        payloadHash,
        currentActor
      );
      if (replay) return replay;
      const current = await transaction.get('parts', id);
      const now = new Date();
      if (!current) {
        if (isUpdateIntent) {
          throw new DomainError('STATE_CONFLICT', '新物料不能指定版本');
        }
        const categoryId = requestedCategoryId;
        if (categoryId) {
          await this.assertActiveCategory(transaction, categoryId);
        }
        const variantOfPartId = optionalId(input.variantOfPartId, '模板物料 ID');
        const variantTemplate = await this.assertVariantConstraint(
          transaction,
          id,
          input.flags,
          variantOfPartId
        );
        const imageFileId = input.imageFileId?.trim();
        const barcode = requestedBarcode;
        const part: Part = {
          id,
          ipn,
          name,
          description: input.description.trim(),
          revision: input.revision.trim(),
          ...(categoryId === undefined ? {} : { categoryId }),
          unit,
          quantityPrecision: input.quantityPrecision,
          trackingMode: input.trackingMode,
          ...(variantOfPartId === undefined ? {} : { variantOfPartId }),
          ...(imageFileId ? { imageFileId } : {}),
          ...(barcode ? { barcode } : {}),
          activeStockItemCount: 0,
          activeVariantCount: 0,
          flags: { ...input.flags },
          version: 1,
          createdAt: now,
          createdByUserId: currentActor.userId,
          updatedAt: now,
          updatedByUserId: currentActor.userId
        };
        await this.declarePartIpn(transaction, part.id, ipn, currentActor.userId, now);
        if (barcode) {
          await this.declarePartBarcode(transaction, part.id, barcode, currentActor.userId, now);
        }
        if (variantTemplate) {
          await this.adjustTemplateVariantCount(
            transaction,
            variantTemplate.id,
            1,
            currentActor.userId,
            now
          );
        }
        if (categoryId) {
          if (!defaultPlan) throw new DomainError('STATE_CONFLICT', '分类默认值计划缺失');
          await this.parameterService.applyDefaultsForNewPart(transaction, {
            partId: part.id,
            categoryId,
            actorUserId: currentActor.userId,
            now,
            plan: defaultPlan
          });
          await this.adjustCategoryPartCount(transaction, categoryId, 1, currentActor.userId, now);
        }
        await transaction.set('parts', id, part);
        await transaction.set(
          'mutationCommands',
          requestId,
          createMutationCommand(requestId, 'parts.save', payloadHash, currentActor, part, now)
        );
        return part;
      }
      if (!isUpdateIntent) {
        throw new DomainError('STATE_CONFLICT', '已有物料必须指定版本');
      }
      if (isArchived(current)) throw new DomainError('ARCHIVE_CONFLICT', '已归档物料不能修改');
      assertExpectedVersion(current.version, input.expectedVersion);
      assertActiveCount(current.activeStockItemCount, '物料活动库存');
      assertActiveCount(current.activeVariantCount, '模板活动变体');
      if (current.ipn !== ipn) {
        throw new DomainError('STATE_CONFLICT', 'IPN 一经声明不能修改');
      }
      if (current.activeStockItemCount > 0 && input.trackingMode !== current.trackingMode) {
        throw new DomainError('STATE_CONFLICT', '有活动库存时不能修改追踪模式');
      }
      if (input.flags.template && current.activeStockItemCount > 0) {
        throw new DomainError('STATE_CONFLICT', '模板物料不得有活动库存');
      }
      if (current.flags.template && !input.flags.template && current.activeVariantCount > 0) {
        throw new DomainError('STATE_CONFLICT', '有活动变体时不能取消模板属性');
      }
      const barcode = this.resolvePartBarcode(current, input.barcode, requestedBarcode);
      const categoryId = input.categoryId === undefined ? current.categoryId : requestedCategoryId;
      const variantOfPartId =
        input.variantOfPartId === undefined
          ? current.variantOfPartId
          : optionalId(input.variantOfPartId, '模板物料 ID');
      const variantTemplate = await this.assertVariantConstraint(
        transaction,
        current.id,
        input.flags,
        variantOfPartId
      );
      if (categoryId !== current.categoryId) {
        if (categoryId) await this.assertActiveCategory(transaction, categoryId);
        if (current.categoryId) {
          await this.adjustCategoryPartCount(
            transaction,
            current.categoryId,
            -1,
            currentActor.userId,
            now
          );
        }
        if (categoryId) {
          await this.adjustCategoryPartCount(transaction, categoryId, 1, currentActor.userId, now);
        }
      }
      if (current.variantOfPartId !== variantOfPartId) {
        if (current.variantOfPartId) {
          await this.adjustTemplateVariantCount(
            transaction,
            current.variantOfPartId,
            -1,
            currentActor.userId,
            now
          );
        }
        if (variantTemplate) {
          await this.adjustTemplateVariantCount(
            transaction,
            variantTemplate.id,
            1,
            currentActor.userId,
            now
          );
        }
      }
      const updated: Part = {
        ...this.withPartOptionalFields(current, input, barcode),
        ipn,
        name,
        description: input.description.trim(),
        revision: input.revision.trim(),
        unit,
        quantityPrecision: input.quantityPrecision,
        trackingMode: input.trackingMode,
        flags: { ...input.flags },
        version: current.version + 1,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await this.declarePartIpn(transaction, updated.id, ipn, currentActor.userId, now);
      if (barcode) {
        await this.declarePartBarcode(transaction, updated.id, barcode, currentActor.userId, now);
      }
      await transaction.set('parts', id, updated);
      await transaction.set(
        'mutationCommands',
        requestId,
        createMutationCommand(requestId, 'parts.save', payloadHash, currentActor, updated, now)
      );
      return updated;
    });
  }

  async archivePart(
    actor: Actor,
    id: string,
    expectedVersion: number,
    reason: string
  ): Promise<Part> {
    const currentActor = await this.requirePart(actor, 'delete');
    const normalizedId = requiredText(id, '物料 ID');
    const archiveReason = requiredText(reason, '归档原因');
    return this.repository.runTransaction(async (transaction) => {
      const part = await transaction.get('parts', normalizedId);
      if (!part) throw new DomainError('NOT_FOUND', '物料不存在');
      if (isArchived(part)) throw new DomainError('ARCHIVE_CONFLICT', '物料已归档');
      assertExpectedVersion(part.version, expectedVersion);
      assertActiveCount(part.activeStockItemCount, '物料活动库存');
      assertActiveCount(part.activeVariantCount, '模板活动变体');
      if (part.activeStockItemCount > 0) {
        throw new DomainError('ARCHIVE_CONFLICT', '有活动库存时不能归档物料');
      }
      if (part.activeVariantCount > 0) {
        throw new DomainError('ARCHIVE_CONFLICT', '有活动变体时不能归档模板物料');
      }
      const now = new Date();
      if (part.categoryId) {
        await this.adjustCategoryPartCount(
          transaction,
          part.categoryId,
          -1,
          currentActor.userId,
          now
        );
      }
      if (part.variantOfPartId) {
        await this.adjustTemplateVariantCount(
          transaction,
          part.variantOfPartId,
          -1,
          currentActor.userId,
          now
        );
      }
      const archived: Part = {
        ...part,
        archivedAt: now,
        archivedByUserId: currentActor.userId,
        archiveReason,
        version: part.version + 1,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('parts', part.id, archived);
      return archived;
    });
  }

  private async requireCategory(
    actor: Actor,
    permission: 'add' | 'change' | 'delete'
  ): Promise<Actor> {
    return this.authorization.requireActor(actor, 'partCategory', permission);
  }

  private async requirePart(actor: Actor, permission: 'add' | 'change' | 'delete'): Promise<Actor> {
    return this.authorization.requireActor(actor, 'part', permission);
  }

  private withPartOptionalFields(
    current: Part,
    input: SavePartInput,
    barcode: string | undefined
  ): Omit<
    Part,
    | 'ipn'
    | 'name'
    | 'description'
    | 'revision'
    | 'unit'
    | 'quantityPrecision'
    | 'trackingMode'
    | 'flags'
    | 'version'
    | 'updatedAt'
    | 'updatedByUserId'
  > {
    const requiredFields = { ...current };
    delete requiredFields.categoryId;
    delete requiredFields.variantOfPartId;
    delete requiredFields.imageFileId;
    delete requiredFields.barcode;
    const categoryId =
      input.categoryId === undefined ? current.categoryId : optionalId(input.categoryId, '分类 ID');
    const variantOfPartId =
      input.variantOfPartId === undefined
        ? current.variantOfPartId
        : optionalId(input.variantOfPartId, '模板物料 ID');
    const imageFileId =
      input.imageFileId === undefined ? current.imageFileId : input.imageFileId.trim() || undefined;
    return {
      ...requiredFields,
      ...(categoryId === undefined ? {} : { categoryId }),
      ...(variantOfPartId === undefined ? {} : { variantOfPartId }),
      ...(imageFileId === undefined ? {} : { imageFileId }),
      ...(barcode === undefined ? {} : { barcode })
    };
  }

  private resolvePartBarcode(
    current: Part,
    rawInput: string | undefined,
    requestedBarcode: string | undefined
  ): string | undefined {
    if (rawInput === undefined) return current.barcode;
    if (current.barcode === undefined) return requestedBarcode;
    if (current.barcode !== requestedBarcode) {
      throw new DomainError('STATE_CONFLICT', '物料条码一经声明不能修改或清除');
    }
    return current.barcode;
  }

  private async assertUsableCategoryParent(
    transaction: CoreTransaction,
    categoryId: string,
    parentId: string
  ): Promise<void> {
    const visited = new Set<string>();
    let cursorId: string | undefined = parentId;
    while (cursorId) {
      if (cursorId === categoryId || visited.has(cursorId)) {
        throw new DomainError('STATE_CONFLICT', '分类层级不能形成环');
      }
      visited.add(cursorId);
      const cursor: PartCategory | null = await transaction.get('partCategories', cursorId);
      if (!cursor) throw new DomainError('NOT_FOUND', '父分类不存在');
      if (isArchived(cursor)) throw new DomainError('ARCHIVE_CONFLICT', '父分类已归档');
      cursorId = cursor.parentId;
    }
  }

  private async adjustCategoryChildCount(
    transaction: CoreTransaction,
    id: string,
    delta: number,
    actorUserId: string,
    now: Date
  ): Promise<void> {
    const category = await transaction.get('partCategories', id);
    if (!category || isArchived(category)) {
      throw new DomainError('STATE_CONFLICT', '父分类不可用');
    }
    assertActiveCount(category.activeChildCount, '分类活动子级');
    const activeChildCount = category.activeChildCount + delta;
    if (!Number.isSafeInteger(activeChildCount) || activeChildCount < 0) {
      throw new DomainError('STATE_CONFLICT', '分类子级计数不一致');
    }
    await transaction.set('partCategories', id, {
      ...category,
      activeChildCount,
      version: category.version + 1,
      updatedAt: now,
      updatedByUserId: actorUserId
    });
  }

  private async assertActiveCategory(
    transaction: CoreTransaction,
    id: string
  ): Promise<PartCategory> {
    const category = await transaction.get('partCategories', id);
    if (!category) throw new DomainError('NOT_FOUND', '分类不存在');
    if (isArchived(category)) throw new DomainError('ARCHIVE_CONFLICT', '分类已归档');
    return category;
  }

  private async adjustCategoryPartCount(
    transaction: CoreTransaction,
    id: string,
    delta: number,
    actorUserId: string,
    now: Date
  ): Promise<void> {
    const category = await this.assertActiveCategory(transaction, id);
    assertActiveCount(category.activePartCount, '分类活动物料');
    const activePartCount = category.activePartCount + delta;
    if (!Number.isSafeInteger(activePartCount) || activePartCount < 0) {
      throw new DomainError('STATE_CONFLICT', '分类物料计数不一致');
    }
    await transaction.set('partCategories', id, {
      ...category,
      activePartCount,
      version: category.version + 1,
      updatedAt: now,
      updatedByUserId: actorUserId
    });
  }

  private async declarePartIpn(
    transaction: CoreTransaction,
    partId: string,
    ipn: string,
    actorUserId: string,
    now: Date
  ): Promise<void> {
    await this.declarePartIdentity(transaction, 'part-ipn', partId, ipn, actorUserId, now, 'IPN');
  }

  private async declarePartBarcode(
    transaction: CoreTransaction,
    partId: string,
    barcode: string,
    actorUserId: string,
    now: Date
  ): Promise<void> {
    await this.declarePartIdentity(
      transaction,
      'part-barcode',
      partId,
      barcode,
      actorUserId,
      now,
      '物料条码'
    );
  }

  private async declarePartIdentity(
    transaction: CoreTransaction,
    kind: 'part-ipn' | 'part-barcode',
    partId: string,
    normalizedValue: string,
    actorUserId: string,
    now: Date,
    label: string
  ): Promise<void> {
    const id = createIdentityClaimId(kind, 'global', normalizedValue);
    const existing = await transaction.get('identityClaims', id);
    if (
      existing &&
      (existing.ownerId !== partId ||
        existing.kind !== kind ||
        existing.scope !== 'global' ||
        existing.normalizedValue !== normalizedValue)
    ) {
      throw new DomainError('IDENTITY_CONFLICT', `${label}已关联到其他物料`);
    }
    if (existing) return;
    const claim: IdentityClaim = {
      id,
      kind,
      scope: 'global',
      normalizedValue,
      ownerId: partId,
      version: 1,
      createdAt: now,
      createdByUserId: actorUserId,
      updatedAt: now,
      updatedByUserId: actorUserId
    };
    await transaction.set('identityClaims', id, claim);
  }

  private async assertVariantConstraint(
    transaction: CoreTransaction,
    partId: string,
    flags: Part['flags'],
    variantOfPartId: string | undefined
  ): Promise<Part | undefined> {
    if (flags.template && variantOfPartId) {
      throw new DomainError('STATE_CONFLICT', '模板物料不能再作为其他模板的变体');
    }
    if (!variantOfPartId) return undefined;
    if (variantOfPartId === partId) {
      throw new DomainError('STATE_CONFLICT', '物料不能作为自身变体');
    }
    const template = await transaction.get('parts', variantOfPartId);
    if (!template || isArchived(template) || !template.flags.template) {
      throw new DomainError('STATE_CONFLICT', '变体必须指向活动模板物料');
    }
    return template;
  }

  private async adjustTemplateVariantCount(
    transaction: CoreTransaction,
    templateId: string,
    delta: number,
    actorUserId: string,
    now: Date
  ): Promise<void> {
    const template = await transaction.get('parts', templateId);
    if (!template || isArchived(template) || !template.flags.template) {
      throw new DomainError('STATE_CONFLICT', '变体模板不可用');
    }
    const activeVariantCount = template.activeVariantCount + delta;
    if (
      !Number.isSafeInteger(template.activeVariantCount) ||
      template.activeVariantCount < 0 ||
      !Number.isSafeInteger(activeVariantCount) ||
      activeVariantCount < 0
    ) {
      throw new DomainError('STATE_CONFLICT', '模板活动变体计数异常');
    }
    await transaction.set('parts', template.id, {
      ...template,
      activeVariantCount,
      version: template.version + 1,
      updatedAt: now,
      updatedByUserId: actorUserId
    });
  }
}
