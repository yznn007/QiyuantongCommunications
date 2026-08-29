import { coreInventoryApi } from '../../services/core-inventory-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import { scanInventoryCode } from '../../utils/scan';
import {
  applyScannedCode,
  applyScanResult,
  createScanViewState,
  resolveScanCode,
  updateManualScanCode,
  type ScanViewState
} from './scan-view-model';

const initialAppearance = currentAppearancePresentation();

Page({
  autoStarted: false,
  data: {
    appearanceStyle: initialAppearance.style,
    resolving: false,
    view: createScanViewState() as ScanViewState
  },

  onShow() {
    syncAppearance(this);
    if (!this.autoStarted) {
      this.autoStarted = true;
      void this.startCameraScan();
    }
  },

  onManualInput(event: WechatMiniprogram.Input) {
    this.setData({ view: updateManualScanCode(this.data.view, event.detail.value) });
  },

  async onManualSubmit() {
    if (this.data.resolving) return;
    await this.resolve(this.data.view.manualCode);
  },

  async onRetryCamera() {
    if (this.data.resolving) return;
    await this.startCameraScan();
  },

  async startCameraScan() {
    if (this.data.resolving) return;
    this.setData({ view: createScanViewState() });
    const code = await scanInventoryCode();
    const nextView = applyScannedCode(this.data.view, code);
    this.setData({ view: nextView });
    if (code) await this.resolve(code);
  },

  async resolve(rawCode: string) {
    this.setData({ resolving: true });
    const resolved = await resolveScanCode(coreInventoryApi, rawCode);
    if (!resolved.ok) {
      this.setData({
        resolving: false,
        view: applyScanResult(this.data.view, { ok: false, error: resolved.error })
      });
      return;
    }

    const nextView = applyScanResult(this.data.view, { ok: true, data: resolved.result });
    this.setData({ resolving: false, view: nextView });
    if (resolved.navigationUrl) await wx.navigateTo({ url: resolved.navigationUrl });
  }
});
