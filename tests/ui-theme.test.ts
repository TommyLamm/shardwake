// M6-05 介面改版：樣式檔不再有舊的科技風元素；稀有度底色上的文字讀得到。
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RARITIES, RARITY_IDS } from '@/loot/tables/rarity';
import { CVD_PALETTES } from '@/ui/a11y/colorBlind';
import { INVENTORY_PALETTE } from '@/ui/inventory/itemView';
import { HUD_PALETTE, compositeOver, contrastRatio, parseHex, type Rgb } from '@/ui/readability';

const cssFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? cssFiles(p) : p.endsWith('.css') ? [p] : [];
  });
const files = ['src/style.css', ...cssFiles('src/ui')];
const css = new Map(files.map((f) => [f, readFileSync(f, 'utf8')]));
const inventory = css.get(join('src/ui', 'inventory', 'inventory.css'))!;
const hud = css.get(join('src/ui', 'hud.css'))!;

/** 取出 color-mix(in srgb, var(--x) N%, #base) 的所有 N 與底色（限定在某條規則內）。 */
function mixes(sheet: string, selector: string): { t: number; base: Rgb }[] {
  const i = sheet.indexOf(`\n${selector} {`);
  expect(i, selector).toBeGreaterThanOrEqual(0);
  const body = sheet.slice(i, sheet.indexOf('\n}', i));
  return [...body.matchAll(/color-mix\(in srgb, var\(--[\w-]+\) (\d+)%, (#[0-9a-f]{6})\)/g)].map((m) => ({ t: Number(m[1]) / 100, base: parseHex(m[2]!) }));
}
const rarityColors = [...RARITY_IDS.map((r) => RARITIES[r].color), ...Object.values(CVD_PALETTES).flatMap((p) => Object.values(p.rarity))];

describe('介面風格', () => {
  it('沒有青色與洋紅的框線、掃描線、斜切條與斜角面板', () => {
    expect(files.length).toBeGreaterThan(6);
    for (const [f, s] of css) {
      expect(s, f).not.toMatch(/#39e6ff|#ff3df0|57 230 255|255 61 240/i);
      expect(s, f).not.toMatch(/repeating-linear-gradient|skewX/);
      expect(s, f).not.toMatch(/calc\(100% - var\(--cut/);
    }
  });

  it('樣式檔的預設變數與 HUD_PALETTE 相同（JS 套用前後不變色）', () => {
    const { panel, messageAlpha, dim, warn, danger, good } = HUD_PALETTE;
    const rgb = panel.rgb.join(' ');
    for (const [k, v] of Object.entries({
      '--sw-hud-bg': `rgb(${rgb} / ${panel.alphaFrom * 100}%)`,
      '--sw-hud-bg-end': `rgb(${rgb} / ${panel.alphaTo * 100}%)`,
      '--sw-hud-msg-bg': `rgb(${rgb} / ${messageAlpha * 100}%)`,
      '--sw-hud-dim': dim,
      '--sw-hud-warn': warn,
      '--sw-hud-danger': danger,
      '--sw-hud-good': good,
    }))
      expect(hud, k).toContain(`${k}: ${v};`);
  });
});

describe('稀有度底色', () => {
  it('物品標頭（背包詳細、地上的物品卡）：白字 ≥ 4.5:1，含色盲配色', () => {
    for (const [sheet, sel] of [
      [inventory, '.sw-inv-d-body .sw-item-head'],
      [hud, '.sw-card .sw-item-head'],
    ] as const) {
      const [m] = mixes(sheet, sel);
      for (const c of rarityColors) expect(contrastRatio([255, 255, 255], compositeOver(parseHex(c), m!.t, m!.base)), `${sel} ${c}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('背包格子：名稱、類型與數值在漸層最亮的一端 ≥ 4.5:1', () => {
    const [top] = mixes(inventory, '.sw-inv-tile');
    for (const c of rarityColors) {
      const bg = compositeOver(parseHex(c), top!.t, top!.base);
      for (const t of ['#ffffff', INVENTORY_PALETTE.text, '#e6dfd0']) expect(contrastRatio(parseHex(t), bg), `${t} 在 ${c} 上`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
