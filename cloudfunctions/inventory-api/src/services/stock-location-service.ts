import { randomUUID } from 'node:crypto';
import { CoreAuthorization } from '../auth/core-authorization';
import type { Actor, StockLocation } from '../domain/core-types';
import { DomainError } from '../domain/errors';
import { stablePayloadHash } from '../domain/identity';
import { createMutationCommand, existingMutationResult } from '../domain/mutation-command';
import type {
  CoreInventoryRepository,
  CoreTransaction
} from '../repositories/core-inventory-repository';

export interface SaveStockLocationInput {
  requestId?: string;
  id?: string;
  name: string;
  parentId?: string;
  description?: string;
  isExternal?: boolean;
  isStructural?: boolean;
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

function assertExpectedVersion(actual: number, expected: number | undefined): void {
  if (actual !== expected) {
    throw new DomainError('STATE_CONFLICT', '数据已被修改，请刷新后重试');
  }
}

function withActiveChildCount(
  location: StockLocation,
  delta: number,
  actorUserId: string,
  now: Date
): StockLocation {
  const nextCount = location.activeChildCount + delta;
  if (
    !Number.isSafeInteger(location.activeChildCount) ||
    location.activeChildCount < 0 ||
    !Number.isSafeInteger(nextCount) ||
    nextCount < 0
  ) {
    throw new DomainError('STATE_CONFLICT', '父级库位活动子级计数异常');
  }
  return {
    ...location,
    activeChildCount: nextCount,
    version: location.version + 1,
    updatedAt: now,
    updatedByUserId: actorUserId
  };
}

async function assertNoParentCycle(
  transaction: CoreTransaction,
  locationId: string,
  parent: StockLocation
): Promise<void> {
  const visited = new Set<string>();
  let current: StockLocation | null = parent;
  for (;;) {
    if (current.id === locationId || visited.has(current.id)) {
      throw new DomainError('STATE_CONFLICT', '库位父级关系不能形成环');
    }
    visited.add(current.id);
    if (!current.parentId) return;
    current = await transaction.get('stockLocations', current.parentId);
    if (!current || isArchived(current)) {
      throw new DomainError('STATE_CONFLICT', '库位父级关系不完整');
    }
  }
}

export class StockLocationService {
  private readonly authorization: CoreAuthorization;

  constructor(private readonly repository: CoreInventoryRepository) {
    this.authorization = new CoreAuthorization(repository);
  }

  async listLocations(
    actor: Actor,
    options: { includeArchived?: boolean } = {}
  ): Promise<StockLocation[]> {
    await this.authorization.requireActor(actor, 'stockLocation', 'view');
    const locations = await this.repository.list('stockLocations', {
      orderBy: [
        ['name', 'asc'],
        ['id', 'asc']
      ]
    });
    return options.includeArchived
      ? locations
      : locations.filter((location) => !isArchived(location));
  }

