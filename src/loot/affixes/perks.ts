// 詞綴的 hook 實作（M2-02）：每個 perk 詞綴一個 factory（registerPerk），參數名稱見 defs.ts 的 effect.params。
// 參數一律是說明文字上的數字（百分比是 % 數值，例如 25 = 25%），換算在這裡做，說明與效果用同一個數字。
// 命中後的爆炸與點燃用 rawDamage（防禦層與易傷之前）換算：爆炸打到目標時會再套用一次倍率，用 amount 會重複計算。
// 每把武器各自一份 hook 實例（計時、計數放在閉包），時間一律用 ctx.time（模擬時間）。
import { rawDamage, type DamageInfo } from '@/combat/Damage';
import { hasPerk, registerPerk, type PerkContext, type PerkFactory } from '@/weapons/perks';
import type { WeaponDef } from '@/weapons/WeaponDef';

const P = (v: number | undefined, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/** 每發的傷害（全部彈丸 + 範圍傷害；震波、超載用）。 */
export function perShotDamage(def: Readonly<WeaponDef>): number {
  return def.damage.base * Math.max(1, def.fire.pellets) + (def.projectile?.splashDamage ?? 0);
}

/** 直擊類的傷害（爆裂彈、重力井等只由直擊觸發，避免爆炸再觸發爆炸）。 */
const isDirect = (info: Readonly<DamageInfo>): boolean => info.kind === 'hitscan' || info.kind === 'projectile';
const elementOf = (ctx: PerkContext) => ctx.def.element?.type ?? null;

export const AFFIX_PERKS: Record<string, PerkFactory> = {
  'affix.explosive': (p) => {
    const every = Math.max(1, Math.round(P(p.every, 5)));
    let count = 0;
    let armed = false;
    return {
      onFire: () => {
        count++;
        armed = count % every === 0;
      },
      onHit: (ctx, info) => {
        if (!armed || !isDirect(info) || !info.target) return;
        armed = false;
        ctx.actions.explode(info.point, P(p.radius, 2.5), rawDamage(info) * (P(p.pct) / 100), elementOf(ctx));
      },
    };
  },
  'affix.ricochet': (p) => ({
    onImpact: (ctx, im) => {
      if (!im.hitWorld || im.targets > 0) return;
      if (ctx.random() >= P(p.chance) / 100) return;
      ctx.actions.ricochet(im.point, P(p.range, 10), ctx.def.damage.base * (P(p.pct) / 100), elementOf(ctx), null);
    },
  }),
  'affix.overdrive': (p) => {
    let streakStart = Number.NEGATIVE_INFINITY;
    let lastFire = Number.NEGATIVE_INFINITY;
    const gap = (ctx: PerkContext): number => Math.max(0.3, (120 / Math.max(1, ctx.def.fire.rpm)));
    return {
      onFire: (ctx) => {
        if (ctx.time - lastFire > gap(ctx)) streakStart = ctx.time;
        lastFire = ctx.time;
      },
      modifyStats: (ctx, s) => {
        if (ctx.time - lastFire > gap(ctx)) return;
        const k = clamp01((ctx.time - streakStart) / Math.max(0.05, P(p.ramp, 2.5)));
        s.fireRateMult *= 1 + (P(p.max) / 100) * k;
      },
    };
  },
  'affix.freeAmmo': (p) => ({
    onFire: (ctx) => {
      if (ctx.random() < P(p.chance) / 100) ctx.weapon.refund(1);
    },
  }),
  'affix.killRefill': (p) => ({
    onKill: (ctx) => void ctx.weapon.refill(P(p.pct) / 100),
  }),
  'affix.critShield': (p) => {
    let lastShot = Number.NaN;
    return {
      onCrit: (ctx, info) => {
        if (info.shotId === lastShot) return;
        lastShot = info.shotId;
        ctx.actions.restoreShield(P(p.amount));
      },
    };
  },
  'affix.mark': (p) => ({
    onHit: (ctx, info) => {
      if (info.target && info.kind !== 'status' && !info.isKill) ctx.actions.mark(info.target, 1 + P(p.pct) / 100, P(p.duration, 4));
    },
  }),
  'affix.kinetic': (p) => ({
    modifyStats: (ctx, s) => {
      const from = P(p.from, 8);
      const to = Math.max(from + 0.1, P(p.to, 20));
      s.damageMult *= 1 + (P(p.max) / 100) * clamp01((ctx.player.speed - from) / (to - from));
    },
  }),
  'affix.aerial': (p) => ({
    modifyStats: (ctx, s) => {
      if (!ctx.player.airborne) return;
      s.spreadMult *= 1 - P(p.spread) / 100;
      s.damageMult *= 1 + P(p.damage) / 100;
    },
  }),
  'affix.slideReload': (p) => {
    let readyAt = Number.NEGATIVE_INFINITY;
    return {
      onSlide: (ctx) => {
        if (ctx.time < readyAt) return;
        readyAt = ctx.time + P(p.cooldown, 1.5);
        ctx.weapon.refill(P(p.pct) / 100);
      },
    };
  },
  'affix.dashCharge': (p) => {
    let until = Number.NEGATIVE_INFINITY;
    return {
      onDash: (ctx) => void (until = ctx.time + P(p.duration, 3)),
      modifyStats: (ctx, s) => {
        if (ctx.time < until) s.fireRateMult *= 1 + P(p.pct) / 100;
      },
    };
  },
  'affix.grapple': (p) => {
    let until = Number.NEGATIVE_INFINITY;
    return {
      onGrappleRelease: (ctx) => void (until = ctx.time + P(p.duration, 2)),
      modifyStats: (ctx, s) => {
        if (ctx.time < until) s.critBonus += P(p.pct) / 100;
      },
    };
  },
  'affix.wallFocus': (p) => ({
    modifyStats: (ctx, s) => {
      if (ctx.player.state !== 'wallRun') return;
      s.adsTimeMult = 0;
      s.recoilMult *= 1 - P(p.recoil) / 100;
    },
  }),
  'affix.landingShock': (p) => ({
    onLand: (ctx, speed) => {
      if (speed < P(p.minSpeed, 14)) return;
      ctx.actions.shockwave(P(p.radius, 5), perShotDamage(ctx.def) * (P(p.pct) / 100), elementOf(ctx));
    },
  }),
  // ── 傳說 ──
  'legendary.chainReaction': (p) => ({
    onKill: (ctx, info) => {
      ctx.actions.explode(info.point, P(p.radius, 4), Math.max(rawDamage(info), ctx.def.damage.base) * (P(p.pct) / 100), elementOf(ctx));
    },
  }),
  'legendary.momentum': (p) => ({
    modifyStats: (ctx, s) => {
      if (ctx.player.speed >= P(p.speed, 12)) s.fireRateMult *= 1 + P(p.rate) / 100;
    },
    onFire: (ctx) => {
      if (ctx.player.present && ctx.player.speed >= P(p.speed, 12)) ctx.weapon.refund(1);
    },
  }),
  'legendary.phantomStep': (p) => {
    let until = Number.NEGATIVE_INFINITY;
    return {
      onDash: (ctx) => void (until = ctx.time + P(p.duration, 2)),
      modifyStats: (ctx, s) => {
        if (ctx.time < until) s.forceCrit = true;
      },
    };
  },
  'legendary.overcharge': (p) => ({
    onMagEmpty: (ctx) => {
      ctx.actions.shockwave(P(p.radius, 6), perShotDamage(ctx.def) * ctx.mag * (P(p.pct) / 100), elementOf(ctx));
    },
  }),
  'legendary.gravityWell': (p) => {
    let lastShot = Number.NaN;
    return {
      onHit: (ctx, info) => {
        if (!ctx.player.airborne || !isDirect(info) || info.shotId === lastShot) return;
        lastShot = info.shotId;
        ctx.actions.explode(info.point, P(p.radius, 2.5), rawDamage(info) * (P(p.pct) / 100), elementOf(ctx));
      },
    };
  },
  // ── 原型專屬 ──
  'unique.zeroPoint': (p) => {
    let lastFire = Number.NEGATIVE_INFINITY;
    return {
      onFire: (ctx) => void (lastFire = ctx.time),
      modifyStats: (ctx, s) => {
        const need = P(p.steady, 1);
        if (ctx.player.steadyTime >= need && ctx.time - lastFire >= need) {
          s.forceCrit = true;
          s.penetrationAdd += 16;
        }
      },
    };
  },
  'unique.forgeHeart': (p) => {
    let count = 0;
    return {
      onHit: (ctx, info) => {
        if (!isDirect(info) || !info.target || ctx.spin < 0.98) return;
        if (!info.isKill) ctx.actions.applyStatus(info.target, 'thermal', rawDamage(info), 1.5);
        count++;
        if (count % Math.max(1, Math.round(P(p.every, 6))) === 0) {
          ctx.actions.explode(info.point, P(p.radius, 1.5), rawDamage(info) * (P(p.pct) / 100), 'thermal');
        }
      },
    };
  },
  'unique.crystalChoir': (p) => {
    let last: unknown = null;
    let lastHit = Number.NEGATIVE_INFINITY;
    let held = 0;
    return {
      modifyDamage: (ctx, info) => {
        if (info.kind !== 'hitscan') return info.amount;
        const dt = ctx.time - lastHit;
        if (info.target === last && dt >= 0 && dt <= 0.15) held += dt;
        else if (info.target !== last || dt > 0.15) held = 0;
        last = info.target;
        lastHit = ctx.time;
        return info.amount * (1 + (P(p.max) / 100) * clamp01(held / Math.max(0.05, P(p.ramp, 2))));
      },
      onMagEmpty: (ctx) => ctx.actions.shockwave(P(p.radius, 8), ctx.def.damage.base * P(p.mult, 12), 'arc'),
    };
  },
  'unique.magpie': (p) => ({
    onKill: (ctx) => void ctx.weapon.refill(P(p.pct) / 100),
    modifyStats: (ctx, s) => {
      if (ctx.mag > 0) s.fireRateMult *= 1 + (P(p.rate) / 100) * clamp01(1 - ctx.ammo / ctx.mag);
    },
  }),
  'unique.severedShadow': (p) => {
    let readyAt = Number.NEGATIVE_INFINITY;
    return {
      modifyStats: (ctx, s) => {
        if (ctx.player.airborne || ctx.player.state === 'slide') {
          s.burstAdd += Math.max(0, Math.round(P(p.burst, 5)) - (ctx.def.fire.burstCount ?? 1));
        }
      },
      onCrit: (ctx) => {
        if (ctx.time < readyAt) return;
        readyAt = ctx.time + P(p.cooldown, 1.5);
        ctx.actions.grantDash(1);
      },
    };
  },
  // M3-04：守門者的專屬原型（只從 Boss 掉落）。空中或跑牆時命中累積「破閘」，滿層時下一發命中引發電弧爆炸。
  'unique.gatebreaker': (p) => {
    let stacks = 0;
    let lastShot = Number.NaN;
    return {
      onHit: (ctx, info) => {
        if (!isDirect(info) || info.shotId === lastShot) return;
        lastShot = info.shotId;
        const need = Math.max(1, Math.round(P(p.stacks, 4)));
        if (stacks >= need) {
          stacks = 0;
          ctx.actions.explode(info.point, P(p.radius, 3), rawDamage(info) * (P(p.pct) / 100), 'arc');
          return;
        }
        if (ctx.player.airborne || ctx.player.state === 'wallRun') stacks++;
      },
    };
  },
};

/** 註冊全部詞綴的 hook（重複呼叫無害）。 */
export function registerAffixPerks(): void {
  for (const [id, f] of Object.entries(AFFIX_PERKS)) if (!hasPerk(id)) registerPerk(id, f);
}

registerAffixPerks();
