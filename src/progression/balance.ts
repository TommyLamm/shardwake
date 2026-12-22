// 等級與技能的平衡表（M5-01）：以實際的武器、敵人、玩家與技能資料計算各等級的擊殺時間與存活時間。純函式，不用亂數與時間。
//
// 模型（假設集中在 BALANCE_MODEL；結果用來比較「有無技能」與「三條樹」，不是實戰預測）：
// - 武器：三種類型各一把原型（突擊步槍、手砲、霰彈槍），依命中率與弱點比例換成平均每發傷害，逐發模擬到目標的所有防禦層歸零。
//   敵人血量與物品傷害共用同一條等級曲線（loot/tables/config.ts），所以以原型值對基礎血量計算；等級本身不加傷害。
// - 目標：哨兵，血量與傷害乘上難度倍率。「連續擊殺」是成群敵人中的平均每個：擊殺觸發的範圍傷害有一部分打到下一個目標。
// - 有觸發條件的技能以使用率計入（例如 Dash 後的傷害、護盾全滿）。
// - 存活：受到固定 DPS，暴露／掩護交替，護盾照回復延遲與速度回復，直到生命歸零；擊殺與破盾的技能照觸發時間與冷卻計入。
import type { EnemyDef } from '@/ai/EnemyDef';
import { difficultyScale, difficultyTier, unitScale } from '@/ai/difficulty';
import { SENTINEL } from '@/ai/enemies/sentinel';
import { PLAYER_HEALTH_CONFIG } from '@/combat/PlayerHealth';
import { timeToKill } from '@/inventory/weaponStats';
import { defaultMovementConfig } from '@/player/MovementConfig';
import { PROGRESSION_CONFIG, type ProgressionConfig } from '@/progression/config';
import { sanitizeRanks, type Ranks } from '@/progression/Progression';
import { SKILL_NODES, SKILL_TREE_IDS, nodePerkParams, type SkillNodeDef, type SkillTreeId } from '@/progression/skills';
import { applySkillStats, weaponModsFrom } from '@/progression/SkillSystem';
import { createPlayerStats, type PlayerStatId, type PlayerStats } from '@/stats/PlayerStats';
import type { StatMod } from '@/stats/StatAggregator';
import { createArchetype } from '@/weapons/archetypes';
import { createWeaponMods } from '@/weapons/Weapon';
import { cloneWeaponDef, type WeaponDef } from '@/weapons/WeaponDef';

export const BALANCE_MODEL = {
  weapons: ['assault_rifle', 'hand_cannon', 'scatter_shotgun'],
  /** 命中率（換成每發平均傷害）、命中中打到弱點的比例。 */
  accuracy: 0.7,
  critFraction: 0.35,
  /** 同時開火的敵人數與其命中率。 */
  attackers: 4,
  enemyAccuracy: 0.5,
  /** 暴露與掩護的時間（s）。 */
  exposed: 4,
  cover: 4,
  /** 平均移動速度（m/s；動能護盾用）。 */
  speed: 12.5,
  /** 使用率：Dash 後、護盾全滿、換彈後、標記、彈雨的平均層數比例。 */
  dashUptime: 0.5,
  fullShieldUptime: 0.4,
  freshUptime: 0.4,
  markUptime: 0.9,
  rainStacks: 0.5,
  /** 範圍傷害打到下一個目標的比例。 */
  splashShare: 0.5,
  /** 兩次擊殺之間移動與瞄準的時間（s；存活模型的擊殺頻率）。 */
  killGap: 1.5,
  survivalCap: 120,
  dt: 1 / 60,
};

export interface BuildResult {
  /** 三把武器平均的單體擊殺時間與連續擊殺時間（s）。 */
  ttk: number;
  chainTtk: number;
  /** 存活時間（s）。 */
  survival: number;
  maxShield: number;
  moveSpeed: number;
}

/** 某個等級的配點：先點滿主樹（資料順序，遵守前置與門檻），其餘依序投入別的樹。 */
export function buildRanks(tree: SkillTreeId | null, level: number, cfg: Readonly<ProgressionConfig> = PROGRESSION_CONFIG, nodes: readonly SkillNodeDef[] = SKILL_NODES): Record<string, number> {
  if (tree === null) return {};
  let points = Math.max(0, level - 1) * cfg.pointsPerLevel;
  const out: Record<string, number> = {};
  for (const id of [tree, ...SKILL_TREE_IDS.filter((x) => x !== tree)]) {
    const want: Record<string, number> = {};
    for (const n of nodes) if (n.tree === id) want[n.id] = n.maxRank;
    const { ranks } = sanitizeRanks(want, points, nodes);
    for (const [k, v] of Object.entries(ranks)) {
      out[k] = v;
      points -= v;
    }
  }
  return out;
}

