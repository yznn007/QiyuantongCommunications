import type { ApiError, ApiResult, ScanResultDto } from '../../models/core-api';
import { routeForScanResult } from '../../utils/scan';

export interface ScanApi {
  resolveScan(payload: { code: string }): Promise<ApiResult<ScanResultDto>>;
}

export interface ScanViewState {
  mode: 'camera' | 'manual' | 'resolving' | 'resolved';
  currentCode: string;
  manualCode: string;
  errorCode: ApiError['code'] | '';
  errorMessage: string;
  navigationUrl: string;
}

function validationError(message: string): { ok: false; code: string; error: ApiError } {
  return {
    ok: false,
    code: '',
    error: { code: 'VALIDATION_FAILED', message }
  };
}

export function createScanViewState(): ScanViewState {
  return {
    mode: 'camera',
    currentCode: '',
    manualCode: '',
    errorCode: '',
    errorMessage: '',
    navigationUrl: ''
  };
}

export function updateManualScanCode(state: ScanViewState, code: string): ScanViewState {
  return {
    ...state,
    mode: 'manual',
    manualCode: code,
    errorCode: '',
    errorMessage: '',
    navigationUrl: ''
  };
}

export function applyScannedCode(state: ScanViewState, code: string | null): ScanViewState {
  if (!code) {
    return {
      ...state,
      mode: 'manual',
      currentCode: '',
      errorCode: '',
      errorMessage: '相机扫码不可用或已取消，请改用手工输入编码',
      navigationUrl: ''
    };
  }
  return {
    ...state,
    mode: 'resolving',
    currentCode: code.trim(),
    manualCode: code.trim(),
    errorCode: '',
    errorMessage: '',
    navigationUrl: ''
  };
}

export function applyScanResult(
  state: ScanViewState,
  result: ApiResult<ScanResultDto>
): ScanViewState {
  if (result.ok) {
    return {
      ...state,
      mode: 'resolved',
      errorCode: '',
      errorMessage: '',
      navigationUrl: routeForScanResult(result.data) ?? ''
    };
  }
  return {
    ...state,
    mode: 'manual',
    errorCode: result.error.code,
    errorMessage: result.error.message,
    navigationUrl: ''
  };
}

export async function resolveScanCode(
  api: ScanApi,
  rawCode: string
): Promise<
  | { ok: true; code: string; result: ScanResultDto; navigationUrl: string }
  | { ok: false; code: string; error: ApiError }
> {
  const code = rawCode.trim();
  if (!code) return validationError('请填写编码');
  const result = await api.resolveScan({ code });
  if (!result.ok) return { ok: false, code, error: result.error };
  return {
    ok: true,
    code,
    result: result.data,
    navigationUrl: routeForScanResult(result.data) ?? ''
  };
}
