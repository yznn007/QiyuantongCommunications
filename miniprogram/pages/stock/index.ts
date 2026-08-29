import { coreInventoryApi } from '../../services/core-inventory-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import { routes } from '../../utils/routes';
import { syncCustomTabBar } from '../../utils/tab-bar';
import { createStockWorkspaceState, type StockWorkspaceState } from './stock-state';
import type { CrudPermission, DashboardDto, StockItemDto } from '../../models/core-api';

const initialAppearance = currentAppearancePresentation();

interface WorkspaceErrorState {
  title: string;
  description: string;
  retryText: string;
}

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    loading: true,
    activeTab: 'locations',
    actionSheetVisible: false,
    dashboard: null as DashboardDto | null,
    roles: {} as Partial<Record<string, CrudPermission[]>>,
    stockItems: [] as StockItemDto[],
    keyword: '',
    selectedLocationId: '',
    selectedStatusCode: '',
    stockLocationFilters: [{ value: '', label: '全部库位' }],
    stockStatusFilters: [{ value: '', label: '全部状态' }],
    nextStockItemCursor: '',
    nextTopLocationCursor: '',
    loadingMoreStockItems: false,
    loadingMoreLocations: false,
    stockItemRequestSequence: 0,
    workspace: null as StockWorkspaceState | null,
    errorState: null as WorkspaceErrorState | null
  },

  onShow() {
    syncCustomTabBar(this, '/pages/stock/index');
    syncAppearance(this);
    void this.load();
  },

  async load() {
    this.setData({ loading: true, errorState: null });
    const [dashboardResult, bootstrapResult, stockItemsResult] = await Promise.all([
      coreInventoryApi.dashboardSummary(),
      coreInventoryApi.bootstrap(),
      coreInventoryApi.listStockItemsPage({
        ...(this.data.selectedLocationId ? { locationId: this.data.selectedLocationId } : {}),
        ...(this.data.selectedStatusCode ? { statusCode: this.data.selectedStatusCode } : {}),
        ...(this.data.keyword.trim() ? { keyword: this.data.keyword.trim() } : {}),
        limit: 20
      })
    ]);

    let errorDescription = '请稍后重试';
    if (!dashboardResult.ok) {
      errorDescription = dashboardResult.error.message;
    } else if (!bootstrapResult.ok) {
      errorDescription = bootstrapResult.error.message;
    } else if (!stockItemsResult.ok) {
      errorDescription = stockItemsResult.error.message;
    }

    if (!dashboardResult.ok || !bootstrapResult.ok || !stockItemsResult.ok) {
      this.setData({
        loading: false,
        workspace: null,
        errorState: {
          title: '库存工作台加载失败',
          description: errorDescription,
          retryText: '重新加载'
        }
      });
      return;
    }
    if (bootstrapResult.data.state !== 'ready') {
      void wx.redirectTo({ url: '/pages/access/index' });
      return;
    }

    this.setData({
      loading: false,
      dashboard: dashboardResult.data,
      roles: bootstrapResult.data.roles,
      stockItems: stockItemsResult.data.items,
      nextStockItemCursor: stockItemsResult.data.nextCursor ?? '',
      nextTopLocationCursor: dashboardResult.data.topLocationsNextCursor ?? '',
      stockLocationFilters: [
        { value: '', label: '全部库位' },
        ...dashboardResult.data.stockItemLocationFilters
      ],
      stockStatusFilters: [
        { value: '', label: '全部状态' },
        ...dashboardResult.data.stockItemStatusFilters
      ],
      loadingMoreStockItems: false,
      loadingMoreLocations: false,
      workspace: createStockWorkspaceState({
        dashboard: dashboardResult.data,
        roles: bootstrapResult.data.roles,
        stockItems: stockItemsResult.data.items
      })
    });
  },

  async loadStockItems(reset: boolean) {
    if (!reset && (!this.data.nextStockItemCursor || this.data.loadingMoreStockItems)) return;
    const requestSequence = this.data.stockItemRequestSequence + 1;
    this.setData({
      loadingMoreStockItems: true,
      stockItemRequestSequence: requestSequence,
      ...(reset ? { stockItems: [], nextStockItemCursor: '' } : {})
    });
    const result = await coreInventoryApi.listStockItemsPage({
      ...(this.data.selectedLocationId ? { locationId: this.data.selectedLocationId } : {}),
      ...(this.data.selectedStatusCode ? { statusCode: this.data.selectedStatusCode } : {}),
      ...(this.data.keyword.trim() ? { keyword: this.data.keyword.trim() } : {}),
      ...(!reset && this.data.nextStockItemCursor ? { cursor: this.data.nextStockItemCursor } : {}),
      limit: 20
    });
    if (requestSequence !== this.data.stockItemRequestSequence) return;
    if (!result.ok) {
      this.setData({ loadingMoreStockItems: false });
      void wx.showToast({ title: result.error.message, icon: 'none' });
      return;
    }
    const dashboard = this.data.dashboard;
    if (!dashboard) {
      this.setData({ loadingMoreStockItems: false });
      return;
    }
    const stockItems = [
      ...(reset ? [] : this.data.stockItems),
      ...result.data.items.filter(
        (item) => !this.data.stockItems.some((existing) => existing.id === item.id)
      )
    ];
    this.setData({
      stockItems,
      nextStockItemCursor: result.data.nextCursor ?? '',
      loadingMoreStockItems: false,
      workspace: createStockWorkspaceState({
        dashboard,
        roles: this.data.roles,
        stockItems
      })
    });
  },

  onLoadMoreStockItems() {
    void this.loadStockItems(false);
  },

  onStockKeywordInput(event: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.setData({ keyword: event.detail.value });
  },

  onStockSearch() {
    void this.loadStockItems(true);
  },

  onStockSearchClear() {
    this.setData({ keyword: '' });
    void this.loadStockItems(true);
  },

  onStockLocationFilter(event: WechatMiniprogram.CustomEvent<{ value: string | number }>) {
    this.setData({ selectedLocationId: String(event.detail.value) });
    void this.loadStockItems(true);
  },

  onStockStatusFilter(event: WechatMiniprogram.CustomEvent<{ value: string | number }>) {
    this.setData({ selectedStatusCode: String(event.detail.value) });
    void this.loadStockItems(true);
  },

  async onLoadMoreLocations() {
    if (!this.data.nextTopLocationCursor || this.data.loadingMoreLocations) return;
    this.setData({ loadingMoreLocations: true });
    const result = await coreInventoryApi.listLocationsPage({
      cursor: this.data.nextTopLocationCursor,
      limit: 20
    });
    if (!result.ok) {
      this.setData({ loadingMoreLocations: false });
      void wx.showToast({ title: result.error.message, icon: 'none' });
      return;
    }
    const dashboard = this.data.dashboard;
    if (!dashboard) {
      this.setData({ loadingMoreLocations: false });
      return;
    }
    const existingIds = new Set(dashboard.topLocations.map((location) => location.id));
    const nextDashboard: DashboardDto = {
      ...dashboard,
      topLocations: [
        ...dashboard.topLocations,
        ...result.data.items.filter((location) => !existingIds.has(location.id))
      ]
    };
    if (result.data.nextCursor) nextDashboard.topLocationsNextCursor = result.data.nextCursor;
    else delete nextDashboard.topLocationsNextCursor;
    this.setData({
      dashboard: nextDashboard,
      nextTopLocationCursor: result.data.nextCursor ?? '',
      loadingMoreLocations: false,
      workspace: createStockWorkspaceState({
        dashboard: nextDashboard,
        roles: this.data.roles,
        stockItems: this.data.stockItems
      })
    });
  },

  onRetry() {
    void this.load();
  },

  onTabChange(event: WechatMiniprogram.CustomEvent<{ value: string | number }>) {
    this.setData({
      activeTab: String(event.detail.value) === 'stockItems' ? 'stockItems' : 'locations'
    });
  },

  onLocationTap(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const id = String(event.currentTarget.dataset.locationId ?? '');
    if (id) void wx.navigateTo({ url: routes.stockLocation(id) });
  },

  onLocationAction(event: WechatMiniprogram.CustomEvent<{ id: string }>) {
    if (event.detail.id !== 'open') return;
    const id = String(event.currentTarget.dataset.locationId ?? '');
    if (id) void wx.navigateTo({ url: routes.stockLocation(id) });
  },

  onStockItemTap(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const id = String(event.currentTarget.dataset.stockItemId ?? '');
    if (id) void wx.navigateTo({ url: routes.stockItem(id) });
  },

  onStockItemAction(event: WechatMiniprogram.CustomEvent<{ id: string }>) {
    if (event.detail.id !== 'open') return;
    const id = String(event.currentTarget.dataset.stockItemId ?? '');
    if (id) void wx.navigateTo({ url: routes.stockItem(id) });
  },

  onOpenActions() {
    if (!this.data.workspace?.quickActionItems.length) return;
    this.setData({ actionSheetVisible: true });
  },

  onActionSheetVisibleChange(event: WechatMiniprogram.CustomEvent<{ visible: boolean }>) {
    this.setData({ actionSheetVisible: event.detail.visible });
  },

  onActionSheetClose() {
    this.setData({ actionSheetVisible: false });
  },

  onActionSelected(event: WechatMiniprogram.CustomEvent<{ index: number }>) {
    const action = this.data.workspace?.quickActionIds[event.detail.index];
    this.setData({ actionSheetVisible: false });
    if (action === 'createLocation') this.onCreateLocation();
    if (action === 'startStocktake') this.onStartStocktake();
  },

  onCreateLocation() {
    if (!this.data.workspace?.quickActions.createLocation) return;
    void wx.navigateTo({ url: routes.stockLocationEditor() });
  },

  onStartStocktake() {
    if (!this.data.workspace?.quickActions.startStocktake) return;
    void wx.navigateTo({ url: routes.stocktake() });
  }
});
