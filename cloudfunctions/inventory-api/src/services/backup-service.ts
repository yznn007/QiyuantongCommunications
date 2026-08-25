import { createHash } from 'node:crypto';
import { DomainError } from '../domain/errors';
import type { Category, Item, ItemInstance, StockMovement } from '../domain/types';
import {
  asRecord,
  integer,
  itemIconName,
  optionalString,
  requiredString,
  stringArray
} from '../domain/validation';
import type {
  InventoryRepository,
  InventoryTransaction
} from '../repositories/inventory-repository';
import { initializeCatalogRegistry } from './catalog-service';
import {
  serializeCategory,
  serializeInstance,
  serializeItem,
  serializeMovement
} from './serializers';

type BackupKind = 'category' | 'item' | 'instance' | 'movement';
type ChangeStatus = 'added' | 'removed' | 'conflicted';
type ImportMode = 'merge' | 'replace';
type ConflictChoice = 'current' | 'backup';
type LegacyTrackingMode = 'quantity' | 'serialized';
type LegacyBackupItem = Item & { trackingMode?: LegacyTrackingMode };

type BackupCategory = ReturnType<typeof serializeCategory>;
type BackupItem = ReturnType<typeof serializeItem>;
type BackupInstance = ReturnType<typeof serializeInstance>;
type BackupMovement = ReturnType<typeof serializeMovement>;
type BackupRecord = BackupCategory | BackupItem | BackupInstance | BackupMovement;

interface InventorySnapshot {
  categories: Category[];
  items: Item[];
  instances: ItemInstance[];
  movements: StockMovement[];
}

export interface InventoryBackup {
  format: 'qyt-inventory-backup';
  schemaVersion: 1;
  generatedAt: string;
  data: {
    categories: BackupCategory[];
    items: BackupItem[];
    instances: BackupInstance[];
    movements: BackupMovement[];
  };
}

export const MAX_BACKUP_RESTORE_OPERATIONS = 90;

interface BackupChange {
  key: string;
  kind: BackupKind;
  id: string;
  name: string;
  status: ChangeStatus;
}

interface BackupComparison {
  currentSignature: string;
  backupSignature: string;
  summary: { added: number; removed: number; conflicted: number; unchanged: number };
  changes: BackupChange[];
  conflicts: BackupChange[];
}

interface EntityRecord<T extends BackupRecord = BackupRecord> {
  key: string;
  kind: BackupKind;
  id: string;
  name: string;
  value: T;
}

function requiredBoolean(value: unknown, message: string): boolean {
  if (typeof value !== 'boolean') throw new DomainError('VALIDATION_FAILED', message);
  return value;
}

function requiredDate(value: unknown, message: string): Date {
  if (typeof value !== 'string') throw new DomainError('VALIDATION_FAILED', message);
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new DomainError('VALIDATION_FAILED', message);
  return date;
}

function requiredArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new DomainError('VALIDATION_FAILED', `${label}格式错误`);
  }
  return value;
}

function optionalIdentifier(value: unknown): string | undefined {
  const result = optionalString(value, 128);
  return result || undefined;
}

function parseCategory(value: unknown): Category {
  const input = asRecord(value);
  const level = integer(input.level, '分类层级错误', 1);
  if (level !== 1 && level !== 2) throw new DomainError('VALIDATION_FAILED', '分类层级错误');
  const parentId = optionalIdentifier(input.parentId);
  return {
    id: requiredString(input.id, '分类 ID 无效', 64),
    name: requiredString(input.name, '分类名称无效', 50),
    level,
    ...(parentId ? { parentId } : {}),
    sortOrder: integer(input.sortOrder, '分类排序无效'),
    enabled: requiredBoolean(input.enabled, '分类状态无效'),
    version: integer(input.version, '分类版本无效', 1),
    createdAt: requiredDate(input.createdAt, '分类创建时间无效'),
    updatedAt: requiredDate(input.updatedAt, '分类更新时间无效')
  };
}

