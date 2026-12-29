// 物品的共用顯示元件（M2-05）：稀有度形狀標記、背包配色（對比度檢查）、比較表。物品卡、背包、之後的倉庫與商人共用。
//
// 稀有度除了顏色還有形狀與文字（色盲也能分辨，M5-07 會再擴充）：
//   普通圓環、精良三角、稀有菱形、史詩五角、傳說星、原型缺口六角（M7-20：ui/icons.ts 的 SVG，不依賴字型）。
import { DeltaSlot, icon } from '@/ui/icons';
import { RARITIES, type RarityId } from '@/loot/tables/rarity';
import { ClassSlot, StyleSlot, TextSlot, h } from '@/ui/dom';
import { contrastRatio, compositeOver, parseHex, readableTint, type Rgb } from '@/ui/readability';
import type { CompareCell } from '@/ui/inventory/itemStats';

/** 背包介面的配色：面板底板與文字色（對比度以「底板疊在純白上」計算，主要文字 ≥ 4.5:1，測試檢查）。 */
export const INVENTORY_PALETTE = {
  /** 與選單面板相同的底板（menu.css --sw-panel-bg）。 */
  panel: [18, 19, 23] as Rgb,
  panelAlpha: 0.9,
  /** 格子的底色（疊在面板上）。 */
  tile: [30, 31, 36] as Rgb,
  text: '#f3eee3',
  dim: '#c6bfb0',
  good: '#a6dc9a',
  bad: '#ff9f92',
  accent: '#e3bf78',
  warn: '#f2b45e',
};

const WHITE: Rgb = [255, 255, 255];

/** 背包面板（疊在白色上）的背景色。 */
export function inventoryBackground(): Rgb {
  return compositeOver(INVENTORY_PALETTE.panel, INVENTORY_PALETTE.panelAlpha, WHITE);
}

/** 文字色在背包面板上的對比度。 */
export function inventoryContrast(color: string): number {
  return contrastRatio(parseHex(color), inventoryBackground());
}

/** 稀有度在背包面板上可讀的文字色（保持色相）。 */
export function rarityTextColor(rarity: RarityId): string {
  return readableTint(RARITIES[rarity].color, INVENTORY_PALETTE.panel, INVENTORY_PALETTE.panelAlpha);
}

/** 稀有度的短名（格子角落）。 */
export const RARITY_SHORT: Record<RarityId, string> = {
  common: '普',
  uncommon: '精',
  rare: '稀',
  epic: '史',
  legendary: '傳',
  prototype: '原',
};

/** 稀有度形狀標記（span.sw-rmark，圖形來自 ui/icons.ts）。 */
export function rarityMark(rarity: RarityId): HTMLElement {
  return h('span', { class: 'sw-rmark', dataset: { rarity }, attrs: { 'aria-hidden': 'true' } }, [icon(`rarity.${rarity}`)]);
}

/** 換成另一級的標記。 */
export function setRarityMark(el: HTMLElement, rarity: RarityId): void {
  if (el.dataset.rarity === rarity) return;
  el.dataset.rarity = rarity;
  el.replaceChildren(icon(`rarity.${rarity}`));
}

interface RowEls {
  row: HTMLElement;
  label: TextSlot;
  value: TextSlot;
  delta: DeltaSlot;
  up: ClassSlot;
  down: ClassSlot;
  bar: StyleSlot;
  other: StyleSlot;
  otherOn: ClassSlot;
}

/** 比較表：每列「名稱 數值條 數值 差值」；只在內容改變時寫 DOM。 */
export class CompareTable {
  readonly root: HTMLElement;
  private readonly rows: RowEls[] = [];

  constructor(className = 'sw-cmp') {
    this.root = h('div', { class: className });
  }

  set(cells: readonly CompareCell[]): void {
    while (this.rows.length < cells.length) this.rows.push(this.makeRow());
    for (let i = 0; i < this.rows.length; i++) {
      const els = this.rows[i]!;
      const c = cells[i];
      els.row.hidden = !c;
      if (!c) continue;
      els.label.set(c.label);
      els.value.set(c.value);
      els.delta.set(c.delta, c.dir);
      els.up.set(c.dir > 0);
      els.down.set(c.dir < 0);
      els.bar.set(Math.max(0, Math.min(1, c.bar)));
      els.otherOn.set(c.otherBar >= 0);
      els.other.set(Math.max(0, Math.min(1, c.otherBar)));
    }
  }

  private makeRow(): RowEls {
    const label = h('span', { class: 'sw-cmp-label' });
    const fill = h('span', { class: 'sw-cmp-fill' });
    const mark = h('span', { class: 'sw-cmp-other' });
    const bar = h('span', { class: 'sw-cmp-bar' }, [fill, mark]);
    const value = h('span', { class: 'sw-cmp-value sw-num' });
    const delta = h('span', { class: 'sw-cmp-delta sw-num' });
    const row = h('div', { class: 'sw-cmp-row' }, [label, bar, value, delta]);
    this.root.append(row);
    return {
      row,
      label: new TextSlot(label),
      value: new TextSlot(value),
      delta: new DeltaSlot(delta),
      up: new ClassSlot(delta, 'is-up'),
      down: new ClassSlot(delta, 'is-down'),
      bar: new StyleSlot(fill, 'transform', (v) => `scaleX(${v.toFixed(3)})`, 0.002),
      other: new StyleSlot(mark, 'left', (v) => `${(v * 100).toFixed(1)}%`, 0.002),
      otherOn: new ClassSlot(bar, 'has-other'),
    };
  }
}
