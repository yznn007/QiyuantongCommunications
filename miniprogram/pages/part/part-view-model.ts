import type { PartDetailDto, PartDto, StockItemDto, StockTrackingDto } from '../../models/core-api';

export type PartDetailTab = 'overview' | 'stockItems' | 'history' | 'parameters';

type Metadata = { label: string; value: string };
type DetailRow = Metadata & { id: string; icon: string; description?: string };
type FilterOption = { label: string; value: string };
type StockItemCard = {
  id: string;
  title: string;
  subtitle: string;
  image: string;
  icon: string;
  value: string;
  metadata: Metadata[];
  actions: Array<{ id: string; label: string }>;
  archived: boolean;
};

export interface PartHistoryState {
  items: StockTrackingDto[];
  loading: boolean;
  error: string;
  loaded: boolean;
  shouldLoad: boolean;
  hasMore: boolean;
  nextCursor: string;
}

export interface PartDetailViewState {
  tabs: Array<{ value: PartDetailTab; label: string }>;
  activeTab: PartDetailTab;
  title: string;
  subtitle: string;
  description: string;
  image: string;
  stockLabel: string;
  archived: boolean;
  overview: { metadata: DetailRow[]; flags: string[] };
  allStockItems: StockItemDto[];
  stockItems: StockItemCard[];
  visibleStockItems: StockItemCard[];
  locationFilters: FilterOption[];
  statusFilters: FilterOption[];
  filters: { locationId: string; statusCode: string };
  stockItemsPage: { loading: boolean; error: string; nextCursor: string; hasMore: boolean };
  canReceive: boolean;
  canEdit: boolean;
  history: PartHistoryState;
  parameters: Array<{ id: string; label: string; description: string; value: string }>;
  allowedActions: string[];
}

const TABS: Array<{ value: PartDetailTab; label: string }> = [
  { value: 'overview', label: '详情' },
  { value: 'stockItems', label: '库存项' },
  { value: 'parameters', label: '参数' },
  { value: 'history', label: '历史' }
];

const FLAG_LABELS: Array<[keyof PartDto['flags'], string]> = [
  ['assembly', '装配体'],
  ['component', '零件'],
  ['consumable', '消耗品'],
  ['testable', '可测试'],
  ['virtual', '虚拟件'],
  ['template', '模板'],
  ['locked', '已锁定']
];

function trackingLabel(mode: PartDto['trackingMode']): string {
  if (mode === 'batch') return '批次追踪';
  if (mode === 'serial') return '序列号追踪';
  return '数量追踪';
}

function stockItemTitle(item: StockItemDto): string {
  return item.serialNumber ?? item.batchCode ?? '未追踪库存';
}

function toStockItemCard(item: StockItemDto): StockItemCard {
  const metadata: Metadata[] = [{ label: '数量', value: item.quantity.value }];
  if (item.serialNumber) metadata.push({ label: '序列号', value: item.serialNumber });
  else if (item.batchCode) metadata.push({ label: '批次', value: item.batchCode });

  return {
    id: item.id,
    title: stockItemTitle(item),
    subtitle:
      (item.locationName ?? '库存库位') + ' · ' + (item.statusName ?? trackingLabelForItem(item)),
    image: item.partImageFileId ?? '',
    icon: 'layers',
    value: item.quantity.value,
    metadata: metadata.filter((entry) => entry.label !== '数量'),
    actions: [{ id: 'open', label: '查看' }],
    archived: item.archivedAt !== undefined
  };
}

function trackingLabelForItem(item: StockItemDto): string {
  if (item.serialNumber) return '序列号追踪';
  if (item.batchCode) return '批次追踪';
  return '数量追踪';
}

function parameterValue(value: string | boolean, unit?: string): string {
  if (typeof value === 'boolean') return value ? '是' : '否';
  return value + (unit ? ' ' + unit : '');
}

export function receiveIntoPartRoute(partId: string): string {
  return '/pages/stock-command/index?kind=receive&partId=' + encodeURIComponent(partId);
}

