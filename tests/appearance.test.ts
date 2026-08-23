import { describe, expect, it } from 'vitest';

import {
  APPEARANCE_STORAGE_KEY,
  DEFAULT_APPEARANCE,
  buildAppearancePresentation,
  normalizeAppearance,
  readAppearance,
  writeAppearance
} from '../miniprogram/utils/appearance';

describe('本地外观设置', () => {
  it('非法本地数据回退标准默认值', () => {
    expect(
      normalizeAppearance({ version: 1, brandColor: 'red', colorMode: 'x', density: 'small' })
    ).toEqual(DEFAULT_APPEARANCE);
    expect(normalizeAppearance(undefined)).toEqual(DEFAULT_APPEARANCE);
  });

  it('保留有效主题并统一十六进制颜色大小写', () => {
    expect(
      normalizeAppearance({
        version: 1,
        brandColor: '#7C3AED',
        colorMode: 'dark',
        density: 'compact'
      })
    ).toEqual({
      version: 1,
      brandColor: '#7c3aed',
      colorMode: 'dark',
      density: 'compact'
    });
  });

  it('生成主题、密度和顶部安全区变量', () => {
    const value = buildAppearancePresentation(
      { version: 1, brandColor: '#7c3aed', colorMode: 'dark', density: 'compact' },
      { statusBarHeight: 47 },
      { top: 53, bottom: 85 }
    );

    expect(value.topInsetPx).toBe(93);
    expect(value.style).toContain('--qyt-brand:#7c3aed');
    expect(value.style).toContain('--qyt-page-padding:20rpx');
    expect(value.style).toContain('--qyt-bg:#101318');
    expect(value.style).toContain('--td-brand-color:#7c3aed');
    expect(value.style).toContain('--td-brand-color-light:');
    expect(value.style).toContain('--td-brand-color-active:');
    expect(value.style).toContain('--td-brand-color-disabled:');
    expect(value.modeLabel).toBe('深色');
    expect(value.densityLabel).toBe('紧凑');
  });

  it('胶囊信息不可用时按状态栏高度回退', () => {
    const value = buildAppearancePresentation(DEFAULT_APPEARANCE, { statusBarHeight: 24 });
    expect(value.topInsetPx).toBe(68);
  });

  it('通过固定版本键读写当前设备', () => {
    const values = new Map<string, unknown>();
    const storage = {
      getStorageSync: (key: string) => values.get(key),
      setStorageSync: (key: string, value: unknown) => values.set(key, value)
    };

    writeAppearance({ ...DEFAULT_APPEARANCE, density: 'large' }, storage);

    expect(values.has(APPEARANCE_STORAGE_KEY)).toBe(true);
    expect(readAppearance(storage).density).toBe('large');
  });

  it('读取异常时回退默认值', () => {
    const storage = {
      getStorageSync: () => {
        throw new Error('storage unavailable');
      },
      setStorageSync: () => undefined
    };

    expect(readAppearance(storage)).toEqual(DEFAULT_APPEARANCE);
  });
});
