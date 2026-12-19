// 等級、經驗與技能配置（M5-01；純邏輯，不碰 DOM 與存檔）。存檔參與者在 save.ts，把效果套到玩家數值的是 SkillSystem。
//
// 經驗規則：
// - addXp 只接受有限的正數（四捨五入成整數）；可以一次升多級；滿級後的經驗繼續累積在 xp（提高等級上限後自動換成等級）。
// - 技能點 =（等級 − 1）× 每級點數；重置退回全部。
// 讀取介面（M5-02、M5-03）：ProgressionView（等級、經驗、技能點、節點級數）。
import type { JsonObject } from '@/save/migrations';
import { LEVEL_HARD_CAP, PROGRESSION_CONFIG, XP_HARD_CAP, maxLevelOf, respecCost, xpToNext, type ProgressionConfig } from '@/progression/config';
import { SKILL_NODES, type SkillNodeDef, type SkillTreeId } from '@/progression/skills';

/** 唯讀的等級資訊（其他系統讀這個，不直接改 Progression）。 */
export interface ProgressionView {
  readonly level: number;
  readonly maxLevel: number;
  readonly atMax: boolean;
  /** 目前等級內的經驗與升級需求（滿級時 need 為 0）。 */
  readonly xp: number;
  readonly need: number;
  /** 0..1（滿級為 1）。 */
  readonly fraction: number;
  readonly pointsTotal: number;
  readonly pointsSpent: number;
  readonly pointsFree: number;
  rankOf(id: string): number;
}

export interface XpGain {
  amount: number;
  from: number;
  to: number;
}

export type BuyBlock = 'unknown' | 'maxed' | 'requires' | 'treePoints' | 'points';

export type Ranks = Readonly<Record<string, number>>;

export interface ProgressionState {
  level: number;
  xp: number;
  ranks: Record<string, number>;
  /** 不認得的節點（較新版本的存檔）：原樣保留，不佔點數、沒有效果；重置時一併清除。 */
  unknown: Record<string, unknown>;
  /** progression 裡不認得的欄位。 */
  extra: JsonObject;
}

const own = (r: Ranks, id: string): number => (Object.hasOwn(r, id) ? (r[id] ?? 0) : 0);

export function spentIn(ranks: Ranks, tree: SkillTreeId | null, nodes: readonly SkillNodeDef[] = SKILL_NODES): number {
  let n = 0;
  for (const d of nodes) if (tree === null || d.tree === tree) n += own(ranks, d.id);
  return n;
}

/** 前置與門檻是否成立（不看點數）。 */
export function requirementsMet(def: Readonly<SkillNodeDef>, ranks: Ranks, nodes: readonly SkillNodeDef[] = SKILL_NODES): 'ok' | 'requires' | 'treePoints' {
  for (const r of def.requires) if (own(ranks, r) < 1) return 'requires';
  if (def.treePoints !== undefined && spentIn(ranks, def.tree, nodes) - own(ranks, def.id) < def.treePoints) return 'treePoints';
  return 'ok';
}

/**
 * 修復技能配置：級數取 0..maxRank 的整數，前置不成立的節點移除，點數超支時依資料順序保留到用完（其餘退回成可用點數）。
 * 結果只依輸入決定，合法的配置原樣回傳。
 */
export function sanitizeRanks(raw: Ranks, points: number, nodes: readonly SkillNodeDef[] = SKILL_NODES): { ranks: Record<string, number>; repaired: boolean } {
  const want: Record<string, number> = {};
  let repaired = false;
  for (const n of nodes) {
    if (!Object.hasOwn(raw, n.id)) continue;
    const v = raw[n.id];
    const r = typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(n.maxRank, Math.floor(v))) : 0;
    if (r !== v) repaired = true;
    if (r > 0) want[n.id] = r;
  }
  const out: Record<string, number> = {};
  let left = Number.isFinite(points) ? Math.max(0, Math.floor(points)) : 0;
  for (let changed = true; changed; ) {
    changed = false;
    for (const n of nodes) {
      const w = own(want, n.id);
      if (w === 0 || own(out, n.id) > 0 || left <= 0) continue;
      if (requirementsMet(n, out, nodes) !== 'ok') continue;
      const take = Math.min(w, left);
      out[n.id] = take;
      left -= take;
      changed = true;
    }
  }
  for (const id of Object.keys(want)) if (own(out, id) !== want[id]) repaired = true;
  return { ranks: out, repaired };
}

