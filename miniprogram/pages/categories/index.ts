import type { BatchStockResult, Category, Item } from '../../models/api';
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
import { createRequestId } from '../../utils/request-id';
import {
  ADD_CHILD_CATEGORY_VALUE,
  ADD_ROOT_CATEGORY_VALUE,
  ALL_GROUP_VALUE,
  buildGroupTabs,
  resolveActiveGroupId,
  selectVisibleGroups,
  type GroupTab
} from './category-navigation';
import {
  buildSelectedStockEntries,
  decorateBatchCategories,
  decorateBatchItems,
  selectedChildCategories,
  setBatchItemQuantity,
  setBatchItemSelected,
  setVisibleItemsSelected,
  toggleCategorySelected,
  type BatchCategorySelection,
  type BatchItemDrafts,
  type BatchVisibleCategory,
  type BatchVisibleItem,
  type StockBatchType
} from './batch-workbench-state';

type EditorLevel = 'root' | 'child';
type ItemViewMode = 'list' | 'grid';
type BatchMode = 'none' | 'items' | 'categories';
type RootAction =
  | 'batch-items'
  | 'batch-categories'
  | 'edit-root'
  | 'disable-root'
  | 'delete-root'
  | 'edit-child'
  | 'disable-child'
  | 'delete-child';

