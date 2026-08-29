import { coreInventoryApi } from '../../services/core-inventory-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import { buildAccessState } from './access-state';

const initialAppearance = currentAppearancePresentation();

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    checking: false,
    accessState: buildAccessState('loading')
  },
  onShow() {
    syncAppearance(this);
    void this.refresh();
  },
  async refresh() {
    if (this.data.checking) return;
    this.setData({ checking: true, accessState: buildAccessState('loading') });

    const result = await coreInventoryApi.bootstrap();
    if (!result.ok) {
      this.setData({ checking: false, accessState: buildAccessState('error') });
      return;
    }
    if (result.data.state === 'ready') {
      this.setData({ checking: false, accessState: buildAccessState('ready') });
      void wx.switchTab({ url: '/pages/stock/index' });
      return;
    }

    this.setData({
      checking: false,
      accessState: buildAccessState(result.data.state, result.data.openid)
    });
  },
  copyOpenid() {
    const openid = this.data.accessState.openid;
    if (!openid) return;
    wx.setClipboardData({
      data: openid,
      success: () => {
        void wx.showToast({ title: 'OpenID 已复制', icon: 'success' });
      },
      fail: () => {
        void wx.showToast({ title: '复制失败，请长按选择', icon: 'none' });
      }
    });
  }
});
