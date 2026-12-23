// 狙擊鏡遮罩與倍率顯示（M1-11；M6-02 重畫分劃、加上倍率）。
//
// - 瞄具為 scope 的武器開鏡完成時，顯示圓形視野外的黑色遮罩與密位分劃（DOM + SVG，不佔 draw call）。
//   世界的 FOV 縮放由 CameraRig.fovZoom（M1-10）處理，viewmodel 在同時隱藏（Viewmodel.state.scope）。
// - 倍率（×4.6）：狙擊鏡開鏡時一直顯示；其他瞄具只在滾輪調整倍率後短暫顯示。
import { SystemOrder, type GameSystem } from '@/core/Game';

export interface ScopeInfo {
  /** 遮罩程度 0..1（Viewmodel.state.scope）。 */
  scope: number;
  /** 開鏡進度 0..1 與目前武器的倍率。 */
  ads: number;
  zoom: number;
}

export interface ScopeOverlayOptions {
  container: HTMLElement;
  getInfo: () => Readonly<ScopeInfo>;
  /** 調整倍率後顯示多久（s）。 */
  zoomHold?: number;
}

/** 倍率文字：整數不帶小數。 */
export function formatZoom(zoom: number): string {
  const z = Math.round(zoom * 10) / 10;
  return `×${Number.isInteger(z) ? z.toFixed(0) : z.toFixed(1)}`;
}

/** 密位分劃（viewBox −50..50 = 鏡片直徑）。 */
function reticleSvg(): string {
  const ticks: string[] = [];
  for (let i = 1; i <= 5; i++) {
    const d = i * 5;
    const h = i % 5 === 0 ? 1.6 : 0.9;
    ticks.push(`M${d} ${-h}V${h}M${-d} ${-h}V${h}M${-h} ${d}H${h}`);
    if (i < 3) ticks.push(`M${-h} ${-d}H${h}`);
  }
  return (
    '<svg class="sw-scope-reticle" viewBox="-50 -50 100 100" aria-hidden="true">' +
    '<path class="sw-scope-thick" d="M-50 0H-28M28 0H50M0 28V50"/>' +
    `<path class="sw-scope-thin" d="M-28 0H-1.6M1.6 0H28M0 1.6V28M0 -14V-1.6${ticks.join('')}"/>` +
    '<path class="sw-scope-drop" d="M-3.4 10H3.4M-2.6 15H2.6M-1.8 20H1.8"/>' +
    '<circle class="sw-scope-dot" r="0.42"/></svg>'
  );
}

export class ScopeOverlay implements GameSystem {
  readonly name = 'scopeOverlay';
  readonly order = SystemOrder.ui;
  readonly root: HTMLDivElement;
  readonly zoomLabel: HTMLDivElement;
  amount = 0;
  private written = -1;
  private writtenZoom = -1;
  private lastZoom = 0;
  private hold = 0;
  private labelOpacity = -1;

  constructor(private readonly options: ScopeOverlayOptions) {
    const root = document.createElement('div');
    root.className = 'sw-scope';
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = `<div class="sw-scope-lens">${reticleSvg()}</div>`;
    root.hidden = true;
    const label = document.createElement('div');
    label.className = 'sw-zoom';
    label.setAttribute('aria-hidden', 'true');
    label.hidden = true;
    options.container.append(root, label);
    this.root = root;
    this.zoomLabel = label;
  }

  render(_alpha = 1, frame?: Readonly<{ dt: number }>): void {
    const info = this.options.getInfo();
    const a = Math.min(1, Math.max(0, info.scope));
    this.amount = a;
    if (Math.abs(a - this.written) >= 0.005) {
      this.written = a;
      this.root.hidden = a <= 0;
      this.root.style.opacity = a.toFixed(3);
    }
    // 倍率：開鏡中改變時重新計時；切槍或收鏡時不觸發。
    this.hold = Math.max(0, this.hold - (frame?.dt ?? 0));
    if (info.ads > 0.5 && this.lastZoom > 0 && Math.abs(info.zoom - this.lastZoom) > 1e-3) this.hold = this.options.zoomHold ?? 1.2;
    this.lastZoom = info.ads > 0.5 ? info.zoom : 0;
    const o = Math.max(a, Math.min(1, this.hold / 0.3)) * Math.min(1, Math.max(0, info.ads * 2 - 1));
    if (Math.abs(o - this.labelOpacity) >= 0.01) {
      this.labelOpacity = o;
      this.zoomLabel.hidden = o <= 0;
      this.zoomLabel.style.opacity = o.toFixed(2);
    }
    if (o > 0 && info.zoom !== this.writtenZoom) {
      this.writtenZoom = info.zoom;
      this.zoomLabel.textContent = formatZoom(info.zoom);
    }
  }

  dispose(): void {
    this.root.remove();
    this.zoomLabel.remove();
  }
}
