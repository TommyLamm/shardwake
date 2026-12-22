// 手把的介面導覽（M5-07 焦點系統）。
//
// 不需要介面登記：每次操作時直接掃描「目前顯示的選單畫面」裡可以操作的元素（按鈕、下拉、滑桿、輸入框、格子），用畫面上的位置
// 決定方向鍵的下一個焦點。新的面板只要用一般的 button／input／select（或 GearGrid 的格子）就能用手把操作。
//
//   十字鍵／搖桿   移動焦點（按住會連續移動）；焦點在滑桿或下拉時，左右改變數值
//   確定           click()；焦點在已選取的格子（is-selected）上時送出 dblclick（裝備、買賣、轉移、習得）
//   返回           交給 host.back()（合成 Esc，沿用每個畫面自己的處理）
//   次要           右鍵選單（背包：標記垃圾）
//   LB／RB         切換焦點所在區塊的頁籤（role=tablist）
//   另一支搖桿     捲動焦點所在的捲動區
//   詳細數值       按住 = 比較鍵
//
// 焦點以自己的記錄為準（class sw-pad-focus），另外嘗試 element.focus()：平台 iframe 可能不允許沒有使用者手勢時移動焦點。
// 畫面重繪（格子重建）後以穩定的 key 找回同一個元素，找不到時用原位置最近的元素。
// 需要自訂的畫面可以監聽焦點元素冒泡上來的 'sw-pad-focus' 事件（例如技能樹把節點捲進畫面）；沒有人 preventDefault 時，格子會自動選取。
import type { GamepadBindings } from '@/input/GamepadBindings';
import { PAD, PAD_BUTTON_COUNT } from '@/input/GamepadConfig';
import type { PadSnapshot, PadUiSink } from '@/input/Gamepad';

export type NavDir = 'up' | 'down' | 'left' | 'right';

export interface NavRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const PAD_NAV_CONFIG = {
  /** 按住方向：第一次重複的延遲與之後的間隔（s）。 */
  repeatDelay: 0.34,
  repeatInterval: 0.09,
  stick: 0.55,
  /** 橫向偏移的權重（越大越偏好正對的元素）。 */
  crossWeight: 2.4,
  /** 捲動速度（px/s）。 */
  scrollSpeed: 1100,
  /** 滑桿：左右一次移動範圍的比例（不小於 step）。 */
  rangeFraction: 0.05,
  /** 設定按鍵時等待輸入的時間（s），逾時取消（任何按鍵都可能是要設定的，沒有取消鍵）。 */
  captureTime: 5,
};

const gap = (a0: number, a1: number, b0: number, b1: number): number => Math.max(0, b0 - a1, a0 - b1);

/**
 * 從 from 往 dir 的下一個元素（索引；沒有時 −1）：只看在那個方向上的元素（邊緣或中心在前方），
 * 分數 = 主軸距離 + crossWeight × 沒有重疊的橫向距離 + 少量中心偏移，取最小。
 */
export function pickNeighbour(from: Readonly<NavRect>, rects: readonly Readonly<NavRect>[], dir: NavDir, skip = -1): number {
  const vertical = dir === 'up' || dir === 'down';
  const sign = dir === 'down' || dir === 'right' ? 1 : -1;
  const [a0, a1, c0, c1] = vertical ? [from.top, from.bottom, from.left, from.right] : [from.left, from.right, from.top, from.bottom];
  let best = -1;
  let score = Infinity;
  for (let i = 0; i < rects.length; i++) {
    if (i === skip) continue;
    const r = rects[i]!;
    const [b0, b1, d0, d1] = vertical ? [r.top, r.bottom, r.left, r.right] : [r.left, r.right, r.top, r.bottom];
    const centre = ((b0 + b1) / 2 - (a0 + a1) / 2) * sign;
    // 前緣要超過（容許少量重疊）：同一列高度不同的元素不算「下面」。
    const ahead = sign > 0 ? b0 - a1 : a0 - b1;
    const tol = Math.min(a1 - a0, b1 - b0) * 0.5;
    if (centre <= 0.5 || ahead < -tol) continue;
    const s = Math.max(0, ahead) + PAD_NAV_CONFIG.crossWeight * gap(c0, c1, d0, d1) + 0.15 * Math.abs((d0 + d1) / 2 - (c0 + c1) / 2) + 0.05 * centre;
    if (s < score) {
      score = s;
      best = i;
    }
  }
  return best;
}

/** 最靠近 from 中心的元素。 */
export function nearestRect(from: Readonly<NavRect>, rects: readonly Readonly<NavRect>[]): number {
  let best = -1;
  let min = Infinity;
  const x = (from.left + from.right) / 2;
  const y = (from.top + from.bottom) / 2;
  rects.forEach((r, i) => {
    const d = Math.hypot((r.left + r.right) / 2 - x, (r.top + r.bottom) / 2 - y);
    if (d < min) {
      min = d;
      best = i;
    }
  });
  return best;
}

