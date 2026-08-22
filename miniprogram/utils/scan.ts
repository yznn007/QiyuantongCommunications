export type InternalTarget = { kind: 'item'; id: string } | { kind: 'instance'; id: string };

const INTERNAL_CODE = /^qyt:v1:(item|instance):([A-Za-z0-9_-]+)$/;

export function parseInternalCode(raw: string): InternalTarget | null {
  const match = INTERNAL_CODE.exec(raw.trim());
  if (!match) return null;
  const kind = match[1];
  const id = match[2];
  if (!id || (kind !== 'item' && kind !== 'instance')) return null;
  return { kind, id };
}

export async function scanInventoryCode(): Promise<string | null> {
  try {
    const result = await wx.scanCode({ scanType: ['barCode', 'qrCode'] });
    return result.result.trim() || null;
  } catch {
    return null;
  }
}
