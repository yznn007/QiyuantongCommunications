import { CLOUD_ENV_ID } from './config/env.local';
import { coreInventoryApi } from './services/core-inventory-api';
import { createSessionStore, type SessionState } from './state/session';
import { navigationForSession } from './state/session-navigation';

const sessionStore = createSessionStore(async () => {
  const result = await coreInventoryApi.bootstrap();
  if (!result.ok) throw new Error(result.error.message);
  return result.data;
});

function currentRoute(): string {
  const pages = getCurrentPages();
  return pages[pages.length - 1]?.route ?? '';
}

function routeForSession(state: SessionState): void {
  const navigation = navigationForSession(state.status, currentRoute());
  if (navigation?.method === 'switchTab') void wx.switchTab({ url: navigation.url });
  if (navigation?.method === 'redirectTo') void wx.redirectTo({ url: navigation.url });
}

App({
  onLaunch() {
    wx.cloud.init({
      ...(CLOUD_ENV_ID ? { env: CLOUD_ENV_ID } : {}),
      traceUser: true
    });
    void sessionStore.refresh().then(() => routeForSession(sessionStore.getState()));
  },
  onShow() {
    const state = sessionStore.getState();
    if (state.status !== 'loading') routeForSession(state);
  }
});
