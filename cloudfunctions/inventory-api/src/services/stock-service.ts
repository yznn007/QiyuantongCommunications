import { createId, createInternalCode } from '../domain/codes';
import { DomainError } from '../domain/errors';
import type { ItemInstance, StockMovement } from '../domain/types';
import {
  asRecord,
  assertVersion,
  expectedVersion,
  integer,
  movementType,
  optionalCode,
  optionalString,
  requiredString,
  stringArray
} from '../domain/validation';
import type { InventoryRepository } from '../repositories/inventory-repository';
import { serializeInstance, serializeItem, serializeMovement } from './serializers';

function requireRequestId(requestId: string | undefined): string {
  if (!requestId || requestId.length > 128) {
    throw new DomainError('VALIDATION_FAILED', '缺少有效的请求流水号');
  }
  return requestId;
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
      if (item.trackingMode !== 'quantity')
        throw new DomainError('STATE_CONFLICT', '该物品按单台设备管理');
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

  async addDevice(payload: unknown, requestId: string | undefined) {
    const input = asRecord(payload);
    const safeRequestId = requireRequestId(requestId);
    const itemId = requiredString(input.itemId, '缺少物品 ID', 64);
    const externalBarcode = optionalCode(input.externalBarcode);
    if (externalBarcode) {
      const [itemMatch, instanceMatch] = await Promise.all([
        this.repository.findItemByCode(externalBarcode),
        this.repository.findInstanceByCode(externalBarcode)
      ]);
      if (itemMatch || instanceMatch) throw new DomainError('BARCODE_CONFLICT', '条码已被使用');
    }
    const instanceId = createId();
    const result = await this.repository.runTransaction(async (transaction) => {
      const duplicate = await transaction.getMovement(safeRequestId);
      if (duplicate) {
        if (duplicate.itemId !== itemId || duplicate.type !== 'inbound' || !duplicate.instanceId) {
          throw new DomainError('STATE_CONFLICT', '请求流水号已被其他库存操作使用');
        }
        return duplicate;
      }
      const item = await transaction.getItem(itemId);
      if (!item) throw new DomainError('NOT_FOUND', '物品不存在');
      if (!item.enabled) throw new DomainError('STATE_CONFLICT', '物品已停用');
      if (item.trackingMode !== 'serialized')
        throw new DomainError('STATE_CONFLICT', '该物品按数量管理');
      const now = new Date();
      const instance: ItemInstance = {
        id: instanceId,
        itemId,
        internalCode: createInternalCode('DEVICE'),
        ...(externalBarcode ? { externalBarcode } : {}),
        status: 'in_stock',
        imageFileIds: stringArray(input.imageFileIds),
        note: optionalString(input.note, 500),
        version: 1,
        createdAt: now,
        updatedAt: now
      };
      await transaction.saveInstance(instance);
      const movement: StockMovement = {
        id: safeRequestId,
        requestId: safeRequestId,
        itemId,
        instanceId,
        type: 'inbound',
        quantity: 1,
        beforeQuantity: 0,
        afterQuantity: 1,
        note: instance.note,
        occurredAt: now
      };
      await transaction.saveMovement(movement);
      return movement;
    });
    const instance = result.instanceId
      ? await this.repository.getInstance(result.instanceId)
      : null;
    return {
      instance: instance ? serializeInstance(instance) : null,
      movement: serializeMovement(result)
    };
  }

  async moveDevice(payload: unknown, requestId: string | undefined) {
    const input = asRecord(payload);
    const safeRequestId = requireRequestId(requestId);
    const instanceId = requiredString(input.instanceId, '缺少设备 ID', 64);
    const type = movementType(input.type);
    if (type === 'adjustment')
      throw new DomainError('VALIDATION_FAILED', '单台设备仅支持入库或出库');
    const result = await this.repository.runTransaction(async (transaction) => {
      const duplicate = await transaction.getMovement(safeRequestId);
      if (duplicate) {
        if (duplicate.instanceId !== instanceId || duplicate.type !== type) {
          throw new DomainError('STATE_CONFLICT', '请求流水号已被其他库存操作使用');
        }
        return duplicate;
      }
      const instance = await transaction.getInstance(instanceId);
      if (!instance) throw new DomainError('NOT_FOUND', '设备不存在');
      assertVersion(instance.version, expectedVersion(input.expectedVersion));
      const nextStatus = type === 'inbound' ? 'in_stock' : 'out_of_stock';
      if (instance.status === nextStatus)
        throw new DomainError('STATE_CONFLICT', `设备已经${type === 'inbound' ? '在库' : '出库'}`);
      const now = new Date();
      await transaction.saveInstance({
        ...instance,
        status: nextStatus,
        version: instance.version + 1,
        updatedAt: now
      });
      const movement: StockMovement = {
        id: safeRequestId,
        requestId: safeRequestId,
        itemId: instance.itemId,
        instanceId,
        type,
        quantity: 1,
        beforeQuantity: type === 'inbound' ? 0 : 1,
        afterQuantity: type === 'inbound' ? 1 : 0,
        note: optionalString(input.note, 300),
        occurredAt: now
      };
      await transaction.saveMovement(movement);
      return movement;
    });
    const instance = await this.repository.getInstance(instanceId);
    return {
      instance: instance ? serializeInstance(instance) : null,
      movement: serializeMovement(result)
    };
  }

  async updateDevice(payload: unknown) {
    const input = asRecord(payload);
    const id = requiredString(input.id, '缺少设备 ID', 64);
    const current = await this.repository.getInstance(id);
    if (!current) throw new DomainError('NOT_FOUND', '设备不存在');
    assertVersion(current.version, expectedVersion(input.expectedVersion));
    const externalBarcode = optionalCode(input.externalBarcode);
    if (externalBarcode) {
      const [itemMatch, instanceMatch] = await Promise.all([
        this.repository.findItemByCode(externalBarcode),
        this.repository.findInstanceByCode(externalBarcode)
      ]);
      if (itemMatch || (instanceMatch && instanceMatch.id !== id)) {
        throw new DomainError('BARCODE_CONFLICT', '条码已被使用');
      }
    }
    const instance: ItemInstance = {
      id: current.id,
      itemId: current.itemId,
      internalCode: current.internalCode,
      ...(externalBarcode ? { externalBarcode } : {}),
      status: current.status,
      imageFileIds: stringArray(input.imageFileIds),
      note: optionalString(input.note, 500),
      version: current.version + 1,
      createdAt: current.createdAt,
      updatedAt: new Date()
    };
    await this.repository.saveInstance(instance);
    return serializeInstance(instance);
  }
}
