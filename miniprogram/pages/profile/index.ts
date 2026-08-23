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
    disabledTotal: 0,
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

    const next = buildProfileLoadState(
      {
        access: this.data.access,
        disabledRoots: this.data.disabledRoots,
        disabledChildren: this.data.disabledChildren,
        disabledItems: this.data.disabledItems
      },
      accessResult,
      categoryResult,
      itemResult
    );
    this.setData({
      loading: false,
      refreshing: false,
      ...next,
      disabledTotal:
        next.disabledRoots.length + next.disabledChildren.length + next.disabledItems.length
    });
  },

  refresh() {
    void this.loadData(true);
  },

  openDisabledContent() {
    void wx.navigateTo({ url: '/pages/disabled-content/index' });
  },

  openAppearance() {
    void wx.navigateTo({ url: '/pages/appearance/index' });
  },

  copyRepositoryUrl() {
    void wx.setClipboardData({ data: APP_INFO.repositoryUrl });
  }
});
