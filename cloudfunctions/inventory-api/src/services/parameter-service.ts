import { randomUUID } from 'node:crypto';
import { CoreAuthorization } from '../auth/core-authorization';
import type {
  Actor,
  CategoryParameterDefault,
  IdentityClaim,
  PartCategory,
  ParameterTemplate,
  PartParameter
} from '../domain/core-types';
import { DomainError } from '../domain/errors';
import { createIdentityClaimId, normalizeIdentityValue, sha256 } from '../domain/identity';
import type {
  CoreInventoryRepository,
  CoreTransaction
} from '../repositories/core-inventory-repository';

export interface SaveParameterTemplateInput {
  id?: string;
  name: string;
  modelType?: 'part';
  description?: string;
  unit?: string;
  choices?: readonly string[];
  isCheckbox?: boolean;
  uniqueScope?: 'none' | 'model';
  expectedVersion?: number;
}

export interface SaveCategoryDefaultInput {
  categoryId: string;
  templateId: string;
  defaultValue: string | boolean;
  expectedVersion?: number;
}

export interface SavePartParameterInput {
  partId: string;
  templateId: string;
  value: string | boolean;
  expectedVersion?: number;
}

export interface PartDefaultPlan {
  categoryId: string;
  lineage: readonly { readonly id: string; readonly parentId?: string; readonly version: number }[];
  defaults: readonly {
    readonly id: string;
    readonly categoryId: string;
    readonly templateId: string;
    readonly version: number;
  }[];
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

function normalizedChoices(value: readonly string[] | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  if (value.length === 0) throw new DomainError('VALIDATION_FAILED', '选择值不能为空数组');
  const choices = value.map((choice) => requiredText(choice, '选择值'));
  if (new Set(choices).size !== choices.length) {
    throw new DomainError('VALIDATION_FAILED', '选择值不能重复');
  }
  return choices;
}

function sameStringArray(
  left: readonly string[] | undefined,
  right: readonly string[] | undefined
): boolean {
  if (left === right) return true;
  if (left === undefined || right === undefined || left.length !== right.length) return false;
  return left.every((value, index) => value === right[index]);
}

function validatedTemplateFields(input: SaveParameterTemplateInput): {
  name: string;
  modelType: 'part';
  description: string;
  unit: string | undefined;
  choices: string[] | undefined;
  isCheckbox: boolean;
  uniqueScope: 'none' | 'model';
} {
  const name = requiredText(input.name, '参数模板名称');
  const modelType = input.modelType ?? 'part';
  if (modelType !== 'part') throw new DomainError('VALIDATION_FAILED', '参数模板模型无效');
  const choices = normalizedChoices(input.choices);
  const isCheckbox = input.isCheckbox ?? false;
  const uniqueScope = input.uniqueScope ?? 'none';
  if (uniqueScope !== 'none' && uniqueScope !== 'model') {
    throw new DomainError('VALIDATION_FAILED', '参数唯一范围无效');
  }
  if (isCheckbox && choices !== undefined) {
    throw new DomainError('VALIDATION_FAILED', '复选框参数不能定义选择值');
  }
  if (isCheckbox && uniqueScope !== 'none') {
    throw new DomainError('VALIDATION_FAILED', '复选框参数不能设置模型唯一范围');
  }
  const unit = input.unit?.trim();
  return {
    name,
    modelType,
    description: input.description?.trim() ?? '',
    unit: unit || undefined,
    choices,
    isCheckbox,
    uniqueScope
  };
}

export function categoryParameterDefaultId(categoryId: string, templateId: string): string {
  return sha256(`category-parameter-default\0${categoryId}\0${templateId}`);
}

export function partParameterId(partId: string, templateId: string): string {
  return sha256(`part-parameter\0${partId}\0${templateId}`);
}

export function validateParameterValue(
  template: ParameterTemplate,
  value: string | boolean
): string | boolean {
  if (template.isCheckbox) {
    if (typeof value !== 'boolean') {
      throw new DomainError('VALIDATION_FAILED', '复选框参数值必须为布尔值');
    }
    return value;
  }
  if (typeof value !== 'string') {
    throw new DomainError('VALIDATION_FAILED', '参数值必须为字符串');
  }
  const normalized = value.trim();
  if (template.choices && !template.choices.includes(normalized)) {
    throw new DomainError('VALIDATION_FAILED', '参数值不在允许的选择值中');
  }
  return normalized;
}

export class ParameterService {
  private readonly authorization: CoreAuthorization;

