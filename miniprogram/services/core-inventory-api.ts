import type {
  AdjustStockPayload,
  ApiResult,
  BootstrapDto,
  CategoryParameterDefaultDto,
  ChangeStockPayload,
  CountStocktakePayload,
  DashboardDto,
  MergeStockPayload,
  PageDto,
  PartCategoryDto,
  PartDetailDto,
  PartDto,
  PartParameterDto,
  ParameterTemplateDto,
  ReceiveStockPayload,
  ReparentPayload,
  SaveArchivePayload,
  SavePartPayload,
  ScanResultDto,
  StockItemDetailDto,
  StockItemDto,
  StockLocationDetailDto,
  StockLocationDto,
  StockStatusDto,
  StockTrackingDto,
  TransferStockPayload,
  WrittenStockItemDto
} from '../models/core-api';
import type {
  CancelUserInvitePayload,
  CountStocktakeResultDto,
  CreateUserInvitePayload,
  SaveUserGroupPayload,
  SetMembershipPayload,
  SetUserActivePayload,
  StocktakeDetailDto,
  StocktakeDto,
  StocktakeLineDto,
  UserDto,
  UserGroupDto,
  UserGroupMembershipDto,
  UserInviteDto
} from '../models/core-admin-api';
import { callCoreApi } from './cloud-api';
import { createRequestId } from '../utils/request-id';

interface WriteInput<Payload> {
  requestId?: string;
  payload: Payload;
}

type WriteResult<T> = ApiResult<T> & { requestId: string };

async function write<TPayload extends object, TData>(
  action: string,
  input: WriteInput<TPayload>
): Promise<WriteResult<TData>> {
  const requestId = input.requestId ?? createRequestId();
  const result = await callCoreApi<TPayload, TData>(action, input.payload, requestId);
  return result.ok
    ? { ok: true, data: result.data, requestId }
    : { ok: false, error: result.error, requestId };
}

function read<TPayload extends object, TData>(
  action: string,
  payload: TPayload = {} as TPayload
): Promise<ApiResult<TData>> {
  return callCoreApi<TPayload, TData>(action, payload);
}