export function createPartDetailViewState(
  detailData: PartDetailDto,
  options: { canReceiveStock?: boolean } = {}
): PartDetailViewState {
  const { part } = detailData;
  const archived = part.archivedAt !== undefined;
  const activeStockItems = detailData.stockItems.filter((item) => !item.archivedAt);
  const activeCards = activeStockItems
    .slice()
    .sort((left, right) => left.id.localeCompare(right.id))
    .map(toStockItemCard);

  return {
    tabs: TABS,
    activeTab: 'overview',
    title: part.ipn || part.name,
    subtitle: part.name + (part.revision ? ' · ' + part.revision : ''),
    description: part.description,
    image: part.imageFileId ?? '',
    stockLabel: detailData.stock.value + ' ' + part.unit,
    archived,
    overview: {
      metadata: [
        { id: 'ipn', icon: 'barcode', label: '内部料号', value: part.ipn },
        {
          id: 'stock',
          icon: 'layers',
          label: '可用库存',
          value: detailData.stock.value + ' ' + part.unit
        },
        {
          id: 'tracking',
          icon: 'layers',
          label: '追踪模式',
          value: trackingLabel(part.trackingMode)
        },
        { id: 'unit', icon: 'measurement', label: '计量单位', value: part.unit },
        {
          id: 'precision',
          icon: 'calculator',
          label: '数量精度',
          value: String(part.quantityPrecision)
        }
      ],
      flags: FLAG_LABELS.filter(([flag]) => part.flags[flag]).map(([, label]) => label)
    },
    stockItems: activeCards,
    allStockItems: activeStockItems,
    visibleStockItems: activeCards,
    locationFilters: [{ label: '全部库位', value: '' }, ...detailData.stockItemLocationFilters],
    statusFilters: [{ label: '全部状态', value: '' }, ...detailData.stockItemStatusFilters],
    filters: { locationId: '', statusCode: '' },
    stockItemsPage: {
      loading: false,
      error: '',
      nextCursor: detailData.stockItemsNextCursor ?? '',
      hasMore: Boolean(detailData.stockItemsNextCursor)
    },
    canReceive: !archived && options.canReceiveStock === true,
    canEdit: !archived && detailData.allowedActions.includes('change'),
    history: {
      items: [],
      loading: false,
      error: '',
      loaded: false,
      shouldLoad: false,
      hasMore: false,
      nextCursor: ''
    },
    parameters: detailData.parameters.map((item) => ({
      id: item.id,
      label: item.templateName ?? '未知参数',
      description: item.templateDescription ?? '',
      value: parameterValue(item.value, item.templateUnit)
    })),
    allowedActions: [...detailData.allowedActions]
  };
}

export function beginPartStockItemsLoad(state: PartDetailViewState): PartDetailViewState {
  return {
    ...state,
    stockItemsPage: { ...state.stockItemsPage, loading: true, error: '' }
  };
}

export function failPartStockItemsLoad(
  state: PartDetailViewState,
  message: string
): PartDetailViewState {
  return {
    ...state,
    stockItemsPage: { ...state.stockItemsPage, loading: false, error: message }
  };
}

export function applyPartStockItemsPage(
  state: PartDetailViewState,
  items: StockItemDto[],
  nextCursor = ''
): PartDetailViewState {
  const existingIds = new Set(state.allStockItems.map((item) => item.id));
  const allStockItems = [
    ...state.allStockItems,
    ...items.filter((item) => !item.archivedAt && !existingIds.has(item.id))
  ];
  const nextState: PartDetailViewState = {
    ...state,
    allStockItems,
    stockItems: allStockItems
      .slice()
      .sort((left, right) => left.id.localeCompare(right.id))
      .map(toStockItemCard),
    stockItemsPage: {
      loading: false,
      error: '',
      nextCursor,
      hasMore: Boolean(nextCursor)
    }
  };
  return filterPartStockItems(nextState, {});
}

export function resetPartStockItems(
  state: PartDetailViewState,
  patch: Partial<Pick<PartDetailViewState['filters'], 'locationId' | 'statusCode'>>
): PartDetailViewState {
  const filters = { ...state.filters, ...patch };
  return {
    ...state,
    filters,
    allStockItems: [],
    stockItems: [],
    visibleStockItems: [],
    stockItemsPage: { loading: true, error: '', nextCursor: '', hasMore: false }
  };
}

export function filterPartStockItems(
  state: PartDetailViewState,
  patch: Partial<Pick<PartDetailViewState['filters'], 'locationId' | 'statusCode'>>
): PartDetailViewState {
  const filters = { ...state.filters, ...patch };
  const visibleStockItems = state.allStockItems
    .filter(
      (item) =>
        (!filters.locationId || item.locationId === filters.locationId) &&
        (!filters.statusCode || item.statusCode === filters.statusCode)
    )
    .sort((left, right) => left.id.localeCompare(right.id))
    .map(toStockItemCard);
  return { ...state, filters, visibleStockItems };
}

export function selectPartDetailTab(
  state: PartDetailViewState,
  tab: PartDetailTab
): PartDetailViewState {
  if (!TABS.some((item) => item.value === tab)) return state;
  return {
    ...state,
    activeTab: tab,
    history:
      tab === 'history' && !state.history.loaded && !state.history.loading
        ? { ...state.history, shouldLoad: true }
        : { ...state.history, shouldLoad: false }
  };
}

export function beginPartHistoryLoad(state: PartDetailViewState): PartDetailViewState {
  return {
    ...state,
    history: { ...state.history, loading: true, shouldLoad: false, error: '' }
  };
}

export function failPartHistoryLoad(
  state: PartDetailViewState,
  message: string
): PartDetailViewState {
  return {
    ...state,
    history: { ...state.history, loading: false, error: message, shouldLoad: true }
  };
}

export function applyPartHistoryPage(
  state: PartDetailViewState,
  items: StockTrackingDto[],
  nextCursor = ''
): PartDetailViewState {
  const existingIds = new Set(state.history.items.map((item) => item.id));
  return {
    ...state,
    history: {
      ...state.history,
      items: [...state.history.items, ...items.filter((item) => !existingIds.has(item.id))],
      loading: false,
      error: '',
      loaded: true,
      shouldLoad: false,
      hasMore: Boolean(nextCursor),
      nextCursor
    }
  };
}
