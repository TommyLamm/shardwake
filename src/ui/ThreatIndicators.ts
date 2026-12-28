// 畫面外的威脅（M7-19）：看不到、但快要打到自己的攻擊，在畫面邊緣畫一個指向來源的三角，越接近生效越大。
// 和受擊方向弧（DamageOverlay 的 .sw-dmgdir）分開：三角 = 快要發生，在畫面的邊；弧 = 已經發生，在準星周圍。
// 三角是預先畫好的小 Canvas（黑芯、訊號紅的邊，和地面的尖齒同一個語法），每畫面只改 opacity／transform。
import { SystemOrder, type FrameInfo, type GameSystem } from '@/core/Game';
import { ROLE_PALETTE, roleHex } from '@/fx/language/VisualLanguage';
import type { ThreatIndicator } from '@/fx/threat/ThreatSystem';

export interface ThreatIndicatorStyle {
  /** 離畫面中心多遠（畫面半寬、半高的比例）。 */
  reachX: number;
  reachY: number;
  /** 邊長（畫面短邊的比例）與急迫時放大到幾倍。 */
  size: number;
  grow: number;
  /** 出現與消失的時間（s）。 */
  fade: number;
}
export const THREAT_INDICATOR_STYLE: ThreatIndicatorStyle = { reachX: 0.86, reachY: 0.8, size: 0.05, grow: 1.7, fade: 0.09 };

export interface ThreatIndicatorsOptions {
  container: HTMLElement;
  getIndicators: () => readonly Readonly<ThreatIndicator>[];
  getSize: () => { width: number; height: number };
  isEnabled: () => boolean;
}

const PX = 96;

/** 尖端朝上的三角：黑芯、紅邊、外圍一圈深色，中間一條紅色的倒數縫。 */
export function drawThreatTriangle(ctx: CanvasRenderingContext2D, size: number, color: string): void {
  const path = (k: number): void => {
    const c = size / 2;
    ctx.beginPath();
    ctx.moveTo(c, c - 0.42 * size * k);
    ctx.lineTo(c + 0.4 * size * k, c + 0.3 * size * k);
    ctx.lineTo(c, c + 0.14 * size * k);
    ctx.lineTo(c - 0.4 * size * k, c + 0.3 * size * k);
    ctx.closePath();
  };
  ctx.clearRect(0, 0, size, size);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgb(4 5 8 / 85%)';
  ctx.lineWidth = size * 0.15;
  path(0.92);
  ctx.stroke();
  ctx.fillStyle = color;
  path(0.98);
  ctx.fill();
  ctx.fillStyle = 'rgb(8 4 6)';
  path(0.52);
  ctx.fill();
}

interface Slot {
  readonly el: HTMLCanvasElement;
  o: number;
  angle: number;
  scale: number;
  transform: string;
}

export class ThreatIndicators implements GameSystem {
  readonly name = 'threatIndicators';
  readonly order = SystemOrder.ui;
  readonly root: HTMLElement;
  private readonly slots: Slot[] = [];
  private version = -1;
  private size = 0;

  constructor(
    private readonly options: ThreatIndicatorsOptions,
    readonly style: ThreatIndicatorStyle = THREAT_INDICATOR_STYLE,
  ) {
    const root = document.createElement('div');
    root.className = 'sw-threatdir';
    root.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < options.getIndicators().length; i++) {
      const el = document.createElement('canvas');
      el.width = el.height = PX;
      el.style.opacity = '0';
      root.appendChild(el);
      this.slots.push({ el, o: 0, angle: 0, scale: 1, transform: '' });
    }
    options.container.appendChild(root);
    this.root = root;
  }

  /** 尺寸或角色色（色盲模式）改變時重畫；載入時先呼叫一次。 */
  prepare(): void {
    const { width, height } = this.options.getSize();
    const size = Math.max(18, Math.round(Math.min(width, height) * this.style.size));
    if (size !== this.size) {
      this.size = size;
      for (const s of this.slots) s.el.style.width = s.el.style.height = `${size}px`;
    }
    if (this.version === ROLE_PALETTE.version) return;
    this.version = ROLE_PALETTE.version;
    const color = `#${roleHex('threat').toString(16).padStart(6, '0')}`;
    for (const s of this.slots) {
      const ctx = s.el.getContext('2d');
      if (ctx) drawThreatTriangle(ctx, PX, color);
    }
  }

  render(_alpha: number, frame: Readonly<FrameInfo>): void {
    this.prepare();
    const st = this.style;
    const { width, height } = this.options.getSize();
    const on = this.options.isEnabled();
    const list = this.options.getIndicators();
    const step = frame.realDt / Math.max(0.01, st.fade);
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      const q = list[i]!;
      const want = on && q.active;
      if (want) {
        s.angle = q.angle;
        s.scale = 1 + (st.grow - 1) * q.urgency;
      } else if (s.o === 0) continue;
      const o = want ? Math.min(1, s.o + step) : on ? Math.max(0, s.o - step) : 0;
      if (o !== s.o) {
        s.o = o;
        s.el.style.opacity = o.toFixed(3);
      }
      if (o === 0) continue;
      const x = Math.sin(s.angle) * width * 0.5 * st.reachX;
      const y = -Math.cos(s.angle) * height * 0.5 * st.reachY;
      // 取整到看不出差別的程度，樣式才不會每畫面都改。
      const transform = `translate(-50%, -50%) translate(${Math.round(x)}px, ${Math.round(y)}px) rotate(${s.angle.toFixed(2)}rad) scale(${s.scale.toFixed(2)})`;
      if (transform !== s.transform) {
        s.transform = transform;
        s.el.style.transform = transform;
      }
    }
  }

  dispose(): void {
    this.root.remove();
  }
}
