// 特效的預算與優先級（M7-06，純邏輯，可無頭測試）：重要的特效永遠看得到，總量不超支。
//
// 每畫面估計填色量（畫面的幾倍），超過預算時依序放棄，每一步之後夠了就停：
//   1. P3 停止生成
//   2. P2 的次要圖層（煙、碎片）減半
//   3. P2 的殘留提早淡出
//   4. 重複的爆炸合成一個大的（合併的時間窗加倍；平常只合併 0.1 s 內的）
// P0、P1 永遠不減。降到預算的 80% 以下才逐級放寬。
import type { PriorityId } from '@/fx/language/VisualLanguage';
import { VFX_BUDGET, type VfxBudget } from '@/fx/vfx/VfxConfig';

/** 這一畫面各部分的填色量（畫面的幾倍）。 */
export interface VfxCosts {
  /** P0 與 P1。 */
  vital: number;
  p2Main: number;
  p2Secondary: number;
  /** p2Main、p2Secondary 之中屬於殘留的部分。 */
  p2Linger: number;
  p3: number;
}

export interface VfxCuts {
  /** 用到第幾步（0 = 沒有刪減，4 = 全部）。 */
  level: 0 | 1 | 2 | 3 | 4;
  /** 刪減之後的填色量。 */
  cost: number;
}

/** 依序放棄到夠為止；寫進 out（不配置記憶體）。 */
export function planCuts(c: Readonly<VfxCosts>, budget: number, out: VfxCuts): VfxCuts {
  let cost = c.vital + c.p2Main + c.p2Secondary + c.p3;
  let level = 0;
  if (cost > budget) {
    level = 1;
    cost -= c.p3;
  }
  if (cost > budget) {
    level = 2;
    cost -= c.p2Secondary * 0.5;
  }
  if (cost > budget) {
    level = 3;
    cost -= c.p2Linger * 0.75;
  }
  if (cost > budget) level = 4;
  out.level = level as VfxCuts['level'];
  out.cost = cost;
  return out;
}

/** 目標身上的一個持續特效。 */
export interface SustainedEntry {
  id: string;
  priority: PriorityId;
}

/**
 * 同一個目標最多 max 種持續特效：回傳要停掉的位置（−1 = 直接加入、−2 = 不播放，改以圖示顯示）。
 * 新的比較重要時取代最不重要的；一樣重要時保留原本的。
 */
export function pickSustained(current: readonly SustainedEntry[], next: Readonly<SustainedEntry>, max: number): number {
  if (current.length < max) return -1;
  let worst = -1;
  for (let i = 0; i < current.length; i++) if (worst < 0 || current[i]!.priority >= current[worst]!.priority) worst = i;
  return worst >= 0 && next.priority < current[worst]!.priority ? worst : -2;
}

export class VfxDirector {
  readonly config: VfxBudget;
  budget: number;
  /** 目前的刪減（每畫面更新；放寬有延遲）。 */
  level: VfxCuts['level'] = 0;
  /** 估計的填色量（刪減前）。 */
  cost = 0;
  readonly costs: VfxCosts = { vital: 0, p2Main: 0, p2Secondary: 0, p2Linger: 0, p3: 0 };
  readonly stats = { blocked: 0, fadedEarly: 0, merged: 0, suppressed: 0, live: { P0: 0, P1: 0, P2: 0, P3: 0 } as Record<PriorityId, number> };
  private readonly cuts: VfxCuts = { level: 0, cost: 0 };

  constructor(config: VfxBudget = VFX_BUDGET) {
    this.config = config;
    this.budget = config.high;
  }

  beginFrame(): void {
    const c = this.costs;
    c.vital = c.p2Main = c.p2Secondary = c.p2Linger = c.p3 = 0;
    const n = this.stats.live;
    n.P0 = n.P1 = n.P2 = n.P3 = 0;
  }

  /** 加入一個特效的填色量（畫面的倍數）。 */
  add(priority: PriorityId, main: number, secondary: number, linger: boolean): void {
    const c = this.costs;
    this.stats.live[priority]++;
    if (priority === 'P0' || priority === 'P1') c.vital += main + secondary;
    else if (priority === 'P3') c.p3 += main + secondary;
    else {
      c.p2Main += main;
      c.p2Secondary += secondary;
      if (linger) c.p2Linger += main + secondary;
    }
  }

  /** 收集完成：決定這一畫面的刪減。 */
  endFrame(): void {
    const c = this.costs;
    this.cost = c.vital + c.p2Main + c.p2Secondary + c.p3;
    const need = planCuts(c, this.budget, this.cuts).level;
    if (need > this.level) this.level = need;
    // 放寬：以較嚴的預算重算，一次退一級。
    else if (need < this.level && planCuts(c, this.budget * this.config.release, this.cuts).level < this.level) this.level = (this.level - 1) as VfxCuts['level'];
  }

  /** 可不可以播放（只有 P3 會被擋）。 */
  allows(p: PriorityId): boolean {
    if (p !== 'P3' || this.level < 1) return true;
    this.stats.blocked++;
    return false;
  }

  /** 次要圖層保留的比例。 */
  thin(p: PriorityId): number {
    return p === 'P2' && this.level >= 2 ? 0.5 : p === 'P3' && this.level >= 2 ? 0.25 : 1;
  }

  /** P2 的殘留要不要提早淡出。 */
  get fadeLinger(): boolean {
    return this.level >= 3;
  }

  get mergeWindow(): number {
    return this.config.mergeSeconds * (this.level >= 4 ? 2 : 1);
  }

  reset(): void {
    this.level = 0;
    this.cost = 0;
    this.beginFrame();
  }
}
