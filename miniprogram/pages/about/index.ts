import { APP_INFO } from '../../config/app-info';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';

const initialAppearance = currentAppearancePresentation();

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    appInfo: APP_INFO
  },

  onShow() {
    syncAppearance(this);
  },

  copyRepositoryUrl() {
    void wx.setClipboardData({ data: APP_INFO.repositoryUrl });
  }
});
