import type { BaseDto, CrudPermission } from './core-api';

export type AdminRole =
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

export type RolePermissions = Partial<Record<AdminRole, CrudPermission[]>>;

export interface UserGroupDto extends BaseDto {
  name: string;
  rolePermissions: RolePermissions;
}

export interface UserGroupMembershipDto extends BaseDto {
  userId: string;
  groupId: string;
  enabled: boolean;
}

export interface UserInviteDto extends BaseDto {
  targetOpenidHash: string;
  groupIds: string[];
  state: 'pending' | 'accepted' | 'cancelled';
  acceptedAt?: string;
  acceptedByUserId?: string;
}

export interface UserDto extends BaseDto {
  displayName: string;
  active: boolean;
}

export type StocktakeState = 'preparing' | 'open' | 'closed';

export interface StocktakeDto {
  id: string;
  version: number;
  scopeLocationId?: string;
  scopeLocationName?: string;
  scopeLocationPath?: string;
  state: StocktakeState;
  openedByUserId: string;
  openedAt: string;
  closedAt?: string;
  remainingLineCount: number;
  createdAt: string;
  createdByUserId: string;
  updatedAt: string;
  updatedByUserId: string;
}

export interface StocktakeLineDto extends BaseDto {
  stocktakeId: string;
  stockItemId: string;
  expectedVersion: number;
  expectedAtomic: number;
  countedAtomic?: number;
  commandId?: string;
  partName?: string;
  partIpn?: string;
  partUnit?: string;
  partImageFileId?: string;
  trackingCode?: string;
  locationName?: string;
  locationPath?: string;
  statusName?: string;
  statusColor?: string;
  expectedQuantity?: import('./core-api').QuantityDto;
  countedQuantity?: import('./core-api').QuantityDto;
}

export interface StocktakeDetailDto {
  stocktake: StocktakeDto;
  lines: StocktakeLineDto[];
}

export interface SaveUserGroupPayload {
  id?: string;
  name: string;
  rolePermissions: RolePermissions;
  expectedVersion?: number;
}

export interface CreateUserInvitePayload {
  targetOpenid: string;
  groupIds: string[];
}

export interface CancelUserInvitePayload {
  inviteId: string;
  expectedVersion: number;
}

export interface SetUserActivePayload {
  userId: string;
  active: boolean;
  expectedVersion: number;
}

export interface SetMembershipPayload {
  userId: string;
  groupId: string;
  enabled: boolean;
  expectedVersion?: number;
}

export interface CountStocktakeResultDto {
  commandId: string;
  stockItem: import('./core-api').WrittenStockItemDto;
  stocktake: StocktakeDto;
  stocktakeLine: StocktakeLineDto;
}
