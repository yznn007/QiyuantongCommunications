import { CLOUD_ENV_ID } from './config/env.local';

App({
  onLaunch() {
    wx.cloud.init({
      ...(CLOUD_ENV_ID ? { env: CLOUD_ENV_ID } : {}),
      traceUser: true
    });
  }
});
