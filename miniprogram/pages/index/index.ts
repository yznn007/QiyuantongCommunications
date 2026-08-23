import type { BootstrapData, DashboardSummary, ScanTarget } from '../../models/api';
import { APP_INFO } from '../../config/app-info';
import { callApi, showApiError } from '../../services/cloud-api';
import { scanInventoryCode } from '../../utils/scan';
import { syncCustomTabBar } from '../../utils/tab-bar';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';

const initialAppearance = currentAppearancePresentation();

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    topInsetPx: initialAppearance.topInsetPx,
    appInfo: APP_INFO,
    loading: true,
    access: null as BootstrapData | null,
    summary: { itemTypes: 0, quantityTotal: 0, devicesInStock: 0 }
  },

  onShow() {
    syncCustomTabBar(this, '/pages/index/index');
    void this.load();
    syncAppearance(this, true);
  },

  async load() {
    this.setData({ loading: true });
    const access = await callApi<Record<string, never>, BootstrapData>('bootstrap', {});
    if (!access.ok) {
      this.setData({ loading: false });
      showApiError(access.error);
      return;
    }
    this.setData({ access: access.data });
    if (access.data.authorized) {
      const summary = await callApi<Record<string, never>, DashboardSummary>(
        'dashboard.summary',
        {}
      );
      if (summary.ok) this.setData({ summary: summary.data });
      else showApiError(summary.error);
    }
    this.setData({ loading: false });
  },

  copyOpenid() {
    const openid = this.data.access?.openid;
    if (openid) void wx.setClipboardData({ data: openid });
  },
  goItems() {
    void wx.switchTab({ url: '/pages/categories/index' });
  },
  goCreate() {
    void wx.navigateTo({ url: '/pages/item-form/index' });
  },
  goCategories() {
    void wx.switchTab({ url: '/pages/categories/index' });
  },

  async scan() {
    const code = await scanInventoryCode();
    if (!code) return;
    const result = await callApi<{ code: string }, ScanTarget>('scan.resolve', { code });
    if (!result.ok) {
      if (result.error.code === 'NOT_FOUND')
        void wx.navigateTo({ url: `/pages/item-form/index?barcode=${encodeURIComponent(code)}` });
      else showApiError(result.error);
      return;
    }
    void wx.navigateTo({
      url: `/pages/item-detail/index?id=${result.data.itemId ?? result.data.id}`
    });
  }
});
