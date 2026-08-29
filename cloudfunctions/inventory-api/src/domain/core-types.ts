export type CrudPermission = 'view' | 'add' | 'change' | 'delete';

export type Role =
  | 'admin'
  | 'part'
  | 'partCategory'
  | 'stockItem'
  | 'stockLocation'
  | 'stockStatus'
  | 'parameter'
  | 'company'
  | 'purchaseOrder'
  | 'salesOrder'
  | 'bom'
  | 'build';

export type TrackingMode = 'none' | 'batch' | 'serial';

export type StockCommandKind =
  'receive' | 'add' | 'remove' | 'transfer' | 'adjust' | 'merge' | 'count';

export interface ArchivedRecord {
  archivedAt?: Date;
  archivedByUserId?: string;
  archiveReason?: string;
}

export interface AuditedRecord {
  id: string;
  version: number;
  createdAt: Date;
  createdByUserId: string;
  updatedAt: Date;
  updatedByUserId: string;
}

export type ImmutableDate = Omit<Date, Extract<keyof Date, `set${string}`>>;

export type DeepReadonly<T> = T extends Date
  ? ImmutableDate
  : T extends (...arguments_: never[]) => unknown
    ? T
    : T extends readonly (infer Item)[]
      ? readonly DeepReadonly<Item>[]
      : T extends object
        ? { readonly [Key in keyof T]: DeepReadonly<T[Key]> }
        : T;

export interface ImmutableAuditedRecord {
  readonly id: string;
  readonly version: 1;
  readonly createdAt: ImmutableDate;
  readonly createdByUserId: string;
  readonly updatedAt: ImmutableDate;
  readonly updatedByUserId: string;
}

export type RolePermissions = Partial<Record<Role, CrudPermission[]>>;

export interface Actor {
  userId: string;
  permissions: RolePermissions;
  isOwner: boolean;
}

export interface PartCategory extends AuditedRecord, ArchivedRecord {
  name: string;
  parentId?: string;
  description: string;
  imageFileId?: string;
  activeChildCount: number;
  activePartCount: number;
  activeParameterDefaultCount: number;
}

