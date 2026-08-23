import type { Category, Item } from '../../models/api';
import { callApi, showApiError } from '../../services/cloud-api';
import { createRequestId } from '../../utils/request-id';
import {
  applyCategoryMutation,
  applyItemMutation,
  buildQuantityMutation,
  buildWorkbenchSnapshot,
  isCurrentLoad,
  setKeyedFlag
} from './workbench-state';
import type { CategoryGroup } from '../../utils/category-tree';
import { setCustomTabBarHidden, syncCustomTabBar } from '../../utils/tab-bar';

type EditorLevel = 'root' | 'child';
type QuantityChangeResult = { item: Item };

Page({
  loadEpoch: 0,
  data: {
    loading: true,
    loadFailed: false,
    roots: [] as Category[],
    selectedRootId: '',
    selectedRootName: '',
    groups: [] as CategoryGroup[],
    allCategories: [] as Category[],
    allItems: [] as Item[],
    keyword: '',
    visibleItemCount: 0,
    busyItems: {} as Record<string, boolean>,
    busyCategories: {} as Record<string, boolean>,
    confirmingItems: {} as Record<string, boolean>,
    confirmingCategories: {} as Record<string, boolean>,
    editorVisible: false,
    editorLevel: 'root' as EditorLevel,
    editorParentId: '',
    editingId: '',
    name: '',
    sortOrder: '0',
    expectedVersion: undefined as number | undefined,
    saving: false
  },

  onShow() {
    syncCustomTabBar(this, '/pages/categories/index', this.data.editorVisible);
    void this.load();
  },
  onPullDownRefresh() {
    void this.load(false).finally(() => wx.stopPullDownRefresh());
  },

  async load(showLoading = true) {
    const requestEpoch = ++this.loadEpoch;
    if (showLoading) this.setData({ loading: true, loadFailed: false });
    const [categoryResult, itemResult] = await Promise.all([
      callApi<{ includeDisabled: boolean }, Category[]>('categories.list', {
        includeDisabled: true
      }),
      callApi<{ includeDisabled: boolean }, Item[]>('items.list', { includeDisabled: false })
    ]);
    if (!isCurrentLoad(requestEpoch, this.loadEpoch)) return;
    if (!categoryResult.ok) {
      this.setData({ loading: false, loadFailed: true });
      showApiError(categoryResult.error);
      return;
    }
    if (!itemResult.ok) {
      this.setData({ loading: false, loadFailed: true });
      showApiError(itemResult.error);
      return;
    }
    const snapshot = buildWorkbenchSnapshot(
      this.data.selectedRootId,
      categoryResult.data,
      itemResult.data,
      this.data.keyword
    );
    this.setData({
      loading: false,
      loadFailed: false,
      ...snapshot
    });
  },

  applyProjection(selectedRootId?: string, keyword?: string) {
    const nextRootId = selectedRootId ?? this.data.selectedRootId;
    const nextKeyword = keyword ?? this.data.keyword;
    const snapshot = buildWorkbenchSnapshot(
      nextRootId,
      this.data.allCategories,
      this.data.allItems,
      nextKeyword
    );
    this.setData({
      ...snapshot,
      keyword: nextKeyword
    });
  },

  applyItemResult(item: Item) {
    this.loadEpoch += 1;
    const snapshot = applyItemMutation(
      this.data.selectedRootId,
      this.data.allCategories,
      this.data.allItems,
      this.data.keyword,
      item
    );
    this.setData({ loading: false, loadFailed: false, ...snapshot });
  },
  applyCategoryResult(category: Category) {
    this.loadEpoch += 1;
    const snapshot = applyCategoryMutation(
      this.data.selectedRootId,
      this.data.allCategories,
      this.data.allItems,
      this.data.keyword,
      category
    );
    this.setData({ loading: false, loadFailed: false, ...snapshot });
  },

  selectRoot(event: WechatMiniprogram.BaseEvent) {
    this.applyProjection(String(event.currentTarget.dataset.id));
  },
  onSearchChange(event: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.applyProjection(this.data.selectedRootId, event.detail.value);
  },
  retry() {
    void this.load();
  },

  setField(event: WechatMiniprogram.Input) {
    this.setData({ [String(event.currentTarget.dataset.field)]: event.detail.value });
  },
  noop() {},

  setItemBusy(id: string, active: boolean) {
    this.setData({ busyItems: setKeyedFlag(this.data.busyItems, id, active) });
  },
  setCategoryBusy(id: string, active: boolean) {
    this.setData({ busyCategories: setKeyedFlag(this.data.busyCategories, id, active) });
  },
  setItemConfirming(id: string, active: boolean) {
    this.setData({ confirmingItems: setKeyedFlag(this.data.confirmingItems, id, active) });
  },
  setCategoryConfirming(id: string, active: boolean) {
    this.setData({
      confirmingCategories: setKeyedFlag(this.data.confirmingCategories, id, active)
    });
  },

  openRootEditor() {
    setCustomTabBarHidden(this, true);
    this.setData({
      editorVisible: true,
      editorLevel: 'root',
      editorParentId: '',
      editingId: '',
      name: '',
      sortOrder: '0',
      expectedVersion: undefined
    });
  },
  openChildEditor() {
    if (!this.data.selectedRootId) return;
    setCustomTabBarHidden(this, true);
    this.setData({
      editorVisible: true,
      editorLevel: 'child',
      editorParentId: this.data.selectedRootId,
      editingId: '',
      name: '',
      sortOrder: '0',
      expectedVersion: undefined
    });
  },
  editCategory(event: WechatMiniprogram.BaseEvent) {
    const category = this.data.allCategories.find(
      (value) => value.id === String(event.currentTarget.dataset.id)
    );
    if (category) {
      setCustomTabBarHidden(this, true);
      this.setData({
        editorVisible: true,
        editorLevel: category.parentId ? 'child' : 'root',
        editorParentId: category.parentId ?? '',
        editingId: category.id,
        name: category.name,
        sortOrder: String(category.sortOrder),
        expectedVersion: category.version
      });
    }
  },
  closeEditor() {
    if (this.data.saving) return;
    this.setData({
      editorVisible: false,
      editorParentId: '',
      editingId: '',
      name: '',
      sortOrder: '0',
      expectedVersion: undefined
    });
    setCustomTabBarHidden(this, false);
  },
  async saveCategory() {
    if (this.data.saving) return;
    if (!this.data.name.trim()) {
      void wx.showToast({ title: '请输入分类名称', icon: 'none' });
      return;
    }
    this.setData({ saving: true });
    const parentId = this.data.editorLevel === 'child' ? this.data.editorParentId : '';
    const result = await callApi<Record<string, unknown>, Category>('categories.save', {
      id: this.data.editingId || undefined,
      name: this.data.name.trim(),
      sortOrder: Number(this.data.sortOrder) || 0,
      expectedVersion: this.data.expectedVersion,
      ...(parentId ? { parentId } : {})
    });
    this.setData({ saving: false });
    if (!result.ok) {
      showApiError(result.error);
      return;
    }
    this.applyCategoryResult(result.data);
    this.closeEditor();
  },

  async removeCategory(event: WechatMiniprogram.BaseEvent) {
    const id = String(event.currentTarget.dataset.id);
    const category = this.data.allCategories.find((value) => value.id === id);
    if (!category || this.data.busyCategories[id] || this.data.confirmingCategories[id]) {
      return;
    }
    this.setCategoryConfirming(id, true);
    try {
      const modal = await wx.showModal({
        title: `停用${category.parentId ? '二级' : '一级'}分类？`,
        content: category.parentId
          ? '历史物品与库存仍会保留，工作台将隐藏该分类。'
          : '该分类下的二级分类和物品会从工作台隐藏，历史数据仍会保留。',
        confirmText: '停用',
        confirmColor: '#c9353e'
      });
      if (!modal.confirm) return;
      this.setCategoryBusy(id, true);
      try {
        const result = await callApi<
          { id: string; enabled: boolean; expectedVersion: number },
          Category
        >('categories.toggle', { id, enabled: false, expectedVersion: category.version });
        if (!result.ok) {
          showApiError(result.error);
          return;
        }
        this.applyCategoryResult(result.data);
      } finally {
        this.setCategoryBusy(id, false);
      }
    } finally {
      this.setCategoryConfirming(id, false);
    }
  },

  createItem(event: WechatMiniprogram.BaseEvent) {
    const categoryId = String(event.currentTarget.dataset.categoryId);
    if (!categoryId) return;
    void wx.navigateTo({
      url: `/pages/item-form/index?categoryId=${encodeURIComponent(categoryId)}`
    });
  },
  openItem(event: WechatMiniprogram.BaseEvent) {
    void wx.navigateTo({
      url: `/pages/item-detail/index?id=${String(event.currentTarget.dataset.id)}`
    });
  },
  editItem(event: WechatMiniprogram.BaseEvent) {
    void wx.navigateTo({
      url: `/pages/item-form/index?id=${String(event.currentTarget.dataset.id)}`
    });
  },
  async removeItem(event: WechatMiniprogram.BaseEvent) {
    const id = String(event.currentTarget.dataset.id);
    const item = this.data.allItems.find((value) => value.id === id);
    if (!item || this.data.busyItems[id] || this.data.confirmingItems[id]) return;
    this.setItemConfirming(id, true);
    try {
      const modal = await wx.showModal({
        title: '停用物品？',
        content: '历史库存和流水会保留，工作台将隐藏此物品。',
        confirmText: '停用',
        confirmColor: '#c9353e'
      });
      if (!modal.confirm) return;
      this.setItemBusy(id, true);
      try {
        const result = await callApi<
          { id: string; enabled: boolean; expectedVersion: number },
          Item
        >('items.toggle', { id, enabled: false, expectedVersion: item.version });
        if (!result.ok) {
          showApiError(result.error);
          return;
        }
        this.applyItemResult(result.data);
      } finally {
        this.setItemBusy(id, false);
      }
    } finally {
      this.setItemConfirming(id, false);
    }
  },

  async changeQuantity(event: WechatMiniprogram.BaseEvent) {
    const itemId = String(event.currentTarget.dataset.id);
    if (this.data.busyItems[itemId] || this.data.confirmingItems[itemId]) return;
    const mutation = buildQuantityMutation(
      this.data.allItems.find((item) => item.id === itemId),
      Number(event.currentTarget.dataset.delta)
    );
    if (!mutation) return;
    this.setItemBusy(itemId, true);
    try {
      const result = await callApi<typeof mutation.payload, QuantityChangeResult>(
        mutation.action,
        mutation.payload,
        createRequestId()
      );
      if (!result.ok) {
        showApiError(result.error);
        return;
      }
      this.applyItemResult(result.data.item);
    } finally {
      this.setItemBusy(itemId, false);
    }
  },

  serializedStock(event: WechatMiniprogram.BaseEvent) {
    const itemId = String(event.currentTarget.dataset.id);
    const type = String(event.currentTarget.dataset.type);
    void wx.navigateTo({
      url:
        type === 'inbound'
          ? `/pages/stock/index?itemId=${itemId}&type=inbound&create=1`
          : `/pages/item-detail/index?id=${itemId}`
    });
  }
});
