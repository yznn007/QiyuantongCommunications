import type { ApiError, ApiResult, ClientErrorCode } from '../models/core-api';
import type { ApiResult as LegacyApiResult } from '../models/api';

const CLIENT_ERROR_CODES: readonly ClientErrorCode[] = [
  'NETWORK_ERROR',
  'AUTH_FORBIDDEN',
  'AUTH_PENDING_INVITE',
  'VALIDATION_FAILED',
  'NOT_FOUND',
  'IDENTITY_CONFLICT',
  'STOCK_INSUFFICIENT',
  'STATE_CONFLICT',
  'TRACKING_RULE_VIOLATION',
  'ARCHIVE_CONFLICT',
  'INTERNAL_ERROR'
];

interface CloudFunctionResponse {
  result?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function normalizeResult<TData>(value: unknown): ApiResult<TData> {
  if (!isRecord(value)) {
    return {
      ok: false,
      error: { code: 'INTERNAL_ERROR', message: '云函数返回格式无效' }
    };
  }
  if (value.ok === true && isRecord(value) && 'data' in value) {
    return { ok: true, data: value.data as TData };
  }
  const error = isRecord(value.error) ? value.error : {};
  const code = CLIENT_ERROR_CODES.find((candidate) => candidate === error.code);
  return {
    ok: false,
    error: {
      code: code ?? 'INTERNAL_ERROR',
      message: typeof error.message === 'string' ? error.message : '操作失败，请稍后重试'
    }
  };
}

export async function callCoreApi<TPayload extends object, TData>(
  action: string,
  payload: TPayload,
  requestId?: string
): Promise<ApiResult<TData>> {
  try {
    const data: { action: string; payload: TPayload; requestId?: string } = { action, payload };
    if (requestId) data.requestId = requestId;
    const response = (await wx.cloud.callFunction({
      name: 'inventory-api',
      data
    })) as CloudFunctionResponse;
    return normalizeResult<TData>(response.result);
  } catch {
    return {
      ok: false,
      error: { code: 'NETWORK_ERROR', message: '网络异常，请稍后重试' }
    };
  }
}

/**
 * 旧页面在整体切换完成前继续使用同名入口；新页面必须使用 coreInventoryApi。
 */
export async function callApi<TPayload extends object, TData>(
  action: string,
  payload: TPayload,
  requestId?: string
): Promise<LegacyApiResult<TData>> {
  const result = await callCoreApi<TPayload, TData>(action, payload, requestId);
  return result.ok ? { ok: true, data: result.data } : (result as LegacyApiResult<TData>);
}

export function showApiError(error: ApiError | { code: string; message: string }): void {
  void wx.showToast({
    title: error.message || '操作失败，请稍后重试',
    icon: 'none',
    duration: 2400
  });
}
