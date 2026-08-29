import type { AdminRole, UserGroupDto } from '../../models/core-admin-api';
import type { CrudPermission } from '../../models/core-api';
import { coreInventoryApi } from '../../services/core-inventory-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import {
  buildGroupSavePayload,
  createGroupsViewState,
  initializeGroupForm,
  toggleGroupPermission,
  type GroupFormState,
  type GroupsViewState
} from './groups-view-model';

const initialAppearance = currentAppearancePresentation();

const ROLE_DEFINITIONS: Array<{ role: AdminRole; label: string; permissions: CrudPermission[] }> = [
  { role: 'admin', label: '管理', permissions: ['view', 'add', 'change', 'delete'] },
  { role: 'part', label: '物料', permissions: ['view', 'add', 'change', 'delete'] },
  { role: 'partCategory', label: '物料分类', permissions: ['view', 'add', 'change', 'delete'] },
  { role: 'stockItem', label: '库存实体', permissions: ['view', 'add', 'change', 'delete'] },
  { role: 'stockLocation', label: '库位', permissions: ['view', 'add', 'change', 'delete'] },
  { role: 'stockStatus', label: '库存状态', permissions: ['view', 'add', 'change', 'delete'] },
  { role: 'parameter', label: '参数', permissions: ['view', 'add', 'change', 'delete'] }
];

const PERMISSION_LABELS: Record<CrudPermission, string> = {
  view: '查看',
  add: '新增',
  change: '修改',
  delete: '删除'
};

interface RoleOptionPresentation {
  role: AdminRole;
  label: string;
  permissions: Array<{ value: CrudPermission; label: string; selected: boolean }>;
}

function createRoleOptions(form: GroupFormState | null): RoleOptionPresentation[] {
  return ROLE_DEFINITIONS.map((role) => ({
    role: role.role,
    label: role.label,
    permissions: role.permissions.map((permission) => ({
      value: permission,
      label: PERMISSION_LABELS[permission],
      selected: form?.rolePermissions[role.role]?.includes(permission) ?? false
    }))
  }));
}

interface TextInputEvent {
  detail: { value: string };
}

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    loading: true,
    saving: false,
    errorMessage: '',
    groups: [] as UserGroupDto[],
    view: null as GroupsViewState | null,
    form: null as GroupFormState | null,
    editingGroupId: '',
    requestId: '',
    roleOptions: createRoleOptions(null)
  },

  onShow() {
    syncAppearance(this);
    void this.load();
  },

  async load() {
    this.setData({ loading: true, errorMessage: '' });
    const [groupsResult, bootstrapResult] = await Promise.all([
      coreInventoryApi.listGroups({}),
      coreInventoryApi.bootstrap()
    ]);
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
      groups: groupsResult.data,
      view: createGroupsViewState(groupsResult.data, bootstrapResult.data.roles),
      form: null,
      editingGroupId: '',
      roleOptions: createRoleOptions(null)
    });
  },

  openCreate() {
    if (!this.data.view?.canCreate) return;
    const form = initializeGroupForm(null);
    this.setData({
      form,
      editingGroupId: '',
      requestId: '',
      roleOptions: createRoleOptions(form)
    });
  },

  openEdit(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const id = String(event.currentTarget.dataset.groupId ?? '');
    const group = this.data.groups.find((item) => item.id === id);
    const card = this.data.view?.items.find((item) => item.id === id);
    if (!group || !card?.canEdit) return;
    const form = initializeGroupForm(group);
    this.setData({ form, editingGroupId: id, requestId: '', roleOptions: createRoleOptions(form) });
  },

  closeForm() {
    if (!this.data.saving) {
      this.setData({ form: null, editingGroupId: '', roleOptions: createRoleOptions(null) });
    }
  },

  setName(event: TextInputEvent) {
    if (!this.data.form) return;
    this.setData({ form: { ...this.data.form, name: event.detail.value } });
  },

  togglePermission(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const form = this.data.form;
    if (!form) return;
    const role = String(event.currentTarget.dataset.role ?? '') as AdminRole;
    const permission = String(event.currentTarget.dataset.permission ?? '') as CrudPermission;
    const option = ROLE_DEFINITIONS.find((item) => item.role === role);
    if (!option || !option.permissions.includes(permission)) return;
    const nextForm = toggleGroupPermission(form, role, permission);
    this.setData({ form: nextForm, roleOptions: createRoleOptions(nextForm) });
  },

  async onSubmit() {
    const form = this.data.form;
    if (!form || this.data.saving) return;
    const group = this.data.groups.find((item) => item.id === this.data.editingGroupId) ?? null;
    const built = buildGroupSavePayload(form, group);
    if (!built.ok) {
      await wx.showToast({ title: Object.values(built.errors)[0] ?? '表单无效', icon: 'none' });
      return;
    }
    this.setData({ saving: true });
    const result = await coreInventoryApi.saveGroup({
      ...(this.data.requestId ? { requestId: this.data.requestId } : {}),
      payload: built.payload
    });
    if (!result.ok) {
      this.setData({ saving: false, requestId: result.requestId });
      await wx.showToast({ title: result.error.message, icon: 'none' });
      return;
    }
    await wx.showToast({ title: '用户组已保存', icon: 'success' });
    this.setData({ saving: false, requestId: '', form: null, editingGroupId: '' });
    void this.load();
  },

  async onArchive(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const id = String(event.currentTarget.dataset.groupId ?? '');
    const group = this.data.groups.find((item) => item.id === id);
    const card = this.data.view?.items.find((item) => item.id === id);
    if (!group || !card?.canArchive || this.data.saving) return;
    const confirmation = await wx.showModal({
      title: '归档用户组',
      content: `确认归档“${group.name}”吗？`
    });
    if (!confirmation.confirm) return;
    this.setData({ saving: true });
    const result = await coreInventoryApi.archiveGroup({
      ...(this.data.requestId ? { requestId: this.data.requestId } : {}),
      payload: { id: group.id, expectedVersion: group.version, reason: '管理员归档' }
    });
    if (!result.ok) {
      this.setData({ saving: false, requestId: result.requestId });
      await wx.showToast({ title: result.error.message, icon: 'none' });
      return;
    }
    await wx.showToast({ title: '用户组已归档', icon: 'success' });
    this.setData({ saving: false, requestId: '' });
    void this.load();
  },

  onRetry() {
    void this.load();
  }
});
