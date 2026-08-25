import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  BackupComparison,
  BackupConflictChoice,
  InventoryBackup
} from '../miniprogram/models/api';

const { callApiMock, showApiErrorMock } = vi.hoisted(() => ({
  callApiMock: vi.fn(),
  showApiErrorMock: vi.fn()
}));

vi.mock('../miniprogram/services/cloud-api', () => ({
  callApi: callApiMock,
  showApiError: showApiErrorMock
}));

interface BackupPageDefinition {
  selectedBackup: InventoryBackup | null;
  data: Record<string, unknown>;
  selectBackup(): Promise<void>;
  exportBackup(): Promise<void>;
  previewMigration(): Promise<void>;
  runMigration(): Promise<void>;
  chooseConflict(event: { currentTarget: { dataset: Record<string, string> } }): void;
  confirmRestore(): Promise<void>;
}

interface BackupPageInstance extends BackupPageDefinition {
  setData(update: Record<string, unknown>): void;
}

const backup: InventoryBackup = {
  format: 'qyt-inventory-backup',
  schemaVersion: 1,
  generatedAt: '2026-08-25T00:00:00.000Z',
  data: { categories: [], items: [], instances: [], movements: [] }
};

const comparison: BackupComparison = {
  currentSignature: 'a'.repeat(64),
  backupSignature: 'b'.repeat(64),
  summary: { added: 0, removed: 0, conflicted: 1, unchanged: 0 },
  changes: [
    {
      key: 'item:item-1',
      kind: 'item',
      id: 'item-1',
      name: '网线',
      status: 'conflicted'
    }
  ],
  conflicts: [
    {
      key: 'item:item-1',
      kind: 'item',
      id: 'item-1',
      name: '网线',
      status: 'conflicted'
    }
  ]
};

async function createPage(platform: 'android' | 'mac' = 'android') {
  let definition: BackupPageDefinition | undefined;
  const writeFile = vi.fn((options: WechatMiniprogram.WriteFileOption) =>
    options.success?.({ errMsg: 'ok', errCode: 0 })
  );
  const readFile = vi.fn((options: WechatMiniprogram.ReadFileOption) =>
    options.success?.({ data: JSON.stringify(backup), errMsg: 'ok' })
  );
  const saveFileToDisk = vi.fn((options: WechatMiniprogram.SaveFileToDiskOption) =>
    options.success?.({ errMsg: 'ok' })
  );
  const shareFileMessage = vi.fn((options: WechatMiniprogram.ShareFileMessageOption) =>
    options.success?.({ errMsg: 'ok' })
  );
  vi.stubGlobal('wx', {
    env: { USER_DATA_PATH: '/tmp' },
    getStorageSync: vi.fn(),
    getWindowInfo: () => ({ statusBarHeight: 20 }),
    getMenuButtonBoundingClientRect: () => ({ top: 24, bottom: 56 }),
    getDeviceInfo: () => ({ platform }),
    getFileSystemManager: () => ({ writeFile, readFile }),
    chooseMessageFile: vi.fn((options: WechatMiniprogram.ChooseMessageFileOption) =>
      options.success?.({
        tempFiles: [
          { name: 'backup.json', path: '/tmp/backup.json', size: 100, time: 0, type: 'file' }
        ],
        errMsg: 'ok'
      })
    ),
    saveFileToDisk,
    shareFileMessage,
    showModal: vi.fn().mockResolvedValue({ confirm: true, cancel: false }),
    showToast: vi.fn()
  });
  vi.stubGlobal('Page', (value: BackupPageDefinition) => {
    definition = value;
  });
  vi.resetModules();
  await import('../miniprogram/pages/data-backup/index');
  if (!definition) throw new Error('数据备份页未注册');
  const data = structuredClone(definition.data);
  const page: BackupPageInstance = {
    ...definition,
    data,
    setData(update) {
      Object.assign(data, update);
    }
  };
  return { page, saveFileToDisk, shareFileMessage, writeFile };
}

describe('数据备份页交互', () => {
  beforeEach(() => {
    callApiMock.mockReset();
    showApiErrorMock.mockReset();
  });

  it('选择 JSON 后先请求比较，并默认保留当前冲突版本', async () => {
    callApiMock.mockResolvedValue({ ok: true, data: comparison });
    const { page } = await createPage();

    await page.selectBackup();

    expect(callApiMock).toHaveBeenCalledWith('backup.compare', { backup });
    expect(page.data.fileName).toBe('backup.json');
    expect(page.data.changes).toEqual([
      expect.objectContaining({ key: 'item:item-1', choice: 'current' })
    ]);
  });

  it('恢复时提交比较签名、模式和用户选择的冲突版本', async () => {
    callApiMock
      .mockResolvedValueOnce({ ok: true, data: comparison })
      .mockResolvedValueOnce({ ok: true, data: { restoredAt: '2026-08-25T00:01:00.000Z' } });
    const { page } = await createPage();
    await page.selectBackup();
    page.chooseConflict({
      currentTarget: { dataset: { key: 'item:item-1', choice: 'backup' } }
    });

    await page.confirmRestore();

    expect(callApiMock).toHaveBeenLastCalledWith('backup.import', {
      backup,
      mode: 'merge',
      expectedCurrentSignature: comparison.currentSignature,
      resolutions: [{ key: 'item:item-1', choice: 'backup' satisfies BackupConflictChoice }]
    });
  });

  it.each([
    ['mac', true],
    ['android', false]
  ] as const)('%s 导出使用对应平台文件入口', async (platform, usesDiskPicker) => {
    callApiMock.mockResolvedValue({ ok: true, data: backup });
    const { page, saveFileToDisk, shareFileMessage, writeFile } = await createPage(platform);

    await page.exportBackup();

    expect(writeFile).toHaveBeenCalledTimes(1);
    expect(saveFileToDisk).toHaveBeenCalledTimes(usesDiskPicker ? 1 : 0);
    expect(shareFileMessage).toHaveBeenCalledTimes(usesDiskPicker ? 0 : 1);
  });

  it('先预览旧库存，再由管理员确认执行迁移', async () => {
    callApiMock
      .mockResolvedValueOnce({
        ok: true,
        data: { legacyItemCount: 2, instanceCount: 3, items: [] }
      })
      .mockResolvedValueOnce({
        ok: true,
        data: { migratedItemCount: 2, deletedInstanceCount: 3, failures: [] }
      })
      .mockResolvedValueOnce({
        ok: true,
        data: { legacyItemCount: 0, instanceCount: 0, items: [] }
      });
    const { page } = await createPage();

    await page.previewMigration();
    await page.runMigration();

    expect(callApiMock).toHaveBeenNthCalledWith(1, 'maintenance.inventoryMigrationPreview', {});
    expect(callApiMock).toHaveBeenNthCalledWith(2, 'maintenance.inventoryMigrationRun', {});
    expect(page.data.migrationPreview).toMatchObject({ legacyItemCount: 0 });
  });
});
