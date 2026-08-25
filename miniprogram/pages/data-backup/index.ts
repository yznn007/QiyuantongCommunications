import type {
  BackupChange,
  BackupComparison,
  BackupConflictChoice,
  BackupImportMode,
  InventoryBackup,
  InventoryMigrationPreview,
  InventoryMigrationResult
} from '../../models/api';
import { callApi, showApiError } from '../../services/cloud-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';

interface BackupChangeRow extends BackupChange {
  kindLabel: string;
  statusLabel: string;
  statusTheme: 'success' | 'warning' | 'danger';
  choice: BackupConflictChoice;
}

interface ChosenBackupFile {
  name: string;
  path: string;
  size: number;
}

const initialAppearance = currentAppearancePresentation();
const MAX_BACKUP_FILE_BYTES = 5 * 1024 * 1024;
const KIND_LABELS = {
  category: '分类',
  item: '物品',
  instance: '历史档案',
  movement: '流水'
} as const;

function writeTextFile(filePath: string, data: string): Promise<void> {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().writeFile({
      filePath,
      data,
      encoding: 'utf8',
      success: () => resolve(),
      fail: reject
    });
  });
}

function readTextFile(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().readFile({
      filePath,
      encoding: 'utf8',
      success: ({ data }) =>
        typeof data === 'string'
          ? resolve(data.replace(/^\ufeff/, ''))
          : reject(new Error('格式错误')),
      fail: reject
    });
  });
}

function chooseBackupFile(): Promise<ChosenBackupFile | null> {
  return new Promise((resolve, reject) => {
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['json'],
      success: ({ tempFiles }) => {
        const file = tempFiles[0];
        resolve(file ? { name: file.name, path: file.path, size: file.size } : null);
      },
      fail: (error) => {
        if (/cancel/i.test(error.errMsg)) resolve(null);
        else reject(new Error(error.errMsg));
      }
    });
  });
}

function saveFileToDisk(filePath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    wx.saveFileToDisk({ filePath, success: () => resolve(), fail: reject });
  });
}

function shareFile(filePath: string, fileName: string): Promise<void> {
  return new Promise((resolve, reject) => {
    wx.shareFileMessage({ filePath, fileName, success: () => resolve(), fail: reject });
  });
}

function backupRecordCount(backup: InventoryBackup): number {
  return (
    backup.data.categories.length +
    backup.data.items.length +
    backup.data.instances.length +
    backup.data.movements.length
  );
}

function changeRows(changes: BackupChange[]): BackupChangeRow[] {
  return changes.map((change) => ({
    ...change,
    kindLabel: KIND_LABELS[change.kind],
    statusLabel:
      change.status === 'added' ? '新增' : change.status === 'removed' ? '仅当前' : '冲突',
    statusTheme:
      change.status === 'added' ? 'success' : change.status === 'removed' ? 'warning' : 'danger',
    choice: 'current'
  }));
}

