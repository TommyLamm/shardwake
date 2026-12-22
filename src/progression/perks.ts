// 技能的事件效果（M5-01）：沿用裝備模組（GEAR_PERKS）與武器詞綴（registerPerk）的 hook，不另做一套。
// 參數與說明文字用同一個數字（百分比是 % 數值）；時間用 ctx.time（模擬時間）。其他技能節點直接重用既有的詞綴效果。
import { rawDamage } from '@/combat/Damage';
import { registerGearPerk, type GearPerkFactory } from '@/gear/GearPerks';
import '@/loot/affixes/perks';
import type { PlayerStatId } from '@/stats/PlayerStats';
import type { StatMod } from '@/stats/StatAggregator';
import { hasPerk, registerPerk, type PerkFactory } from '@/weapons/perks';

const P = (v: number | undefined, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** 動能護盾的速度分段數（修正清單預先算好，熱迴圈只在分段改變時更新數值）。 */
export const KINETIC_STEPS = 5;

export const SKILL_GEAR_PERKS: Readonly<Record<string, GearPerkFactory>> = {
  /** 速度 from → to（m/s）：護盾回復速度最多 +rate%，回復延遲最多 −delay%。 */
  'skill.kineticShield': (p) => {
    const from = P(p.from, 7);
    const span = Math.max(0.1, P(p.to, 18) - from);
    const table: StatMod<PlayerStatId>[][] = [];
    for (let i = 0; i <= KINETIC_STEPS; i++) {
      const k = i / KINETIC_STEPS;
      table.push([
        { stat: 'shieldRegenRate', mul: 1 + (P(p.rate) / 100) * k },
        { stat: 'shieldRegenDelay', mul: Math.max(0.1, 1 - (P(p.delay) / 100) * k) },
      ]);
    }
    let level = 0;
    let id = '';
    return {
      step: (ctx) => {
        const speed = ctx.host.speed?.() ?? 0;
        const next = Math.max(0, Math.min(KINETIC_STEPS, Math.floor(((speed - from) / span) * KINETIC_STEPS + 1e-6)));
        if (next === level) return;
        level = next;
        if (id === '') id = `${ctx.key}:kinetic`;
        if (next === 0) ctx.buff.clear(id);
        else ctx.buff.set(id, table[next]!, Infinity);
      },
      reset: (ctx) => {
        level = 0;
        ctx.buff.clear(`${ctx.key}:kinetic`);
      },
    };
  },
  /** 擊殺：回充 1 格 Dash、重置空中跳躍與抓鉤冷卻；Dash 之後 duration 秒武器傷害 +pct%。 */
  'skill.perpetual': (p) => ({
    onKill: (ctx) => {
      ctx.host.refreshMobility?.();
      ctx.notify('skill.perpetual');
    },
    onDash: (ctx) => ctx.buff.set(`${ctx.key}:dash`, [{ stat: 'weaponDamage', mul: 1 + P(p.pct) / 100 }], P(p.duration, 2.5)),
    reset: (ctx) => ctx.buff.clear(`${ctx.key}:dash`),
  }),
  /** 擊殺：以目前護盾 pct% 的傷害釋放電弧震波，並回復 restore 護盾（冷卻 cooldown 秒；護盾為 0 時不觸發）。 */
  'skill.reactor': (p) => {
    let readyAt = Number.NEGATIVE_INFINITY;
    return {
      onKill: (ctx) => {
        if (ctx.time < readyAt) return;
        const s = ctx.host.shield();
        if (!s.alive || !(s.shield > 0)) return;
        // 先設冷卻：震波的擊殺會再進來。
        readyAt = ctx.time + P(p.cooldown, 1.5);
        ctx.host.shockwave(P(p.radius, 6), (s.shield * P(p.pct)) / 100, 'arc');
        ctx.host.restoreShield(P(p.restore));
        ctx.notify('skill.reactor');
      },
    };
  },
};

export const SKILL_WEAPON_PERKS: Readonly<Record<string, PerkFactory>> = {
  /** 換彈後 duration 秒射速 +pct%。 */
  'skill.freshMag': (p) => {
    let until = Number.NEGATIVE_INFINITY;
    return {
      onReload: (ctx) => void (until = ctx.time + P(p.duration, 3)),
      modifyStats: (ctx, s) => {
        if (ctx.time < until) s.fireRateMult *= 1 + P(p.pct) / 100;
      },
    };
  },
  /** 爆頭：退回 1 發並疊 1 層（每層傷害 +pct%，最多 max 層）；打中非弱點或 duration 秒沒爆頭就歸零。 */
  'skill.bulletRain': (p) => {
    const max = Math.max(1, Math.round(P(p.max, 6)));
    let stacks = 0;
    let until = Number.NEGATIVE_INFINITY;
    let critShot = Number.NaN;
    return {
      onCrit: (ctx, info) => {
        if (info.shotId === critShot || (info.kind !== 'hitscan' && info.kind !== 'projectile')) return;
        critShot = info.shotId;
        stacks = ctx.time < until ? Math.min(max, stacks + 1) : 1;
        until = ctx.time + P(p.duration, 4);
        ctx.weapon.refund(1);
      },
      onHit: (_ctx, info) => {
        // 同一發的其他彈丸不歸零（霰彈槍）；爆炸與狀態傷害不算。
        if (info.isCrit || info.shotId === critShot || (info.kind !== 'hitscan' && info.kind !== 'projectile')) return;
        stacks = 0;
      },
      modifyStats: (ctx, s) => {
        if (stacks > 0 && ctx.time < until) s.damageMult *= 1 + (P(p.pct) / 100) * stacks;
      },
    };
  },
  /** 擊殺：在目標處引發武器元素（動能武器為電弧）的爆炸，傷害為致命一擊的 pct%。 */
  'skill.elementBurst': (p) => {
    let readyAt = Number.NEGATIVE_INFINITY;
    return {
      onKill: (ctx, info) => {
        if (ctx.time < readyAt) return;
        readyAt = ctx.time + P(p.cooldown, 0.4);
        ctx.actions.explode(info.point, P(p.radius, 3), Math.max(rawDamage(info), ctx.def.damage.base) * (P(p.pct) / 100), ctx.def.element?.type ?? 'arc');
      },
    };
  },
};

/** 註冊技能的 hook（重複呼叫無害）。 */
export function registerSkillPerks(): void {
  for (const [id, f] of Object.entries(SKILL_GEAR_PERKS)) registerGearPerk(id, f);
  for (const [id, f] of Object.entries(SKILL_WEAPON_PERKS)) if (!hasPerk(id)) registerPerk(id, f);
}

registerSkillPerks();
