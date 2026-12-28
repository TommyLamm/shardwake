// 命中標記（M1-12；M1-14 組合進 HUD）：畫面中心的標記。形狀先於顏色（M7-17）：一般 = 象牙白的四條斜線、
// 弱點 = 琥珀色的菱形、擊殺 = 四條斜線加一圈往外擴的晶紋環（短暫放大與輕微震動）。
// 由 `combat:hit`（每步彙總一次）觸發；新命中的優先度不低於目前顯示中的才會取代（擊殺不會被同時的一般命中蓋掉）。
// DOM（CSS 變數），值改變時才寫入，不佔 draw call。設定「命中標記」可關閉。
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type FrameInfo, type GameSystem } from '@/core/Game';
import { FEEDBACK_CONFIG, type HitMarkerConfig } from '@/ui/FeedbackConfig';
import { hitMarkerStyle, type HitMarkerStyle, type MarkerKind } from '@/ui/feedbackMath';

export interface HitMarkerOptions {
  container: HTMLElement;
  bus: EventBus<GameEvents>;
  config?: HitMarkerConfig;
  isEnabled?: () => boolean;
}

const RANK: Record<MarkerKind, number> = { immune: 0, hit: 1, crit: 2, kill: 3 };

/** 擊殺的晶紋環：八邊形刻環加四道短線（64 × 64 的座標）。 */
const KILL_RING = 'M22 3h20M51 9l8 13M61 42l-10 13M42 61H22M13 55L3 42M3 22L13 9M32 1v7M63 32h-7M32 63v-7M1 32h7';
const KILL_RING_PX = 160;

/** 畫好擊殺環。只在建立與換色時畫；播放時只縮放圖層（用 SVG 的話每一格都要重新光柵化，第一次擊殺會多一個約 80 ms 的長幀）。 */
function drawKillRing(canvas: HTMLCanvasElement, color: string): void {
  canvas.width = canvas.height = KILL_RING_PX;
  // 用軟體畫，不讓瀏覽器為這一次描邊編譯 GPU 管線。
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  ctx.scale(KILL_RING_PX / 64, KILL_RING_PX / 64);
  const path = new Path2D(KILL_RING);
  ctx.strokeStyle = 'rgb(0 0 0 / 70%)';
  ctx.lineWidth = 5;
  ctx.stroke(path);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.4;
  ctx.stroke(path);
}

export class HitMarker implements GameSystem {
  readonly name = 'hitMarker';
  readonly order = SystemOrder.ui;
  readonly root: HTMLElement;
  readonly config: HitMarkerConfig;
  kind: MarkerKind = 'hit';
  age = Infinity;
  /** 累計觸發次數（除錯、測試）。 */
  readonly counts = { hit: 0, crit: 0, kill: 0, immune: 0 };
  private readonly style: HitMarkerStyle = { visible: false, opacity: 0, size: 0, scale: 1, color: '', shakeX: 0, shakeY: 0, ring: 0 };
  private readonly ring: HTMLCanvasElement;
  private ringColor = '';
  private readonly off: (() => void)[];
  private written = { o: -1, size: -1, color: '', sx: 0, sy: 0, th: -1, gap: -1, kind: '', ring: -1 };

  constructor(private readonly options: HitMarkerOptions) {
    this.config = options.config ?? FEEDBACK_CONFIG.hitMarker;
    const root = document.createElement('div');
    root.className = 'sw-hitmarker';
    root.setAttribute('aria-hidden', 'true');
    for (const cls of ['sw-hm-a', 'sw-hm-b', 'sw-hm-c', 'sw-hm-d']) {
      const i = document.createElement('i');
      i.className = cls;
      root.appendChild(i);
    }
    this.ring = document.createElement('canvas');
    drawKillRing(this.ring, (this.ringColor = this.config.colorKill));
    root.appendChild(this.ring);
    root.dataset.kind = this.written.kind = 'hit';
    options.container.appendChild(root);
    this.root = root;
    this.off = [
      options.bus.on('combat:hit', (e) => this.trigger(e.kind)),
      // 牆外的神軀（M7-15）：不走 combat:hit，命中率與命中音效不受影響。
      options.bus.on('weapon:backdrop', () => this.trigger('immune')),
    ];
  }

  /** 顯示命中標記（kind 不比目前顯示中的弱時才取代）。 */
  trigger(kind: MarkerKind): void {
    if (this.options.isEnabled && !this.options.isEnabled()) return;
    this.counts[kind]++;
    const showing = this.age < this.durationOf(this.kind);
    // 免疫不延長正在顯示的命中標記。
    if (showing && RANK[kind] < RANK[this.kind] && kind === 'immune') return;
    this.kind = showing && RANK[this.kind] > RANK[kind] ? this.kind : kind;
    this.age = 0;
  }

  private durationOf(kind: MarkerKind): number {
    const c = this.config;
    return kind === 'kill' ? c.killDuration : kind === 'crit' ? c.critDuration : c.duration;
  }

  render(_alpha: number, frame: Readonly<FrameInfo>): void {
    if (this.age < Infinity) this.age += frame.realDt;
    const st = hitMarkerStyle(this.config, this.kind, this.age, this.style);
    const w = this.written;
    const s = this.root.style;
    const o = st.visible ? st.opacity : 0;
    if (Math.abs(o - w.o) > 0.004) {
      s.opacity = o.toFixed(3);
      w.o = o;
    }
    if (!st.visible) return;
    if (this.kind !== w.kind) {
      this.root.dataset.kind = w.kind = this.kind;
    }
    if (st.ring > 0 && this.ringColor !== this.config.colorKill) drawKillRing(this.ring, (this.ringColor = this.config.colorKill));
    if (st.ring > 0 && Math.abs(st.ring - w.ring) > 0.05) {
      this.ring.style.transform = `translate(-50%, -50%) scale(${(st.ring / 32).toFixed(3)})`;
      w.ring = st.ring;
    }
    if (Math.abs(st.size - w.size) > 0.05) {
      s.setProperty('--sw-hm-len', `${st.size.toFixed(2)}px`);
      w.size = st.size;
    }
    if (st.color !== w.color) {
      s.setProperty('--sw-hm-color', st.color);
      w.color = st.color;
    }
    if (this.config.thickness !== w.th || this.config.gap !== w.gap) {
      s.setProperty('--sw-hm-th', `${this.config.thickness}px`);
      s.setProperty('--sw-hm-gap', `${this.config.gap}px`);
      w.th = this.config.thickness;
      w.gap = this.config.gap;
    }
    if (st.shakeX !== w.sx || st.shakeY !== w.sy) {
      s.transform = `translate(${st.shakeX.toFixed(2)}px, ${st.shakeY.toFixed(2)}px)`;
      w.sx = st.shakeX;
      w.sy = st.shakeY;
    }
  }

  dispose(): void {
    for (const off of this.off) off();
    this.root.remove();
  }
}
