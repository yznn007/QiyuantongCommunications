import type { Category, Item } from '../../models/api';
import { callApi, showApiError } from '../../services/cloud-api';
import {
  applyCategoryMutation,
  buildWorkbenchSnapshot,
  isCurrentLoad,
  setKeyedFlag
} from './workbench-state';
import type { CategoryWorkbenchSnapshot } from './workbench-state';
import type { CategoryGroup } from '../../utils/category-tree';
import { UNASSIGNED_ROOT_ID } from '../../utils/category-tree';
import { isChildCategory } from '../../utils/category-level';
import { setCustomTabBarHidden, syncCustomTabBar } from '../../utils/tab-bar';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import {
  ADD_CHILD_CATEGORY_VALUE,
  ADD_ROOT_CATEGORY_VALUE,
  ALL_GROUP_VALUE,
  buildGroupTabs,
  resolveActiveGroupId,
  selectVisibleGroups,
  type GroupTab
} from './category-navigation';

type EditorLevel = 'root' | 'child';
type ItemViewMode = 'list' | 'grid';
type RootActionItem = {
  label: string;
  icon: string;
  color?: string;
  disabled?: boolean;
};

const ITEM_VIEW_OPTIONS: Array<{ value: ItemViewMode; icon: string; label: string }> = [
  { value: 'list', icon: 'view-list', label: '' },
  { value: 'grid', icon: 'grid-view', label: '' }
];

function buildRootActionItems(selectableChildCount: number): RootActionItem[] {
  return [
    { label: '编辑', icon: 'edit' },
    { label: '停用', icon: 'poweroff' },
    { label: '批量管理二级分类', icon: 'view-list', disabled: selectableChildCount === 0 },
    { label: '永久删除', icon: 'delete', color: 'var(--qyt-danger)' }
  ];
}

const initialAppearance = currentAppearancePresentation();

