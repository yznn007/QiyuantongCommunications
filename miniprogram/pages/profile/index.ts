import type { BootstrapData, Category, Item } from '../../models/api';
import { APP_INFO } from '../../config/app-info';
import { callApi, showApiError } from '../../services/cloud-api';
import { buildProfileLoadState, isCurrentProfileLoad } from './profile-state';
import { syncCustomTabBar } from '../../utils/tab-bar';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';

const initialAppearance = currentAppearancePresentation();

Page({
  loadEpoch: 0,
  data: {
    appearanceStyle: initialAppearance.style,
    topInsetPx: initialAppearance.topInsetPx,
    appInfo: APP_INFO,
    loading: true,
    refreshing: false,
    loadFailed: false,
    restoringKey: '',
    access: null as BootstrapData | null,
    disabledRoots: [] as Category[],
    disabledChildren: [] as Category[],
    disabledItems: [] as Item[]
  },

  onShow() {
    syncCustomTabBar(this, '/pages/profile/index');
    void this.load();
    syncAppearance(this, true);
  },

  async load() {
    await this.loadData();
  },

  async loadData(refreshing = false) {
    const requestEpoch = ++this.loadEpoch;
    this.setData(
      refreshing ? { refreshing: true, loadFailed: false } : { loading: true, loadFailed: false }
    );
    const [accessResult, categoryResult, itemResult] = await Promise.all([
      callApi<Record<string, never>, BootstrapData>('bootstrap', {}),
      callApi<{ includeDisabled: boolean }, Category[]>('categories.list', {
        includeDisabled: true
      }),
      callApi<{ keyword: string; categoryId: string; includeDisabled: boolean }, Item[]>(
        'items.list',
        {
          keyword: '',
          categoryId: '',
          includeDisabled: true
        }
      )
    ]);
    if (!isCurrentProfileLoad(requestEpoch, this.loadEpoch)) return;

    if (!accessResult.ok) showApiError(accessResult.error);
    if (!categoryResult.ok) showApiError(categoryResult.error);
    if (!itemResult.ok) showApiError(itemResult.error);

    this.setData({
      loading: false,
      refreshing: false,
      ...buildProfileLoadState(
        {
          access: this.data.access,
          disabledRoots: this.data.disabledRoots,
          disabledChildren: this.data.disabledChildren,
          disabledItems: this.data.disabledItems
        },
        accessResult,
        categoryResult,
        itemResult
      )
    });
  },

  refresh() {
    void this.loadData(true);
  },

  async restoreCategory(event: WechatMiniprogram.BaseEvent) {
    const id = String(event.currentTarget.dataset.id);
    const category = [...this.data.disabledRoots, ...this.data.disabledChildren].find(
      (value) => value.id === id
    );
    if (!category) return;
    const restoringKey = `category:${id}`;
    this.setData({ restoringKey });
    const result = await callApi<
      { id: string; enabled: boolean; expectedVersion: number },
      Category
    >('categories.toggle', { id, enabled: true, expectedVersion: category.version });
    this.setData({ restoringKey: '' });
    if (!result.ok) {
      showApiError(result.error);
      return;
    }
    await this.load();
  },

  async restoreItem(event: WechatMiniprogram.BaseEvent) {
    const id = String(event.currentTarget.dataset.id);
    const item = this.data.disabledItems.find((value) => value.id === id);
    if (!item) return;
    const restoringKey = `item:${id}`;
    this.setData({ restoringKey });
    const result = await callApi<{ id: string; enabled: boolean; expectedVersion: number }, Item>(
      'items.toggle',
      { id, enabled: true, expectedVersion: item.version }
    );
    this.setData({ restoringKey: '' });
    if (!result.ok) {
      showApiError(result.error);
      return;
    }
    await this.load();
  }
});
