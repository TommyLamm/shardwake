// 物品卡（M2-03）：準星指向地上的武器時，在準星右側顯示稀有度、等級、名稱、類型與廠商、主要數值（與目前手上武器比較的
// ▲▼ 差值）、元素、詞綴與怪癖。距離越遠越淡（focusRange 外隱藏）；M2-05 的背包與比較介面沿用同樣的資料與樣式。
// 可讀性（M2-00）：深色底板 + 文字描邊；稀有度色用 readableTint() 調亮到在底板上對比度 ≥ 4.5（色相不變），
// 卡片左緣另有一條原色的稀有度色條。
import { ELEMENTS } from '@/combat/DamagePipeline';
import { t } from '@/i18n';
import type { ItemInstance } from '@/loot/ItemInstance';
import { MANUFACTURERS } from '@/loot/tables/manufacturers';
import { RARITIES } from '@/loot/tables/rarity';
import { WEAPON_TYPES } from '@/loot/tables/weaponTypes';
import { summarizeDef, summarizeItem, type ItemSummary } from '@/loot/WeaponGenerator';
import { ClassSlot, StyleSlot, TextSlot, VisibleSlot, h } from '@/ui/dom';
import type { HudFrame, HudWidget } from '@/ui/Hud';
import { readableTint } from '@/ui/readability';
import type { WeaponDef } from '@/weapons/WeaponDef';
import { AMMO_CONFIG, weaponPoolOf } from '@/weapons/AmmoPools';
import type { StringKey } from '@/i18n';

export interface ItemCardFocus {
  item: ItemInstance;
  def: Readonly<WeaponDef>;
  distance: number;
  inRange: boolean;
}

export interface ItemCardCompare {
  name: string;
  def: Readonly<WeaponDef>;
  /** 有物品時用物品的摘要（含詞綴）；M1 原型為 null。 */
  item: ItemInstance | null;
}

export interface ItemCardOptions {
  getFocus: () => ItemCardFocus | null;
  getCompare: () => ItemCardCompare | null;
  /** 完全不透明的距離與消失的距離（m）。 */
  fadeNear?: number;
  fadeFar?: number;
}

/** 數值列：key、取值、格式、越小越好。 */
interface StatRow {
  key: StringKey;
  get: (s: ItemSummary) => number;
  fmt: (v: number) => string;
  lowerBetter?: boolean;
  /** 只在某些武器顯示。 */
  when?: (s: ItemSummary) => boolean;
}

const ROWS: readonly StatRow[] = [
  { key: 'loot.card.dps', get: (s) => s.dps, fmt: (v) => String(Math.round(v)) },
  { key: 'loot.card.damage', get: (s) => s.damage, fmt: (v) => (v < 10 ? v.toFixed(1) : String(Math.round(v))) },
  { key: 'loot.card.rpm', get: (s) => s.rpm, fmt: (v) => String(Math.round(v)) },
  { key: 'loot.card.mag', get: (s) => s.capacity, fmt: (v) => String(Math.round(v)), when: (s) => !s.heat },
  { key: 'loot.card.heat', get: (s) => s.capacity, fmt: (v) => String(Math.round(v)), when: (s) => s.heat },
  { key: 'loot.card.reload', get: (s) => s.reload, fmt: (v) => `${v.toFixed(2)}s`, lowerBetter: true, when: (s) => !s.heat },
  { key: 'loot.card.vent', get: (s) => s.reload, fmt: (v) => `${v.toFixed(2)}s`, lowerBetter: true, when: (s) => s.heat },
  { key: 'loot.card.accuracy', get: (s) => s.spread, fmt: (v) => `${v.toFixed(2)}°`, lowerBetter: true },
];

/** 比較差值的方向：1 = 較好、-1 = 較差、0 = 相同（相對差 < 0.5% 視為相同）。 */
export function compareDirection(value: number, other: number, lowerBetter = false): 1 | -1 | 0 {
  const ref = Math.max(Math.abs(value), Math.abs(other), 1e-6);
  if (Math.abs(value - other) / ref < 0.005) return 0;
  const better = lowerBetter ? value < other : value > other;
  return better ? 1 : -1;
}

interface RowEls {
  row: HTMLElement;
  visible: VisibleSlot;
  value: TextSlot;
  delta: TextSlot;
  up: ClassSlot;
  down: ClassSlot;
}

export class ItemCard implements HudWidget {
  readonly id = 'itemCard';
  readonly anchor = 'center' as const;
  readonly order = 2;
  readonly root: HTMLElement;
  private readonly visible: VisibleSlot;
  private readonly opacity: StyleSlot;
  private readonly rarity: TextSlot;
  private readonly name: TextSlot;
  private readonly sub: TextSlot;
  private readonly element: TextSlot;
  private readonly elementVisible: VisibleSlot;
  private readonly ammo: TextSlot;
  private readonly quirk: TextSlot;
  private readonly quirkVisible: VisibleSlot;
  private readonly compare: TextSlot;
  private readonly affixList: HTMLElement;
  private readonly rows: RowEls[] = [];
  private readonly nameEl: HTMLElement;
  private readonly rarityEl: HTMLElement;
  private readonly elementEl: HTMLElement;
  private lastKey = '';
  /** 測試用：最後一次顯示的物品 uid。 */
  shownUid: string | null = null;

