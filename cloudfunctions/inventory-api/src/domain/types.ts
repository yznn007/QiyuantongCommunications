export type TrackingMode = 'quantity' | 'serialized';
export type InstanceStatus = 'in_stock' | 'out_of_stock';
export type MovementType = 'inbound' | 'outbound' | 'adjustment';

export interface Category {
  id: string;
  name: string;
  level?: 1 | 2;
  parentId?: string;
  sortOrder: number;
  enabled: boolean;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CatalogRegistry {
  activeCategoryClaims: Record<string, string>;
  conflictingCategoryClaims?: Record<string, string[]>;
  version: number;
  updatedAt: Date;
}

export interface Item {
  id: string;
  name: string;
  iconName?: string;
  categoryId: string;
  trackingMode: TrackingMode;
  unit: string;
  internalCode: string;
  barcode?: string;
  quantity: number;
  imageFileIds: string[];
  note: string;
  enabled: boolean;
  version: number;
  createdAt: Date;
  updatedAt: Date;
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
  createdAt: Date;
  updatedAt: Date;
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
  occurredAt: Date;
}

export interface ScanTarget {
  kind: 'item' | 'instance';
  id: string;
  itemId?: string;
}

export interface DashboardSummary {
  itemTypes: number;
  quantityTotal: number;
  devicesInStock: number;
}
