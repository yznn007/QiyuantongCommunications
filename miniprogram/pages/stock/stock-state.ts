import type {
  CrudPermission,
  DashboardDto,
  QuantityDto,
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
  metadata: Array<{ label: string; value: string }>;
  actions: Array<{ id: string; label: string }>;
}

export interface StockQuickActions {
  createLocation: boolean;
  startStocktake: boolean;
}

export interface StockWorkspaceState {
  metrics: StockMetric[];
  quantityGroups: QuantityGroup[];
  topLocations: StockLocationCard[];
  recentTracking: StockTrackingDto[];
  quickActions: StockQuickActions;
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

export function createStockWorkspaceState(input: {
  dashboard: DashboardDto;
  roles: WorkspaceRoles;
}): StockWorkspaceState {
  const { dashboard, roles } = input;
  return {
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
      metadata: [
        { label: '子库位', value: String(location.activeChildCount) },
        { label: '库存实体', value: String(location.activeStockItemCount) }
      ],
      actions: [{ id: 'open', label: '查看' }]
    })),
    recentTracking: [...dashboard.recentTracking],
    quickActions: {
      createLocation: hasPermission(roles, 'stockLocation', 'add'),
      startStocktake: hasPermission(roles, 'stockItem', 'change')
    }
  };
}
