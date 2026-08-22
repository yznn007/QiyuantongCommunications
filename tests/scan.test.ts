import { describe, expect, it } from 'vitest';
import { parseInternalCode } from '../miniprogram/utils/scan';

describe('内部二维码解析', () => {
  it('解析带版本的物品和设备二维码', () => {
    expect(parseInternalCode('qyt:v1:item:item_1')).toEqual({ kind: 'item', id: 'item_1' });
    expect(parseInternalCode('qyt:v1:instance:device-1')).toEqual({
      kind: 'instance',
      id: 'device-1'
    });
  });

  it('拒绝未知版本和普通商品条码', () => {
    expect(parseInternalCode('qyt:v2:item:item_1')).toBeNull();
    expect(parseInternalCode('6901234567890')).toBeNull();
  });
});
