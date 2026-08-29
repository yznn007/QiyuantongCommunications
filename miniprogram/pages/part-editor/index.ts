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

interface PickerFieldChangeEvent {
  detail: { value: string; label: string };
}

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    loading: true,
    saving: false,
    partId: '',
    form: initializePartForm(null),
    editingPart: null as PartDto | null,
    categoryOptions: [{ id: '', name: '未分类' }] as Array<Pick<PartCategoryDto, 'id' | 'name'>>,
    selectedCategoryName: '未分类' as string,
    trackingModes: TRACKING_MODES,
    selectedTrackingName: TRACKING_MODES[0].label as string,
    trackingHint: trackingModeHint('none'),
    archiveReason: '',
    saveRequestId: '',
    canSave: false,
    canArchive: false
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
    const bootstrapResult = await coreInventoryApi.bootstrap();
    if (!bootstrapResult.ok) {
      this.setData({ loading: false });
      void wx.showToast({ title: bootstrapResult.error.message, icon: 'none' });
      return;
    }
    if (bootstrapResult.data.state !== 'ready') {
      void wx.redirectTo({ url: '/pages/access/index' });
      return;
    }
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
        categoryOptions: [{ id: '', name: '未分类' }, ...categoriesResult.data],
        selectedCategoryName: '未分类',
        selectedTrackingName: TRACKING_MODES[0].label,
        canSave: (bootstrapResult.data.roles.part ?? []).includes('add'),
        canArchive: false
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
    const selectedCategory = categoriesResult.data.find((item) => item.id === form.categoryId);
    const selectedTracking = TRACKING_MODES.find((item) => item.value === form.trackingMode);
    this.setData({
      loading: false,
      form,
      editingPart,
      categoryOptions: [{ id: '', name: '未分类' }, ...categoriesResult.data],
      selectedCategoryName: selectedCategory?.name ?? '未分类',
      selectedTrackingName: selectedTracking?.label ?? TRACKING_MODES[0].label,
      trackingHint: trackingModeHint(form.trackingMode),
      canSave: partResult.data.allowedActions.includes('change'),
      canArchive: partResult.data.allowedActions.includes('delete')
    });
  },

  setField(event: TextFieldEvent) {
    const field = (event.currentTarget.dataset.field ?? '') as keyof PartFormState;
    this.setData({
      form: { ...this.data.form, [field]: event.detail.value }
    });
  },

  onCategoryChange(event: PickerFieldChangeEvent) {
    const category = this.data.categoryOptions.find((item) => item.id === event.detail.value);
    this.setData({
      selectedCategoryName: category?.name ?? '未分类',
      form: { ...this.data.form, categoryId: category?.id ?? '' }
    });
  },

  onTrackingChange(event: PickerFieldChangeEvent) {
    const selected = TRACKING_MODES.find((item) => item.value === event.detail.value);
    if (selected) {
      this.setData({
        selectedTrackingName: selected.label,
        form: { ...this.data.form, trackingMode: selected.value },
        trackingHint: trackingModeHint(selected.value)
      });
    }
  },

  setArchiveReason(event: TextFieldEvent) {
    this.setData({ archiveReason: event.detail.value });
  },

  async onSubmit() {
    if (this.data.saving || !this.data.canSave) return;
    const result = buildPartSavePayload(this.data.form, this.data.editingPart);
    if (!result.ok) {
      const message = Object.values(result.errors)[0] ?? '表单填写无效';
      void wx.showToast({ title: message, icon: 'none' });
      return;
    }

    this.setData({ saving: true });
    const saveResult = await coreInventoryApi.savePart({
      ...(this.data.saveRequestId ? { requestId: this.data.saveRequestId } : {}),
      payload: result.payload
    });
    this.setData({ saving: false });
    if (!saveResult.ok) {
      this.setData({ saveRequestId: saveResult.requestId });
      void wx.showToast({ title: saveResult.error.message, icon: 'none' });
      return;
    }
    this.setData({ saveRequestId: '' });
    await wx.redirectTo({ url: routes.part(saveResult.data.id) });
  },

  onArchiveTap() {
    const editingPart = this.data.editingPart;
    if (!editingPart || !this.data.canArchive) return;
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
