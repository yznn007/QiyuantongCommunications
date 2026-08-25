import { describe, expect, it } from 'vitest';
import {
  createIdentityClaimId,
  hashOpenid,
  normalizeIdentityValue,
  stablePayloadHash
} from '../src/domain/identity';
import { formatQuantityAtomic, parseQuantityAtomic } from '../src/domain/quantity';
import { mergeRolePermissions } from '../src/domain/permissions';
import { assertStockItemArchivable, assertStockQuantity } from '../src/domain/stock-rules';
import {
  locationFixture,
  NOW,
  partFixture,
  stockItemFixture,
  stockStatusFixture
} from './support/core-fixtures';

describe('核心数量规则', () => {
  it('将十进制字符串转换为原子整数并固定格式化', () => {
    expect(parseQuantityAtomic('12.5', 2)).toBe(1250);
    expect(formatQuantityAtomic(1250, 2)).toBe('12.50');
  });

  it('拒绝超过精度、负数和不安全整数', () => {
    expect(() => parseQuantityAtomic('1.001', 2)).toThrow('精度');
    expect(() => parseQuantityAtomic('-1', 0)).toThrow('非负');
    expect(() => parseQuantityAtomic('9007199254740992', 0)).toThrow('安全整数');
    expect(() => formatQuantityAtomic(1, 7)).toThrow('精度');
  });
});

describe('身份与幂等标识', () => {
  it('按规范化值和稳定载荷生成确定性哈希', () => {
    expect(normalizeIdentityValue('  abc-001  ')).toBe('ABC-001');
    expect(createIdentityClaimId('part-ipn', 'global', 'ABC-001')).toBe(
      'b3c78715f12b9369aca4e506eeabeb490d0769559f079d062332dccbb373e73d'
    );
    expect(stablePayloadHash({ b: 2, a: 1 })).toBe(
      '43258cff783fe7036d8a43033f830adfc60ec037382473548ac742b888292777'
    );
    expect(hashOpenid('openid-1')).toBe(
      'f3b283a88883b0a24f931a210b7368471bc7427d27eb43f7904a58380aa0097d'
    );
  });

  it('递归排序对象键、保留数组顺序并拒绝无效载荷', () => {
    const ordered = { a: [2, 1], z: new Date('2026-08-25T00:00:00.000Z') };
    const reordered = { z: new Date('2026-08-25T00:00:00.000Z'), a: [2, 1] };
    const circular: { self?: unknown } = {};
    circular.self = circular;

    expect(stablePayloadHash(reordered)).toBe(stablePayloadHash(ordered));
    expect(stablePayloadHash({ a: [1, 2] })).not.toBe(stablePayloadHash({ a: [2, 1] }));
    expect(() => stablePayloadHash({ value: undefined })).toThrow('不支持');
    expect(() => stablePayloadHash({ value: Number.NaN })).toThrow('非有限');
    expect(() => stablePayloadHash(circular)).toThrow('循环');
    expect(() => normalizeIdentityValue('   ')).toThrow('不能为空');
  });
});

describe('库存追踪规则', () => {
  it('仅允许追踪模式对应的字段和数量', () => {
    expect(() =>
      assertStockQuantity({ trackingMode: 'none', quantityAtomic: 200, precision: 2 })
    ).not.toThrow();
    expect(() =>
      assertStockQuantity({
        trackingMode: 'batch',
        quantityAtomic: 200,
        precision: 2,
        batchCode: 'LOT-001'
      })
    ).not.toThrow();
    expect(() =>
      assertStockQuantity({
        trackingMode: 'serial',
        quantityAtomic: 100,
        precision: 2,
        serialNumber: 'SN-001'
      })
    ).not.toThrow();
    expect(() =>
      assertStockQuantity({ trackingMode: 'none', quantityAtomic: 200, precision: 2, batchCode: 'LOT-001' })
    ).toThrow('追踪规则');
    expect(() =>
      assertStockQuantity({ trackingMode: 'batch', quantityAtomic: 200, precision: 2 })
    ).toThrow('追踪规则');
    expect(() =>
      assertStockQuantity({
        trackingMode: 'batch',
        quantityAtomic: 200,
        precision: 2,
        batchCode: ' lot-001 '
      })
    ).toThrow('追踪规则');
    expect(() =>
      assertStockQuantity({
        trackingMode: 'serial',
        quantityAtomic: 99,
        precision: 2,
        serialNumber: 'SN-001'
      })
    ).toThrow('追踪规则');
    expect(() =>
      assertStockQuantity({
        trackingMode: 'serial',
        quantityAtomic: 100,
        precision: 2,
        serialNumber: 'SN-001',
        batchCode: 'LOT-001'
      })
    ).toThrow('追踪规则');
    expect(() => assertStockItemArchivable(1)).toThrow('归档');
    expect(() => assertStockItemArchivable(0)).not.toThrow();
  });
});

describe('角色权限', () => {
  it('合并用户全部活动组内相同角色的权限', () => {
    expect(
      mergeRolePermissions([
        { part: ['view'], stockItem: ['view', 'add'] },
        { part: ['add', 'view'], stockItem: ['change'], bom: ['delete'] }
      ])
    ).toEqual({
      part: ['view', 'add'],
      stockItem: ['view', 'add', 'change'],
      bom: ['delete']
    });
  });
});

describe('核心领域夹具', () => {
  it('使用固定审计时间、版本和原子数量默认值', () => {
    expect(partFixture('part-1')).toMatchObject({
      id: 'part-1',
      quantityPrecision: 2,
      activeStockItemCount: 0,
      version: 1,
      createdAt: NOW
    });
    expect(stockItemFixture('stock-1')).toMatchObject({
      id: 'stock-1',
      quantityAtomic: 200,
      version: 1,
      createdAt: NOW
    });
    expect(stockStatusFixture('available')).toMatchObject({ id: 'available', code: 'available' });
    expect(locationFixture('location-1')).toMatchObject({ id: 'location-1', isExternal: false });
  });
});
