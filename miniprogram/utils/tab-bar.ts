export const TAB_ITEMS = [
  { value: '/pages/index/index', label: '主页', icon: 'home' },
  { value: '/pages/categories/index', label: '分类', icon: 'app' },
  { value: '/pages/profile/index', label: '我的', icon: 'user' }
] as const;

export type TabPath = (typeof TAB_ITEMS)[number]['value'];

type CustomTabBarState = { value: TabPath; hidden: boolean };

interface TabBarHost {
  getTabBar?: () => {
    setData(data: Partial<CustomTabBarState>): void;
    syncAppearance?: () => void;
  } | null;
}

export function syncCustomTabBar(host: TabBarHost, value: TabPath, hidden = false): void {
  const tabBar = host.getTabBar?.();
  tabBar?.setData({ value, hidden });
  tabBar?.syncAppearance?.();
}

export function setCustomTabBarHidden(host: TabBarHost, hidden: boolean): void {
  host.getTabBar?.()?.setData({ hidden });
}
