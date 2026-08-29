import type {
  CrudPermission,
  DashboardDto,
  QuantityDto,
  StockItemDto,
  StockTrackingDto
} from '../../models/core-api';

type WorkspaceRoles = Partial<Record<string, CrudPermission[]>>;

export interface StockMetric {
  label: string;
  value: number;
}

export interface QuantityGroup {
  unit: string;
  quantities: QuantityDto[];
}

export interface StockLocationCard {
  id: string;
  title: string;
  subtitle: string;
  icon: string;
  value: string;
  metadata: Array<{ label: string; value: string }>;
  actions: Array<{ id: string; label: string }>;
}

export interface StockQuickActions {
  createLocation: boolean;
  startStocktake: boolean;
}

export interface StockItemCard {
  id: string;
  title: string;
  subtitle: string;
  image: string;
  icon: string;
  value: string;
  status: string;
  metadata: Array<{ label: string; value: string }>;
  actions: Array<{ id: string; label: string }>;
  archived: boolean;
}

export interface StockWorkspaceState {
  header: {
    title: string;
    subtitle: string;
    description: string;
    status: string;
  };
  metrics: StockMetric[];
  quantityGroups: QuantityGroup[];
  topLocations: StockLocationCard[];
  stockItems: StockItemCard[];
  recentTracking: StockTrackingDto[];
  quickActions: StockQuickActions;
  quickActionIds: Array<'createLocation' | 'startStocktake'>;
  quickActionItems: Array<{ label: string; icon: string }>;
}

function groupQuantities(quantities: Array<QuantityDto & { unit: string }>): QuantityGroup[] {
  const grouped = new Map<string, QuantityDto[]>();
  for (const { unit, ...quantity } of quantities) {
    const items = grouped.get(unit) ?? [];
    items.push(quantity);
    grouped.set(unit, items);
  }
  return [...grouped].map(([unit, groupQuantities]) => ({ unit, quantities: groupQuantities }));
}

function hasPermission(roles: WorkspaceRoles, role: string, permission: CrudPermission): boolean {
  return (roles[role] ?? []).includes(permission);
}

function stockItemTitle(item: StockItemDto): string {
  return item.partIpn ?? item.partName ?? item.serialNumber ?? item.batchCode ?? '未命名库存';
}

function stockItemTracking(item: StockItemDto): string {
  if (item.serialNumber) return `序列号 ${item.serialNumber}`;
  if (item.batchCode) return `批次 ${item.batchCode}`;
  return '数量追踪';
}

export function createStockWorkspaceState(input: {
  dashboard: DashboardDto;
  roles: WorkspaceRoles;
  stockItems?: StockItemDto[];
}): StockWorkspaceState {
  const { dashboard, roles } = input;
  const quickActions = {
    createLocation: hasPermission(roles, 'stockLocation', 'add'),
    startStocktake: hasPermission(roles, 'stockItem', 'change')
  };
  const quickActionIds: Array<'createLocation' | 'startStocktake'> = [];
  const quickActionItems: Array<{ label: string; icon: string }> = [];
  if (quickActions.createLocation) {
    quickActionIds.push('createLocation');
    quickActionItems.push({ label: '新建库位', icon: 'location' });
  }
  if (quickActions.startStocktake) {
    quickActionIds.push('startStocktake');
    quickActionItems.push({ label: '发起盘点', icon: 'check-circle' });
  }

  return {
    header: {
      title: '全部库存',
      subtitle:
        String(dashboard.partCount) + ' 种物料 · ' + String(dashboard.stockItemCount) + ' 个库存项',
      description: String(dashboard.stockedPartCount) + ' 种物料当前有库存',
      status: String(dashboard.stockItemCount) + ' 项'
    },
    metrics: [
      { label: '物料', value: dashboard.partCount },
      { label: '库存实体', value: dashboard.stockItemCount },
      { label: '有库存物料', value: dashboard.stockedPartCount }
    ],
    quantityGroups: groupQuantities(dashboard.quantities),
    topLocations: dashboard.topLocations.map((location) => ({
      id: location.id,
      title: location.name,
      subtitle: location.isExternal ? '外部库位' : '内部库位',
      icon: 'location',
      value: String(location.activeStockItemCount),
      metadata: [
        { label: '子库位', value: String(location.activeChildCount) },
        { label: '库存实体', value: String(location.activeStockItemCount) }
      ],
      actions: [{ id: 'open', label: '查看' }]
    })),
    stockItems: [...(input.stockItems ?? [])]
      .sort((left, right) =>
        stockItemTitle(left).localeCompare(stockItemTitle(right), 'zh-Hans-CN')
      )
      .map((item) => ({
        id: item.id,
        title: stockItemTitle(item),
        subtitle: [
          item.partIpn && item.partName ? item.partName : '',
          item.locationPath ?? item.locationName ?? '未设置库位'
        ]
          .filter(Boolean)
          .join(' · '),
        image: item.partImageFileId ?? '',
        icon: 'layers',
        value: item.quantity.value,
        status: item.statusName ?? '未知状态',
        metadata: [{ label: '追踪', value: stockItemTracking(item) }],
        actions: [{ id: 'open', label: '查看' }],
        archived: item.archivedAt !== undefined
      })),
    recentTracking: [...dashboard.recentTracking],
    quickActions,
    quickActionIds,
    quickActionItems
  };
}
