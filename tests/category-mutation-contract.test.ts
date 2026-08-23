import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Category } from '../miniprogram/models/api';

const { callApiMock, showApiErrorMock } = vi.hoisted(() => ({
  callApiMock: vi.fn(),
  showApiErrorMock: vi.fn()
}));

vi.mock('../miniprogram/services/cloud-api', () => ({
  callApi: callApiMock,
  showApiError: showApiErrorMock
}));

const workspaceRoot = resolve(import.meta.dirname, '..');
const pageSource = readFileSync(
  resolve(workspaceRoot, 'miniprogram/pages/categories/index.ts'),
  'utf8'
);
const stateSource = readFileSync(
  resolve(workspaceRoot, 'miniprogram/pages/categories/workbench-state.ts'),
  'utf8'
);

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolvePromise: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => {
    resolvePromise = resolve;
  });
  return {
    promise,
    resolve(value) {
      if (resolvePromise === undefined) throw new Error('deferred 尚未初始化');
      resolvePromise(value);
    }
  };
}

interface CategoryPageDefinition {
  data: Record<string, unknown>;
  groupOffsets: Array<{ id: string; top: number }>;
  scrollSyncLocked: boolean;
  toggleRootSidebar(): void;
  onItemViewChange(event: { detail: { value: string } }): void;
  onRootCategoryClick(event: { detail: { value: string } }): void;
  onGroupTabClick(event: { detail: { value: string } }): void;
  onGroupScroll(event: { detail: { scrollTop: number } }): void;
  openDeleteDialog(event: { currentTarget: { dataset: { id: string } } }): void;
  confirmDeleteCategory(): Promise<void>;
  submitBatchReparent(): Promise<void>;
  confirmDetachSelectedCategories(): Promise<void>;
  confirmBatchDeleteCategories(): Promise<void>;
  saveCategory(): Promise<void>;
}

interface CategoryPageInstance extends CategoryPageDefinition {
  setData(update: Record<string, unknown>, callback?: () => void): void;
  getTabBar(): null;
}

const category = (input: Partial<Category> & Pick<Category, 'id' | 'name'>): Category => ({
  id: input.id,
  name: input.name,
  ...(input.parentId ? { parentId: input.parentId } : {}),
  sortOrder: input.sortOrder ?? 0,
  enabled: input.enabled ?? true,
  version: input.version ?? 1,
  createdAt: input.createdAt ?? '2026-08-23T00:00:00.000Z',
  updatedAt: input.updatedAt ?? '2026-08-23T00:00:00.000Z'
});

async function createCategoryPage(): Promise<CategoryPageInstance> {
  let registeredPage: unknown;
  vi.stubGlobal('wx', {
    showToast: vi.fn().mockResolvedValue(undefined),
    navigateTo: vi.fn().mockResolvedValue(undefined),
    createSelectorQuery: undefined
  });
  vi.stubGlobal('Page', (definition: unknown) => {
    registeredPage = definition;
  });
  vi.resetModules();
  await import('../miniprogram/pages/categories/index');
  if (registeredPage === undefined) throw new Error('分类页未注册');

  const definition = registeredPage as CategoryPageDefinition;
  const data = structuredClone(definition.data);
  return {
    ...definition,
    data,
    setData(update, callback) {
      Object.assign(data, update);
      callback?.();
    },
    getTabBar() {
      return null;
    }
  };
}

