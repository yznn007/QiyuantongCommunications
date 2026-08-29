import type { UserDto, UserGroupDto, UserInviteDto } from '../../models/core-admin-api';
import { coreInventoryApi } from '../../services/core-inventory-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import {
  createInvitesViewState,
  toggleInviteGroup,
  validateInviteForm,
  type InviteFormState,
  type InvitesViewState
} from './invites-view-model';

const initialAppearance = currentAppearancePresentation();

interface TextInputEvent {
  detail: { value: string };
}

interface InviteGroupOption {
  id: string;
  name: string;
  selected: boolean;
}

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    loading: true,
    saving: false,
    errorMessage: '',
    invites: [] as UserInviteDto[],
    users: [] as UserDto[],
    groups: [] as UserGroupDto[],
    groupOptions: [] as InviteGroupOption[],
    view: null as InvitesViewState | null,
    form: null as InviteFormState | null,
    requestId: ''
  },

  onShow() {
    syncAppearance(this);
    void this.load();
  },

  async load() {
    this.setData({ loading: true, errorMessage: '' });
    const [invitesResult, usersResult, groupsResult, bootstrapResult] = await Promise.all([
      coreInventoryApi.listInvites({}),
      coreInventoryApi.listUsers({}),
      coreInventoryApi.listGroups({}),
      coreInventoryApi.bootstrap()
    ]);
    if (!invitesResult.ok) {
      this.setData({ loading: false, errorMessage: invitesResult.error.message });
      return;
    }
    if (!usersResult.ok) {
      this.setData({ loading: false, errorMessage: usersResult.error.message });
      return;
    }
    if (!groupsResult.ok) {
      this.setData({ loading: false, errorMessage: groupsResult.error.message });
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
      invites: invitesResult.data,
      users: usersResult.data,
      groups: groupsResult.data,
      groupOptions: groupsResult.data.map((group) => ({
        id: group.id,
        name: group.name,
        selected: false
      })),
      view: createInvitesViewState(
        invitesResult.data,
        usersResult.data,
        bootstrapResult.data.roles,
        groupsResult.data
      )
    });
  },

  openCreate() {
    if (!this.data.view?.canCreate) return;
    this.setData({
      form: { targetOpenid: '', groupIds: [] },
      requestId: '',
      groupOptions: this.data.groups.map((group) => ({
        id: group.id,
        name: group.name,
        selected: false
      }))
    });
  },

  closeForm() {
    if (!this.data.saving) this.setData({ form: null });
  },

  setOpenid(event: TextInputEvent) {
    if (this.data.form)
      this.setData({ form: { ...this.data.form, targetOpenid: event.detail.value } });
  },

  toggleGroup(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const form = this.data.form;
    const id = String(event.currentTarget.dataset.groupId ?? '');
    if (!form || !id || !this.data.groups.some((group) => group.id === id)) return;
    const nextForm = toggleInviteGroup(form, id);
    this.setData({
      form: nextForm,
      groupOptions: this.data.groupOptions.map((group) => ({
        ...group,
        selected: nextForm.groupIds.includes(group.id)
      }))
    });
  },

  async submitInvite() {
    const form = this.data.form;
    if (!form || this.data.saving) return;
    const validated = validateInviteForm(form);
    if (!validated.ok) {
      await wx.showToast({ title: Object.values(validated.errors)[0] ?? '表单无效', icon: 'none' });
      return;
    }
    this.setData({ saving: true });
    const result = await coreInventoryApi.createInvite({
      ...(this.data.requestId ? { requestId: this.data.requestId } : {}),
      payload: { targetOpenid: form.targetOpenid.trim(), groupIds: form.groupIds }
    });
    if (!result.ok) {
      this.setData({ saving: false, requestId: result.requestId });
      await wx.showToast({ title: result.error.message, icon: 'none' });
      return;
    }
    await wx.showToast({ title: '邀请已创建', icon: 'success' });
    this.setData({ saving: false, requestId: '', form: null });
    void this.load();
  },

  async cancelInvite(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const id = String(event.currentTarget.dataset.inviteId ?? '');
    const invite = this.data.invites.find((item) => item.id === id);
    const card = this.data.view?.invites.find((item) => item.id === id);
    if (!invite || !card?.canCancel || this.data.saving) return;
    const confirmation = await wx.showModal({
      title: '取消邀请',
      content: `确认取消对 ${invite.targetOpenidHash} 的邀请吗？`
    });
    if (!confirmation.confirm) return;
    this.setData({ saving: true });
    const result = await coreInventoryApi.cancelInvite({
      ...(this.data.requestId ? { requestId: this.data.requestId } : {}),
      payload: { inviteId: invite.id, expectedVersion: invite.version }
    });
    if (!result.ok) {
      this.setData({ saving: false, requestId: result.requestId });
      await wx.showToast({ title: result.error.message, icon: 'none' });
      return;
    }
    await wx.showToast({ title: '邀请已取消', icon: 'success' });
    this.setData({ saving: false, requestId: '' });
    void this.load();
  },

  async toggleUser(event: WechatMiniprogram.SwitchChange) {
    const id = String(event.currentTarget.dataset.userId ?? '');
    const user = this.data.users.find((item) => item.id === id);
    const card = this.data.view?.users.find((item) => item.id === id);
    if (!user || !card?.canToggle || this.data.saving) return;
    this.setData({ saving: true });
    const result = await coreInventoryApi.setUserActive({
      ...(this.data.requestId ? { requestId: this.data.requestId } : {}),
      payload: { userId: user.id, active: event.detail.value, expectedVersion: user.version }
    });
    if (!result.ok) {
      this.setData({ saving: false, requestId: result.requestId });
      await wx.showToast({ title: result.error.message, icon: 'none' });
      return;
    }
    this.setData({ saving: false, requestId: '' });
    void this.load();
  },

  onRetry() {
    void this.load();
  }
});
