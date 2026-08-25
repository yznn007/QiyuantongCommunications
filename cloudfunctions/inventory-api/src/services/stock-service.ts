import { DomainError } from '../domain/errors';
import type { Item, StockMovement } from '../domain/types';
import {
  asRecord,
  assertVersion,
  expectedVersion,
  integer,
  movementType,
  optionalString,
  requiredString
} from '../domain/validation';
import type { InventoryRepository } from '../repositories/inventory-repository';
import { serializeItem, serializeMovement } from './serializers';

function requireRequestId(requestId: string | undefined): string {
  if (!requestId || requestId.length > 128) {
    throw new DomainError('VALIDATION_FAILED', '缺少有效的请求流水号');
  }
  return requestId;
}

interface BatchQuantityEntry {
  itemId: string;
  quantity: number;
  expectedVersion?: number;
}

interface BatchQuantityMutation {
  item: Item;
  movement: StockMovement;
}

export class StockService {
  constructor(private readonly repository: InventoryRepository) {}

  async changeQuantity(payload: unknown, requestId: string | undefined) {
    const input = asRecord(payload);
    const safeRequestId = requireRequestId(requestId);
    const itemId = requiredString(input.itemId, '缺少物品 ID', 64);
    const type = movementType(input.type);
    const amount = integer(input.quantity, '数量必须是非负整数');
    const note = optionalString(input.note, 300);
    if (type !== 'adjustment' && amount === 0)
      throw new DomainError('VALIDATION_FAILED', '数量必须大于 0');
    if (type === 'adjustment' && !note)
      throw new DomainError('VALIDATION_FAILED', '库存调整必须填写原因');

    const result = await this.repository.runTransaction(async (transaction) => {
      const duplicate = await transaction.getMovement(safeRequestId);
      if (duplicate) {
        if (duplicate.itemId !== itemId || duplicate.type !== type || duplicate.instanceId) {
          throw new DomainError('STATE_CONFLICT', '请求流水号已被其他库存操作使用');
        }
        return duplicate;
      }
      const item = await transaction.getItem(itemId);
      if (!item) throw new DomainError('NOT_FOUND', '物品不存在');
      if (!item.enabled) throw new DomainError('STATE_CONFLICT', '物品已停用');
      assertVersion(item.version, expectedVersion(input.expectedVersion));
      const before = item.quantity;
      const after =
        type === 'inbound' ? before + amount : type === 'outbound' ? before - amount : amount;
      if (after < 0) throw new DomainError('STOCK_INSUFFICIENT', '库存不足，无法出库');
      const now = new Date();
      await transaction.saveItem({
        ...item,
        quantity: after,
        version: item.version + 1,
        updatedAt: now
      });
      const movement: StockMovement = {
        id: safeRequestId,
        requestId: safeRequestId,
        itemId,
        type,
        quantity: type === 'adjustment' ? Math.abs(after - before) : amount,
        beforeQuantity: before,
        afterQuantity: after,
        note,
        occurredAt: now
      };
      await transaction.saveMovement(movement);
      return movement;
    });
    const item = await this.repository.getItem(itemId);
    return { item: item ? serializeItem(item) : null, movement: serializeMovement(result) };
  }

  async changeBatchQuantity(payload: unknown, requestId: string | undefined) {
    const input = asRecord(payload);
    const safeRequestId = requireRequestId(requestId);
    if (safeRequestId.length > 120) {
      throw new DomainError('VALIDATION_FAILED', '请求流水号过长');
    }
    const type = movementType(input.type);
    if (type === 'adjustment') {
      throw new DomainError('VALIDATION_FAILED', '库存操作类型错误');
    }
    if (!Array.isArray(input.entries) || input.entries.length === 0) {
      throw new DomainError('VALIDATION_FAILED', '请选择物品');
    }
    if (input.entries.length > 50) {
      throw new DomainError('VALIDATION_FAILED', '单次最多操作 50 个物品');
    }
    const entries: BatchQuantityEntry[] = input.entries.map((value) => {
      const entry = asRecord(value);
      const version = expectedVersion(entry.expectedVersion);
      return {
        itemId: requiredString(entry.itemId, '缺少物品 ID', 64),
        quantity: integer(entry.quantity, '数量必须大于 0', 1),
        ...(version === undefined ? {} : { expectedVersion: version })
      };
    });
    if (new Set(entries.map(({ itemId }) => itemId)).size !== entries.length) {
      throw new DomainError('VALIDATION_FAILED', '不能重复选择同一物品');
    }
    const note = optionalString(input.note, 300);
    const movementIds = entries.map((_, index) => `${safeRequestId}:${String(index + 1)}`);

    const movements = await this.repository.runTransaction(async (transaction) => {
      const duplicates: Array<StockMovement | null> = [];
      for (const movementId of movementIds) {
        duplicates.push(await transaction.getMovement(movementId));
      }
      if (duplicates.some(Boolean)) {
        if (duplicates.some((movement) => !movement)) {
          throw new DomainError('STATE_CONFLICT', '批次流水状态不完整，请刷新后重试');
        }
        return duplicates.map((movement, index) => {
          const entry = entries[index];
          if (
            !movement ||
            !entry ||
            movement.itemId !== entry.itemId ||
            movement.type !== type ||
            movement.quantity !== entry.quantity ||
            movement.instanceId
          ) {
            throw new DomainError('STATE_CONFLICT', '请求流水号已被其他库存操作使用');
          }
          return movement;
        });
      }

      const now = new Date();
      const mutations: BatchQuantityMutation[] = [];
      for (const [index, entry] of entries.entries()) {
        const item = await transaction.getItem(entry.itemId);
        if (!item) throw new DomainError('NOT_FOUND', '物品不存在');
        if (!item.enabled) throw new DomainError('STATE_CONFLICT', '物品已停用');
        assertVersion(item.version, entry.expectedVersion);
        const before = item.quantity;
        const after = type === 'inbound' ? before + entry.quantity : before - entry.quantity;
        if (after < 0) throw new DomainError('STOCK_INSUFFICIENT', '库存不足，无法出库');
        const movementId = movementIds[index];
        if (!movementId) throw new DomainError('INTERNAL_ERROR', '批次流水生成失败');
        mutations.push({
          item: {
            ...item,
            quantity: after,
            version: item.version + 1,
            updatedAt: now
          },
          movement: {
            id: movementId,
            requestId: movementId,
            itemId: item.id,
            type,
            quantity: entry.quantity,
            beforeQuantity: before,
            afterQuantity: after,
            note,
            occurredAt: now
          }
        });
      }
      for (const mutation of mutations) {
        await transaction.saveItem(mutation.item);
        await transaction.saveMovement(mutation.movement);
      }
      return mutations.map(({ movement }) => movement);
    });

    const resultEntries = await Promise.all(
      movements.map(async (movement) => {
        const item = await this.repository.getItem(movement.itemId);
        if (!item) throw new DomainError('NOT_FOUND', '物品不存在');
        return {
          item: serializeItem(item),
          movement: serializeMovement(movement)
        };
      })
    );
    return { type, entries: resultEntries };
  }
}
