import { coreInventoryApi } from '../../services/core-inventory-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import { createAdminMenuState, type AdminMenuEntry } from './admin-view-model';

const initialAppearance = currentAppearancePresentation();

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    loading: true,
    errorMessage: '',
    items: [] as AdminMenuEntry[]
  },

  onShow() {
    syncAppearance(this);
    void this.load();
  },

  async load() {
    this.setData({ loading: true, errorMessage: '' });
    const result = await coreInventoryApi.bootstrap();
    if (!result.ok) {
      this.setData({ loading: false, items: [], errorMessage: result.error.message });
      return;
    }
    if (result.data.state === 'pendingInvite') {
      void wx.redirectTo({ url: '/pages/access/index' });
      return;
    }
    this.setData({ loading: false, items: createAdminMenuState(result.data.roles).items });
  },

  onRetry() {
    void this.load();
  },

  openEntry(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const url = String(event.currentTarget.dataset.url ?? '');
    if (url) void wx.navigateTo({ url });
  }
});
