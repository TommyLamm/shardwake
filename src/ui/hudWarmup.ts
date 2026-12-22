// HUD 特效的合成器預熱（M5-08）：
// Chrome 的 DOM 由瀏覽器的 GPU 程序繪製（Skia Graphite／Dawn），每種 CSS 效果組合第一次出現時才編譯管線，期間整個畫面停住。
// 實測（GTX 1650、沒有著色器快取）：第一次受擊時，方向弧的 conic-gradient 遮罩要 288 ms 與 141 ms，發光與模糊各 20–110 ms。
// 做法：載入畫面還在時，把會突然出現的 HUD 元素複製一份，以肉眼看不見的不透明度疊在最上層畫幾個畫面，管線就先編譯好；之後移除。
// 複製品不影響元件的狀態；分頁在背景（沒有畫面）時以逾時結束，不會卡住載入。
import { h } from '@/ui/dom';

/** 約 1/255：肉眼看不見；再小的話 Skia 會把 8 位元 alpha 捨入成 0 而整個略過，管線就不會編譯。 */
const INVISIBLE = '0.004';
/**
 * 方向弧與準星的狀態組合，每組畫幾個畫面。合成器對同一個效果有不同的繪製方式：
 * 正放、直角、任意角的邊緣處理不同；scale 大到蓋滿整個圖塊時又是另一種（遊戲中依角度與圖塊的交界偶爾出現）；
 * 準星半透明（換彈、切槍時淡出）會多一層合成。
 */
const POSES = [
  { angles: [0, 90, 37, 200], scale: 1, crosshair: '1' },
  { angles: [20, 130, 250, 310], scale: 1, crosshair: '0.5' },
  { angles: [20, 0, 20, 0], scale: 12, crosshair: '0.5' },
];
const FRAMES_PER_POSE = 3;
const TIMEOUT_MS = 1000;

/** 把 el 之下設了行內 opacity 的層（特效層的顯示開關）全部設成 value。 */
function reveal(el: HTMLElement, value: string): void {
  for (const e of el.querySelectorAll<HTMLElement>('[style*="opacity"]')) if (e.style.opacity !== '1') e.style.opacity = value;
}

/** 等 n 個畫面；沒有畫面可畫（背景分頁）時逾時結束。 */
function frames(n: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(resolve, TIMEOUT_MS);
    const step = (left: number): void => {
      if (left > 0) requestAnimationFrame(() => step(left - 1));
      else {
        window.clearTimeout(timer);
        resolve();
      }
    };
    step(n);
  });
}

export interface HudWarmupOptions {
  container: HTMLElement;
  /** HUD 根元素（準星、命中標記與各元件）。 */
  hud: HTMLElement;
  /** 受擊畫面回饋（閃光、方向弧、低生命暗角、護盾破裂）。 */
  damage: HTMLElement;
}

/** 在載入畫面上層以看不見的不透明度畫一次 HUD 特效；回傳花費時間（ms）。 */
export async function warmupHudEffects(o: HudWarmupOptions): Promise<number> {
  const t0 = performance.now();
  const damage = o.damage.cloneNode(true) as HTMLElement;
  reveal(damage, INVISIBLE);
  const arcs = damage.querySelectorAll<HTMLElement>('.sw-dmgdir > i');
  const hud = o.hud.cloneNode(true) as HTMLElement;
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
  const number = h('div', { class: 'sw-dmgnum', text: '0' });
  number.style.opacity = INVISIBLE;
  // z-index 高於載入畫面（90）：被完全遮住的內容合成器不會畫。
  const host = h('div', { attrs: { 'aria-hidden': 'true', inert: '' } }, [damage, hud, number]);
  host.style.cssText = 'position:absolute;inset:0;z-index:91;overflow:hidden;pointer-events:none;contain:strict';
  o.container.appendChild(host);
  try {
    for (const pose of POSES) {
      arcs.forEach((el, i) => {
        el.style.transform = `translate(-50%, -50%) rotate(${pose.angles[i % pose.angles.length]}deg) scale(${pose.scale})`;
      });
      for (const e of centre) e.style.opacity = pose.crosshair;
      await frames(FRAMES_PER_POSE);
    }
  } finally {
    host.remove();
  }
  return performance.now() - t0;
}
