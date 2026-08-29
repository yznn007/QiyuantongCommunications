import { coreInventoryApi } from '../../services/core-inventory-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import { syncCustomTabBar } from '../../utils/tab-bar';
import { createProfileViewState, type ProfileViewState } from './profile-view-model';

const initialAppearance = currentAppearancePresentation();

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    topInsetPx: initialAppearance.topInsetPx,
    loading: true,
    profile: null as ProfileViewState | null,
    errorMessage: ''
  },

  onShow() {
    syncCustomTabBar(this, '/pages/profile/index');
    syncAppearance(this);
    void this.load();
  },

  async load() {
    this.setData({ loading: true, errorMessage: '' });
    const result = await coreInventoryApi.bootstrap();
    if (!result.ok) {
      this.setData({ loading: false, profile: null, errorMessage: result.error.message });
      return;
    }
    this.setData({ loading: false, profile: createProfileViewState(result.data) });
  },

  onRetry() {
    void this.load();
  },

  openEntry(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const url = String(event.currentTarget.dataset.url ?? '');
    if (url) void wx.navigateTo({ url });
  }
});
