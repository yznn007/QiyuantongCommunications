import { coreInventoryApi } from '../../services/core-inventory-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import { routes } from '../../utils/routes';
import { syncCustomTabBar } from '../../utils/tab-bar';
import { createPartsWorkspaceState, type PartsWorkspaceState } from './parts-view-model';
import type { PartCategoryDto, PartDto } from '../../models/core-api';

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
    keyword: '',
    selectedCategoryId: 'all',
    categories: [] as PartCategoryDto[],
    parts: [] as PartDto[],
    workspace: {
      keyword: '',
      selectedCategoryId: 'all',
      categoryOptions: [{ id: 'all', label: '全部分类' }],
      partCards: []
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
    const [categoriesResult, partsResult] = await Promise.all([
      coreInventoryApi.listCategories({}),
      coreInventoryApi.listParts({})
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

    this.setData({
      loading: false,
      categories: categoriesResult.data,
      parts: partsResult.data
    });
    this.refreshWorkspace();
  },

  refreshWorkspace() {
    const workspace = createPartsWorkspaceState({
      categories: this.data.categories,
      parts: this.data.parts,
      keyword: this.data.keyword,
      selectedCategoryId: this.data.selectedCategoryId
    });
    this.setData({ workspace });
  },

  onKeywordInput(event: WechatMiniprogram.Input) {
    this.setData({ keyword: event.detail.value });
    this.refreshWorkspace();
  },

  onSelectCategory(event: WechatMiniprogram.CustomEvent<{ id: string }>) {
    this.setData({ selectedCategoryId: event.detail.id });
    this.refreshWorkspace();
  },

  onCreatePart() {
    void wx.navigateTo({ url: '/pages/part-editor/index' });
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