  constructor(private readonly repository: CoreInventoryRepository) {
    this.authorization = new CoreAuthorization(repository);
  }

  async listTemplates(
    actor: Actor,
    options: { includeArchived?: boolean } = {}
  ): Promise<ParameterTemplate[]> {
    await this.authorization.requireActor(actor, 'parameter', 'view');
    const templates = await this.repository.list('parameterTemplates', {
      orderBy: [
        ['name', 'asc'],
        ['id', 'asc']
      ]
    });
    return options.includeArchived ? templates : templates.filter((template) => !isArchived(template));
  }

  async listCategoryDefaults(
    actor: Actor,
    options: { categoryId?: string; includeArchived?: boolean } = {}
  ): Promise<CategoryParameterDefault[]> {
    await this.authorization.requireActor(actor, 'parameter', 'view');
    const categoryId = options.categoryId?.trim() || undefined;
    const defaults = await this.repository.list('categoryParameterDefaults', {
      ...(categoryId === undefined ? {} : { where: { categoryId } }),
      orderBy: [
        ['templateId', 'asc'],
        ['id', 'asc']
      ]
    });
    return options.includeArchived
      ? defaults
      : defaults.filter((parameterDefault) => !isArchived(parameterDefault));
  }

  async saveTemplate(actor: Actor, input: SaveParameterTemplateInput): Promise<ParameterTemplate> {
    const id = input.id?.trim() || randomUUID();
    const fields = validatedTemplateFields(input);
    const isUpdateIntent = input.expectedVersion !== undefined;
    const currentActor = await this.requireParameter(actor, isUpdateIntent ? 'change' : 'add');
    return this.repository.runTransaction(async (transaction) => {
      const current = await transaction.get('parameterTemplates', id);
      const now = new Date();
      if (current) {
        if (!isUpdateIntent) {
          throw new DomainError('STATE_CONFLICT', '已有参数模板必须指定版本');
        }
        if (isArchived(current)) throw new DomainError('ARCHIVE_CONFLICT', '已归档参数模板不能修改');
        assertExpectedVersion(current.version, input.expectedVersion);
        this.assertTemplateReferenceCounts(current);
        if (current.uniqueScope !== fields.uniqueScope) {
          throw new DomainError('STATE_CONFLICT', '参数唯一范围创建后不能修改');
        }
        const schemaChanged =
          current.modelType !== fields.modelType ||
          current.isCheckbox !== fields.isCheckbox ||
          !sameStringArray(current.choices, fields.choices);
        if (schemaChanged && this.hasActiveTemplateReferences(current)) {
          throw new DomainError('STATE_CONFLICT', '有活动引用时不能修改参数模板结构');
        }
        const updated: ParameterTemplate = {
          ...this.withTemplateOptions(current, fields),
          name: fields.name,
          modelType: fields.modelType,
          description: fields.description,
          isCheckbox: fields.isCheckbox,
          uniqueScope: fields.uniqueScope,
          version: current.version + 1,
          updatedAt: now,
          updatedByUserId: currentActor.userId
        };
        await transaction.set('parameterTemplates', id, updated);
        return updated;
      }
      if (isUpdateIntent) {
        throw new DomainError('STATE_CONFLICT', '新参数模板不能指定版本');
      }
      const template: ParameterTemplate = {
        id,
        name: fields.name,
        modelType: fields.modelType,
        description: fields.description,
        ...(fields.unit === undefined ? {} : { unit: fields.unit }),
        ...(fields.choices === undefined ? {} : { choices: fields.choices }),
        isCheckbox: fields.isCheckbox,
        uniqueScope: fields.uniqueScope,
        activeCategoryDefaultCount: 0,
        activePartParameterCount: 0,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('parameterTemplates', id, template);
      return template;
    });
  }

  async saveCategoryDefault(
    actor: Actor,
    input: SaveCategoryDefaultInput
  ): Promise<CategoryParameterDefault> {
    const categoryId = requiredText(input.categoryId, '分类 ID');
    const templateId = requiredText(input.templateId, '参数模板 ID');
    const id = categoryParameterDefaultId(categoryId, templateId);
    const isUpdateIntent = input.expectedVersion !== undefined;
    const currentActor = await this.requireParameter(actor, isUpdateIntent ? 'change' : 'add');
    return this.repository.runTransaction(async (transaction) => {
      const [category, template, current] = await Promise.all([
        transaction.get('partCategories', categoryId),
        transaction.get('parameterTemplates', templateId),
        transaction.get('categoryParameterDefaults', id)
      ]);
      if (!category || isArchived(category)) {
        throw new DomainError('NOT_FOUND', '分类不存在或已归档');
      }
      if (!template || isArchived(template)) {
        throw new DomainError('NOT_FOUND', '参数模板不存在或已归档');
      }
      const defaultValue = validateParameterValue(template, input.defaultValue);
      const now = new Date();
      if (current) {
        if (!isUpdateIntent) {
          throw new DomainError('STATE_CONFLICT', '已有分类默认值必须指定版本');
        }
        if (isArchived(current)) throw new DomainError('ARCHIVE_CONFLICT', '已归档分类默认值不能修改');
        assertExpectedVersion(current.version, input.expectedVersion);
        const updated: CategoryParameterDefault = {
          ...current,
          defaultValue,
          version: current.version + 1,
          updatedAt: now,
          updatedByUserId: currentActor.userId
        };
        await transaction.set('categoryParameterDefaults', id, updated);
        await this.touchCategory(transaction, category, currentActor.userId, now);
        return updated;
      }
      if (isUpdateIntent) {
        throw new DomainError('STATE_CONFLICT', '新分类默认值不能指定版本');
      }
      const parameterDefault: CategoryParameterDefault = {
        id,
        categoryId,
        templateId,
        defaultValue,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('categoryParameterDefaults', id, parameterDefault);
      await this.adjustTemplateReferenceCount(
        transaction,
        template.id,
        'activeCategoryDefaultCount',
        1,
        currentActor.userId,
        now
      );
      await this.adjustCategoryDefaultCount(
        transaction,
        category.id,
        1,
        currentActor.userId,
        now
      );
      return parameterDefault;
    });
  }

  async archiveTemplate(
    actor: Actor,
    id: string,
    expectedVersion: number,
    reason: string
  ): Promise<ParameterTemplate> {
    const currentActor = await this.requireParameter(actor, 'delete');
    const templateId = requiredText(id, '参数模板 ID');
    const archiveReason = requiredText(reason, '归档原因');
    return this.repository.runTransaction(async (transaction) => {
      const template = await transaction.get('parameterTemplates', templateId);
      if (!template) throw new DomainError('NOT_FOUND', '参数模板不存在');
      if (isArchived(template)) throw new DomainError('ARCHIVE_CONFLICT', '参数模板已归档');
      assertExpectedVersion(template.version, expectedVersion);
      this.assertTemplateReferenceCounts(template);
      if (this.hasActiveTemplateReferences(template)) {
        throw new DomainError('ARCHIVE_CONFLICT', '参数模板仍被活动默认值或物料参数引用');
      }
      const now = new Date();
      const archived: ParameterTemplate = {
        ...template,
        archivedAt: now,
        archivedByUserId: currentActor.userId,
        archiveReason,
        version: template.version + 1,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('parameterTemplates', template.id, archived);
      return archived;
    });
  }

  async archiveCategoryDefault(
    actor: Actor,
    id: string,
    expectedVersion: number,
    reason: string
  ): Promise<CategoryParameterDefault> {
    const currentActor = await this.requireParameter(actor, 'delete');
    const defaultId = requiredText(id, '分类默认值 ID');
    const archiveReason = requiredText(reason, '归档原因');
    return this.repository.runTransaction(async (transaction) => {
      const parameterDefault = await transaction.get('categoryParameterDefaults', defaultId);
      if (!parameterDefault) throw new DomainError('NOT_FOUND', '分类默认值不存在');
      if (isArchived(parameterDefault)) {
        throw new DomainError('ARCHIVE_CONFLICT', '分类默认值已归档');
      }
      assertExpectedVersion(parameterDefault.version, expectedVersion);
      const now = new Date();
      const archived: CategoryParameterDefault = {
        ...parameterDefault,
        archivedAt: now,
        archivedByUserId: currentActor.userId,
        archiveReason,
        version: parameterDefault.version + 1,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('categoryParameterDefaults', parameterDefault.id, archived);
      await this.adjustTemplateReferenceCount(
        transaction,
        parameterDefault.templateId,
        'activeCategoryDefaultCount',
        -1,
        currentActor.userId,
        now
      );
      await this.adjustCategoryDefaultCount(
        transaction,
        parameterDefault.categoryId,
        -1,
        currentActor.userId,
        now
      );
      return archived;
    });
  }

  async savePartParameter(actor: Actor, input: SavePartParameterInput): Promise<PartParameter> {
    const partId = requiredText(input.partId, '物料 ID');
    const templateId = requiredText(input.templateId, '参数模板 ID');
    const id = partParameterId(partId, templateId);
    const currentActor = await this.requirePart(actor, 'change');
    return this.repository.runTransaction(async (transaction) => {
      const [part, template, current] = await Promise.all([
        transaction.get('parts', partId),
        transaction.get('parameterTemplates', templateId),
        transaction.get('partParameters', id)
      ]);
      if (!part || isArchived(part)) {
        throw new DomainError('NOT_FOUND', '物料不存在或已归档');
      }
      if (!template || isArchived(template)) {
        throw new DomainError('NOT_FOUND', '参数模板不存在或已归档');
      }
      const value = validateParameterValue(template, input.value);
      const now = new Date();
      if (current) {
        if (isArchived(current)) throw new DomainError('ARCHIVE_CONFLICT', '已归档物料参数不能修改');
        assertExpectedVersion(current.version, input.expectedVersion);
        if (template.uniqueScope === 'model') {
          this.assertUniquePartParameterUnchanged(current, value);
          await this.declareUniquePartParameter(
            transaction,
            current.id,
            templateId,
            value,
            currentActor.userId,
            now
          );
        }
        const updated: PartParameter = {
          ...current,
          value,
          version: current.version + 1,
          updatedAt: now,
          updatedByUserId: currentActor.userId
        };
        await transaction.set('partParameters', id, updated);
        return updated;
      }
      if (input.expectedVersion !== undefined) {
        throw new DomainError('STATE_CONFLICT', '新物料参数不能指定版本');
      }
      if (template.uniqueScope === 'model') {
        await this.declareUniquePartParameter(
          transaction,
          id,
          templateId,
          value,
          currentActor.userId,
          now
        );
      }
      const parameter: PartParameter = {
        id,
        partId,
        templateId,
        value,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('partParameters', id, parameter);
      await this.adjustTemplateReferenceCount(
        transaction,
        template.id,
        'activePartParameterCount',
        1,
        currentActor.userId,
        now
      );
      return parameter;
    });
  }

  async archivePartParameter(
    actor: Actor,
    id: string,
    expectedVersion: number,
    reason: string
  ): Promise<PartParameter> {
    const currentActor = await this.requirePart(actor, 'delete');
    const parameterId = requiredText(id, '物料参数 ID');
    const archiveReason = requiredText(reason, '归档原因');
    return this.repository.runTransaction(async (transaction) => {
      const parameter = await transaction.get('partParameters', parameterId);
      if (!parameter) throw new DomainError('NOT_FOUND', '物料参数不存在');
      if (isArchived(parameter)) throw new DomainError('ARCHIVE_CONFLICT', '物料参数已归档');
      assertExpectedVersion(parameter.version, expectedVersion);
      const now = new Date();
      const archived: PartParameter = {
        ...parameter,
        archivedAt: now,
        archivedByUserId: currentActor.userId,
        archiveReason,
        version: parameter.version + 1,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('partParameters', parameter.id, archived);
      await this.adjustTemplateReferenceCount(
        transaction,
        parameter.templateId,
        'activePartParameterCount',
        -1,
        currentActor.userId,
        now
      );
      return archived;
    });
  }

  async listPartParameters(actor: Actor, partId: string): Promise<PartParameter[]> {
    const currentActor = await this.requirePart(actor, 'view');
    void currentActor;
    const id = requiredText(partId, '物料 ID');
    const part = await this.repository.get('parts', id);
    if (!part || isArchived(part)) throw new DomainError('NOT_FOUND', '物料不存在或已归档');
    const parameters = await this.repository.list('partParameters', {
      where: { partId: id },
      orderBy: [['templateId', 'asc']]
    });
    return parameters.filter((parameter) => !isArchived(parameter));
  }

  async prepareDefaultsForNewPart(categoryId: string): Promise<PartDefaultPlan> {
    const normalizedCategoryId = requiredText(categoryId, '分类 ID');
    const lineage = await this.readCategoryLineage(normalizedCategoryId);
    const positionByCategoryId = new Map(lineage.map((category, index) => [category.id, index]));
    const defaults = await this.repository.list('categoryParameterDefaults', {});
    const plannedDefaults = defaults
      .filter(
        (parameterDefault) =>
          !isArchived(parameterDefault) && positionByCategoryId.has(parameterDefault.categoryId)
      )
      .sort((left, right) => {
        const leftPosition = positionByCategoryId.get(left.categoryId)!;
        const rightPosition = positionByCategoryId.get(right.categoryId)!;
        return leftPosition - rightPosition || left.templateId.localeCompare(right.templateId);
      })
      .map((parameterDefault) => ({
        id: parameterDefault.id,
        categoryId: parameterDefault.categoryId,
        templateId: parameterDefault.templateId,
        version: parameterDefault.version
      }));
    return { categoryId: normalizedCategoryId, lineage, defaults: plannedDefaults };
  }

  async applyDefaultsForNewPart(
    transaction: CoreTransaction,
    input: {
      partId: string;
      categoryId: string;
      actorUserId: string;
      now: Date;
      plan: PartDefaultPlan;
    }
  ): Promise<void> {
    if (input.plan.categoryId !== input.categoryId) {
      throw new DomainError('STATE_CONFLICT', '分类默认值计划与物料分类不一致');
    }
    for (const expected of input.plan.lineage) {
      const category = await transaction.get('partCategories', expected.id);
      if (!category || isArchived(category)) {
        throw new DomainError('STATE_CONFLICT', '分类默认值继承链已失效');
      }
      if (category.parentId !== expected.parentId || category.version !== expected.version) {
        throw new DomainError('STATE_CONFLICT', '分类层级已变更，请重试');
      }
    }

    const defaultsByTemplateId = new Map<string, CategoryParameterDefault>();
    for (const planned of input.plan.defaults) {
      const parameterDefault = await transaction.get('categoryParameterDefaults', planned.id);
      if (!parameterDefault || isArchived(parameterDefault)) continue;
      if (
        parameterDefault.categoryId !== planned.categoryId ||
        parameterDefault.templateId !== planned.templateId ||
        parameterDefault.version !== planned.version
      ) {
        throw new DomainError('STATE_CONFLICT', '分类默认值已变更，请重试');
      }
      defaultsByTemplateId.set(parameterDefault.templateId, parameterDefault);
    }

    for (const parameterDefault of defaultsByTemplateId.values()) {
      const template = await transaction.get('parameterTemplates', parameterDefault.templateId);
      if (!template || isArchived(template)) {
        throw new DomainError('STATE_CONFLICT', '分类默认值引用的参数模板已不可用');
      }
      if (template.uniqueScope === 'model') continue;
      const id = partParameterId(input.partId, template.id);
      const existing = await transaction.get('partParameters', id);
      if (existing) throw new DomainError('STATE_CONFLICT', '物料参数已存在');
      const parameter: PartParameter = {
        id,
        partId: input.partId,
        templateId: template.id,
        value: validateParameterValue(template, parameterDefault.defaultValue),
        version: 1,
        createdAt: input.now,
        createdByUserId: input.actorUserId,
        updatedAt: input.now,
        updatedByUserId: input.actorUserId
      };
      await transaction.set('partParameters', id, parameter);
      await this.adjustTemplateReferenceCount(
        transaction,
        template.id,
        'activePartParameterCount',
        1,
        input.actorUserId,
        input.now
      );
    }
  }

  private async requireParameter(actor: Actor, permission: 'add' | 'change' | 'delete'): Promise<Actor> {
    return this.authorization.requireActor(actor, 'parameter', permission);
  }

  private async requirePart(actor: Actor, permission: 'view' | 'change' | 'delete'): Promise<Actor> {
    return this.authorization.requireActor(actor, 'part', permission);
  }

  private async declareUniquePartParameter(
    transaction: CoreTransaction,
    parameterId: string,
    templateId: string,
    value: string | boolean,
    actorUserId: string,
    now: Date
  ): Promise<void> {
    if (typeof value !== 'string') {
      throw new DomainError('VALIDATION_FAILED', '模型唯一参数值必须为字符串');
    }
    const normalizedValue = normalizeIdentityValue(value);
    const scope = `part-parameter:${templateId}`;
    const id = createIdentityClaimId('part-parameter', scope, normalizedValue);
    const existing = await transaction.get('identityClaims', id);
    if (
      existing &&
      (existing.ownerId !== parameterId ||
        existing.kind !== 'part-parameter' ||
        existing.scope !== scope ||
        existing.normalizedValue !== normalizedValue)
    ) {
      throw new DomainError('IDENTITY_CONFLICT', '参数值已被其他物料占用');
    }
    if (existing) return;
    const claim: IdentityClaim = {
      id,
      kind: 'part-parameter',
      scope,
      normalizedValue,
      ownerId: parameterId,
      version: 1,
      createdAt: now,
      createdByUserId: actorUserId,
      updatedAt: now,
      updatedByUserId: actorUserId
    };
    await transaction.set('identityClaims', id, claim);
  }

  private assertUniquePartParameterUnchanged(
    current: PartParameter,
    nextValue: string | boolean
  ): void {
    if (typeof current.value !== 'string' || typeof nextValue !== 'string') {
      throw new DomainError('STATE_CONFLICT', '模型唯一参数值一经声明不能修改');
    }
    if (normalizeIdentityValue(current.value) !== normalizeIdentityValue(nextValue)) {
      throw new DomainError('STATE_CONFLICT', '模型唯一参数值一经声明不能修改');
    }
  }

  private async readCategoryLineage(
    categoryId: string
  ): Promise<PartDefaultPlan['lineage']> {
    const reversed: { id: string; parentId?: string; version: number }[] = [];
    const visited = new Set<string>();
    let cursorId: string | undefined = categoryId;
    while (cursorId) {
      if (visited.has(cursorId)) {
        throw new DomainError('STATE_CONFLICT', '分类层级不能形成环');
      }
      visited.add(cursorId);
      const category: PartCategory | null = await this.repository.get('partCategories', cursorId);
      if (!category || isArchived(category)) {
        throw new DomainError('NOT_FOUND', '分类不存在或已归档');
      }
      reversed.push({
        id: category.id,
        ...(category.parentId === undefined ? {} : { parentId: category.parentId }),
        version: category.version
      });
      cursorId = category.parentId;
    }
    return reversed.reverse();
  }

  private async touchCategory(
    transaction: CoreTransaction,
    category: PartCategory,
    actorUserId: string,
    now: Date
  ): Promise<void> {
    await transaction.set('partCategories', category.id, {
      ...category,
      version: category.version + 1,
      updatedAt: now,
      updatedByUserId: actorUserId
    });
  }

  private async adjustCategoryDefaultCount(
    transaction: CoreTransaction,
    categoryId: string,
    delta: number,
    actorUserId: string,
    now: Date
  ): Promise<void> {
    const category = await transaction.get('partCategories', categoryId);
    if (!category || isArchived(category)) {
      throw new DomainError('STATE_CONFLICT', '分类不可用');
    }
    if (
      !Number.isSafeInteger(category.activeParameterDefaultCount) ||
      category.activeParameterDefaultCount < 0
    ) {
      throw new DomainError('STATE_CONFLICT', '分类活动参数默认值计数异常');
    }
    const nextCount = category.activeParameterDefaultCount + delta;
    if (!Number.isSafeInteger(nextCount) || nextCount < 0) {
      throw new DomainError('STATE_CONFLICT', '分类活动参数默认值计数不一致');
    }
    await transaction.set('partCategories', category.id, {
      ...category,
      activeParameterDefaultCount: nextCount,
      version: category.version + 1,
      updatedAt: now,
      updatedByUserId: actorUserId
    });
  }

  private withTemplateOptions(
    current: ParameterTemplate,
    fields: ReturnType<typeof validatedTemplateFields>
  ): Omit<
    ParameterTemplate,
    'name' | 'modelType' | 'description' | 'isCheckbox' | 'uniqueScope' | 'version' | 'updatedAt' | 'updatedByUserId'
  > {
    const { unit: _discardedUnit, choices: _discardedChoices, ...requiredFields } = current;
    return {
      ...requiredFields,
      ...(fields.unit === undefined ? {} : { unit: fields.unit }),
      ...(fields.choices === undefined ? {} : { choices: fields.choices })
    };
  }

  private hasActiveTemplateReferences(template: ParameterTemplate): boolean {
    return template.activeCategoryDefaultCount > 0 || template.activePartParameterCount > 0;
  }

  private assertTemplateReferenceCounts(template: ParameterTemplate): void {
    if (
      !Number.isSafeInteger(template.activeCategoryDefaultCount) ||
      template.activeCategoryDefaultCount < 0 ||
      !Number.isSafeInteger(template.activePartParameterCount) ||
      template.activePartParameterCount < 0
    ) {
      throw new DomainError('STATE_CONFLICT', '参数模板活动引用计数异常');
    }
  }

  private async adjustTemplateReferenceCount(
    transaction: CoreTransaction,
    templateId: string,
    field: 'activeCategoryDefaultCount' | 'activePartParameterCount',
    delta: number,
    actorUserId: string,
    now: Date
  ): Promise<void> {
    const template = await transaction.get('parameterTemplates', templateId);
    if (!template || isArchived(template)) {
      throw new DomainError('STATE_CONFLICT', '参数模板不可用');
    }
    this.assertTemplateReferenceCounts(template);
    const nextCount = template[field] + delta;
    if (!Number.isSafeInteger(nextCount) || nextCount < 0) {
      throw new DomainError('STATE_CONFLICT', '参数模板活动引用计数不一致');
    }
    await transaction.set('parameterTemplates', template.id, {
      ...template,
      [field]: nextCount,
      version: template.version + 1,
      updatedAt: now,
      updatedByUserId: actorUserId
    });
  }
}
