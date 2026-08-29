import { coreInventoryApi } from '../../services/core-inventory-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import { routes } from '../../utils/routes';
import { syncCustomTabBar } from '../../utils/tab-bar';
import { createPartsWorkspaceState, type PartsWorkspaceState } from './parts-view-model';
import type { CrudPermission, PartCategoryDto, PartDto } from '../../models/core-api';

const initialAppearance = currentAppearancePresentation();

interface PartsErrorState {
  title: string;
  description: string;
  retryText: string;
}

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    loading: true,
    activeTab: 'categories',
    keyword: '',
    selectedCategoryId: 'all',
    categories: [] as PartCategoryDto[],
    parts: [] as PartDto[],
    nextPartCursor: '',
    loadingMoreParts: false,
    partRequestSequence: 0,
    roles: {} as Partial<Record<string, CrudPermission[]>>,
    workspace: {
      keyword: '',
      selectedCategoryId: 'all',
      selectedCategoryLabel: '全部分类',
      categoryOptions: [{ value: 'all', label: '全部分类' }],
      categoryCards: [],
      partCards: [],
      permissions: {
        canCreateCategory: false,
        canEditCategory: false,
        canCreatePart: false
      }
    } as PartsWorkspaceState,
    errorState: null as PartsErrorState | null
  },

  onShow() {
    syncCustomTabBar(this, '/pages/parts/index');
    syncAppearance(this);
    void this.load();
  },

  async load() {
    this.setData({ loading: true, errorState: null });
    const [categoriesResult, partsResult, bootstrapResult] = await Promise.all([
      coreInventoryApi.listCategories({}),
      coreInventoryApi.listPartsPage({
        ...(this.data.selectedCategoryId === 'all'
          ? {}
          : { categoryId: this.data.selectedCategoryId }),
        ...(this.data.keyword.trim() ? { keyword: this.data.keyword.trim() } : {}),
        limit: 20
      }),
      coreInventoryApi.bootstrap()
    ]);

    if (!categoriesResult.ok) {
      this.setData({
        loading: false,
        errorState: {
          title: '分类加载失败',
          description: categoriesResult.error.message,
          retryText: '重新加载'
        }
      });
      return;
    }
    if (!partsResult.ok) {
      this.setData({
        loading: false,
        errorState: {
          title: '物料加载失败',
          description: partsResult.error.message,
          retryText: '重新加载'
        }
      });
      return;
    }
    if (!bootstrapResult.ok) {
      this.setData({
        loading: false,
        errorState: {
          title: '账号状态加载失败',
          description: bootstrapResult.error.message,
          retryText: '重新加载'
        }
      });
      return;
    }
    if (bootstrapResult.data.state !== 'ready') {
      void wx.redirectTo({ url: '/pages/access/index' });
      return;
    }

    this.setData({
      loading: false,
      categories: categoriesResult.data,
      parts: partsResult.data.items,
      nextPartCursor: partsResult.data.nextCursor ?? '',
      roles: bootstrapResult.data.roles,
      loadingMoreParts: false
    });
    this.refreshWorkspace();
  },

  refreshWorkspace() {
    const workspace = createPartsWorkspaceState({
      categories: this.data.categories,
      parts: this.data.parts,
      keyword: this.data.keyword,
      selectedCategoryId: this.data.selectedCategoryId,
      roles: this.data.roles
    });
    this.setData({ workspace });
  },

  onTabChange(event: WechatMiniprogram.CustomEvent<{ value: string | number }>) {
    this.setData({
      activeTab: String(event.detail.value) === 'parts' ? 'parts' : 'categories'
    });
  },

  onKeywordInput(event: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.setData({ keyword: event.detail.value });
    void this.loadParts(true);
  },

  onSelectCategory(event: WechatMiniprogram.CustomEvent<{ value: string }>) {
    const selectedCategoryId = event.detail.value;
    this.setData({ selectedCategoryId });
    void this.loadParts(true);
  },

  onCategoryTap(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const selectedCategoryId = String(event.currentTarget.dataset.categoryId ?? 'all');
    this.setData({ selectedCategoryId, activeTab: 'parts' });
    void this.loadParts(true);
  },

  async loadParts(reset: boolean) {
    if (!reset && (!this.data.nextPartCursor || this.data.loadingMoreParts)) return;
    const requestSequence = this.data.partRequestSequence + 1;
    this.setData({ partRequestSequence: requestSequence, loadingMoreParts: true });
    const result = await coreInventoryApi.listPartsPage({
      ...(this.data.selectedCategoryId === 'all'
        ? {}
        : { categoryId: this.data.selectedCategoryId }),
      ...(this.data.keyword.trim() ? { keyword: this.data.keyword.trim() } : {}),
      ...(!reset && this.data.nextPartCursor ? { cursor: this.data.nextPartCursor } : {}),
      limit: 20
    });
    if (requestSequence !== this.data.partRequestSequence) return;
    if (!result.ok) {
      this.setData({ loadingMoreParts: false });
      void wx.showToast({ title: result.error.message, icon: 'none' });
      return;
    }
    const parts = reset
      ? result.data.items
      : [
          ...this.data.parts,
          ...result.data.items.filter(
            (item) => !this.data.parts.some((existing) => existing.id === item.id)
          )
        ];
    this.setData({
      parts,
      nextPartCursor: result.data.nextCursor ?? '',
      loadingMoreParts: false
    });
    this.refreshWorkspace();
  },

  onLoadMoreParts() {
    void this.loadParts(false);
  },

  onCreatePart() {
    if (!this.data.workspace.permissions.canCreatePart) return;
    void wx.navigateTo({ url: routes.partEditor() });
  },

  onCreateCategory() {
    if (!this.data.workspace.permissions.canCreateCategory) return;
    void wx.navigateTo({ url: routes.partCategoryEditor() });
  },

  onCreateSubcategory() {
    if (
      !this.data.workspace.permissions.canCreateCategory ||
      this.data.selectedCategoryId === 'all'
    ) {
      return;
    }
    void wx.navigateTo({
      url: routes.partCategoryEditor(undefined, { parentId: this.data.selectedCategoryId })
    });
  },

  onCategoryAction(event: WechatMiniprogram.CustomEvent<{ id: string }>) {
    const categoryId = String(event.currentTarget.dataset.categoryId ?? '');
    if (
      !categoryId ||
      event.detail.id !== 'edit' ||
      !this.data.workspace.permissions.canEditCategory
    ) {
      return;
    }
    void wx.navigateTo({ url: routes.partCategoryEditor(categoryId) });
  },

  onPartTap(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const id = String(event.currentTarget.dataset.partId ?? '');
    if (id) void wx.navigateTo({ url: routes.part(id) });
  },

  onPartAction(event: WechatMiniprogram.CustomEvent<{ id: string }>) {
    const partId = String(event.currentTarget.dataset.partId ?? '');
    if (!partId || event.detail.id !== 'open') return;
    void wx.navigateTo({ url: routes.part(partId) });
  },

  onRetry() {
    void this.load();
  }
});