Page({
  loadEpoch: 0,
  data: {
    appearanceStyle: initialAppearance.style,
    topInsetPx: initialAppearance.topInsetPx,
    loading: true,
    loadFailed: false,
    roots: [] as Category[],
    selectedRootId: '',
    selectedRootName: '',
    selectedRootIsVirtual: false,
    groups: [] as CategoryGroup[],
    visibleItems: [] as Item[],
    selectedGroup: null as CategoryGroup | null,
    groupTabs: [] as GroupTab[],
    tabsVisible: false,
    allCategories: [] as Category[],
    allItems: [] as Item[],
    keyword: '',
    visibleItemCount: 0,
    selectableChildCount: 0,
    sidebarCollapsed: false,
    activeGroupId: ALL_GROUP_VALUE,
    itemViewMode: 'list' as ItemViewMode,
    itemViewOptions: ITEM_VIEW_OPTIONS,
    rootActionSheetVisible: false,
    rootActionItems: buildRootActionItems(0),
    groupMenuVisibleId: '',
    busyCategories: {} as Record<string, boolean>,
    confirmingCategories: {} as Record<string, boolean>,
    editorVisible: false,
    editorLevel: 'root' as EditorLevel,
    editorParentId: '',
    editingId: '',
    name: '',
    sortOrder: '0',
    expectedVersion: undefined as number | undefined,
    saving: false,
    batchMode: false,
    selectedChildIds: [] as string[],
    targetRootOptions: [] as Array<{ label: string; value: string }>,
    targetPickerValue: [] as string[],
    targetPickerVisible: false,
    batchSubmitting: false,
    deleteDialogVisible: false,
    pendingDeleteId: '',
    deleteDialogTitle: '',
    deleteDialogContent: '',
    detachDialogVisible: false,
    batchDeleteDialogVisible: false,
    deleteConfirmButton: { content: '永久删除', theme: 'danger' }
  },

  onShow() {
    syncCustomTabBar(this, '/pages/categories/index', this.data.editorVisible);
    void this.load();
    syncAppearance(this, true);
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
    this.applySnapshot(snapshot);
  },

  applySnapshot(snapshot: CategoryWorkbenchSnapshot, keyword?: string) {
    const nextKeyword = keyword ?? this.data.keyword;
    const activeGroupId = resolveActiveGroupId(snapshot.groups, this.data.activeGroupId);
    const visibleGroups = selectVisibleGroups(snapshot.groups, activeGroupId);
    const selectedGroup =
      activeGroupId === ALL_GROUP_VALUE
        ? null
        : (snapshot.groups.find((group) => group.id === activeGroupId) ?? null);
    const visibleItems = visibleGroups.flatMap((group) => group.items);
    const selectableChildCount = snapshot.groups.filter((group) => Boolean(group.category)).length;
    const groupTabs = buildGroupTabs(snapshot.groups);
    const tabsChanged =
      groupTabs.map((tab) => tab.id).join('|') !==
      this.data.groupTabs.map((tab) => tab.id).join('|');
    const apply = () =>
      this.setData({
        loading: false,
        loadFailed: false,
        ...snapshot,
        selectedRootIsVirtual: snapshot.selectedRootId === UNASSIGNED_ROOT_ID,
        groupTabs,
        tabsVisible: true,
        keyword: nextKeyword,
        activeGroupId,
        selectedGroup,
        visibleItems,
        visibleItemCount: visibleItems.length,
        selectableChildCount,
        rootActionItems: buildRootActionItems(selectableChildCount)
      });
    if (tabsChanged && this.data.tabsVisible) {
      this.setData({ tabsVisible: false }, apply);
    } else {
      apply();
    }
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
    this.applySnapshot(snapshot, nextKeyword);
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
    this.applySnapshot(snapshot);
  },

  toggleRootSidebar() {
    this.setData({
      sidebarCollapsed: !this.data.sidebarCollapsed,
      rootActionSheetVisible: false
    });
  },
  openRootActionSheet() {
    if (this.data.selectedRootIsVirtual) return;
    this.setData({ rootActionSheetVisible: true });
  },
  closeRootActionSheet() {
    this.setData({ rootActionSheetVisible: false });
  },
  onRootActionSheetVisibleChange(event: WechatMiniprogram.CustomEvent<{ visible: boolean }>) {
    this.setData({ rootActionSheetVisible: event.detail.visible });
  },
  onRootActionSelected(event: WechatMiniprogram.CustomEvent<{ index: number }>) {
    const actionIndex = event.detail.index;
    const rootId = this.data.selectedRootId;
    if (this.data.rootActionItems[actionIndex]?.disabled) return;
    this.closeRootActionSheet();
    if (!rootId || this.data.selectedRootIsVirtual) return;
    if (actionIndex === 0) {
      this.openCategoryEditor(rootId);
      return;
    }
    if (actionIndex === 1) {
      void this.disableCategoryById(rootId);
      return;
    }
    if (actionIndex === 2) {
      this.enterBatchMode();
      return;
    }
    if (actionIndex === 3) this.openDeleteDialogById(rootId);
  },
  openGroupMenu(event: WechatMiniprogram.BaseEvent) {
    this.setData({ groupMenuVisibleId: String(event.currentTarget.dataset.id) });
  },
  onGroupMenuVisibleChange(event: WechatMiniprogram.CustomEvent<{ visible: boolean }>) {
    this.setData({
      groupMenuVisibleId: event.detail.visible ? String(event.currentTarget.dataset.id) : ''
    });
  },
  onItemViewChange(event: WechatMiniprogram.CustomEvent<{ value: string | number }>) {
    const value = String(event.detail.value);
    if ((value !== 'list' && value !== 'grid') || value === this.data.itemViewMode) return;
    this.setData({ itemViewMode: value as ItemViewMode });
  },
  onRootCategoryClick(event: WechatMiniprogram.CustomEvent<{ value: string }>) {
    const value = event.detail.value;
    if (value === ADD_ROOT_CATEGORY_VALUE) {
      this.openRootEditor();
      return;
    }
    if (value === this.data.selectedRootId) return;
    this.setData({
      activeGroupId: ALL_GROUP_VALUE,
      rootActionSheetVisible: false,
      batchMode: false,
      selectedChildIds: [],
      targetPickerValue: [],
      targetPickerVisible: false,
      detachDialogVisible: false,
      batchDeleteDialogVisible: false
    });
    this.applyProjection(value);
  },
  onGroupTabClick(event: WechatMiniprogram.CustomEvent<{ value: string }>) {
    const value = event.detail.value;
    if (value === ADD_CHILD_CATEGORY_VALUE) {
      this.openChildEditor();
      return;
    }
    if (value !== ALL_GROUP_VALUE && !this.data.groups.some((group) => group.id === value)) {
      return;
    }
    const visibleGroups = selectVisibleGroups(this.data.groups, value);
    const selectedGroup =
      value === ALL_GROUP_VALUE
        ? null
        : (this.data.groups.find((group) => group.id === value) ?? null);
    const visibleItems = visibleGroups.flatMap((group) => group.items);
    this.setData({
      activeGroupId: value,
      selectedGroup,
      visibleItems,
      visibleItemCount: visibleItems.length,
      groupMenuVisibleId: ''
    });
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

  enterBatchMode() {
    this.setData({ rootActionSheetVisible: false });
    if (this.data.selectableChildCount === 0) return;
    this.setData({ batchMode: true, selectedChildIds: [], targetPickerValue: [] });
  },
  cancelBatchMode() {
    if (this.data.batchSubmitting) return;
    this.setData({
      batchMode: false,
      selectedChildIds: [],
      targetPickerValue: [],
      targetPickerVisible: false,
      detachDialogVisible: false,
      batchDeleteDialogVisible: false
    });
  },
  onBatchSelectionChange(
    event: WechatMiniprogram.CustomEvent<{ value: Array<string | number | boolean> }>
  ) {
    const selectableIds = new Set(
      this.data.groups.flatMap((group) => (group.category ? [group.id] : []))
    );
    const selectedChildIds = event.detail.value.map(String).filter((id) => selectableIds.has(id));
    this.setData({ selectedChildIds });
  },
  openTargetPicker() {
    if (this.data.selectedChildIds.length === 0) {
      void wx.showToast({ title: '请先选择二级分类', icon: 'none' });
      return;
    }
    const targetRootOptions = this.data.roots
      .filter((root) => root.id !== this.data.selectedRootId && root.id !== UNASSIGNED_ROOT_ID)
      .map((root) => ({ label: root.name, value: root.id }));
    if (targetRootOptions.length === 0) {
      void wx.showToast({ title: '没有其他一级分类', icon: 'none' });
      return;
    }
    this.setData({
      targetRootOptions,
      targetPickerValue: [targetRootOptions[0]?.value ?? ''],
      targetPickerVisible: true
    });
  },
  onTargetPickerChange(event: WechatMiniprogram.CustomEvent<{ value: Array<string | number> }>) {
    this.setData({ targetPickerValue: event.detail.value.map(String) });
  },
  onTargetPickerConfirm(event: WechatMiniprogram.CustomEvent<{ value: Array<string | number> }>) {
    this.setData(
      { targetPickerValue: event.detail.value.map(String), targetPickerVisible: false },
      () => void this.submitBatchReparent()
    );
  },
  closeTargetPicker() {
    if (!this.data.batchSubmitting) this.setData({ targetPickerVisible: false });
  },
  openDetachDialog() {
    if (this.data.selectedChildIds.length === 0) {
      void wx.showToast({ title: '请先选择二级分类', icon: 'none' });
      return;
    }
    this.setData({ detachDialogVisible: true });
  },
  closeDetachDialog() {
    if (!this.data.batchSubmitting) this.setData({ detachDialogVisible: false });
  },
  async confirmDetachSelectedCategories() {
    this.setData({ detachDialogVisible: false, targetPickerValue: [] });
    await this.submitBatchReparent('');
  },

  async submitBatchReparent(explicitParentId?: string) {
    if (this.data.batchSubmitting || this.data.selectedChildIds.length === 0) return;
    const selected = this.data.selectedChildIds
      .map((id) => this.data.allCategories.find((category) => category.id === id))
      .filter((category): category is Category => Boolean(category));
    if (selected.length !== this.data.selectedChildIds.length) {
      void wx.showToast({ title: '分类数据已变化，请刷新', icon: 'none' });
      return;
    }
    this.setData({ batchSubmitting: true });
    try {
      const result = await callApi<
        {
          categories: Array<{ id: string; expectedVersion: number }>;
          parentId: string;
          level: 2;
        },
        Category[]
      >('categories.reparentMany', {
        categories: selected.map((category) => ({
          id: category.id,
          expectedVersion: category.version
        })),
        parentId: explicitParentId ?? this.data.targetPickerValue[0] ?? '',
        level: 2
      });
      if (!result.ok) {
        showApiError(result.error);
        return;
      }
      await this.load(false);
      this.setData({
        batchMode: false,
        selectedChildIds: [],
        targetPickerValue: [],
        targetPickerVisible: false
      });
    } finally {
      this.setData({ batchSubmitting: false });
    }
  },

  openBatchDeleteDialog() {
    if (this.data.selectedChildIds.length === 0) {
      void wx.showToast({ title: '请先选择二级分类', icon: 'none' });
      return;
    }
    this.setData({ batchDeleteDialogVisible: true });
  },
  closeBatchDeleteDialog() {
    if (!this.data.batchSubmitting) this.setData({ batchDeleteDialogVisible: false });
  },
  async confirmBatchDeleteCategories() {
    if (this.data.batchSubmitting || this.data.selectedChildIds.length === 0) return;
    const selected = this.data.selectedChildIds
      .map((id) => this.data.allCategories.find((category) => category.id === id))
      .filter((category): category is Category => Boolean(category));
    if (selected.length !== this.data.selectedChildIds.length) {
      void wx.showToast({ title: '分类数据已变化，请刷新', icon: 'none' });
      return;
    }
    this.setData({ batchDeleteDialogVisible: false, batchSubmitting: true });
    try {
      const result = await callApi<
        { categories: Array<{ id: string; expectedVersion: number }> },
        { ids: string[] }
      >('categories.deleteMany', {
        categories: selected.map((category) => ({
          id: category.id,
          expectedVersion: category.version
        }))
      });
      if (!result.ok) {
        showApiError(result.error);
        return;
      }
      await this.load(false);
      this.setData({ batchMode: false, selectedChildIds: [] });
    } finally {
      this.setData({ batchSubmitting: false });
    }
  },

  setCategoryBusy(id: string, active: boolean) {
    this.setData({ busyCategories: setKeyedFlag(this.data.busyCategories, id, active) });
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
      editorParentId:
        this.data.selectedRootId === UNASSIGNED_ROOT_ID ? '' : this.data.selectedRootId,
      editingId: '',
      name: '',
      sortOrder: '0',
      expectedVersion: undefined
    });
  },
  openCategoryEditor(id: string) {
    const category = this.data.allCategories.find((value) => value.id === id);
    if (category) {
      setCustomTabBarHidden(this, true);
      this.setData({
        editorVisible: true,
        editorLevel: isChildCategory(category) ? 'child' : 'root',
        editorParentId: category.parentId ?? '',
        editingId: category.id,
        name: category.name,
        sortOrder: String(category.sortOrder),
        expectedVersion: category.version
      });
    }
  },
  editCategory(event: WechatMiniprogram.BaseEvent) {
    this.setData({ rootActionSheetVisible: false, groupMenuVisibleId: '' });
    this.openCategoryEditor(String(event.currentTarget.dataset.id));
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
      level: this.data.editorLevel === 'child' ? 2 : 1,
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

  async disableCategory(event: WechatMiniprogram.BaseEvent) {
    this.setData({ rootActionSheetVisible: false, groupMenuVisibleId: '' });
    await this.disableCategoryById(String(event.currentTarget.dataset.id));
  },
  async disableCategoryById(id: string) {
    const category = this.data.allCategories.find((value) => value.id === id);
    if (!category || this.data.busyCategories[id] || this.data.confirmingCategories[id]) {
      return;
    }
    this.setCategoryConfirming(id, true);
    try {
      const modal = await wx.showModal({
        title: `停用${isChildCategory(category) ? '二级' : '一级'}分类？`,
        content: isChildCategory(category)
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

  openDeleteDialog(event: WechatMiniprogram.BaseEvent) {
    this.setData({ rootActionSheetVisible: false, groupMenuVisibleId: '' });
    this.openDeleteDialogById(String(event.currentTarget.dataset.id));
  },
  openDeleteDialogById(id: string) {
    const category = this.data.allCategories.find((entry) => entry.id === id);
    if (!category || this.data.busyCategories[id] || this.data.confirmingCategories[id]) return;
    this.setData({
      deleteDialogVisible: true,
      pendingDeleteId: id,
      deleteDialogTitle: `永久删除${isChildCategory(category) ? '二级' : '一级'}分类？`,
      deleteDialogContent: isChildCategory(category)
        ? '仅没有任何关联物品时可以删除，此操作无法恢复。'
        : '仅没有任何二级分类时可以删除，此操作无法恢复。'
    });
  },
  closeDeleteDialog() {
    const id = this.data.pendingDeleteId;
    if (id && this.data.busyCategories[id]) return;
    this.setData({
      deleteDialogVisible: false,
      pendingDeleteId: '',
      deleteDialogTitle: '',
      deleteDialogContent: ''
    });
  },
  async confirmDeleteCategory() {
    const id = this.data.pendingDeleteId;
    const category = this.data.allCategories.find((entry) => entry.id === id);
    if (!category || this.data.busyCategories[id]) return;
    this.setData({
      deleteDialogVisible: false,
      pendingDeleteId: '',
      deleteDialogTitle: '',
      deleteDialogContent: ''
    });
    this.setCategoryBusy(id, true);
    try {
      const result = await callApi<{ id: string; expectedVersion: number }, { id: string }>(
        'categories.delete',
        { id, expectedVersion: category.version }
      );
      if (!result.ok) {
        showApiError(result.error);
        return;
      }
      await this.load(false);
    } finally {
      this.setCategoryBusy(id, false);
    }
  },

  createItem(event: WechatMiniprogram.BaseEvent) {
    const categoryId = String(event.currentTarget.dataset.categoryId ?? '');
    if (!categoryId) {
      void wx.navigateTo({ url: '/pages/item-form/index' });
      return;
    }
    void wx.navigateTo({
      url: `/pages/item-form/index?categoryId=${encodeURIComponent(categoryId)}`
    });
  },
  openItem(event: WechatMiniprogram.BaseEvent) {
    void wx.navigateTo({
      url: `/pages/item-detail/index?id=${String(event.currentTarget.dataset.id)}`
    });
  }
});
