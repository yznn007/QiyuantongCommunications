import type { StockItemDto, StockLocationDetailDto, StockLocationDto } from '../../models/core-api';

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
  metadata: Array<{ label: string; value: string }>;
  actions: Array<{ id: string; label: string }>;
  archived: boolean;
}

export interface StockItemRow {
  id: string;
  title: string;
  subtitle: string;
  metadata: Array<{ label: string; value: string }>;
  actions: Array<{ id: string; label: string }>;
  archived: boolean;
}

export interface LocationViewState {
  header: LocationHeader;
  ancestorPath: AncestorPathItem[];
  childLocations: ChildLocationCard[];
  stockItems: StockItemRow[];
  canReceive: boolean;
  allowedActions: string[];
}

function locationSubtitle(location: StockLocationDto): string {
  const kind = location.isExternal ? '外部库位' : '内部库位';
  return location.archivedAt ? kind + ' · 已归档' : kind;
}

function trackingTitle(item: StockItemDto): string {
  return item.serialNumber ?? item.batchCode ?? item.partId;
}

function trackingLabel(item: StockItemDto): string {
  if (item.serialNumber) return '序列号追踪';
  if (item.batchCode) return '批次追踪';
  return '数量追踪';
}

export function receiveIntoLocationRoute(locationId: string): string {
  return '/pages/stock-command/index?kind=receive&locationId=' + encodeURIComponent(locationId);
}

export function createLocationViewState(detail: StockLocationDetailDto): LocationViewState {
  const { location } = detail;
  const archived = location.archivedAt !== undefined;
  const childLocations = [...detail.childLocations]
    .sort((left, right) => left.name.localeCompare(right.name, 'zh-Hans-CN'))
    .map((item) => ({
      id: item.id,
      title: item.name,
      subtitle: locationSubtitle(item),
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
    .map((item) => ({
      id: item.id,
      title: trackingTitle(item),
      subtitle: item.statusCode + ' · ' + trackingLabel(item),
      metadata: [{ label: '数量', value: item.quantity.value }],
      actions: !archived && item.archivedAt === undefined ? [{ id: 'open', label: '查看' }] : [],
      archived: item.archivedAt !== undefined
    }));

  return {
    header: {
      id: location.id,
      title: location.name,
      subtitle: locationSubtitle(location),
      description: location.description,
      archived
    },
    ancestorPath: [
      ...detail.ancestors.map((item) => ({ id: item.id, label: item.name })),
      { id: location.id, label: location.name }
    ],
    childLocations,
    stockItems,
    canReceive:
      !archived &&
      !location.isStructural &&
      detail.allowedActions.includes('add') &&
      stockItems.every((item) => !item.archived),
    allowedActions: [...detail.allowedActions]
  };
}
