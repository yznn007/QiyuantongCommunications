export type TrackingMode = 'quantity' | 'serialized';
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
  trackingMode: TrackingMode;
  unit: string;
  internalCode: string;
  barcode?: string;
  quantity: number;
  inStockCount: number;
  imageFileIds: string[];
  note: string;
  enabled: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ItemInstance {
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

export interface ItemDetail {
  item: Item;
  instances: ItemInstance[];
  movements: StockMovement[];
}

export interface DashboardSummary {
  itemTypes: number;
  quantityTotal: number;
  devicesInStock: number;
}

export interface ScanTarget {
  kind: 'item' | 'instance';
  id: string;
  itemId?: string;
}