describe('分类工作台 mutation 契约', () => {
  it('分类保存入口在请求未完成时只提交一次', async () => {
    expect(pageSource).toMatch(/async saveCategory\(\)\s*\{\s*if \(this\.data\.saving\) return;/);
    callApiMock.mockReset();
    showApiErrorMock.mockReset();
    const pending = deferred<{
      ok: false;
      error: { code: 'NETWORK_ERROR'; message: string };
    }>();
    callApiMock.mockReturnValueOnce(pending.promise);
    const page = await createCategoryPage();
    Object.assign(page.data, { name: '交换机', saving: false });

    const firstSave = page.saveCategory();
    const secondSave = page.saveCategory();

    expect(callApiMock).toHaveBeenCalledTimes(1);
    expect(page.data.saving).toBe(true);
    pending.resolve({
      ok: false,
      error: { code: 'NETWORK_ERROR', message: '网络异常' }
    });
    await Promise.all([firstSave, secondSave]);
    expect(page.data.saving).toBe(false);
  });

  it('写操作使用返回实体更新快照，不再触发 loadUntilCurrent', () => {
    expect(pageSource).not.toContain('loadUntilCurrent');
    expect(stateSource).not.toContain('loadUntilCurrent');
    expect(pageSource).not.toContain('applyItemMutation');
    expect(pageSource).not.toContain('buildQuantityMutation');
    expect(pageSource).not.toContain('createRequestId');
    expect(pageSource).toContain('applyCategoryMutation');
  });

  it('折叠一级侧栏不改变当前分类与二级选择', async () => {
    const page = await createCategoryPage();
    Object.assign(page.data, {
      selectedRootId: 'root-a',
      activeGroupId: 'child-a',
      sidebarCollapsed: false
    });

    page.toggleRootSidebar();

    expect(page.data.sidebarCollapsed).toBe(true);
    expect(page.data.selectedRootId).toBe('root-a');
    expect(page.data.activeGroupId).toBe('child-a');
  });

  it('一级和二级新增入口打开对应编辑器且不污染选择值', async () => {
    const page = await createCategoryPage();
    Object.assign(page.data, { selectedRootId: 'root-a', activeGroupId: 'child-a' });

    page.onRootCategoryClick({ detail: { value: '__add_root__' } });
    expect(page.data.editorLevel).toBe('root');
    expect(page.data.selectedRootId).toBe('root-a');

    Object.assign(page.data, { editorVisible: false });
    page.onGroupTabClick({ detail: { value: '__add_child__' } });
    expect(page.data.editorLevel).toBe('child');
    expect(page.data.editorParentId).toBe('root-a');
    expect(page.data.activeGroupId).toBe('child-a');
  });

  it('二级选项卡点击定位锚点，滚动时反向同步选项卡', async () => {
    const page = await createCategoryPage();
    Object.assign(page.data, {
      groups: [
        { id: 'child-a', name: 'A', category: null, items: [] },
        { id: 'child-b', name: 'B', category: null, items: [] }
      ],
      activeGroupId: 'child-a'
    });

    page.onGroupTabClick({ detail: { value: 'child-b' } });
    expect(page.data.scrollIntoView).toBe('category-group-child-b');
    page.scrollSyncLocked = false;
    page.groupOffsets = [
      { id: 'child-a', top: 0 },
      { id: 'child-b', top: 260 }
    ];
    page.onGroupScroll({ detail: { scrollTop: 250 } });
    expect(page.data.activeGroupId).toBe('child-b');
  });

  it('物品视图默认列表并可切换宫格且保留分类状态', async () => {
    expect(pageSource).toContain("{ value: 'list', icon: 'view-list', label: '' }");
    expect(pageSource).toContain("{ value: 'grid', icon: 'grid-view', label: '' }");
    expect(pageSource).not.toContain("{ label: '列表', value: 'list' }");
    expect(pageSource).not.toContain("{ label: '宫格', value: 'grid' }");
    const page = await createCategoryPage();
    Object.assign(page.data, { selectedRootId: 'root-a', activeGroupId: 'child-a' });

    expect(page.data.itemViewMode).toBe('list');
    page.onItemViewChange({ detail: { value: 'grid' } });

    expect(page.data.itemViewMode).toBe('grid');
    expect(page.data.selectedRootId).toBe('root-a');
    expect(page.data.activeGroupId).toBe('child-a');
  });

  it('永久删除携带版本并在成功后刷新工作台', async () => {
    callApiMock.mockReset();
    const root = category({ id: 'root-a', name: '设备', version: 3 });
    callApiMock
      .mockResolvedValueOnce({ ok: true, data: { id: root.id } })
      .mockResolvedValueOnce({ ok: true, data: [] })
      .mockResolvedValueOnce({ ok: true, data: [] });
    const page = await createCategoryPage();
    Object.assign(page.data, { allCategories: [root], selectedRootId: root.id });

    page.openDeleteDialog({ currentTarget: { dataset: { id: root.id } } });
    await page.confirmDeleteCategory();

    expect(callApiMock).toHaveBeenNthCalledWith(1, 'categories.delete', {
      id: root.id,
      expectedVersion: 3
    });
    expect(callApiMock).toHaveBeenNthCalledWith(2, 'categories.list', {
      includeDisabled: true
    });
    expect(callApiMock).toHaveBeenNthCalledWith(3, 'items.list', { includeDisabled: false });
  });

  it('批量归属提交每个二级分类版本并支持保留为无一级归属', async () => {
    callApiMock.mockReset();
    const childA = category({ id: 'child-a', name: '路由器', parentId: 'root-a', version: 2 });
    const childB = category({ id: 'child-b', name: '交换机', parentId: 'root-a', version: 4 });
    callApiMock
      .mockResolvedValueOnce({ ok: true, data: [childA, childB] })
      .mockResolvedValueOnce({ ok: true, data: [] })
      .mockResolvedValueOnce({ ok: true, data: [] });
    const page = await createCategoryPage();
    Object.assign(page.data, {
      allCategories: [childA, childB],
      selectedChildIds: [childA.id, childB.id],
      targetPickerValue: [],
      batchSubmitting: false
    });

    await page.confirmDetachSelectedCategories();

    expect(callApiMock).toHaveBeenNthCalledWith(1, 'categories.reparentMany', {
      categories: [
        { id: childA.id, expectedVersion: 2 },
        { id: childB.id, expectedVersion: 4 }
      ],
      parentId: '',
      level: 2
    });
    expect(page.data.batchMode).toBe(false);
    expect(page.data.selectedChildIds).toEqual([]);
  });

  it('批量直接删除携带每个二级分类版本', async () => {
    callApiMock.mockReset();
    const childA = category({ id: 'child-a', name: '路由器', parentId: 'root-a', version: 2 });
    const childB = category({ id: 'child-b', name: '交换机', parentId: 'root-a', version: 4 });
    callApiMock
      .mockResolvedValueOnce({ ok: true, data: { ids: [childA.id, childB.id] } })
      .mockResolvedValueOnce({ ok: true, data: [] })
      .mockResolvedValueOnce({ ok: true, data: [] });
    const page = await createCategoryPage();
    Object.assign(page.data, {
      allCategories: [childA, childB],
      selectedChildIds: [childA.id, childB.id],
      batchSubmitting: false
    });

    await page.confirmBatchDeleteCategories();

    expect(callApiMock).toHaveBeenNthCalledWith(1, 'categories.deleteMany', {
      categories: [
        { id: childA.id, expectedVersion: 2 },
        { id: childB.id, expectedVersion: 4 }
      ]
    });
  });
});