Page({
  selectedBackup: null as InventoryBackup | null,
  data: {
    appearanceStyle: initialAppearance.style,
    exporting: false,
    comparing: false,
    restoring: false,
    previewingMigration: false,
    migrating: false,
    migrationPreview: null as InventoryMigrationPreview | null,
    fileName: '',
    recordCount: 0,
    comparison: null as BackupComparison | null,
    changes: [] as BackupChangeRow[],
    mode: 'merge' as BackupImportMode,
    restoreDialogVisible: false,
    restoreConfirmButton: { content: '确认恢复', theme: 'danger' }
  },

  onShow() {
    syncAppearance(this);
  },

  async exportBackup() {
    if (this.data.exporting) return;
    this.setData({ exporting: true });
    try {
      const result = await callApi<Record<string, never>, InventoryBackup>('backup.export', {});
      if (!result.ok) {
        showApiError(result.error);
        return;
      }
      const stamp = new Date().toISOString().slice(0, 19).replaceAll(/[:T]/g, '-');
      const fileName = `启源通库存备份-${stamp}.json`;
      const filePath = `${wx.env.USER_DATA_PATH}/${fileName}`;
      await writeTextFile(filePath, JSON.stringify(result.data, null, 2));
      const platform = wx.getDeviceInfo().platform;
      if (platform === 'windows' || platform === 'mac' || platform === 'devtools') {
        await saveFileToDisk(filePath);
      } else {
        await shareFile(filePath, fileName);
      }
      void wx.showToast({ title: '备份已生成', icon: 'success' });
    } catch {
      void wx.showToast({ title: '导出未完成', icon: 'none' });
    } finally {
      this.setData({ exporting: false });
    }
  },

  async previewMigration() {
    if (this.data.previewingMigration || this.data.migrating) return;
    this.setData({ previewingMigration: true });
    const result = await callApi<Record<string, never>, InventoryMigrationPreview>(
      'maintenance.inventoryMigrationPreview',
      {}
    );
    this.setData({ previewingMigration: false });
    if (!result.ok) {
      showApiError(result.error);
      return;
    }
    this.setData({ migrationPreview: result.data });
  },

  async runMigration() {
    const preview = this.data.migrationPreview;
    if (!preview || preview.legacyItemCount === 0 || this.data.migrating) return;
    const confirmation = await wx.showModal({
      title: '统一旧库存？',
      content: `将迁移 ${String(preview.legacyItemCount)} 个物品并删除 ${String(preview.instanceCount)} 条旧单件档案。请先导出备份。`,
      confirmText: '开始迁移',
      confirmColor: '#d54941'
    });
    if (!confirmation.confirm) return;
    this.setData({ migrating: true });
    const result = await callApi<Record<string, never>, InventoryMigrationResult>(
      'maintenance.inventoryMigrationRun',
      {}
    );
    this.setData({ migrating: false });
    if (!result.ok) {
      showApiError(result.error);
      return;
    }
    const failed = result.data.failures.length;
    void wx.showToast({
      title: failed ? `${String(failed)} 项未迁移` : '迁移完成',
      icon: failed ? 'none' : 'success'
    });
    await this.previewMigration();
  },

  async selectBackup() {
    if (this.data.comparing || this.data.restoring) return;
    this.setData({ comparing: true });
    try {
      const file = await chooseBackupFile();
      if (!file) return;
      if (file.size > MAX_BACKUP_FILE_BYTES) {
        void wx.showToast({ title: '备份文件不能超过 5MB', icon: 'none' });
        return;
      }
      const backup = JSON.parse(await readTextFile(file.path)) as unknown;
      const result = await callApi<{ backup: unknown }, BackupComparison>('backup.compare', {
        backup
      });
      if (!result.ok) {
        showApiError(result.error);
        return;
      }
      this.selectedBackup = backup as InventoryBackup;
      this.setData({
        fileName: file.name,
        recordCount: backupRecordCount(this.selectedBackup),
        comparison: result.data,
        changes: changeRows(result.data.changes),
        mode: 'merge'
      });
    } catch {
      void wx.showToast({ title: '无法读取备份文件', icon: 'none' });
    } finally {
      this.setData({ comparing: false });
    }
  },

  onModeChange(event: WechatMiniprogram.CustomEvent<{ value: string | number }>) {
    const value = String(event.detail.value);
    if (value === 'merge' || value === 'replace') this.setData({ mode: value });
  },

  chooseConflict(event: WechatMiniprogram.BaseEvent) {
    const key = String(event.currentTarget.dataset.key);
    const choice = String(event.currentTarget.dataset.choice);
    if (choice !== 'current' && choice !== 'backup') return;
    this.setData({
      changes: this.data.changes.map((change) =>
        change.key === key ? { ...change, choice } : change
      )
    });
  },

  openRestoreDialog() {
    if (!this.selectedBackup || !this.data.comparison || this.data.changes.length === 0) return;
    this.setData({ restoreDialogVisible: true });
  },

  closeRestoreDialog() {
    if (!this.data.restoring) this.setData({ restoreDialogVisible: false });
  },

  async confirmRestore() {
    const backup = this.selectedBackup;
    const comparison = this.data.comparison;
    if (!backup || !comparison || this.data.restoring) return;
    this.setData({ restoreDialogVisible: false, restoring: true });
    try {
      const result = await callApi<
        {
          backup: InventoryBackup;
          mode: BackupImportMode;
          expectedCurrentSignature: string;
          resolutions: Array<{ key: string; choice: BackupConflictChoice }>;
        },
        { restoredAt: string }
      >('backup.import', {
        backup,
        mode: this.data.mode,
        expectedCurrentSignature: comparison.currentSignature,
        resolutions: this.data.changes
          .filter(({ status }) => status === 'conflicted')
          .map(({ key, choice }) => ({ key, choice }))
      });
      if (!result.ok) {
        showApiError(result.error);
        return;
      }
      this.selectedBackup = null;
      this.setData({ fileName: '', recordCount: 0, comparison: null, changes: [] });
      void wx.showToast({ title: '恢复完成', icon: 'success' });
    } finally {
      this.setData({ restoring: false });
    }
  }
});
