import type { ErrorCode } from '../domain/errors';

export interface ApiEvent {
  action?: unknown;
  payload?: unknown;
  requestId?: unknown;
}

export type ApiResult<T> =
  { ok: true; data: T } | { ok: false; error: { code: ErrorCode; message: string } };

export type Action = (payload: unknown, requestId: string | undefined) => Promise<unknown>;
