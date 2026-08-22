import type { BootstrapData, Category, Item } from '../../models/api';
import { callApi, showApiError } from '../../services/cloud-api';

Page({
  data: {
    loading: true,
    refreshing: false,
    restoringKey: '',
    access: null as BootstrapData | null,
    disabledRoots: [] as Category[],
    disabledChildren: [] as Category[],
    disabledItems: [] as Item[]
  },

  onShow() {
    void this.load();
  },

  async load(refreshing = false) {
    this.setData(refreshing ? { refreshing: true } : { loading: true });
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

    if (!accessResult.ok) showApiError(accessResult.error);
    if (!categoryResult.ok) showApiError(categoryResult.error);
    if (!itemResult.ok) showApiError(itemResult.error);

    const categories = categoryResult.ok ? categoryResult.data : [];
    const categoryById = new Map(categories.map((category) => [category.id, category]));
    this.setData({
      loading: false,
      refreshing: false,
      access: accessResult.ok ? accessResult.data : null,
      disabledRoots: categories.filter((category) => !category.parentId && !category.enabled),
      disabledChildren: categories.filter(
        (category) =>
          Boolean(category.parentId) &&
          !category.enabled &&
          categoryById.get(category.parentId ?? '')?.enabled === true
      ),
      disabledItems: (itemResult.ok ? itemResult.data : []).filter((item) => !item.enabled)
    });
  },

  refresh() {
    void this.load(true);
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
