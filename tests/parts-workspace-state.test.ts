import { describe, expect, it } from 'vitest';
import { createPartsWorkspaceState } from '../miniprogram/pages/parts/parts-view-model';
import {
  buildPartSavePayload,
  initializePartForm,
  trackingModeHint
} from '../miniprogram/pages/part-editor/part-form-state';
import {
  buildArchiveConfirmation,
  initializeCategoryForm,
  validateArchiveReason,
  validateCategoryParent
} from '../miniprogram/pages/part-category-editor/category-form-state';
import type { PartCategoryDto, PartDto } from '../miniprogram/models/core-api';

const base = {
  version: 1,
  createdByUserId: 'user-1',
  updatedByUserId: 'user-1',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z'
};

const flags = {
  active: true,
  locked: false,
  virtual: false,
  template: false,
  assembly: false,
  component: false,
  testable: false,
  purchaseable: false,
  salable: false,
  consumable: false
};

function category(
  id: string,
  name: string,
  overrides: Partial<PartCategoryDto> = {}
): PartCategoryDto {
  return {
    ...base,
    id,
    name,
    description: '',
    activeChildCount: 0,
    activePartCount: 0,
    activeParameterDefaultCount: 0,
    ...overrides
  };
}

function part(id: string, name: string, overrides: Partial<PartDto> = {}): PartDto {
  return {
    ...base,
    id,
    ipn: id.toUpperCase(),
    name,
    description: '',
    revision: 'A',
    unit: 'pcs',
    quantityPrecision: 2,
    trackingMode: 'none',
    activeStockItemCount: 4,
    activeVariantCount: 0,
    internalCode: 'code-' + id,
    flags,
    ...overrides
  };
}

describe('物料工作台视图模型', () => {
  it('按关键词和分类路径过滤，并渲染 Part 卡片字段', () => {
    const categories = [
      category('cat-electrical', '电气'),
      category('cat-connector', '连接器', { parentId: 'cat-electrical' })
    ];
    const parts = [
      part('part-usb', 'USB 线', {
        categoryId: 'cat-connector',
        stock: { quantityAtomic: 425, precision: 2, value: '4.25' }
      }),
      part('part-resistor', '电阻')
    ];
    const state = createPartsWorkspaceState({
      categories,
      parts,
      keyword: ' usb ',
      selectedCategoryId: 'cat-electrical'
    });

    expect(state.categoryOptions).toEqual([
      { value: 'all', label: '全部分类' },
      { value: 'cat-electrical', label: '电气' },
      { value: 'cat-connector', label: '电气 / 连接器' }
    ]);
    expect(state.selectedCategoryLabel).toBe('电气');
    expect(state.categoryCards).toEqual([
      {
        id: 'cat-electrical',
        title: '电气',
        subtitle: '电气',
        icon: 'folder-open',
        value: '0',
        metadata: [{ label: '子分类', value: '0' }],
        actions: [],
        archived: false
      },
      {
        id: 'cat-connector',
        title: '连接器',
        subtitle: '电气 / 连接器',
        icon: 'folder-open',
        value: '0',
        metadata: [{ label: '子分类', value: '0' }],
        actions: [],
        archived: false
      }
    ]);
    expect(state.partCards).toHaveLength(1);
    expect(state.partCards[0]).toMatchObject({
      id: 'part-usb',
      title: 'PART-USB',
      subtitle: 'USB 线 · A',
      value: '4.25 pcs',
      metadata: [
        { label: '单位', value: 'pcs' },
        { label: '追踪方式', value: '不追踪' }
      ]
    });
    expect(state.permissions).toEqual({
      canCreateCategory: false,
      canEditCategory: false,
      canCreatePart: false
    });
  });

  it('按角色权限显示分类和物料维护入口', () => {
    const state = createPartsWorkspaceState({
      categories: [category('cat-1', '连接器')],
      parts: [part('part-1', 'USB 线')],
      roles: {
        partCategory: ['add', 'change'],
        part: ['add']
      }
    });

    expect(state.permissions).toEqual({
      canCreateCategory: true,
      canEditCategory: true,
      canCreatePart: true
    });
    expect(state.categoryCards[0]?.actions).toEqual([{ id: 'edit', label: '编辑' }]);
  });
});

describe('物料编辑表单', () => {
  it('区分三种追踪方式并校验十进制精度', () => {
    expect(trackingModeHint('none')).toBe('库存可按数量合并');
    expect(trackingModeHint('batch')).toBe('入库必须填写批次号');
    expect(trackingModeHint('serial')).toBe('每个库存实体必须唯一序列号');

    const form = initializePartForm(null);
    const invalid = buildPartSavePayload({ ...form, quantityPrecision: '7' }, null);
    const fractional = buildPartSavePayload({ ...form, quantityPrecision: '1.5' }, null);
    expect(invalid.ok).toBe(false);
    expect(fractional.ok).toBe(false);
  });

  it('新建不携带版本，编辑强制携带乐观锁版本', () => {
    const form = {
      ...initializePartForm(null),
      ipn: 'CABLE-1',
      name: 'USB 线',
      unit: 'pcs',
      quantityPrecision: '2'
    };
    const created = buildPartSavePayload(form, null);
    const updated = buildPartSavePayload(form, part('part-1', '旧名称', { version: 8 }));

    expect(created.ok).toBe(true);
    if (created.ok) expect('expectedVersion' in created.payload).toBe(false);
    expect(updated).toMatchObject({
      ok: true,
      payload: { id: 'part-1', expectedVersion: 8 }
    });
  });
});

describe('分类编辑与归档约束', () => {
  it('禁止把自己或后代选为父分类', () => {
    const current = category('cat-current', '当前分类');
    const child = category('cat-child', '子分类', { parentId: 'cat-current' });
    const root = category('cat-root', '根分类');
    const form = initializeCategoryForm(current, '');

    expect(
      validateCategoryParent({ ...form, parentId: 'cat-current' }, [current, child, root])
    ).toBe('不能选择自己作为父分类');
    expect(validateCategoryParent({ ...form, parentId: 'cat-child' }, [current, child, root])).toBe(
      '不能选择下级分类作为父分类'
    );
    expect(validateCategoryParent({ ...form, parentId: '' }, [current, child, root])).toBe('');
  });

  it('归档必须二次确认并填写原因', () => {
    const confirmation = buildArchiveConfirmation('连接器');
    expect(confirmation).toEqual({
      title: '归档分类',
      message: '将归档“连接器”。归档不是删除，可在需要时恢复。',
      confirmText: '确认归档',
      requireReason: true
    });
    expect(validateArchiveReason('').ok).toBe(false);
    expect(validateArchiveReason('   ')).toEqual({ ok: false, error: '请填写归档原因' });
    expect(validateArchiveReason('不再使用')).toEqual({ ok: true, reason: '不再使用' });
  });
});
