import { describe, expect, it, vi } from 'vitest';
import type { ApiResult, ScanResultDto } from '../miniprogram/models/core-api';
import type {
  CountStocktakeResultDto,
  StocktakeDetailDto,
  StocktakeDto,
  StocktakeLineDto
} from '../miniprogram/models/core-admin-api';
import {
  closeStocktakeSession,
  countStocktakeLineAndRefresh,
  createStocktakeViewState,
  ensureStocktakeItem,
  openOrResumeStocktake,
  type StocktakeApi
} from '../miniprogram/pages/stocktake/stocktake-view-model';
import {
  applyScannedCode,
  applyScanResult,
  createScanViewState,
  resolveScanCode,
  type ScanApi
} from '../miniprogram/pages/scan/scan-view-model';

function ok<T>(data: T): ApiResult<T> {
  return { ok: true, data };
}

function fail(code: import('../miniprogram/models/core-api').ClientErrorCode, message: string) {
  return { ok: false as const, error: { code, message } };
}

function line(overrides: Partial<StocktakeLineDto> = {}): StocktakeLineDto {
  return {
    id: overrides.id ?? 'line-1',
    stocktakeId: overrides.stocktakeId ?? 'stocktake-1',
    stockItemId: overrides.stockItemId ?? 'stock-item-1',
    expectedVersion: overrides.expectedVersion ?? 3,
    expectedAtomic: overrides.expectedAtomic ?? 250,
    version: overrides.version ?? 1,
    createdAt: overrides.createdAt ?? '2026-08-26T08:00:00.000Z',
    createdByUserId: overrides.createdByUserId ?? 'user-1',
    updatedAt: overrides.updatedAt ?? '2026-08-26T08:00:00.000Z',
    updatedByUserId: overrides.updatedByUserId ?? 'user-1',
    ...(overrides.countedAtomic === undefined ? {} : { countedAtomic: overrides.countedAtomic }),
    ...(overrides.commandId === undefined ? {} : { commandId: overrides.commandId }),
    ...(overrides.archivedAt === undefined ? {} : { archivedAt: overrides.archivedAt }),
    ...(overrides.archivedByUserId === undefined
      ? {}
      : { archivedByUserId: overrides.archivedByUserId }),
    ...(overrides.archiveReason === undefined ? {} : { archiveReason: overrides.archiveReason })
  };
}

function stocktake(overrides: Partial<StocktakeDto> = {}): StocktakeDto {
  return {
    id: overrides.id ?? 'stocktake-1',
    version: overrides.version ?? 4,
    state: overrides.state ?? 'open',
    openedByUserId: overrides.openedByUserId ?? 'user-1',
    openedAt: overrides.openedAt ?? '2026-08-26T08:00:00.000Z',
    remainingLineCount: overrides.remainingLineCount ?? 1,
    createdAt: overrides.createdAt ?? '2026-08-26T08:00:00.000Z',
    createdByUserId: overrides.createdByUserId ?? 'user-1',
    updatedAt: overrides.updatedAt ?? '2026-08-26T08:00:00.000Z',
    updatedByUserId: overrides.updatedByUserId ?? 'user-1',
    ...(overrides.scopeLocationId === undefined
      ? {}
      : { scopeLocationId: overrides.scopeLocationId }),
    ...(overrides.scopeLocationName === undefined
      ? {}
      : { scopeLocationName: overrides.scopeLocationName }),
    ...(overrides.scopeLocationPath === undefined
      ? {}
      : { scopeLocationPath: overrides.scopeLocationPath }),
    ...(overrides.closedAt === undefined ? {} : { closedAt: overrides.closedAt })
  };
}

function detail(
  overrides: {
    stocktake?: Partial<StocktakeDto>;
    lines?: StocktakeLineDto[];
  } = {}
): StocktakeDetailDto {
  const lines = overrides.lines ?? [line()];
  return {
    stocktake: stocktake({
      remainingLineCount: lines.filter((item) => item.countedAtomic === undefined).length,
      ...overrides.stocktake
    }),
    lines
  };
}

function countResult(overrides: Partial<CountStocktakeResultDto> = {}): CountStocktakeResultDto {
  const stocktakeLine = line({
    countedAtomic: 250,
    commandId: 'count-request-1',
    ...overrides.stocktakeLine
  });
  return {
    commandId: overrides.commandId ?? 'count-request-1',
    stockItem: overrides.stockItem ?? {
      id: stocktakeLine.stockItemId,
      partId: 'part-1',
      locationId: 'location-1',
      statusCode: 'available',
      quantityAtomic: 250,
      note: '',
      version: 4,
      createdAt: '2026-08-26T08:00:00.000Z',
      createdByUserId: 'user-1',
      updatedAt: '2026-08-26T08:05:00.000Z',
      updatedByUserId: 'user-1'
    },
    stocktake: overrides.stocktake ?? stocktake({ remainingLineCount: 0, version: 5 }),
    stocktakeLine
  };
}

