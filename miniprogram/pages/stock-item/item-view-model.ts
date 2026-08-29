import type { StockItemDetailDto, StockTrackingDto } from '../../models/core-api';

export type StockItemTab = 'overview' | 'history';
export type StockItemId = 'add' | 'remove' | 'transfer' | 'adjust' | 'merge' | 'count';

type Metadata = {
  id: string;
  icon: string;
  label: string;
  value: string;
  description?: string;
  target?: 'part' | 'location';
  targetId?: string;
};

export interface StockItemHistoryState {
  items: StockTrackingDto[];
  loading: boolean;
  error: string;
  loaded: boolean;
  shouldLoad: boolean;
  hasMore: boolean;
  nextCursor: string;
}

export interface StockItemViewState {
  tabs: Array<{ value: StockItemTab; label: string }>;
  activeTab: StockItemTab;
  header: {
    title: string;
    subtitle: string;
    description: string;
    image: string;
    status: string;
    statusTheme: string;
  };
  archived: boolean;
  readOnly: boolean;
  metadata: Metadata[];
  commandIds: StockItemId[];
  commands: Array<{ id: StockItemId; label: string }>;
  commandSheetItems: Array<{ label: string; icon: string; color?: string }>;
  history: StockItemHistoryState;
}

const TABS: Array<{ value: StockItemTab; label: string }> = [
  { value: 'overview', label: '概览' },
  { value: 'history', label: '历史' }
];

const COMMAND_LABELS: Record<StockItemId, string> = {
  add: '入库增加',
  remove: '出库扣减',
  transfer: '转移库位',
  adjust: '调整数量',
  merge: '合并库存',
  count: '盘点计数'
};

const COMMAND_ICONS: Record<StockItemId, string> = {
  add: 'add-circle',
  remove: 'remove-circle',
  transfer: 'swap',
  adjust: 'edit-1',
  merge: 'git-merge',
  count: 'check-circle'
};

export function createStockItemViewState(detailData: StockItemDetailDto): StockItemViewState {
  const { stockItem, part, location, status } = detailData;
  const archived = stockItem.archivedAt !== undefined;
  const canChange = detailData.allowedActions.includes('change') && !archived;
  const movable = canChange && status.isAvailable && stockItem.quantityAtomic > 0n;
  const commandIds: StockItemId[] = [];
  if (canChange) {
    if (part.trackingMode !== 'serial') commandIds.push('add');
    if (movable) commandIds.push('remove', 'transfer');
    commandIds.push('adjust');
    if (part.trackingMode !== 'serial') commandIds.push('merge');
    commandIds.push('count');
  }

  const metadata: Metadata[] = [
    {
      id: 'part',
      icon: 'app',
      label: '物料',
      value: part.ipn || part.name,
      description: part.name,
      target: 'part',
      targetId: part.id
    },
    {
      id: 'quantity',
      icon: 'layers',
      label: '数量',
      value: stockItem.quantity.value + ' ' + part.unit
    },
    {
      id: 'location',
      icon: 'location',
      label: '库位',
      value: location.name,
      description: location.description,
      target: 'location',
      targetId: location.id
    },
    { id: 'status', icon: 'check-circle', label: '状态', value: status.name },
    {
      id: 'tracking',
      icon: 'barcode',
      label: '追踪模式',
      value:
        part.trackingMode === 'batch'
          ? '批次追踪'
          : part.trackingMode === 'serial'
            ? '序列号追踪'
            : '数量追踪'
    }
  ];
  if (stockItem.batchCode)
    metadata.push({ id: 'batch', icon: 'layers', label: '批次号', value: stockItem.batchCode });
  if (stockItem.serialNumber)
    metadata.push({
      id: 'serial',
      icon: 'calculator',
      label: '序列号',
      value: stockItem.serialNumber
    });
  if (stockItem.barcode)
    metadata.push({ id: 'barcode', icon: 'barcode', label: '条码', value: stockItem.barcode });
  if (stockItem.note)
    metadata.push({ id: 'note', icon: 'chat', label: '备注', value: stockItem.note });
  if (stockItem.sourceStockItemId) {
    metadata.push({
      id: 'source',
      icon: 'git-branch',
      label: '来源',
      value: '由其他库存实体拆分生成'
    });
  }
  if (stockItem.mergedFromStockItemIds?.length) {
    metadata.push({
      id: 'merged',
      icon: 'git-merge',
      label: '合并来源数',
      value: String(stockItem.mergedFromStockItemIds.length)
    });
  }

  const title = part.ipn || part.name;
  const commands = commandIds.map((id) => ({ id, label: COMMAND_LABELS[id] }));
  return {
    tabs: TABS,
    activeTab: 'overview',
    header: {
      title,
      subtitle: part.name,
      description: stockItem.serialNumber
        ? '序列号 ' + stockItem.serialNumber
        : stockItem.batchCode
          ? '批次 ' + stockItem.batchCode
          : location.name,
      image: part.imageFileId ?? '',
      status: stockItem.quantity.value + ' ' + part.unit,
      statusTheme: status.isAvailable ? 'success' : 'warning'
    },
    archived,
    readOnly: !canChange,
    metadata,
    commandIds,
    commands,
    commandSheetItems: commands.map((item) => ({
      label: item.label,
      icon: COMMAND_ICONS[item.id],
      ...(item.id === 'remove' ? { color: '#c9353e' } : {})
    })),
    history: {
      items: [],
      loading: false,
      error: '',
      loaded: false,
      shouldLoad: false,
      hasMore: false,
      nextCursor: ''
    }
  };
}

export function selectStockItemTab(
  state: StockItemViewState,
  tab: StockItemTab
): StockItemViewState {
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

export function beginStockItemHistoryLoad(state: StockItemViewState): StockItemViewState {
  return { ...state, history: { ...state.history, loading: true, shouldLoad: false, error: '' } };
}

export function failStockItemHistoryLoad(
  state: StockItemViewState,
  message: string
): StockItemViewState {
  return {
    ...state,
    history: { ...state.history, loading: false, error: message, shouldLoad: true }
  };
}

export function applyStockItemHistoryPage(
  state: StockItemViewState,
  items: StockTrackingDto[],
  nextCursor = ''
): StockItemViewState {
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