/** 等級與經驗正規化：等級夾在 1..上限；超過上限的等級（較新版本的存檔）換算成滿級後的經驗保留。 */
export function normalizeLevel(level: number, xp: number, cfg: Readonly<ProgressionConfig> = PROGRESSION_CONFIG): { level: number; xp: number; repaired: boolean } {
  const max = maxLevelOf(cfg);
  let l = Number.isFinite(level) ? Math.max(1, Math.min(LEVEL_HARD_CAP, Math.floor(level))) : 1;
  let x = Number.isFinite(xp) ? Math.max(0, Math.min(XP_HARD_CAP, Math.floor(xp))) : 0;
  const repaired = l !== level || x !== xp || l > max;
  while (l > max) {
    l--;
    x = Math.min(XP_HARD_CAP, x + xpToNext(l, cfg));
  }
  return { level: l, xp: x, repaired };
}

export class Progression implements ProgressionView {
  level = 1;
  xp = 0;
  private _ranks: Record<string, number> = {};
  private unknown: Record<string, unknown> = {};
  private extra: JsonObject = {};
  /** 每次改變遞增（存檔觸發、HUD 與介面更新）。 */
  version = 0;
  /** 技能配置改變時遞增。 */
  skillsVersion = 0;

  constructor(
    readonly cfg: ProgressionConfig = PROGRESSION_CONFIG,
    readonly nodes: readonly SkillNodeDef[] = SKILL_NODES,
  ) {}

  get maxLevel(): number {
    return maxLevelOf(this.cfg);
  }

  get atMax(): boolean {
    return this.level >= this.maxLevel;
  }

  get need(): number {
    return this.atMax ? 0 : xpToNext(this.level, this.cfg);
  }

  get fraction(): number {
    return this.atMax ? 1 : Math.max(0, Math.min(1, this.xp / this.need));
  }

  get pointsTotal(): number {
    return (this.level - 1) * Math.max(0, Math.floor(this.cfg.pointsPerLevel));
  }

  get pointsSpent(): number {
    return spentIn(this._ranks, null, this.nodes);
  }

  get pointsFree(): number {
    return Math.max(0, this.pointsTotal - this.pointsSpent);
  }

  get ranks(): Ranks {
    return this._ranks;
  }

  rankOf(id: string): number {
    return own(this._ranks, id);
  }

  /** 加經驗；無效的輸入（NaN、無限、0、負數）不動作。回傳獲得量與等級變化。 */
  addXp(amount: number): XpGain {
    const from = this.level;
    const n = Number.isFinite(amount) ? Math.min(XP_HARD_CAP, Math.round(amount)) : 0;
    if (!(n > 0)) return { amount: 0, from, to: from };
    this.xp = Math.min(XP_HARD_CAP, this.xp + n);
    this.levelUp();
    this.version++;
    return { amount: n, from, to: this.level };
  }

  private levelUp(): void {
    const max = this.maxLevel;
    while (this.level < max) {
      const need = xpToNext(this.level, this.cfg);
      if (this.xp < need) break;
      this.xp -= need;
      this.level++;
    }
  }

  /** 不能配點的原因；可以時為 null。 */
  blockOf(id: string): BuyBlock | null {
    const def = this.nodes.find((n) => n.id === id);
    if (!def) return 'unknown';
    if (this.rankOf(id) >= def.maxRank) return 'maxed';
    const r = requirementsMet(def, this._ranks, this.nodes);
    if (r !== 'ok') return r;
    return this.pointsFree > 0 ? null : 'points';
  }

  /** 花 1 點把節點升 1 級。 */
  buy(id: string): boolean {
    if (this.blockOf(id) !== null) return false;
    this._ranks = { ...this._ranks, [id]: this.rankOf(id) + 1 };
    this.skillsVersion++;
    this.version++;
    return true;
  }

  get respecCost(): number {
    return respecCost(this.level, this.cfg);
  }

  /** 重置：退回全部點數（付款由呼叫端處理）；沒有配點時回傳 false。 */
  respec(): boolean {
    if (this.pointsSpent === 0) return false;
    this._ranks = {};
    this.unknown = {};
    this.skillsVersion++;
    this.version++;
    return true;
  }

  snapshot(): ProgressionState {
    return { level: this.level, xp: this.xp, ranks: { ...this._ranks }, unknown: { ...this.unknown }, extra: { ...this.extra } };
  }

  /** 套用（已解析的）狀態：等級與經驗正規化，技能配置修復到合法。回傳是否做了修復。 */
  restore(s: Readonly<ProgressionState>): boolean {
    const n = normalizeLevel(s.level, s.xp, this.cfg);
    this.level = n.level;
    this.xp = n.xp;
    this.levelUp();
    const r = sanitizeRanks(s.ranks, this.pointsTotal, this.nodes);
    this._ranks = r.ranks;
    this.unknown = { ...s.unknown };
    this.extra = { ...s.extra };
    this.skillsVersion++;
    this.version++;
    return r.repaired || n.repaired;
  }
}
