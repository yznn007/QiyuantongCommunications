import { TAB_ITEMS } from '../utils/tab-bar';
import type { TabPath } from '../utils/tab-bar';
import {
  currentAppearancePresentation,
  syncAppearance as syncAppearanceState
} from '../utils/appearance';

const initialAppearance = currentAppearancePresentation();

Component({
  data: {
    value: '/pages/index/index' as TabPath,
    items: TAB_ITEMS,
    switching: false,
    hidden: false,
    appearanceStyle: initialAppearance.style
  },
  lifetimes: {
    attached() {
      syncAppearanceState(this);
    }
  },
  methods: {
    syncAppearance() {
      syncAppearanceState(this);
    },
    onScanTap() {
      void wx.navigateTo({ url: '/pages/scan/index' });
    },
    onChange(event: WechatMiniprogram.CustomEvent<{ value: TabPath }>) {
      const value = event.detail.value;
      if (value === this.data.value || this.data.switching) return;
      const previousValue = this.data.value;
      this.setData({ switching: true });
      wx.switchTab({
        url: value,
        success: () => this.setData({ value, switching: false }),
        fail: () => this.setData({ value: previousValue, switching: false })
      });
    }
  }
});
