import type { StockLocationDto } from '../../models/core-api';
import { coreInventoryApi } from '../../services/core-inventory-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import { routes } from '../../utils/routes';
import {
  buildLocationParentOptions,
  buildLocationSavePayload,
  initializeLocationForm,
  validateArchiveReason,
  validateLocationForm,
  type LocationFormState,
  type LocationParentOption
} from './location-form-state';
import {
  applyLocationStockItemsPage,
  beginLocationStockItemsLoad,
  createLocationViewState,
  failLocationStockItemsLoad,
  receiveIntoLocationRoute,
  selectLocationTab,
  type LocationTab,
  type LocationViewState
} from './location-view-model';

const initialAppearance = currentAppearancePresentation();

type LocationPageMode = 'view' | 'new' | 'edit';

interface DetailErrorState {
  title: string;
  description: string;
  retryText: string;
}

interface TextFieldEvent {
  detail: { value: string };
}

interface PickerFieldChangeEvent {
  detail: { value: string; label: string };
}

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    loading: true,
    saving: false,
    archiving: false,
    mode: 'view' as LocationPageMode,
    locationId: '',
    requestedParentId: '',
    view: null as LocationViewState | null,
    originalLocation: null as StockLocationDto | null,
    locations: [] as StockLocationDto[],
    form: initializeLocationForm(null, ''),
    parentOptions: [{ id: '', name: '无父库位' }] as LocationParentOption[],
    nextParentLocationCursor: '',
    loadingMoreParentLocations: false,
    selectedParentName: '无父库位',
    archiveReason: '',
    saveRequestId: '',
    reparentRequestId: '',
    canSave: false,
    canArchive: false,
    errorState: null as DetailErrorState | null
  },

  onLoad(options: Record<string, string | undefined>) {
    const mode: LocationPageMode =
      options.mode === 'new' ? 'new' : options.mode === 'edit' ? 'edit' : 'view';
    this.setData({
      mode,
      locationId: options.id ?? '',
      requestedParentId: options.parentId ?? ''
    });
  },

  onShow() {
    syncAppearance(this);
    void this.load();
  },

  async load() {
    if (this.data.mode === 'new') {
      const bootstrapResult = await coreInventoryApi.bootstrap();
      if (!bootstrapResult.ok) {
        this.setLoadError('账号状态加载失败', bootstrapResult.error.message);
        return;
      }
      if (bootstrapResult.data.state !== 'ready') {
        void wx.redirectTo({ url: '/pages/access/index' });
        return;
      }
      if (!(bootstrapResult.data.roles.stockLocation ?? []).includes('add')) {
        this.setLoadError('无法新建库位', '当前账号没有新建库位的权限');
        return;
      }
      this.setData({ canSave: true, canArchive: false });
      await this.loadEditor(null);
      return;
    }

    const locationId = this.data.locationId;
    if (!locationId) {
      this.setData({
        loading: false,
        view: null,
        errorState: {
          title: '库位不存在',
          description: '页面参数不完整，请返回库存页后重试',
          retryText: '返回库存'
        }
      });
      return;
    }

    if (this.data.mode === 'edit') {
      this.setData({ loading: true, errorState: null });
      const detailResult = await coreInventoryApi.getLocation({ id: locationId });
      if (!detailResult.ok) {
        this.setLoadError('库位加载失败', detailResult.error.message);
        return;
      }
      if (!detailResult.data.allowedActions.includes('change')) {
        this.setLoadError('无法编辑库位', '当前账号没有编辑此库位的权限');
        return;
      }
      this.setData({
        canSave: true,
        canArchive: detailResult.data.allowedActions.includes('delete')
      });
      await this.loadEditor(detailResult.data.location);
      return;
    }

    this.setData({ loading: true, errorState: null });
    const [result, bootstrapResult] = await Promise.all([
      coreInventoryApi.getLocation({ id: locationId }),
      coreInventoryApi.bootstrap()
    ]);
    if (!result.ok) {
      this.setLoadError('库位加载失败', result.error.message);
      return;
    }
    if (!bootstrapResult.ok) {
      this.setLoadError('账号状态加载失败', bootstrapResult.error.message);
      return;
    }
    if (bootstrapResult.data.state !== 'ready') {
      void wx.redirectTo({ url: '/pages/access/index' });
      return;
    }

    this.setData({
      loading: false,
      view: createLocationViewState(result.data, {
        canReceiveStock: (bootstrapResult.data.roles.stockItem ?? []).includes('add')
      })
    });
    void wx.setNavigationBarTitle({ title: result.data.location.name });
  },

  async loadEditor(original: StockLocationDto | null) {
    this.setData({ loading: true, errorState: null });
    const result = await coreInventoryApi.listLocationsPage({ includeAll: true, limit: 50 });
    if (!result.ok) {
      this.setLoadError('库位列表加载失败', result.error.message);
      return;
    }
    const form = initializeLocationForm(original, this.data.requestedParentId);
    let locations = result.data.items;
    if (form.parentId && !locations.some((location) => location.id === form.parentId)) {
      const parentResult = await coreInventoryApi.getLocation({ id: form.parentId });
      if (parentResult.ok) locations = [...locations, parentResult.data.location];
    }
    const parentOptions = buildLocationParentOptions(locations, original?.id);
    const selectedParent = parentOptions.find((item) => item.id === form.parentId);
    this.setData({
      loading: false,
      originalLocation: original,
      locations,
      form,
      parentOptions,
      nextParentLocationCursor: result.data.nextCursor ?? '',
      loadingMoreParentLocations: false,
      selectedParentName: selectedParent?.name ?? '无父库位',
      archiveReason: ''
    });
    void wx.setNavigationBarTitle({ title: original ? '编辑库位' : '新建库位' });
  },

  setLoadError(title: string, description: string) {
    this.setData({
      loading: false,
      view: null,
      errorState: { title, description, retryText: '重新加载' }
    });
  },

  onRetry() {
    void this.load();
  },

  onTabChange(event: WechatMiniprogram.CustomEvent<{ value: string | number }>) {
    const view = this.data.view;
    if (!view) return;
    this.setData({ view: selectLocationTab(view, String(event.detail.value) as LocationTab) });
  },

  onSelectAncestor(event: WechatMiniprogram.CustomEvent<{ id: string }>) {
    if (event.detail.id === this.data.locationId) return;
    void wx.navigateTo({ url: routes.stockLocation(event.detail.id) });
  },

  onChildTap(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const id = String(event.currentTarget.dataset.childId ?? '');
    if (id) void wx.navigateTo({ url: routes.stockLocation(id) });
  },

  onStockTap(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const id = String(event.currentTarget.dataset.stockItemId ?? '');
    if (id && !this.data.view?.header.archived) {
      void wx.navigateTo({ url: routes.stockItem(id) });
    }
  },

  async onLoadMoreStockItems() {
    const view = this.data.view;
    if (!view || view.stockItemsPage.loading || !view.stockItemsPage.hasMore) return;
    this.setData({ view: beginLocationStockItemsLoad(view) });
    const result = await coreInventoryApi.listStockItemsPage({
      locationId: this.data.locationId,
      cursor: view.stockItemsPage.nextCursor,
      limit: 20
    });
    const latestView = this.data.view;
    if (!latestView) return;
    this.setData({
      view: result.ok
        ? applyLocationStockItemsPage(latestView, result.data.items, result.data.nextCursor ?? '')
        : failLocationStockItemsLoad(latestView, result.error.message)
    });
  },

  onEdit() {
    if (!this.data.view?.canEdit) return;
    void wx.navigateTo({ url: routes.stockLocationEditor(this.data.locationId) });
  },

  onCreateChild() {
    if (!this.data.view?.canCreateChild) return;
    void wx.navigateTo({
      url: routes.stockLocationEditor(undefined, { parentId: this.data.locationId })
    });
  },

  onReceive() {
    if (!this.data.view?.canReceive) return;
    void wx.navigateTo({ url: receiveIntoLocationRoute(this.data.locationId) });
  },

  setName(event: TextFieldEvent) {
    this.setData({ form: { ...this.data.form, name: event.detail.value } });
  },

  setDescription(event: TextFieldEvent) {
    this.setData({ form: { ...this.data.form, description: event.detail.value } });
  },

  onParentChange(event: PickerFieldChangeEvent) {
    const parent = this.data.parentOptions.find((item) => item.id === event.detail.value);
    this.setData({
      selectedParentName: parent?.name ?? '无父库位',
      form: { ...this.data.form, parentId: parent?.id ?? '' }
    });
  },

  async onLoadMoreParentLocations() {
    if (!this.data.nextParentLocationCursor || this.data.loadingMoreParentLocations) return;
    this.setData({ loadingMoreParentLocations: true });
    const result = await coreInventoryApi.listLocationsPage({
      includeAll: true,
      cursor: this.data.nextParentLocationCursor,
      limit: 50
    });
    if (!result.ok) {
      this.setData({ loadingMoreParentLocations: false });
      await wx.showToast({ title: result.error.message, icon: 'none' });
      return;
    }
    const existingIds = new Set(this.data.locations.map((location) => location.id));
    const locations = [
      ...this.data.locations,
      ...result.data.items.filter((location) => !existingIds.has(location.id))
    ];
    const parentOptions = buildLocationParentOptions(locations, this.data.form.id);
    const selectedParent = parentOptions.find((item) => item.id === this.data.form.parentId);
    this.setData({
      locations,
      parentOptions,
      selectedParentName: selectedParent?.name ?? this.data.selectedParentName,
      nextParentLocationCursor: result.data.nextCursor ?? '',
      loadingMoreParentLocations: false
    });
  },

  onExternalChange(event: WechatMiniprogram.CustomEvent<{ value: boolean }>) {
    this.setData({ form: { ...this.data.form, isExternal: event.detail.value } });
  },

  onStructuralChange(event: WechatMiniprogram.CustomEvent<{ value: boolean }>) {
    this.setData({ form: { ...this.data.form, isStructural: event.detail.value } });
  },

  setArchiveReason(event: TextFieldEvent) {
    this.setData({ archiveReason: event.detail.value });
  },

  async onSubmit() {
    if (this.data.saving || !this.data.canSave) return;
    const validation = validateLocationForm(this.data.form, this.data.locations);
    if (!validation.ok) {
      void wx.showToast({ title: validation.error, icon: 'none' });
      return;
    }

    this.setData({ saving: true });
    try {
      await this.save();
    } finally {
      this.setData({ saving: false });
    }
  },

  async save() {
    const original = this.data.originalLocation;
    const form = this.data.form as LocationFormState;
    const result = await coreInventoryApi.saveLocation({
      ...(this.data.saveRequestId ? { requestId: this.data.saveRequestId } : {}),
      payload: buildLocationSavePayload(form, original)
    });
    if (!result.ok) {
      this.setData({ saveRequestId: result.requestId });
      void wx.showToast({ title: result.error.message, icon: 'none' });
      return;
    }
    this.setData({ saveRequestId: '' });

    if (original && (original.parentId ?? '') !== form.parentId) {
      const moved = await coreInventoryApi.reparentLocation({
        ...(this.data.reparentRequestId ? { requestId: this.data.reparentRequestId } : {}),
        payload: {
          id: original.id,
          ...(form.parentId ? { parentId: form.parentId } : {}),
          expectedVersion: result.data.version
        }
      });
      if (!moved.ok) {
        this.setData({ reparentRequestId: moved.requestId });
        void wx.showToast({ title: moved.error.message, icon: 'none' });
        await this.loadEditor(result.data);
        return;
      }
      this.setData({ reparentRequestId: '' });
    }

    await wx.redirectTo({ url: routes.stockLocation(result.data.id) });
  },

  onArchiveTap() {
    if (!this.data.canArchive || !this.data.originalLocation) return;
    const validation = validateArchiveReason(this.data.archiveReason);
    if (!validation.ok) {
      void wx.showToast({ title: validation.error, icon: 'none' });
      return;
    }
    wx.showModal({
      title: '归档库位',
      content:
        '将归档“' +
        this.data.originalLocation.name +
        '”。有活动库存或子库位时，服务端会拒绝本次操作。',
      confirmText: '确认归档',
      cancelText: '取消',
      success: (result) => {
        if (result.confirm) void this.archive(validation.reason);
      }
    });
  },

  async archive(reason: string) {
    const original = this.data.originalLocation;
    if (!original || this.data.archiving) return;
    this.setData({ archiving: true });
    const result = await coreInventoryApi.archiveLocation({
      payload: { id: original.id, expectedVersion: original.version, reason }
    });
    this.setData({ archiving: false });
    if (!result.ok) {
      void wx.showToast({ title: result.error.message, icon: 'none' });
      return;
    }
    void wx.switchTab({ url: '/pages/stock/index' });
  }
});
