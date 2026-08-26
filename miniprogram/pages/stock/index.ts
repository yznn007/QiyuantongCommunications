import { coreInventoryApi } from '../../services/core-inventory-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import { routes } from '../../utils/routes';
import { syncCustomTabBar } from '../../utils/tab-bar';
import { createStockWorkspaceState, type StockWorkspaceState } from './stock-state';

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
    const [dashboardResult, bootstrapResult] = await Promise.all([
      coreInventoryApi.dashboardSummary(),
      coreInventoryApi.bootstrap()
    ]);

    let errorDescription = '请稍后重试';
    if (!dashboardResult.ok) {
      errorDescription = dashboardResult.error.message;
    } else if (!bootstrapResult.ok) {
      errorDescription = bootstrapResult.error.message;
    }

    if (!dashboardResult.ok || !bootstrapResult.ok) {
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
      workspace: createStockWorkspaceState({
        dashboard: dashboardResult.data,
        roles: bootstrapResult.data.roles
      })
    });
  },

  onRetry() {
    void this.load();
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

  onCreateLocation() {
    if (!this.data.workspace?.quickActions.createLocation) return;
    void wx.navigateTo({ url: '/pages/stock-location/index?id=new' });
  },

  onStartStocktake() {
    if (!this.data.workspace?.quickActions.startStocktake) return;
    void wx.navigateTo({ url: '/pages/stocktake/index' });
  }
});
