import { coreInventoryApi } from '../../services/core-inventory-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import { routes } from '../../utils/routes';
import {
  createLocationViewState,
  receiveIntoLocationRoute,
  type LocationViewState
} from './location-view-model';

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
    locationId: '',
    view: null as LocationViewState | null,
    errorState: null as DetailErrorState | null
  },

  onLoad(options: Record<string, string | undefined>) {
    this.setData({ locationId: options.id ?? '' });
  },

  onShow() {
    syncAppearance(this);
    void this.load();
  },

  async load() {
    const locationId = this.data.locationId;
    if (!locationId) {
      this.setData({
        loading: false,
        view: null,
        errorState: {
          title: '库位不存在',
          description: '缺少库位 ID',
          retryText: '返回库存'
        }
      });
      return;
    }

    this.setData({ loading: true, errorState: null });
    const result = await coreInventoryApi.getLocation({ id: locationId });
    if (!result.ok) {
      this.setData({
        loading: false,
        view: null,
        errorState: {
          title: '库位加载失败',
          description: result.error.message,
          retryText: '重新加载'
        }
      });
      return;
    }

    this.setData({ loading: false, view: createLocationViewState(result.data) });
  },

  onRetry() {
    void this.load();
  },

  onSelectAncestor(event: WechatMiniprogram.CustomEvent<{ id: string }>) {
    if (event.detail.id === this.data.locationId) return;
    void wx.navigateTo({ url: routes.stockLocation(event.detail.id) });
  },

  onChildTap(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const id = String(event.currentTarget.dataset.childId ?? '');
    if (id) void wx.navigateTo({ url: routes.stockLocation(id) });
  },

  onStockTap(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const id = String(event.currentTarget.dataset.stockItemId ?? '');
    if (id && !this.data.view?.header.archived) {
      void wx.navigateTo({ url: routes.stockItem(id) });
    }
  },

  onReceive() {
    if (!this.data.view?.canReceive) return;
    void wx.navigateTo({ url: receiveIntoLocationRoute(this.data.locationId) });
  }
});