function parseItem(value: unknown): Item {
  const input = asRecord(value);
  const trackingMode = input.trackingMode;
  if (trackingMode !== undefined && trackingMode !== 'quantity' && trackingMode !== 'serialized') {
    throw new DomainError('VALIDATION_FAILED', '物品库存类型无效');
  }
  const barcode = optionalIdentifier(input.barcode);
  return {
    id: requiredString(input.id, '物品 ID 无效', 64),
    name: requiredString(input.name, '物品名称无效', 80),
    iconName: itemIconName(input.iconName),
    categoryId: requiredString(input.categoryId, '物品分类无效', 64),
    unit: requiredString(input.unit, '物品单位无效', 20),
    internalCode: requiredString(input.internalCode, '物品编号无效', 128),
    ...(barcode ? { barcode } : {}),
    quantity: integer(input.quantity, '物品数量无效'),
    imageFileIds: stringArray(input.imageFileIds),
    note: optionalString(input.note, 500),
    enabled: requiredBoolean(input.enabled, '物品状态无效'),
    version: integer(input.version, '物品版本无效', 1),
    createdAt: requiredDate(input.createdAt, '物品创建时间无效'),
    updatedAt: requiredDate(input.updatedAt, '物品更新时间无效'),
    ...(trackingMode ? { trackingMode } : {})
  };
}

function parseInstance(value: unknown): ItemInstance {
  const input = asRecord(value);
  const status = input.status;
  if (status !== 'in_stock' && status !== 'out_of_stock') {
    throw new DomainError('VALIDATION_FAILED', '单件状态无效');
  }
  const externalBarcode = optionalIdentifier(input.externalBarcode);
  return {
    id: requiredString(input.id, '单件 ID 无效', 64),
    itemId: requiredString(input.itemId, '单件物品 ID 无效', 64),
    internalCode: requiredString(input.internalCode, '单件编号无效', 128),
    ...(externalBarcode ? { externalBarcode } : {}),
    status,
    imageFileIds: stringArray(input.imageFileIds),
    note: optionalString(input.note, 500),
    version: integer(input.version, '单件版本无效', 1),
    createdAt: requiredDate(input.createdAt, '单件创建时间无效'),
    updatedAt: requiredDate(input.updatedAt, '单件更新时间无效')
  };
}

function parseMovement(value: unknown): StockMovement {
  const input = asRecord(value);
  const type = input.type;
  if (type !== 'inbound' && type !== 'outbound' && type !== 'adjustment') {
    throw new DomainError('VALIDATION_FAILED', '流水类型无效');
  }
  const instanceId = optionalIdentifier(input.instanceId);
  return {
    id: requiredString(input.id, '流水 ID 无效', 128),
    requestId: requiredString(input.requestId, '流水请求号无效', 128),
    itemId: requiredString(input.itemId, '流水物品 ID 无效', 64),
    ...(instanceId ? { instanceId } : {}),
    type,
    quantity: integer(input.quantity, '流水数量无效'),
    beforeQuantity: integer(input.beforeQuantity, '流水原数量无效'),
    afterQuantity: integer(input.afterQuantity, '流水新数量无效'),
    note: optionalString(input.note, 300),
    occurredAt: requiredDate(input.occurredAt, '流水时间无效')
  };
}

function assertUnique<T extends { id: string }>(entries: T[], label: string): void {
  if (new Set(entries.map(({ id }) => id)).size !== entries.length) {
    throw new DomainError('VALIDATION_FAILED', `${label} ID 重复`);
  }
}

