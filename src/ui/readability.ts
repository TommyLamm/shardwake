// HUD 與戰鬥回饋的可讀性（M2-00）：明亮畫面上，文字與數字一律有深色描邊（text-shadow），主要區塊有半透明深色底板；
// 命中標記與傷害數字也加深色描邊。顏色與透明度是資料（HUD_PALETTE），Hud 建立時寫成 CSS 變數（hud.css 使用），
// 對比度以「純白背景」計算（WCAG 2 相對亮度）：主要文字與數字 ≥ 4.5:1（測試檢查）。
// 之後的物品卡（M2-03、M2-05）與依防禦層、元素上色的傷害數字（M2-02）沿用同樣的底板與描邊樣式，並用 contrastOnWhite() 檢查新顏色。

export type Rgb = readonly [number, number, number];

export interface HudPalette {
  /** 面板底板：顏色與不透明度（漸層由 alphaFrom 到 alphaTo；對比度以較透明的一端計算）。 */
  panel: { rgb: Rgb; alphaFrom: number; alphaTo: number };
  /** 提示訊息的底板不透明度。 */
  messageAlpha: number;
  /** 描邊（text-shadow／drop-shadow）的顏色與不透明度。 */
  outline: { rgb: Rgb; alpha: number };
  /** HUD 文字色：一般文字與數字、次要標籤、強調（黃銅）、警示（橘）、危險（紅）、良好（綠）。 */
  text: string;
  dim: string;
  accent: string;
  warn: string;
  danger: string;
  good: string;
}

export const HUD_PALETTE: HudPalette = {
  panel: { rgb: [15, 16, 20], alphaFrom: 0.84, alphaTo: 0.8 },
  messageAlpha: 0.82,
  outline: { rgb: [0, 0, 0], alpha: 0.9 },
  text: '#f3eee3',
  dim: '#c6bfb0',
  accent: '#e3bf78',
  warn: '#f2b45e',
  danger: '#ff9f92',
  good: '#a6dc9a',
};

/** CSS 顏色 #rrggbb → [r, g, b]（0–255）。 */
export function parseHex(css: string): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec(css.trim());
  if (!m) throw new Error(`不是 #rrggbb 顏色：${css}`);
  const v = parseInt(m[1]!, 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function channel(c: number): number {
  const x = c / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2 相對亮度（sRGB 0–255）。 */
export function relativeLuminance(rgb: Rgb): number {
  return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
}

/** 兩個不透明顏色的對比度（1–21）。 */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** 半透明顏色 fg（alpha 0–1）疊在不透明的 bg 上（sRGB 空間混合，與瀏覽器相同）。 */
export function compositeOver(fg: Rgb, alpha: number, bg: Rgb): Rgb {
  const a = Math.min(1, Math.max(0, alpha));
  return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a)];
}

const WHITE: Rgb = [255, 255, 255];

/** 純白背景上：文字色對「底板（alpha）疊在白色上」的對比度。 */
export function contrastOnWhite(text: string | Rgb, plate: Rgb, plateAlpha: number): number {
  const fg = typeof text === 'string' ? parseHex(text) : text;
  return contrastRatio(fg, compositeOver(plate, plateAlpha, WHITE));
}

/** HUD 主要文字色（對比度 ≥ 4.5:1 的對象）。 */
export function hudTextColors(p: HudPalette = HUD_PALETTE): Record<string, string> {
  return { text: p.text, dim: p.dim, accent: p.accent, warn: p.warn, danger: p.danger, good: p.good };
}

/** 描邊的 text-shadow：1 px 的八方向描邊 + 柔和外陰影（亮背景上文字邊緣仍有深色）。 */
export function outlineShadow(p: HudPalette = HUD_PALETTE, px = 1): string {
  const c = `rgb(${p.outline.rgb.join(' ')} / ${Math.round(p.outline.alpha * 100)}%)`;
  const d = `${px}px`;
  const n = `-${px}px`;
  return [`${d} 0 0 ${c}`, `${n} 0 0 ${c}`, `0 ${d} 0 ${c}`, `0 ${n} 0 ${c}`, `0 0 3px ${c}`].join(', ');
}

/** 寫到 .sw-hud 的 CSS 變數。 */
export function hudCssVariables(p: HudPalette = HUD_PALETTE): Record<string, string> {
  const rgb = p.panel.rgb.join(' ');
  return {
    '--sw-text': p.text,
    '--sw-hud-dim': p.dim,
    '--sw-hud-warn': p.warn,
    '--sw-hud-danger': p.danger,
    '--sw-hud-good': p.good,
    '--sw-hud-bg': `rgb(${rgb} / ${Math.round(p.panel.alphaFrom * 100)}%)`,
    '--sw-hud-bg-end': `rgb(${rgb} / ${Math.round(p.panel.alphaTo * 100)}%)`,
    '--sw-hud-msg-bg': `rgb(${rgb} / ${Math.round(p.messageAlpha * 100)}%)`,
    '--sw-hud-outline': outlineShadow(p),
    '--sw-hud-outline-drop': `drop-shadow(0 0 1px rgb(${p.outline.rgb.join(' ')} / ${Math.round(p.outline.alpha * 100)}%))`,
  };
}

/**
 * 首次用 CSS 畫訊息漸層會卡住 Chrome 光柵化。預先畫一條 97×1 色帶，
 * 左右各 48 個取樣，中央 1 像素延伸到文字寬度。只在底色或透明度變更時重畫。
 * 2D canvas 不可用時沿用原本的 CSS 漸層。
 */
export function applyHudPalette(root: HTMLElement, palette: HudPalette = HUD_PALETTE): void {
  const vars = hudCssVariables(palette);
  for (const [key, value] of Object.entries(vars)) root.style.setProperty(key, value);
  const color = vars['--sw-hud-msg-bg']!;
  if (root.dataset.messagePlate === color) return;
  delete root.dataset.messagePlate;
  root.style.removeProperty('--sw-message-strip');
  try {
    const canvas = root.ownerDocument.createElement('canvas');
    canvas.width = 97;
    canvas.height = 1;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = color;
    for (let x = 0; x < canvas.width; x++) {
      ctx.globalAlpha = Math.min(x + 0.5, canvas.width - x - 0.5, 48) / 48;
      ctx.fillRect(x, 0, 1, 1);
    }
    const url = canvas.toDataURL();
    if (!url.startsWith('data:image/png')) return;
    root.style.setProperty('--sw-message-strip', `url("${url}")`);
    root.dataset.messagePlate = color;
  } catch {
    // 瀏覽器可能禁止讀回畫布。
  }
}

/**
 * 在底板上可讀的「色調」（M2-03 物品卡的稀有度名稱）：保持色相，往白色混合直到對比度 ≥ minRatio
 * （以純白背景上的底板計算）。已經夠亮的顏色原樣回傳。
 */
export function readableTint(css: string, plate: Rgb = HUD_PALETTE.panel.rgb, plateAlpha = HUD_PALETTE.panel.alphaTo, minRatio = 4.5): string {
  const base = parseHex(css);
  const bg = compositeOver(plate, plateAlpha, WHITE);
  for (let k = 0; k <= 20; k++) {
    const t = k / 20;
    const c: Rgb = [base[0] + (255 - base[0]) * t, base[1] + (255 - base[1]) * t, base[2] + (255 - base[2]) * t];
    if (contrastRatio(c, bg) >= minRatio) return toHex(c);
  }
  return '#ffffff';
}

function toHex(c: Rgb): string {
  return `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
}
