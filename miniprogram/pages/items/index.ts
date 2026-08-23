import type { Category, Item } from '../../models/api';
import { callApi, showApiError } from '../../services/cloud-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';

const initialAppearance = currentAppearancePresentation();

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    loading: true,
    keyword: '',
    categoryIndex: 0,
    categoryOptions: [{ id: '', name: '全部分类' }] as Array<Pick<Category, 'id' | 'name'>>,
    mode: 'all',
    includeDisabled: false,
    allItems: [] as Item[],
    items: [] as Item[]
  },

  onShow() {
    syncAppearance(this);
    void this.load();
  },
  onPullDownRefresh() {
    void this.load().finally(() => wx.stopPullDownRefresh());
  },

  async load() {
    this.setData({ loading: true });
    const categoryResult = await callApi<{ includeDisabled: boolean }, Category[]>(
      'categories.list',
      { includeDisabled: true }
    );
    if (categoryResult.ok)
      this.setData({ categoryOptions: [{ id: '', name: '全部分类' }, ...categoryResult.data] });
    await this.loadItems();
  },

  async loadItems() {
    const categoryId = this.data.categoryOptions[this.data.categoryIndex]?.id ?? '';
    const result = await callApi<
      { keyword: string; categoryId: string; includeDisabled: boolean },
      Item[]
    >('items.list', {
      keyword: this.data.keyword,
      categoryId,
      includeDisabled: this.data.includeDisabled
    });
    if (!result.ok) showApiError(result.error);
    const allItems = result.ok ? result.data : [];
    const items =
      this.data.mode === 'all'
        ? allItems
        : allItems.filter((item) => item.trackingMode === this.data.mode);
    this.setData({ loading: false, allItems, items });
  },

  onSearchChange(event: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.setData({ keyword: event.detail.value });
  },
  onSearch() {
    void this.loadItems();
  },
  onCategoryChange(event: WechatMiniprogram.PickerChange) {
    this.setData({ categoryIndex: Number(event.detail.value) });
    void this.loadItems();
  },
  onDisabledChange(event: WechatMiniprogram.CustomEvent<{ value: boolean }>) {
    this.setData({ includeDisabled: event.detail.value });
    void this.loadItems();
  },
  setMode(event: WechatMiniprogram.BaseEvent) {
    const mode = String(event.currentTarget.dataset.mode);
    this.setData({
      mode,
      items:
        mode === 'all'
          ? this.data.allItems
          : this.data.allItems.filter((item) => item.trackingMode === mode)
    });
  },
  goCreate() {
    void wx.navigateTo({ url: '/pages/item-form/index' });
  },
  openItem(event: WechatMiniprogram.BaseEvent) {
    void wx.navigateTo({
      url: `/pages/item-detail/index?id=${String(event.currentTarget.dataset.id)}`
    });
  }
});