function validateRelations(snapshot: InventorySnapshot): void {
  const categoryIds = new Set(snapshot.categories.map(({ id }) => id));
  const itemIds = new Set(snapshot.items.map(({ id }) => id));
  for (const category of snapshot.categories) {
    if (category.parentId && !categoryIds.has(category.parentId)) {
      throw new DomainError('VALIDATION_FAILED', `分类“${category.name}”的上级不存在`);
    }
  }
  for (const item of snapshot.items) {
    if (!categoryIds.has(item.categoryId)) {
      throw new DomainError('VALIDATION_FAILED', `物品“${item.name}”的分类不存在`);
    }
  }
  for (const instance of snapshot.instances) {
    if (!itemIds.has(instance.itemId)) {
      throw new DomainError('VALIDATION_FAILED', `单件“${instance.internalCode}”的物品不存在`);
    }
  }
  for (const movement of snapshot.movements) {
    if (!itemIds.has(movement.itemId)) {
      throw new DomainError('VALIDATION_FAILED', '库存流水关联的物品不存在');
    }
  }
}

function legacyTrackingMode(item: Item): LegacyTrackingMode | undefined {
  const mode = (item as LegacyBackupItem).trackingMode;
  return mode === 'quantity' || mode === 'serialized' ? mode : undefined;
}

function stripLegacyTrackingMode(item: Item): Item {
  const current: LegacyBackupItem = { ...item };
  delete current.trackingMode;
  return current;
}

function normalizeSnapshot(snapshot: InventorySnapshot): InventorySnapshot {
  const instancesByItem = new Map<string, ItemInstance[]>();
  for (const instance of snapshot.instances) {
    const entries = instancesByItem.get(instance.itemId) ?? [];
    entries.push(instance);
    instancesByItem.set(instance.itemId, entries);
  }
  const items = snapshot.items.map((item) => {
    const instances = instancesByItem.get(item.id) ?? [];
    const mode = legacyTrackingMode(item);
    const quantity =
      mode === 'serialized'
        ? instances.filter(({ status }) => status === 'in_stock').length
        : item.quantity;
    const externalBarcodes = [
      ...new Set(
        instances
          .map(({ externalBarcode }) => externalBarcode?.trim())
          .filter((value): value is string => Boolean(value))
      )
    ];
    const promotedBarcode =
      !item.barcode && externalBarcodes.length === 1 ? externalBarcodes[0] : '';
    return {
      ...stripLegacyTrackingMode(item),
      ...(promotedBarcode ? { barcode: promotedBarcode } : {}),
      quantity
    };
  });
  return { categories: snapshot.categories, items, instances: [], movements: snapshot.movements };
}

function parseBackup(value: unknown): { backup: InventoryBackup; snapshot: InventorySnapshot } {
  const input = asRecord(value);
  if (input.format !== 'qyt-inventory-backup' || input.schemaVersion !== 1) {
    throw new DomainError('VALIDATION_FAILED', '不是受支持的启源通库存备份');
  }
  const data = asRecord(input.data);
  const rawSnapshot: InventorySnapshot = {
    categories: requiredArray(data.categories, '分类').map(parseCategory),
    items: requiredArray(data.items, '物品').map(parseItem),
    instances: requiredArray(data.instances, '单件').map(parseInstance),
    movements: requiredArray(data.movements, '流水').map(parseMovement)
  };
  const total =
    rawSnapshot.categories.length +
    rawSnapshot.items.length +
    rawSnapshot.instances.length +
    rawSnapshot.movements.length;
  if (total > 5000) throw new DomainError('VALIDATION_FAILED', '备份记录不能超过 5000 条');
  assertUnique(rawSnapshot.categories, '分类');
  assertUnique(rawSnapshot.items, '物品');
  assertUnique(rawSnapshot.instances, '单件');
  assertUnique(rawSnapshot.movements, '流水');
  validateRelations(rawSnapshot);
  const snapshot = normalizeSnapshot(rawSnapshot);
  return {
    backup: serializeSnapshot(snapshot, requiredDate(input.generatedAt, '备份时间无效')),
    snapshot
  };
}

