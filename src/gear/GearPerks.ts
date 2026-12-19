// 裝備模組的事件效果（M2-06）：每個 perk 一個 factory（registerGearPerk），參數是詞綴的實際數值（moduleAffixValues），
// 百分比是 % 數值（25 = 25%），換算在這裡做。每個裝備中的模組各自一份 hook 實例（冷卻、計時放在閉包），時間用 ctx.time（模擬時間）。
// 對世界與玩家的效果透過 ctx.host（GearSystem 的宿主：WeaponManager 的震波、PlayerHealth、玩家速度、抓鉤的目標查詢），
// 暫時的數值效果透過 ctx.buff（寫入 StatAggregator 的 buff 層，到期自動移除）。
import type { ElementId } from '@/combat/Damage';
import type { Vec3Like } from '@/physics/Physics';
import type { PlayerStatId } from '@/stats/PlayerStats';
import type { StatMod } from '@/stats/StatAggregator';

/** 宿主：GearSystem 由 main.ts 接到實際系統（測試可注入假物件）。 */
export interface GearHost {
  /** 玩家護盾（存活、目前值與上限）。 */
  shield(): { alive: boolean; shield: number; maxShield: number };
  /** 回復護盾；回傳實際回復量。 */
  restoreShield(amount: number): number;
  /** 玩家周圍的震波（可帶元素）；回傳是否觸發。 */
  shockwave(radius: number, damage: number, element?: ElementId | null): boolean;
  /** 給玩家一個速度衝量（m/s）。 */
  impulse(dv: Readonly<Vec3Like>): void;
  /** 玩家視線方向（單位向量）；沒有玩家時 null。 */
  viewDir(out: Vec3Like): Vec3Like | null;
  /**
   * 抓鉤的目標查詢：從 origin 沿 dir 在 range 內找第一個被擋住之前的敵人；找到時把它往 origin 拉（pull m/s），
   * 並使它受到的傷害 × vulnerability（duration 秒）。回傳是否命中。
   */
  yank(origin: Readonly<Vec3Like>, dir: Readonly<Vec3Like>, range: number, pull: number, vulnerability: number, duration: number): boolean;
  /** 目前的抓鉤射程（最終值）。 */
  grappleRange(): number;
  /** 玩家速度（m/s；M5-01 技能「動能護盾」）。 */
  speed?(): number;
  /** 回充 1 格 Dash、重置空中跳躍與抓鉤冷卻（M5-01 技能「永續動能」）。 */
  refreshMobility?(): void;
  /** 回充 n 枚手雷（可小於 1；M5-02）。 */
  grenadeCharge?(n: number): void;
  /** 多投出一枚手雷（傷害 × damageMult；不消耗數量、不再觸發投擲 hook）。 */
  extraGrenade?(damageMult: number): void;
  /** 增加超載充能（0–1；生效中無效）。 */
  overdriveCharge?(fraction: number): void;
}

export interface GearBuffs {
  /** 設定（或延長）一個暫時效果；duration = Infinity 時持續到 clear。 */
  set(id: string, mods: readonly StatMod<PlayerStatId>[], duration: number): void;
  clear(id: string): void;
  active(id: string): boolean;
}

export interface GearPerkContext {
  readonly time: number;
  readonly host: GearHost;
  readonly buff: GearBuffs;
  /** 這個 perk 實例的 id（暫時效果的來源 id 用）。 */
  readonly key: string;
  /** 效果觸發時通知（HUD 訊息、音效）。 */
  notify(perk: string): void;
}

export interface GearPerkHooks {
  onShieldBreak?(ctx: GearPerkContext): void;
  onDash?(ctx: GearPerkContext): void;
  onGrappleFire?(ctx: GearPerkContext, origin: Readonly<Vec3Like>, dir: Readonly<Vec3Like>): void;
  onGrappleRelease?(ctx: GearPerkContext, reason: string): void;
  onKill?(ctx: GearPerkContext): void;
  /** 投出手雷（M5-02；額外投出的不觸發）。 */
  onGrenadeThrow?(ctx: GearPerkContext): void;
  /** 超載啟動與結束（natural：時間到自然結束，不是死亡、換關卡）。 */
  onOverdriveStart?(ctx: GearPerkContext): void;
  onOverdriveEnd?(ctx: GearPerkContext, natural: boolean): void;
  /** 每個固定步。 */
  step?(ctx: GearPerkContext, dt: number): void;
  /** 卸下、死亡、換關卡：清掉自己的暫時效果。 */
  reset?(ctx: GearPerkContext): void;
}

export type GearPerkFactory = (params: Readonly<Record<string, number>>) => GearPerkHooks;

