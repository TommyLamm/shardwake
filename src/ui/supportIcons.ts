// 手雷與超載的圖示（M7-07）：程序 SVG，24 × 24 格、只用 currentColor，所以灰階與色盲模式都靠外形分辨。
// HUD、物品卡、背包與地上的掉落物提示共用這一組。畫法：外形填滿（f）、線條描邊（s，預設寬 2）、挖空（h，用底色畫在上面）。
import { svg } from '@/ui/dom';

export type SupportIconId = 'frag' | 'arc' | 'cryo' | 'singularity' | 'sticky' | 'timeslow' | 'overclock' | 'orbital';

interface Stroke {
  d: string;
  /** f 填滿、s 描邊、h 挖空的線。 */
  k: 'f' | 's' | 'h';
  w?: number;
}
const f = (d: string): Stroke => ({ d, k: 'f' });
const s = (d: string, w = 2): Stroke => ({ d, k: 's', w });
const hole = (d: string, w = 1.8): Stroke => ({ d, k: 'h', w });
const circle = (x: number, y: number, r: number): string => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

export const SUPPORT_ICONS: Readonly<Record<SupportIconId, readonly Stroke[]>> = {
  // 石球與裂紋
  frag: [f(circle(12, 13, 9)), f('M9 1h6v4H9z'), hole('M4 11l5 2 1 4 5 1 2 4M9 13l4-5 1-4M15 18l1-5 5-2')],
  // 分岔的折線
  arc: [s('M13 1l-4 8 5 2-3 11', 2.8), s('M9 9L2 13l1 5M14 11l7 2 1 6', 2)],
  // 並立的三根直角晶柱
  cryo: [f('M12 1l3.5 4.5V23h-7V5.5z'), f('M4 10l2.5 3.5V23h-5v-9.5z'), f('M20 7l2.5 3.5V23h-5V10.5z')],
  // 黑芯與傾斜的吸積環
  singularity: [f(circle(12, 12, 4.6)), s('M8 7.2C3.6 9.4 1 12.6 1.9 14.6c1.2 2.7 7.5 2 14-1.5s8.7-7.4 6.2-9', 2), s('M21 14.5c-1.5 4-5 6.5-9 6.5', 1.6)],
  // 帶倒鉤的鑄塊
  sticky: [f('M7.5 6h9l3.5 6-3.5 6h-9L4 12z'), s('M7.5 6L4 1.5M4 1.5L2 5M16.5 6L20 1.5M20 1.5L22 5M7.5 18L4 22.5M4 22.5L2 19M16.5 18l3.5 4.5M20 22.5l2-3.5', 1.8), hole(circle(12, 12, 2.4), 1.8)],
  // 日晷：刻度與斜針
  timeslow: [s(circle(12, 12, 10), 2), s('M12 2v4M12 18v4M2 12h4M18 12h4', 2), f('M11 13.5L19 5l-5.5 10z')],
  // 並排的三圈槍口環
  overclock: [s('M4.5 3a3 9 0 1 0 .01 0z', 2), s('M12 3a3 9 0 1 0 .01 0z', 2), s('M19.5 3a3 9 0 1 0 .01 0z', 2)],
  // 從天而降的光矛與落點環
  orbital: [f('M10.5 1h3v13L12 19l-1.5-5z'), s('M7.5 14.2C4 15 2 16.4 2 18c0 2.4 4.5 4 10 4s10-1.6 10-4c0-1.6-2-3-5.5-3.8', 2), s('M5 2v7M19 2v7', 1.6)],
};

/** 建立圖示；title 省略 = 裝飾（旁邊已經有名稱）。 */
export function supportIcon(id: SupportIconId, title?: string): SVGSVGElement {
  const el = svg('svg', { viewBox: '0 0 24 24', class: 'sw-sicon', 'data-icon': id, ...(title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': 'true' }) });
  for (const p of SUPPORT_ICONS[id])
    el.append(svg('path', p.k === 'f' ? { d: p.d, fill: 'currentColor' } : { d: p.d, fill: 'none', stroke: p.k === 'h' ? 'var(--sw-sicon-hole, #10141a)' : 'currentColor', 'stroke-width': String(p.w), 'stroke-linejoin': 'miter', 'stroke-linecap': 'butt' }));
  return el;
}

/** 只在 id 改變時換圖（HUD 每畫面呼叫）。 */
export class IconSlot {
  private last: SupportIconId | null = null;
  constructor(readonly el: HTMLElement) {}
  set(id: SupportIconId): void {
    if (id === this.last) return;
    this.last = id;
    this.el.replaceChildren(supportIcon(id));
  }
}
