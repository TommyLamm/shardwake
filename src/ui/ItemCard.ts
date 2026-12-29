// 物品卡（M2-03）：準星指向地上的武器時，在準星右側顯示稀有度、等級、名稱、類型與廠商、主要數值（與目前手上武器比較的
// 上下三角與差值）、元素、詞綴與怪癖。距離越遠越淡（focusRange 外隱藏）；M2-05 的背包與比較介面沿用同樣的資料與樣式。
// 可讀性（M2-00）：深色底板 + 文字描邊；稀有度色用 readableTint() 調亮到在底板上對比度 ≥ 4.5（色相不變），
// 卡片左緣另有一條原色的稀有度色條。
// M2-05：數值列與比較改用 ui/inventory/itemStats.ts（與背包共用）；按住比較鍵（預設 Z）時多一段詳細數值
// （爆發／持續 DPS、各防禦層的預估擊殺時間），內容只在物品、比較對象或詳細開關改變時重畫。
import { DeltaSlot, IconView, elementLine } from '@/ui/icons';
import { ELEMENTS } from '@/combat/DamagePipeline';
import { t } from '@/i18n';
import type { ItemInstance } from '@/loot/ItemInstance';
import { MANUFACTURERS } from '@/loot/tables/manufacturers';
import { RARITIES } from '@/loot/tables/rarity';
import { WEAPON_TYPES } from '@/loot/tables/weaponTypes';
import { summarizeDef, summarizeItem } from '@/loot/WeaponGenerator';
import { ClassSlot, StyleSlot, TextSlot, VisibleSlot, h } from '@/ui/dom';
import { STAT_ROWS, compareDirection, detailCells, type ItemStatsCache } from '@/ui/inventory/itemStats';
import { CompareTable, rarityMark, setRarityMark } from '@/ui/inventory/itemView';
import type { HudFrame, HudWidget } from '@/ui/Hud';
import { readableTint } from '@/ui/readability';
import type { WeaponDef } from '@/weapons/WeaponDef';
import { AMMO_CONFIG, weaponPoolOf } from '@/weapons/AmmoPools';

export { compareDirection };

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
  /** 是否顯示詳細數值（按住比較鍵；M2-05）。 */
  isDetail?: () => boolean;
  /** 詳細數值用的估算快取（M2-05）。 */
  stats?: ItemStatsCache;
  /** 比較鍵的顯示名稱（卡片下方提示）。 */
  getDetailKey?: () => string;
}

const ROWS = STAT_ROWS;

interface RowEls {
  row: HTMLElement;
  visible: VisibleSlot;
  value: TextSlot;
  delta: DeltaSlot;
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
  private readonly gun: IconView;
  private readonly sub: TextSlot;
  private readonly elementVisible: VisibleSlot;
  private readonly ammo: TextSlot;
  private readonly quirk: TextSlot;
  private readonly quirkVisible: VisibleSlot;
  private readonly compare: TextSlot;
  private readonly detail: CompareTable;
  private readonly detailVisible: VisibleSlot;
  private readonly hint: TextSlot;
  private readonly hintVisible: VisibleSlot;
  private readonly affixList: HTMLElement;
  private readonly rows: RowEls[] = [];
  private readonly nameEl: HTMLElement;
  private readonly rarityEl: HTMLElement;
  /** 稀有度形狀標記（M5-07）。 */
  private readonly markEl: HTMLElement;
  private readonly elementEl: HTMLElement;
  private lastKey = '';
  /** 測試用：最後一次顯示的物品 uid。 */
  shownUid: string | null = null;