/** 按住方向的重複：按下立即觸發，之後先等 repeatDelay 再每 repeatInterval 觸發；回傳這個畫面要移動的次數。 */
export class DirRepeater {
  private dir: NavDir | null = null;
  private wait = 0;

  step(dir: NavDir | null, dt: number): number {
    if (dir !== this.dir) {
      this.dir = dir;
      this.wait = PAD_NAV_CONFIG.repeatDelay;
      return dir ? 1 : 0;
    }
    if (!dir) return 0;
    this.wait -= dt;
    let n = 0;
    while (this.wait <= 0 && n < 4) {
      n++;
      this.wait += PAD_NAV_CONFIG.repeatInterval;
    }
    return n;
  }
}

export function stickDir(x: number, y: number, threshold = PAD_NAV_CONFIG.stick): NavDir | null {
  if (Math.hypot(x, y) < threshold) return null;
  if (Math.abs(x) > Math.abs(y)) return x > 0 ? 'right' : 'left';
  return y > 0 ? 'down' : 'up';
}

/** 畫面重繪後找回元素用的 key：data-uid／data-skill／data-key 優先，其次 id、dataset、文字。 */
export function focusKey(el: Pick<HTMLElement, 'id' | 'dataset' | 'tagName'> & { className?: unknown }): string {
  const d = el.dataset;
  if (d.uid) return `uid:${d.uid}`;
  if (el.id) return `id:${el.id}`;
  const data = Object.keys(d)
    .filter((k) => k !== 'autofocus' && k !== 'sound' && k !== 'state' && k !== 'cmp')
    .sort()
    .map((k) => `${k}=${d[k]}`)
    .join('&');
  const cls = typeof el.className === 'string' ? el.className.split(/\s+/).filter((c) => c && !c.startsWith('is-') && c !== 'sw-pad-focus').join('.') : '';
  return `${el.tagName}.${cls}?${data}`;
}

/** 捕捉到的按鍵（手把配置頁）。 */
export interface PadCapture {
  button: number;
  mod?: number;
}

export interface PadNavigatorHost {
  /** 目前顯示的畫面（沒有開選單時 null）。 */
  screen(): HTMLElement | null;
  back(): void;
  /** 比較鍵按下／放開。 */
  compare(down: boolean): void;
  sound(id: 'ui.hover' | 'ui.back'): void;
  /** 是否正在使用手把（否則不顯示焦點）。 */
  active(): boolean;
}

const SELECTOR = 'button, select, input, textarea, a[href], [role="option"], [data-uid], [data-pad]';
const FOCUS = 'sw-pad-focus';

export class PadNavigator implements PadUiSink {
  private readonly repeater = new DirRepeater();
  private readonly was: boolean[] = Array.from({ length: PAD_BUTTON_COUNT }, () => false);
  private screenEl: HTMLElement | null = null;
  private el: HTMLElement | null = null;
  private key = '';
  private rect: NavRect = { left: 0, top: 0, right: 0, bottom: 0 };
  private comparing = false;
  private capturing: { done: (c: PadCapture | null) => void; first: number; second: number; wait: number } | null = null;

  constructor(
    private readonly bindings: Pick<GamepadBindings, 'layout'>,
    private readonly host: PadNavigatorHost,
    /** 按鍵的動作延後到畫面更新之外執行（按鈕可能切換關卡，不能在系統更新中途做）。包一層：瀏覽器的 queueMicrotask 不能當成物件的方法呼叫。 */
    private readonly defer: (fn: () => void) => void = (fn) => queueMicrotask(fn),
  ) {}

  /** 目前的焦點元素。 */
  get current(): HTMLElement | null {
    return this.el;
  }

  /** 等待玩家按下新的按鍵（放開後回報；兩顆一起按 = 組合鍵）。再次呼叫或 cancelCapture 會以 null 結束上一次。 */
  capture(done: (c: PadCapture | null) => void): void {
    this.cancelCapture();
    this.capturing = { done, first: -1, second: -1, wait: PAD_NAV_CONFIG.captureTime };
  }

  cancelCapture(): void {
    const c = this.capturing;
    this.capturing = null;
    c?.done(null);
  }

  block(down: readonly boolean[]): void {
    for (let i = 0; i < PAD_BUTTON_COUNT; i++) this.was[i] = Boolean(down[i]);
    this.repeater.step(null, 0);
  }

  /** 離開選單或改用鍵鼠：移除焦點外框。 */
  clear(): void {
    this.el?.classList.remove(FOCUS);
    this.el = null;
    this.screenEl = null;
    this.setCompare(false);
    this.cancelCapture();
  }