function createStocktakeApi(overrides: Partial<StocktakeApi> = {}): StocktakeApi {
  return {
    openStocktake: vi.fn(),
    resumeOpenStocktake: vi.fn(),
    getStocktake: vi.fn(),
    createStocktakeLine: vi.fn(),
    countStocktakeLine: vi.fn(),
    closeStocktake: vi.fn(),
    ...overrides
  };
}

function createScanApi(result: ApiResult<ScanResultDto>): ScanApi {
  return {
    resolveScan: vi.fn().mockResolvedValue(result)
  };
}

describe('盘点与扫码页面状态', () => {
  it('盘点 view-model 覆盖 preparing/open/closed 并标记未结算盘点行', () => {
    const preparing = createStocktakeViewState(
      detail({ stocktake: { state: 'preparing' }, lines: [line(), line({ id: 'line-2' })] })
    );
    expect(preparing.phase).toBe('preparing');
    expect(preparing.canClose).toBe(false);
    expect(preparing.summary.pendingLineCount).toBe(2);

    const opened = createStocktakeViewState(
      detail({
        stocktake: { state: 'open' },
        lines: [line({ countedAtomic: 250, commandId: 'count-1' }), line({ id: 'line-2' })]
      })
    );
    expect(opened.phase).toBe('open');
    expect(opened.lines[0]).toMatchObject({ counted: true, statusLabel: '已结算' });
    expect(opened.lines[1]).toMatchObject({ counted: false, statusLabel: '待实盘' });
    expect(opened.summary.pendingLineCount).toBe(1);

    const closed = createStocktakeViewState(
      detail({
        stocktake: { state: 'closed', closedAt: '2026-08-26T09:00:00.000Z', remainingLineCount: 0 },
        lines: [line({ countedAtomic: 250, commandId: 'count-1' })]
      })
    );
    expect(closed.phase).toBe('closed');
    expect(closed.canClose).toBe(false);
    expect(closed.closeDisabledReason).toContain('已关闭');
  });

  it('盘点行使用物料、追踪码、库位与格式化数量，不展示内部版本', () => {
    const view = createStocktakeViewState(
      detail({
        stocktake: {
          scopeLocationId: 'location-1',
          scopeLocationName: 'A 区',
          scopeLocationPath: '主仓 / A 区'
        },
        lines: [
          {
            ...line(),
            partIpn: 'IPN-001',
            partName: '螺栓',
            partUnit: '个',
            trackingCode: 'B-001',
            locationName: 'A 区',
            locationPath: '主仓 / A 区',
            statusName: '在库',
            expectedQuantity: { quantityAtomic: 250, precision: 2, value: '2.50' }
          }
        ]
      })
    );

    expect(view.subtitle).toBe('范围库位：主仓 / A 区');
    expect(view.lines[0]).toMatchObject({
      title: 'IPN-001',
      subtitle: '螺栓 · B-001 · 主仓 / A 区',
      value: '2.50 个',
      metadata: [
        { label: '账面数量', value: '2.50 个' },
        { label: '实盘数量', value: '待填写' },
        { label: '库存状态', value: '在库' }
      ]
    });
  });

  it('准备中的盘点先 get 再 resumeOpen，之后刷新详情', async () => {
    const api = createStocktakeApi();
    vi.mocked(api.getStocktake)
      .mockResolvedValueOnce(ok(detail({ stocktake: { state: 'preparing' } })))
      .mockResolvedValueOnce(ok(detail({ stocktake: { state: 'open' } })));
    vi.mocked(api.resumeOpenStocktake).mockResolvedValue({
      ok: true,
      data: stocktake({ state: 'open', remainingLineCount: 1 }),
      requestId: 'resume-request-1'
    });

    const result = await openOrResumeStocktake(api, { stocktakeId: 'stocktake-1' });

    expect(vi.mocked(api.getStocktake)).toHaveBeenNthCalledWith(1, { stocktakeId: 'stocktake-1' });
    expect(vi.mocked(api.resumeOpenStocktake)).toHaveBeenCalledWith({
      payload: { stocktakeId: 'stocktake-1' }
    });
    expect(vi.mocked(api.getStocktake)).toHaveBeenNthCalledWith(2, { stocktakeId: 'stocktake-1' });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.view.phase).toBe('open');
  });

  it('逐行实盘沿用 requestId，并在未结算时拒绝关闭', async () => {
    const openDetail = detail({
      stocktake: { state: 'open', version: 4, remainingLineCount: 1 },
      lines: [line({ expectedVersion: 9 })]
    });
    const api = createStocktakeApi({
      countStocktakeLine: vi
        .fn()
        .mockResolvedValue(Object.assign(ok(countResult()), { requestId: 'count-request-1' })),
      getStocktake: vi.fn().mockResolvedValue(
        ok(
          detail({
            stocktake: { state: 'open', version: 5, remainingLineCount: 0 },
            lines: [line({ expectedVersion: 9, countedAtomic: 250, commandId: 'count-request-1' })]
          })
        )
      ),
      closeStocktake: vi.fn()
    });

    const counted = await countStocktakeLineAndRefresh(api, {
      stocktakeId: 'stocktake-1',
      lineId: 'line-1',
      quantity: '2.50',
      reason: '逐行实盘',
      requestId: 'count-request-1'
    });
    expect(vi.mocked(api.countStocktakeLine)).toHaveBeenCalledWith({
      requestId: 'count-request-1',
      payload: {
        stocktakeId: 'stocktake-1',
        stocktakeLineId: 'line-1',
        quantity: '2.50',
        reason: '逐行实盘'
      }
    });
    expect(counted.ok).toBe(true);
    if (counted.ok) expect(counted.requestId).toBe('count-request-1');

    const closeRejected = await closeStocktakeSession(api, createStocktakeViewState(openDetail));
    expect(closeRejected).toEqual({
      ok: false,
      error: { code: 'STATE_CONFLICT', message: '仍有未结算盘点行，不能关闭盘点' }
    });
    expect(vi.mocked(api.closeStocktake)).not.toHaveBeenCalled();
  });

  it('从库存项详情进入盘点时复用已有盘点行，不重复创建', async () => {
    const view = createStocktakeViewState(
      detail({ lines: [line({ stockItemId: 'stock-item-1' })] })
    );
    const api = createStocktakeApi();

    const result = await ensureStocktakeItem(api, view, 'stock-item-1');

    expect(result).toMatchObject({ ok: true, view, lineId: 'line-1', created: false });
    expect(vi.mocked(api.createStocktakeLine)).not.toHaveBeenCalled();
  });

  it('从库存项详情进入空盘点时自动创建盘点行并刷新', async () => {
    const view = createStocktakeViewState(detail({ lines: [] }));
    const api = createStocktakeApi({
      createStocktakeLine: vi.fn().mockResolvedValue({
        ok: true,
        data: line({ stockItemId: 'stock-item-2' }),
        requestId: 'create-line-1'
      }),
      getStocktake: vi
        .fn()
        .mockResolvedValue(ok(detail({ lines: [line({ stockItemId: 'stock-item-2' })] })))
    });

    const result = await ensureStocktakeItem(api, view, 'stock-item-2');

    expect(vi.mocked(api.createStocktakeLine)).toHaveBeenCalledWith({
      payload: { stocktakeId: 'stocktake-1', stockItemId: 'stock-item-2' }
    });
    expect(result).toMatchObject({ ok: true, lineId: 'line-1', created: true });
  });

  it('扫码失败时切到手工输入，解析结果只跳转库存实体或物料详情', async () => {
    const manual = applyScannedCode(createScanViewState(), null);
    expect(manual.mode).toBe('manual');
    expect(manual.errorMessage).toContain('手工');

    const stockItemResult = await resolveScanCode(
      createScanApi(ok({ kind: 'stockItem', id: 'stock-1' })),
      ' STOCK-1 '
    );
    expect(stockItemResult).toMatchObject({
      ok: true,
      code: 'STOCK-1',
      navigationUrl: '/pages/stock-item/index?id=stock-1',
      result: { kind: 'stockItem', id: 'stock-1' }
    });

    const partResult = applyScanResult(createScanViewState(), ok({ kind: 'part', id: 'part-1' }));
    expect(partResult.navigationUrl).toBe('/pages/part/index?id=part-1');
    expect(partResult.errorMessage).toBe('');
  });

  it('NOT_FOUND、AUTH_FORBIDDEN、STATE_CONFLICT 在扫码页内展示，不猜测扣减对象', async () => {
    for (const error of [
      fail('NOT_FOUND', '条码未找到'),
      fail('AUTH_FORBIDDEN', '无查看权限'),
      fail('STATE_CONFLICT', '条码对应多个实体')
    ]) {
      const api = createScanApi(error);
      const resolved = await resolveScanCode(api, 'CODE-1');
      expect(resolved.ok).toBe(false);
      if (!resolved.ok) {
        expect(resolved.error.code).toBe(error.error.code);
      }

      const nextState = applyScanResult(createScanViewState(), error);
      expect(nextState.mode).toBe('manual');
      expect(nextState.errorCode).toBe(error.error.code);
      expect(nextState.errorMessage).toBe(error.error.message);
      expect(nextState.navigationUrl).toBe('');
    }
  });
});
