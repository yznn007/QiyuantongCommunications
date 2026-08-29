export type ColorMode = 'light' | 'dark';
export type InterfaceDensity = 'compact' | 'standard' | 'large';

export interface AppearanceSettings {
  version: 1;
  brandColor: string;
  colorMode: ColorMode;
  density: InterfaceDensity;
}

export interface AppearancePresentation {
  settings: AppearanceSettings;
  style: string;
  topInsetPx: number;
  modeLabel: string;
  densityLabel: string;
}

interface StorageLike {
  getStorageSync(key: string): unknown;
  setStorageSync(key: string, value: unknown): void;
}

interface WindowInfoLike {
  statusBarHeight?: number;
}

interface MenuRectLike {
  top?: number;
  bottom?: number;
}

interface DensityTokens {
  pagePadding: number;
  cardPadding: number;
  cardRadius: number;
  titleSize: number;
  sectionSize: number;
  bodySize: number;
  smallSize: number;
  controlHeight: number;
  numberLg: number;
  numberXl: number;
}

export const APPEARANCE_STORAGE_KEY = 'qyt:appearance:v1';
export const DEFAULT_APPEARANCE: AppearanceSettings = {
  version: 1,
  brandColor: '#03a9f4',
  colorMode: 'light',
  density: 'standard'
};

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const COLOR_MODES: readonly ColorMode[] = ['light', 'dark'];
const DENSITIES: readonly InterfaceDensity[] = ['compact', 'standard', 'large'];
const DENSITY_TOKENS: Record<InterfaceDensity, DensityTokens> = {
  compact: {
    pagePadding: 20,
    cardPadding: 20,
    cardRadius: 16,
    titleSize: 30,
    sectionSize: 28,
    bodySize: 24,
    smallSize: 20,
    controlHeight: 72,
    numberLg: 44,
    numberXl: 56
  },
  standard: {
    pagePadding: 28,
    cardPadding: 28,
    cardRadius: 24,
    titleSize: 36,
    sectionSize: 30,
    bodySize: 26,
    smallSize: 22,
    controlHeight: 80,
    numberLg: 52,
    numberXl: 64
  },
  large: {
    pagePadding: 34,
    cardPadding: 34,
    cardRadius: 28,
    titleSize: 42,
    sectionSize: 34,
    bodySize: 30,
    smallSize: 24,
    controlHeight: 92,
    numberLg: 60,
    numberXl: 72
  }
};

const MODE_LABELS: Record<ColorMode, string> = { light: '浅色', dark: '深色' };
const DENSITY_LABELS: Record<InterfaceDensity, string> = {
  compact: '紧凑',
  standard: '标准',
  large: '大号'
};

