import type { BootstrapData } from '../../models/api';
import { APP_INFO } from '../../config/app-info';
import { callApi, showApiError } from '../../services/cloud-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';

const initialAppearance = currentAppearancePresentation();

Page({
  loadEpoch: 0,
  data: {
    appearanceStyle: initialAppearance.style,
    appearanceModeLabel: initialAppearance.modeLabel,
    appearanceDensityLabel: initialAppearance.densityLabel,
    appInfo: APP_INFO,
    loading: true,
    loadFailed: false,
    access: null as BootstrapData | null
  },

  onShow() {
    syncAppearance(this);
    void this.load();
  },

  async load() {
    const requestEpoch = ++this.loadEpoch;
    this.setData({ loading: true, loadFailed: false });
    const result = await callApi<Record<string, never>, BootstrapData>('bootstrap', {});
    if (requestEpoch !== this.loadEpoch) return;
    if (!result.ok) {
      showApiError(result.error);
      this.setData({ loading: false, loadFailed: true });
      return;
    }
    this.setData({ loading: false, loadFailed: false, access: result.data });
  },

  refresh() {
    void this.load();
  },

  openAppearance() {
    void wx.navigateTo({ url: '/pages/appearance/index' });
  },

  openDataBackup() {
    void wx.navigateTo({ url: '/pages/data-backup/index' });
  },

  openAbout() {
    void wx.navigateTo({ url: '/pages/about/index' });
  }
});
