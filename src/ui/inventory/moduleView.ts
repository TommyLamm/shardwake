// 模組的顯示（M2-06）：背包詳細與地上模組的物品卡共用。
// - moduleStatCells：基礎數值（護盾容量、Dash 回充…）與同一模組欄的模組比較（數值條是擲骰值：越長越好）。
// - previewCells：換上這個模組後，玩家數值的最終值（目前 → 之後；例如 Dash 充能 2 → 3）。
import type { GearPreviewRow } from '@/gear/GearSystem';
import { moduleEffectLines, summarizeModule, type ModuleSummary } from '@/gear/ModuleGenerator';
import type { ModuleItem } from '@/gear/ModuleItem';
import { PLAYER_STAT_INFO } from '@/stats/PlayerStats';
import { compareDirection, type CompareCell } from '@/ui/inventory/itemStats';
import { h } from '@/ui/dom';
import { supportIcon } from '@/ui/supportIcons';

/** 效果清單的項目：手雷與超載核心的說明前面加圖示。 */
export function effectItems(s: Readonly<ModuleSummary>): HTMLElement[] {
  return moduleEffectLines(s).map((text, i) => (i === 0 && s.variant ? h('li', { class: 'has-icon' }, [supportIcon(s.variant.icon), text]) : h('li', { text })));
}

const fmtNum = (v: number): string => {
  const r = Math.round(v * 100) / 100;
  if (Number.isInteger(r)) return String(r);
  return Math.abs(r) < 10 ? r.toFixed(2).replace(/0$/, '') : r.toFixed(1);
};

/** 基礎數值的顯示值：加值「+25」、倍率「+12%」「−20%」。 */
function statValueText(op: 'add' | 'mul', v: number): string {
  if (op === 'add') return `${v >= 0 ? '+' : '−'}${fmtNum(Math.abs(v))}`;
  const pct = Math.round((v - 1) * 100);
  return `${pct >= 0 ? '+' : '−'}${Math.abs(pct)}%`;
}

/** 數值比較的「好壞」：倍率類越小越好時，倍率越小越好。 */
function goodness(op: 'add' | 'mul', v: number, lowerBetter: boolean): number {
  return op === 'mul' && lowerBetter ? -v : v;
}

/**
 * 模組的基礎數值列（與 other 比較；other 為 null 時不比較）。
 * 數值條 = 擲骰值（0–1）× 0.9，白線 = 比較對象的擲骰值。
 */
export function moduleStatCells(item: Readonly<ModuleItem>, other: Readonly<ModuleItem> | null, summary?: ModuleSummary): CompareCell[] {
  const s = summary ?? summarizeModule(item);
  const o = other ? summarizeModule(other) : null;
  return s.stats.map((row) => {
    const label = PLAYER_STAT_INFO[row.stat].label;
    const value = statValueText(row.op, row.value);
    const roll = item.rolls[row.id] ?? 0;
    const orow = o?.stats.find((x) => x.id === row.id) ?? null;
    if (!orow || !other) return { label, value, delta: '', dir: 0, bar: roll * 0.9, otherBar: -1, lowerBetter: row.lowerBetter };
    const dir = compareDirection(goodness(row.op, row.value, row.lowerBetter), goodness(orow.op, orow.value, orow.lowerBetter));
    let delta = '=';
    if (dir !== 0) {
      const diff = row.op === 'add' ? fmtNum(Math.abs(row.value - orow.value)) : `${Math.abs(Math.round((row.value - orow.value) * 100))}%`;
      delta = `${dir > 0 ? '▲' : '▼'}${diff}`;
    }
    return { label, value, delta, dir, bar: roll * 0.9, otherBar: (other.rolls[row.id] ?? 0) * 0.9, lowerBetter: row.lowerBetter };
  });
}

/** 最終數值的格式：次數取整、倍率與秒數到小數兩位。 */
export function formatStat(v: number, unit: string): string {
  const text = fmtNum(v);
  if (!unit) return text;
  if (unit === '×') return `×${text}`;
  return `${text}${unit === '格' || unit === '次' ? ` ${unit}` : unit.startsWith('/') ? unit : ` ${unit}`}`;
}

/** 「裝備後」預覽：目前 → 之後。數值條是之後相對兩者較大值的比例。 */
export function previewCells(rows: readonly GearPreviewRow[]): CompareCell[] {
  return rows.map((r) => {
    const dir = compareDirection(r.next, r.now, r.lowerBetter);
    const top = Math.max(Math.abs(r.next), Math.abs(r.now), 1e-6) * 1.1;
    const diff = r.next - r.now;
    const delta = dir === 0 ? '=' : `${dir > 0 ? '▲' : '▼'}${fmtNum(Math.abs(diff))}`;
    return {
      label: r.label,
      value: `${formatStat(r.now, r.unit)} → ${formatStat(r.next, r.unit)}`,
      delta,
      dir,
      bar: Math.abs(r.next) / top,
      otherBar: Math.abs(r.now) / top,
      lowerBetter: r.lowerBetter,
    };
  });
}
