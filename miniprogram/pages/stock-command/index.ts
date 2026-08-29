import type {
  AdjustStockPayload,
  ChangeStockPayload,
  CountStocktakePayload,
  MergeStockPayload,
  PartDto,
  ReceiveStockPayload,
  StockCommandKind,
  StockCommandKind as StockCommandKindAlias,
  StockItemDto,
  StockLocationDto,
  StockStatusDto,
  TransferStockPayload
} from '../../models/core-api';
import { coreInventoryApi } from '../../services/core-inventory-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import { routes } from '../../utils/routes';
import {
  beginStockCommandSubmit,
  buildStockCommandPayload,
  createStockCommandState,
  finishStockCommandSubmit,
  validateStockCommand,
  type StockCommandField,
  type StockCommandState
} from './command-view-model';

type FieldKey = Exclude<StockCommandField, 'sources'>;
type CommandBuildResult = ReturnType<typeof buildStockCommandPayload>;
type CommandPayload = Extract<CommandBuildResult, { ok: true }>['payload'];

const initialAppearance = currentAppearancePresentation();
const KINDS: StockCommandKind[] = [
  'receive',
  'add',
  'remove',
  'transfer',
  'adjust',
  'merge',
  'count'
];

interface CommandContext {
  title: string;
  subtitle: string;
  description: string;
  image: string;
  status: string;
  statusTheme: string;
}

interface MergeCandidate {
  id: string;
  label: string;
  content: string;
  expectedVersion: number;
}

interface PickerFieldChangeEvent {
  detail: { value: string; label: string };
}

function contextForPart(part: PartDto, description = ''): CommandContext {
  return {
    title: part.ipn || part.name,
    subtitle: part.name,
    description: description || part.description,
    image: part.imageFileId ?? '',
    status: '',
    statusTheme: 'default'
  };
}