function serializeSnapshot(snapshot: InventorySnapshot, generatedAt = new Date()): InventoryBackup {
  return {
    format: 'qyt-inventory-backup',
    schemaVersion: 1,
    generatedAt: generatedAt.toISOString(),
    data: {
      categories: [...snapshot.categories]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map(serializeCategory),
      items: [...snapshot.items]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((entry) => serializeItem(entry)),
      instances: [...snapshot.instances]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map(serializeInstance),
      movements: [...snapshot.movements]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map(serializeMovement)
    }
  };
}

function entityRecords(backup: InventoryBackup): EntityRecord[] {
  return [
    ...backup.data.categories.map((value) => ({
      key: `category:${value.id}`,
      kind: 'category' as const,
      id: value.id,
      name: value.name,
      value
    })),
    ...backup.data.items.map((value) => ({
      key: `item:${value.id}`,
      kind: 'item' as const,
      id: value.id,
      name: value.name,
      value
    })),
    ...backup.data.instances.map((value) => ({
      key: `instance:${value.id}`,
      kind: 'instance' as const,
      id: value.id,
      name: value.internalCode,
      value
    })),
    ...backup.data.movements.map((value) => ({
      key: `movement:${value.id}`,
      kind: 'movement' as const,
      id: value.id,
      name: `${value.type} · ${value.occurredAt}`,
      value
    }))
  ];
}

function equalRecord(left: BackupRecord, right: BackupRecord): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function signature(backup: InventoryBackup): string {
  return createHash('sha256')
    .update(JSON.stringify({ schemaVersion: backup.schemaVersion, data: backup.data }))
    .digest('hex');
}

function compare(current: InventoryBackup, incoming: InventoryBackup): BackupComparison {
  const currentRecords = new Map(entityRecords(current).map((entry) => [entry.key, entry]));
  const incomingRecords = new Map(entityRecords(incoming).map((entry) => [entry.key, entry]));
  const keys = [...new Set([...currentRecords.keys(), ...incomingRecords.keys()])].sort();
  const summary = { added: 0, removed: 0, conflicted: 0, unchanged: 0 };
  const changes: BackupChange[] = [];
  for (const key of keys) {
    const currentEntry = currentRecords.get(key);
    const incomingEntry = incomingRecords.get(key);
    if (!currentEntry && incomingEntry) {
      summary.added += 1;
      changes.push({ ...incomingEntry, status: 'added' });
    } else if (currentEntry && !incomingEntry) {
      summary.removed += 1;
      changes.push({ ...currentEntry, status: 'removed' });
    } else if (
      currentEntry &&
      incomingEntry &&
      !equalRecord(currentEntry.value, incomingEntry.value)
    ) {
      summary.conflicted += 1;
      changes.push({ ...incomingEntry, status: 'conflicted' });
    } else {
      summary.unchanged += 1;
    }
  }
  return {
    currentSignature: signature(current),
    backupSignature: signature(incoming),
    summary,
    changes: changes.map(({ key, kind, id, name, status }) => ({ key, kind, id, name, status })),
    conflicts: changes
      .filter(({ status }) => status === 'conflicted')
      .map(({ key, kind, id, name, status }) => ({ key, kind, id, name, status }))
  };
}

async function snapshotFromRepository(repository: InventoryRepository): Promise<InventorySnapshot> {
  const [categories, items, instances] = await Promise.all([
    repository.listCategories(true),
    repository.listItems(true),
    repository.listInstances()
  ]);
  const movements = (
    await Promise.all(items.map(({ id }) => repository.listAllMovements(id)))
  ).flat();
  return { categories, items, instances, movements };
}

async function snapshotFromTransaction(
  transaction: InventoryTransaction
): Promise<InventorySnapshot> {
  const [categories, items] = await Promise.all([
    transaction.listCategories(true),
    transaction.listItems(true)
  ]);
  const instances: ItemInstance[] = [];
  const movements: StockMovement[] = [];
  for (const item of items) {
    instances.push(...(await transaction.listInstances(item.id)));
    movements.push(...(await transaction.listMovements(item.id)));
  }
  return { categories, items, instances, movements };
}