  constructor(private readonly options: ItemCardOptions) {
    this.rarityEl = h('div', { class: 'sw-card-rarity sw-num' });
    this.nameEl = h('div', { class: 'sw-card-name' });
    const subEl = h('div', { class: 'sw-card-sub' });
    const stats = h('div', { class: 'sw-card-stats' });
    for (let i = 0; i < ROWS.length; i++) {
      const value = h('span', { class: 'sw-card-value sw-num' });
      const delta = h('span', { class: 'sw-card-delta sw-num' });
      const row = h('div', { class: 'sw-card-row' }, [h('span', { class: 'sw-card-label', text: t(ROWS[i]!.key) }), value, delta]);
      stats.append(row);
      this.rows.push({
        row,
        visible: new VisibleSlot(row),
        value: new TextSlot(value),
        delta: new TextSlot(delta),
        up: new ClassSlot(delta, 'is-up'),
        down: new ClassSlot(delta, 'is-down'),
      });
    }
    this.elementEl = h('div', { class: 'sw-card-element' });
    const ammoEl = h('div', { class: 'sw-card-ammo' });
    this.affixList = h('ul', { class: 'sw-card-affixes' });
    const quirkEl = h('div', { class: 'sw-card-quirk' });
    const compareEl = h('div', { class: 'sw-card-compare' });
    this.root = h('div', { class: 'sw-card sw-hud-panel' }, [
      this.rarityEl,
      this.nameEl,
      subEl,
      stats,
      this.elementEl,
      ammoEl,
      this.affixList,
      quirkEl,
      compareEl,
    ]);
    this.visible = new VisibleSlot(this.root);
    this.opacity = new StyleSlot(this.root, 'opacity', (v) => v.toFixed(2), 0.02);
    this.rarity = new TextSlot(this.rarityEl);
    this.name = new TextSlot(this.nameEl);
    this.sub = new TextSlot(subEl);
    this.element = new TextSlot(this.elementEl);
    this.elementVisible = new VisibleSlot(this.elementEl);
    this.ammo = new TextSlot(ammoEl);
    this.quirk = new TextSlot(quirkEl);
    this.quirkVisible = new VisibleSlot(quirkEl);
    this.compare = new TextSlot(compareEl);
    this.visible.set(false);
  }

  update(_frame: Readonly<HudFrame>): void {
    const f = this.options.getFocus();
    if (!f) {
      this.visible.set(false);
      this.shownUid = null;
      return;
    }
    this.visible.set(true);
    this.shownUid = f.item.uid;
    const near = this.options.fadeNear ?? 3.5;
    const far = this.options.fadeFar ?? 7.5;
    const a = f.distance <= near ? 1 : Math.max(0.35, 1 - (f.distance - near) / Math.max(0.1, far - near));
    this.opacity.set(f.inRange ? 1 : a);
    const cmp = this.options.getCompare();
    const key = `${f.item.uid}|${cmp ? cmp.def.id : ''}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.fill(f, cmp);
  }

  private fill(f: ItemCardFocus, cmp: ItemCardCompare | null): void {
    const item = f.item;
    const r = RARITIES[item.rarity];
    const s = summarizeItem(item);
    const tint = readableTint(r.color);
    this.root.style.setProperty('--sw-card-rarity', r.color);
    this.nameEl.style.color = tint;
    this.rarityEl.style.color = tint;
    this.rarity.set(`${r.name} · ${t('loot.card.level', { level: item.itemLevel })}`);
    this.name.set(item.name);
    this.sub.set(`${WEAPON_TYPES[item.archetype].name} · ${MANUFACTURERS[item.manufacturer].name}`);
    const other = cmp ? (cmp.item ? summarizeItem(cmp.item) : summarizeDef(cmp.def)) : null;
    for (let i = 0; i < ROWS.length; i++) {
      const row = ROWS[i]!;
      const els = this.rows[i]!;
      const show = row.when ? row.when(s) : true;
      els.visible.set(show);
      if (!show) continue;
      const v = row.get(s);
      els.value.set(row.fmt(v));
      // 比較：同類型的數值才比（彈匣 vs 過熱前發數不比）。
      const comparable = other && (row.when ? row.when(other) : true);
      if (!other || !comparable) {
        els.delta.set('');
        els.up.set(false);
        els.down.set(false);
        continue;
      }
      const o = row.get(other);
      const dir = compareDirection(v, o, row.lowerBetter);
      const diff = v - o;
      const text = dir === 0 ? '=' : `${dir > 0 ? '▲' : '▼'}${row.fmt(Math.abs(diff))}`;
      els.delta.set(text);
      els.up.set(dir > 0);
      els.down.set(dir < 0);
    }
    if (s.element) {
      const e = ELEMENTS[s.element];
      this.element.set(`${t('loot.card.element')}：${e.name}（${e.status}）`);
      this.elementEl.style.color = readableTint(e.color);
    }
    this.elementVisible.set(Boolean(s.element));
    const pool = weaponPoolOf(f.def);
    this.ammo.set(pool ? `${t('loot.card.ammo')}：${AMMO_CONFIG.pools[pool].name}` : t('loot.card.noAmmo'));
    this.affixList.replaceChildren(...s.affixes.map((line) => h('li', { text: line })));
    this.quirkVisible.set(Boolean(s.quirk));
    if (s.quirk) this.quirk.set(t('loot.card.quirk', { name: s.quirk }));
    this.compare.set(cmp ? t('loot.card.compare', { name: cmp.name }) : t('loot.card.noCompare'));
  }

  reset(): void {
    this.lastKey = '';
    this.visible.set(false);
  }
}
