import { describe, expect, it } from 'vitest';
import type {
  PartCategoryDto,
  PartParameterDto,
  ParameterTemplateDto,
  CrudPermission
} from '../miniprogram/models/core-api';
import type { UserDto, UserGroupDto, UserInviteDto } from '../miniprogram/models/core-admin-api';
import type { CategoryParameterDefaultDto } from '../miniprogram/models/core-api';
import { createAdminMenuState } from '../miniprogram/pages/admin/admin-view-model';
import {
  buildGroupSavePayload,
  createGroupsViewState,
  initializeGroupForm,
  toggleGroupPermission
} from '../miniprogram/pages/admin-groups/groups-view-model';
import {
  createInvitesViewState,
  validateInviteForm
} from '../miniprogram/pages/admin-invites/invites-view-model';
import {
  buildStatusSavePayload,
  createStatusesViewState,
  initializeStatusForm
} from '../miniprogram/pages/admin-stock-statuses/statuses-view-model';
import {
  buildDefaultSavePayload,
  buildTemplateSavePayload,
  createParametersViewState,
  initializeTemplateForm
} from '../miniprogram/pages/admin-parameters/parameters-view-model';
import { createProfileViewState } from '../miniprogram/pages/profile/profile-view-model';

const base = {
  version: 1,
  createdByUserId: 'user-1',
  updatedByUserId: 'user-1',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z'
};

const roles: Partial<Record<string, CrudPermission[]>> = {
  admin: ['view', 'add', 'change', 'delete'],
  stockStatus: ['view'],
  parameter: ['view', 'add', 'change']
};

describe('Task 11 管理与个人中心状态', () => {
  it('按服务端角色权限显示管理入口，不把权限失败伪装成入口', () => {
    const state = createAdminMenuState(roles);
    expect(state.items.map((item) => item.id)).toEqual([
      'groups',
      'invites',
      'statuses',
      'parameters'
    ]);
    expect(createAdminMenuState({ admin: ['view'] }).items.map((item) => item.id)).toEqual([
      'groups',
      'invites'
    ]);
    expect(createAdminMenuState({}).items).toEqual([]);
  });

  it('个人中心不展示用户组或权限配置，但保留其他可用管理入口', () => {
    const state = createProfileViewState({
      state: 'ready',
      userId: 'user-1',
      isOwner: true,
      roles
    });
    expect(state.userLabel).toBe('启源通通讯');
    expect(state.statusLabel).toBe('已连接');
    expect(state.entries.map((item) => item.id)).toEqual(['invites', 'statuses', 'parameters']);
    expect(state).not.toHaveProperty('permissionLabels');
    expect(JSON.stringify(state)).not.toContain('user-1');
    expect(JSON.stringify(state)).not.toContain('openid');
    expect(
      createProfileViewState({ state: 'pendingInvite', openid: 'current-openid' }).statusLabel
    ).toBe('等待管理员邀请');
  });

  it('用户组保存会区分新增/编辑权限，并保留可提交状态', () => {
    const group: UserGroupDto = {
      ...base,
      id: 'group-1',
      name: '仓库员',
      rolePermissions: { stockItem: ['view'] }
    };
    const form = toggleGroupPermission(initializeGroupForm(group), 'stockItem', 'change');
    expect(form.rolePermissions.stockItem).toEqual(['view', 'change']);
    expect(buildGroupSavePayload(form, group)).toEqual({
      ok: true,
      payload: {
        id: 'group-1',
        name: '仓库员',
        rolePermissions: { stockItem: ['view', 'change'] },
        expectedVersion: 1
      }
    });
    expect(createGroupsViewState([group], { admin: ['view'] }).items[0]).toMatchObject({
      canEdit: false,
      canArchive: false
    });
  });

  it('邀请和成员状态分别暴露取消、启停动作与提交校验', () => {
    const invite: UserInviteDto = {
      ...base,
      id: 'invite-1',
      targetOpenidHash: 'hash',
      groupIds: ['group-1'],
      state: 'pending'
    };
    const user: UserDto = { ...base, id: 'user-2', displayName: '小王', active: true };
    const state = createInvitesViewState([invite], [user], roles);
    expect(state.invites[0]).toMatchObject({ subtitle: '待接受', canCancel: true });
    expect(state.users[0]).toMatchObject({ activeLabel: '已启用', canToggle: true });
    expect(validateInviteForm({ targetOpenid: ' ', groupIds: [] })).toEqual({
      ok: false,
      errors: { targetOpenid: '请填写目标 OpenID', groupIds: '至少选择一个用户组' }
    });
  });

  it('库存状态与参数模板/分类默认值校验可阻止空提交', () => {
    const status = {
      ...base,
      id: 'available',
      code: 'available',
      name: '可用',
      color: '#00aa00',
      isAvailable: true,
      isDefault: true,
      activeStockItemCount: 0
    };
    const statusForm = initializeStatusForm(status);
    expect(buildStatusSavePayload(statusForm, status)).toMatchObject({
      ok: true,
      payload: { code: 'available', expectedVersion: 1 }
    });
    expect(createStatusesViewState([status], { stockStatus: ['view'] }).items[0]).toMatchObject({
      canEdit: false,
      canArchive: false
    });

    const template: ParameterTemplateDto = {
      ...base,
      id: 'template-1',
      name: '电压',
      modelType: 'part',
      description: '',
      unit: 'V',
      isCheckbox: false,
      uniqueScope: 'none',
      activeCategoryDefaultCount: 1,
      activePartParameterCount: 1
    };
    const category: PartCategoryDto = {
      ...base,
      id: 'category-1',
      name: '电源',
      description: '',
      activeChildCount: 0,
      activePartCount: 0,
      activeParameterDefaultCount: 1
    };
    const parameter: PartParameterDto = {
      ...base,
      id: 'parameter-1',
      partId: 'part-1',
      templateId: 'template-1',
      value: '12'
    };
    const defaultValue: CategoryParameterDefaultDto = {
      ...base,
      id: 'default-1',
      categoryId: 'category-1',
      templateId: 'template-1',
      defaultValue: '12'
    };
    const parameterState = createParametersViewState(
      [template],
      [defaultValue],
      [category],
      [parameter],
      roles
    );
    expect(parameterState.templates[0]).toMatchObject({ canEdit: true });
    expect(initializeTemplateForm(template).name).toBe('电压');
    expect(buildTemplateSavePayload({ ...initializeTemplateForm(null), name: ' ' }, null)).toEqual({
      ok: false,
      errors: { name: '请填写参数名称' }
    });
    expect(buildDefaultSavePayload({ categoryId: '', templateId: '', defaultValue: '' })).toEqual({
      ok: false,
      errors: {
        categoryId: '请选择分类',
        templateId: '请选择参数模板',
        defaultValue: '请填写默认值'
      }
    });
  });
});
