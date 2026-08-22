export async function chooseAndUploadImages(
  existingCount: number,
  maxCount = 6
): Promise<string[]> {
  const count = Math.max(0, maxCount - existingCount);
  if (!count) return [];
  const selection = await wx.chooseMedia({
    count,
    mediaType: ['image'],
    sourceType: ['album', 'camera'],
    sizeType: ['compressed']
  });
  const fileIds: string[] = [];
  for (const file of selection.tempFiles) {
    let filePath = file.tempFilePath;
    try {
      const compressed = await wx.compressImage({ src: filePath, quality: 78 });
      filePath = compressed.tempFilePath;
    } catch {
      /* 原图已可用时继续上传 */
    }
    const extension = filePath.match(/\.([A-Za-z0-9]+)$/)?.[1] ?? 'jpg';
    const cloudPath = `inventory/${String(Date.now())}-${Math.random().toString(36).slice(2, 10)}.${extension}`;
    const result = await wx.cloud.uploadFile({ cloudPath, filePath });
    fileIds.push(result.fileID);
  }
  return fileIds;
}

export async function removeCloudFiles(fileList: string[]): Promise<void> {
  if (!fileList.length) return;
  try {
    await wx.cloud.deleteFile({ fileList });
  } catch {
    /* 清理失败不阻断业务 */
  }
}
