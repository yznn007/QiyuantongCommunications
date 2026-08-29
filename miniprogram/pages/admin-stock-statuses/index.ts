import type { StockStatusDto } from '../../models/core-api';
import { coreInventoryApi } from '../../services/core-inventory-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import {
  buildStatusSavePayload,
  createStatusesViewState,
  initializeStatusForm,
  type StatusFormState,
  type StatusesViewState
} from './statuses-view-model';

const initialAppearance = currentAppearancePresentation();

interface TextInputEvent {
  currentTarget: { dataset: { field?: string } };
  detail: { value: string };
}

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    loading: true,
    saving: false,
    errorMessage: '',
    statuses: [] as StockStatusDto[],
    view: null as StatusesViewState | null,
    form: null as StatusFormState | null,
    editingCode: '',
    requestId: ''
  },

  onShow() {
    syncAppearance(this);
    void this.load();
  },

  async load() {
    this.setData({ loading: true, errorMessage: '' });
    const [statusesResult, bootstrapResult] = await Promise.all([
      coreInventoryApi.listStatuses({ includeArchived: true }),
      coreInventoryApi.bootstrap()
    ]);
    if (!statusesResult.ok) {
      this.setData({ loading: false, errorMessage: statusesResult.error.message });
      return;
    }
    if (!bootstrapResult.ok) {
      this.setData({ loading: false, errorMessage: bootstrapResult.error.message });
      return;
    }
    if (bootstrapResult.data.state === 'pendingInvite') {
      void wx.redirectTo({ url: '/pages/access/index' });
      return;
    }
    this.setData({
      loading: false,
      statuses: statusesResult.data,
      view: createStatusesViewState(statusesResult.data, bootstrapResult.data.roles),
      form: null,
      editingCode: ''
    });
  },

  openCreate() {
    if (!this.data.view?.canCreate) return;
    this.setData({ form: initializeStatusForm(null), editingCode: '', requestId: '' });
  },

  openEdit(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const id = String(event.currentTarget.dataset.statusId ?? '');
    const status = this.data.statuses.find((item) => item.id === id);
    const card = this.data.view?.items.find((item) => item.id === id);
    if (!status || !card?.canEdit) return;
    this.setData({ form: initializeStatusForm(status), editingCode: status.code, requestId: '' });
  },

  closeForm() {
    if (!this.data.saving) this.setData({ form: null, editingCode: '' });
  },

  setField(event: TextInputEvent) {
    const form = this.data.form;
    if (!form) return;
    const field = (event.currentTarget.dataset as { field?: string }).field ?? '';
    if (field !== 'code' && field !== 'name' && field !== 'color') return;
    this.setData({ form: { ...form, [field]: event.detail.value } });
  },

  setBoolean(event: WechatMiniprogram.SwitchChange) {
    const form = this.data.form;
    if (!form) return;
    const field = (event.currentTarget.dataset as { field?: string }).field ?? '';
    if (field !== 'isAvailable' && field !== 'isDefault') return;
    this.setData({ form: { ...form, [field]: event.detail.value } });
  },

  async onSubmit() {
    const form = this.data.form;
    if (!form || this.data.saving) return;
    const editing = this.data.statuses.find((item) => item.code === this.data.editingCode) ?? null;
    const built = buildStatusSavePayload(form, editing);
    if (!built.ok) {
      await wx.showToast({ title: Object.values(built.errors)[0] ?? '表单无效', icon: 'none' });
      return;
    }
    this.setData({ saving: true });
    const result = await coreInventoryApi.saveStatus({
      ...(this.data.requestId ? { requestId: this.data.requestId } : {}),
      payload: built.payload
    });
    if (!result.ok) {
      this.setData({ saving: false, requestId: result.requestId });
      await wx.showToast({ title: result.error.message, icon: 'none' });
      return;
    }
    await wx.showToast({ title: '库存状态已保存', icon: 'success' });
    this.setData({ saving: false, requestId: '', form: null, editingCode: '' });
    void this.load();
  },

  async onArchive(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const id = String(event.currentTarget.dataset.statusId ?? '');
    const status = this.data.statuses.find((item) => item.id === id);
    const card = this.data.view?.items.find((item) => item.id === id);
    if (!status || !card?.canArchive || this.data.saving) return;
    const confirmation = await wx.showModal({
      title: '归档库存状态',
      content: `确认归档“${status.name}”吗？`
    });
    if (!confirmation.confirm) return;
    this.setData({ saving: true });
    const result = await coreInventoryApi.archiveStatus({
      ...(this.data.requestId ? { requestId: this.data.requestId } : {}),
      payload: { id: status.id, expectedVersion: status.version, reason: '管理员归档' }
    });
    if (!result.ok) {
      this.setData({ saving: false, requestId: result.requestId });
      await wx.showToast({ title: result.error.message, icon: 'none' });
      return;
    }
    await wx.showToast({ title: '库存状态已归档', icon: 'success' });
    this.setData({ saving: false, requestId: '' });
    void this.load();
  },

  onRetry() {
    void this.load();
  }
});
