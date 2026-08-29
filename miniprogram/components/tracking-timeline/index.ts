import type { StockCommandKind, StockTrackingDto } from '../../models/core-api';

interface TrackingTimelineItem {
  id: string;
  title: string;
  subtitle: string;
  delta: string;
  quantity: string;
  location: string;
  actor: string;
  time: string;
  note: string;
  tone: 'positive' | 'negative' | 'neutral';
}

const KIND_LABELS: Record<StockCommandKind, string> = {
  receive: '收货入库',
  add: '增加库存',
  remove: '扣减库存',
  transfer: '转移库位',
  adjust: '调整数量',
  merge: '合并库存',
  count: '盘点结算'
};

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatTrackingTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return (
    String(date.getFullYear()) +
    '-' +
    pad(date.getMonth() + 1) +
    '-' +
    pad(date.getDate()) +
    ' ' +
    pad(date.getHours()) +
    ':' +
    pad(date.getMinutes())
  );
}

export function createTrackingTimelineItems(
  items: readonly StockTrackingDto[]
): TrackingTimelineItem[] {
  return items.map((item) => {
    const delta =
      item.delta?.value ??
      (item.deltaAtomic > 0 ? '增加' : item.deltaAtomic < 0 ? '减少' : '数量未变');
    const unit = item.unit ? ' ' + item.unit : '';
    const location =
      item.fromLocationPath && item.toLocationPath
        ? item.fromLocationPath + ' → ' + item.toLocationPath
        : (item.toLocationPath ?? item.fromLocationPath ?? '');
    const identity = [item.partIpn ?? item.partName, item.trackingCode].filter(Boolean).join(' · ');
    return {
      id: item.id,
      title: item.kindLabel ?? KIND_LABELS[item.kind],
      subtitle: identity,
      delta: item.delta ? delta + unit : delta,
      quantity:
        item.before && item.after ? item.before.value + ' → ' + item.after.value + unit : '',
      location,
      actor: item.actorName ?? '',
      time: formatTrackingTime(item.occurredAt),
      note: item.note,
      tone: item.deltaAtomic > 0 ? 'positive' : item.deltaAtomic < 0 ? 'negative' : 'neutral'
    };
  });
}

Component({
  properties: {
    items: {
      type: Array,
      value: [] as StockTrackingDto[]
    }
  },
  data: {
    viewItems: [] as TrackingTimelineItem[]
  },
  observers: {
    items(items: StockTrackingDto[]) {
      this.setData({ viewItems: createTrackingTimelineItems(items) });
    }
  }
});
