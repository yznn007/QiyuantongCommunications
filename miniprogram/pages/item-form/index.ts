import type { Category, Item, ItemDetail, TrackingMode } from '../../models/api';
import { callApi, showApiError } from '../../services/cloud-api';
import { chooseAndUploadImages, removeCloudFiles } from '../../services/image-service';
import { scanInventoryCode } from '../../utils/scan';
import { buildItemCategorySelection, type ItemCategoryOption } from '../categories/workbench-state';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import {
  DEFAULT_ITEM_ICON_GROUP_VALUE,
  DEFAULT_ITEM_ICON_NAME,
  ITEM_ICON_GROUPS,
  ITEM_ICON_OPTIONS
} from '../../config/item-icons';
import { itemIconWasPersisted } from './save-result';

const initialAppearance = currentAppearancePresentation();

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    id: '',
    name: '',
    iconName: DEFAULT_ITEM_ICON_NAME,
    itemIconGroups: ITEM_ICON_GROUPS,
    activeIconGroup: DEFAULT_ITEM_ICON_GROUP_VALUE,
    iconPickerVisible: false,
    categoryId: '',
    categoryIndex: 0,
    categories: [] as ItemCategoryOption[],
    allCategories: [] as Category[],
    requestedCategoryId: '',
    trackingMode: 'quantity' as TrackingMode,
    unit: '件',
    barcode: '',
    note: '',
    imageFileIds: [] as string[],
    originalFileIds: [] as string[],
    pendingFileIds: [] as string[],
    expectedVersion: undefined as number | undefined,
    saving: false,
    saved: false
  },

  async onLoad(options: Record<string, string | undefined>) {
    this.setData({
      ...(options.barcode ? { barcode: decodeURIComponent(options.barcode) } : {}),
      requestedCategoryId: options.categoryId ? decodeURIComponent(options.categoryId) : ''
    });
    await this.loadCategories(Boolean(options.id));
    if (options.id) await this.loadItem(options.id);
  },

  onShow() {
    syncAppearance(this);
  },

  async onUnload() {
    if (!this.data.saved) await removeCloudFiles(this.data.pendingFileIds);
  },

  async loadItem(id: string) {
    const result = await callApi<{ id: string }, ItemDetail>('items.get', { id });
    if (!result.ok) {
      showApiError(result.error);
      return;
    }
    const item = result.data.item;
    const selection = buildItemCategorySelection(
      this.data.allCategories,
      this.data.requestedCategoryId,
      item.categoryId
    );
    this.setData({
      id: item.id,
      name: item.name,
      iconName: item.iconName || DEFAULT_ITEM_ICON_NAME,
      categories: selection.categories,
      categoryId: selection.categoryId,
      categoryIndex: selection.categoryIndex,
      trackingMode: item.trackingMode,
      unit: item.unit,
      barcode: item.barcode ?? '',
      note: item.note,
      imageFileIds: item.imageFileIds,
      originalFileIds: item.imageFileIds,
      expectedVersion: item.version
    });
  },

  async loadCategories(includeDisabled = false) {
    const result = await callApi<{ includeDisabled: boolean }, Category[]>('categories.list', {
      includeDisabled
    });
    if (!result.ok) {
      showApiError(result.error);
      return;
    }
    const selection = buildItemCategorySelection(
      result.data,
      this.data.requestedCategoryId,
      this.data.id ? this.data.categoryId : ''
    );
    this.setData({
      allCategories: result.data,
      categories: selection.categories,
      categoryId: selection.categoryId,
      categoryIndex: selection.categoryIndex
    });
  },

  goCategories() {
    void wx.switchTab({ url: '/pages/categories/index' });
  },

  setField(event: WechatMiniprogram.Input) {
    this.setData({ [String(event.currentTarget.dataset.field)]: event.detail.value });
  },
  openIconPicker() {
    const selectedGroup = ITEM_ICON_GROUPS.find((group) =>
      group.icons.some((icon) => icon.name === this.data.iconName)
    );
    this.setData({
      activeIconGroup: selectedGroup?.value ?? DEFAULT_ITEM_ICON_GROUP_VALUE,
      iconPickerVisible: true
    });
  },
  onIconPickerVisibleChange(event: WechatMiniprogram.CustomEvent<{ visible: boolean }>) {
    this.setData({ iconPickerVisible: event.detail.visible });
  },
  onIconGroupChange(event: WechatMiniprogram.CustomEvent<{ value: string | number }>) {
    this.setData({ activeIconGroup: String(event.detail.value) });
  },
  selectItemIcon(event: WechatMiniprogram.BaseEvent) {
    const iconName = String(event.currentTarget.dataset.name);
    if (!ITEM_ICON_OPTIONS.some((option) => option.name === iconName)) return;
    this.setData({ iconName, iconPickerVisible: false });
  },
  onModeChange(event: WechatMiniprogram.CustomEvent<{ value: TrackingMode }>) {
    this.setData({
      trackingMode: event.detail.value,
      unit: event.detail.value === 'serialized' ? '台' : this.data.unit
    });
  },
  onCategoryChange(event: WechatMiniprogram.PickerChange) {
    const categoryIndex = Number(event.detail.value);
    this.setData({
      categoryIndex,
      categoryId: this.data.categories[categoryIndex]?.id ?? ''
    });
  },

  async scanBarcode() {
    const barcode = await scanInventoryCode();
    if (barcode) this.setData({ barcode });
  },
  async addImages() {
    try {
      const uploaded = await chooseAndUploadImages(this.data.imageFileIds.length);
      this.setData({
        imageFileIds: [...this.data.imageFileIds, ...uploaded],
        pendingFileIds: [...this.data.pendingFileIds, ...uploaded]
      });
    } catch {
      void wx.showToast({ title: '图片上传失败', icon: 'none' });
    }
  },
  removeImage(event: WechatMiniprogram.BaseEvent) {
    const index = Number(event.currentTarget.dataset.index);
    const id = this.data.imageFileIds[index];
    const imageFileIds = this.data.imageFileIds.filter((_, current) => current !== index);
    this.setData({ imageFileIds });
    if (id && this.data.pendingFileIds.includes(id)) {
      void removeCloudFiles([id]);
      this.setData({ pendingFileIds: this.data.pendingFileIds.filter((fileId) => fileId !== id) });
    }
  },

  async save() {
    if (!this.data.name.trim() || !this.data.categoryId || !this.data.unit.trim()) {
      void wx.showToast({ title: '请填写名称、分类和单位', icon: 'none' });
      return;
    }
    this.setData({ saving: true });
    const result = await callApi<Record<string, unknown>, Item>('items.save', {
      id: this.data.id || undefined,
      name: this.data.name,
      iconName: this.data.iconName,
      categoryId: this.data.categoryId,
      trackingMode: this.data.trackingMode,
      unit: this.data.unit,
      barcode: this.data.barcode,
      note: this.data.note,
      imageFileIds: this.data.imageFileIds,
      expectedVersion: this.data.expectedVersion
    });
    this.setData({ saving: false });
    if (!result.ok) {
      showApiError(result.error);
      return;
    }
    const obsoleteFileIds = this.data.originalFileIds.filter(
      (fileId) => !this.data.imageFileIds.includes(fileId)
    );
    if (!itemIconWasPersisted(this.data.iconName, result.data)) {
      this.setData({
        id: result.data.id,
        expectedVersion: result.data.version,
        originalFileIds: this.data.imageFileIds,
        pendingFileIds: []
      });
      void removeCloudFiles(obsoleteFileIds);
      await wx.showModal({
        title: '图标未保存',
        content:
          '云端 inventory-api 版本过旧，其他档案内容已经保存，但所选图标没有保存。请重新构建并部署云函数后再次保存。',
        showCancel: false,
        confirmText: '知道了'
      });
      return;
    }
    this.setData({
      saved: true,
      originalFileIds: this.data.imageFileIds,
      pendingFileIds: []
    });
    void removeCloudFiles(obsoleteFileIds);
    void wx.showToast({ title: '物品档案已保存', icon: 'success' });
    setTimeout(() => {
      void wx.redirectTo({ url: `/pages/item-detail/index?id=${result.data.id}` });
    }, 500);
  }
});
