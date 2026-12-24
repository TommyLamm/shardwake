// 進入房間的提示（M7-09）：房間名稱從場景裡的看板搬到這裡——守序者的字形加上房名，出現幾秒後淡出。
// 同一間房短時間內再進去不重複顯示（在門口來回不會一直跳）；暫停時停住。
import { StyleSlot, TextSlot, VisibleSlot, h, svg } from '@/ui/dom';
import type { HudFrame, HudWidget } from '@/ui/Hud';
import { glyphSvgPath, wardenGlyphs, type WardenId } from '@/world/glyphs';

export interface RoomTitle {
  name: string;
  warden: WardenId;
  /** 房間模組的 id：決定用哪一個字形（同一間房永遠同一個字）。 */
  moduleId: string;
}

export interface RoomTitleConfig {
  /** 完整顯示的秒數、淡入與淡出的秒數。 */
  hold: number;
  fadeIn: number;
  fadeOut: number;
  /** 離開後多久內再進同一間不重複顯示（s）。 */
  repeat: number;
}

export const ROOM_TITLE_CONFIG: RoomTitleConfig = { hold: 2.6, fadeIn: 0.35, fadeOut: 0.9, repeat: 45 };

/** 房間模組對應的字形編號（0–5）。鏡像的房間和原本的同一個字。 */
export function roomGlyph(moduleId: string): number {
  let n = 0;
  for (const c of moduleId.replace(/~.*$/, '')) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return n % 6;
}

/** 顯示多久之後的不透明度（0 = 已經結束）。 */
export function titleOpacity(age: number, c: RoomTitleConfig = ROOM_TITLE_CONFIG): number {
  if (age < c.fadeIn) return c.fadeIn > 0 ? age / c.fadeIn : 1;
  const out = age - c.fadeIn - c.hold;
  return out <= 0 ? 1 : Math.max(0, 1 - out / Math.max(1e-3, c.fadeOut));
}

export class RoomTitleWidget implements HudWidget {
  readonly id = 'roomTitle';
  readonly anchor = 'top' as const;
  readonly order = 5;
  readonly root: HTMLElement;
  private readonly visible: VisibleSlot;
  private readonly name: TextSlot;
  private readonly alpha: StyleSlot;
  private readonly glyph: SVGElement;
  private readonly left = new Map<number, number>();
  private current: number | null = null;
  private time = 0;
  private age = Infinity;

  constructor(private readonly o: { /** 玩家所在房間的編號（每畫面問一次）。 */ room(): number | null; /** 房間的名稱與字形（換房間時才問）。 */ title(index: number): RoomTitle; config?: RoomTitleConfig }) {
    this.glyph = svg('path', { fill: 'none', stroke: 'currentColor', 'stroke-width': '0.42', 'stroke-linecap': 'round' });
    const icon = svg('svg', { viewBox: '-0.4 -0.4 4.8 4.8', class: 'sw-roomtitle-glyph', 'aria-hidden': 'true' });
    icon.append(this.glyph);
    const nameEl = h('span', { class: 'sw-roomtitle-name' });
    this.root = h('div', { class: 'sw-roomtitle' }, [icon, nameEl]);
    this.visible = new VisibleSlot(this.root);
    this.name = new TextSlot(nameEl);
    this.alpha = new StyleSlot(this.root, 'opacity', (v) => v.toFixed(2), 0.01);
    this.root.hidden = true;
  }

  update(frame: Readonly<HudFrame>): void {
    const c = this.o.config ?? ROOM_TITLE_CONFIG;
    this.time += frame.dt;
    this.age += frame.dt;
    const room = this.o.room();
    if (room !== null && room !== this.current) {
      if (this.current !== null) this.left.set(this.current, this.time);
      this.current = room;
      const last = this.left.get(room);
      if (last === undefined || this.time - last > c.repeat) {
        const { name, warden, moduleId } = this.o.title(room);
        this.name.set(name);
        this.glyph.setAttribute('d', glyphSvgPath(wardenGlyphs(warden)[roomGlyph(moduleId)]!));
        this.age = 0;
      }
    }
    const a = titleOpacity(this.age, c);
    this.visible.set(a > 0 && frame.mode === 'playing');
    if (a > 0) this.alpha.set(a);
  }

  reset(): void {
    this.left.clear();
    this.current = null;
    this.age = Infinity;
  }
}
