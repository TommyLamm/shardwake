// 物品數值與比較（M2-05）：物品卡（M2-03，地上的武器）與背包的物品詳細共用。
// - ItemStatsCache：物品（uid）或 M1 原型（WeaponDef.id）→ 武器定義、摘要、DPS／擊殺時間估算；背包開啟時清空（資料表可能被調參）。
// - STAT_ROWS：主要數值列（每秒傷害、傷害、射速、彈匣／過熱前、換彈／散熱、腰射散布）與 ± 比較。
// - detailRows：按住比較鍵時的詳細數值（爆發／持續 DPS、各參考目標的擊殺時間）。
import { t, type StringKey } from '@/i18n';
import { INVENTORY_CONFIG, type InventoryConfig } from '@/inventory/InventoryConfig';
import { estimateWeapon, formatTtk, type WeaponEstimate } from '@/inventory/weaponStats';
import type { ItemInstance } from '@/loot/ItemInstance';
import { summarizeDef, summarizeItem, toWeaponDef, type ItemSummary } from '@/loot/WeaponGenerator';
import type { WeaponDef } from '@/weapons/WeaponDef';

export interface ItemStats {
  def: Readonly<WeaponDef>;
  summary: ItemSummary;
  estimate: WeaponEstimate;
}

export class ItemStatsCache {
  private readonly map = new Map<string, ItemStats>();

  constructor(private readonly config: InventoryConfig = INVENTORY_CONFIG) {}

  get size(): number {
    return this.map.size;
  }

  ofItem(item: Readonly<ItemInstance>): ItemStats {
    const key = `i:${item.uid}`;
    let s = this.map.get(key);
    if (!s) {
      const def = toWeaponDef(item);
      s = { def, summary: summarizeItem(item), estimate: estimateWeapon(def, { targets: this.config.ttkTargets, cap: this.config.ttkCap }) };
      this.map.set(key, s);
    }
    return s;
  }

  /** M1 原型（沒有物品）。 */
  ofDef(def: Readonly<WeaponDef>): ItemStats {
    const key = `d:${def.id}`;
    let s = this.map.get(key);
    if (!s) {
      s = { def, summary: summarizeDef(def), estimate: estimateWeapon(def, { targets: this.config.ttkTargets, cap: this.config.ttkCap }) };
      this.map.set(key, s);
    }
    return s;
  }

  /** 物品或原型（有物品時用物品，含詞綴與怪癖）。 */
  of(item: Readonly<ItemInstance> | null, def: Readonly<WeaponDef> | null): ItemStats | null {
    if (item) return this.ofItem(item);
    return def ? this.ofDef(def) : null;
  }

  clear(): void {
    this.map.clear();
  }
}

/** 比較差值的方向：1 = 較好、-1 = 較差、0 = 相同（相對差 < 0.5% 視為相同）。 */
export function compareDirection(value: number, other: number, lowerBetter = false): 1 | -1 | 0 {
  if (!Number.isFinite(value) || !Number.isFinite(other)) {
    if (value === other) return 0;
    // 擊殺時間：有限 < 無限。
    const better = lowerBetter ? value < other : value > other;
    return better ? 1 : -1;
  }
  const ref = Math.max(Math.abs(value), Math.abs(other), 1e-6);
  if (Math.abs(value - other) / ref < 0.005) return 0;
  const better = lowerBetter ? value < other : value > other;
  return better ? 1 : -1;
}

/** 數值列：key、取值、格式、越小越好、只在某些武器顯示。 */
export interface StatRow {
  key: StringKey;
  get: (s: ItemSummary) => number;
  fmt: (v: number) => string;
  lowerBetter?: boolean;
  when?: (s: ItemSummary) => boolean;
}

export const STAT_ROWS: readonly StatRow[] = [
  { key: 'loot.card.dps', get: (s) => s.dps, fmt: (v) => String(Math.round(v)) },
  { key: 'loot.card.damage', get: (s) => s.damage, fmt: (v) => (v < 10 ? v.toFixed(1) : String(Math.round(v))) },
  { key: 'loot.card.rpm', get: (s) => s.rpm, fmt: (v) => String(Math.round(v)) },
  { key: 'loot.card.mag', get: (s) => s.capacity, fmt: (v) => String(Math.round(v)), when: (s) => !s.heat },
  { key: 'loot.card.heat', get: (s) => s.capacity, fmt: (v) => String(Math.round(v)), when: (s) => s.heat },
  { key: 'loot.card.reload', get: (s) => s.reload, fmt: (v) => `${v.toFixed(2)}s`, lowerBetter: true, when: (s) => !s.heat },
  { key: 'loot.card.vent', get: (s) => s.reload, fmt: (v) => `${v.toFixed(2)}s`, lowerBetter: true, when: (s) => s.heat },
  { key: 'loot.card.accuracy', get: (s) => s.spread, fmt: (v) => `${v.toFixed(2)}°`, lowerBetter: true },
];

