import type { Category } from '../../models/api';
import { callApi, showApiError } from '../../services/cloud-api';

Page({
  data: {
    loading: true,
    categories: [] as Category[],
    editingId: '',
    name: '',
    sortOrder: '0',
    expectedVersion: undefined as number | undefined,
    saving: false
  },
  onLoad() {
    void this.load();
  },
  async load() {
    const result = await callApi<{ includeDisabled: boolean }, Category[]>('categories.list', {
      includeDisabled: true
    });
    if (!result.ok) showApiError(result.error);
    this.setData({ loading: false, categories: result.ok ? result.data : [] });
  },
  setField(event: WechatMiniprogram.Input) {
    this.setData({ [String(event.currentTarget.dataset.field)]: event.detail.value });
  },
  edit(event: WechatMiniprogram.BaseEvent) {
    const category = this.data.categories.find(
      (value) => value.id === String(event.currentTarget.dataset.id)
    );
    if (category)
      this.setData({
        editingId: category.id,
        name: category.name,
        sortOrder: String(category.sortOrder),
        expectedVersion: category.version
      });
  },
  cancel() {
    this.setData({ editingId: '', name: '', sortOrder: '0', expectedVersion: undefined });
  },
  async save() {
    if (!this.data.name.trim()) {
      void wx.showToast({ title: '请输入分类名称', icon: 'none' });
      return;
    }
    this.setData({ saving: true });
    const result = await callApi<Record<string, unknown>, Category>('categories.save', {
      id: this.data.editingId || undefined,
      name: this.data.name,
      sortOrder: Number(this.data.sortOrder) || 0,
      expectedVersion: this.data.expectedVersion
    });
    this.setData({ saving: false });
    if (!result.ok) {
      showApiError(result.error);
      return;
    }
    this.cancel();
    void this.load();
  },
  async toggle(event: WechatMiniprogram.CustomEvent<{ value: boolean }>) {
    const id = String(event.currentTarget.dataset.id);
    const category = this.data.categories.find((value) => value.id === id);
    if (!category) return;
    const result = await callApi<
      { id: string; enabled: boolean; expectedVersion: number },
      Category
    >('categories.toggle', { id, enabled: event.detail.value, expectedVersion: category.version });
    if (!result.ok) showApiError(result.error);
    void this.load();
  }
});
