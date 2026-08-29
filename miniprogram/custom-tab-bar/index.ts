import { TAB_ITEMS } from '../utils/tab-bar';
import type { TabPath } from '../utils/tab-bar';
import {
  currentAppearancePresentation,
  syncAppearance as syncAppearanceState
} from '../utils/appearance';

const initialAppearance = currentAppearancePresentation();
const SCAN_PATH = '/pages/scan/index';
const MOBILE_TAB_ITEMS = [
  TAB_ITEMS[0],
  TAB_ITEMS[1],
  { value: SCAN_PATH, label: '扫码', icon: 'scan' },
  TAB_ITEMS[2]
] as const;

Component({
  data: {
    value: '/pages/stock/index' as TabPath,
    items: MOBILE_TAB_ITEMS,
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
    onChange(event: WechatMiniprogram.CustomEvent<{ value: string }>) {
      const value = event.detail.value;
      if (value === SCAN_PATH) {
        void wx.navigateTo({ url: SCAN_PATH });
        return;
      }
      if (value === this.data.value || this.data.switching) return;
      const previousValue = this.data.value;
      this.setData({ switching: true });
      wx.switchTab({
        url: value as TabPath,
        success: () => this.setData({ value: value as TabPath, switching: false }),
        fail: () => this.setData({ value: previousValue, switching: false })
      });
    }
  }
});