const ITEM_VIEW_OPTIONS = [
  { value: 'list', icon: 'view-list', ariaLabel: '列表视图' },
  { value: 'grid', icon: 'grid-view', ariaLabel: '宫格视图' }
] as const;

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
    rootMenuVisible: false,
    batchMode: 'none' as BatchMode,
    batchItemDrafts: {} as BatchItemDrafts,
    batchCategorySelection: {} as BatchCategorySelection,
    batchVisibleItems: [] as BatchVisibleItem[],
    batchVisibleCategories: [] as BatchVisibleCategory[],
    batchSelectedItemCount: 0,
    batchSelectedCategoryCount: 0,
    batchAllVisibleItemsSelected: false,
    batchAllVisibleCategoriesSelected: false,
    batchSubmitting: false,
    targetRootOptions: [] as Array<{ label: string; value: string }>,
    targetPickerVisible: false,
    targetPickerValue: [] as string[],
    detachDialogVisible: false,
    batchCategoryDeleteDialogVisible: false,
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
    deleteDialogVisible: false,
    pendingDeleteId: '',
    deleteDialogTitle: '',
    deleteDialogContent: '',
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
    const selectedRootIsVirtual = snapshot.selectedRootId === UNASSIGNED_ROOT_ID;
    const groupTabs = buildGroupTabs(snapshot.groups);
    const tabsChanged =
      groupTabs.map((tab) => tab.id).join('|') !==
      this.data.groupTabs.map((tab) => tab.id).join('|');
    const batchVisibleItems = decorateBatchItems(visibleItems, this.data.batchItemDrafts);
    const batchVisibleCategories = decorateBatchCategories(
      snapshot.groups.flatMap((group) => (group.category ? [group.category] : [])),
      this.data.batchCategorySelection
    );
    const apply = () =>
      this.setData({
        loading: false,
        loadFailed: false,
        ...snapshot,
        selectedRootIsVirtual,
        groupTabs,
        tabsVisible: true,
        keyword: nextKeyword,
        activeGroupId,
        selectedGroup,
        visibleItems,
        visibleItemCount: visibleItems.length,
        selectableChildCount,
        batchVisibleItems,
        batchVisibleCategories,
        batchSelectedItemCount: Object.keys(this.data.batchItemDrafts).length,
        batchSelectedCategoryCount: Object.keys(this.data.batchCategorySelection).length,
        batchAllVisibleItemsSelected:
          batchVisibleItems.length > 0 && batchVisibleItems.every((item) => item.batchSelected),
        batchAllVisibleCategoriesSelected:
          batchVisibleCategories.length > 0 &&
          batchVisibleCategories.every((category) => category.batchSelected)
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
      rootMenuVisible: false
    });
  },
  openRootMenu() {
    this.setData({ rootMenuVisible: true });
  },
  closeRootMenu() {
    this.setData({ rootMenuVisible: false });
  },
  onRootMenuVisibleChange(event: WechatMiniprogram.CustomEvent<{ visible: boolean }>) {
    this.setData({ rootMenuVisible: event.detail.visible });
  },
  onRootMenuAction(event: WechatMiniprogram.BaseEvent) {
    const action = String(event.currentTarget.dataset.action) as RootAction;
    this.closeRootMenu();
    if (action === 'batch-items') {
      this.enterBatchMode('items');
      return;
    }
    if (action === 'batch-categories') {
      this.enterBatchMode('categories');
      return;
    }
    const rootId = this.data.selectedRootId;
    const childId = this.data.selectedGroup?.category?.id;
    if (action === 'edit-root' && rootId && !this.data.selectedRootIsVirtual) {
      this.openCategoryEditor(rootId);
      return;
    }
    if (action === 'disable-root' && rootId && !this.data.selectedRootIsVirtual) {
      void this.disableCategoryById(rootId);
      return;
    }
    if (action === 'delete-root' && rootId && !this.data.selectedRootIsVirtual) {
      this.openDeleteDialogById(rootId);
      return;
    }
    if (action === 'edit-child' && childId) {
      this.openCategoryEditor(childId);
      return;
    }
    if (action === 'disable-child' && childId) {
      void this.disableCategoryById(childId);
      return;
    }
    if (action === 'delete-child' && childId) this.openDeleteDialogById(childId);
  },
  enterBatchMode(mode: Exclude<BatchMode, 'none'>) {
    if (this.data.batchSubmitting) return;
    this.setData({ rootMenuVisible: false, sidebarCollapsed: false, batchMode: mode }, () =>
      this.applyBatchProjection()
    );
  },
  exitBatchMode() {
    if (this.data.batchSubmitting) return;
    this.setData({
      batchMode: 'none',
      batchItemDrafts: {},
      batchCategorySelection: {},
      batchSelectedItemCount: 0,
      batchSelectedCategoryCount: 0,
      batchAllVisibleItemsSelected: false,
      batchAllVisibleCategoriesSelected: false,
      targetPickerVisible: false,
      targetPickerValue: [],
      detachDialogVisible: false,
      batchCategoryDeleteDialogVisible: false
    });
  },
  applyBatchProjection() {
    const batchVisibleItems = decorateBatchItems(this.data.visibleItems, this.data.batchItemDrafts);
    const batchVisibleCategories = decorateBatchCategories(
      this.data.groups.flatMap((group) => (group.category ? [group.category] : [])),
      this.data.batchCategorySelection
    );
    this.setData({
      batchVisibleItems,
      batchVisibleCategories,
      batchSelectedItemCount: Object.keys(this.data.batchItemDrafts).length,
      batchSelectedCategoryCount: Object.keys(this.data.batchCategorySelection).length,
      batchAllVisibleItemsSelected:
        batchVisibleItems.length > 0 && batchVisibleItems.every((item) => item.batchSelected),
      batchAllVisibleCategoriesSelected:
        batchVisibleCategories.length > 0 &&
        batchVisibleCategories.every((category) => category.batchSelected)
    });
  },
  onItemViewButtonTap(event: WechatMiniprogram.BaseEvent) {
    const value = String(event.currentTarget.dataset.mode);
    if ((value !== 'list' && value !== 'grid') || value === this.data.itemViewMode) return;
    this.setItemViewMode(value as ItemViewMode);
  },
  setItemViewMode(itemViewMode: ItemViewMode) {
    this.setData({ itemViewMode });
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
      rootMenuVisible: false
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
    this.setData(
      {
        activeGroupId: value,
        selectedGroup,
        visibleItems,
        visibleItemCount: visibleItems.length
      },
      () => this.applyBatchProjection()
    );
  },
  onSearchChange(event: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.applyProjection(this.data.selectedRootId, event.detail.value);
  },
  retry() {
    void this.load();
  },

  onBatchItemTap(event: WechatMiniprogram.BaseEvent) {
    if (this.data.batchSubmitting) return;
    const id = String(event.currentTarget.dataset.id);
    const selected = !this.data.batchItemDrafts[id]?.selected;
    this.setData(
      { batchItemDrafts: setBatchItemSelected(this.data.batchItemDrafts, id, selected) },
      () => this.applyBatchProjection()
    );
  },
  onBatchItemCheck(event: WechatMiniprogram.CustomEvent<{ checked: boolean }>) {
    if (this.data.batchSubmitting) return;
    const id = String(event.currentTarget.dataset.id);
    this.setData(
      {
        batchItemDrafts: setBatchItemSelected(this.data.batchItemDrafts, id, event.detail.checked)
      },
      () => this.applyBatchProjection()
    );
  },
  onBatchQuantityChange(event: WechatMiniprogram.CustomEvent<{ value: string | number }>) {
    if (this.data.batchSubmitting) return;
    const id = String(event.currentTarget.dataset.id);
    this.setData(
      {
        batchItemDrafts: setBatchItemQuantity(
          this.data.batchItemDrafts,
          id,
          Number(event.detail.value)
        )
      },
      () => this.applyBatchProjection()
    );
  },
  onToggleVisibleBatchItems(event: WechatMiniprogram.CustomEvent<{ checked: boolean }>) {
    if (this.data.batchSubmitting) return;
    this.setData(
      {
        batchItemDrafts: setVisibleItemsSelected(
          this.data.batchItemDrafts,
          this.data.visibleItems.map(({ id }) => id),
          event.detail.checked
        )
      },
      () => this.applyBatchProjection()
    );
  },
  onBatchCategoryTap(event: WechatMiniprogram.BaseEvent) {
    if (this.data.batchSubmitting) return;
    const id = String(event.currentTarget.dataset.id);
    this.setData(
      {
        batchCategorySelection: toggleCategorySelected(
          this.data.batchCategorySelection,
          id,
          !this.data.batchCategorySelection[id]
        )
      },
      () => this.applyBatchProjection()
    );
  },
  onBatchCategoryCheck(event: WechatMiniprogram.CustomEvent<{ checked: boolean }>) {
    if (this.data.batchSubmitting) return;
    const id = String(event.currentTarget.dataset.id);
    this.setData(
      {
        batchCategorySelection: toggleCategorySelected(
          this.data.batchCategorySelection,
          id,
          event.detail.checked
        )
      },
      () => this.applyBatchProjection()
    );
  },
  onToggleVisibleBatchCategories(event: WechatMiniprogram.CustomEvent<{ checked: boolean }>) {
    if (this.data.batchSubmitting) return;
    const batchCategorySelection = this.data.batchVisibleCategories.reduce(
      (selection, category) => toggleCategorySelected(selection, category.id, event.detail.checked),
      this.data.batchCategorySelection
    );
    this.setData({ batchCategorySelection }, () => this.applyBatchProjection());
  },
  submitStockBatchByType(event: WechatMiniprogram.BaseEvent) {
    const type = String(event.currentTarget.dataset.type);
    if (type !== 'inbound' && type !== 'outbound') return;
    void this.submitStockBatch(type);
  },
  async submitStockBatch(type: StockBatchType) {
    if (this.data.batchSubmitting) return;
    const payload = buildSelectedStockEntries(this.data.allItems, this.data.batchItemDrafts, type);
    if (!payload.ok) {
      void wx.showToast({ title: payload.message, icon: 'none' });
      return;
    }
    this.setData({ batchSubmitting: true });
    try {
      const result = await callApi<
        {
          type: StockBatchType;
          entries: Array<{ itemId: string; quantity: number; expectedVersion: number }>;
          note: string;
        },
        BatchStockResult
      >('stock.batchQuantity', { type, entries: payload.entries, note: '' }, createRequestId());
      if (!result.ok) {
        showApiError(result.error);
        return;
      }
      this.setData({ batchItemDrafts: {}, batchSelectedItemCount: 0 }, () =>
        this.applyBatchProjection()
      );
      void wx.showToast({
        title: type === 'inbound' ? '入库完成' : '出库完成',
        icon: 'success'
      });
      await this.load(false);
    } finally {
      this.setData({ batchSubmitting: false });
    }
  },
  openTargetPicker() {
    if (this.data.batchSelectedCategoryCount === 0) {
      void wx.showToast({ title: '请选择二级分类', icon: 'none' });
      return;
    }
    const targetRootOptions = this.data.roots
      .filter((root) => root.id !== UNASSIGNED_ROOT_ID && root.enabled)
      .map((root) => ({ label: root.name, value: root.id }));
    if (targetRootOptions.length === 0) {
      void wx.showToast({ title: '没有一级分类', icon: 'none' });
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
    const target = String(event.detail.value[0] ?? '');
    this.setData({ targetPickerValue: target ? [target] : [], targetPickerVisible: false });
    if (target) void this.submitCategoryReparent(target);
  },
  closeTargetPicker() {
    if (!this.data.batchSubmitting) this.setData({ targetPickerVisible: false });
  },
  openDetachDialog() {
    if (this.data.batchSelectedCategoryCount === 0) {
      void wx.showToast({ title: '请选择二级分类', icon: 'none' });
      return;
    }
    this.setData({ detachDialogVisible: true });
  },
  closeDetachDialog() {
    if (!this.data.batchSubmitting) this.setData({ detachDialogVisible: false });
  },
  async confirmDetachCategories() {
    this.setData({ detachDialogVisible: false });
    await this.submitCategoryReparent('');
  },
  async submitCategoryReparent(parentId: string) {
    if (this.data.batchSubmitting) return;
    const selected = selectedChildCategories(
      this.data.allCategories,
      this.data.batchCategorySelection
    );
    if (selected.length === 0) {
      void wx.showToast({ title: '请选择二级分类', icon: 'none' });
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
        categories: selected.map(({ id, version }) => ({ id, expectedVersion: version })),
        parentId,
        level: 2
      });
      if (!result.ok) {
        showApiError(result.error);
        return;
      }
      this.setData(
        {
          batchCategorySelection: {},
          batchSelectedCategoryCount: 0,
          targetPickerVisible: false,
          targetPickerValue: []
        },
        () => this.applyBatchProjection()
      );
      void wx.showToast({ title: '移动完成', icon: 'success' });
      await this.load(false);
    } finally {
      this.setData({ batchSubmitting: false });
    }
  },
  openBatchCategoryDeleteDialog() {
    if (this.data.batchSelectedCategoryCount === 0) {
      void wx.showToast({ title: '请选择二级分类', icon: 'none' });
      return;
    }
    this.setData({ batchCategoryDeleteDialogVisible: true });
  },
  closeBatchCategoryDeleteDialog() {
    if (!this.data.batchSubmitting) this.setData({ batchCategoryDeleteDialogVisible: false });
  },
  async confirmDeleteBatchCategories() {
    if (this.data.batchSubmitting) return;
    const selected = selectedChildCategories(
      this.data.allCategories,
      this.data.batchCategorySelection
    );
    if (selected.length === 0) return;
    this.setData({ batchCategoryDeleteDialogVisible: false, batchSubmitting: true });
    try {
      const result = await callApi<
        { categories: Array<{ id: string; expectedVersion: number }> },
        { ids: string[] }
      >('categories.deleteMany', {
        categories: selected.map(({ id, version }) => ({ id, expectedVersion: version }))
      });
      if (!result.ok) {
        showApiError(result.error);
        return;
      }
      this.setData({ batchCategorySelection: {}, batchSelectedCategoryCount: 0 }, () =>
        this.applyBatchProjection()
      );
      void wx.showToast({ title: '删除完成', icon: 'success' });
      await this.load(false);
    } finally {
      this.setData({ batchSubmitting: false });
    }
  },

  setField(event: WechatMiniprogram.Input) {
    this.setData({ [String(event.currentTarget.dataset.field)]: event.detail.value });
  },
  noop() {},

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
  onWorkbenchItemTap(event: WechatMiniprogram.BaseEvent) {
    if (this.data.batchMode === 'items') {
      this.onBatchItemTap(event);
      return;
    }
    this.openItem(event);
  },
  openItem(event: WechatMiniprogram.BaseEvent) {
    void wx.navigateTo({
      url: `/pages/item-detail/index?id=${String(event.currentTarget.dataset.id)}`
    });
  }
});
