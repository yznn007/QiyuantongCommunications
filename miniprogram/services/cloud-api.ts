import type { ApiError, ApiResult } from '../models/api';

export async function callApi<TPayload extends object, TData>(
  action: string,
  payload: TPayload,
  requestId?: string
): Promise<ApiResult<TData>> {
  try {
    const data: { action: string; payload: TPayload; requestId?: string } = { action, payload };
    if (requestId) data.requestId = requestId;
    const response = await wx.cloud.callFunction({ name: 'inventory-api', data });
    return response.result as ApiResult<TData>;
  } catch {
    return {
      ok: false,
      error: { code: 'NETWORK_ERROR', message: '网络异常，请稍后重试' }
    };
  }
}

export function showApiError(error: ApiError): void {
  void wx.showToast({
    title: error.message || '操作失败，请稍后重试',
    icon: 'none',
    duration: 2400
  });
}
