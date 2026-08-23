export const DEFAULT_ITEM_ICON_NAME = 'layers';

export const ITEM_ICON_NAMES = [
  'layers',
  'desktop',
  'mobile',
  'camera',
  'keyboard',
  'router-wave',
  'server',
  'battery',
  'lightbulb',
  'tools',
  'watch',
  'vehicle',
  'store',
  'cart',
  'gift'
] as const;

export type ItemIconName = (typeof ITEM_ICON_NAMES)[number];

export function isItemIconName(value: unknown): value is ItemIconName {
  return typeof value === 'string' && (ITEM_ICON_NAMES as readonly string[]).includes(value);
}
