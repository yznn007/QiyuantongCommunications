import { describe, expect, it, vi } from 'vitest';
import { cleanupCloudFiles, DELETE_FILE_BATCH_SIZE } from '../src/services/cloud-file-cleanup';

describe('云存储图片清理', () => {
  it('识别 Promise 成功响应中的单文件失败状态', async () => {
    const report = vi.fn();
    const failed = await cleanupCloudFiles(
      ['cloud://ok', 'cloud://failed'],
      () =>
        Promise.resolve({
          fileList: [
            { fileID: 'cloud://ok', status: 0, errMsg: 'ok' },
            { fileID: 'cloud://failed', status: -1, errMsg: 'permission denied' }
          ]
        }),
      report
    );

    expect(failed).toEqual(['cloud://failed']);
    expect(report).toHaveBeenCalledWith(
      expect.stringContaining('部分'),
      expect.objectContaining({ failedFileIds: ['cloud://failed'] })
    );
  });

  it('按固定上限分批并将请求异常记为整批失败', async () => {
    const fileIds = Array.from(
      { length: DELETE_FILE_BATCH_SIZE + 1 },
      (_, index) => `cloud://file-${String(index)}`
    );
    const deleteBatch = vi
      .fn()
      .mockImplementationOnce((batch: string[]) =>
        Promise.resolve({
          fileList: batch.map((fileID) => ({ fileID, status: 0, errMsg: 'ok' }))
        })
      )
      .mockRejectedValueOnce(new Error('network'));

    const failed = await cleanupCloudFiles(fileIds, deleteBatch, vi.fn());

    expect(deleteBatch).toHaveBeenCalledTimes(2);
    expect(deleteBatch.mock.calls[0]?.[0]).toHaveLength(DELETE_FILE_BATCH_SIZE);
    expect(failed).toEqual([fileIds.at(-1)]);
  });
});
