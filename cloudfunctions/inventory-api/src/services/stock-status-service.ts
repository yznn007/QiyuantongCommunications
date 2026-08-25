import { CoreAuthorization } from '../auth/core-authorization';
import type { Actor, InventoryMeta, StockStatus } from '../domain/core-types';
import { DomainError } from '../domain/errors';
import type {
  CoreInventoryRepository,
  CoreTransaction
} from '../repositories/core-inventory-repository';

const STATUS_SEED_ID = 'statusSeed';
const STATUS_DEFAULT_ID = 'stockStatusDefault';

export interface StockStatusSeedResult {
  seeded: boolean;
  available: StockStatus;
  quarantine: StockStatus;
}

export interface SaveStockStatusInput {
  code: string;
  name: string;
  color?: string;
  isAvailable?: boolean;
  isDefault?: boolean;
  expectedVersion?: number;
}

function isArchived(record: { archivedAt?: Date }): boolean {
  return record.archivedAt !== undefined;
}

function normalizedRequired(value: string, label: string): string {
  const normalized = value.trim();
  if (!normalized) throw new DomainError('VALIDATION_FAILED', `${label}不能为空`);
  return normalized;
}

function normalizedCode(value: string): string {
  const code = normalizedRequired(value, '库存状态代码').toLowerCase();
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(code)) {
    throw new DomainError('VALIDATION_FAILED', '库存状态代码只能使用小写字母、数字和连字符');
  }
  return code;
}

function assertExpectedVersion(actual: number, expected: number | undefined): void {
  if (actual !== expected) {
    throw new DomainError('STATE_CONFLICT', '数据已被修改，请刷新后重试');
  }
}

export class StockStatusService {
  private readonly authorization: CoreAuthorization;

  constructor(private readonly repository: CoreInventoryRepository) {
    this.authorization = new CoreAuthorization(repository);
  }

  private async setDefaultStatus(
    transaction: CoreTransaction,
    code: string,
    actorUserId: string,
    now: Date
  ): Promise<void> {
    const defaultMeta = await transaction.get('inventoryMeta', STATUS_DEFAULT_ID);
    if (!defaultMeta) {
      const created: InventoryMeta = {
        id: STATUS_DEFAULT_ID,
        defaultStockStatusCode: code,
        version: 1,
        createdAt: now,
        createdByUserId: actorUserId,
        updatedAt: now,
        updatedByUserId: actorUserId
      };
      await transaction.set('inventoryMeta', created.id, created);
      return;
    }

    const previousCode = defaultMeta.defaultStockStatusCode;
    if (!previousCode) {
      throw new DomainError('STATE_CONFLICT', '默认库存状态指针不完整');
    }
    if (previousCode === code) return;

    const previous = await transaction.get('stockStatuses', previousCode);
    if (!previous || isArchived(previous) || !previous.isDefault) {
      throw new DomainError('STATE_CONFLICT', '默认库存状态指针与状态不一致');
    }
    const cleared: StockStatus = {
      ...previous,
      isDefault: false,
      version: previous.version + 1,
      updatedAt: now,
      updatedByUserId: actorUserId
    };
    const updatedMeta: InventoryMeta = {
      ...defaultMeta,
      defaultStockStatusCode: code,
      version: defaultMeta.version + 1,
      updatedAt: now,
      updatedByUserId: actorUserId
    };
    await transaction.set('stockStatuses', cleared.id, cleared);
    await transaction.set('inventoryMeta', updatedMeta.id, updatedMeta);
  }

  async listStatuses(
    actor: Actor,
    options: { includeArchived?: boolean } = {}
  ): Promise<StockStatus[]> {
    await this.authorization.requireActor(actor, 'stockStatus', 'view');
    const statuses = await this.repository.list('stockStatuses', {
      orderBy: [
        ['code', 'asc'],
        ['id', 'asc']
      ]
    });
    return options.includeArchived ? statuses : statuses.filter((status) => !isArchived(status));
  }

