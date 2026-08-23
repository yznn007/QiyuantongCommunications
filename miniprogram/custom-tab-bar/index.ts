import { TAB_ITEMS } from '../utils/tab-bar';
import type { TabPath } from '../utils/tab-bar';

Component({
  data: {
    value: '/pages/index/index' as TabPath,
    items: TAB_ITEMS,
    switching: false,
    hidden: false
  },
  methods: {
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
