export const TAB_ITEMS = [
  { value: '/pages/index/index', label: '主页', icon: 'home' },
  { value: '/pages/categories/index', label: '分类', icon: 'app' },
  { value: '/pages/profile/index', label: '我的', icon: 'user' }
] as const;

export type TabPath = (typeof TAB_ITEMS)[number]['value'];

interface TabBarHost {
  getTabBar?: () => { setData(data: { value: TabPath }): void } | null;
}

export function syncCustomTabBar(host: TabBarHost, value: TabPath): void {
  host.getTabBar?.()?.setData({ value });
}
