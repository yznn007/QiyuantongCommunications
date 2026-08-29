import { coreInventoryApi } from '../../services/core-inventory-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import { routes } from '../../utils/routes';
import {
  applyStockItemHistoryPage,
  beginStockItemHistoryLoad,
  createStockItemViewState,
  failStockItemHistoryLoad,
  selectStockItemTab,
  type StockItemViewState
} from './item-view-model';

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
    stockItemId: '',
    actionSheetVisible: false,
    view: null as StockItemViewState | null,
    errorState: null as DetailErrorState | null
  },

  onLoad(options: Record<string, string | undefined>) {
    this.setData({ stockItemId: options.id ?? '' });
  },

  onShow() {
    syncAppearance(this);
    void this.load();
  },

  async load() {
    const stockItemId = this.data.stockItemId;
    if (!stockItemId) {
      this.setData({
        loading: false,
        view: null,
        errorState: {
          title: '库存实体不存在',
          description: '页面参数不完整，请返回后重新进入',
          retryText: '返回'
        }
      });
      return;
    }

    this.setData({ loading: true, errorState: null });
    const result = await coreInventoryApi.getStockItem({ id: stockItemId });
    if (!result.ok) {
      this.setData({
        loading: false,
        view: null,
        errorState: {
          title: '库存实体加载失败',
          description: result.error.message,
          retryText: '重新加载'
        }
      });
      return;
    }

    this.setData({ loading: false, view: createStockItemViewState(result.data) });
  },

  onRetry() {
    void this.load();
  },

  onTabChange(event: WechatMiniprogram.CustomEvent<{ value: string | number }>) {
    const view = this.data.view;
    if (!view) return;
    const tab = String(event.detail.value) === 'history' ? 'history' : 'overview';
    const nextView = selectStockItemTab(view, tab);
    this.setData({ view: nextView });
    if (nextView.history.shouldLoad) void this.loadHistory(nextView);
  },

  async loadHistory(currentView?: StockItemViewState) {
    const view = currentView ?? this.data.view;
    if (!view || view.history.loading || (view.history.loaded && !view.history.hasMore)) return;
    this.setData({ view: beginStockItemHistoryLoad(view) });
    const result = await coreInventoryApi.listStockTracking({
      stockItemId: this.data.stockItemId,
      limit: 20,
      ...(view.history.nextCursor ? { cursor: view.history.nextCursor } : {})
    });
    const latestView = this.data.view;
    if (!latestView) return;
    const nextView = result.ok
      ? applyStockItemHistoryPage(latestView, result.data.items, result.data.nextCursor ?? '')
      : failStockItemHistoryLoad(latestView, result.error.message);
    this.setData({ view: nextView });
  },

  onRetryHistory() {
    const view = this.data.view;
    if (!view) return;
    const retryView = selectStockItemTab(
      { ...view, history: { ...view.history, loaded: false, error: '' } },
      'history'
    );
    this.setData({ view: retryView });
    void this.loadHistory(retryView);
  },

  onLoadMoreHistory() {
    void this.loadHistory();
  },

  onCommand(event: WechatMiniprogram.CustomEvent<{ id: string }>) {
    if (!this.data.view || this.data.view.readOnly) return;
    this.openCommand(event.detail.id);
  },

  onOpenActions() {
    if (!this.data.view?.commands.length) return;
    this.setData({ actionSheetVisible: true });
  },

  onActionSheetVisibleChange(event: WechatMiniprogram.CustomEvent<{ visible: boolean }>) {
    this.setData({ actionSheetVisible: event.detail.visible });
  },

  onActionSheetClose() {
    this.setData({ actionSheetVisible: false });
  },

  onActionSelected(
    event: WechatMiniprogram.CustomEvent<{ index: number; selected: { label: string } }>
  ) {
    const command = this.data.view?.commands[event.detail.index];
    this.setData({ actionSheetVisible: false });
    if (command) this.openCommand(command.id);
  },

  onInfoRowTap(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const target = String(event.currentTarget.dataset.target ?? '');
    const targetId = String(event.currentTarget.dataset.targetId ?? '');
    if (!targetId) return;
    if (target === 'part') void wx.navigateTo({ url: routes.part(targetId) });
    if (target === 'location') void wx.navigateTo({ url: routes.stockLocation(targetId) });
  },

  openCommand(commandId: string) {
    if (commandId === 'count') {
      void wx.navigateTo({ url: routes.stocktake({ stockItemId: this.data.stockItemId }) });
      return;
    }
    void wx.navigateTo({
      url:
        '/pages/stock-command/index?kind=' +
        encodeURIComponent(commandId) +
        '&stockItemId=' +
        encodeURIComponent(this.data.stockItemId)
    });
  }
});
