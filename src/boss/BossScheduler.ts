// Boss 攻擊排程（M3-04；M5-04 沿用）：三個頻道（場地／投射物／召喚）各自排隊，同一個頻道同時只有一個攻擊。
// 每個頻道在上一個攻擊收招後等「空檔」（階段的 gapMin..gapMax，狂暴時縮短）才挑下一個；
// 依權重抽、避免同一個頻道連續兩次同一招（有其他可用招式時）、遵守每招的冷卻。純邏輯，可無頭測試。
import type { BossAttackDef, BossChannel, BossDef, BossPhaseDef } from '@/boss/BossDef';
import { BOSS_CHANNELS, bossAttack } from '@/boss/BossDef';
import type { Rng } from '@/core/Rng';

export interface ChannelState {
  /** 正在進行的攻擊（預警 → 作用 → 收招結束前都算）。 */
  current: BossAttackDef | null;
  /** 這個時間之後才會挑下一個攻擊。 */
  nextAt: number;
  /** 上一個攻擊的 id（避免連續同一招）。 */
  last: string | null;
}

export interface SchedulerContext {
  /** 狂暴（空檔與冷卻縮短）。 */
  enraged: boolean;
  /** 這個頻道現在可以出手（例如核心暴露時不發射投射物）。 */
  channelOpen?: (channel: BossChannel) => boolean;
  /** 這個攻擊現在可以用（例如護衛已滿）。 */
  canUse?: (attack: BossAttackDef) => boolean;
}

/** 開場與換階段後各頻道的初始延遲（s）：先讓玩家看清楚 Boss，再依序出招。 */
export const CHANNEL_START_DELAY: Readonly<Record<BossChannel, number>> = { field: 1.2, projectile: 2.6, summon: 8 };

export class BossScheduler {
  readonly channels: Record<BossChannel, ChannelState> = {
    field: { current: null, nextAt: 0, last: null },
    projectile: { current: null, nextAt: 0, last: null },
    summon: { current: null, nextAt: 0, last: null },
  };
  /** 攻擊 id → 可再次使用的時間。 */
  readonly readyAt = new Map<string, number>();
  phase: BossPhaseDef | null = null;
  /** 累計：各攻擊的出手次數（測試、監看）。 */
  readonly counts = new Map<string, number>();
  private readonly pool: { attack: BossAttackDef; weight: number }[] = [];

  constructor(
    /** Boss 定義（M5-04a：BossSystem.setDef 換掉）。 */
    public def: Readonly<BossDef>,
    private readonly rng: Rng,
  ) {}

  /** 進入新階段：清空頻道（進行中的攻擊由呼叫端取消）、重設初始延遲；冷卻保留。 */
  setPhase(phase: BossPhaseDef, now: number): void {
    this.phase = phase;
    for (const ch of BOSS_CHANNELS) {
      const s = this.channels[ch];
      s.current = null;
      s.nextAt = now + CHANNEL_START_DELAY[ch];
      s.last = null;
    }
  }

  /** 全部重設（重新開始）。 */
  reset(): void {
    this.phase = null;
    this.readyAt.clear();
    this.counts.clear();
    for (const ch of BOSS_CHANNELS) {
      const s = this.channels[ch];
      s.current = null;
      s.nextAt = 0;
      s.last = null;
    }
  }

  /** 暫停所有頻道到 until（轉換階段、核心開啟預警時）。 */
  holdUntil(until: number): void {
    for (const ch of BOSS_CHANNELS) {
      const s = this.channels[ch];
      if (!s.current) s.nextAt = Math.max(s.nextAt, until);
    }
  }

  /** 推遲某個頻道。 */
  delay(channel: BossChannel, until: number): void {
    const s = this.channels[channel];
    s.nextAt = Math.max(s.nextAt, until);
  }

  get busy(): boolean {
    return BOSS_CHANNELS.some((c) => this.channels[c].current !== null);
  }

  /**
   * 挑選要開始的攻擊（每次呼叫最多回傳一個；呼叫端開始執行並在結束時呼叫 finish）。
   * 沒有可用的攻擊時回傳 null。
   */
  update(now: number, ctx: SchedulerContext): BossAttackDef | null {
    const phase = this.phase;
    if (!phase) return null;
    for (const ch of BOSS_CHANNELS) {
      const s = this.channels[ch];
      if (s.current || now < s.nextAt) continue;
      if (ctx.channelOpen && !ctx.channelOpen(ch)) continue;
      const pick = this.pick(phase, ch, now, ctx);
      if (!pick) continue;
      s.current = pick;
      s.last = pick.id;
      this.readyAt.set(pick.id, now + pick.cooldown * (ctx.enraged ? this.def.enrage.cooldownMult : 1));
      this.counts.set(pick.id, (this.counts.get(pick.id) ?? 0) + 1);
      return pick;
    }
    return null;
  }

  /** 頻道的攻擊結束（作用完畢）：收招 + 空檔後才挑下一個。 */
  finish(channel: BossChannel, now: number, enraged: boolean): void {
    const s = this.channels[channel];
    const a = s.current;
    s.current = null;
    const p = this.phase;
    const mult = enraged ? this.def.enrage.cooldownMult : 1;
    const gap = p ? this.rng.range(p.gapMin, p.gapMax) : 1;
    s.nextAt = now + ((a?.recover ?? 0) + gap) * mult;
  }

  /** 取消頻道的攻擊（換階段、Boss 死亡、重新開始）：不算收招。 */
  cancel(channel: BossChannel, now: number, delay = 0): void {
    const s = this.channels[channel];
    s.current = null;
    s.nextAt = Math.max(s.nextAt, now + delay);
  }

  private pick(phase: BossPhaseDef, channel: BossChannel, now: number, ctx: SchedulerContext): BossAttackDef | null {
    const pool = this.pool;
    pool.length = 0;
    let total = 0;
    const last = this.channels[channel].last;
    for (const e of phase.attacks) {
      const a = bossAttack(this.def, e.id);
      if (!a || a.channel !== channel || !(e.weight > 0)) continue;
      if ((this.readyAt.get(a.id) ?? -Infinity) > now) continue;
      if (ctx.canUse && !ctx.canUse(a)) continue;
      pool.push({ attack: a, weight: e.weight });
      total += e.weight;
    }
    if (pool.length === 0) return null;
    // 有其他選擇時不連續同一招。
    if (pool.length > 1 && last) {
      const i = pool.findIndex((x) => x.attack.id === last);
      if (i >= 0) {
        total -= pool[i]!.weight;
        pool.splice(i, 1);
      }
    }
    let r = this.rng.float() * total;
    for (const x of pool) {
      r -= x.weight;
      if (r < 0) return x.attack;
    }
    return pool[pool.length - 1]!.attack;
  }
}
