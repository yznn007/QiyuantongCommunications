import type { ApiError, ApiResult } from '../../models/core-api';
import type {
  CountStocktakeResultDto,
  StocktakeDetailDto,
  StocktakeDto,
  StocktakeLineDto
} from '../../models/core-admin-api';

type WriteResult<T> = ApiResult<T> & { requestId: string };

type Metadata = { label: string; value: string };

export interface StocktakeApi {
  openStocktake: (input: {
    requestId?: string;
    payload: { scopeLocationId?: string };
  }) => Promise<WriteResult<StocktakeDto>>;
  resumeOpenStocktake: (input: {
    requestId?: string;
    payload: { stocktakeId: string };
  }) => Promise<WriteResult<StocktakeDto>>;
  getStocktake: (payload: { stocktakeId: string }) => Promise<ApiResult<StocktakeDetailDto>>;
  createStocktakeLine: (input: {
    requestId?: string;
    payload: { stocktakeId: string; stockItemId: string };
  }) => Promise<WriteResult<StocktakeLineDto>>;
  countStocktakeLine: (input: {
    requestId?: string;
    payload: { stocktakeId: string; stocktakeLineId: string; quantity: string; reason: string };
  }) => Promise<WriteResult<CountStocktakeResultDto>>;
  closeStocktake: (input: {
    requestId?: string;
    payload: { stocktakeId: string; expectedVersion: number };
  }) => Promise<WriteResult<StocktakeDto>>;
}

export interface StocktakeLineViewState {
  id: string;
  stockItemId: string;
  title: string;
  subtitle: string;
  image: string;
  icon: string;
  value: string;
  metadata: Metadata[];
  counted: boolean;
  statusLabel: string;
  draftQuantity: string;
  draftReason: string;
  requestId?: string | undefined;
  submitting: boolean;
  errorMessage: string;
  commandId: string;
  actions: Array<{ id: 'count'; label: string }>;
}

export interface StocktakeViewState {
  stocktakeId: string;
  version: number;
  phase: 'preparing' | 'open' | 'closed';
  title: string;
  subtitle: string;
  scopeLocationId: string;
  summary: {
    totalLineCount: number;
    countedLineCount: number;
    pendingLineCount: number;
  };
  lines: StocktakeLineViewState[];
  canCreateLine: boolean;
  canClose: boolean;
  closeDisabledReason: string;
  createLineStockItemId: string;
  createLineRequestId?: string | undefined;
  createLineSubmitting: boolean;
  createLineError: string;
  closeRequestId?: string | undefined;
  closeSubmitting: boolean;
  pageError: string;
}

function localError(code: ApiError['code'], message: string): { ok: false; error: ApiError } {
  return { ok: false, error: { code, message } };
}

function lineKey(line: Pick<StocktakeLineDto, 'id'>): string {
  return line.id;
}

function phaseTitle(state: StocktakeViewState['phase']): string {
  if (state === 'preparing') return '准备中';
  if (state === 'open') return '盘点进行中';
  return '盘点已关闭';
}

function previousLineState(
  previous: StocktakeViewState | undefined,
  lineId: string
): StocktakeLineViewState | undefined {
  return previous?.lines.find((item) => item.id === lineId);
}

function toLineViewState(
  line: StocktakeLineDto,
  previous?: StocktakeLineViewState
): StocktakeLineViewState {
  const counted = line.countedAtomic !== undefined;
  const expectedValue = line.expectedQuantity?.value ?? '—';
  const countedValue =
    line.countedQuantity?.value ?? (line.countedAtomic === undefined ? '' : '已记录');
  const unit = line.partUnit ? ' ' + line.partUnit : '';
  const expectedDisplay = expectedValue + (line.expectedQuantity ? unit : '');
  const countedDisplay = countedValue + (line.countedQuantity ? unit : '');
  const title = line.partIpn || line.partName || line.trackingCode || '库存项';
  const subtitle = [
    line.partName && line.partName !== title ? line.partName : '',
    line.trackingCode,
    line.locationPath ?? line.locationName
  ]
    .filter(Boolean)
    .join(' · ');
  return {
    id: line.id,
    stockItemId: line.stockItemId,
    title,
    subtitle: subtitle || (counted ? '已完成逐行实盘' : '等待逐行实盘'),
    image: line.partImageFileId ?? '',
    icon: 'layers',
    value: counted ? countedDisplay : expectedDisplay,
    metadata: [
      { label: '账面数量', value: expectedDisplay },
      {
        label: '实盘数量',
        value: counted ? countedDisplay : (previous?.draftQuantity ?? '待填写')
      },
      ...(line.statusName ? [{ label: '库存状态', value: line.statusName }] : [])
    ],
    counted,
    statusLabel: counted ? '已结算' : '待实盘',
    draftQuantity: counted ? countedValue : (previous?.draftQuantity ?? ''),
    draftReason: counted ? '逐行实盘' : (previous?.draftReason ?? ''),
    requestId: counted ? undefined : previous?.requestId,
    submitting: counted ? false : (previous?.submitting ?? false),
    errorMessage: counted ? '' : (previous?.errorMessage ?? ''),
    commandId: line.commandId ?? '',
    actions: counted ? [] : [{ id: 'count', label: '提交实盘' }]
  };
}

