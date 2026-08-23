import type { Item, ItemDetail, ItemInstance, StockMovement } from '../../models/api';
import { callApi, showApiError } from '../../services/cloud-api';
import { formatDateTime } from '../../utils/format';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import { createRequestId } from '../../utils/request-id';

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
    quantityDraft: 0,
    quantityInputFocused: false,
    quantitySubmitting: false,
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
      selectedQrLabel: result.data.item.name,
      quantityDraft: result.data.item.quantity,
      quantityInputFocused: false,
      quantitySubmitting: false
    });
  },

  edit() {
    void wx.navigateTo({ url: `/pages/item-form/index?id=${this.data.id}` });
  },
  onQuantityFocus() {
    this.setData({ quantityInputFocused: true });
  },
  onQuantityChange(event: WechatMiniprogram.CustomEvent<{ value: number | string }>) {
    const quantityDraft = Number(event.detail.value);
    if (!Number.isInteger(quantityDraft) || quantityDraft < 0) return;
    this.setData({ quantityDraft });
    if (!this.data.quantityInputFocused) void this.submitQuantity(quantityDraft);
  },
  onQuantityBlur(event: WechatMiniprogram.CustomEvent<{ value: number | string }>) {
    const quantityDraft = Number(event.detail.value);
    this.setData({ quantityInputFocused: false });
    void this.submitQuantity(quantityDraft);
  },
  async submitQuantity(targetQuantity: number) {
    const detail = this.data.detail;
    const item = detail?.item;
    if (
      !detail ||
      !item ||
      item.trackingMode !== 'quantity' ||
      !item.enabled ||
      this.data.quantitySubmitting
    ) {
      return;
    }
    if (!Number.isInteger(targetQuantity) || targetQuantity < 0) {
      this.setData({ quantityDraft: item.quantity });
      void wx.showToast({ title: '数量必须是非负整数', icon: 'none' });
      return;
    }
    const delta = targetQuantity - item.quantity;
    if (delta === 0) return;

    this.setData({ quantitySubmitting: true });
    const result = await callApi<
      {
        itemId: string;
        type: 'inbound' | 'outbound';
        quantity: number;
        expectedVersion: number;
      },
      { item: Item; movement: StockMovement }
    >(
      'stock.quantity',
      {
        itemId: item.id,
        type: delta > 0 ? 'inbound' : 'outbound',
        quantity: Math.abs(delta),
        expectedVersion: item.version
      },
      createRequestId()
    );
    this.setData({ quantitySubmitting: false });
    if (!result.ok) {
      this.setData({ quantityDraft: item.quantity });
      showApiError(result.error);
      return;
    }
    const nextItem = { ...item, ...result.data.item };
    const movement = result.data.movement;
    const nextMovement: DisplayMovement = {
      ...movement,
      typeLabel: movement.type === 'inbound' ? '入库' : '出库',
      timeLabel: formatDateTime(movement.occurredAt)
    };
    this.setData({
      'detail.item': nextItem,
      quantityDraft: nextItem.quantity,
      movements: [nextMovement, ...this.data.movements]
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
