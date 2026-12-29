// HUD 特效的合成器預熱（M5-08）：
// Chrome 的 DOM 由瀏覽器的 GPU 程序繪製（Skia Graphite／Dawn），每種 CSS 效果組合第一次出現時才編譯管線，期間整個畫面停住。
// 實測（GTX 1650、沒有著色器快取）：第一次受擊時，方向弧的 conic-gradient 遮罩要 288 ms 與 141 ms，發光與模糊各 20–110 ms。
// 做法：載入畫面還在時，把會突然出現的 HUD 元素複製一份，以肉眼看不見的不透明度疊在最上層畫幾個畫面，管線就先編譯好；之後移除。
// 複製品不影響元件的狀態；分頁在背景（沒有畫面）時以逾時結束，不會卡住載入。
import { icon } from '@/ui/icons';
import { h } from '@/ui/dom';

/** 約 1/255：肉眼看不見；再小的話 Skia 會把 8 位元 alpha 捨入成 0 而整個略過，管線就不會編譯。 */
const INVISIBLE = '0.004';
/**
 * 每個畫面換一種狀態。合成器對同一個效果有好幾種繪製方式，取決於角度、邊緣有沒有對齊像素、元素是不是蓋滿整個圖塊：
 * 方向弧輪流轉到不同角度（每 4 個畫面有一次放大到蓋滿畫面），準星的張開幅度與不透明度跟著變。
 */
const STEPS = 12;
// 冷啟動時著色器編譯可能讓前景分頁超過一秒沒有 rAF。背景分頁直接略過。
const TIMEOUT_MS = 4000;

/** 把 el 之下設了行內 opacity 的層（特效層的顯示開關）全部設成 value。 */
function reveal(el: HTMLElement, value: string): void {
  for (const e of el.querySelectorAll<HTMLElement>('[style*="opacity"]')) if (e.style.opacity !== '1') e.style.opacity = value;
}

/** 等下一個畫面；沒有畫面可畫（背景分頁）時逾時，回傳 false。 */
function nextFrame(): Promise<boolean> {
  if (document.hidden) return Promise.resolve(false);
  return new Promise((resolve) => {
    const finish = (drawn: boolean): void => {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', hidden);
      resolve(drawn);
    };
    const hidden = (): void => {
      if (document.hidden) finish(false);
    };
    const timer = window.setTimeout(() => finish(false), TIMEOUT_MS);
    const frame = requestAnimationFrame(() => finish(true));
    document.addEventListener('visibilitychange', hidden);
  });
}

export interface HudWarmupOptions {
  container: HTMLElement;
  /** HUD 根元素（準星、命中標記與各元件）。 */
  hud: HTMLElement;
  /** 受擊畫面回饋（閃光、方向弧、低生命暗角、護盾破裂）。 */
  damage: HTMLElement;
  /** 畫面外的威脅（三角）。 */
  threats: HTMLElement;
}

