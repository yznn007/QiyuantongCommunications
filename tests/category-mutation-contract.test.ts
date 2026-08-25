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
  toggleRootSidebar(): void;
  onItemViewButtonTap(event: { currentTarget: { dataset: { mode: string } } }): void;
  onRootMenuAction(event: { currentTarget: { dataset: { action: string } } }): void;
  onRootCategoryClick(event: { detail: { value: string } }): void;
  onGroupTabClick(event: { detail: { value: string } }): void;
  confirmDeleteCategory(): Promise<void>;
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

  it('分类单项写操作更新快照，批量库存使用幂等请求标识', () => {
    expect(pageSource).not.toContain('loadUntilCurrent');
    expect(stateSource).not.toContain('loadUntilCurrent');
    expect(pageSource).not.toContain('applyItemMutation');
    expect(pageSource).not.toContain('buildQuantityMutation');
    expect(pageSource).toContain('createRequestId');
    expect(pageSource).toContain("'stock.batchQuantity'");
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

  it('二级选项卡筛选物品，全部标签恢复完整列表', async () => {
    const page = await createCategoryPage();
    Object.assign(page.data, {
      groups: [
        { id: 'child-a', name: 'A', category: null, items: [{ id: 'item-a' }] },
        { id: 'child-b', name: 'B', category: null, items: [{ id: 'item-b' }] }
      ],
      activeGroupId: 'child-a'
    });

    page.onGroupTabClick({ detail: { value: 'child-b' } });
    expect(page.data.activeGroupId).toBe('child-b');
    expect(page.data.visibleItems).toEqual([{ id: 'item-b' }]);

    page.onGroupTabClick({ detail: { value: '__all__' } });
    expect(page.data.activeGroupId).toBe('__all__');
    expect(page.data.visibleItems).toEqual([{ id: 'item-a' }, { id: 'item-b' }]);
  });

  it('物品视图默认列表并可切换宫格且保留分类状态', async () => {
    expect(pageSource).toContain('const ITEM_VIEW_OPTIONS');
    expect(pageSource).not.toContain("action: 'toggle-view'");
    expect(pageSource).not.toContain('buildRootActionItems');
    const page = await createCategoryPage();
    Object.assign(page.data, { selectedRootId: 'root-a', activeGroupId: 'child-a' });

    expect(page.data.itemViewMode).toBe('list');
    page.onItemViewButtonTap({ currentTarget: { dataset: { mode: 'grid' } } });

    expect(page.data.itemViewMode).toBe('grid');
    expect(page.data.selectedRootId).toBe('root-a');
    expect(page.data.activeGroupId).toBe('child-a');
  });

  it('一级分类菜单使用显式动作名，不依赖菜单数组索引', async () => {
    const root = category({ id: 'root-a', name: '设备', version: 3 });
    const page = await createCategoryPage();
    Object.assign(page.data, {
      allCategories: [root],
      selectedRootId: root.id,
      selectedRootIsVirtual: false,
      rootMenuVisible: true
    });

    page.onRootMenuAction({ currentTarget: { dataset: { action: 'edit-root' } } });

    expect(page.data.editingId).toBe(root.id);
    expect(page.data.editorLevel).toBe('root');
    expect(page.data.rootMenuVisible).toBe(false);
  });

  it('永久删除携带版本并在成功后刷新工作台', async () => {
    callApiMock.mockReset();
    const root = category({ id: 'root-a', name: '设备', version: 3 });
    callApiMock
      .mockResolvedValueOnce({ ok: true, data: { id: root.id } })
      .mockResolvedValueOnce({ ok: true, data: [] })
      .mockResolvedValueOnce({ ok: true, data: [] });
    const page = await createCategoryPage();
    Object.assign(page.data, {
      allCategories: [root],
      selectedRootId: root.id,
      selectedRootIsVirtual: false
    });

    page.onRootMenuAction({ currentTarget: { dataset: { action: 'delete-root' } } });
    expect(page.data.deleteDialogVisible).toBe(true);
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
});
