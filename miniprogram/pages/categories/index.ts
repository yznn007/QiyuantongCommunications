import type { Category, Item } from '../../models/api';
import { callApi, showApiError } from '../../services/cloud-api';
import { createRequestId } from '../../utils/request-id';
import { buildQuantityMutation, projectCategoryWorkbench } from './workbench-state';
import type { CategoryGroup } from '../../utils/category-tree';

type EditorLevel = 'root' | 'child';

Page({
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
    busyItemId: '',
    busyCategoryId: '',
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
    void this.load();
  },
  onPullDownRefresh() {
    void this.load(false).finally(() => wx.stopPullDownRefresh());
  },

  async load(showLoading = true) {
    if (showLoading) this.setData({ loading: true, loadFailed: false });
    const [categoryResult, itemResult] = await Promise.all([
      callApi<{ includeDisabled: boolean }, Category[]>('categories.list', {
        includeDisabled: true
      }),
      callApi<{ includeDisabled: boolean }, Item[]>('items.list', { includeDisabled: false })
    ]);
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
    const projection = projectCategoryWorkbench(
      this.data.selectedRootId,
      categoryResult.data,
      itemResult.data,
      this.data.keyword
    );
    this.setData({
      loading: false,
      loadFailed: false,
      allCategories: categoryResult.data,
      allItems: itemResult.data,
      ...projection,
      selectedRootName:
        projection.roots.find((category) => category.id === projection.selectedRootId)?.name ?? '',
      visibleItemCount: projection.groups.reduce((total, group) => total + group.items.length, 0)
    });
  },

  applyProjection(selectedRootId?: string, keyword?: string) {
    const nextRootId = selectedRootId ?? this.data.selectedRootId;
    const nextKeyword = keyword ?? this.data.keyword;
    const projection = projectCategoryWorkbench(
      nextRootId,
      this.data.allCategories,
      this.data.allItems,
      nextKeyword
    );
    this.setData({
      ...projection,
      keyword: nextKeyword,
      selectedRootName:
        projection.roots.find((category) => category.id === projection.selectedRootId)?.name ?? '',
      visibleItemCount: projection.groups.reduce((total, group) => total + group.items.length, 0)
    });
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

  openRootEditor() {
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
    if (category)
      this.setData({
        editorVisible: true,
        editorLevel: category.parentId ? 'child' : 'root',
        editorParentId: category.parentId ?? '',
        editingId: category.id,
        name: category.name,
        sortOrder: String(category.sortOrder),
        expectedVersion: category.version
      });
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
  },
  async saveCategory() {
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
    this.closeEditor();
    await this.load(false);
  },

  async removeCategory(event: WechatMiniprogram.BaseEvent) {
    const id = String(event.currentTarget.dataset.id);
    const category = this.data.allCategories.find((value) => value.id === id);
    if (!category) return;
    const modal = await wx.showModal({
      title: `停用${category.parentId ? '二级' : '一级'}分类？`,
      content: category.parentId
        ? '历史物品与库存仍会保留，工作台将隐藏该分类。'
        : '该分类下的二级分类和物品会从工作台隐藏，历史数据仍会保留。',
      confirmText: '停用',
      confirmColor: '#c9353e'
    });
    if (!modal.confirm) return;
    this.setData({ busyCategoryId: id });
    const result = await callApi<
      { id: string; enabled: boolean; expectedVersion: number },
      Category
    >('categories.toggle', { id, enabled: false, expectedVersion: category.version });
    this.setData({ busyCategoryId: '' });
    if (!result.ok) {
      showApiError(result.error);
      return;
    }
    await this.load(false);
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
    if (!item || this.data.busyItemId === id) return;
    const modal = await wx.showModal({
      title: '停用物品？',
      content: '历史库存和流水会保留，工作台将隐藏此物品。',
      confirmText: '停用',
      confirmColor: '#c9353e'
    });
    if (!modal.confirm) return;
    this.setData({ busyItemId: id });
    const result = await callApi<{ id: string; enabled: boolean; expectedVersion: number }, Item>(
      'items.toggle',
      { id, enabled: false, expectedVersion: item.version }
    );
    this.setData({ busyItemId: '' });
    if (!result.ok) {
      showApiError(result.error);
      return;
    }
    await this.load(false);
  },

  async changeQuantity(event: WechatMiniprogram.BaseEvent) {
    const itemId = String(event.currentTarget.dataset.id);
    if (this.data.busyItemId === itemId) return;
    const mutation = buildQuantityMutation(
      this.data.allItems.find((item) => item.id === itemId),
      Number(event.currentTarget.dataset.delta)
    );
    if (!mutation) return;
    this.setData({ busyItemId: itemId });
    const result = await callApi<typeof mutation.payload, unknown>(
      mutation.action,
      mutation.payload,
      createRequestId()
    );
    this.setData({ busyItemId: '' });
    if (!result.ok) {
      showApiError(result.error);
      return;
    }
    await this.load(false);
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