  constructor(private readonly options: ItemCardOptions) {
    const rarityText = h('span');
    this.markEl = rarityMark('common');
    this.rarityEl = h('div', { class: 'sw-card-rarity sw-num' }, [this.markEl, rarityText]);
    this.nameEl = h('div', { class: 'sw-card-name' });
    const subText = h('span');
    const gunEl = h('span', { class: 'sw-card-gun' });
    const subEl = h('div', { class: 'sw-card-sub' }, [gunEl, subText]);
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
        delta: new DeltaSlot(delta),
        up: new ClassSlot(delta, 'is-up'),
        down: new ClassSlot(delta, 'is-down'),
      });
    }
    this.elementEl = h('div', { class: 'sw-card-element' });
    const ammoEl = h('div', { class: 'sw-card-ammo' });
    this.affixList = h('ul', { class: 'sw-card-affixes' });
    const quirkEl = h('div', { class: 'sw-card-quirk' });
    const compareEl = h('div', { class: 'sw-card-compare' });
    this.detail = new CompareTable('sw-cmp sw-card-detail');
    const hintEl = h('div', { class: 'sw-card-hint' });
    this.root = h('div', { class: 'sw-card sw-hud-panel' }, [
      h('div', { class: 'sw-item-head' }, [this.rarityEl, this.nameEl, subEl]),
      stats,
      this.detail.root,
      this.elementEl,
      ammoEl,
      this.affixList,
      quirkEl,
      compareEl,
      hintEl,
    ]);
    this.detailVisible = new VisibleSlot(this.detail.root);
    this.hint = new TextSlot(hintEl);
    this.hintVisible = new VisibleSlot(hintEl);
    this.visible = new VisibleSlot(this.root);
    this.opacity = new StyleSlot(this.root, 'opacity', (v) => v.toFixed(2), 0.02);
    this.rarity = new TextSlot(rarityText);
    this.name = new TextSlot(this.nameEl);
    this.gun = new IconView(gunEl);
    this.sub = new TextSlot(subText);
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
    const detail = Boolean(this.options.stats && this.options.isDetail?.());
    const key = `${f.item.uid}|${cmp ? cmp.def.id : ''}|${detail}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.fill(f, cmp, detail);
  }

  private fill(f: ItemCardFocus, cmp: ItemCardCompare | null, detail = false): void {
    const item = f.item;
    const r = RARITIES[item.rarity];
    const s = summarizeItem(item);
    const tint = readableTint(r.color);
    this.root.style.setProperty('--sw-card-rarity', r.color);
    this.nameEl.style.color = tint;
    this.rarityEl.style.color = tint;
    setRarityMark(this.markEl, item.rarity);
    this.rarity.set(`${r.name} · ${t('loot.card.level', { level: item.itemLevel })}`);
    this.name.set(item.name);
    this.gun.set(`gun.${item.archetype}`);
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
      els.delta.set(dir === 0 ? '=' : row.fmt(Math.abs(diff)), dir);
      els.up.set(dir > 0);
      els.down.set(dir < 0);
    }
    if (s.element) {
      const e = ELEMENTS[s.element];
      this.elementEl.replaceChildren(`${t('loot.card.element')}：`, ...elementLine(s.element, e.name, e.status));
      this.elementEl.style.color = readableTint(e.color);
    }
    this.elementVisible.set(Boolean(s.element));
    const pool = weaponPoolOf(f.def);
    this.ammo.set(pool ? `${t('loot.card.ammo')}：${AMMO_CONFIG.pools[pool].name}` : t('loot.card.noAmmo'));
    this.affixList.replaceChildren(...s.affixes.map((line) => h('li', { text: line })));
    this.quirkVisible.set(Boolean(s.quirk));
    if (s.quirk) this.quirk.set(t('loot.card.quirk', { name: s.quirk }));
    this.compare.set(cmp ? t('loot.card.compare', { name: cmp.name }) : t('loot.card.noCompare'));
    // 詳細數值（按住比較鍵）。
    const cache = this.options.stats;
    this.detailVisible.set(detail && Boolean(cache));
    if (detail && cache) {
      const mine = cache.ofItem(item);
      const theirs = cmp ? cache.of(cmp.item, cmp.def) : null;
      this.detail.set(detailCells(mine.estimate, theirs ? theirs.estimate : null));
    }
    const key = this.options.getDetailKey?.();
    this.hintVisible.set(Boolean(key) && !detail);
    if (key) this.hint.set(t('loot.card.detailHint', { key }));
  }

  reset(): void {
    this.lastKey = '';
    this.visible.set(false);
  }
}