function defaultAppearance(): AppearanceSettings {
  return { ...DEFAULT_APPEARANCE };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function normalizeAppearance(value: unknown): AppearanceSettings {
  if (!isRecord(value)) return defaultAppearance();
  const brandColor = typeof value.brandColor === 'string' ? value.brandColor.toLowerCase() : '';
  if (
    value.version !== 1 ||
    !HEX_COLOR.test(brandColor) ||
    !COLOR_MODES.includes(value.colorMode as ColorMode) ||
    !DENSITIES.includes(value.density as InterfaceDensity)
  ) {
    return defaultAppearance();
  }
  return {
    version: 1,
    brandColor,
    colorMode: value.colorMode as ColorMode,
    density: value.density as InterfaceDensity
  };
}

function parseHex(color: string): [number, number, number] {
  return [
    Number.parseInt(color.slice(1, 3), 16),
    Number.parseInt(color.slice(3, 5), 16),
    Number.parseInt(color.slice(5, 7), 16)
  ];
}

function toHex(value: number): string {
  return Math.round(Math.max(0, Math.min(255, value)))
    .toString(16)
    .padStart(2, '0');
}

function readableForeground(color: string): '#000000' | '#ffffff' {
  const [red, green, blue] = parseHex(color);
  const yiq = red * 0.299 + green * 0.587 + blue * 0.114;
  return yiq >= 128 ? '#000000' : '#ffffff';
}

export function mixHex(color: string, target: string, ratio: number): string {
  const sourceRgb = parseHex(color);
  const targetRgb = parseHex(target);
  const safeRatio = Math.max(0, Math.min(1, ratio));
  return `#${sourceRgb
    .map((channel, index) => toHex(channel + ((targetRgb[index] ?? channel) - channel) * safeRatio))
    .join('')}`;
}

export function calculateTopInset(
  windowInfo: WindowInfoLike = {},
  menuRect?: MenuRectLike
): number {
  if (
    menuRect &&
    typeof menuRect.top === 'number' &&
    typeof menuRect.bottom === 'number' &&
    menuRect.bottom > menuRect.top
  ) {
    return Math.round(menuRect.bottom + 8);
  }
  const statusBarHeight =
    typeof windowInfo.statusBarHeight === 'number' && windowInfo.statusBarHeight > 0
      ? windowInfo.statusBarHeight
      : 20;
  return Math.round(statusBarHeight + 44);
}

function declaration(name: string, value: string | number): string {
  return `${name}:${String(value)}`;
}

function rpx(value: number): string {
  return `${String(value)}rpx`;
}

export function buildAppearancePresentation(
  rawSettings: unknown,
  windowInfo: WindowInfoLike = {},
  menuRect?: MenuRectLike
): AppearancePresentation {
  const settings = normalizeAppearance(rawSettings);
  const density = DENSITY_TOKENS[settings.density];
  const dark = settings.colorMode === 'dark';
  const brandDeep = mixHex(settings.brandColor, '#000000', dark ? 0.12 : 0.26);
  const brandSoft = mixHex(settings.brandColor, dark ? '#1b2430' : '#ffffff', dark ? 0.72 : 0.9);
  const accent = mixHex(settings.brandColor, '#00a89c', 0.58);
  const accentSoft = mixHex(accent, dark ? '#172823' : '#ffffff', dark ? 0.76 : 0.88);
  const palette = dark
    ? {
        bg: '#101318',
        surface: '#1b2028',
        surfaceMuted: '#242b35',
        text: '#f3f6fa',
        muted: '#a6b0bf',
        border: '#343d49',
        danger: '#ff747c',
        dangerSoft: '#3a2025',
        warning: '#f3ad45'
      }
    : {
        bg: '#f3f6fa',
        surface: '#ffffff',
        surfaceMuted: '#f7f9fc',
        text: '#16233a',
        muted: '#6d7b91',
        border: '#dce4ee',
        danger: '#c9353e',
        dangerSoft: '#fff2f2',
        warning: '#c47a00'
      };
  const brandLightActive = mixHex(settings.brandColor, palette.surface, dark ? 0.6 : 0.8);
  const brandDisabled = mixHex(settings.brandColor, palette.surface, dark ? 0.48 : 0.58);
  const dangerActive = mixHex(palette.danger, '#000000', dark ? 0.08 : 0.18);
  const dangerDisabled = mixHex(palette.danger, palette.surface, dark ? 0.46 : 0.56);
  const variables = [
    declaration('--qyt-brand', settings.brandColor),
    declaration('--qyt-brand-deep', brandDeep),
    declaration('--qyt-brand-soft', brandSoft),
    declaration('--qyt-accent', accent),
    declaration('--qyt-accent-soft', accentSoft),
    declaration('--qyt-bg', palette.bg),
    declaration('--qyt-surface', palette.surface),
    declaration('--qyt-surface-muted', palette.surfaceMuted),
    declaration('--qyt-text', palette.text),
    declaration('--qyt-muted', palette.muted),
    declaration('--qyt-border', palette.border),
    declaration('--qyt-danger', palette.danger),
    declaration('--qyt-danger-soft', palette.dangerSoft),
    declaration('--qyt-warning', palette.warning),
    declaration('--qyt-page-padding', rpx(density.pagePadding)),
    declaration('--qyt-card-padding', rpx(density.cardPadding)),
    declaration('--qyt-card-radius', rpx(density.cardRadius)),
    declaration('--qyt-title-size', rpx(density.titleSize)),
    declaration('--qyt-section-size', rpx(density.sectionSize)),
    declaration('--qyt-body-size', rpx(density.bodySize)),
    declaration('--qyt-small-size', rpx(density.smallSize)),
    declaration('--qyt-control-height', rpx(density.controlHeight)),
    declaration('--qyt-number-lg', rpx(density.numberLg)),
    declaration('--qyt-number-xl', rpx(density.numberXl)),
    declaration('--qyt-space-sm', rpx(Math.round(density.pagePadding * 0.5))),
    declaration('--qyt-space-md', rpx(density.pagePadding)),
    declaration('--qyt-space-lg', rpx(Math.round(density.pagePadding * 1.5))),
    declaration('--td-brand-color', settings.brandColor),
    declaration('--td-brand-color-focus', brandSoft),
    declaration('--td-brand-color-active', brandDeep),
    declaration('--td-brand-color-disabled', brandDisabled),
    declaration('--td-brand-color-light', brandSoft),
    declaration('--td-brand-color-light-active', brandLightActive),
    declaration('--td-primary-color-1', brandSoft),
    declaration('--td-primary-color-2', brandLightActive),
    declaration('--td-primary-color-3', brandDisabled),
    declaration('--td-primary-color-7', settings.brandColor),
    declaration('--td-primary-color-8', brandDeep),
    declaration('--td-bg-color-page', palette.bg),
    declaration('--td-bg-color-container', palette.surface),
    declaration('--td-bg-color-secondarycontainer', palette.surfaceMuted),
    declaration('--td-bg-color-component', palette.surfaceMuted),
    declaration('--td-bg-color-container-active', palette.surfaceMuted),
    declaration('--td-bg-color-secondarycontainer-active', palette.surface),
    declaration('--td-bg-color-component-active', palette.border),
    declaration('--td-text-color-primary', palette.text),
    declaration('--td-text-color-secondary', palette.muted),
    declaration('--td-text-color-placeholder', palette.muted),
    declaration('--td-text-color-disabled', palette.muted),
    declaration('--td-text-color-brand', settings.brandColor),
    declaration('--td-text-color-link', settings.brandColor),
    declaration('--td-error-color', palette.danger),
    declaration('--td-error-color-active', dangerActive),
    declaration('--td-error-color-disabled', dangerDisabled),
    declaration('--td-error-color-light', palette.dangerSoft),
    declaration('--td-error-color-light-active', palette.dangerSoft),
    declaration('--td-border-level-1-color', palette.border),
    declaration('--td-border-level-2-color', palette.border),
    declaration('--td-component-stroke', palette.border),
    declaration('--td-component-border', palette.border),
    declaration('--td-tab-bar-active-color', settings.brandColor),
    declaration('--td-tab-bar-active-bg', brandSoft)
  ];
  return {
    settings,
    style: `${variables.join(';')};`,
    topInsetPx: calculateTopInset(windowInfo, menuRect),
    modeLabel: MODE_LABELS[settings.colorMode],
    densityLabel: DENSITY_LABELS[settings.density]
  };
}

function defaultStorage(): StorageLike | undefined {
  return typeof wx === 'undefined' ? undefined : wx;
}

export function readAppearance(
  storage: StorageLike | undefined = defaultStorage()
): AppearanceSettings {
  if (!storage) return defaultAppearance();
  try {
    return normalizeAppearance(storage.getStorageSync(APPEARANCE_STORAGE_KEY));
  } catch {
    return defaultAppearance();
  }
}

export function writeAppearance(
  settings: unknown,
  storage: StorageLike | undefined = defaultStorage()
): AppearanceSettings {
  const normalized = normalizeAppearance(settings);
  if (!storage) return normalized;
  try {
    storage.setStorageSync(APPEARANCE_STORAGE_KEY, normalized);
  } catch {
    return normalized;
  }
  return normalized;
}

function currentWindowInfo(): WindowInfoLike {
  if (typeof wx === 'undefined' || typeof wx.getWindowInfo !== 'function') return {};
  try {
    return wx.getWindowInfo();
  } catch {
    return {};
  }
}

function currentMenuRect(): MenuRectLike | undefined {
  if (typeof wx === 'undefined' || typeof wx.getMenuButtonBoundingClientRect !== 'function') {
    return undefined;
  }
  try {
    return wx.getMenuButtonBoundingClientRect();
  } catch {
    return undefined;
  }
}

export function currentAppearancePresentation(): AppearancePresentation {
  return buildAppearancePresentation(readAppearance(), currentWindowInfo(), currentMenuRect());
}

export function syncAppearance(
  target: { setData(data: Record<string, unknown>): void },
  includeTopInset = false
): AppearancePresentation {
  const presentation = currentAppearancePresentation();
  target.setData({
    appearanceStyle: presentation.style,
    appearanceSettings: presentation.settings,
    appearanceModeLabel: presentation.modeLabel,
    appearanceDensityLabel: presentation.densityLabel,
    ...(includeTopInset ? { topInsetPx: presentation.topInsetPx } : {})
  });
  if (typeof wx !== 'undefined' && typeof wx.setNavigationBarColor === 'function') {
    void wx.setNavigationBarColor({
      frontColor: readableForeground(presentation.settings.brandColor),
      backgroundColor: presentation.settings.brandColor,
      animation: { duration: 180, timingFunc: 'easeIn' }
    });
  }
  if (typeof wx !== 'undefined' && typeof wx.setBackgroundColor === 'function') {
    const backgroundColor = presentation.settings.colorMode === 'dark' ? '#101318' : '#f3f6fa';
    void wx.setBackgroundColor({
      backgroundColor,
      backgroundColorTop: backgroundColor,
      backgroundColorBottom: backgroundColor
    });
  }
  return presentation;
}
