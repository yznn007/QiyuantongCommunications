import type { PartCategoryDto } from '../../models/core-api';
import { coreInventoryApi } from '../../services/core-inventory-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import {
  buildArchiveConfirmation,
  initializeCategoryForm,
  validateArchiveReason,
  validateCategoryParent
} from './category-form-state';

interface TextFieldEvent {
  detail: {
    value: string;
  };
}

const initialAppearance = currentAppearancePresentation();

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    loading: true,
    saving: false,
    categoryId: '',
    requestedParentId: '',
    form: initializeCategoryForm(null, ''),
    categories: [] as PartCategoryDto[],
    parentOptions: [{ id: '', name: '无父分类' }],
    parentIndex: 0,
    archiveReason: ''
  },

  onLoad(options: Record<string, string | undefined>) {
    this.setData({
      categoryId: options.id ?? '',
      requestedParentId: options.parentId ?? ''
    });
  },

  onShow() {
    syncAppearance(this);
    void this.load();
  },

  async load() {
    this.setData({ loading: true });
    const result = await coreInventoryApi.listCategories({ includeArchived: true });
    if (!result.ok) {
      this.setData({ loading: false });
      void wx.showToast({ title: result.error.message, icon: 'none' });
      return;
    }

    const categories = result.data;
    const current = this.data.categoryId
      ? (categories.find((item) => item.id === this.data.categoryId) ?? null)
      : null;
    const form = initializeCategoryForm(current, this.data.requestedParentId);
    const parentOptions = [
      { id: '', name: '无父分类' },
      ...categories.filter((item) => item.id !== form.id)
    ];
    const parentIndex = Math.max(
      0,
      parentOptions.findIndex((item) => item.id === form.parentId)
    );
    this.setData({
      loading: false,
      categories,
      form,
      parentOptions,
      parentIndex
    });
  },

  setName(event: TextFieldEvent) {
    this.setData({ form: { ...this.data.form, name: event.detail.value } });
  },

  setDescription(event: TextFieldEvent) {
    this.setData({ form: { ...this.data.form, description: event.detail.value } });
  },

  onParentChange(event: WechatMiniprogram.PickerChange) {
    const value = event.detail.value;
    const index = Number(Array.isArray(value) ? value[0] : value);
    const parent = this.data.parentOptions[index];
    this.setData({
      parentIndex: index,
      form: { ...this.data.form, parentId: parent?.id ?? '' }
    });
  },

  setArchiveReason(event: TextFieldEvent) {
    this.setData({ archiveReason: event.detail.value });
  },

  async onSubmit() {
    if (this.data.saving || !this.data.form.name.trim()) {
      void wx.showToast({ title: '请填写分类名称', icon: 'none' });
      return;
    }
    const parentError = validateCategoryParent(this.data.form, this.data.categories);
    if (parentError) {
      void wx.showToast({ title: parentError, icon: 'none' });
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
    const form = this.data.form;
    const editing = Boolean(form.id);
    const original = this.data.categories.find((item) => item.id === form.id);
    const parentChanged = editing && (original?.parentId ?? '') !== form.parentId;

    if (!editing) {
      const result = await coreInventoryApi.saveCategory({
        payload: {
          name: form.name.trim(),
          ...(form.description.trim() ? { description: form.description.trim() } : {}),
          ...(form.parentId ? { parentId: form.parentId } : {})
        }
      });
      if (!result.ok) {
        void wx.showToast({ title: result.error.message, icon: 'none' });
        return;
      }
      await wx.navigateBack({});
      return;
    }

    if (!original) return;
    const saveResult = await coreInventoryApi.saveCategory({
      payload: {
        id: form.id,
        name: form.name.trim(),
        ...(form.description.trim() ? { description: form.description.trim() } : {}),
        ...(!parentChanged && form.parentId ? { parentId: form.parentId } : {}),
        expectedVersion: original.version
      }
    });
    if (!saveResult.ok) {
      void wx.showToast({ title: saveResult.error.message, icon: 'none' });
      return;
    }

    if (parentChanged) {
      const reparentResult = await coreInventoryApi.reparentCategory({
        payload: {
          id: form.id,
          ...(form.parentId ? { parentId: form.parentId } : {}),
          expectedVersion: saveResult.data.version
        }
      });
      if (!reparentResult.ok) {
        void wx.showToast({ title: reparentResult.error.message, icon: 'none' });
        return;
      }
    }
    await wx.navigateBack({});
  },

  onArchiveTap() {
    const form = this.data.form;
    if (!form.id) return;
    const confirmation = buildArchiveConfirmation(form.name);
    wx.showModal({
      title: confirmation.title,
      content: confirmation.message,
      confirmText: confirmation.confirmText,
      cancelText: '取消',
      success: (result) => {
        if (result.confirm) void this.archive();
      }
    });
  },

  async archive() {
    const validation = validateArchiveReason(this.data.archiveReason);
    if (!validation.ok) {
      void wx.showToast({ title: validation.error, icon: 'none' });
      return;
    }
    const original = this.data.categories.find((item) => item.id === this.data.form.id);
    if (!original) return;

    const result = await coreInventoryApi.archiveCategory({
      payload: {
        id: original.id,
        expectedVersion: original.version,
        reason: validation.reason
      }
    });
    if (!result.ok) {
      void wx.showToast({ title: result.error.message, icon: 'none' });
      return;
    }
    void wx.navigateBack();
  }
});
