export interface DeleteFileResult {
  fileList: Array<{ fileID: string; status: number; errMsg: string }>;
}

type DeleteFileBatch = (fileList: string[]) => Promise<DeleteFileResult>;
type ReportFailure = (message: string, detail: Record<string, unknown>) => void;

export const DELETE_FILE_BATCH_SIZE = 50;

export async function cleanupCloudFiles(
  fileIds: string[],
  deleteBatch: DeleteFileBatch,
  reportFailure: ReportFailure = (message, detail) => {
    console.error(message, detail);
  }
): Promise<string[]> {
  const uniqueFileIds = [...new Set(fileIds.filter(Boolean))];
  const failedFileIds: string[] = [];
  for (let offset = 0; offset < uniqueFileIds.length; offset += DELETE_FILE_BATCH_SIZE) {
    const batch = uniqueFileIds.slice(offset, offset + DELETE_FILE_BATCH_SIZE);
    try {
      const result = await deleteBatch(batch);
      const resultById = new Map(result.fileList.map((entry) => [entry.fileID, entry]));
      const failedBatch = batch.filter((fileId) => resultById.get(fileId)?.status !== 0);
      if (failedBatch.length > 0) {
        failedFileIds.push(...failedBatch);
        reportFailure('物品已删除，但部分云存储图片清理失败', {
          failedFileIds: failedBatch,
          errors: failedBatch.map((fileId) => resultById.get(fileId)?.errMsg ?? '缺少删除结果')
        });
      }
    } catch (error) {
      failedFileIds.push(...batch);
      reportFailure('物品已删除，但云存储图片清理请求失败', {
        failedFileIds: batch,
        error
      });
    }
  }
  return failedFileIds;
}