function mergeCandidate(item: StockItemDto, unit: string): MergeCandidate {
  const tracking = item.serialNumber ?? item.batchCode ?? '未追踪库存';
  return {
    id: item.id,
    label: (item.partIpn ?? item.partName ?? '库存项') + ' · ' + tracking,
    content:
      (item.locationPath ?? item.locationName ?? '未命名库位') +
      ' · ' +
      item.quantity.value +
      ' ' +
      unit,
    expectedVersion: item.version
  };
}

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    loading: true,
    errorMessage: '',
    title: '',
    context: null as CommandContext | null,
    state: null as StockCommandState | null,
    needsPart: false,
    parts: [] as PartDto[],
    nextPartCursor: '',
    loadingMoreParts: false,
    locations: [] as StockLocationDto[],
    nextLocationCursor: '',
    loadingMoreLocations: false,
    statuses: [] as StockStatusDto[],
    mergeCandidates: [] as MergeCandidate[],
    mergeSourceIds: [] as string[],
    nextMergeCandidateCursor: '',
    loadingMoreMergeCandidates: false,
    mergePartId: '',
    mergeStatusCode: '',
    mergeBatchCode: '',
    mergeUnit: '',
    presetLocationId: '',
    selectedPartId: '',
    selectedPartName: '',
    selectedLocationName: '',
    selectedStatusName: '',
    selectedTargetLocationName: '',
    errors: {} as Partial<Record<FieldKey | 'sources' | 'form', string>>,
    fieldLabels: {
      locationId: '库位',
      statusCode: '库存状态',
      quantity: '数量',
      batchCode: '批次号',
      serialNumber: '序列号',
      toLocationId: '目标库位',
      reason: '原因',
      note: '备注'
    } as Record<FieldKey, string>
  },

  onLoad(options: Record<string, string | undefined>) {
    const kind = KINDS.find((item) => item === options.kind);
    const titles: Record<StockCommandKindAlias, string> = {
      receive: '收货',
      add: '入库增加',
      remove: '出库扣减',
      transfer: '转移库位',
      adjust: '调整数量',
      merge: '合并库存',
      count: '盘点计数'
    };
    this.setData({ title: kind ? titles[kind] : '库存操作' });
    void this.initialize(options, kind);
  },

  onShow() {
    syncAppearance(this);
  },

  async onBack() {
    await wx.navigateBack({});
  },

  async initialize(options: Record<string, string | undefined>, kind?: StockCommandKind) {
    try {
      if (!kind) throw new Error('库存操作类型无效');
      const [locationResult, statusResult] = await Promise.all([
        coreInventoryApi.listLocationsPage({ includeAll: true, limit: 50 }),
        coreInventoryApi.listStatuses({})
      ]);
      if (!locationResult.ok) throw new Error(locationResult.error.message);
      if (!statusResult.ok) throw new Error(statusResult.error.message);
      const statuses = statusResult.data;
      const defaultStatus = statuses.find((item) => item.isDefault) ?? statuses[0];
      const presetLocation = locationResult.data.items.find(
        (item) => item.id === options.locationId
      );

      this.setData({
        locations: locationResult.data.items,
        nextLocationCursor: locationResult.data.nextCursor ?? '',
        statuses,
        selectedLocationName: presetLocation?.name ?? '',
        selectedStatusName: defaultStatus?.name ?? ''
      });

      if (kind === 'receive') {
        let selectedPart: PartDto | undefined;
        let parts: PartDto[] = [];
        if (options.partId) {
          const partResult = await coreInventoryApi.getPart({ id: options.partId });
          if (!partResult.ok) throw new Error(partResult.error.message);
          selectedPart = partResult.data.part;
        } else {
          const partResult = await coreInventoryApi.listPartsPage({ limit: 50 });
          if (!partResult.ok) throw new Error(partResult.error.message);
          parts = partResult.data.items;
          this.setData({ nextPartCursor: partResult.data.nextCursor ?? '' });
        }

        this.setData({
          parts,
          needsPart: !selectedPart,
          presetLocationId: options.locationId ?? '',
          selectedPartId: selectedPart?.id ?? '',
          selectedPartName: selectedPart?.name ?? ''
        });
        if (selectedPart) {
          const state = createStockCommandState({
            kind,
            trackingMode: selectedPart.trackingMode,
            precision: selectedPart.quantityPrecision,
            partId: selectedPart.id
          });
          this.setData({
            loading: false,
            context: contextForPart(selectedPart, '收货到库存'),
            state: {
              ...state,
              values: {
                locationId: options.locationId ?? '',
                statusCode: defaultStatus?.code ?? '',
                ...(selectedPart.trackingMode === 'serial' ? { quantity: '1' } : {})
              }
            }
          });
        } else {
          this.setData({ loading: false });
        }
        return;
      }

      if (!options.stockItemId) throw new Error('未找到要操作的库存项');
      const detailResult = await coreInventoryApi.getStockItem({ id: options.stockItemId });
      if (!detailResult.ok) throw new Error(detailResult.error.message);
      const detail = detailResult.data;
      if (detail.part.trackingMode === 'serial' && (kind === 'add' || kind === 'merge')) {
        throw new Error('序列号库存不支持增加或合并，请使用收货创建独立库存实体');
      }
      const context: CommandContext = {
        title: detail.part.ipn || detail.part.name,
        subtitle: detail.part.name,
        description:
          (detail.stockItem.serialNumber
            ? '序列号 ' + detail.stockItem.serialNumber
            : detail.stockItem.batchCode
              ? '批次 ' + detail.stockItem.batchCode
              : detail.location.name) +
          ' · ' +
          detail.stockItem.quantity.value +
          ' ' +
          detail.part.unit,
        image: detail.part.imageFileId ?? '',
        status: detail.status.name,
        statusTheme: detail.status.isAvailable ? 'success' : 'warning'
      };

      if (kind === 'count') {
        if (!options.stocktakeId || !options.stocktakeLineId) throw new Error('缺少盘点行信息');
        const stocktakeResult = await coreInventoryApi.getStocktake({
          stocktakeId: options.stocktakeId
        });
        if (!stocktakeResult.ok) throw new Error(stocktakeResult.error.message);
        const line = stocktakeResult.data.lines.find((item) => item.id === options.stocktakeLineId);
        if (!line) throw new Error('盘点行不存在');
        this.setData({
          loading: false,
          context,
          state: createStockCommandState({
            kind,
            trackingMode: detail.part.trackingMode,
            precision: detail.part.quantityPrecision,
            stockItemId: line.stockItemId,
            stocktakeId: options.stocktakeId,
            stocktakeLineId: line.id,
            stocktakeLineExpectedVersion: line.expectedVersion
          })
        });
        return;
      }

      let state = createStockCommandState({
        kind,
        trackingMode: detail.part.trackingMode,
        precision: detail.part.quantityPrecision,
        stockItemId: detail.stockItem.id,
        stockItemVersion: detail.stockItem.version,
        availableQuantityAtomic: BigInt(detail.stockItem.quantityAtomic),
        statusAvailable: detail.status.isAvailable
      });
      let candidates: MergeCandidate[] = [];
      let mergeSourceIds: string[] = [];
      let nextMergeCandidateCursor = '';
      if (kind === 'merge') {
        const candidatesResult = await coreInventoryApi.listStockItemsPage({
          partId: detail.part.id,
          statusCode: detail.stockItem.statusCode,
          limit: 50
        });
        if (!candidatesResult.ok) throw new Error(candidatesResult.error.message);
        const matchingCandidates = candidatesResult.data.items
          .filter(
            (item) =>
              detail.part.trackingMode !== 'batch' || item.batchCode === detail.stockItem.batchCode
          )
          .map((item) => mergeCandidate(item, detail.part.unit));
        const currentCandidate = mergeCandidate(detail.stockItem, detail.part.unit);
        candidates = [
          currentCandidate,
          ...matchingCandidates.filter((item) => item.id !== currentCandidate.id)
        ];
        mergeSourceIds = [detail.stockItem.id];
        nextMergeCandidateCursor = candidatesResult.data.nextCursor ?? '';
        state = {
          ...state,
          values: { ...state.values, toLocationId: detail.location.id },
          sources: [
            {
              stockItemId: detail.stockItem.id,
              expectedVersion: String(detail.stockItem.version)
            }
          ]
        };
      } else if (kind === 'adjust') {
        state = {
          ...state,
          values: { ...state.values, quantity: detail.stockItem.quantity.value }
        };
      }
      this.setData({
        loading: false,
        context,
        state,
        mergeCandidates: candidates,
        mergeSourceIds,
        nextMergeCandidateCursor,
        mergePartId: kind === 'merge' ? detail.part.id : '',
        mergeStatusCode: kind === 'merge' ? detail.stockItem.statusCode : '',
        mergeBatchCode: kind === 'merge' ? (detail.stockItem.batchCode ?? '') : '',
        mergeUnit: kind === 'merge' ? detail.part.unit : '',
        selectedTargetLocationName: kind === 'merge' ? detail.location.name : ''
      });
    } catch (error) {
      this.setData({
        loading: false,
        errorMessage: error instanceof Error ? error.message : '初始化失败'
      });
    }
  },

  setValues(patch: Partial<Record<FieldKey, string>>) {
    const state = this.data.state;
    if (!state) return;
    this.setData({ state: { ...state, values: { ...state.values, ...patch } }, errors: {} });
  },

  onFieldInput(event: WechatMiniprogram.Input) {
    const field = String(event.currentTarget.dataset.field ?? '') as FieldKey;
    this.setValues({ [field]: event.detail.value } as Partial<Record<FieldKey, string>>);
  },

  onPartChange(event: PickerFieldChangeEvent) {
    const selectedPart = this.data.parts.find((item) => item.id === event.detail.value);
    if (!selectedPart) return;
    const state = createStockCommandState({
      kind: 'receive',
      trackingMode: selectedPart.trackingMode,
      precision: selectedPart.quantityPrecision,
      partId: selectedPart.id
    });
    const defaultStatus =
      this.data.statuses.find((item) => item.isDefault) ?? this.data.statuses[0];
    this.setData({
      needsPart: false,
      selectedPartId: selectedPart.id,
      selectedPartName: selectedPart.name,
      context: contextForPart(selectedPart, '收货到库存'),
      state: {
        ...state,
        values: {
          locationId: this.data.presetLocationId,
          statusCode: defaultStatus?.code ?? '',
          ...(selectedPart.trackingMode === 'serial' ? { quantity: '1' } : {})
        }
      }
    });
  },

  async onLoadMoreParts() {
    if (!this.data.nextPartCursor || this.data.loadingMoreParts) return;
    this.setData({ loadingMoreParts: true });
    const result = await coreInventoryApi.listPartsPage({
      cursor: this.data.nextPartCursor,
      limit: 50
    });
    if (!result.ok) {
      this.setData({ loadingMoreParts: false });
      await wx.showToast({ title: result.error.message, icon: 'none' });
      return;
    }
    const existingIds = new Set(this.data.parts.map((part) => part.id));
    this.setData({
      parts: [...this.data.parts, ...result.data.items.filter((part) => !existingIds.has(part.id))],
      nextPartCursor: result.data.nextCursor ?? '',
      loadingMoreParts: false
    });
  },

  async onLoadMoreLocations() {
    if (!this.data.nextLocationCursor || this.data.loadingMoreLocations) return;
    this.setData({ loadingMoreLocations: true });
    const result = await coreInventoryApi.listLocationsPage({
      includeAll: true,
      cursor: this.data.nextLocationCursor,
      limit: 50
    });
    if (!result.ok) {
      this.setData({ loadingMoreLocations: false });
      await wx.showToast({ title: result.error.message, icon: 'none' });
      return;
    }
    const existingIds = new Set(this.data.locations.map((location) => location.id));
    this.setData({
      locations: [
        ...this.data.locations,
        ...result.data.items.filter((location) => !existingIds.has(location.id))
      ],
      nextLocationCursor: result.data.nextCursor ?? '',
      loadingMoreLocations: false
    });
  },

  async onLoadMoreMergeCandidates() {
    if (
      !this.data.nextMergeCandidateCursor ||
      this.data.loadingMoreMergeCandidates ||
      !this.data.mergePartId ||
      !this.data.mergeStatusCode
    ) {
      return;
    }
    this.setData({ loadingMoreMergeCandidates: true });
    const result = await coreInventoryApi.listStockItemsPage({
      partId: this.data.mergePartId,
      statusCode: this.data.mergeStatusCode,
      cursor: this.data.nextMergeCandidateCursor,
      limit: 50
    });
    if (!result.ok) {
      this.setData({ loadingMoreMergeCandidates: false });
      await wx.showToast({ title: result.error.message, icon: 'none' });
      return;
    }
    const existingIds = new Set(this.data.mergeCandidates.map((item) => item.id));
    const matchingCandidates = result.data.items
      .filter((item) => !this.data.mergeBatchCode || item.batchCode === this.data.mergeBatchCode)
      .map((item) => mergeCandidate(item, this.data.mergeUnit))
      .filter((item) => !existingIds.has(item.id));
    this.setData({
      mergeCandidates: [...this.data.mergeCandidates, ...matchingCandidates],
      nextMergeCandidateCursor: result.data.nextCursor ?? '',
      loadingMoreMergeCandidates: false
    });
  },

  pickLocation(value: string, field: 'locationId' | 'toLocationId') {
    const item = this.data.locations.find((location) => location.id === value);
    if (!item?.id) return;
    this.setValues({ [field]: item.id });
    this.setData(
      field === 'locationId'
        ? { selectedLocationName: item.name }
        : { selectedTargetLocationName: item.name }
    );
  },

  onLocationChange(event: PickerFieldChangeEvent) {
    this.pickLocation(event.detail.value, 'locationId');
  },

  onToLocationChange(event: PickerFieldChangeEvent) {
    this.pickLocation(event.detail.value, 'toLocationId');
  },

  onStatusChange(event: PickerFieldChangeEvent) {
    const item = this.data.statuses.find((status) => status.code === event.detail.value);
    if (!item?.code) return;
    this.setValues({ statusCode: item.code });
    this.setData({ selectedStatusName: item.name });
  },

  onMergeSourcesChange(event: WechatMiniprogram.CustomEvent<{ value: Array<string | number> }>) {
    const state = this.data.state;
    if (!state) return;
    const selectedIds = event.detail.value.map(String);
    const selected = this.data.mergeCandidates.filter((item) => selectedIds.includes(item.id));
    this.setData({
      mergeSourceIds: selected.map((item) => item.id),
      state: {
        ...state,
        sources: selected.map((item) => ({
          stockItemId: item.id,
          expectedVersion: String(item.expectedVersion)
        }))
      },
      errors: {}
    });
  },

  async onSubmit() {
    const original = this.data.state;
    if (!original || original.submitting) return;
    const validated = validateStockCommand(original, {});
    if (!validated.ok) {
      this.setData({ errors: validated.errors });
      await wx.showToast({
        title: Object.values(validated.errors)[0] ?? '表单填写无效',
        icon: 'none'
      });
      return;
    }
    const built = buildStockCommandPayload(original, {
      ...validated.values,
      sources: original.sources
    });
    if (!built.ok) {
      this.setData({ errors: built.errors });
      await wx.showToast({
        title: Object.values(built.errors)[0] ?? '表单填写无效',
        icon: 'none'
      });
      return;
    }

    const prepared = beginStockCommandSubmit(original);
    this.setData({ state: prepared, errors: {} });
    const result = await this.submit(prepared.kind, built.payload, prepared.requestId ?? '');
    if (!result.ok) {
      this.setData({ state: finishStockCommandSubmit(this.data.state ?? prepared) });
      await wx.showToast({ title: result.message, icon: 'none' });
      return;
    }
    this.setData({ state: { ...finishStockCommandSubmit(prepared), requestId: undefined } });
    if (result.redirectUrl) await wx.redirectTo({ url: result.redirectUrl });
  },

  async submit(
    kind: StockCommandKind,
    payload: CommandPayload,
    requestId: string
  ): Promise<{ ok: true; redirectUrl?: string } | { ok: false; message: string }> {
    if (kind === 'receive') {
      const result = await coreInventoryApi.receive({
        requestId,
        payload: payload as ReceiveStockPayload
      });
      return result.ok
        ? { ok: true, redirectUrl: routes.stockItem(result.data.stockItem.id) }
        : { ok: false, message: result.error.message };
    }
    if (kind === 'add') {
      const result = await coreInventoryApi.add({
        requestId,
        payload: payload as ChangeStockPayload
      });
      return result.ok
        ? { ok: true, redirectUrl: routes.stockItem(result.data.stockItem.id) }
        : { ok: false, message: result.error.message };
    }
    if (kind === 'remove') {
      const result = await coreInventoryApi.remove({
        requestId,
        payload: payload as ChangeStockPayload
      });
      return result.ok
        ? { ok: true, redirectUrl: routes.stockItem(result.data.stockItem.id) }
        : { ok: false, message: result.error.message };
    }
    if (kind === 'transfer') {
      const result = await coreInventoryApi.transfer({
        requestId,
        payload: payload as TransferStockPayload
      });
      if (!result.ok) return { ok: false, message: result.error.message };
      const target = result.data.createdStockItem ?? result.data.stockItem;
      return { ok: true, redirectUrl: routes.stockItem(target.id) };
    }
    if (kind === 'adjust') {
      const result = await coreInventoryApi.adjust({
        requestId,
        payload: payload as AdjustStockPayload
      });
      return result.ok
        ? { ok: true, redirectUrl: routes.stockItem(result.data.stockItem.id) }
        : { ok: false, message: result.error.message };
    }
    if (kind === 'merge') {
      const result = await coreInventoryApi.merge({
        requestId,
        payload: payload as MergeStockPayload
      });
      return result.ok
        ? { ok: true, redirectUrl: routes.stockItem(result.data.stockItem.id) }
        : { ok: false, message: result.error.message };
    }
    const result = await coreInventoryApi.countStocktakeLine({
      requestId,
      payload: payload as CountStocktakePayload
    });
    return result.ok
      ? {
          ok: true,
          redirectUrl: '/pages/stocktake/index?id=' + encodeURIComponent(result.data.stocktake.id)
        }
      : { ok: false, message: result.error.message };
  }
});