  async saveStatus(actor: Actor, input: SaveStockStatusInput): Promise<StockStatus> {
    const code = normalizedCode(input.code);
    const name = normalizedRequired(input.name, '库存状态名称');
    const currentActor = await this.authorization.requireActor(
      actor,
      'stockStatus',
      input.expectedVersion === undefined ? 'add' : 'change'
    );
    return this.repository.runTransaction(async (transaction) => {
      const current = await transaction.get('stockStatuses', code);
      const now = new Date();
      if (current) {
        if (input.expectedVersion === undefined) {
          throw new DomainError('STATE_CONFLICT', '库存状态已存在，请使用当前版本修改');
        }
        if (isArchived(current)) {
          throw new DomainError('ARCHIVE_CONFLICT', '已归档库存状态不能修改');
        }
        assertExpectedVersion(current.version, input.expectedVersion);
        const isDefault = input.isDefault ?? current.isDefault;
        const defaultMeta = await transaction.get('inventoryMeta', STATUS_DEFAULT_ID);
        if (!isDefault && defaultMeta?.defaultStockStatusCode === code) {
          throw new DomainError('STATE_CONFLICT', '当前默认库存状态不能取消');
        }
        const updated: StockStatus = {
          ...current,
          name,
          color:
            input.color === undefined ? current.color : normalizedRequired(input.color, '状态颜色'),
          isAvailable: input.isAvailable ?? current.isAvailable,
          isDefault,
          version: current.version + 1,
          updatedAt: now,
          updatedByUserId: currentActor.userId
        };
        await transaction.set('stockStatuses', code, updated);
        if (isDefault) {
          await this.setDefaultStatus(transaction, code, currentActor.userId, now);
        }
        return updated;
      }
      if (input.expectedVersion !== undefined) {
        throw new DomainError('STATE_CONFLICT', '库存状态不存在，请刷新后重试');
      }
      const status: StockStatus = {
        id: code,
        code,
        name,
        color: input.color === undefined ? '#607D8B' : normalizedRequired(input.color, '状态颜色'),
        isAvailable: input.isAvailable ?? true,
        isDefault: input.isDefault ?? false,
        activeStockItemCount: 0,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('stockStatuses', code, status);
      if (status.isDefault) {
        await this.setDefaultStatus(transaction, code, currentActor.userId, now);
      }
      return status;
    });
  }

  async archiveStatus(
    actor: Actor,
    code: string,
    expectedVersion: number,
    reason: string
  ): Promise<StockStatus> {
    const statusCode = normalizedCode(code);
    const archiveReason = normalizedRequired(reason, '归档原因');
    const currentActor = await this.authorization.requireActor(actor, 'stockStatus', 'delete');
    return this.repository.runTransaction(async (transaction) => {
      const status = await transaction.get('stockStatuses', statusCode);
      const defaultMeta = await transaction.get('inventoryMeta', STATUS_DEFAULT_ID);
      if (!status) throw new DomainError('NOT_FOUND', '库存状态不存在');
      if (isArchived(status)) throw new DomainError('ARCHIVE_CONFLICT', '库存状态已归档');
      assertExpectedVersion(status.version, expectedVersion);
      if (defaultMeta?.defaultStockStatusCode === statusCode) {
        throw new DomainError('ARCHIVE_CONFLICT', '当前默认库存状态不能归档');
      }
      if (status.isDefault) {
        throw new DomainError('STATE_CONFLICT', '默认库存状态指针与状态不一致');
      }
      if (!Number.isSafeInteger(status.activeStockItemCount) || status.activeStockItemCount < 0) {
        throw new DomainError('STATE_CONFLICT', '库存状态活动库存计数异常');
      }
      if (status.activeStockItemCount > 0) {
        throw new DomainError('ARCHIVE_CONFLICT', '有活动库存的状态不能归档');
      }
      const now = new Date();
      const archived: StockStatus = {
        ...status,
        archivedAt: now,
        archivedByUserId: currentActor.userId,
        archiveReason,
        version: status.version + 1,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('stockStatuses', archived.id, archived);
      return archived;
    });
  }

  async seedDefaults(actor: Actor): Promise<StockStatusSeedResult> {
    const currentActor = await this.authorization.requireActor(actor, 'stockStatus', 'add');
    return this.repository.runTransaction(async (transaction) => {
      const meta = await transaction.get('inventoryMeta', STATUS_SEED_ID);
      const [defaultMeta, existingAvailable, existingQuarantine] = await Promise.all([
        transaction.get('inventoryMeta', STATUS_DEFAULT_ID),
        transaction.get('stockStatuses', 'available'),
        transaction.get('stockStatuses', 'quarantine')
      ]);
      if (meta) {
        if (
          !defaultMeta ||
          defaultMeta.defaultStockStatusCode !== 'available' ||
          !existingAvailable ||
          isArchived(existingAvailable) ||
          !existingAvailable.isAvailable ||
          !existingAvailable.isDefault ||
          !existingQuarantine ||
          isArchived(existingQuarantine) ||
          existingQuarantine.isAvailable ||
          existingQuarantine.isDefault
        ) {
          throw new DomainError('STATE_CONFLICT', '库存状态种子记录不完整');
        }
        return {
          seeded: false,
          available: existingAvailable,
          quarantine: existingQuarantine
        };
      }
      if (defaultMeta || existingAvailable || existingQuarantine) {
        throw new DomainError('STATE_CONFLICT', '库存状态种子记录冲突');
      }

      const now = new Date();
      const available: StockStatus = {
        id: 'available',
        code: 'available',
        name: '可用',
        color: '#2E7D32',
        isAvailable: true,
        isDefault: true,
        activeStockItemCount: 0,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      const quarantine: StockStatus = {
        id: 'quarantine',
        code: 'quarantine',
        name: '隔离',
        color: '#ED6C02',
        isAvailable: false,
        isDefault: false,
        activeStockItemCount: 0,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      const seedMeta: InventoryMeta = {
        id: STATUS_SEED_ID,
        statusSeedVersion: 1,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      const defaultMetaRecord: InventoryMeta = {
        id: STATUS_DEFAULT_ID,
        defaultStockStatusCode: available.code,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('stockStatuses', available.id, available);
      await transaction.set('stockStatuses', quarantine.id, quarantine);
      await transaction.set('inventoryMeta', seedMeta.id, seedMeta);
      await transaction.set('inventoryMeta', defaultMetaRecord.id, defaultMetaRecord);
      return { seeded: true, available, quarantine };
    });
  }
}