  async saveLocation(actor: Actor, input: SaveStockLocationInput): Promise<StockLocation> {
    const requestId = input.requestId?.trim() || randomUUID();
    const id = input.id ? normalizedRequired(input.id, '库位 ID') : randomUUID();
    const name = normalizedRequired(input.name, '库位名称');
    const parentId = input.parentId?.trim() || undefined;
    const hasParentInput = input.parentId !== undefined;
    const isUpdateIntent = input.expectedVersion !== undefined;
    const currentActor = await this.authorization.requireActor(
      actor,
      'stockLocation',
      isUpdateIntent ? 'change' : 'add'
    );
    const payloadHash = stablePayloadHash({
      action: 'stockLocations.save',
      ...(input.id?.trim() ? { id: input.id.trim() } : {}),
      name,
      ...(parentId === undefined ? {} : { parentId }),
      ...(input.description === undefined ? {} : { description: input.description.trim() }),
      ...(input.isExternal === undefined ? {} : { isExternal: input.isExternal }),
      ...(input.isStructural === undefined ? {} : { isStructural: input.isStructural }),
      ...(input.expectedVersion === undefined ? {} : { expectedVersion: input.expectedVersion })
    });

    return this.repository.runTransaction(async (transaction) => {
      const replay = existingMutationResult<StockLocation>(
        await transaction.get('mutationCommands', requestId),
        'stockLocations.save',
        payloadHash,
        currentActor
      );
      if (replay) return replay;
      const current = await transaction.get('stockLocations', id);
      if (current) {
        if (!isUpdateIntent) {
          throw new DomainError('STATE_CONFLICT', '库位已存在，请携带版本号更新');
        }
        if (isArchived(current)) {
          throw new DomainError('ARCHIVE_CONFLICT', '已归档库位不能修改');
        }
        assertExpectedVersion(current.version, input.expectedVersion);
        if (hasParentInput && parentId !== current.parentId) {
          throw new DomainError('VALIDATION_FAILED', '请使用重挂操作变更父级库位');
        }
        const isStructural = input.isStructural ?? current.isStructural;
        if (
          !Number.isSafeInteger(current.activeStockItemCount) ||
          current.activeStockItemCount < 0
        ) {
          throw new DomainError('STATE_CONFLICT', '库位活动库存计数异常');
        }
        if (isStructural && current.activeStockItemCount > 0) {
          throw new DomainError('STATE_CONFLICT', '结构库位不能包含活动库存');
        }
        const now = new Date();
        const updated: StockLocation = {
          ...current,
          name,
          description: input.description?.trim() ?? current.description,
          isExternal: input.isExternal ?? current.isExternal,
          isStructural,
          version: current.version + 1,
          updatedAt: now,
          updatedByUserId: currentActor.userId
        };
        await transaction.set('stockLocations', id, updated);
        await transaction.set(
          'mutationCommands',
          requestId,
          createMutationCommand(
            requestId,
            'stockLocations.save',
            payloadHash,
            currentActor,
            updated,
            now
          )
        );
        return updated;
      }
      if (isUpdateIntent) {
        throw new DomainError('STATE_CONFLICT', '待更新库位不存在，请刷新后重试');
      }
      if (parentId === id) {
        throw new DomainError('STATE_CONFLICT', '库位不能以自身为父级');
      }

      const parent = parentId ? await transaction.get('stockLocations', parentId) : null;
      if (parentId && (!parent || isArchived(parent))) {
        throw new DomainError('NOT_FOUND', '父级库位不存在或已归档');
      }

      const now = new Date();
      const location: StockLocation = {
        id,
        name,
        ...(parentId ? { parentId } : {}),
        description: input.description?.trim() ?? '',
        isExternal: input.isExternal ?? false,
        isStructural: input.isStructural ?? false,
        activeChildCount: 0,
        activeStockItemCount: 0,
        version: 1,
        createdAt: now,
        createdByUserId: currentActor.userId,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('stockLocations', id, location);
      if (parent) {
        await transaction.set(
          'stockLocations',
          parent.id,
          withActiveChildCount(parent, 1, currentActor.userId, now)
        );
      }
      await transaction.set(
        'mutationCommands',
        requestId,
        createMutationCommand(
          requestId,
          'stockLocations.save',
          payloadHash,
          currentActor,
          location,
          now
        )
      );
      return location;
    });
  }

  async reparentLocation(
    actor: Actor,
    id: string,
    parentId: string | undefined,
    expectedVersion: number
  ): Promise<StockLocation> {
    const locationId = normalizedRequired(id, '库位 ID');
    const nextParentId = parentId?.trim() || undefined;
    const currentActor = await this.authorization.requireActor(actor, 'stockLocation', 'change');
    return this.repository.runTransaction(async (transaction) => {
      const location = await transaction.get('stockLocations', locationId);
      if (!location) throw new DomainError('NOT_FOUND', '库位不存在');
      if (isArchived(location)) throw new DomainError('ARCHIVE_CONFLICT', '已归档库位不能重挂');
      assertExpectedVersion(location.version, expectedVersion);
      if (nextParentId === location.parentId) {
        throw new DomainError('STATE_CONFLICT', '库位父级未发生变化');
      }
      if (nextParentId === locationId) {
        throw new DomainError('STATE_CONFLICT', '库位不能以自身为父级');
      }

      const [oldParent, nextParent] = await Promise.all([
        location.parentId
          ? transaction.get('stockLocations', location.parentId)
          : Promise.resolve(null),
        nextParentId ? transaction.get('stockLocations', nextParentId) : Promise.resolve(null)
      ]);
      if (location.parentId && (!oldParent || isArchived(oldParent))) {
        throw new DomainError('STATE_CONFLICT', '原父级库位不存在或已归档');
      }
      if (nextParentId && (!nextParent || isArchived(nextParent))) {
        throw new DomainError('NOT_FOUND', '新父级库位不存在或已归档');
      }
      if (nextParent) await assertNoParentCycle(transaction, location.id, nextParent);

      const now = new Date();
      const withoutParent = { ...location };
      delete withoutParent.parentId;
      const moved: StockLocation = {
        ...withoutParent,
        ...(nextParentId ? { parentId: nextParentId } : {}),
        version: location.version + 1,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      if (oldParent) {
        await transaction.set(
          'stockLocations',
          oldParent.id,
          withActiveChildCount(oldParent, -1, currentActor.userId, now)
        );
      }
      if (nextParent) {
        await transaction.set(
          'stockLocations',
          nextParent.id,
          withActiveChildCount(nextParent, 1, currentActor.userId, now)
        );
      }
      await transaction.set('stockLocations', moved.id, moved);
      return moved;
    });
  }

  async archiveLocation(
    actor: Actor,
    id: string,
    expectedVersion: number,
    reason: string
  ): Promise<StockLocation> {
    const locationId = normalizedRequired(id, '库位 ID');
    const archiveReason = normalizedRequired(reason, '归档原因');
    const currentActor = await this.authorization.requireActor(actor, 'stockLocation', 'delete');
    return this.repository.runTransaction(async (transaction) => {
      const location = await transaction.get('stockLocations', locationId);
      if (!location) throw new DomainError('NOT_FOUND', '库位不存在');
      if (isArchived(location)) throw new DomainError('ARCHIVE_CONFLICT', '库位已归档');
      assertExpectedVersion(location.version, expectedVersion);
      if (
        !Number.isSafeInteger(location.activeStockItemCount) ||
        !Number.isSafeInteger(location.activeChildCount) ||
        location.activeStockItemCount < 0 ||
        location.activeChildCount < 0
      ) {
        throw new DomainError('STATE_CONFLICT', '库位活动关联计数异常');
      }
      if (location.activeStockItemCount > 0 || location.activeChildCount > 0) {
        throw new DomainError('ARCHIVE_CONFLICT', '有活动库存或子级的库位不能归档');
      }

      const parent = location.parentId
        ? await transaction.get('stockLocations', location.parentId)
        : null;
      if (location.parentId && (!parent || isArchived(parent))) {
        throw new DomainError('STATE_CONFLICT', '父级库位不存在或已归档');
      }
      const now = new Date();
      const archived: StockLocation = {
        ...location,
        archivedAt: now,
        archivedByUserId: currentActor.userId,
        archiveReason,
        version: location.version + 1,
        updatedAt: now,
        updatedByUserId: currentActor.userId
      };
      await transaction.set('stockLocations', archived.id, archived);
      if (parent) {
        await transaction.set(
          'stockLocations',
          parent.id,
          withActiveChildCount(parent, -1, currentActor.userId, now)
        );
      }
      return archived;
    });
  }
}