export function createStocktakeViewState(
  detail: StocktakeDetailDto,
  previous?: StocktakeViewState
): StocktakeViewState {
  const lines = detail.lines.map((line) =>
    toLineViewState(line, previousLineState(previous, lineKey(line)))
  );
  const countedLineCount = lines.filter((item) => item.counted).length;
  const pendingLineCount = lines.length - countedLineCount;
  const phase = detail.stocktake.state;
  const canCreateLine = phase === 'open' && detail.stocktake.scopeLocationId === undefined;
  const canClose = phase === 'open' && pendingLineCount === 0;
  const closeDisabledReason =
    phase === 'closed'
      ? '盘点会话已关闭'
      : phase === 'preparing'
        ? '盘点仍在准备中'
        : pendingLineCount > 0
          ? '仍有未结算盘点行，不能关闭盘点'
          : '';

  return {
    stocktakeId: detail.stocktake.id,
    version: detail.stocktake.version,
    phase,
    title: phaseTitle(phase),
    subtitle:
      detail.stocktake.scopeLocationId === undefined
        ? '全库盘点'
        : '范围库位：' +
          (detail.stocktake.scopeLocationPath ?? detail.stocktake.scopeLocationName ?? '指定库位'),
    scopeLocationId: detail.stocktake.scopeLocationId ?? '',
    summary: {
      totalLineCount: lines.length,
      countedLineCount,
      pendingLineCount
    },
    lines,
    canCreateLine,
    canClose,
    closeDisabledReason,
    createLineStockItemId: previous?.createLineStockItemId ?? '',
    createLineRequestId: previous?.createLineRequestId,
    createLineSubmitting: false,
    createLineError: previous?.createLineError ?? '',
    closeRequestId: previous?.closeRequestId,
    closeSubmitting: false,
    pageError: previous?.pageError ?? ''
  };
}

async function refreshStocktake(
  api: StocktakeApi,
  stocktakeId: string,
  previous?: StocktakeViewState
): Promise<{ ok: true; view: StocktakeViewState } | { ok: false; error: ApiError }> {
  const detailResult = await api.getStocktake({ stocktakeId });
  if (!detailResult.ok) return detailResult;
  return { ok: true, view: createStocktakeViewState(detailResult.data, previous) };
}

export async function openOrResumeStocktake(
  api: StocktakeApi,
  input: {
    stocktakeId?: string | undefined;
    scopeLocationId?: string | undefined;
    requestId?: string | undefined;
  }
): Promise<
  { ok: true; view: StocktakeViewState; requestId?: string } | { ok: false; error: ApiError }
> {
  if (!input.stocktakeId) {
    const opened = await api.openStocktake({
      ...(input.requestId ? { requestId: input.requestId } : {}),
      payload: input.scopeLocationId ? { scopeLocationId: input.scopeLocationId } : {}
    });
    if (!opened.ok) return opened;
    const detail = await refreshStocktake(api, opened.data.id);
    return detail.ok ? { ...detail, requestId: opened.requestId } : detail;
  }

  const current = await api.getStocktake({ stocktakeId: input.stocktakeId });
  if (!current.ok) return current;
  if (current.data.stocktake.state !== 'preparing') {
    return { ok: true, view: createStocktakeViewState(current.data) };
  }

  const resumed = await api.resumeOpenStocktake({
    ...(input.requestId ? { requestId: input.requestId } : {}),
    payload: { stocktakeId: input.stocktakeId }
  });
  if (!resumed.ok) return resumed;
  const detail = await refreshStocktake(api, input.stocktakeId);
  return detail.ok ? { ...detail, requestId: resumed.requestId } : detail;
}

export function updateCreateLineStockItemId(
  view: StocktakeViewState,
  stockItemId: string
): StocktakeViewState {
  return { ...view, createLineStockItemId: stockItemId, createLineError: '', pageError: '' };
}

export function updateStocktakeLineDraft(
  view: StocktakeViewState,
  lineId: string,
  patch: Partial<Pick<StocktakeLineViewState, 'draftQuantity' | 'draftReason'>>
): StocktakeViewState {
  return {
    ...view,
    pageError: '',
    lines: view.lines.map((item) =>
      item.id === lineId ? { ...item, ...patch, errorMessage: '' } : item
    )
  };
}

