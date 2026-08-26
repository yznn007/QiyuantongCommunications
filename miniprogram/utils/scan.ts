import { routes } from './routes';
import type { ScanResultDto } from '../models/core-api';

export async function scanInventoryCode(): Promise<string | null> {
  try {
    const result = await wx.scanCode({ scanType: ['barCode', 'qrCode'] });
    return result.result.trim() || null;
  } catch {
    return null;
  }
}

export function routeForScanResult(result: ScanResultDto): string | null {
  if (result.kind === 'stockItem') return routes.stockItem(result.id);
  return routes.part(result.id);
}
