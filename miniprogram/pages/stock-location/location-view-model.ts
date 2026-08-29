import type { StockItemDto, StockLocationDetailDto, StockLocationDto } from '../../models/core-api';

export type LocationTab = 'details' | 'stockItems';

type DetailRow = {
  id: string;
  icon: string;
  label: string;
  value: string;
  description?: string;
};

export interface LocationHeader {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  archived: boolean;
}

export interface AncestorPathItem {
  id: string;
  label: string;
}

export interface ChildLocationCard {
  id: string;
  title: string;
  subtitle: string;
  icon: string;
  value: string;
  metadata: Array<{ label: string; value: string }>;
  actions: Array<{ id: string; label: string }>;
  archived: boolean;
}

export interface StockItemRow {
  id: string;
  title: string;
  subtitle: string;
  image: string;
  icon: string;
  value: string;
  metadata: Array<{ label: string; value: string }>;
  actions: Array<{ id: string; label: string }>;
  archived: boolean;
}

export interface LocationViewState {
  tabs: Array<{ value: LocationTab; label: string }>;
  activeTab: LocationTab;
  header: LocationHeader;
  details: DetailRow[];
  ancestorPath: AncestorPathItem[];
  childLocations: ChildLocationCard[];
  allStockItems: StockItemDto[];
  stockItems: StockItemRow[];
  stockItemsPage: { loading: boolean; error: string; nextCursor: string; hasMore: boolean };
  canReceive: boolean;
  canCreateChild: boolean;
  canEdit: boolean;
  canArchive: boolean;
  allowedActions: string[];
}

function locationSubtitle(location: StockLocationDto): string {
  const kind = location.isExternal ? '外部库位' : '内部库位';
  return location.archivedAt ? kind + ' · 已归档' : kind;
}

function trackingTitle(item: StockItemDto): string {
  return item.partIpn ?? item.partName ?? item.serialNumber ?? item.batchCode ?? '未命名库存';
}

function trackingIdentity(item: StockItemDto): string {
  return item.serialNumber ?? item.batchCode ?? '未追踪库存';
}

function trackingLabel(item: StockItemDto): string {
  if (item.serialNumber) return '序列号追踪';
  if (item.batchCode) return '批次追踪';
  return '数量追踪';
}

function toStockItemRow(item: StockItemDto, locationArchived: boolean): StockItemRow {
  const title = trackingTitle(item);
  const identity = trackingIdentity(item);
  const subtitle = [
    item.partIpn && item.partName ? item.partName : '',
    title !== identity ? identity : ''
  ]
    .filter(Boolean)
    .join(' · ');
  return {
    id: item.id,
    title,
    subtitle,
    image: item.partImageFileId ?? '',
    icon: 'layers',
    value: item.quantity.value,
    metadata: [
      { label: '状态', value: item.statusName ?? '未知状态' },
      { label: '追踪', value: trackingLabel(item) }
    ],
    actions:
      !locationArchived && item.archivedAt === undefined ? [{ id: 'open', label: '查看' }] : [],
    archived: item.archivedAt !== undefined
  };
}

export function receiveIntoLocationRoute(locationId: string): string {
  return '/pages/stock-command/index?kind=receive&locationId=' + encodeURIComponent(locationId);
}

export function createLocationViewState(
  detail: StockLocationDetailDto,
  options: { canReceiveStock?: boolean } = {}
): LocationViewState {
  const { location } = detail;
  const archived = location.archivedAt !== undefined;
  const childLocations = [...detail.childLocations]
    .sort((left, right) => left.name.localeCompare(right.name, 'zh-Hans-CN'))
    .map((item) => ({
      id: item.id,
      title: item.name,
      subtitle: locationSubtitle(item),
      icon: 'location',
      value: String(item.activeStockItemCount),
      metadata: [
        { label: '子库位', value: String(item.activeChildCount) },
        { label: '库存实体', value: String(item.activeStockItemCount) }
      ],
      actions: [{ id: 'open', label: '查看' }],
      archived: item.archivedAt !== undefined
    }));
  const stockItems = [...detail.stockItems]
    .sort((left, right) =>
      left.partId === right.partId
        ? left.id.localeCompare(right.id)
        : left.partId.localeCompare(right.partId)
    )
    .map((item) => toStockItemRow(item, archived));

  return {
    tabs: [
      { value: 'details', label: '详情' },
      { value: 'stockItems', label: '库存项' }
    ],
    activeTab: 'details',
    header: {
      id: location.id,
      title: location.name,
      subtitle: locationSubtitle(location),
      description: location.description,
      archived
    },
    details: [
      {
        id: 'path',
        icon: 'location',
        label: '库位路径',
        value: [...detail.ancestors.map((item) => item.name), location.name].join(' / ')
      },
      {
        id: 'children',
        icon: 'tree-round-dot-vertical',
        label: '子库位',
        value: String(location.activeChildCount)
      },
      {
        id: 'stock',
        icon: 'layers',
        label: '库存实体',
        value: String(location.activeStockItemCount)
      },
      {
        id: 'type',
        icon: location.isExternal ? 'link' : 'home',
        label: '库位类型',
        value: location.isExternal ? '外部库位' : '内部库位',
        description: location.isStructural ? '结构库位，不直接存放库存' : '可直接存放库存'
      }
    ],
    ancestorPath: [
      ...detail.ancestors.map((item) => ({ id: item.id, label: item.name })),
      { id: location.id, label: location.name }
    ],
    childLocations,
    allStockItems: detail.stockItems,
    stockItems,
    stockItemsPage: {
      loading: false,
      error: '',
      nextCursor: detail.stockItemsNextCursor ?? '',
      hasMore: Boolean(detail.stockItemsNextCursor)
    },
    canReceive:
      !archived &&
      !location.isStructural &&
      options.canReceiveStock === true &&
      stockItems.every((item) => !item.archived),
    canCreateChild: !archived && detail.allowedActions.includes('add'),
    canEdit: !archived && detail.allowedActions.includes('change'),
    canArchive: !archived && detail.allowedActions.includes('delete'),
    allowedActions: [...detail.allowedActions]
  };
}

export function beginLocationStockItemsLoad(state: LocationViewState): LocationViewState {
  return {
    ...state,
    stockItemsPage: { ...state.stockItemsPage, loading: true, error: '' }
  };
}

export function failLocationStockItemsLoad(
  state: LocationViewState,
  message: string
): LocationViewState {
  return {
    ...state,
    stockItemsPage: { ...state.stockItemsPage, loading: false, error: message }
  };
}

export function applyLocationStockItemsPage(
  state: LocationViewState,
  items: StockItemDto[],
  nextCursor = ''
): LocationViewState {
  const existingIds = new Set(state.allStockItems.map((item) => item.id));
  const allStockItems = [
    ...state.allStockItems,
    ...items.filter((item) => !item.archivedAt && !existingIds.has(item.id))
  ];
  return {
    ...state,
    allStockItems,
    stockItems: allStockItems
      .slice()
      .sort((left, right) =>
        left.partId === right.partId
          ? left.id.localeCompare(right.id)
          : left.partId.localeCompare(right.partId)
      )
      .map((item) => toStockItemRow(item, state.header.archived)),
    stockItemsPage: {
      loading: false,
      error: '',
      nextCursor,
      hasMore: Boolean(nextCursor)
    }
  };
}

export function selectLocationTab(state: LocationViewState, tab: LocationTab): LocationViewState {
  if (!state.tabs.some((item) => item.value === tab)) return state;
  return { ...state, activeTab: tab };
}