function snapshotMaps(snapshot: InventorySnapshot) {
  return {
    categories: new Map(snapshot.categories.map((entry) => [entry.id, entry])),
    items: new Map(snapshot.items.map((entry) => [entry.id, entry])),
    instances: new Map(snapshot.instances.map((entry) => [entry.id, entry])),
    movements: new Map(snapshot.movements.map((entry) => [entry.id, entry]))
  };
}

function parseResolutions(value: unknown): Map<string, ConflictChoice> {
  if (!Array.isArray(value) || value.length > 5000) {
    throw new DomainError('VALIDATION_FAILED', '冲突处理格式错误');
  }
  const result = new Map<string, ConflictChoice>();
  for (const raw of value) {
    const input = asRecord(raw);
    const key = requiredString(input.key, '冲突记录无效', 200);
    if (input.choice !== 'current' && input.choice !== 'backup') {
      throw new DomainError('VALIDATION_FAILED', '冲突选择无效');
    }
    result.set(key, input.choice);
  }
  return result;
}

function mergeTarget(
  current: InventorySnapshot,
  incoming: InventorySnapshot,
  mode: ImportMode,
  resolutions: Map<string, ConflictChoice>
): InventorySnapshot {
  const mergeKind = <T extends BackupRecord>(
    kind: BackupKind,
    currentMap: Map<string, T>,
    incomingMap: Map<string, T>
  ): T[] => {
    const target = mode === 'merge' ? new Map(currentMap) : new Map<string, T>();
    for (const [id, incomingEntry] of incomingMap) {
      const currentEntry = currentMap.get(id);
      const key = `${kind}:${id}`;
      if (currentEntry && !equalRecord(currentEntry, incomingEntry)) {
        const choice = resolutions.get(key);
        if (!choice) throw new DomainError('VALIDATION_FAILED', '请处理全部冲突后再恢复');
        target.set(id, choice === 'current' ? currentEntry : incomingEntry);
      } else {
        target.set(id, currentEntry ?? incomingEntry);
      }
    }
    return [...target.values()];
  };
  const currentBackup = serializeSnapshot(current);
  const incomingBackup = serializeSnapshot(incoming);
  const currentRecords = entityRecords(currentBackup);
  const incomingRecords = entityRecords(incomingBackup);
  const currentByKind = (kind: BackupKind) =>
    new Map(
      currentRecords.filter((entry) => entry.kind === kind).map((entry) => [entry.id, entry.value])
    );
  const incomingByKind = (kind: BackupKind) =>
    new Map(
      incomingRecords.filter((entry) => entry.kind === kind).map((entry) => [entry.id, entry.value])
    );
  const mergedBackup: InventoryBackup = {
    format: 'qyt-inventory-backup',
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    data: {
      categories: mergeKind(
        'category',
        currentByKind('category'),
        incomingByKind('category')
      ) as BackupCategory[],
      items: mergeKind('item', currentByKind('item'), incomingByKind('item')) as BackupItem[],
      instances: mergeKind(
        'instance',
        currentByKind('instance'),
        incomingByKind('instance')
      ) as BackupInstance[],
      movements: mergeKind(
        'movement',
        currentByKind('movement'),
        incomingByKind('movement')
      ) as BackupMovement[]
    }
  };
  return parseBackup(mergedBackup).snapshot;
}

