import type { ItemDetail, MovementType } from '../../models/api';
import { callApi, showApiError } from '../../services/cloud-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import { createRequestId } from '../../utils/request-id';

const initialAppearance = currentAppearancePresentation();

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    loading: true,
    itemId: '',
    type: 'inbound' as MovementType,
    detail: null as ItemDetail | null,
    quantity: '1',
    note: '',
    saving: false
  },

  async onLoad(options: Record<string, string | undefined>) {
    this.setData({
      itemId: options.itemId ?? '',
      type: options.type ? (options.type as MovementType) : 'inbound'
    });
    await this.load();
  },
  onShow() {
    syncAppearance(this);
  },

  async load() {
    const result = await callApi<{ id: string }, ItemDetail>('items.get', { id: this.data.itemId });
    if (!result.ok) {
      this.setData({ loading: false });
      showApiError(result.error);
      return;
    }
    this.setData({
      loading: false,
      detail: result.data,
      quantity: this.data.type === 'adjustment' ? String(result.data.item.quantity) : '1'
    });
    const titles = { inbound: '物品入库', outbound: '物品出库', adjustment: '调整库存' } as const;
    void wx.setNavigationBarTitle({ title: titles[this.data.type] });
  },

  setField(event: WechatMiniprogram.Input) {
    this.setData({ [String(event.currentTarget.dataset.field)]: event.detail.value });
  },

  async submit() {
    const detail = this.data.detail;
    if (!detail) return;
    const quantity = Number(this.data.quantity);
    if (
      !Number.isInteger(quantity) ||
      quantity < 0 ||
      (this.data.type !== 'adjustment' && quantity === 0)
    ) {
      void wx.showToast({ title: '请输入有效数量', icon: 'none' });
      return;
    }
    if (this.data.type === 'adjustment' && !this.data.note.trim()) {
      void wx.showToast({ title: '请填写调整原因', icon: 'none' });
      return;
    }

    this.setData({ saving: true });
    const result = await callApi<Record<string, unknown>, unknown>(
      'stock.quantity',
      {
        itemId: this.data.itemId,
        type: this.data.type,
        quantity,
        expectedVersion: detail.item.version,
        note: this.data.note
      },
      createRequestId()
    );
    this.setData({ saving: false });
    if (!result.ok) {
      showApiError(result.error);
      return;
    }
    void wx.showToast({
      title:
        this.data.type === 'outbound'
          ? '出库完成'
          : this.data.type === 'adjustment'
            ? '库存已调整'
            : '入库完成',
      icon: 'success'
    });
    setTimeout(() => wx.navigateBack(), 600);
  }
});
