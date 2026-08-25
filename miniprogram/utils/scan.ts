export async function scanInventoryCode(): Promise<string | null> {
  try {
    const result = await wx.scanCode({ scanType: ['barCode', 'qrCode'] });
    return result.result.trim() || null;
  } catch {
    return null;
  }
}