async function applySnapshot(
  transaction: InventoryTransaction,
  current: InventorySnapshot,
  target: InventorySnapshot
): Promise<void> {
  const currentMaps = snapshotMaps(current);
  const targetMaps = snapshotMaps(target);
  const movementDeletes = [...currentMaps.movements.keys()].filter(
    (id) => !targetMaps.movements.has(id)
  );
  const instanceDeletes = [...currentMaps.instances.keys()].filter(
    (id) => !targetMaps.instances.has(id)
  );
  const itemDeletes = [...currentMaps.items.keys()].filter((id) => !targetMaps.items.has(id));
  const categoryDeletes = [...currentMaps.categories.keys()].filter(
    (id) => !targetMaps.categories.has(id)
  );
  const categorySaves = target.categories.filter((entry) => {
    const currentEntry = currentMaps.categories.get(entry.id);
    return !currentEntry || !equalRecord(serializeCategory(currentEntry), serializeCategory(entry));
  });
  const itemSaves = target.items.filter((entry) => {
    const currentEntry = currentMaps.items.get(entry.id);
    return !currentEntry || !equalRecord(serializeItem(currentEntry), serializeItem(entry));
  });
  const instanceSaves = target.instances.filter((entry) => {
    const currentEntry = currentMaps.instances.get(entry.id);
    return !currentEntry || !equalRecord(serializeInstance(currentEntry), serializeInstance(entry));
  });
  const movementSaves = target.movements.filter((entry) => {
    const currentEntry = currentMaps.movements.get(entry.id);
    return !currentEntry || !equalRecord(serializeMovement(currentEntry), serializeMovement(entry));
  });
  const operationCount =
    movementDeletes.length +
    instanceDeletes.length +
    itemDeletes.length +
    categoryDeletes.length +
    categorySaves.length +
    itemSaves.length +
    instanceSaves.length +
    movementSaves.length +
    1;
  if (operationCount > MAX_BACKUP_RESTORE_OPERATIONS) {
    throw new DomainError(
      'VALIDATION_FAILED',
      `单次恢复最多变更 ${String(MAX_BACKUP_RESTORE_OPERATIONS)} 条记录`
    );
  }
  for (const id of movementDeletes) await transaction.deleteMovement(id);
  for (const id of instanceDeletes) await transaction.deleteInstance(id);
  for (const id of itemDeletes) await transaction.deleteItem(id);
  for (const id of categoryDeletes) await transaction.deleteCategory(id);
  for (const category of categorySaves) await transaction.saveCategory(category);
  for (const item of itemSaves) await transaction.saveItem(item);
  for (const instance of instanceSaves) await transaction.saveInstance(instance);
  for (const movement of movementSaves) await transaction.saveMovement(movement);
  await transaction.saveCatalogRegistry(initializeCatalogRegistry(target.categories, new Date()));
}

export class BackupService {
  constructor(private readonly repository: InventoryRepository) {}

  async exportBackup(): Promise<InventoryBackup> {
    return serializeSnapshot(await snapshotFromRepository(this.repository));
  }

  async compareBackup(payload: unknown): Promise<BackupComparison> {
    const input = asRecord(payload);
    const incoming = parseBackup(input.backup).backup;
    const current = serializeSnapshot(
      normalizeSnapshot(await snapshotFromRepository(this.repository))
    );
    return compare(current, incoming);
  }

  async importBackup(payload: unknown) {
    const input = asRecord(payload);
    const { backup: incomingBackup, snapshot: incoming } = parseBackup(input.backup);
    const mode = input.mode;
    if (mode !== 'merge' && mode !== 'replace') {
      throw new DomainError('VALIDATION_FAILED', '请选择合并或覆盖');
    }
    const expectedCurrentSignature = requiredString(
      input.expectedCurrentSignature,
      '缺少当前数据签名',
      64
    );
    const resolutions = parseResolutions(input.resolutions);
    return this.repository.runTransaction(async (transaction) => {
      const rawCurrent = await snapshotFromTransaction(transaction);
      const current = normalizeSnapshot(rawCurrent);
      const currentBackup = serializeSnapshot(current);
      const comparison = compare(currentBackup, incomingBackup);
      if (comparison.currentSignature !== expectedCurrentSignature) {
        throw new DomainError('STATE_CONFLICT', '数据库已变化，请重新比较备份');
      }
      const target = mergeTarget(current, incoming, mode, resolutions);
      validateRelations(target);
      await applySnapshot(transaction, rawCurrent, target);
      return {
        mode,
        summary: comparison.summary,
        restoredAt: new Date().toISOString()
      };
    });
  }
}
