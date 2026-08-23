import type { Category, Item } from '../../models/api';
import { isChildCategory } from '../../utils/category-level';
import { callApi, showApiError } from '../../services/cloud-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import { splitDisabledContent } from '../profile/profile-state';

type DeleteKind = 'category' | 'item';
const initialAppearance = currentAppearancePresentation();

Page({
  loadEpoch: 0,
  data: {
    appearanceStyle: initialAppearance.style,
    loading: true,
    loadFailed: false,
    busyKey: '',
    disabledRoots: [] as Category[],
    disabledChildren: [] as Category[],
    disabledItems: [] as Item[],
    deleteDialogVisible: false,
    pendingDeleteKind: '' as DeleteKind | '',
    pendingDeleteId: '',
    deleteDialogTitle: '',
    deleteDialogContent: '',
    deleteConfirmButton: { content: '永久删除', theme: 'danger' }
  },

  onShow() {
    syncAppearance(this);
    void this.load();
  },

  onPullDownRefresh() {
    void this.load().finally(() => wx.stopPullDownRefresh());
  },

  async load() {
    const requestEpoch = ++this.loadEpoch;
    this.setData({ loading: true, loadFailed: false });
    const [categoryResult, itemResult] = await Promise.all([
      callApi<{ includeDisabled: boolean }, Category[]>('categories.list', {
        includeDisabled: true
      }),
      callApi<{ includeDisabled: boolean }, Item[]>('items.list', { includeDisabled: true })
    ]);
    if (requestEpoch !== this.loadEpoch) return;
    if (!categoryResult.ok) showApiError(categoryResult.error);
    if (!itemResult.ok) showApiError(itemResult.error);
    if (!categoryResult.ok || !itemResult.ok) {
      this.setData({ loading: false, loadFailed: true });
      return;
    }
    this.setData({
      loading: false,
      ...splitDisabledContent(categoryResult.data, itemResult.data)
    });
  },

  async restoreCategory(event: WechatMiniprogram.BaseEvent) {
    const id = String(event.currentTarget.dataset.id);
    const category = [...this.data.disabledRoots, ...this.data.disabledChildren].find(
      (entry) => entry.id === id
    );
    if (!category || this.data.busyKey) return;
    this.setData({ busyKey: `category:${id}` });
    try {
      const result = await callApi<
        { id: string; enabled: boolean; expectedVersion: number },
        Category
      >('categories.toggle', { id, enabled: true, expectedVersion: category.version });
      if (!result.ok) {
        showApiError(result.error);
        return;
      }
      await this.load();
    } finally {
      this.setData({ busyKey: '' });
    }
  },

  async restoreItem(event: WechatMiniprogram.BaseEvent) {
    const id = String(event.currentTarget.dataset.id);
    const item = this.data.disabledItems.find((entry) => entry.id === id);
    if (!item || this.data.busyKey) return;
    this.setData({ busyKey: `item:${id}` });
    try {
      const result = await callApi<{ id: string; enabled: boolean; expectedVersion: number }, Item>(
        'items.toggle',
        { id, enabled: true, expectedVersion: item.version }
      );
      if (!result.ok) {
        showApiError(result.error);
        return;
      }
      await this.load();
    } finally {
      this.setData({ busyKey: '' });
    }
  },

  openDeleteCategory(event: WechatMiniprogram.BaseEvent) {
    const id = String(event.currentTarget.dataset.id);
    const category = [...this.data.disabledRoots, ...this.data.disabledChildren].find(
      (entry) => entry.id === id
    );
    if (!category || this.data.busyKey) return;
    this.setData({
      deleteDialogVisible: true,
      pendingDeleteKind: 'category',
      pendingDeleteId: id,
      deleteDialogTitle: `永久删除“${category.name}”？`,
      deleteDialogContent: isChildCategory(category)
        ? '该二级分类必须没有关联物品。删除后无法恢复。'
        : '该一级分类必须没有二级分类。删除后无法恢复。'
    });
  },

  openDeleteItem(event: WechatMiniprogram.BaseEvent) {
    const id = String(event.currentTarget.dataset.id);
    const item = this.data.disabledItems.find((entry) => entry.id === id);
    if (!item || this.data.busyKey) return;
    this.setData({
      deleteDialogVisible: true,
      pendingDeleteKind: 'item',
      pendingDeleteId: id,
      deleteDialogTitle: `永久删除“${item.name}”？`,
      deleteDialogContent: '物品、设备明细、库存流水和云端图片都会一并删除，且无法恢复。'
    });
  },

  closeDeleteDialog() {
    if (this.data.busyKey) return;
    this.setData({
      deleteDialogVisible: false,
      pendingDeleteKind: '',
      pendingDeleteId: '',
      deleteDialogTitle: '',
      deleteDialogContent: ''
    });
  },

  async confirmDelete() {
    if (this.data.busyKey) return;
    const kind = this.data.pendingDeleteKind;
    const id = this.data.pendingDeleteId;
    const entity =
      kind === 'item'
        ? this.data.disabledItems.find((entry) => entry.id === id)
        : [...this.data.disabledRoots, ...this.data.disabledChildren].find(
            (entry) => entry.id === id
          );
    if (!kind || !entity) return;
    this.setData({ deleteDialogVisible: false, busyKey: `${kind}:${id}` });
    try {
      const result = await callApi<{ id: string; expectedVersion: number }, { id: string }>(
        kind === 'item' ? 'items.delete' : 'categories.delete',
        { id, expectedVersion: entity.version }
      );
      if (!result.ok) {
        showApiError(result.error);
        return;
      }
      void wx.showToast({ title: '已永久删除', icon: 'success' });
      await this.load();
    } finally {
      this.setData({
        busyKey: '',
        pendingDeleteKind: '',
        pendingDeleteId: '',
        deleteDialogTitle: '',
        deleteDialogContent: ''
      });
    }
  }
});
