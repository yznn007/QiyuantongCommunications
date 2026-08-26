import type { PartCategoryDto, PartDto } from '../../models/core-api';
import { coreInventoryApi } from '../../services/core-inventory-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import { routes } from '../../utils/routes';
import {
  buildPartSavePayload,
  initializePartForm,
  trackingModeHint,
  type PartFormState,
  type TextFieldEvent
} from './part-form-state';

const initialAppearance = currentAppearancePresentation();

const TRACKING_MODES = [
  { value: 'none', label: '不追踪' },
  { value: 'batch', label: '批次追踪' },
  { value: 'serial', label: '序列号追踪' }
] as const;

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    loading: true,
    saving: false,
    partId: '',
    form: initializePartForm(null),
    editingPart: null as PartDto | null,
    categories: [] as PartCategoryDto[],
    categoryIndex: 0,
    trackingModes: TRACKING_MODES,
    trackingIndex: 0,
    trackingHint: trackingModeHint('none'),
    archiveReason: ''
  },

  onLoad(options: Record<string, string | undefined>) {
    this.setData({ partId: options.id ?? '' });
  },

  onShow() {
    syncAppearance(this);
    void this.load();
  },

  async load() {
    this.setData({ loading: true });
    const categoriesResult = await coreInventoryApi.listCategories({});
    if (!categoriesResult.ok) {
      this.setData({ loading: false });
      void wx.showToast({ title: categoriesResult.error.message, icon: 'none' });
      return;
    }

    const partId = this.data.partId;
    if (!partId) {
      this.setData({
        loading: false,
        form: initializePartForm(null),
        editingPart: null,
        categories: categoriesResult.data
      });
      return;
    }

    const partResult = await coreInventoryApi.getPart({ id: partId });
    if (!partResult.ok) {
      this.setData({ loading: false });
      void wx.showToast({ title: partResult.error.message, icon: 'none' });
      return;
    }

    const editingPart = partResult.data.part;
    const form = initializePartForm(editingPart);
    const categoryIndex = Math.max(
      0,
      categoriesResult.data.findIndex((item) => item.id === form.categoryId)
    );
    const trackingIndex = TRACKING_MODES.findIndex((item) => item.value === form.trackingMode);
    this.setData({
      loading: false,
      form,
      editingPart,
      categories: categoriesResult.data,
      categoryIndex,
      trackingIndex: trackingIndex < 0 ? 0 : trackingIndex,
      trackingHint: trackingModeHint(form.trackingMode)
    });
  },

  setField(event: TextFieldEvent) {
    const field = (event.currentTarget.dataset.field ?? '') as keyof PartFormState;
    this.setData({
      form: { ...this.data.form, [field]: event.detail.value }
    });
  },

  onCategoryChange(event: WechatMiniprogram.PickerChange) {
    const value = event.detail.value;
    const index = Number(Array.isArray(value) ? value[0] : value);
    const category = this.data.categories[index];
    this.setData({
      categoryIndex: index,
      form: { ...this.data.form, categoryId: category?.id ?? '' }
    });
  },

  onTrackingChange(event: WechatMiniprogram.PickerChange) {
    const value = event.detail.value;
    const index = Number(Array.isArray(value) ? value[0] : value);
    const mode = TRACKING_MODES[index]?.value;
    if (mode) {
      this.setData({
        trackingIndex: index,
        form: { ...this.data.form, trackingMode: mode },
        trackingHint: trackingModeHint(mode)
      });
    }
  },

  setArchiveReason(event: TextFieldEvent) {
    this.setData({ archiveReason: event.detail.value });
  },

  async onSubmit() {
    if (this.data.saving) return;
    const result = buildPartSavePayload(this.data.form, this.data.editingPart);
    if (!result.ok) {
      const message = Object.values(result.errors)[0] ?? '表单填写无效';
      void wx.showToast({ title: message, icon: 'none' });
      return;
    }

    this.setData({ saving: true });
    const saveResult = await coreInventoryApi.savePart({ payload: result.payload });
    this.setData({ saving: false });
    if (!saveResult.ok) {
      void wx.showToast({ title: saveResult.error.message, icon: 'none' });
      return;
    }
    await wx.redirectTo({ url: routes.part(saveResult.data.id) });
  },

  onArchiveTap() {
    const editingPart = this.data.editingPart;
    if (!editingPart) return;
    wx.showModal({
      title: '归档物料',
      content: '将归档“' + editingPart.name + '”。归档不是删除，可在需要时恢复。',
      confirmText: '确认归档',
      cancelText: '取消',
      success: (result) => {
        if (result.confirm) void this.archive();
      }
    });
  },

  async archive() {
    const editingPart = this.data.editingPart;
    if (!editingPart || !this.data.archiveReason.trim()) {
      void wx.showToast({ title: '请先填写归档原因', icon: 'none' });
      return;
    }
    const result = await coreInventoryApi.archivePart({
      payload: {
        id: editingPart.id,
        expectedVersion: editingPart.version,
        reason: this.data.archiveReason.trim()
      }
    });
    if (!result.ok) {
      void wx.showToast({ title: result.error.message, icon: 'none' });
      return;
    }
    void wx.switchTab({ url: '/pages/parts/index' });
  }
});
