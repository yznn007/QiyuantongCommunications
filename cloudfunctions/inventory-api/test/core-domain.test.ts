import { describe, expect, it } from 'vitest';
import {
  createIdentityClaimId,
  hashOpenid,
  normalizeIdentityValue,
  stablePayloadHash
} from '../src/domain/identity';
import type {
  DeepReadonly,
  IdentityClaim,
  StockCommand,
  StockTracking
} from '../src/domain/core-types';
import { DomainError, type ErrorCode } from '../src/domain/errors';
import { formatQuantityAtomic, parseQuantityAtomic } from '../src/domain/quantity';
import { mergeRolePermissions } from '../src/domain/permissions';
import {
  assertStockItemArchivable,
  assertStockQuantity,
  type StockQuantityInput
} from '../src/domain/stock-rules';
import {
  locationFixture,
  NOW,
  partFixture,
  stockItemFixture,
  stockStatusFixture
} from './support/core-fixtures';

function expectDomainErrorCode(action: () => void, expectedCode: ErrorCode): void {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    if (!(error instanceof DomainError)) {
      throw error;
    }
    expect(error.code).toBe(expectedCode);
    return;
  }
  throw new Error(`预期抛出 ${expectedCode}`);
}

function expectTrackingRuleViolation(input: StockQuantityInput): void {
  expectDomainErrorCode(() => {
    assertStockQuantity(input);
  }, 'TRACKING_RULE_VIOLATION');
}

type NestedCommandResult = {
  nested: {
    stockItemId: string;
    observedAt: Date;
  };
  stockItemIds: string[];
};

const nestedResultShape: DeepReadonly<NestedCommandResult> = {
  nested: {
    stockItemId: 'stock-1',
    observedAt: new Date('2026-08-25T00:00:00.000Z')
  },
  stockItemIds: ['stock-1']
};

function assertImmutableInventoryTypes(
  command: StockCommand,
  nestedCommand: StockCommand<NestedCommandResult>,
  tracking: StockTracking,
  identityClaim: IdentityClaim
): void {
  // @ts-expect-error StockCommand 写入后不可改写审计字段
  command.createdAt = new Date();
  // @ts-expect-error StockCommand 写入后不可调用 Date 变异方法
  command.createdAt.setTime(0); // eslint-disable-line @typescript-eslint/no-unsafe-call
  // @ts-expect-error StockCommand 写入后不可改写业务字段
  command.kind = 'add';
  // @ts-expect-error StockCommand 写入后不可改写结果字段内容
  command.result.stockItemId = 'stock-2';
  // @ts-expect-error StockTracking 写入后不可改写审计字段
  tracking.updatedByUserId = 'user-2';
  // @ts-expect-error StockTracking 写入后不可调用 Date 变异方法
  tracking.occurredAt.setTime(0); // eslint-disable-line @typescript-eslint/no-unsafe-call
  // @ts-expect-error StockTracking 写入后不可改写业务字段
  tracking.deltaAtomic = 1;
  // @ts-expect-error IdentityClaim 写入后不可改写审计字段
  identityClaim.version = 1;
  // @ts-expect-error IdentityClaim 写入后不可改写业务字段
  identityClaim.ownerId = 'part-2';
  // @ts-expect-error DeepReadonly 禁止改写独立嵌套对象字段
  nestedResultShape.nested.stockItemId = 'stock-2';
  // @ts-expect-error DeepReadonly 禁止改写独立嵌套数组元素
  nestedResultShape.stockItemIds[0] = 'stock-2';
  // @ts-expect-error StockCommand.result 禁止改写嵌套对象字段
  nestedCommand.result.nested.stockItemId = 'stock-2';
  // @ts-expect-error StockCommand.result 禁止改写嵌套数组元素
  nestedCommand.result.stockItemIds[0] = 'stock-2';
}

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
    expect(() => {
      assertStockQuantity({ trackingMode: 'none', quantityAtomic: 200, precision: 2 });
    }).not.toThrow();
    expect(() => {
      assertStockQuantity({
        trackingMode: 'batch',
        quantityAtomic: 200,
        precision: 2,
        batchCode: 'LOT-001'
      });
    }).not.toThrow();
    expect(() => {
      assertStockQuantity({
        trackingMode: 'serial',
        quantityAtomic: 100,
        precision: 2,
        serialNumber: 'SN-001'
      });
    }).not.toThrow();
    expectTrackingRuleViolation({
      trackingMode: 'none',
      quantityAtomic: 200,
      precision: 2,
      batchCode: 'LOT-001'
    });
    expectTrackingRuleViolation({ trackingMode: 'batch', quantityAtomic: 200, precision: 2 });
    expectTrackingRuleViolation({
      trackingMode: 'batch',
      quantityAtomic: 200,
      precision: 2,
      batchCode: ' lot-001 '
    });
    expectTrackingRuleViolation({
      trackingMode: 'serial',
      quantityAtomic: 99,
      precision: 2,
      serialNumber: 'SN-001'
    });
    expectTrackingRuleViolation({
      trackingMode: 'serial',
      quantityAtomic: 100,
      precision: 2,
      serialNumber: 'SN-001',
      batchCode: 'LOT-001'
    });
    expectDomainErrorCode(() => {
      assertStockItemArchivable(1);
    }, 'ARCHIVE_CONFLICT');
    expect(() => {
      assertStockItemArchivable(0);
    }).not.toThrow();
  });
});

describe('不可变库存审计类型', () => {
  it('禁止改写不可变实体的审计及业务字段', () => {
    expect(assertImmutableInventoryTypes).toBeTypeOf('function');
  });

  it('允许将新构造的不可变命令写入仓储容器', () => {
    const now = new Date('2026-08-25T00:00:00.000Z');
    const command: StockCommand<NestedCommandResult> = {
      id: 'request-1',
      version: 1,
      kind: 'add',
      payloadHash: 'payload-hash',
      actorUserId: 'user-1',
      result: {
        nested: { stockItemId: 'stock-1', observedAt: now },
        stockItemIds: ['stock-1']
      },
      occurredAt: now,
      createdAt: now,
      createdByUserId: 'user-1',
      updatedAt: now,
      updatedByUserId: 'user-1'
    };
    const commands = new Map<string, StockCommand<NestedCommandResult>>();

    commands.set(command.id, command);

    expect(commands.get(command.id)).toBe(command);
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