export type Perks = (id: string) => Record<string, number> | null;

export function perkLookup(ranks: Ranks, nodes: readonly SkillNodeDef[]): Perks {
  const map = new Map<string, Record<string, number>>();
  for (const n of nodes) if (n.perk && (ranks[n.id] ?? 0) > 0) map.set(n.perk.id, nodePerkParams(n, ranks[n.id]!));
  return (id) => map.get(id) ?? null;
}

/** 套用技能後的武器（平均每發傷害、彈匣、換彈、射速）。 */
export function effectiveWeapon(base: Readonly<WeaponDef>, stats: PlayerStats, perks: Perks): WeaponDef {
  const m = BALANCE_MODEL;
  const mods = createWeaponMods();
  weaponModsFrom(stats, base.archetype, mods);
  const d = cloneWeaponDef(base);
  const pct = (id: string, uptime: number): number => 1 + ((perks(id)?.pct ?? 0) / 100) * uptime;
  const rain = perks('skill.bulletRain');
  const cond = pct('skill.perpetual', m.dashUptime) * pct('shield.fullPower', m.fullShieldUptime) * pct('affix.mark', m.markUptime) * (rain ? 1 + (rain.pct! / 100) * rain.max! * m.rainStacks : 1);
  const crit = 1 + m.critFraction * (d.damage.critMult * mods.crit - 1);
  d.damage.base *= m.accuracy * crit * mods.damage * stats.get('weaponDamage') * cond;
  d.fire.rpm *= pct('skill.freshMag', m.freshUptime);
  if (d.ammo.type === 'mag') {
    // 爆頭退回彈藥、擊殺補彈：等於彈匣變大。
    const refund = rain ? 1 / (1 - m.accuracy * m.critFraction) : 1;
    const refill = 1 + (perks('affix.killRefill')?.pct ?? 0) / 100;
    d.ammo.mag = Math.ceil(Math.ceil(d.ammo.mag * mods.mag - 1e-9) * refund * refill);
    d.ammo.reloadTactical *= mods.reloadTime;
    d.ammo.reloadEmpty *= mods.reloadTime;
    if (d.ammo.reloadPerShell !== undefined) d.ammo.reloadPerShell *= mods.reloadTime;
  }
  return d;
}

/** 敵人的持續 DPS（各攻擊獨立循環）。 */
export function enemyDps(def: Readonly<EnemyDef>): number {
  return def.attacks.reduce((s, a) => s + (a.damage * a.burst) / Math.max(0.1, a.cooldown + (a.burst - 1) * a.burstInterval), 0);
}

function survivalTime(stats: PlayerStats, perks: Perks, dps: number, killEvery: number): number {
  const m = BALANCE_MODEL;
  const max = stats.get('maxShield');
  let rate = stats.get('shieldRegenRate');
  let delay = stats.get('shieldRegenDelay');
  const kinetic = perks('skill.kineticShield');
  if (kinetic) {
    const k = Math.max(0, Math.min(1, (m.speed - kinetic.from!) / (kinetic.to! - kinetic.from!)));
    rate *= 1 + (kinetic.rate! / 100) * k;
    delay *= 1 - (kinetic.delay! / 100) * k;
  }
  const onKill = (perks('shield.killRestore')?.amount ?? 0) + (perks('skill.reactor')?.restore ?? 0);
  const wind = perks('shield.secondWind');
  let shield = max;
  let health = PLAYER_HEALTH_CONFIG.maxHealth;
  let sinceHit = 0;
  let nextKill = killEvery;
  let windAt = 0;
  for (let t = 0; t < m.survivalCap; t += m.dt) {
    const exposed = t % (m.exposed + m.cover) < m.exposed;
    if (exposed) {
      sinceHit = 0;
      const dmg = dps * m.dt;
      const had = shield > 0;
      const absorbed = Math.min(shield, dmg);
      shield -= absorbed;
      health -= dmg - absorbed;
      if (had && shield <= 0 && wind && t >= windAt) {
        shield = (max * wind.pct!) / 100;
        windAt = t + wind.cooldown!;
      }
      if (health <= 0) return t;
      if (t >= nextKill) {
        nextKill += killEvery;
        shield = Math.min(max, shield + onKill);
      }
    } else {
      sinceHit += m.dt;
      if (sinceHit >= delay) shield = Math.min(max, shield + rate * m.dt);
    }
  }
  return m.survivalCap;
}