/** 在載入畫面上層以看不見的不透明度畫一次 HUD 特效；回傳花費時間（ms）。 */
export async function warmupHudEffects(o: HudWarmupOptions): Promise<number> {
  const t0 = performance.now();
  const damage = o.damage.cloneNode(true) as HTMLElement;
  reveal(damage, INVISIBLE);
  // 三角的 Canvas 複製出來是空的，內容要另外帶過去。
  const threats = o.threats.cloneNode(true) as HTMLElement;
  reveal(threats, INVISIBLE);
  const from = o.threats.querySelectorAll('canvas');
  threats.querySelectorAll('canvas').forEach((c, i) => {
    c.getContext('2d')?.drawImage(from[i]!, 0, 0);
    c.style.transform = `translate(-50%, -50%) translate(${(i - 1.5) * 180}px, 120px) rotate(${i * 0.7}rad) scale(${1 + i * 0.2})`;
  });
  const arcs = damage.querySelectorAll<HTMLElement>('.sw-dmgdir > i');
  const hud = o.hud.cloneNode(true) as HTMLElement;
  // 訊息列在標題畫面是空的，先畫一次提示底板和文字。
  const message = h('div', { class: 'sw-message', text: '00:00.00', attrs: { 'data-tone': 'good' } });
  message.style.animation = 'none';
  hud.querySelector('.sw-messages')?.appendChild(message);
  // 精英名牌（M7-20）：圖示的描邊在縮放、半像素位置與獨立圖層上是另一種繪製方式，第一個精英出現時會停 90 ms。
  const plates = [0, 1, 2].map((i) => {
    const bar = (kind: string): HTMLElement => h('div', { class: `sw-elite-plate-bar ${kind}` }, [h('div')]);
    const chip = (id: 'affix.reflect' | 'affix.swift', name: string): HTMLElement => h('span', { class: 'sw-elite-affix' }, [icon(id), name]);
    return h('div', { class: 'sw-elite-plate' }, [
      h('div', { class: 'sw-elite-plate-name', text: '精英' }),
      h('div', { class: 'sw-elite-plate-affixes' }, [chip('affix.reflect', '反射護盾'), ...(i ? [chip('affix.swift', '迅捷')] : [])]),
      h('div', { class: 'sw-elite-plate-bars' }, [bar('is-shield'), bar('is-hull')]),
      h('div', { class: 'sw-elite-plate-status' }, [icon('status.burn')]),
    ]);
  });
  hud.querySelector('.sw-elite-plates')?.append(...plates);
  // 整個 HUD 以根元素的不透明度隱形，裡面的元件（平常隱藏的提示、面板、準星、命中標記）全部打開。
  hud.hidden = false;
  for (const e of hud.querySelectorAll<HTMLElement>('[hidden]')) e.hidden = false;
  reveal(hud, '1');
  hud.style.opacity = INVISIBLE;
  // 準星與命中標記還沒更新過（樣式表預設不顯示）：直接打開，讓描邊的小半徑模糊也先編譯。
  const centre = hud.querySelectorAll<HTMLElement>('.sw-crosshair, .sw-hitmarker');
  for (const e of centre) {
    e.classList.add('sw-ch-outline');
    for (const i of e.querySelectorAll<HTMLElement>('i')) i.style.display = 'block';
  }
  // 命中標記三種形狀與傷害數字的七種母題（M7-17）：各畫一份。
  const marker = hud.querySelector<HTMLElement>('.sw-hitmarker');
  const markers = marker ? ['hit', 'crit', 'kill'].map((kind) => {
    const e = marker.cloneNode(true) as HTMLElement;
    e.dataset.kind = kind;
    // 複製出來的 Canvas 是空的，內容要另外帶過去。
    const from = marker.querySelector('canvas');
    const to = e.querySelector('canvas');
    if (from && to) to.getContext('2d', { willReadFrequently: true })?.drawImage(from, 0, 0);
    if (to) to.style.transform = 'translate(-50%, -50%)';
    e.style.opacity = INVISIBLE;
    return e;
  }) : [];
  const numbers = ['', 'thermal up', 'arc up', 'corrosive up', 'cryo', 'shield', 'armor', 'weak'].map((mark, i) => {
    const e = h('div', { class: 'sw-dmgnum', attrs: { 'data-mark': mark } });
    e.append(h('i'), '0', h('b'));
    e.style.opacity = INVISIBLE;
    e.style.transform = `translate(${200 + i * 60}px, 200px)`;
    return e;
  });
  // z-index 高於載入畫面（90）：被完全遮住的內容合成器不會畫。
  const host = h('div', { attrs: { 'aria-hidden': 'true', inert: '' } }, [damage, threats, hud, ...markers, ...numbers]);
  host.style.cssText = 'position:absolute;inset:0;z-index:91;overflow:hidden;pointer-events:none;contain:strict';
  o.container.appendChild(host);
  try {
    for (let k = 0; k < STEPS; k++) {
      const scale = k % 4 === 3 ? 12 : 1;
      arcs.forEach((el, i) => {
        // 單側受擊的遮罩與四個方向同時出現時的合成範圍不同。
        const single = k < 2;
        el.style.opacity = single && i !== 0 ? '0' : INVISIBLE;
        const angle = single ? -90 + k * 17 : i * 90 + k * 17;
        el.style.transform = `translate(-50%, -50%) rotate(${angle}deg) scale(${scale})`;
      });
      plates.forEach((e, i) => {
        e.style.transform = `translate(${400 + i * 260 + k * 7.3}px, ${300 + k * 3.7}px) translate(-50%, -100%) scale(${(0.75 + ((k + i * 4) % 12) * 0.03).toFixed(2)})`;
        e.style.opacity = k % 3 === 0 ? '0.6' : '1';
      });
      for (const e of centre) {
        e.style.opacity = k % 2 === 0 ? '0.9' : '1';
        e.style.setProperty('--sw-ch-gap', `${(3 + k * 2.87).toFixed(2)}px`);
        e.style.setProperty('--sw-ch-r', `${(3 + k * 2.87).toFixed(2)}px`);
      }
      if (!(await nextFrame())) return performance.now() - t0;
    }
    await nextFrame();
  } finally {
    host.remove();
  }
  return performance.now() - t0;
}