export const coreInventoryApi = {
  bootstrap(): Promise<ApiResult<BootstrapDto>> {
    return read('bootstrap');
  },
  dashboardSummary(): Promise<ApiResult<DashboardDto>> {
    return read('dashboard.summary');
  },
  resolveScan(payload: { code: string }): Promise<ApiResult<ScanResultDto>> {
    return read('scan.resolve', payload);
  },

  listParts(payload: {
    categoryId?: string;
    keyword?: string;
    includeArchived?: boolean;
  }): Promise<ApiResult<PartDto[]>> {
    return read('parts.list', payload);
  },
  listPartsPage(payload: {
    categoryId?: string;
    keyword?: string;
    includeArchived?: boolean;
    cursor?: string;
    limit?: number;
  }): Promise<ApiResult<PageDto<PartDto>>> {
    return read('parts.page', payload);
  },
  getPart(payload: { id: string }): Promise<ApiResult<PartDetailDto>> {
    return read('parts.get', payload);
  },
  savePart(input: WriteInput<SavePartPayload>): Promise<WriteResult<PartDto>> {
    return write<SavePartPayload, PartDto>('parts.save', input);
  },
  archivePart(input: WriteInput<SaveArchivePayload>): Promise<WriteResult<PartDto>> {
    return write<SaveArchivePayload, PartDto>('parts.archive', input);
  },

  listCategories(payload: { includeArchived?: boolean }): Promise<ApiResult<PartCategoryDto[]>> {
    return read('partCategories.list', payload);
  },
  saveCategory(
    input: WriteInput<{
      id?: string;
      name: string;
      description?: string;
      imageFileId?: string;
      parentId?: string;
      expectedVersion?: number;
    }>
  ): Promise<WriteResult<PartCategoryDto>> {
    return write('partCategories.save', input);
  },
  reparentCategory(input: WriteInput<ReparentPayload>): Promise<WriteResult<PartCategoryDto>> {
    return write('partCategories.reparent', input);
  },
  archiveCategory(input: WriteInput<SaveArchivePayload>): Promise<WriteResult<PartCategoryDto>> {
    return write('partCategories.archive', input);
  },

  listLocations(payload: { includeArchived?: boolean }): Promise<ApiResult<StockLocationDto[]>> {
    return read('stockLocations.list', payload);
  },
  listLocationsPage(payload: {
    parentId?: string;
    keyword?: string;
    includeAll?: boolean;
    cursor?: string;
    limit?: number;
  }): Promise<ApiResult<PageDto<StockLocationDto>>> {
    return read('stockLocations.page', payload);
  },
  getLocation(payload: { id: string }): Promise<ApiResult<StockLocationDetailDto>> {
    return read('stockLocations.get', payload);
  },
  saveLocation(
    input: WriteInput<{
      id?: string;
      name: string;
      parentId?: string;
      description?: string;
      isExternal?: boolean;
      isStructural?: boolean;
      expectedVersion?: number;
    }>
  ): Promise<WriteResult<StockLocationDto>> {
    return write('stockLocations.save', input);
  },
  reparentLocation(input: WriteInput<ReparentPayload>): Promise<WriteResult<StockLocationDto>> {
    return write('stockLocations.reparent', input);
  },
  archiveLocation(input: WriteInput<SaveArchivePayload>): Promise<WriteResult<StockLocationDto>> {
    return write('stockLocations.archive', input);
  },

  listStatuses(payload: { includeArchived?: boolean }): Promise<ApiResult<StockStatusDto[]>> {
    return read('stockStatuses.list', payload);
  },
  saveStatus(
    input: WriteInput<{
      code: string;
      name: string;
      color?: string;
      isAvailable?: boolean;
      isDefault?: boolean;
      expectedVersion?: number;
    }>
  ): Promise<WriteResult<StockStatusDto>> {
    return write('stockStatuses.save', input);
  },
  archiveStatus(input: WriteInput<SaveArchivePayload>): Promise<WriteResult<StockStatusDto>> {
    return write('stockStatuses.archive', input);
  },

  listStockItems(payload: {
    partId?: string;
    locationId?: string;
    statusCode?: string;
    keyword?: string;
    includeArchived?: boolean;
  }): Promise<ApiResult<StockItemDto[]>> {
    return read('stockItems.list', payload);
  },
  listStockItemsPage(payload: {
    partId?: string;
    locationId?: string;
    statusCode?: string;
    keyword?: string;
    includeArchived?: boolean;
    cursor?: string;
    limit?: number;
  }): Promise<ApiResult<PageDto<StockItemDto>>> {
    return read('stockItems.page', payload);
  },
  getStockItem(payload: { id: string }): Promise<ApiResult<StockItemDetailDto>> {
    return read('stockItems.get', payload);
  },
  receive(
    input: WriteInput<ReceiveStockPayload>
  ): Promise<WriteResult<{ commandId: string; stockItem: WrittenStockItemDto }>> {
    return write('stock.receive', input);
  },
  add(
    input: WriteInput<ChangeStockPayload>
  ): Promise<WriteResult<{ commandId: string; stockItem: WrittenStockItemDto }>> {
    return write('stock.add', input);
  },
  remove(
    input: WriteInput<ChangeStockPayload>
  ): Promise<WriteResult<{ commandId: string; stockItem: WrittenStockItemDto }>> {
    return write('stock.remove', input);
  },
  transfer(input: WriteInput<TransferStockPayload>): Promise<
    WriteResult<{
      commandId: string;
      stockItem: WrittenStockItemDto;
      createdStockItem?: WrittenStockItemDto;
    }>
  > {
    return write('stock.transfer', input);
  },
  adjust(
    input: WriteInput<AdjustStockPayload>
  ): Promise<WriteResult<{ commandId: string; stockItem: WrittenStockItemDto }>> {
    return write('stock.adjust', input);
  },
  merge(input: WriteInput<MergeStockPayload>): Promise<
    WriteResult<{
      commandId: string;
      stockItem: WrittenStockItemDto;
      archivedStockItemIds: string[];
    }>
  > {
    return write('stock.merge', input);
  },

  openStocktake(
    input: WriteInput<{ scopeLocationId?: string }>
  ): Promise<WriteResult<StocktakeDto>> {
    return write('stocktakes.open', input);
  },
  resumeOpenStocktake(
    input: WriteInput<{ stocktakeId: string }>
  ): Promise<WriteResult<StocktakeDto>> {
    return write('stocktakes.resumeOpen', input);
  },
  createStocktakeLine(
    input: WriteInput<{ stocktakeId: string; stockItemId: string }>
  ): Promise<WriteResult<StocktakeLineDto>> {
    return write('stocktakes.createLine', input);
  },
  countStocktakeLine(
    input: WriteInput<CountStocktakePayload>
  ): Promise<WriteResult<CountStocktakeResultDto>> {
    return write('stocktakes.count', input);
  },
  closeStocktake(
    input: WriteInput<{ stocktakeId: string; expectedVersion: number }>
  ): Promise<WriteResult<StocktakeDto>> {
    return write('stocktakes.close', input);
  },
  getStocktake(payload: { stocktakeId: string }): Promise<ApiResult<StocktakeDetailDto>> {
    return read('stocktakes.get', payload);
  },
  listStockTracking(payload: {
    stockItemId?: string;
    partId?: string;
    limit?: number;
    cursor?: string;
  }): Promise<ApiResult<PageDto<StockTrackingDto>>> {
    return read('stockTracking.list', payload);
  },

  listGroups(payload: { includeArchived?: boolean }): Promise<ApiResult<UserGroupDto[]>> {
    return read('admin.groups.list', payload);
  },
  saveGroup(input: WriteInput<SaveUserGroupPayload>): Promise<WriteResult<UserGroupDto>> {
    return write('admin.groups.save', input);
  },
  archiveGroup(input: WriteInput<SaveArchivePayload>): Promise<WriteResult<UserGroupDto>> {
    return write('admin.groups.archive', input);
  },
  listInvites(payload: { includeArchived?: boolean }): Promise<ApiResult<UserInviteDto[]>> {
    return read('admin.invites.list', payload);
  },
  createInvite(input: WriteInput<CreateUserInvitePayload>): Promise<WriteResult<UserInviteDto>> {
    return write('admin.invites.create', input);
  },
  cancelInvite(input: WriteInput<CancelUserInvitePayload>): Promise<WriteResult<UserInviteDto>> {
    return write('admin.invites.cancel', input);
  },
  listUsers(payload: { includeArchived?: boolean }): Promise<ApiResult<UserDto[]>> {
    return read('admin.users.list', payload);
  },
  setUserActive(input: WriteInput<SetUserActivePayload>): Promise<WriteResult<UserDto>> {
    return write('admin.users.setActive', input);
  },
  setMembership(
    input: WriteInput<SetMembershipPayload>
  ): Promise<WriteResult<UserGroupMembershipDto>> {
    return write('admin.memberships.set', input);
  },

  listParameterTemplates(payload: {
    includeArchived?: boolean;
  }): Promise<ApiResult<ParameterTemplateDto[]>> {
    return read('parameters.templates.list', payload);
  },
  saveParameterTemplate(
    input: WriteInput<{
      id?: string;
      name: string;
      modelType?: 'part';
      description?: string;
      unit?: string;
      choices?: string[];
      isCheckbox?: boolean;
      uniqueScope?: 'none' | 'model';
      expectedVersion?: number;
    }>
  ): Promise<WriteResult<ParameterTemplateDto>> {
    return write('parameters.templates.save', input);
  },
  listCategoryDefaults(payload: {
    categoryId?: string;
    includeArchived?: boolean;
  }): Promise<ApiResult<CategoryParameterDefaultDto[]>> {
    return read('parameters.defaults.list', payload);
  },
  saveCategoryDefault(
    input: WriteInput<{
      categoryId: string;
      templateId: string;
      defaultValue: string | boolean;
      expectedVersion?: number;
    }>
  ): Promise<WriteResult<CategoryParameterDefaultDto>> {
    return write('parameters.defaults.save', input);
  },
  listPartParameters(payload: { partId: string }): Promise<ApiResult<PartParameterDto[]>> {
    return read('parameters.parts.list', payload);
  },
  savePartParameter(
    input: WriteInput<{
      partId: string;
      templateId: string;
      value: string | boolean;
      expectedVersion?: number;
    }>
  ): Promise<WriteResult<PartParameterDto>> {
    return write('parameters.parts.save', input);
  }
};
