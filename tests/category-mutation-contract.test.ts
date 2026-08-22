import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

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
  saveCategory(): Promise<void>;
}

interface CategoryPageInstance extends CategoryPageDefinition {
  setData(update: Record<string, unknown>): void;
}

async function createCategoryPage(): Promise<CategoryPageInstance> {
  let registeredPage: unknown;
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
    setData(update) {
      Object.assign(data, update);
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
    expect(pageSource).toContain('applyItemMutation');
    expect(pageSource).toContain('applyCategoryMutation');
  });
});
