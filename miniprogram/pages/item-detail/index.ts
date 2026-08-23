import type { ItemDetail, ItemInstance, StockMovement } from '../../models/api';
import { callApi, showApiError } from '../../services/cloud-api';
import { formatDateTime } from '../../utils/format';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';

const initialAppearance = currentAppearancePresentation();

type DisplayInstance = ItemInstance & { statusLabel: string };
type DisplayMovement = StockMovement & { typeLabel: string; timeLabel: string };

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    id: '',
    loading: true,
    detail: null as ItemDetail | null,
    instances: [] as DisplayInstance[],
    movements: [] as DisplayMovement[],
    selectedQr: '',
    selectedQrLabel: '',
    toggling: false
  },

  onLoad(options: Record<string, string | undefined>) {
    if (options.id) {
      this.setData({ id: options.id });
      void this.load();
    }
  },
  onShow() {
    syncAppearance(this);
    if (this.data.id) void this.load();
  },
  onPullDownRefresh() {
    void this.load().finally(() => wx.stopPullDownRefresh());
  },

  async load() {
    this.setData({ loading: true });
    const result = await callApi<{ id: string }, ItemDetail>('items.get', { id: this.data.id });
    if (!result.ok) {
      this.setData({ loading: false });
      showApiError(result.error);
      return;
    }
    const typeNames = { inbound: '入库', outbound: '出库', adjustment: '库存调整' } as const;
    this.setData({
      loading: false,
      detail: result.data,
      instances: result.data.instances.map((instance) => ({
        ...instance,
        statusLabel: instance.status === 'in_stock' ? '在库' : '已出库'
      })),
      movements: result.data.movements.map((movement) => ({
        ...movement,
        typeLabel: typeNames[movement.type],
        timeLabel: formatDateTime(movement.occurredAt)
      })),
      selectedQr: `qyt:v1:item:${result.data.item.id}`,
      selectedQrLabel: result.data.item.name
    });
  },

  edit() {
    void wx.navigateTo({ url: `/pages/item-form/index?id=${this.data.id}` });
  },
  stock(event: WechatMiniprogram.BaseEvent) {
    void wx.navigateTo({
      url: `/pages/stock/index?itemId=${this.data.id}&type=${String(event.currentTarget.dataset.type)}`
    });
  },
  addDevice() {
    void wx.navigateTo({ url: `/pages/stock/index?itemId=${this.data.id}&type=inbound&create=1` });
  },
  moveDevice(event: WechatMiniprogram.BaseEvent) {
    void wx.navigateTo({
      url: `/pages/stock/index?itemId=${this.data.id}&instanceId=${String(event.currentTarget.dataset.id)}&type=${String(event.currentTarget.dataset.type)}`
    });
  },
  editDevice(event: WechatMiniprogram.BaseEvent) {
    void wx.navigateTo({
      url: `/pages/stock/index?itemId=${this.data.id}&instanceId=${String(event.currentTarget.dataset.id)}&edit=1`
    });
  },
  showItemQr() {
    const item = this.data.detail?.item;
    if (item) this.setData({ selectedQr: `qyt:v1:item:${item.id}`, selectedQrLabel: item.name });
  },
  showInstanceQr(event: WechatMiniprogram.BaseEvent) {
    const id = String(event.currentTarget.dataset.id);
    const instance = this.data.instances.find((value) => value.id === id);
    if (instance)
      this.setData({ selectedQr: `qyt:v1:instance:${id}`, selectedQrLabel: instance.internalCode });
  },
  preview(event: WechatMiniprogram.BaseEvent) {
    const current = String(event.currentTarget.dataset.src);
    const urls = this.data.detail?.item.imageFileIds ?? [];
    void wx.previewImage({ current, urls });
  },

  async toggle() {
    const item = this.data.detail?.item;
    if (!item) return;
    const modal = await wx.showModal({
      title: item.enabled ? '停用物品？' : '重新启用物品？',
      content: item.enabled
        ? '历史库存与流水会保留，默认列表中将隐藏此物品。'
        : '启用后可继续出入库。',
      confirmText: item.enabled ? '停用' : '启用'
    });
    if (!modal.confirm) return;
    this.setData({ toggling: true });
    const result = await callApi<
      { id: string; enabled: boolean; expectedVersion: number },
      unknown
    >('items.toggle', { id: item.id, enabled: !item.enabled, expectedVersion: item.version });
    this.setData({ toggling: false });
    if (!result.ok) showApiError(result.error);
    else void this.load();
  }
});
