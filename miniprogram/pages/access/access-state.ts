export type AccessStatus = 'loading' | 'ready' | 'pendingInvite' | 'error';

export interface AccessUiState {
  status: AccessStatus;
  title: string;
  description: string;
  retryText: string;
  showRawIdentity: boolean;
  openid?: string;
}

const ACCESS_COPY = {
  loading: {
    title: '正在检查访问权限',
    description: '请稍候，系统正在确认你的使用资格'
  },
  pendingInvite: {
    title: '等待使用邀请',
    description: '请联系管理员接受邀请后重新进入'
  },
  error: {
    title: '无法确认访问权限',
    description: '请检查网络后重新检查'
  },
  ready: {
    title: '已获得访问权限',
    description: '正在进入库存工作台'
  }
} as const;

export function buildAccessState(status: AccessStatus, openid?: string): AccessUiState {
  const copy = ACCESS_COPY[status];
  const normalizedOpenid = openid?.trim();
  return {
    status,
    title: copy.title,
    description: copy.description,
    retryText: status === 'loading' ? '刷新中' : '重新检查',
    showRawIdentity: status === 'pendingInvite' && Boolean(normalizedOpenid),
    ...(status === 'pendingInvite' && normalizedOpenid ? { openid: normalizedOpenid } : {})
  };
}
