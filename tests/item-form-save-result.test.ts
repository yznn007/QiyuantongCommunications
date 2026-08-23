import { describe, expect, it } from 'vitest';
import { itemIconWasPersisted } from '../miniprogram/pages/item-form/save-result';

describe('物品图标保存结果', () => {
  it('云端回传所选图标时视为保存成功', () => {
    expect(itemIconWasPersisted('laptop', { iconName: 'laptop' })).toBe(true);
  });

  it('云端缺少图标字段时识别为旧版本', () => {
    expect(itemIconWasPersisted('laptop', {})).toBe(false);
  });

  it('云端回退默认图标时不误报成功', () => {
    expect(itemIconWasPersisted('laptop', { iconName: 'layers' })).toBe(false);
  });
});
