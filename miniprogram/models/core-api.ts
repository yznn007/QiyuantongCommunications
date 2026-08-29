export type ClientErrorCode =
  | 'NETWORK_ERROR'
  | 'AUTH_FORBIDDEN'
  | 'AUTH_PENDING_INVITE'
  | 'VALIDATION_FAILED'
  | 'NOT_FOUND'
  | 'IDENTITY_CONFLICT'
  | 'STOCK_INSUFFICIENT'
  | 'STATE_CONFLICT'
  | 'TRACKING_RULE_VIOLATION'
  | 'ARCHIVE_CONFLICT'
  | 'INTERNAL_ERROR';

export interface ApiError {
  code: ClientErrorCode;
  message: string;
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

export interface PageDto<T> {
  items: T[];
  nextCursor?: string;
}

export type CrudPermission = 'view' | 'add' | 'change' | 'delete';
export type AllowedActions = CrudPermission[];
export type TrackingMode = 'none' | 'batch' | 'serial';
export type StockCommandKind =
  'receive' | 'add' | 'remove' | 'transfer' | 'adjust' | 'merge' | 'count';

export interface QuantityDto {
  quantityAtomic: number;
  precision: number;
  value: string;
}

export interface BaseDto {
  id: string;
  version: number;
  createdByUserId: string;
  updatedByUserId: string;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string;
  archivedByUserId?: string;
  archiveReason?: string;
}

export interface PartCategoryDto extends BaseDto {
  name: string;
  parentId?: string;
  description: string;
  imageFileId?: string;
  activeChildCount: number;
  activePartCount: number;
  activeParameterDefaultCount: number;
}

export interface PartDto extends BaseDto {
  ipn: string;
  name: string;
  description: string;
  revision: string;
  categoryId?: string;
  unit: string;
  quantityPrecision: number;
  trackingMode: TrackingMode;
  variantOfPartId?: string;
  imageFileId?: string;
  barcode?: string;
  activeStockItemCount: number;
  activeVariantCount: number;
  internalCode: string;
  stock?: QuantityDto;
  flags: Record<
    | 'active'
    | 'locked'
    | 'virtual'
    | 'template'
    | 'assembly'
    | 'component'
    | 'testable'
    | 'purchaseable'
    | 'salable'
    | 'consumable',
    boolean
  >;
}

export interface PartParameterDto extends BaseDto {
  partId: string;
  templateId: string;
  templateName?: string;
  templateDescription?: string;
  templateUnit?: string;
  value: string | boolean;
}

export interface ParameterTemplateDto extends BaseDto {
  name: string;
  modelType: 'part';
  description: string;
  unit?: string;
  choices?: string[];
  isCheckbox: boolean;
  uniqueScope: 'none' | 'model';
  activeCategoryDefaultCount: number;
  activePartParameterCount: number;
}

export interface CategoryParameterDefaultDto extends BaseDto {
  categoryId: string;
  templateId: string;
  defaultValue: string | boolean;
}

export interface StockLocationDto extends BaseDto {
  name: string;
  parentId?: string;
  description: string;
  isExternal: boolean;
  isStructural: boolean;
  activeChildCount: number;
  activeStockItemCount: number;
}

export interface StockStatusDto extends BaseDto {
  code: string;
  name: string;
  color: string;
  isAvailable: boolean;
  isDefault: boolean;
  activeStockItemCount: number;
}

export interface StockItemDto extends BaseDto {
  partId: string;
  partName?: string;
  partIpn?: string;
  partDescription?: string;
  partImageFileId?: string;
  locationId: string;
  locationName?: string;
  locationPath?: string;
  statusCode: string;
  statusName?: string;
  statusColor?: string;
  statusAvailable?: boolean;
  quantityAtomic: number;
  batchCode?: string;
  serialNumber?: string;
  barcode?: string;
  note: string;
  sourceStockItemId?: string;
  mergedFromStockItemIds?: string[];
  internalCode: string;
  quantity: QuantityDto;
}

export type WrittenStockItemDto = Omit<StockItemDto, 'internalCode' | 'quantity'>;

export interface PartDetailDto {
  part: PartDto;
  stock: QuantityDto;
  stockItems: StockItemDto[];
  stockItemsNextCursor?: string;
  stockItemLocationFilters: Array<{ value: string; label: string }>;
  stockItemStatusFilters: Array<{ value: string; label: string }>;
  parameters: PartParameterDto[];
  allowedActions: AllowedActions;
}

export interface StockLocationDetailDto {
  location: StockLocationDto;
  ancestors: StockLocationDto[];
  childLocations: StockLocationDto[];
  stockItems: StockItemDto[];
  stockItemsNextCursor?: string;
  allowedActions: AllowedActions;
}

export interface StockTrackingDto {
  id: string;
  commandId: string;
  lineNo: number;
  stockItemId: string;
  partId: string;
  kind: StockCommandKind;
  deltaAtomic: number;
  beforeAtomic: number;
  afterAtomic: number;
  fromLocationId?: string;
  toLocationId?: string;
  note: string;
  actorUserId: string;
  occurredAt: string;
  kindLabel?: string;
  partName?: string;
  partIpn?: string;
  unit?: string;
  trackingCode?: string;
  delta?: QuantityDto;
  before?: QuantityDto;
  after?: QuantityDto;
  fromLocationName?: string;
  fromLocationPath?: string;
  toLocationName?: string;
  toLocationPath?: string;
  actorName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StockItemDetailDto {
  stockItem: StockItemDto;
  part: PartDto;
  location: StockLocationDto;
  status: StockStatusDto;
  allowedActions: AllowedActions;
}

export interface DashboardDto {
  partCount: number;
  stockItemCount: number;
  stockedPartCount: number;
  quantities: Array<QuantityDto & { unit: string }>;
  topLocations: StockLocationDto[];
  topLocationsNextCursor?: string;
  stockItemLocationFilters: Array<{ value: string; label: string }>;
  stockItemStatusFilters: Array<{ value: string; label: string }>;
  recentTracking: StockTrackingDto[];
}

export interface ScanResultDto {
  kind: 'stockItem' | 'part';
  id: string;
}

export type BootstrapDto =
  | { state: 'pendingInvite'; openid: string }
  | {
      state: 'ready';
      userId: string;
      isOwner: boolean;
      roles: Partial<Record<string, CrudPermission[]>>;
    };

export interface SaveArchivePayload {
  id: string;
  expectedVersion: number;
  reason: string;
}

export interface SavePartPayload {
  id?: string;
  ipn: string;
  name: string;
  description?: string;
  revision?: string;
  categoryId?: string;
  unit: string;
  quantityPrecision: number;
  trackingMode: TrackingMode;
  variantOfPartId?: string;
  imageFileId?: string;
  barcode?: string;
  flags: PartDto['flags'];
  expectedVersion?: number;
}

export interface ReparentPayload {
  id: string;
  parentId?: string;
  expectedVersion: number;
}

export interface ReceiveStockPayload {
  partId: string;
  locationId: string;
  statusCode: string;
  quantity: string;
  batchCode?: string;
  serialNumber?: string;
  barcode?: string;
  note?: string;
}

export interface ChangeStockPayload {
  stockItemId: string;
  quantity: string;
  expectedVersion: number;
  note?: string;
}

export interface TransferStockPayload extends ChangeStockPayload {
  toLocationId: string;
}

export interface AdjustStockPayload extends Omit<ChangeStockPayload, 'note'> {
  reason: string;
}

export interface MergeStockSourcePayload {
  stockItemId: string;
  expectedVersion: number;
}

export interface MergeStockPayload {
  sourceStockItems: MergeStockSourcePayload[];
  toLocationId: string;
  note?: string;
}

export interface CountStocktakePayload {
  stocktakeId: string;
  stocktakeLineId: string;
  quantity: string;
  reason: string;
}
