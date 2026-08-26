import type { PartDetailDto, PartDto, StockItemDto, StockTrackingDto } from '../../models/core-api';

export type PartDetailTab = 'overview' | 'stockItems' | 'history' | 'parameters';

type Metadata = { label: string; value: string };
type FilterOption = { label: string; value: string };
type StockItemCard = {
  id: string;
  title: string;
  subtitle: string;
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
}

export interface PartDetailViewState {
  tabs: Array<{ value: PartDetailTab; label: string }>;
  activeTab: PartDetailTab;
  title: string;
  subtitle: string;
  description: string;
  archived: boolean;
  overview: { metadata: Metadata[]; flags: string[] };
  allStockItems: StockItemDto[];
  stockItems: StockItemCard[];
  visibleStockItems: StockItemCard[];
  locationFilters: FilterOption[];
  statusFilters: FilterOption[];
  filters: { locationId: string; statusCode: string };
  canReceive: boolean;
  history: PartHistoryState;
  parameters: Array<{ id: string; label: string; value: string }>;
  allowedActions: string[];
}

const TABS: Array<{ value: PartDetailTab; label: string }> = [
  { value: 'overview', label: '概览' },
  { value: 'stockItems', label: '库存项' },
  { value: 'history', label: '历史' },
  { value: 'parameters', label: '参数' }
];

const FLAG_LABELS: Array<[keyof PartDto['flags'], string]> = [
  ['assembly', '装配体'],
  ['component', '零件'],
  ['purchaseable', '可采购'],
  ['salable', '可销售'],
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
  return item.serialNumber ?? item.batchCode ?? item.internalCode;
}

function toStockItemCard(item: StockItemDto): StockItemCard {
  const metadata: Metadata[] = [{ label: '数量', value: item.quantity.value }];
  if (item.serialNumber) metadata.push({ label: '序列号', value: item.serialNumber });
  else if (item.batchCode) metadata.push({ label: '批次', value: item.batchCode });

  return {
    id: item.id,
    title: stockItemTitle(item),
    subtitle: item.statusCode + ' · ' + item.locationId,
    metadata,
    actions: [{ id: 'open', label: '查看' }],
    archived: item.archivedAt !== undefined
  };
}

function uniqueFilters(
  items: StockItemDto[],
  field: 'locationId' | 'statusCode',
  allLabel: string
): FilterOption[] {
  const values = [...new Set(items.map((item) => item[field]))].sort((left, right) =>
    left.localeCompare(right, 'zh-Hans-CN')
  );
  return [{ label: allLabel, value: '' }, ...values.map((value) => ({ label: value, value }))];
}

function parameterValue(value: string | boolean): string {
  if (typeof value === 'boolean') return value ? '是' : '否';
  return value;
}

export function receiveIntoPartRoute(partId: string): string {
  return '/pages/stock-command/index?kind=receive&partId=' + encodeURIComponent(partId);
}

export function createPartDetailViewState(detailData: PartDetailDto): PartDetailViewState {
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
    title: part.name,
    subtitle: part.ipn + ' · ' + part.revision,
    description: part.description,
    archived,
    overview: {
      metadata: [
        { label: 'IPN', value: part.ipn },
        { label: '追踪模式', value: trackingLabel(part.trackingMode) },
        { label: '单位', value: part.unit },
        { label: '精度', value: String(part.quantityPrecision) },
        { label: '总库存', value: detailData.stock.value }
      ],
      flags: FLAG_LABELS.filter(([flag]) => part.flags[flag]).map(([, label]) => label)
    },
    stockItems: activeCards,
    allStockItems: activeStockItems,
    visibleStockItems: activeCards,
    locationFilters: uniqueFilters(activeStockItems, 'locationId', '全部库位'),
    statusFilters: uniqueFilters(activeStockItems, 'statusCode', '全部状态'),
    filters: { locationId: '', statusCode: '' },
    canReceive: !archived && detailData.allowedActions.includes('add'),
    history: {
      items: [],
      loading: false,
      error: '',
      loaded: false,
      shouldLoad: false,
      hasMore: false
    },
    parameters: detailData.parameters.map((item) => ({
      id: item.id,
      label: item.templateId,
      value: parameterValue(item.value)
    })),
    allowedActions: [...detailData.allowedActions]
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
  hasMore: boolean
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
      hasMore
    }
  };
}
