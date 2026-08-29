import type { BootstrapResult } from '../services/bootstrap-service';

export type BootstrapApiResult =
  { state: 'pendingInvite'; openid: string } | Extract<BootstrapResult, { state: 'ready' }>;

export function withBootstrapIdentity(result: BootstrapResult, openid: string): BootstrapApiResult {
  return result.state === 'pendingInvite' ? { state: 'pendingInvite', openid } : result;
}
