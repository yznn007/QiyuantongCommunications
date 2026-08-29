import type { BootstrapDto } from '../../models/core-api';
import { createAdminMenuState, type AdminMenuEntry } from '../admin/admin-view-model';

export interface ProfileViewState {
  status: 'ready' | 'pendingInvite';
  statusLabel: string;
  userLabel: string;
  accountLabel: string;
  entries: AdminMenuEntry[];
}

export function createProfileViewState(bootstrap: BootstrapDto): ProfileViewState {
  if (bootstrap.state === 'pendingInvite') {
    return {
      status: 'pendingInvite',
      statusLabel: '等待管理员邀请',
      userLabel: '启源通通讯',
      accountLabel: '等待管理员完成邀请',
      entries: []
    };
  }

  return {
    status: 'ready',
    statusLabel: '已连接',
    userLabel: '启源通通讯',
    accountLabel: '当前微信账号',
    entries: createAdminMenuState(bootstrap.roles).items.filter((entry) => entry.id !== 'groups')
  };
}
