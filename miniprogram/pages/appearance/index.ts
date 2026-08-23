import {
  DEFAULT_APPEARANCE,
  currentAppearancePresentation,
  readAppearance,
  syncAppearance,
  writeAppearance,
  type AppearanceSettings,
  type ColorMode,
  type InterfaceDensity
} from '../../utils/appearance';

const initialAppearance = currentAppearancePresentation();

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    brandColor: initialAppearance.settings.brandColor,
    colorMode: initialAppearance.settings.colorMode,
    density: initialAppearance.settings.density,
    colorPickerVisible: false,
    resetDialogVisible: false,
    resetConfirmButton: { content: '恢复默认', theme: 'primary' },
    swatches: ['#0756c7', '#0052d9', '#2b6cb0', '#087f5b', '#8f5bd7', '#c9353e']
  },

  onShow() {
    this.refreshAppearance();
  },

  refreshAppearance() {
    const presentation = syncAppearance(this);
    this.setData({
      brandColor: presentation.settings.brandColor,
      colorMode: presentation.settings.colorMode,
      density: presentation.settings.density
    });
    if (typeof wx.setNavigationBarColor === 'function') {
      void wx.setNavigationBarColor({
        frontColor: presentation.settings.colorMode === 'dark' ? '#ffffff' : '#000000',
        backgroundColor: presentation.settings.colorMode === 'dark' ? '#1b2028' : '#ffffff',
        animation: { duration: 180, timingFunc: 'easeIn' }
      });
    }
  },

  updateAppearance(partial: Partial<AppearanceSettings>) {
    writeAppearance({ ...readAppearance(), ...partial, version: 1 });
    this.refreshAppearance();
  },

  openColorPicker() {
    this.setData({ colorPickerVisible: true });
  },

  closeColorPicker() {
    this.setData({ colorPickerVisible: false });
  },

  onColorChange(event: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.updateAppearance({ brandColor: event.detail.value });
    this.setData({ colorPickerVisible: false });
  },

  onModeChange(event: WechatMiniprogram.CustomEvent<{ value: string | number | boolean }>) {
    const value = String(event.detail.value);
    if (value === 'light' || value === 'dark') {
      this.updateAppearance({ colorMode: value as ColorMode });
    }
  },

  onDensityChange(event: WechatMiniprogram.CustomEvent<{ value: string | number | boolean }>) {
    const value = String(event.detail.value);
    if (value === 'compact' || value === 'standard' || value === 'large') {
      this.updateAppearance({ density: value as InterfaceDensity });
    }
  },

  openResetDialog() {
    this.setData({ resetDialogVisible: true });
  },

  closeResetDialog() {
    this.setData({ resetDialogVisible: false });
  },

  confirmReset() {
    writeAppearance(DEFAULT_APPEARANCE);
    this.setData({ resetDialogVisible: false });
    this.refreshAppearance();
    void wx.showToast({ title: '已恢复默认', icon: 'success' });
  }
});