/** 裝備的影響（M5-08 平衡總表；省略時只看技能，與 M5-01 的表相同）。 */
export interface BuildGear {
  /** 模組的玩家數值修正與事件效果（moduleEffects）。 */
  mods?: readonly StatMod<PlayerStatId>[];
  perks?: readonly { id: string; params: Record<string, number> }[];
  /** 武器傷害倍率（物品等級的 levelScale）。 */
  weaponScale?: number;
  /** 敵人傷害的額外倍率（深潛）。 */
  damage?: number;
}

/** 一份配點在某個難度下的結果。 */
export function evaluateBuild(ranks: Ranks, difficulty = 0, nodes: readonly SkillNodeDef[] = SKILL_NODES, gear: Readonly<BuildGear> = {}): BuildResult {
  const m = BALANCE_MODEL;
  const stats = createPlayerStats({ movement: defaultMovementConfig(), health: PLAYER_HEALTH_CONFIG });
  applySkillStats(stats, nodes, (id) => ranks[id] ?? 0);
  if (gear.mods) stats.setSource('balance:gear', 'gear', gear.mods);
  const skillPerks = perkLookup(ranks, nodes);
  const perks: Perks = (id) => skillPerks(id) ?? gear.perks?.find((p) => p.id === id)?.params ?? null;
  const scale = difficultyScale(difficulty, undefined, unitScale());
  const pools = { shield: SENTINEL.defense.shield * scale.health, armor: SENTINEL.defense.armor * scale.health, hull: SENTINEL.defense.hull * scale.health };
  const maxShield = stats.get('maxShield');
  let ttk = 0;
  let chain = 0;
  for (const id of m.weapons) {
    const def = effectiveWeapon(createArchetype(id)!, stats, perks);
    def.damage.base *= gear.weaponScale ?? 1;
    const shot = def.damage.base * Math.max(1, def.fire.pellets);
    const single = timeToKill(def, { id: 'sentinel', name: '', ...pools }, { cap: 600 });
    const burst = perks('skill.elementBurst');
    const reactor = perks('skill.reactor');
    let splash = m.splashShare * ((burst ? (shot * burst.pct!) / 100 : 0) + (reactor ? (maxShield * m.fullShieldUptime * reactor.pct!) / 100 : 0));
    const left = { ...pools };
    for (const k of ['shield', 'armor', 'hull'] as const) {
      const take = Math.min(left[k], splash);
      left[k] -= take;
      splash -= take;
    }
    ttk += single / m.weapons.length;
    chain += timeToKill(def, { id: 'sentinel', name: '', ...left }, { cap: 600 }) / m.weapons.length;
  }
  const dps = enemyDps(SENTINEL) * scale.damage * (gear.damage ?? 1) * m.attackers * m.enemyAccuracy;
  return { ttk, chainTtk: chain, survival: survivalTime(stats, perks, dps, chain + m.killGap), maxShield, moveSpeed: stats.get('moveSpeed') };
}

export interface BalanceRow {
  level: number;
  difficulty: number;
  none: BuildResult;
  swift: BuildResult;
  guns: BuildResult;
  tech: BuildResult;
}

export function balanceTable(levels: readonly number[] = [1, 5, 10, 15, 20, 25, 30], difficulties: readonly number[] = [0, 3]): BalanceRow[] {
  const rows: BalanceRow[] = [];
  for (const difficulty of difficulties) {
    for (const level of levels) {
      const at = (tree: SkillTreeId | null): BuildResult => evaluateBuild(buildRanks(tree, level), difficulty);
      rows.push({ level, difficulty, none: at(null), swift: at('swift'), guns: at('guns'), tech: at('tech') });
    }
  }
  return rows;
}

/** Markdown 表（docs/plans/M5-01；測試確認文件與程式一致）。 */
export function balanceMarkdown(rows: readonly BalanceRow[] = balanceTable()): string {
  const cell = (r: BuildResult): string => `${r.ttk.toFixed(2)}／${r.chainTtk.toFixed(2)}／${r.survival.toFixed(1)}`;
  return [
    '| 難度 | 等級 | 技能點 | 不配點 | 疾行 | 槍械 | 科技 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map((r) => `| ${difficultyTier(r.difficulty)?.name} | ${r.level} | ${(r.level - 1) * PROGRESSION_CONFIG.pointsPerLevel} | ${cell(r.none)} | ${cell(r.swift)} | ${cell(r.guns)} | ${cell(r.tech)} |`),
  ].join('\n');
}
