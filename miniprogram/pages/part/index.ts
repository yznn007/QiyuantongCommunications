import { coreInventoryApi } from '../../services/core-inventory-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import { routes } from '../../utils/routes';
import {
  applyPartHistoryPage,
  applyPartStockItemsPage,
  beginPartHistoryLoad,
  beginPartStockItemsLoad,
  createPartDetailViewState,
  failPartHistoryLoad,
  failPartStockItemsLoad,
  receiveIntoPartRoute,
  resetPartStockItems,
  selectPartDetailTab,
  type PartDetailTab,
  type PartDetailViewState
} from './part-view-model';

const initialAppearance = currentAppearancePresentation();

interface DetailErrorState {
  title: string;
  description: string;
  retryText: string;
}

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    loading: true,
    partId: '',
    stockItemRequestSequence: 0,
    view: null as PartDetailViewState | null,
    errorState: null as DetailErrorState | null
  },

  onLoad(options: Record<string, string | undefined>) {
    this.setData({ partId: options.id ?? '' });
  },

  onShow() {
    syncAppearance(this);
    void this.load();
  },

  async load() {
    const partId = this.data.partId;
    if (!partId) {
      this.setData({
        loading: false,
        view: null,
        errorState: {
          title: '物料不存在',
          description: '页面参数不完整，请返回物料列表后重试',
          retryText: '返回物料'
        }
      });
      return;
    }

    this.setData({ loading: true, errorState: null });
    const [result, bootstrapResult] = await Promise.all([
      coreInventoryApi.getPart({ id: partId }),
      coreInventoryApi.bootstrap()
    ]);
    if (!result.ok) {
      this.setData({
        loading: false,
        view: null,
        errorState: {
          title: '物料加载失败',
          description: result.error.message,
          retryText: '重新加载'
        }
      });
      return;
    }
    if (!bootstrapResult.ok) {
      this.setData({
        loading: false,
        view: null,
        errorState: {
          title: '账号状态加载失败',
          description: bootstrapResult.error.message,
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
      view: createPartDetailViewState(result.data, {
        canReceiveStock: (bootstrapResult.data.roles.stockItem ?? []).includes('add')
      })
    });
    void wx.setNavigationBarTitle({ title: result.data.part.ipn || result.data.part.name });
  },

  onRetry() {
    void this.load();
  },

  onTabChange(event: WechatMiniprogram.CustomEvent<{ value: string | number }>) {
    const tab = String(event.detail.value) as PartDetailTab;
    const view = this.data.view;
    if (!view) return;
    const nextView = selectPartDetailTab(view, tab);
    this.setData({ view: nextView });
    if (nextView.history.shouldLoad) void this.loadHistory(nextView);
  },

  async loadHistory(currentView?: PartDetailViewState) {
    const view = currentView ?? this.data.view;
    if (!view || view.history.loading || (view.history.loaded && !view.history.hasMore)) return;
    const startedView = beginPartHistoryLoad(view);
    this.setData({ view: startedView });

    const result = await coreInventoryApi.listStockTracking({
      partId: this.data.partId,
      limit: 20,
      ...(view.history.nextCursor ? { cursor: view.history.nextCursor } : {})
    });
    const latestView = this.data.view;
    if (!latestView) return;
    const nextView = result.ok
      ? applyPartHistoryPage(latestView, result.data.items, result.data.nextCursor ?? '')
      : failPartHistoryLoad(latestView, result.error.message);
    this.setData({ view: nextView });
  },

  onRetryHistory() {
    const view = this.data.view;
    if (!view) return;
    const retryView = selectPartDetailTab(
      { ...view, history: { ...view.history, loaded: false, error: '' } },
      'history'
    );
    this.setData({ view: retryView });
    void this.loadHistory(retryView);
  },

  onLoadMoreHistory() {
    void this.loadHistory();
  },

  onLocationFilter(event: WechatMiniprogram.CustomEvent<{ value: string | number }>) {
    void this.loadStockItems(true, { locationId: String(event.detail.value) });
  },

  onStatusFilter(event: WechatMiniprogram.CustomEvent<{ value: string | number }>) {
    void this.loadStockItems(true, { statusCode: String(event.detail.value) });
  },

  async loadStockItems(reset: boolean, patch: Partial<PartDetailViewState['filters']> = {}) {
    const view = this.data.view;
    if (!view || (!reset && (view.stockItemsPage.loading || !view.stockItemsPage.hasMore))) return;
    const requestSequence = this.data.stockItemRequestSequence + 1;
    const startedView = reset ? resetPartStockItems(view, patch) : beginPartStockItemsLoad(view);
    this.setData({ view: startedView, stockItemRequestSequence: requestSequence });
    const result = await coreInventoryApi.listStockItemsPage({
      partId: this.data.partId,
      ...(startedView.filters.locationId ? { locationId: startedView.filters.locationId } : {}),
      ...(startedView.filters.statusCode ? { statusCode: startedView.filters.statusCode } : {}),
      ...(!reset && startedView.stockItemsPage.nextCursor
        ? { cursor: startedView.stockItemsPage.nextCursor }
        : {}),
      limit: 20
    });
    if (requestSequence !== this.data.stockItemRequestSequence) return;
    const latestView = this.data.view;
    if (!latestView) return;
    this.setData({
      view: result.ok
        ? applyPartStockItemsPage(latestView, result.data.items, result.data.nextCursor ?? '')
        : failPartStockItemsLoad(latestView, result.error.message)
    });
  },

  onLoadMoreStockItems() {
    void this.loadStockItems(false);
  },

  onStockTap(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const id = String(event.currentTarget.dataset.stockItemId ?? '');
    if (id) void wx.navigateTo({ url: routes.stockItem(id) });
  },

  onReceive() {
    if (!this.data.view?.canReceive) return;
    void wx.navigateTo({ url: receiveIntoPartRoute(this.data.partId) });
  },

  onEdit() {
    if (!this.data.view?.canEdit) return;
    void wx.navigateTo({ url: routes.partEditor(this.data.partId) });
  }
});
