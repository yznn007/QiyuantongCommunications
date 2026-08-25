import { DomainError } from '../domain/errors';
import type { Item, ItemInstance } from '../domain/types';
import type { InventoryRepository } from '../repositories/inventory-repository';

const MAX_ITEM_TRANSACTION_WRITES = 90;

type LegacyTrackingMode = 'quantity' | 'serialized';
type LegacyItem = Item & { trackingMode?: LegacyTrackingMode };

export interface InventoryMigrationPreviewItem {
  itemId: string;
  name: string;
  currentQuantity: number;
  targetQuantity: number;
  instanceCount: number;
  promotedBarcode?: string;
}

export interface InventoryMigrationPreview {
  legacyItemCount: number;
  instanceCount: number;
  items: InventoryMigrationPreviewItem[];
}

export interface InventoryMigrationResult {
  migratedItemCount: number;
  deletedInstanceCount: number;
  failures: Array<{ itemId: string; name: string; message: string }>;
}

function legacyMode(item: Item): LegacyTrackingMode | undefined {
  const mode = (item as LegacyItem).trackingMode;
  return mode === 'quantity' || mode === 'serialized' ? mode : undefined;
}

function withoutLegacyMode(item: Item): Item {
  const current: LegacyItem = { ...item };
  delete current.trackingMode;
  return current;
}

function targetQuantity(item: Item, instances: readonly ItemInstance[]): number {
  if (legacyMode(item) !== 'serialized') return item.quantity;
  return instances.filter(({ status }) => status === 'in_stock').length;
}

function uniqueExternalBarcode(instances: readonly ItemInstance[]): string | undefined {
  const barcodes = [
    ...new Set(
      instances
        .map(({ externalBarcode }) => externalBarcode?.trim())
        .filter((value): value is string => Boolean(value))
    )
  ];
  return barcodes.length === 1 ? barcodes[0] : undefined;
}

function isAffected(item: Item, instances: readonly ItemInstance[]): boolean {
  return Boolean(legacyMode(item)) || instances.length > 0;
}

export class InventoryMigrationService {
  constructor(private readonly repository: InventoryRepository) {}

  async preview(): Promise<InventoryMigrationPreview> {
    const [items, instances] = await Promise.all([
      this.repository.listItems(true),
      this.repository.listInstances()
    ]);
    const instancesByItem = new Map<string, ItemInstance[]>();
    const codeOwners = new Map<string, Set<string>>();
    const addCodeOwner = (code: string | undefined, itemId: string) => {
      const normalized = code?.trim();
      if (!normalized) return;
      const owners = codeOwners.get(normalized) ?? new Set<string>();
      owners.add(itemId);
      codeOwners.set(normalized, owners);
    };
    for (const item of items) {
      addCodeOwner(item.internalCode, item.id);
      addCodeOwner(item.barcode, item.id);
    }
    for (const instance of instances) {
      const entries = instancesByItem.get(instance.itemId) ?? [];
      entries.push(instance);
      instancesByItem.set(instance.itemId, entries);
      addCodeOwner(instance.internalCode, instance.itemId);
      addCodeOwner(instance.externalBarcode, instance.itemId);
    }

    const previewItems: InventoryMigrationPreviewItem[] = [];
    for (const item of items) {
      const itemInstances = instancesByItem.get(item.id) ?? [];
      if (!isAffected(item, itemInstances)) continue;
      const candidate = item.barcode ? undefined : uniqueExternalBarcode(itemInstances);
      const promotedBarcode =
        candidate && codeOwners.get(candidate)?.size === 1 ? candidate : undefined;
      previewItems.push({
        itemId: item.id,
        name: item.name,
        currentQuantity: item.quantity,
        targetQuantity: targetQuantity(item, itemInstances),
        instanceCount: itemInstances.length,
        ...(promotedBarcode ? { promotedBarcode } : {})
      });
    }

    return {
      legacyItemCount: previewItems.length,
      instanceCount: previewItems.reduce((sum, item) => sum + item.instanceCount, 0),
      items: previewItems
    };
  }

  async migrate(): Promise<InventoryMigrationResult> {
    const [preview, allInstances] = await Promise.all([
      this.preview(),
      this.repository.listInstances()
    ]);
    const instanceIdsByItem = new Map<string, string[]>();
    for (const instance of allInstances) {
      const ids = instanceIdsByItem.get(instance.itemId) ?? [];
      ids.push(instance.id);
      instanceIdsByItem.set(instance.itemId, ids);
    }
    let migratedItemCount = 0;
    let deletedInstanceCount = 0;
    const failures: InventoryMigrationResult['failures'] = [];

    for (const previewItem of preview.items) {
      try {
        const result = await this.repository.runTransaction(async (transaction) => {
          const item = await transaction.getItem(previewItem.itemId);
          if (!item) throw new DomainError('NOT_FOUND', '物品不存在');
          const instances = (
            await Promise.all(
              (instanceIdsByItem.get(item.id) ?? []).map((id) => transaction.getInstance(id))
            )
          ).filter((instance): instance is ItemInstance => Boolean(instance));
          if (!isAffected(item, instances)) return { migrated: false, deleted: 0 };
          if (instances.length + 1 > MAX_ITEM_TRANSACTION_WRITES) {
            throw new DomainError(
              'VALIDATION_FAILED',
              `物品“${item.name}”关联的旧单件档案过多，无法在一笔事务内安全迁移`
            );
          }

          const currentCandidate = item.barcode ? undefined : uniqueExternalBarcode(instances);
          const promotedBarcode =
            currentCandidate === previewItem.promotedBarcode ? currentCandidate : undefined;

          const now = new Date();
          const migrated: Item = {
            ...withoutLegacyMode(item),
            ...(promotedBarcode ? { barcode: promotedBarcode } : {}),
            quantity: targetQuantity(item, instances),
            version: item.version + 1,
            updatedAt: now
          };
          await transaction.saveItem(migrated);
          for (const instance of instances) await transaction.deleteInstance(instance.id);
          return { migrated: true, deleted: instances.length };
        });
        if (result.migrated) {
          migratedItemCount += 1;
          deletedInstanceCount += result.deleted;
        }
      } catch (error) {
        failures.push({
          itemId: previewItem.itemId,
          name: previewItem.name,
          message: error instanceof Error ? error.message : '迁移失败'
        });
      }
    }

    return { migratedItemCount, deletedInstanceCount, failures };
  }
}
