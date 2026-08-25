import { beforeEach, describe, expect, it, vi } from 'vitest';

const { callApiMock, navigateToMock, showApiErrorMock } = vi.hoisted(() => ({
  callApiMock: vi.fn(),
  navigateToMock: vi.fn(),
  showApiErrorMock: vi.fn()
}));

vi.mock('../miniprogram/services/cloud-api', () => ({
  callApi: callApiMock,
  showApiError: showApiErrorMock
}));

interface DetailPageDefinition {
  data: Record<string, unknown>;
  openStock(event: { currentTarget: { dataset: { type?: string } } }): void;
}

interface DetailPageInstance extends DetailPageDefinition {
  setData(update: Record<string, unknown>): void;
}

async function createPage(): Promise<DetailPageInstance> {
  let definition: DetailPageDefinition | undefined;
  vi.stubGlobal('wx', {
    showToast: vi.fn().mockResolvedValue(undefined),
    navigateTo: navigateToMock
  });
  vi.stubGlobal('Page', (value: DetailPageDefinition) => {
    definition = value;
  });
  vi.resetModules();
  await import('../miniprogram/pages/item-detail/index');
  if (!definition) throw new Error('详情页未注册');
  const data = structuredClone(definition.data);
  return {
    ...definition,
    data,
    setData(update) {
      Object.assign(data, update);
    }
  };
}

describe('详情页库存操作入口', () => {
  beforeEach(() => {
    callApiMock.mockReset();
    navigateToMock.mockReset();
    showApiErrorMock.mockReset();
  });

  it.each(['inbound', 'outbound'] as const)('点击 %s 跳转到现有库存操作页', async (type) => {
    const page = await createPage();
    page.data.id = 'item-a';

    page.openStock({ currentTarget: { dataset: { type } } });

    expect(navigateToMock).toHaveBeenCalledWith({
      url: `/pages/stock/index?itemId=item-a&type=${type}`
    });
    expect(callApiMock).not.toHaveBeenCalled();
  });

  it('忽略无效操作类型', async () => {
    const page = await createPage();
    page.data.id = 'item-a';

    page.openStock({ currentTarget: { dataset: { type: 'adjustment' } } });

    expect(navigateToMock).not.toHaveBeenCalled();
  });
});
