import { describe, expect, it } from 'vitest';
import { buildAccessState } from '../miniprogram/pages/access/access-state';
import { createStockWorkspaceState } from '../miniprogram/pages/stock/stock-state';
import type {
  DashboardDto,
  QuantityDto,
  StockItemDto,
  StockTrackingDto
} from '../miniprogram/models/core-api';

const base = {
  version: 1,
  createdByUserId: 'user-1',
  updatedByUserId: 'user-1',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z'
};

const dashboard: DashboardDto = {
  partCount: 8,
  stockItemCount: 21,
  stockedPartCount: 5,
  quantities: [
    {
      ...({ quantityAtomic: 1500, precision: 2, value: '1.50' } satisfies QuantityDto),
      unit: 'pcs'
    },
    {
      ...({ quantityAtomic: 250, precision: 2, value: '2.50' } satisfies QuantityDto),
      unit: 'pcs'
    },
    { ...({ quantityAtomic: 7, precision: 0, value: '7' } satisfies QuantityDto), unit: 'g' }
  ],
  stockItemLocationFilters: [{ value: 'location-1', label: '成品架' }],
  stockItemStatusFilters: [{ value: 'available', label: '可用' }],
  topLocations: [
    {
      ...base,
      id: 'location-1',
      name: '成品架',
      description: '',
      isExternal: true,
      isStructural: false,
      activeChildCount: 3,
      activeStockItemCount: 9
    }
  ],
  recentTracking: [
    {
      ...base,
      id: 'tracking-1',
      commandId: 'command-1',
      lineNo: 1,
      stockItemId: 'stock-1',
      partId: 'part-1',
      kind: 'receive',
      deltaAtomic: 1500,
      beforeAtomic: 0,
      afterAtomic: 1500,
      note: '采购收货',
      actorUserId: 'user-1',
      occurredAt: '2026-01-02T08:30:00Z'
    } satisfies StockTrackingDto
  ]
};

const stockItem: StockItemDto = {
  ...base,
  id: 'stock-1',
  partId: 'part-1',
  partName: 'USB 线',
  partIpn: 'CABLE-USB',
  partDescription: 'Type-C 数据线',
  locationId: 'location-1',
  locationName: '成品架',
  locationPath: '主仓 / 成品架',
  statusCode: 'available',
  statusName: '可用',
  quantityAtomic: 250,
  batchCode: 'B-001',
  note: '',
  internalCode: 'internal-stock-1',
  quantity: { quantityAtomic: 250, precision: 2, value: '2.50' }
};

describe('访问等待页', () => {
  it('待邀请状态展示当前 OpenID 并支持复制入口', () => {
    const state = buildAccessState('pendingInvite', ' current-openid ');

    expect(state).toMatchObject({
      status: 'pendingInvite',
      title: '等待使用邀请',
      description: '请联系管理员接受邀请后重新进入',
      retryText: '重新检查',
      showRawIdentity: true,
      openid: 'current-openid'
    });
  });

  it('没有 OpenID 时不显示身份区域', () => {
    expect(buildAccessState('pendingInvite')).toMatchObject({
      status: 'pendingInvite',
      showRawIdentity: false
    });
  });
});

describe('库存工作台视图模型', () => {
  it('按单位分组并保留服务端十进制字符串', () => {
    const state = createStockWorkspaceState({
      dashboard,
      roles: {}
    });

    expect(state.quantityGroups).toEqual([
      {
        unit: 'pcs',
        quantities: [
          { quantityAtomic: 1500, precision: 2, value: '1.50' },
          { quantityAtomic: 250, precision: 2, value: '2.50' }
        ]
      },
      { unit: 'g', quantities: [{ quantityAtomic: 7, precision: 0, value: '7' }] }
    ]);
    expect(state.metrics).toEqual([
      { label: '物料', value: 8 },
      { label: '库存实体', value: 21 },
      { label: '有库存物料', value: 5 }
    ]);
  });

  it('渲染顶级库位卡和原始追溯数据', () => {
    const state = createStockWorkspaceState({
      dashboard,
      roles: {},
      stockItems: [stockItem]
    });

    expect(state.topLocations).toEqual([
      {
        id: 'location-1',
        title: '成品架',
        subtitle: '外部库位',
        icon: 'location',
        value: '9',
        metadata: [
          { label: '子库位', value: '3' },
          { label: '库存实体', value: '9' }
        ],
        actions: [{ id: 'open', label: '查看' }]
      }
    ]);
    expect(state.stockItems[0]).toMatchObject({
      id: 'stock-1',
      title: 'CABLE-USB',
      subtitle: 'USB 线 · 主仓 / 成品架',
      value: '2.50',
      status: '可用',
      metadata: [{ label: '追踪', value: '批次 B-001' }]
    });
    expect(state.recentTracking).toEqual(dashboard.recentTracking);
  });

  it('根据角色权限显示新建库位和发起盘点', () => {
    const permitted = createStockWorkspaceState({
      dashboard,
      roles: {
        stockLocation: ['add'],
        stockItem: ['change']
      }
    });
    const restricted = createStockWorkspaceState({
      dashboard,
      roles: {
        stockLocation: ['view'],
        stockItem: ['view']
      }
    });

    expect(permitted.quickActions).toEqual({ createLocation: true, startStocktake: true });
    expect(restricted.quickActions).toEqual({ createLocation: false, startStocktake: false });
  });
});
