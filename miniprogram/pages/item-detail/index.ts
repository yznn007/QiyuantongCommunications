import type { ItemDetail, StockMovement } from '../../models/api';
import { callApi, showApiError } from '../../services/cloud-api';
import { formatDateTime } from '../../utils/format';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';

const initialAppearance = currentAppearancePresentation();

type DisplayMovement = StockMovement & { typeLabel: string; timeLabel: string };

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    id: '',
    loading: true,
    detail: null as ItemDetail | null,
    movements: [] as DisplayMovement[],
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
      movements: result.data.movements.map((movement) => ({
        ...movement,
        typeLabel: typeNames[movement.type],
        timeLabel: formatDateTime(movement.occurredAt)
      }))
    });
  },

  edit() {
    void wx.navigateTo({ url: `/pages/item-form/index?id=${this.data.id}` });
  },
  openStock(event: WechatMiniprogram.BaseEvent) {
    const type = String(event.currentTarget.dataset.type);
    if (type !== 'inbound' && type !== 'outbound') return;
    void wx.navigateTo({
      url: `/pages/stock/index?itemId=${this.data.id}&type=${type}`
    });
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
