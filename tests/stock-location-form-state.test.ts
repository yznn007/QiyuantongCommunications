import { describe, expect, it } from 'vitest';
import type { StockLocationDto } from '../miniprogram/models/core-api';
import {
  buildLocationParentOptions,
  buildLocationSavePayload,
  initializeLocationForm,
  validateArchiveReason,
  validateLocationForm
} from '../miniprogram/pages/stock-location/location-form-state';

const base = {
  version: 1,
  createdByUserId: 'user-1',
  updatedByUserId: 'user-1',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z'
};

function location(
  id: string,
  name: string,
  overrides: Partial<StockLocationDto> = {}
): StockLocationDto {
  return {
    ...base,
    id,
    name,
    description: '',
    isExternal: false,
    isStructural: false,
    activeChildCount: 0,
    activeStockItemCount: 0,
    ...overrides
  };
}

describe('库位编辑表单', () => {
  it('新建载荷包含父库位和类型，且不携带版本', () => {
    const form = {
      ...initializeLocationForm(null, 'root'),
      name: ' A 货架 ',
      description: ' 零件区 ',
      isExternal: true,
      isStructural: false
    };

    expect(validateLocationForm(form, [])).toEqual({ ok: true });
    expect(buildLocationSavePayload(form, null)).toEqual({
      name: 'A 货架',
      description: '零件区',
      parentId: 'root',
      isExternal: true,
      isStructural: false
    });
  });

  it('编辑载荷携带真实版本，父级变化单独交给重挂操作', () => {
    const original = location('shelf', '旧货架', { parentId: 'root', version: 8 });
    const form = {
      ...initializeLocationForm(original, ''),
      name: '新货架',
      parentId: 'other-root',
      isStructural: true
    };

    expect(buildLocationSavePayload(form, original)).toEqual({
      id: 'shelf',
      name: '新货架',
      description: '',
      isExternal: false,
      isStructural: true,
      expectedVersion: 8
    });
  });

  it('父级候选排除自身和后代，并拒绝循环关系', () => {
    const root = location('root', '总仓');
    const shelf = location('shelf', '货架', { parentId: 'root' });
    const bin = location('bin', '货格', { parentId: 'shelf' });
    const other = location('other', '其他仓');
    const form = initializeLocationForm(shelf, '');

    expect(
      buildLocationParentOptions([root, shelf, bin, other], shelf.id).map((item) => item.id)
    ).toEqual(['', 'other', 'root']);
    expect(validateLocationForm({ ...form, parentId: 'bin' }, [root, shelf, bin, other])).toEqual({
      ok: false,
      error: '不能选择下级库位作为父库位'
    });
  });

  it('归档原因不能为空', () => {
    expect(validateArchiveReason('   ')).toEqual({ ok: false, error: '请填写归档原因' });
    expect(validateArchiveReason(' 停用 ')).toEqual({ ok: true, reason: '停用' });
  });
});