/** 一列比較的結果。 */
export interface CompareCell {
  label: string;
  value: string;
  /** 差值文字（▲12、▼0.20s、=；沒有比較對象時空字串）。 */
  delta: string;
  dir: 1 | -1 | 0;
  /** 數值條：本物品與比較對象相對於兩者較大值的比例（0–1；沒有比較對象時 other = -1）。 */
  bar: number;
  otherBar: number;
  lowerBetter: boolean;
}

/** 一列比較（背包的模組比較也使用）。 */
export function compareCell(label: string, v: number, o: number | null, fmt: (v: number) => string, lowerBetter = false): CompareCell {
  const finiteV = Number.isFinite(v) ? v : 0;
  const finiteO = o !== null && Number.isFinite(o) ? o : 0;
  let bar: number;
  let otherBar: number;
  if (lowerBetter) {
    // 越小越好的數值（換彈、散布）：條越長越好 = 兩者較小值 ÷ 自己。
    const base = Math.max(1e-6, Math.min(finiteV > 0 ? finiteV : Infinity, finiteO > 0 ? finiteO : Infinity));
    bar = finiteV > 0 ? Math.min(1, base / finiteV) * 0.9 : 0.9;
    otherBar = o === null ? -1 : finiteO > 0 ? Math.min(1, base / finiteO) * 0.9 : 0.9;
  } else {
    const top = Math.max(finiteV, finiteO, 1e-6) * 1.1;
    bar = finiteV / top;
    otherBar = o === null ? -1 : finiteO / top;
  }
  if (o === null) return { label, value: fmt(v), delta: '', dir: 0, bar, otherBar: -1, lowerBetter };
  const dir = compareDirection(v, o, lowerBetter);
  let delta = '=';
  if (dir !== 0) {
    const diff = Number.isFinite(v) && Number.isFinite(o) ? fmt(Math.abs(v - o)) : '∞';
    delta = `${dir > 0 ? '▲' : '▼'}${diff}`;
  }
  return { label, value: fmt(v), delta, dir, bar, otherBar, lowerBetter };
}

/** 主要數值列（彈匣與過熱前發數不互相比較）。 */
export function statCells(s: ItemSummary, other: ItemSummary | null): CompareCell[] {
  const out: CompareCell[] = [];
  for (const row of STAT_ROWS) {
    if (row.when && !row.when(s)) continue;
    const comparable = other && (row.when ? row.when(other) : true);
    out.push(compareCell(t(row.key), row.get(s), comparable ? row.get(other) : null, row.fmt, row.lowerBetter));
  }
  return out;
}

const dpsFmt = (v: number): string => String(Math.round(v));

/** 詳細數值（按住比較鍵）：爆發／持續 DPS 與各參考目標的擊殺時間。 */
export function detailCells(e: WeaponEstimate, other: WeaponEstimate | null, config: InventoryConfig = INVENTORY_CONFIG): CompareCell[] {
  const out: CompareCell[] = [
    compareCell(t('inv.detail.burstDps'), e.burstDps, other ? other.burstDps : null, dpsFmt),
    compareCell(t('inv.detail.sustainedDps'), e.sustainedDps, other ? other.sustainedDps : null, dpsFmt),
  ];
  const ttkFmt = (v: number): string => formatTtk(v, config.ttkCap);
  for (const target of config.ttkTargets) {
    const v = e.ttk[target.id] ?? Infinity;
    const o = other ? (other.ttk[target.id] ?? Infinity) : null;
    const c = compareCell(t('inv.detail.ttk', { target: target.name }), v, o, ttkFmt, true);
    // 擊殺時間的數值條改用「越短越長」：以兩者較大值為基準的反比。
    const fv = Number.isFinite(v) ? v : config.ttkCap;
    const fo = o === null ? null : Number.isFinite(o) ? o : config.ttkCap;
    const minV = Math.max(1e-3, Math.min(fv, fo ?? fv));
    c.bar = (minV / Math.max(1e-3, fv)) * 0.9;
    c.otherBar = fo === null ? -1 : (minV / Math.max(1e-3, fo)) * 0.9;
    out.push(c);
  }
  return out;
}
