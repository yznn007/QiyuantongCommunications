import type { ItemDetail, ItemInstance, MovementType } from '../../models/api';
import { callApi, showApiError } from '../../services/cloud-api';
import { chooseAndUploadImages, removeCloudFiles } from '../../services/image-service';
import { createRequestId } from '../../utils/request-id';
import { scanInventoryCode } from '../../utils/scan';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';

const initialAppearance = currentAppearancePresentation();

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    loading: true,
    itemId: '',
    instanceId: '',
    createDevice: false,
    editDevice: false,
    type: 'inbound' as MovementType,
    detail: null as ItemDetail | null,
    instance: null as ItemInstance | null,
    quantity: '1',
    note: '',
    externalBarcode: '',
    imageFileIds: [] as string[],
    originalFileIds: [] as string[],
    pendingFileIds: [] as string[],
    saving: false,
    saved: false
  },

  async onLoad(options: Record<string, string | undefined>) {
    this.setData({
      itemId: options.itemId ?? '',
      instanceId: options.instanceId ?? '',
      createDevice: options.create === '1',
      editDevice: options.edit === '1',
      type: options.type ? (options.type as MovementType) : 'inbound'
    });
    await this.load();
  },
  onShow() {
    syncAppearance(this);
  },
  async onUnload() {
    if (!this.data.saved) await removeCloudFiles(this.data.pendingFileIds);
  },

  async load() {
    const result = await callApi<{ id: string }, ItemDetail>('items.get', { id: this.data.itemId });
    if (!result.ok) {
      this.setData({ loading: false });
      showApiError(result.error);
      return;
    }
    const instance =
      result.data.instances.find((value) => value.id === this.data.instanceId) ?? null;
    this.setData({
      loading: false,
      detail: result.data,
      instance,
      quantity: this.data.type === 'adjustment' ? String(result.data.item.quantity) : '1',
      ...(this.data.editDevice && instance
        ? {
            externalBarcode: instance.externalBarcode || '',
            note: instance.note,
            imageFileIds: instance.imageFileIds,
            originalFileIds: instance.imageFileIds
          }
        : {})
    });
    const titles = { inbound: '物品入库', outbound: '物品出库', adjustment: '调整库存' } as const;
    void wx.setNavigationBarTitle({
      title: this.data.createDevice
        ? '录入设备'
        : this.data.editDevice
          ? '编辑设备档案'
          : instance
            ? this.data.type === 'inbound'
              ? '设备入库'
              : '设备出库'
            : titles[this.data.type]
    });
  },

  setField(event: WechatMiniprogram.Input) {
    this.setData({ [String(event.currentTarget.dataset.field)]: event.detail.value });
  },
  async scanBarcode() {
    const externalBarcode = await scanInventoryCode();
    if (externalBarcode) this.setData({ externalBarcode });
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
    this.setData({
      imageFileIds: this.data.imageFileIds.filter((_, current) => current !== index)
    });
    if (id && this.data.pendingFileIds.includes(id)) {
      void removeCloudFiles([id]);
      this.setData({ pendingFileIds: this.data.pendingFileIds.filter((value) => value !== id) });
    }
  },

  async submit() {
    const detail = this.data.detail;
    if (!detail) return;
    this.setData({ saving: true });
    const requestId = createRequestId();
    let result;
    if (this.data.editDevice && this.data.instance) {
      result = await callApi<Record<string, unknown>, unknown>('devices.update', {
        id: this.data.instance.id,
        externalBarcode: this.data.externalBarcode,
        imageFileIds: this.data.imageFileIds,
        note: this.data.note,
        expectedVersion: this.data.instance.version
      });
    } else if (this.data.createDevice) {
      result = await callApi<Record<string, unknown>, unknown>(
        'devices.add',
        {
          itemId: this.data.itemId,
          externalBarcode: this.data.externalBarcode,
          imageFileIds: this.data.imageFileIds,
          note: this.data.note
        },
        requestId
      );
    } else if (this.data.instance) {
      result = await callApi<Record<string, unknown>, unknown>(
        'devices.move',
        {
          instanceId: this.data.instance.id,
          type: this.data.type,
          expectedVersion: this.data.instance.version,
          note: this.data.note
        },
        requestId
      );
    } else {
      const quantity = Number(this.data.quantity);
      if (
        !Number.isInteger(quantity) ||
        quantity < 0 ||
        (this.data.type !== 'adjustment' && quantity === 0)
      ) {
        this.setData({ saving: false });
        void wx.showToast({ title: '请输入有效数量', icon: 'none' });
        return;
      }
      if (this.data.type === 'adjustment' && !this.data.note.trim()) {
        this.setData({ saving: false });
        void wx.showToast({ title: '请填写调整原因', icon: 'none' });
        return;
      }
      result = await callApi<Record<string, unknown>, unknown>(
        'stock.quantity',
        {
          itemId: this.data.itemId,
          type: this.data.type,
          quantity,
          expectedVersion: detail.item.version,
          note: this.data.note
        },
        requestId
      );
    }
    this.setData({ saving: false });
    if (!result.ok) {
      showApiError(result.error);
      return;
    }
    this.setData({ saved: true, pendingFileIds: [] });
    if (this.data.editDevice)
      void removeCloudFiles(
        this.data.originalFileIds.filter((id) => !this.data.imageFileIds.includes(id))
      );
    void wx.showToast({
      title: this.data.editDevice
        ? '设备档案已保存'
        : this.data.type === 'outbound'
          ? '出库完成'
          : this.data.type === 'adjustment'
            ? '库存已调整'
            : '入库完成',
      icon: 'success'
    });
    setTimeout(() => wx.navigateBack(), 600);
  }
});