  update(pad: Readonly<PadSnapshot>, dt: number): void {
    const screen = this.host.active() ? this.host.screen() : null;
    if (!screen) {
      this.clear();
      this.block(pad.down);
      return;
    }
    if (screen !== this.screenEl) {
      this.clear();
      this.screenEl = screen;
    }
    this.sync(screen);
    if (this.capturing) {
      this.updateCapture(pad.down, dt);
      this.block(pad.down);
      return;
    }
    const ui = this.bindings.layout.ui;
    const pressed = (list: readonly number[]): boolean => list.some((b) => pad.down[b] && !this.was[b]);
    const confirm = pressed(ui.confirm);
    const back = pressed(ui.back);
    const secondary = pressed(ui.secondary);
    const tab = pressed(ui.nextTab) ? 1 : pressed(ui.prevTab) ? -1 : 0;
    this.setCompare(ui.compare.some((b) => pad.down[b]));

    const oneHand = this.bindings.layout.sticks === 'leftOnly' || this.bindings.layout.sticks === 'rightOnly';
    const right = this.bindings.layout.sticks === 'rightOnly';
    const a = pad.axes;
    const d: NavDir | null = pad.down[PAD.UP] ? 'up' : pad.down[PAD.DOWN] ? 'down' : pad.down[PAD.LEFT] ? 'left' : pad.down[PAD.RIGHT] ? 'right' : right ? stickDir(a[2], a[3]) : stickDir(a[0], a[1]);
    for (let n = this.repeater.step(d, dt); n > 0 && d; n--) this.move(screen, d);
    if (!oneHand && Math.abs(a[3]) > 0.2) this.scroll(screen, a[3] * PAD_NAV_CONFIG.scrollSpeed * dt);
    for (let i = 0; i < PAD_BUTTON_COUNT; i++) this.was[i] = Boolean(pad.down[i]);

    if (back) this.defer(() => this.host.back());
    else if (tab !== 0) this.defer(() => this.stepTab(screen, tab));
    else if (confirm) this.defer(() => this.confirm());
    else if (secondary) this.defer(() => this.secondary());
  }

  /** 可以操作的元素（依文件順序）。 */
  candidates(screen: HTMLElement): HTMLElement[] {
    return Array.from(screen.querySelectorAll<HTMLElement>(SELECTOR)).filter((el) => {
      if ((el as HTMLButtonElement).disabled || el.dataset.padSkip !== undefined) return false;
      // 旁邊有滑桿的數字框：用滑桿調整就好。
      if (el.classList.contains('sw-num-input') && el.closest('.sw-set-control')?.querySelector('input[type="range"]')) return false;
      return el.getClientRects().length > 0;
    });
  }

  /** 把焦點移到指定元素。 */
  focus(el: HTMLElement, silent = false): void {
    if (el === this.el) return;
    this.el?.classList.remove(FOCUS);
    this.el = el;
    this.key = focusKey(el);
    el.classList.add(FOCUS);
    el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    if (!isText(el)) el.focus?.({ preventScroll: true });
    if (!silent) this.host.sound('ui.hover');
    // 畫面可以自己處理（preventDefault）；否則格子一移到就選取，右側詳細資料跟著顯示。
    const handled = !el.dispatchEvent(new CustomEvent('sw-pad-focus', { bubbles: true, cancelable: true }));
    if (!handled && el.dataset.uid !== undefined && !el.classList.contains('is-selected')) el.click();
    this.rect = el.getBoundingClientRect();
  }

  // ── 內部 ───────────────────────────────────────────────

  /** 焦點還在畫面上就只更新位置；不在時找回同一個元素、原位置最近的元素或畫面的預設焦點。 */
  private sync(screen: HTMLElement): void {
    const cur = this.el;
    if (cur && cur.isConnected && screen.contains(cur) && cur.getClientRects().length > 0 && !(cur as HTMLButtonElement).disabled) {
      if (!cur.classList.contains(FOCUS)) cur.classList.add(FOCUS);
      this.rect = cur.getBoundingClientRect();
      return;
    }
    const list = this.candidates(screen);
    if (list.length === 0) return;
    let next: HTMLElement | undefined;
    if (cur) {
      next = list.find((el) => focusKey(el) === this.key) ?? list[nearestRect(this.rect, list.map((el) => el.getBoundingClientRect()))];
    } else {
      // 預設焦點：data-autofocus（或其中第一個可操作元素）→ 已選取的格子 → 返回鈕以外的第一個元素。
      const auto = screen.querySelector<HTMLElement>('[data-autofocus]');
      next = (auto && (list.find((el) => el === auto) ?? list.find((el) => auto.contains(el) && el.classList.contains('is-selected')) ?? list.find((el) => auto.contains(el)))) || undefined;
      next ??= list.find((el) => el.classList.contains('is-selected')) ?? list.find((el) => !el.classList.contains('sw-back') && el.getAttribute('role') !== 'tab') ?? list[0];
    }
    if (next) this.focus(next, true);
  }

