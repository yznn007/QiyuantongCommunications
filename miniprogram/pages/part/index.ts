import { coreInventoryApi } from '../../services/core-inventory-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import { routes } from '../../utils/routes';
import {
  applyPartHistoryPage,
  beginPartHistoryLoad,
  createPartDetailViewState,
  failPartHistoryLoad,
  filterPartStockItems,
  receiveIntoPartRoute,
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
          description: '缺少物料 ID',
          retryText: '返回物料'
        }
      });
      return;
    }

    this.setData({ loading: true, errorState: null });
    const result = await coreInventoryApi.getPart({ id: partId });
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

    this.setData({ loading: false, view: createPartDetailViewState(result.data) });
  },

  onRetry() {
    void this.load();
  },

  onTabChange(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const tab = String(event.currentTarget.dataset.tab ?? '') as PartDetailTab;
    const view = this.data.view;
    if (!view) return;
    const nextView = selectPartDetailTab(view, tab);
    this.setData({ view: nextView });
    if (nextView.history.shouldLoad) void this.loadHistory(nextView);
  },

  async loadHistory(currentView?: PartDetailViewState) {
    const view = currentView ?? this.data.view;
    if (!view || view.history.loading || view.history.loaded) return;
    const startedView = beginPartHistoryLoad(view);
    this.setData({ view: startedView });

    const result = await coreInventoryApi.listStockTracking({
      partId: this.data.partId,
      limit: 50
    });
    const latestView = this.data.view;
    if (!latestView) return;
    const nextView = result.ok
      ? applyPartHistoryPage(latestView, result.data.items, false)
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

  onLocationFilter(event: WechatMiniprogram.PickerChange) {
    const view = this.data.view;
    if (!view) return;
    const rawValue = Array.isArray(event.detail.value) ? event.detail.value[0] : event.detail.value;
    const option = view.locationFilters[Number(rawValue)];
    if (option) this.setData({ view: filterPartStockItems(view, { locationId: option.value }) });
  },

  onStatusFilter(event: WechatMiniprogram.PickerChange) {
    const view = this.data.view;
    if (!view) return;
    const rawValue = Array.isArray(event.detail.value) ? event.detail.value[0] : event.detail.value;
    const option = view.statusFilters[Number(rawValue)];
    if (option) this.setData({ view: filterPartStockItems(view, { statusCode: option.value }) });
  },

  onStockTap(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const id = String(event.currentTarget.dataset.stockItemId ?? '');
    if (id) void wx.navigateTo({ url: routes.stockItem(id) });
  },

  onReceive() {
    if (!this.data.view?.canReceive) return;
    void wx.navigateTo({ url: receiveIntoPartRoute(this.data.partId) });
  }
});