export interface Part extends AuditedRecord, ArchivedRecord {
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

export interface ParameterTemplate extends AuditedRecord, ArchivedRecord {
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

export interface CategoryParameterDefault extends AuditedRecord, ArchivedRecord {
  categoryId: string;
  templateId: string;
  defaultValue: string | boolean;
}

export interface PartParameter extends AuditedRecord, ArchivedRecord {
  partId: string;
  templateId: string;
  value: string | boolean;
}

export interface StockLocation extends AuditedRecord, ArchivedRecord {
  name: string;
  parentId?: string;
  description: string;
  isExternal: boolean;
  isStructural: boolean;
  activeChildCount: number;
  activeStockItemCount: number;
}

export interface StockStatus extends AuditedRecord, ArchivedRecord {
  code: string;
  name: string;
  color: string;
  isAvailable: boolean;
  isDefault: boolean;
  activeStockItemCount: number;
}

export interface StockItem extends AuditedRecord, ArchivedRecord {
  partId: string;
  locationId: string;
  statusCode: string;
  quantityAtomic: number;
  batchCode?: string;
  serialNumber?: string;
  barcode?: string;
  note: string;
  sourceStockItemId?: string;
  mergedFromStockItemIds?: string[];
}

export type StockCommandResultValue =
  | string
  | number
  | boolean
  | null
  | Date
  | { [key: string]: StockCommandResultValue }
  | StockCommandResultValue[];

export type StockCommandResult = Record<string, StockCommandResultValue>;

export interface StockCommand<
  Result extends StockCommandResult = StockCommandResult
> extends ImmutableAuditedRecord {
  readonly kind: StockCommandKind;
  readonly payloadHash: string;
  readonly actorUserId: string;
  readonly result: DeepReadonly<Result>;
  readonly occurredAt: ImmutableDate;
}

export interface MutationCommand extends ImmutableAuditedRecord {
  readonly action: string;
  readonly payloadHash: string;
  readonly actorUserId: string;
  readonly result: unknown;
  readonly occurredAt: ImmutableDate;
}

export interface StockTracking extends ImmutableAuditedRecord {
  readonly commandId: string;
  readonly lineNo: number;
  readonly stockItemId: string;
  readonly partId: string;
  readonly kind: StockCommandKind;
  readonly deltaAtomic: number;
  readonly beforeAtomic: number;
  readonly afterAtomic: number;
  readonly fromLocationId?: string;
  readonly toLocationId?: string;
  readonly note: string;
  readonly actorUserId: string;
  readonly occurredAt: ImmutableDate;
}

export interface Stocktake extends AuditedRecord {
  scopeLocationId?: string;
  state: 'preparing' | 'open' | 'closed';
  openedByUserId: string;
  openedAt: Date;
  closedAt?: Date;
  remainingLineCount: number;
}

export interface StocktakeLine extends AuditedRecord {
  stocktakeId: string;
  stockItemId: string;
  expectedVersion: number;
  expectedAtomic: number;
  countedAtomic?: number;
  commandId?: string;
}

export interface User extends AuditedRecord, ArchivedRecord {
  displayName: string;
  active: boolean;
}

export interface UserGroup extends AuditedRecord, ArchivedRecord {
  name: string;
  rolePermissions: RolePermissions;
}

export interface UserGroupMembership extends AuditedRecord, ArchivedRecord {
  userId: string;
  groupId: string;
  enabled: boolean;
}

export interface UserInvite extends AuditedRecord, ArchivedRecord {
  targetOpenidHash: string;
  groupIds: string[];
  state: 'pending' | 'accepted' | 'cancelled';
  acceptedAt?: Date;
  acceptedByUserId?: string;
}

export type IdentityClaimKind =
  | 'part-ipn'
  | 'part-parameter'
  | 'part-barcode'
  | 'stock-item-barcode'
  | 'stock-item-serial'
  | 'openid';

export interface IdentityClaim extends ImmutableAuditedRecord {
  readonly kind: IdentityClaimKind;
  readonly scope: string;
  readonly normalizedValue: string;
  readonly ownerId: string;
}

export interface InventoryMeta extends AuditedRecord {
  schemaVersion?: number;
  authBootstrap?: {
    ownerUserId: string;
    initializedAt: Date;
  };
  statusSeedVersion?: number;
  defaultStockStatusCode?: string;
}

export interface CoreCollectionMap {
  inventoryMeta: InventoryMeta;
  users: User;
  userGroups: UserGroup;
  userGroupMemberships: UserGroupMembership;
  userInvites: UserInvite;
  identityClaims: IdentityClaim;
  partCategories: PartCategory;
  parts: Part;
  parameterTemplates: ParameterTemplate;
  categoryParameterDefaults: CategoryParameterDefault;
  partParameters: PartParameter;
  stockLocations: StockLocation;
  stockStatuses: StockStatus;
  stockItems: StockItem;
  mutationCommands: MutationCommand;
  stockCommands: StockCommand;
  stockTracking: StockTracking;
  stocktakes: Stocktake;
  stocktakeLines: StocktakeLine;
}

export const CLOUD_COLLECTION_NAMES: Record<keyof CoreCollectionMap, string> = {
  inventoryMeta: 'inventory_meta',
  users: 'users',
  userGroups: 'user_groups',
  userGroupMemberships: 'user_group_memberships',
  userInvites: 'user_invites',
  identityClaims: 'identity_claims',
  partCategories: 'part_categories',
  parts: 'parts',
  parameterTemplates: 'parameter_templates',
  categoryParameterDefaults: 'category_parameter_defaults',
  partParameters: 'part_parameters',
  stockLocations: 'stock_locations',
  stockStatuses: 'stock_statuses',
  stockItems: 'stock_items',
  mutationCommands: 'mutation_commands',
  stockCommands: 'stock_commands',
  stockTracking: 'stock_tracking',
  stocktakes: 'stocktakes',
  stocktakeLines: 'stocktake_lines'
};
