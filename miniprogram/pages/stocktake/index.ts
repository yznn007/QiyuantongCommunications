import { coreInventoryApi } from '../../services/core-inventory-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import { scanInventoryCode } from '../../utils/scan';
import {
  closeStocktakeSession,
  createStocktakeLineAndRefresh,
  ensureStocktakeItem,
  openOrResumeStocktake,
  setCreateLineError,
  setStocktakePageError,
  updateCreateLineStockItemId,
  type StocktakeViewState
} from './stocktake-view-model';

const initialAppearance = currentAppearancePresentation();

interface ErrorState {
  title: string;
  description: string;
  retryText: string;
}

interface StockItemOption {
  id: string;
  label: string;
}

interface PickerFieldChangeEvent {
  detail: { value: string; label: string };
}

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    loading: true,
    stocktakeId: '',
    scopeLocationId: '',
    requestedStockItemId: '',
    stockItemOptions: [] as StockItemOption[],
    selectedStockItemId: '',
    nextStockItemCursor: '',
    loadingStockItemOptions: false,
    stockItemOptionsError: '',
    view: null as StocktakeViewState | null,
    errorState: null as ErrorState | null
  },

  onLoad(options: Record<string, string | undefined>) {
    this.setData({
      stocktakeId: options.id ?? '',
      scopeLocationId: options.scopeLocationId ?? '',
      requestedStockItemId: options.stockItemId ?? ''
    });
  },

  onShow() {
    syncAppearance(this);
    void this.load();
  },

  async load() {
    this.setData({ loading: true, errorState: null });
    const result = await openOrResumeStocktake(coreInventoryApi, {
      stocktakeId: this.data.stocktakeId || undefined,
      scopeLocationId: this.data.scopeLocationId || undefined
    });
    if (!result.ok) {
      this.setData({
        loading: false,
        view: null,
        errorState: {
          title: '盘点加载失败',
          description: result.error.message,
          retryText: '重新加载'
        }
      });
      return;
    }
    let view = result.view;
    const requestedStockItemId = this.data.requestedStockItemId;
    if (requestedStockItemId) {
      const ensured = await ensureStocktakeItem(coreInventoryApi, view, requestedStockItemId);
      view = ensured.ok ? ensured.view : setStocktakePageError(view, ensured.error.message);
    }
    this.setData({
      loading: false,
      stocktakeId: view.stocktakeId,
      view
    });
    if (view.canCreateLine) void this.loadStockItemOptions(true);
  },

  async loadStockItemOptions(reset: boolean) {
    if (!reset && (!this.data.nextStockItemCursor || this.data.loadingStockItemOptions)) return;
    this.setData({ loadingStockItemOptions: true, stockItemOptionsError: '' });
    const result = await coreInventoryApi.listStockItemsPage({
      ...(!reset && this.data.nextStockItemCursor ? { cursor: this.data.nextStockItemCursor } : {}),
      limit: 50
    });
    if (!result.ok) {
      this.setData({
        loadingStockItemOptions: false,
        stockItemOptionsError: result.error.message
      });
      return;
    }
    const existing = reset ? [] : this.data.stockItemOptions;
    const existingIds = new Set(existing.map((item) => item.id));
    this.setData({
      stockItemOptions: [
        ...existing,
        ...result.data.items
          .filter((item) => !existingIds.has(item.id))
          .map((item) => ({
            id: item.id,
            label:
              (item.partIpn ?? item.partName ?? '库存项') +
              ' · ' +
              (item.serialNumber ?? item.batchCode ?? item.quantity.value + ' 项') +
              ' · ' +
              (item.locationName ?? '未命名库位')
          }))
      ],
      nextStockItemCursor: result.data.nextCursor ?? '',
      loadingStockItemOptions: false
    });
  },

  onLoadMoreStockItemOptions() {
    void this.loadStockItemOptions(false);
  },

  onRetry() {
    void this.load();
  },

  async onScanStockItem() {
    const code = await scanInventoryCode();
    if (!code) {
      await wx.showToast({ title: '未读取到库存码', icon: 'none' });
      return;
    }
    const resolved = await coreInventoryApi.resolveScan({ code });
    if (!resolved.ok) {
      await wx.showToast({ title: resolved.error.message, icon: 'none' });
      return;
    }
    if (resolved.data.kind !== 'stockItem') {
      await wx.showToast({ title: '请扫描库存项编码', icon: 'none' });
      return;
    }
    await this.addStockItem(resolved.data.id);
  },

  async onSelectStockItem(event: PickerFieldChangeEvent) {
    const stockItemId = event.detail.value;
    if (!stockItemId) return;
    this.setData({ selectedStockItemId: stockItemId });
    await this.addStockItem(stockItemId);
    this.setData({ selectedStockItemId: '' });
  },

  async addStockItem(stockItemId: string) {
    const view = this.data.view;
    if (!view || !view.canCreateLine || view.createLineSubmitting) return;
    const selectedView = updateCreateLineStockItemId(view, stockItemId);
    this.setData({
      view: {
        ...selectedView,
        createLineSubmitting: true,
        createLineError: '',
        pageError: ''
      }
    });
    const result = await createStocktakeLineAndRefresh(
      coreInventoryApi,
      this.data.view ?? selectedView
    );
    if (!result.ok) {
      const latest = this.data.view ?? selectedView;
      this.setData({ view: setCreateLineError(latest, result.error.message) });
      return;
    }
    this.setData({ view: result.view, stocktakeId: result.view.stocktakeId });
  },

  onCountLine(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const view = this.data.view;
    if (!view) return;
    const lineId = String(event.currentTarget.dataset.lineId ?? '');
    const line = view.lines.find((item) => item.id === lineId);
    if (!line || line.counted || line.submitting) return;
    void wx.navigateTo({
      url:
        '/pages/stock-command/index?kind=count&stockItemId=' +
        encodeURIComponent(line.stockItemId) +
        '&stocktakeId=' +
        encodeURIComponent(view.stocktakeId) +
        '&stocktakeLineId=' +
        encodeURIComponent(line.id)
    });
  },

  async onCloseStocktake() {
    const view = this.data.view;
    if (!view || view.closeSubmitting) return;
    const submittingView = { ...view, closeSubmitting: true, pageError: '' };
    this.setData({ view: submittingView });
    const result = await closeStocktakeSession(coreInventoryApi, submittingView);
    if (!result.ok) {
      const latest = this.data.view ?? submittingView;
      this.setData({
        view: setStocktakePageError({ ...latest, closeSubmitting: false }, result.error.message)
      });
      return;
    }
    this.setData({ view: result.view, stocktakeId: result.view.stocktakeId });
  }
});