const P = (v: number | undefined, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** 冷卻計時（模擬時間）。 */
function cooldown(seconds: number): { ready(t: number): boolean; use(t: number): void } {
  let readyAt = Number.NEGATIVE_INFINITY;
  return {
    ready: (t) => t >= readyAt,
    use: (t) => void (readyAt = t + Math.max(0, seconds)),
  };
}

const _dir = { x: 0, y: 0, z: 0 };

export const GEAR_PERKS: Record<string, GearPerkFactory> = {
  'shield.breakNova': (p) => {
    const cd = cooldown(P(p.cooldown, 8));
    return {
      onShieldBreak: (ctx) => {
        if (!cd.ready(ctx.time)) return;
        if (ctx.host.shockwave(P(p.radius, 5), P(p.damage, 80))) {
          cd.use(ctx.time);
          ctx.notify('shield.breakNova');
        }
      },
    };
  },
  'shield.breakHaste': (p) => ({
    onShieldBreak: (ctx) => {
      ctx.buff.set(`${ctx.key}:haste`, [{ stat: 'moveSpeed', mul: 1 + P(p.pct) / 100 }], P(p.duration, 3));
      ctx.notify('shield.breakHaste');
    },
    reset: (ctx) => ctx.buff.clear(`${ctx.key}:haste`),
  }),
  'shield.fullPower': (p) => ({
    step: (ctx) => {
      const s = ctx.host.shield();
      const full = s.alive && s.maxShield > 0 && s.shield >= s.maxShield - 1e-6;
      const id = `${ctx.key}:full`;
      if (full && !ctx.buff.active(id)) ctx.buff.set(id, [{ stat: 'weaponDamage', mul: 1 + P(p.pct) / 100 }], Infinity);
      else if (!full && ctx.buff.active(id)) ctx.buff.clear(id);
    },
    reset: (ctx) => ctx.buff.clear(`${ctx.key}:full`),
  }),
  'shield.killRestore': (p) => ({
    onKill: (ctx) => {
      if (ctx.host.restoreShield(P(p.amount)) > 0) ctx.notify('shield.killRestore');
    },
  }),
  'shield.secondWind': (p) => {
    const cd = cooldown(P(p.cooldown, 20));
    return {
      onShieldBreak: (ctx) => {
        const s = ctx.host.shield();
        if (!s.alive || !cd.ready(ctx.time)) return;
        cd.use(ctx.time);
        ctx.host.restoreShield((s.maxShield * P(p.pct)) / 100);
        ctx.notify('shield.secondWind');
      },
    };
  },
  'thruster.dashShield': (p) => {
    const cd = cooldown(P(p.cooldown, 2));
    return {
      onDash: (ctx) => {
        if (!cd.ready(ctx.time)) return;
        cd.use(ctx.time);
        ctx.host.restoreShield(P(p.amount));
      },
    };
  },
  'grapple.releaseShock': (p) => {
    const cd = cooldown(P(p.cooldown, 3));
    return {
      onGrappleRelease: (ctx) => {
        if (!cd.ready(ctx.time)) return;
        if (ctx.host.shockwave(P(p.radius, 5), P(p.damage, 50))) {
          cd.use(ctx.time);
          ctx.notify('grapple.releaseShock');
        }
      },
    };
  },
  'grapple.yank': (p) => ({
    onGrappleFire: (ctx, origin, dir) => {
      if (ctx.host.yank(origin, dir, ctx.host.grappleRange(), P(p.pull, 16), 1 + P(p.pct) / 100, P(p.duration, 4))) ctx.notify('grapple.yank');
    },
  }),
  'grapple.slingshot': (p) => ({
    onGrappleRelease: (ctx, reason) => {
      // 落空、被攀爬或關閉打斷時不加速。
      if (reason !== 'close' && reason !== 'passed' && reason !== 'jump' && reason !== 'input') return;
      const d = ctx.host.viewDir(_dir);
      if (!d) return;
      const s = P(p.speed, 5);
      ctx.host.impulse({ x: d.x * s, y: Math.max(0, d.y) * s, z: d.z * s });
      ctx.notify('grapple.slingshot');
    },
  }),
  // ── M5-02：手雷與超載核心 ──
  'grenade.killCharge': (p) => {
    const cd = cooldown(P(p.cooldown, 1));
    return {
      onKill: (ctx) => {
        if (!cd.ready(ctx.time)) return;
        cd.use(ctx.time);
        ctx.host.grenadeCharge?.(P(p.pct) / 100);
      },
    };
  },
  'grenade.throwFury': (p) => ({
    onGrenadeThrow: (ctx) => ctx.buff.set(`${ctx.key}:fury`, [{ stat: 'weaponDamage', mul: 1 + P(p.pct) / 100 }], P(p.duration, 4)),
    reset: (ctx) => ctx.buff.clear(`${ctx.key}:fury`),
  }),
  'grenade.twin': (p) => ({
    onGrenadeThrow: (ctx) => ctx.host.extraGrenade?.(P(p.pct, 50) / 100),
  }),
  'overdrive.barrier': (p) => ({
    onOverdriveStart: (ctx) => void ctx.host.restoreShield((ctx.host.shield().maxShield * P(p.pct)) / 100),
  }),
  'overdrive.haste': (p) => ({
    onOverdriveStart: (ctx) => ctx.buff.set(`${ctx.key}:rush`, [{ stat: 'moveSpeed', mul: 1 + P(p.pct) / 100 }], Infinity),
    onOverdriveEnd: (ctx) => ctx.buff.clear(`${ctx.key}:rush`),
    reset: (ctx) => ctx.buff.clear(`${ctx.key}:rush`),
  }),
  'overdrive.residual': (p) => ({
    onOverdriveEnd: (ctx, natural) => {
      if (natural) ctx.host.overdriveCharge?.(P(p.pct) / 100);
    },
  }),
};

/** 註冊（或覆寫）perk 實作；回傳取消函式。 */
export function registerGearPerk(id: string, factory: GearPerkFactory): () => void {
  const prev = GEAR_PERKS[id];
  GEAR_PERKS[id] = factory;
  return () => {
    if (GEAR_PERKS[id] !== factory) return;
    if (prev) GEAR_PERKS[id] = prev;
    else delete GEAR_PERKS[id];
  };
}
