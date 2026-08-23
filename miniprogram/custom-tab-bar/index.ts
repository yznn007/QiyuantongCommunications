import { TAB_ITEMS } from '../utils/tab-bar';
import type { TabPath } from '../utils/tab-bar';

Component({
  data: { value: '/pages/index/index' as TabPath, items: TAB_ITEMS },
  methods: {
    onChange(event: WechatMiniprogram.CustomEvent<{ value: TabPath }>) {
      const value = event.detail.value;
      if (value === this.data.value) return;
      this.setData({ value });
      void wx.switchTab({ url: value });
    }
  }
});