export function setStocktakePageError(
  view: StocktakeViewState,
  message: string
): StocktakeViewState {
  return { ...view, pageError: message };
}

export function setCreateLineError(view: StocktakeViewState, message: string): StocktakeViewState {
  return { ...view, createLineError: message, createLineSubmitting: false };
}

export function setLineError(
  view: StocktakeViewState,
  lineId: string,
  message: string
): StocktakeViewState {
  return {
    ...view,
    lines: view.lines.map((item) =>
      item.id === lineId ? { ...item, errorMessage: message, submitting: false } : item
    )
  };
}

export async function createStocktakeLineAndRefresh(
  api: StocktakeApi,
  view: StocktakeViewState
): Promise<
  { ok: true; view: StocktakeViewState; requestId: string } | { ok: false; error: ApiError }
> {
  const stockItemId = view.createLineStockItemId.trim();
  if (!stockItemId) return localError('VALIDATION_FAILED', '请先扫码或选择库存项');
  const created = await api.createStocktakeLine({
    ...(view.createLineRequestId ? { requestId: view.createLineRequestId } : {}),
    payload: { stocktakeId: view.stocktakeId, stockItemId }
  });
  if (!created.ok) return created;
  const detail = await refreshStocktake(api, view.stocktakeId, {
    ...view,
    createLineStockItemId: '',
    createLineRequestId: undefined,
    createLineError: ''
  });
  return detail.ok ? { ...detail, requestId: created.requestId } : detail;
}

export async function ensureStocktakeItem(
  api: StocktakeApi,
  view: StocktakeViewState,
  stockItemId: string
): Promise<
  | {
      ok: true;
      view: StocktakeViewState;
      lineId: string;
      created: boolean;
      requestId?: string;
    }
  | { ok: false; error: ApiError }
> {
  const normalizedId = stockItemId.trim();
  if (!normalizedId) return localError('VALIDATION_FAILED', '缺少待盘点库存项');
  const existing = view.lines.find((line) => line.stockItemId === normalizedId);
  if (existing) {
    return { ok: true, view, lineId: existing.id, created: false };
  }
  if (!view.canCreateLine) {
    return localError('STATE_CONFLICT', '当前盘点范围不包含该库存项');
  }

  const result = await createStocktakeLineAndRefresh(
    api,
    updateCreateLineStockItemId(view, normalizedId)
  );
  if (!result.ok) return result;
  const createdLine = result.view.lines.find((line) => line.stockItemId === normalizedId);
  if (!createdLine) return localError('STATE_CONFLICT', '库存项已加入，但盘点行刷新失败');
  return {
    ok: true,
    view: result.view,
    lineId: createdLine.id,
    created: true,
    requestId: result.requestId
  };
}

export async function countStocktakeLineAndRefresh(
  api: StocktakeApi,
  input: {
    stocktakeId: string;
    lineId: string;
    quantity: string;
    reason: string;
    requestId?: string | undefined;
    previous?: StocktakeViewState | undefined;
  }
): Promise<
  { ok: true; view: StocktakeViewState; requestId: string } | { ok: false; error: ApiError }
> {
  const quantity = input.quantity.trim();
  const reason = input.reason.trim();
  if (!quantity) return localError('VALIDATION_FAILED', '请填写实盘数量');
  if (!reason) return localError('VALIDATION_FAILED', '请填写盘点原因');
  const counted = await api.countStocktakeLine({
    ...(input.requestId ? { requestId: input.requestId } : {}),
    payload: {
      stocktakeId: input.stocktakeId,
      stocktakeLineId: input.lineId,
      quantity,
      reason
    }
  });
  if (!counted.ok) return counted;
  const detail = await refreshStocktake(api, input.stocktakeId, input.previous);
  return detail.ok ? { ...detail, requestId: counted.requestId } : detail;
}

export async function closeStocktakeSession(
  api: StocktakeApi,
  view: StocktakeViewState
): Promise<
  { ok: true; view: StocktakeViewState; requestId: string } | { ok: false; error: ApiError }
> {
  if (!view.canClose) {
    return localError(
      'STATE_CONFLICT',
      view.closeDisabledReason || '仍有未结算盘点行，不能关闭盘点'
    );
  }
  const closed = await api.closeStocktake({
    ...(view.closeRequestId ? { requestId: view.closeRequestId } : {}),
    payload: { stocktakeId: view.stocktakeId, expectedVersion: view.version }
  });
  if (!closed.ok) return closed;
  const detail = await refreshStocktake(api, view.stocktakeId, view);
  return detail.ok ? { ...detail, requestId: closed.requestId } : detail;
}
