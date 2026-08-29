import type { SessionState } from './session';

export type SessionNavigation =
  | { method: 'switchTab'; url: '/pages/stock/index' }
  | { method: 'redirectTo'; url: '/pages/access/index' }
  | null;

export function navigationForSession(
  status: SessionState['status'],
  currentRoute: string
): SessionNavigation {
  if (status === 'ready') {
    return !currentRoute || currentRoute === 'pages/access/index'
      ? { method: 'switchTab', url: '/pages/stock/index' }
      : null;
  }
  if (status === 'pendingInvite' || status === 'error') {
    return currentRoute === 'pages/access/index'
      ? null
      : { method: 'redirectTo', url: '/pages/access/index' };
  }
  return null;
}