  private move(screen: HTMLElement, dir: NavDir): void {
    const el = this.el;
    if (el && (dir === 'left' || dir === 'right') && this.adjust(el, dir === 'right' ? 1 : -1)) return;
    const list = this.candidates(screen);
    if (!el) {
      if (list[0]) this.focus(list[0]);
      return;
    }
    const i = pickNeighbour(this.rect, list.map((x) => x.getBoundingClientRect()), dir, list.indexOf(el));
    if (i >= 0) this.focus(list[i]!);
  }

  /** 滑桿與下拉：左右改變數值。 */
  private adjust(el: HTMLElement, sign: number): boolean {
    if (el.tagName === 'SELECT') {
      const s = el as HTMLSelectElement;
      const next = s.selectedIndex + sign;
      if (next < 0 || next >= s.options.length) return true;
      s.selectedIndex = next;
      s.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    if (el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'range') {
      const r = el as HTMLInputElement;
      const min = Number(r.min || 0);
      const max = Number(r.max || 100);
      const step = Number(r.step) || 1;
      const d = Math.max(step, Math.round(((max - min) * PAD_NAV_CONFIG.rangeFraction) / step) * step);
      r.value = String(Math.min(max, Math.max(min, Number(r.value) + sign * d)));
      r.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }
    return false;
  }

  private confirm(): void {
    const el = this.el;
    if (!el?.isConnected) return;
    if (el.tagName === 'SELECT') {
      const s = el as HTMLSelectElement;
      s.selectedIndex = (s.selectedIndex + 1) % Math.max(1, s.options.length);
      s.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    if (isText(el)) {
      el.focus({ preventScroll: true });
      return;
    }
    const tile = el.dataset.uid !== undefined || el.dataset.skill !== undefined;
    if (tile && el.classList.contains('is-selected')) {
      el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
      return;
    }
    el.click();
  }

  private secondary(): void {
    const el = this.el;
    if (!el?.isConnected) return;
    const x = (this.rect.left + this.rect.right) / 2;
    const y = (this.rect.top + this.rect.bottom) / 2;
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 }));
  }

  private stepTab(screen: HTMLElement, delta: number): void {
    // 焦點往上找第一個含有頁籤列的區塊（一個畫面可以有好幾組頁籤）。
    let at: HTMLElement | null = this.el ?? screen;
    let list: HTMLElement | null = null;
    while (at && !list) {
      list = Array.from(at.querySelectorAll<HTMLElement>('[role="tablist"]')).find((x) => x.getClientRects().length > 0) ?? null;
      if (at === screen) break;
      at = at.parentElement;
    }
    if (!list) return;
    const tabs = Array.from(list.querySelectorAll<HTMLButtonElement>('[role="tab"]')).filter((b) => !b.disabled && b.getClientRects().length > 0);
    const i = tabs.findIndex((b) => b.getAttribute('aria-selected') === 'true');
    const next = tabs[(i + delta + tabs.length) % tabs.length];
    if (!next) return;
    next.click();
    this.focus(next, true);
  }

  private scroll(screen: HTMLElement, dy: number): void {
    let at: HTMLElement | null = this.el;
    while (at && at !== screen.parentElement) {
      if (at.scrollHeight > at.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(at).overflowY)) {
        at.scrollTop += dy;
        return;
      }
      at = at.parentElement;
    }
    const body = screen.querySelector<HTMLElement>('.sw-screen-body');
    if (body) body.scrollTop += dy;
  }

  private setCompare(on: boolean): void {
    if (on === this.comparing) return;
    this.comparing = on;
    this.host.compare(on);
  }

  private updateCapture(down: readonly boolean[], dt: number): void {
    const c = this.capturing!;
    c.wait -= dt;
    if (c.wait <= 0 && c.first < 0) {
      this.cancelCapture();
      return;
    }
    let any = false;
    for (let i = 0; i < PAD_BUTTON_COUNT; i++) {
      if (!down[i]) continue;
      any = true;
      if (this.was[i]) continue;
      if (c.first < 0) c.first = i;
      else if (c.second < 0 && i !== c.first) c.second = i;
    }
    if (any || c.first < 0) return;
    this.capturing = null;
    c.done(c.second >= 0 ? { button: c.second, mod: c.first } : { button: c.first });
  }
}

function isText(el: HTMLElement): boolean {
  if (el.tagName === 'TEXTAREA') return true;
  return el.tagName === 'INPUT' && !['range', 'checkbox', 'radio', 'button'].includes((el as HTMLInputElement).type);
}
