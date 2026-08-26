import type { BootstrapDto } from '../models/core-api';

export type SessionStatus = 'loading' | 'ready' | 'pendingInvite' | 'error';

export interface SessionState {
  status: SessionStatus;
  bootstrap: BootstrapDto | null;
  error?: { message: string };
}

type SessionListener = (state: SessionState) => void;

export function createSessionStore(loadBootstrap: () => Promise<BootstrapDto>): {
  getState(): SessionState;
  refresh(): Promise<void>;
  subscribe(listener: SessionListener): () => void;
} {
  let state: SessionState = { status: 'loading', bootstrap: null };
  let refreshPromise: Promise<void> | undefined;
  const listeners = new Set<SessionListener>();

  function setState(next: SessionState): void {
    state = next;
    for (const listener of listeners) listener(state);
  }

  return {
    getState() {
      return state;
    },
    subscribe(listener: SessionListener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    refresh() {
      refreshPromise ??= (async () => {
        setState({ ...state, status: 'loading' });
        try {
          const bootstrap = await loadBootstrap();
          setState({
            status: bootstrap.state === 'ready' ? 'ready' : 'pendingInvite',
            bootstrap
          });
        } catch (error) {
          setState({
            status: 'error',
            bootstrap: null,
            error: { message: error instanceof Error ? error.message : '会话加载失败，请重试' }
          });
        } finally {
          refreshPromise = undefined;
        }
      })();
      return refreshPromise;
    }
  };
}
