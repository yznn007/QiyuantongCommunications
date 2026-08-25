export type InstanceStatus = 'in_stock' | 'out_of_stock';
export type MovementType = 'inbound' | 'outbound' | 'adjustment';

export type ApiErrorCode =
  | 'AUTH_NOT_CONFIGURED'
  | 'AUTH_FORBIDDEN'
  | 'VALIDATION_FAILED'
  | 'NOT_FOUND'
  | 'BARCODE_CONFLICT'
  | 'STOCK_INSUFFICIENT'
  | 'STATE_CONFLICT'
  | 'NETWORK_ERROR'
  | 'INTERNAL_ERROR';

export interface ApiError {
  code: ApiErrorCode;
  message: string;
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

export interface BootstrapData {
  openid: string;
  configured: boolean;
  authorized: boolean;
}

export interface Category {
  id: string;
  name: string;
  level?: 1 | 2;
  parentId?: string;
  sortOrder: number;
  enabled: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface Item {
  id: string;
  name: string;
  iconName?: string;
  categoryId: string;
  categoryName?: string;
  unit: string;
  internalCode: string;
  barcode?: string;
  quantity: number;
  imageFileIds: string[];
  note: string;
  enabled: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface LegacyItemInstance {
  id: string;
  itemId: string;
  internalCode: string;
  externalBarcode?: string;
  status: InstanceStatus;
  imageFileIds: string[];
  note: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface StockMovement {
  id: string;
  requestId: string;
  itemId: string;
  instanceId?: string;
  type: MovementType;
  quantity: number;
  beforeQuantity: number;
  afterQuantity: number;
  note: string;
  occurredAt: string;
}

export interface BatchStockEntry {
  item: Item;
  movement: StockMovement;
}

export interface BatchStockResult {
  type: 'inbound' | 'outbound';
  entries: BatchStockEntry[];
}

export type BackupRecordKind = 'category' | 'item' | 'instance' | 'movement';
export type BackupChangeStatus = 'added' | 'removed' | 'conflicted';
export type BackupImportMode = 'merge' | 'replace';
export type BackupConflictChoice = 'current' | 'backup';

export interface InventoryBackup {
  format: 'qyt-inventory-backup';
  schemaVersion: 1;
  generatedAt: string;
  data: {
    categories: Category[];
    items: Item[];
    instances: LegacyItemInstance[];
    movements: StockMovement[];
  };
}

export interface BackupChange {
  key: string;
  kind: BackupRecordKind;
  id: string;
  name: string;
  status: BackupChangeStatus;
}

export interface BackupComparison {
  currentSignature: string;
  backupSignature: string;
  summary: { added: number; removed: number; conflicted: number; unchanged: number };
  changes: BackupChange[];
  conflicts: BackupChange[];
}

export interface ItemDetail {
  item: Item;
  movements: StockMovement[];
}

export interface DashboardSummary {
  itemTypes: number;
  quantityTotal: number;
  stockedItemTypes: number;
}

export interface InventoryMigrationPreview {
  legacyItemCount: number;
  instanceCount: number;
  items: Array<{
    itemId: string;
    name: string;
    currentQuantity: number;
    targetQuantity: number;
    instanceCount: number;
    promotedBarcode?: string;
  }>;
}

export interface InventoryMigrationResult {
  migratedItemCount: number;
  deletedInstanceCount: number;
  failures: Array<{ itemId: string; name: string; message: string }>;
}

export interface ScanTarget {
  kind: 'item';
  id: string;
}
