// 平衡總表（M5-08）：從實際的設定、物品生成器與任務生成器算出 docs/balance.md 的全部內容。
// 只給測試與文件使用（遊戲本身不匯入，不會進成品）。純函式：固定種子、不用時間，重跑結果相同。
// 更新文件：npx vitest run tests/balance-report.test.ts -u
//
// 公式一律沿用既有的估算（不另做一套）：
//   武器 DPS 與擊殺時間 = inventory/weaponStats.ts；技能與存活 = progression/balance.ts；Boss 時間 = boss/balance.ts；
//   難度、深潛、收入與製作費用 = endgame/balance.ts。這裡只補上取樣、詞綴的觸發率假設（AFFIX_MODEL）與彙整。
import type { EnemyDef } from '@/ai/EnemyDef';
import { ENEMY_DIFFICULTY } from '@/ai/difficulty';
import { ENEMY_ROSTER, enemyDefById } from '@/ai/enemies/roster';
import { SENTINEL } from '@/ai/enemies/sentinel';
import { BULWARK } from '@/ai/enemies/bulwark';
import type { BossDef } from '@/boss/BossDef';
import { estimateBossClearTime } from '@/boss/balance';
import { BIOME_BOSSES } from '@/boss/bosses';
import { STATUS_CONFIG } from '@/combat/StatusEffects';
import { layerMultiplier, type DefenseLayer } from '@/combat/DamagePipeline';
import { TARGET_CONFIG } from '@/combat/targets/TargetConfig';
import { planEncounter } from '@/encounters/budget';
import { craftMarkdown, delveMarkdown, difficultyMarkdown, dropValue, ENDGAME_MODEL, incomeRow, sampleCost, type MissionCounts } from '@/endgame/balance';
import { ENDGAME_CONFIG } from '@/endgame/config';
import { delveShards, layerCurve } from '@/endgame/Delve';
import { ELITE_CONFIG } from '@/elites/EliteAffixes';
import { generateModule, moduleAffixText, moduleEffects } from '@/gear/ModuleGenerator';
import { MODULE_AFFIXES, MODULE_CONFIG } from '@/gear/ModuleTables';
import { GRENADE_TYPES } from '@/grenades/GrenadeConfig';
import { buyPrice, sellPrice } from '@/hub/Vendor';
import { salvageShards } from '@/inventory/InventoryConfig';
import { estimateWeapon, timeToKill, type WeaponEstimate } from '@/inventory/weaponStats';
import { AFFIXES, affixText, type AffixDef } from '@/loot/affixes';
import { affixAllowed } from '@/loot/affixes/roll';
import { BACKPACK_CONFIG } from '@/loot/Backpack';
import { CHEST_CONFIG } from '@/loot/Chests';
import { generate, toWeaponDef } from '@/loot/WeaponGenerator';
import { LOOT_CONFIG, clampLevel, levelScale } from '@/loot/tables/config';
import { MANUFACTURERS, MANUFACTURER_IDS, type ManufacturerId } from '@/loot/tables/manufacturers';
import { RARITIES, RARITY_IDS, type RarityId } from '@/loot/tables/rarity';
import { UNIQUES } from '@/loot/tables/uniques';
import { ARCHETYPE_IDS, WEAPON_TYPES, type ArchetypeId } from '@/loot/tables/weaponTypes';
import { estimateReward } from '@/missions/flow/rewards';
import { generateMission } from '@/missions/generator';
import { OVERDRIVE_TYPES } from '@/overdrive/OverdriveConfig';
import { BALANCE_MODEL, buildRanks, effectiveWeapon, enemyDps, evaluateBuild, perkLookup } from '@/progression/balance';
import { PROGRESSION_CONFIG, respecCost, xpForLevel } from '@/progression/config';
import { SKILL_NODES, nodePerkParams, skillNode } from '@/progression/skills';
import { applySkillStats } from '@/progression/SkillSystem';
import { createPlayerStats } from '@/stats/PlayerStats';
import { defaultMovementConfig } from '@/player/MovementConfig';
import { PLAYER_HEALTH_CONFIG } from '@/combat/PlayerHealth';
import { cloneWeaponDef, type WeaponDef } from '@/weapons/WeaponDef';
import { BIOME_IDS } from '@/world/rooms/biomes';

/** 詞綴觸發率的假設（其餘沿用 BALANCE_MODEL 的使用率）。 */
export const AFFIX_MODEL = {
  /** 每個組合取樣的武器數。 */
  samples: 12,
  /** 任務取樣：每個生態區的種子數。 */
  missionSeeds: 6,
  /** 在空中、脫鉤後、速度 ≥ 12 m/s 的時間比例。 */
  airborne: 0.3,
  afterGrapple: 0.15,
  fast: 0.5,
  /** 估算詞綴時的物品等級與難度索引（難度 4、上限 20 級裝備）。 */
  level: 20,
  difficulty: 3,
};

const RARE_LEVELS = [1, 10, 20, 30] as const;
const COMMON_RARITIES = RARITY_IDS.filter((r) => r !== 'prototype');
const KEY_TIERS = [0, 3, 6, 9] as const;
/** 掉率沒有原型武器時的通用三層。 */
const LAYERS: readonly DefenseLayer[] = ['shield', 'armor', 'hull'];

const table = (head: readonly string[], rows: readonly (readonly (string | number)[])[]): string =>
  [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
const f0 = (v: number): string => (Number.isFinite(v) ? String(Math.round(v)) : '∞');
const f1 = (v: number): string => (Number.isFinite(v) ? v.toFixed(1) : '∞');
const f2 = (v: number): string => (Number.isFinite(v) ? v.toFixed(2) : '∞');
const pct = (v: number): string => `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v * 100))}%`;

export function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const n = s.length;
  return n === 0 ? 0 : n % 2 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2;
}
const mean = (v: readonly number[]): number => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);

/** 難度索引 → 同級裝備的物品等級。 */
export const onLevel = (index: number): number => clampLevel(ENDGAME_MODEL.baseLevel + ENEMY_DIFFICULTY.tiers[index]!.levelBonus);
/** 物品等級相對於參考裝備（等級 10）的傷害倍率。 */
const powerOf = (level: number): number => levelScale(level) / levelScale(ENDGAME_MODEL.baseLevel);

// ── 任務取樣 ──

export interface MissionSample extends MissionCounts {
  /** 平均一個敵人的各層血量（不含難度倍率；精英已乘精英血量）。 */
  layers: Record<DefenseLayer, number>;
}

let missionCache: MissionSample[] | null = null;

/** 每個難度一場任務的平均擊毀數、精英數、寶箱擲骰次數與敵人組成（全部生態區 × 固定種子）。 */
export function missionSamples(): MissionSample[] {
  if (missionCache) return missionCache;
  const out = ENEMY_DIFFICULTY.tiers.map((): MissionSample => ({ kills: 0, elites: 0, chests: 0, layers: { shield: 0, armor: 0, hull: 0 } }));
  let missions = 0;
  for (const biome of BIOME_IDS) {
    for (let s = 1; s <= AFFIX_MODEL.missionSeeds; s++) {
      const m = generateMission(s * 1009, { biome, difficulty: 0 });
      missions++;
      const rolls = m.content.chests.reduce((a, c) => a + c.rolls, 0);
      out.forEach((row, d) => {
        row.chests += rolls;
        for (const e of m.content.encounters) {
          for (const w of planEncounter(e.def, d, e.seed).waves) {
            for (const spawn of w.spawns) {
              const def = enemyDefById(spawn.defId);
              if (!def) continue;
              const mult = spawn.elite ? ELITE_CONFIG.healthMult : 1;
              row.kills++;
              if (spawn.elite) row.elites++;
              for (const l of LAYERS) row.layers[l] += def.defense[l] * mult;
            }
          }
        }
      });
    }
  }
  for (const row of out) {
    for (const l of LAYERS) row.layers[l] /= Math.max(1, row.kills);
    row.kills /= missions;
    row.elites /= missions;
    row.chests /= missions;
  }
  return (missionCache = out);
}

// ── 武器 ──

export interface WeaponSample {
  def: WeaponDef;
  est: WeaponEstimate;
}

const weaponCache = new Map<string, WeaponSample[]>();

/** 固定種子的武器樣本（詞綴照正常機率抽取）。 */
export function weaponSamples(archetype: ArchetypeId, manufacturer: ManufacturerId, rarity: RarityId, level: number): WeaponSample[] {
  const key = `${archetype}:${manufacturer}:${rarity}:${level}`;
  let list = weaponCache.get(key);
  if (!list) {
    list = Array.from({ length: AFFIX_MODEL.samples }, (_, i) => {
      const def = toWeaponDef(generate({ level, seed: i * 7919 + 13, rarity, archetype, manufacturer }));
      return { def, est: estimateWeapon(def, { targets: [] }) };
    });
    weaponCache.set(key, list);
  }
  return list;
}

const classSamples = (a: ArchetypeId, r: RarityId, lv: number): WeaponSample[] => MANUFACTURER_IDS.flatMap((m) => weaponSamples(a, m, r, lv));
const sustained = (list: readonly WeaponSample[]): number => median(list.map((s) => s.est.sustainedDps));

export interface WeaponOutlier {
  archetype: ArchetypeId;
  manufacturer: ManufacturerId;
  rarity: RarityId;
  level: number;
  /** 組合中位數（或單把）÷ 同類（同原型、稀有度、等級）中位數。 */
  ratio: number;
}

/** 偏離同類中位數最多的組合（中位數）與單把武器，由大到小。 */
export function weaponOutliers(): { combos: WeaponOutlier[]; rolls: WeaponOutlier[] } {
  const combos: WeaponOutlier[] = [];
  const rolls: WeaponOutlier[] = [];
  for (const rarity of COMMON_RARITIES) {
    for (const level of RARE_LEVELS) {
      for (const archetype of ARCHETYPE_IDS) {
        const mid = sustained(classSamples(archetype, rarity, level));
        for (const manufacturer of MANUFACTURER_IDS) {
          const list = weaponSamples(archetype, manufacturer, rarity, level);
          combos.push({ archetype, manufacturer, rarity, level, ratio: sustained(list) / mid });
          for (const s of list) rolls.push({ archetype, manufacturer, rarity, level, ratio: s.est.sustainedDps / mid });
        }
      }
    }
  }
  const by = (a: WeaponOutlier, b: WeaponOutlier): number => b.ratio - a.ratio;
  return { combos: combos.sort(by), rolls: rolls.sort(by) };
}

const outlierName = (o: WeaponOutlier): string => `${MANUFACTURERS[o.manufacturer].name} ${WEAPON_TYPES[o.archetype].name}（${RARITIES[o.rarity].name} Lv ${o.level}）`;

function pools(def: Readonly<EnemyDef>, mult: number): { shield: number; armor: number; hull: number } {
  return { shield: def.defense.shield * mult, armor: def.defense.armor * mult, hull: def.defense.hull * mult };
}

function weaponSection(): string {
  const byLevel = table(
    ['類型', ...RARE_LEVELS.map((l) => `Lv ${l}`)],
    ARCHETYPE_IDS.map((a) => [
      WEAPON_TYPES[a].name,
      ...RARE_LEVELS.map((l) => {
        const list = classSamples(a, 'rare', l);
        return `${f0(sustained(list))}／${f0(median(list.map((s) => s.est.burstDps)))}`;
      }),
    ]),
  );
  const byMaker = table(
    ['類型', '廠商', ...COMMON_RARITIES.map((r) => RARITIES[r].name)],
    ARCHETYPE_IDS.flatMap((a) => MANUFACTURER_IDS.map((m) => [WEAPON_TYPES[a].name, MANUFACTURERS[m].name, ...COMMON_RARITIES.map((r) => f0(sustained(weaponSamples(a, m, r, 10))))])),
  );
  const all = (r: RarityId, l: number): number => median(ARCHETYPE_IDS.flatMap((a) => classSamples(a, r, l).map((s) => s.est.sustainedDps)));
  const byRarity = table(
    ['稀有度', ...RARE_LEVELS.map((l) => `Lv ${l}`), 'Lv 30 ÷ Lv 1'],
    COMMON_RARITIES.map((r) => [RARITIES[r].name, ...RARE_LEVELS.map((l) => f0(all(r, l))), `×${f2(all(r, 30) / all(r, 1))}`]),
  );
  const ttk = table(
    ['類型', ...KEY_TIERS.map((d) => `難度 ${d + 1}（Lv ${onLevel(d)}）`)],
    ARCHETYPE_IDS.map((a) => [
      WEAPON_TYPES[a].name,
      ...KEY_TIERS.map((d) => {
        const list = classSamples(a, 'rare', onLevel(d));
        const t = (e: EnemyDef): number => median(list.map((s) => timeToKill(s.def, { id: e.id, name: '', ...pools(e, ENEMY_DIFFICULTY.tiers[d]!.health) }, { cap: 600 })));
        return `${f2(t(SENTINEL))}／${f2(t(BULWARK))}`;
      }),
    ]),
  );
  const uniques = table(
    ['原型武器（Lv 30）', '類型', '持續／爆發 DPS', '同類傳說中位數', '比例（不含專屬效果）'],
    Object.values(UNIQUES).map((u) => {
      const est = Array.from({ length: AFFIX_MODEL.samples }, (_, i) => estimateWeapon(toWeaponDef(generate({ level: 30, seed: i * 7919 + 13, uniqueId: u.id })), { targets: [] }));
      const dps = median(est.map((e) => e.sustainedDps));
      const mid = sustained(classSamples(u.archetype, 'legendary', 30));
      return [u.name, WEAPON_TYPES[u.archetype].name, `${f0(dps)}／${f0(median(est.map((e) => e.burstDps)))}`, f0(mid), `×${f2(dps / mid)}`];
    }),
  );
  const o = weaponOutliers();
  // 同一個類型 × 廠商在各稀有度與等級的比例幾乎相同，只列最極端的一筆。
  const uniq = (list: readonly WeaponOutlier[]): WeaponOutlier[] => {
    const seen = new Set<string>();
    return list.filter((x) => {
      const k = `${x.archetype}:${x.manufacturer}`;
      return seen.has(k) ? false : (seen.add(k), true);
    });
  };
  const top = (list: readonly WeaponOutlier[]): (string | number)[][] => [...uniq(list).slice(0, 5), ...uniq([...list].reverse()).slice(0, 5).reverse()].map((x) => [outlierName(x), `×${f2(x.ratio)}`]);
  const over = o.combos.filter((x) => x.ratio > 2).length;
  const overRoll = o.rolls.filter((x) => x.ratio > 2).length;
  const mids = ARCHETYPE_IDS.map((a) => ({ a, v: sustained(classSamples(a, 'rare', 10)) }));
  const mid = median(mids.map((m) => m.v));
  const best = mids.reduce((x, y) => (y.v > x.v ? y : x));
  const worst = mids.reduce((x, y) => (y.v < x.v ? y : x));
  return [
    '## 1. 武器',
    '',
    `每個組合用 ${AFFIX_MODEL.samples} 個固定種子生成（詞綴照正常機率抽取），取中位數。DPS 是全部命中、不爆頭的值；持續 DPS 含換彈或散熱。觸發型詞綴（爆裂彈、標記等）不計入這一節，見第 2 節。`,
    '',
    '### 1.1 類型與等級（稀有；持續／爆發 DPS）',
    '',
    byLevel,
    '',
    '### 1.2 稀有度與等級（全部類型與廠商的持續 DPS 中位數）',
    '',
    byRarity,
    '',
    '### 1.3 類型 × 廠商 × 稀有度（Lv 10 持續 DPS；其他等級依 1.2 的比例）',
    '',
    byMaker,
    '',
    '### 1.4 擊殺時間（同級稀有裝備，全部命中、不爆頭；哨兵／堡壘，秒；0.00 = 一發擊毀）',
    '',
    ttk,
    '',
    '### 1.5 原型武器',
    '',
    uniques,
    '',
    '### 1.6 離群組合',
    '',
    `同類 = 同類型、稀有度與等級。共 ${o.combos.length} 個組合、${o.rolls.length} 把樣本；組合中位數超過同類 2 倍的有 **${over}** 個，單把超過 2 倍的有 **${overRoll}** 把。`,
    `類型之間（Lv 10 稀有）：最高 ${WEAPON_TYPES[best.a].name} ×${f2(best.v / mid)}，最低 ${WEAPON_TYPES[worst.a].name} ×${f2(worst.v / mid)}（相對於各類型的中位數 ${f0(mid)}）。`,
    '',
    '組合中位數的最高與最低 5 個：',
    '',
    table(['組合', '相對同類'], top(o.combos)),
    '',
    '單把的最高與最低 5 個：',
    '',
    table(['武器', '相對同類'], top(o.rolls)),
  ].join('\n');
}

// ── 詞綴 ──

/** 對一份敵人組成的平均 DPS（各層依血量加權；armorShred 加在裝甲倍率上）。 */
function mixDps(est: Readonly<WeaponEstimate>, mix: Readonly<Record<DefenseLayer, number>>, shred = 0): number {
  let time = 0;
  let total = 0;
  for (const l of LAYERS) {
    const base = est.layerDps[l] + (l === 'armor' ? est.sustainedDps * shred : 0);
    total += mix[l];
    time += mix[l] / Math.max(1e-6, base);
  }
  return total / time;
}

function scaleMag(def: WeaponDef, m: number): void {
  if (def.ammo.type === 'heat') def.ammo.heatPerShot /= m;
  else def.ammo.mag *= m;
}

const critFactor = (def: Readonly<WeaponDef>, bonus = 0, fraction = BALANCE_MODEL.critFraction): number => 1 + fraction * (def.damage.critMult * (1 + bonus) - 1);

/** 一個詞綴在某把武器上的期望 DPS 增益（0.1 = +10%）；null = 沒有直接的輸出效果（操控、控場、生存）。 */
export function affixGain(id: string, archetype: ArchetypeId): number | null {
  const a = AFFIXES[id]!;
  const m = BALANCE_MODEL;
  const x = AFFIX_MODEL;
  const tier = ENEMY_DIFFICULTY.tiers[x.difficulty]!;
  const sample = missionSamples()[x.difficulty]!;
  const mix = sample.layers;
  const enemyHp = (mix.shield + mix.armor + mix.hull) * tier.health;
  const item = generate({ level: x.level, seed: 7, rarity: 'common', archetype, manufacturer: 'cyros' });
  item.affixes = [];
  const base = toWeaponDef(item);
  item.affixes = [{ kind: a.category === 'legendary' ? 'legendary' : 'normal', id, roll: 0.5, tier: a.category === 'legendary' ? 3 : 2 }];
  const def = toWeaponDef(item);
  const opts = { targets: [] };
  const e0 = estimateWeapon(base, opts);
  const d0 = mixDps(e0, mix) * critFactor(base);
  const p = def.perks[0]?.params ?? {};
  /** 只改武器數值後的增益。 */
  const vary = (change: (d: WeaponDef) => void, extra = 1): number => {
    const d = cloneWeaponDef(base);
    change(d);
    return (mixDps(estimateWeapon(d, opts), mix) * critFactor(d) * extra) / d0 - 1;
  };
  const splash = (share: number): number => share * (1 + m.splashShare);

  if (a.effect.kind === 'element') {
    const el = def.element!;
    const e1 = estimateWeapon(def, opts);
    // 每發（全部彈丸）的觸發次數與每次的基準傷害（每顆彈丸）。
    const procs = (e1.sustainedDps / e1.perShot) * def.fire.pellets * el.chance;
    const raw = e1.perShot / def.fire.pellets;
    const total = mix.shield + mix.armor + mix.hull;
    const avgMult = LAYERS.reduce((s, l) => s + (mix[l] / total) * layerMultiplier(el.type, l), 0);
    let dot = 0;
    let shred = 0;
    if (el.type === 'thermal' || el.type === 'corrosive') {
      const c = el.type === 'thermal' ? STATUS_CONFIG.burn : STATUS_CONFIG.corrode;
      const stacks = Math.min(procs * c.duration, c.maxStacks);
      dot = (stacks / c.duration) * raw * c.ratio * el.potency * avgMult;
      if (el.type === 'corrosive') shred = stacks * STATUS_CONFIG.corrode.shredPerStack;
    } else if (el.type === 'arc') dot = procs * raw * STATUS_CONFIG.arc.ratio * el.potency * STATUS_CONFIG.arc.jumps * m.splashShare * avgMult;
    return (mixDps(e1, mix, shred) * critFactor(def) + dot) / d0 - 1;
  }
  if (a.effect.kind === 'mods') {
    const g = (mixDps(estimateWeapon(def, opts), mix) * critFactor(def)) / d0 - 1;
    return Math.abs(g) < 1e-9 ? null : g;
  }
  switch (id) {
    case 'behavior.explosive':
      return splash(p.pct! / 100 / p.every!);
    case 'behavior.ricochet':
      return ((1 - m.accuracy) / m.accuracy) * (p.chance! / 100) * (p.pct! / 100);
    case 'behavior.overdrive': {
      const t = e0.magTime;
      const ramp = p.ramp!;
      return vary((d) => void (d.fire.rpm *= 1 + (p.max! / 100) * (t <= ramp ? t / (2 * ramp) : 1 - ramp / (2 * t))));
    }
    case 'behavior.freeAmmo':
      return vary((d) => scaleMag(d, 1 / (1 - p.chance! / 100)));
    case 'behavior.killRefill':
    case 'mobility.slideReload':
      return vary((d) => scaleMag(d, 1 + p.pct! / 100));
    case 'behavior.mark':
      return (p.pct! / 100) * m.markUptime;
    case 'mobility.kinetic':
      return (p.max! / 100) * Math.max(0, Math.min(1, (m.speed - p.from!) / (p.to! - p.from!)));
    case 'mobility.aerial':
      return (p.damage! / 100) * x.airborne;
    case 'mobility.dashCharge':
      return vary((d) => void (d.fire.rpm *= 1 + (p.pct! / 100) * m.dashUptime));
    case 'mobility.grapple':
      return (critFactor(base, p.pct! / 100) / critFactor(base) - 1) * x.afterGrapple;
    case 'legendary.chainReaction':
      return (m.splashShare * Math.min(enemyHp, e0.perShot * (p.pct! / 100))) / enemyHp;
    case 'legendary.momentum':
      return x.fast * ((e0.burstDps * (1 + p.rate! / 100)) / e0.sustainedDps - 1);
    case 'legendary.phantomStep':
      return (critFactor(base, 0, 1) / critFactor(base) - 1) * m.dashUptime;
    case 'legendary.overcharge':
      return p.pct! / 100 * m.splashShare;
    case 'legendary.gravityWell':
      return splash(p.pct! / 100) * x.airborne;
    default:
      return null;
  }
}

export interface AffixRow {
  affix: AffixDef;
  /** 適用類型的平均、最高增益與最高的類型；null = 沒有直接輸出。 */
  mean: number | null;
  best: number;
  bestType: ArchetypeId | null;
}

export function affixRows(): AffixRow[] {
  return Object.values(AFFIXES)
    .filter((a) => a.category !== 'unique')
    .map((affix) => {
      const gains = ARCHETYPE_IDS.filter((t) => affixAllowed(affix, t, WEAPON_TYPES[t])).map((t) => ({ t, g: affixGain(affix.id, t) }));
      const known = gains.filter((x): x is { t: ArchetypeId; g: number } => x.g !== null);
      if (known.length === 0) return { affix, mean: null, best: 0, bestType: null };
      const best = known.reduce((x, y) => (y.g > x.g ? y : x));
      return { affix, mean: mean(known.map((x) => x.g)), best: best.g, bestType: best.t };
    });
}

export interface StackRow {
  archetype: ArchetypeId;
  /** 持續 DPS（含爆頭比例）：一般傳說、加槍械樹、再加慣性引擎全程觸發、再加標記與動能滿檔、再加超頻。 */
  steps: number[];
}

/** 極端疊加：同一把傳說武器逐項加上會互乘的效果。 */
export function stackRows(level = 30): StackRow[] {
  const ranks = buildRanks('guns', PROGRESSION_CONFIG.maxLevel);
  const stats = createPlayerStats({ movement: defaultMovementConfig(), health: PLAYER_HEALTH_CONFIG });
  applySkillStats(stats, SKILL_NODES, (id) => ranks[id] ?? 0);
  const perks = perkLookup(ranks, SKILL_NODES);
  const maxOf = (id: string, i: number): number => AFFIXES[id]!.values[i]!.tiers[2][1] / 100;
  const over = OVERDRIVE_TYPES.overclock!.rate!.bonus;
  return ARCHETYPE_IDS.map((archetype) => {
    const item = generate({ level, seed: 7, rarity: 'legendary', archetype, manufacturer: 'cyros' });
    item.affixes = [{ kind: 'normal', id: 'stat.damage', roll: 1, tier: 3 }];
    const def = toWeaponDef(item);
    // effectiveWeapon 已把命中率與爆頭折算進傷害；除掉命中率，與其他欄同一個基準。
    const skilled = effectiveWeapon(def, stats, perks);
    skilled.damage.base /= BALANCE_MODEL.accuracy;
    const opts = { targets: [] };
    const plain = estimateWeapon(def, opts).sustainedDps * critFactor(def);
    const s = estimateWeapon(skilled, opts);
    const fast = s.burstDps * (1 + maxOf('legendary.momentum', 1));
    const mult = (1 + maxOf('behavior.mark', 1)) * (1 + maxOf('mobility.kinetic', 2));
    return { archetype, steps: [plain, s.sustainedDps, fast, fast * mult, fast * mult * (1 + over)] };
  });
}

function affixSection(): string {
  const x = AFFIX_MODEL;
  const m = BALANCE_MODEL;
  const rows = affixRows();
  const sorted = [...rows].sort((a, b) => (b.mean ?? -1) - (a.mean ?? -1));
  const affixes = table(
    ['詞綴', '說明（T2／傳說的中間值，突擊步槍）', '平均增益', '最高'],
    sorted.map((r) => [
      r.affix.name,
      affixText({ kind: 'normal', id: r.affix.id, roll: 0.5, tier: r.affix.category === 'legendary' ? 3 : 2 }, 'assaultRifle'),
      r.mean === null ? '—' : pct(r.mean),
      r.bestType === null ? '操控、控場或生存' : `${pct(r.best)}（${WEAPON_TYPES[r.bestType].name}）`,
    ]),
  );
  const stacks = table(
    ['類型（傳說 Lv 30）', '單把＋T3 傷害', '＋槍械樹滿級', '＋慣性引擎全程', '＋標記與動能滿檔', '＋超頻期間', '最後 ÷ 最初'],
    stackRows().map((r) => [WEAPON_TYPES[r.archetype].name, ...r.steps.map(f0), `×${f1(r.steps.at(-1)! / r.steps[0]!)}`]),
  );
  return [
    '## 2. 詞綴、模組與疊加',
    '',
    '### 2.1 武器詞綴的期望增益',
    '',
    `Lv ${x.level}、難度 ${x.difficulty + 1} 的實際敵人組成。使用率假設：爆頭比例 ${m.critFraction}、命中率 ${m.accuracy}、標記 ${m.markUptime}、Dash 後 ${m.dashUptime}、範圍傷害打到下一個目標 ${m.splashShare}、平均速度 ${m.speed} m/s、空中 ${x.airborne}、脫鉤後 ${x.afterGrapple}、速度 ≥ 12 m/s ${x.fast}。元素的持續傷害以活得夠久的目標計（對小型敵人偏高）。`,
    '',
    affixes,
    '',
    '### 2.2 極端疊加（含爆頭比例的 DPS）',
    '',
    '「全程」與「滿檔」是上限，不是平均；超頻只在生效的 8 秒內。技能沿用 M5-01 的使用率。',
    '',
    stacks,
    '',
    '### 2.3 護盾模組與存活時間',
    '',
    '沿用 M5-01 的交火模型（4 個步兵、暴露與掩護交替；秒）。模組等級 = 該難度的同級裝備；說明文字的數字是 T2 的中間值，Lv 25 以上改用 T3。120.0 是模擬上限。',
    '',
    shieldTable(),
    '',
    '### 2.4 手雷與固定傷害技能（一次命中占一個哨兵血量的比例）',
    '',
    burstTable(),
  ].join('\n');
}

/** 護盾模組（中間擲骰、不含詞綴或指定一個 T3 詞綴）的存活時間。 */
export function shieldSurvival(index: number, tree: 'tech' | null, affix: string | null | undefined, damage = 1): number {
  const level = onLevel(index);
  const ranks = tree ? buildRanks(tree, PROGRESSION_CONFIG.maxLevel) : {};
  const gear = { weaponScale: levelScale(level), damage };
  if (affix === undefined) return evaluateBuild(ranks, index, SKILL_NODES, gear).survival;
  const item = generateModule({ level, seed: 7, rarity: 'rare', slot: 'shield' });
  for (const k of Object.keys(item.rolls)) item.rolls[k] = 0.65;
  item.affixes = affix ? [{ kind: MODULE_AFFIXES[affix]!.kind, id: affix, roll: 0.5, tier: level >= 25 ? 3 : 2 }] : [];
  const fx = moduleEffects(item);
  return evaluateBuild(ranks, index, SKILL_NODES, { ...gear, mods: fx.mods, perks: fx.perks }).survival;
}

/** 存活模型有計入的護盾事件效果（progression/balance.ts）。 */
const MODELLED_PERKS: readonly string[] = ['shield.killRestore', 'shield.secondWind'];

function shieldTable(): string {
  const rows: [string, string | null | undefined][] = [
    ['沒有護盾模組', undefined],
    ['稀有護盾模組（擲骰 0.65、無詞綴）', null],
    ...Object.values(MODULE_AFFIXES)
      .filter((a) => a.slot === 'shield')
      .map((a): [string, string] => [`同上＋${moduleAffixText({ kind: a.kind, id: a.id, roll: 0.5, tier: 2 }, onLevel(3)).replace(/^傳說詞綴：/, '★ ')}${a.mods || MODELLED_PERKS.includes(a.perk ?? '') ? '' : '（模型不計）'}`, a.id]),
  ];
  return table(
    ['護盾', ...KEY_TIERS.map((d) => `難度 ${d + 1}（不配點／科技樹）`)],
    rows.map(([name, id]) => [name, ...KEY_TIERS.map((d) => `${f1(shieldSurvival(d, null, id))}／${f1(shieldSurvival(d, 'tech', id))}`)]),
  );
}

const sentinelHp = SENTINEL.defense.shield + SENTINEL.defense.armor + SENTINEL.defense.hull;

function burstTable(): string {
  const hp = (d: number): number => sentinelHp * ENEMY_DIFFICULTY.tiers[d]!.health;
  const p = (v: number, d: number): string => `${Math.round((v / hp(d)) * 100)}%`;
  const nova = nodePerkParams(skillNode('tech.nova')!, 1).damage!;
  const reactor = nodePerkParams(skillNode('tech.reactor')!, 1).pct! / 100;
  const shieldAt = (d: number): number => {
    const item = generateModule({ level: onLevel(d), seed: 7, rarity: 'rare', slot: 'shield' });
    for (const k of Object.keys(item.rolls)) item.rolls[k] = 0.65;
    item.affixes = [];
    return evaluateBuild(buildRanks('tech', PROGRESSION_CONFIG.maxLevel), d, SKILL_NODES, { mods: moduleEffects(item).mods }).maxShield;
  };
  return table(
    ['來源', ...KEY_TIERS.map((d) => `難度 ${d + 1}`)],
    [
      ...Object.values(GRENADE_TYPES).map((g) => [g.name, ...KEY_TIERS.map((d) => p(g.damage * levelScale(onLevel(d)), d))]),
      ['軌道打擊（每發）', ...KEY_TIERS.map((d) => p(OVERDRIVE_TYPES.orbital!.strike!.damage * levelScale(onLevel(d)), d))],
      ['科技樹：破盾震波（固定值）', ...KEY_TIERS.map((d) => p(nova, d))],
      ['科技樹：反應爐（護盾比例）', ...KEY_TIERS.map((d) => p(shieldAt(d) * reactor, d))],
    ],
  );
}

// ── 敵人與 Boss ──

const BOSSES = Object.values(BIOME_BOSSES);

/** Boss 通關時間（分）：難度、物品等級與血量的額外倍率。 */
export function bossMinutes(def: Readonly<BossDef>, index: number, itemLevel: number, health = ENEMY_DIFFICULTY.tiers[index]!.health, layerMult = 1): number {
  return estimateBossClearTime(def, health * layerMult, powerOf(itemLevel)).total / 60;
}

function enemySection(): string {
  const roster = table(
    ['敵人', '護盾', '裝甲', '機體', '合計', 'DPS（全部命中）'],
    ENEMY_ROSTER.map((e) => [e.name, e.defense.shield, e.defense.armor, e.defense.hull, e.defense.shield + e.defense.armor + e.defense.hull, f0(enemyDps(e))]),
  );
  const boss = (index: number, level: number, layer = 1): string => BOSSES.map((b) => f1(bossMinutes(b, index, level, undefined, layer))).join('／');
  const limit = 1 + ENDGAME_CONFIG.delve.bossHealthGain;
  const times = table(
    ['難度', '同級裝備', '上一級難度的裝備', '落後 5 級', '等級 10 裝備', '深潛極限（同級）', '深潛極限（上一級）'],
    ENEMY_DIFFICULTY.tiers.map((t, i) => {
      const lv = onLevel(i);
      const prev = onLevel(Math.max(0, i - 1));
      return [`${i + 1} ${t.name}（Lv ${lv}）`, boss(i, lv), boss(i, prev), boss(i, lv - 5), boss(i, 10), boss(i, lv, limit), boss(i, prev, limit)];
    }),
  );
  const mid = median(ARCHETYPE_IDS.flatMap((a) => classSamples(a, 'rare', 10).map((s) => s.est.sustainedDps)));
  return [
    '## 3. 敵人與 Boss',
    '',
    '### 3.1 基礎數值（難度 1）',
    '',
    roster,
    '',
    '### 3.2 難度曲線（沿用 M5-03）',
    '',
    difficultyMarkdown(),
    '',
    `敵人血量只隨難度變化，沒有「敵人等級」。表中的步兵 TTK 與存活時間沿用 M5-01 的模型，武器以等級 1 的原型計算；實際上難度 1 就掉 Lv ${onLevel(0)} 的武器（×${f2(levelScale(onLevel(0)))}），同級裝備的實際擊殺時間約是表中的 ${Math.round(100 / levelScale(onLevel(0)))}%（見 1.4）。各難度之間的比例不受影響。`,
    '',
    `### 3.3 Boss 通關時間（分，含演出；${BOSSES.map((b) => b.name).join('／')}）`,
    '',
    `模型的參考裝備是持續 DPS ${BOSSES[0]!.timeModel.referenceDps}；目前 Lv 10 稀有武器的實際中位數是 ${f0(mid)}。不含技能、詞綴觸發與手雷。`,
    '',
    times,
  ].join('\n');
}

// ── 經濟 ──

const perMission = (index: number, counts?: Readonly<MissionCounts>): { credits: number; sell: number; salvage: number; items: number } => {
  const r = incomeRow(index, counts);
  const h = ENDGAME_MODEL.missionsPerHour;
  return { credits: (r.reward + r.pickup) / h, sell: r.sell / h, salvage: r.salvage / h, items: r.items / h };
};
const missionXp = (index: number, kills: number): number => estimateReward({ biome: 'skyCity', difficulty: index, objective: 'exterminate', modifiers: [] }, kills).xp;

export interface LoopRow {
  name: string;
  /** 最好的情況下拿回的比例（≥ 1 = 可以無限賺）。 */
  ratio: number;
  worst: string;
}

/** 可能的套利循環在所有稀有度、等級與種類中最好的回收比例。 */
export function economyLoops(): LoopRow[] {
  const best = (name: string, f: (rarity: RarityId, level: number, kind: 'weapon' | 'module') => number): LoopRow => {
    let row: LoopRow = { name, ratio: 0, worst: '' };
    for (const kind of ['weapon', 'module'] as const) {
      for (const rarity of RARITY_IDS) {
        for (let level = LOOT_CONFIG.minLevel; level < LOOT_CONFIG.maxLevel; level++) {
          const ratio = f(rarity, level, kind);
          if (ratio > row.ratio) row = { name, ratio, worst: `${RARITIES[rarity].name}${kind === 'module' ? '模組' : '武器'} Lv ${level}` };
        }
      }
    }
    return row;
  };
  const enhance = (r: RarityId, l: number): { credits: number; shards: number } => sampleCost(r, l, { op: 'enhance', levels: 1 });
  return [
    best('買 → 賣（晶幣）', (rarity, itemLevel, kind) => sellPrice({ rarity, itemLevel, kind }) / buyPrice({ rarity, itemLevel, kind })),
    best('強化 1 級 → 賣（增加的賣價 ÷ 晶幣費用）', (rarity, l, kind) => (sellPrice({ rarity, itemLevel: l + 1, kind }) - sellPrice({ rarity, itemLevel: l, kind })) / enhance(rarity, l).credits),
    best('強化 1 級 → 分解（增加的碎片 ÷ 碎片費用）', (rarity, l) => (salvageShards(rarity, l + 1) - salvageShards(rarity, l)) / enhance(rarity, l).shards),
  ];
}

/** 訓練場每小時的收入上限：無人機每 respawnTime 秒重生、寶箱每 resetTime 秒重置（忽略擊殺與走動時間）。 */
export function trainingIncome(): { credits: number; salvage: number } {
  const h = 3600;
  const drones = (TARGET_CONFIG.drone.count * h) / TARGET_CONFIG.drone.respawnTime;
  const chests = (3 * h) / (CHEST_CONFIG.resetTime + CHEST_CONFIG.openTime);
  const a = dropValue('enemy', ENDGAME_MODEL.baseLevel, 0);
  const b = dropValue('chest', ENDGAME_MODEL.baseLevel, 0);
  return { credits: drones * (a.pickup + a.sell) + chests * (b.pickup + b.sell), salvage: drones * a.salvage + chests * b.salvage };
}

function economySection(): string {
  const samples = missionSamples();
  const total = xpForLevel(PROGRESSION_CONFIG.maxLevel);
  const income = table(
    ['難度', '擊毀（精英）', '寶箱擲骰', '晶幣（獎勵＋拾取）', '＋全部賣出', '或分解碎片', '掉落件數', '經驗', '升到 30 級的場數', 'M5-03 假設的晶幣'],
    samples.map((s, i) => {
      const r = perMission(i, s);
      const xp = missionXp(i, s.kills);
      return [i + 1, `${f0(s.kills)}（${f0(s.elites)}）`, f1(s.chests), f0(r.credits), f0(r.sell), f0(r.salvage), f0(r.items), f0(xp), f0(total / xp), f0(perMission(i).credits)];
    }),
  );
  const afford = table(
    ['難度', '買稀有', '買史詩', '重鑄稀有（第 1 次）', '注入稀有', '稀有從上一級強化到同級', '重置技能（30 級）'],
    KEY_TIERS.map((i) => {
      const r = perMission(i, samples[i]!);
      const lv = onLevel(i);
      const prev = onLevel(Math.max(0, i - 1));
      const c = (credits: number, shards = 0): string => `${f1(100 * Math.max(credits / (r.credits + r.sell / 2), shards / (r.salvage / 2)))}%`;
      const reroll = sampleCost('rare', lv, { op: 'reroll', slot: 0 });
      const infuse = sampleCost('rare', lv, { op: 'infuse', element: 'arc' });
      const enhance = sampleCost('rare', prev, { op: 'enhance', levels: lv - prev });
      const weapon = (rarity: RarityId): number => buyPrice({ rarity, itemLevel: lv, kind: 'weapon' });
      return [i + 1, c(weapon('rare')), c(weapon('epic')), c(reroll.credits, reroll.shards), c(infuse.credits, infuse.shards), lv > prev ? c(enhance.credits, enhance.shards) : '—', c(respecCost(PROGRESSION_CONFIG.maxLevel))];
    }),
  );
  const loops = economyLoops();
  const train = trainingIncome();
  const top = perMission(9, samples[9]!);
  const first = perMission(0, samples[0]!);
  const h = ENDGAME_MODEL.missionsPerHour;
  return [
    '## 4. 經濟',
    '',
    '### 4.1 一場任務的收入（殲滅、沒有修飾詞與重生）',
    '',
    `擊毀數、精英與寶箱是 ${BIOME_IDS.length} 個生態區 × ${AFFIX_MODEL.missionSeeds} 個固定種子的實際生成結果，假設全部打完、全部開完、全部撿走。背包只有 ${BACKPACK_CONFIG.capacity} 格，掉落件數超過它，所以「全部賣出」是上限（途中要先分解或丟棄）。最後一欄是 M5-03 表使用的假設（${ENDGAME_MODEL.kills} 個擊毀、${ENDGAME_MODEL.chests} 個寶箱）。滿級共需 ${total} 經驗。`,
    '',
    income,
    '',
    '### 4.2 各項花費占一場任務收入的比例',
    '',
    '假設掉落一半賣掉、一半分解；同時需要晶幣與碎片時取較久的一個。',
    '',
    afford,
    '',
    '### 4.3 製作費用（晶幣／碎片；沿用 M5-03）',
    '',
    craftMarkdown(),
    '',
    `重置技能：Lv 10 ${respecCost(10)}、Lv 20 ${respecCost(20)}、Lv 30 ${respecCost(30)} 晶幣。`,
    '',
    '### 4.4 刷錢檢查',
    '',
    table(['循環', '最好的回收比例', '發生在'], [...loops.map((l) => [l.name, `${Math.round(l.ratio * 100)}%`, l.worst]), ['賣 → 買回（買回價 = 賣價）', '100%', '全部（沒有利潤）']]),
    '',
    '回收比例都不超過 100%，沒有可以重複獲利的循環。普通物品強化再分解的碎片剛好持平（取整到 1 片），但另外要付晶幣；買回也只是持平。碎片不能換成晶幣。',
    '',
    `訓練場例外：${TARGET_CONFIG.drone.count} 架無人機每 ${TARGET_CONFIG.drone.respawnTime} 秒重生、3 個寶箱每 ${CHEST_CONFIG.resetTime} 秒重置，都照 Lv ${ENDGAME_MODEL.baseLevel} 正常掉落。上限約 **${f0(train.credits)} 晶幣／時、${f0(train.salvage)} 碎片／時**；同一個 12 分鐘一場的假設下，難度 1 任務是 ${f0((first.credits + first.sell) * h)} 晶幣／時，難度 10 是 ${f0((top.credits + top.sell) * h)} 晶幣／時。`,
  ].join('\n');
}

// ── 深潛 ──

export interface DelveRow {
  layer: number;
  survive: number;
  ttk: number;
  bank: number;
  next: number;
  /** 繼續打下一層划算的最低成功率（只看獎金池）。 */
  breakEven: number;
  shards: number;
}

/** 某個難度逐層的獎金池與繼續的損益兩平成功率。 */
export function delveRows(index: number, layers: readonly number[] = [1, 2, 3, 5, 8, 10, 15, 20]): DelveRow[] {
  const c = ENDGAME_CONFIG.delve;
  const sample = missionSamples()[index]!;
  const level = onLevel(index);
  const reward = (n: number): number => {
    const base = estimateReward({ biome: 'skyCity', difficulty: index, objective: 'exterminate', modifiers: [] }, sample.kills).credits;
    return base * layerCurve(n, c.rewardGain, c.half);
  };
  const ranks = buildRanks('tech', PROGRESSION_CONFIG.maxLevel);
  const guns = buildRanks('guns', PROGRESSION_CONFIG.maxLevel);
  let bank = 0;
  let done = 0;
  return layers.map((layer) => {
    while (done < layer) bank += reward(++done);
    const next = reward(layer + 1);
    const damage = layerCurve(layer, c.damageGain, c.half);
    return {
      layer,
      survive: evaluateBuild(ranks, index, SKILL_NODES, { damage, weaponScale: levelScale(level) }).survival,
      ttk: evaluateBuild(guns, index, SKILL_NODES, { weaponScale: levelScale(level) }).ttk * layerCurve(layer, c.healthGain, c.half),
      bank,
      next,
      breakEven: bank / (bank + next),
      shards: delveShards(level, layer),
    };
  });
}

function delveSection(): string {
  const rows = (i: number): string =>
    table(
      ['層', '步兵 TTK（s）', '存活（s）', '累積獎金（晶幣）', '下一層獎金', '繼續划算的最低成功率', '這一層的碎片'],
      delveRows(i).map((r) => [r.layer, f2(r.ttk), f1(r.survive), f0(r.bank), f0(r.next), `${Math.round(r.breakEven * 100)}%`, r.shards]),
    );
  const s4 = perMission(3, missionSamples()[3]!);
  return [
    '## 5. 深潛',
    '',
    '### 5.1 各層倍率（沿用 M5-03）',
    '',
    delveMarkdown(),
    '',
    '### 5.2 風險與報酬',
    '',
    '同級裝備；TTK 用槍械樹、存活用科技樹（都不含模組與修飾詞）。失敗會失去全部獎金池，經驗與已撿的物品保留；最低成功率 = 累積 ÷（累積 + 下一層），只看晶幣。',
    '',
    '難度 4：',
    '',
    rows(3),
    '',
    '難度 10：',
    '',
    rows(9),
    '',
    `第 1 層的碎片（難度 4）是 ${delveShards(onLevel(3), 1)}，同一層把掉落全部分解可得約 ${f0(s4.salvage)}。`,
  ].join('\n');
}

// ── 已知問題的方案 ──

export interface BossOption {
  name: string;
  /** 四個 Boss 在難度 10：同級、上一級裝備、深潛極限同級、深潛極限上一級（分）。 */
  times: [number[], number[], number[], number[]];
  /** 所有難度、所有 Boss 在深潛極限配上一級裝備的最長時間（分）。 */
  longest: number;
}

export function bossOptions(): BossOption[] {
  const top = ENEMY_DIFFICULTY.tiers.length - 1;
  const health = ENEMY_DIFFICULTY.tiers[top]!.health;
  const gain = ENDGAME_CONFIG.delve.bossHealthGain;
  const prevBonus = ENEMY_DIFFICULTY.tiers[top - 1]!.levelBonus;
  const make = (name: string, o: { gain?: number; health?: number; prevBonus?: number }): BossOption => {
    const h = o.health ?? health;
    const lv = onLevel(top);
    const prev = clampLevel(ENDGAME_MODEL.baseLevel + (o.prevBonus ?? prevBonus));
    const lim = 1 + (o.gain ?? gain);
    const at = (level: number, layer: number): number[] => BOSSES.map((b) => bossMinutes(b, top, level, h, layer));
    const all = ENEMY_DIFFICULTY.tiers.flatMap((t, i) => {
      const bonus = i === 0 ? t.levelBonus : i === top ? (o.prevBonus ?? prevBonus) : ENEMY_DIFFICULTY.tiers[i - 1]!.levelBonus;
      return BOSSES.map((b) => bossMinutes(b, i, ENDGAME_MODEL.baseLevel + bonus, i === top ? h : undefined, lim));
    });
    return { name, times: [at(lv, 1), at(prev, 1), at(lv, lim), at(prev, lim)], longest: Math.max(...all) };
  };
  return [
    make('現況', {}),
    make('A：`bossHealthGain` 0.5 → 0.25', { gain: 0.25 }),
    make('A2：`bossHealthGain` 0.5 → 0.1', { gain: 0.1 }),
    make('B：難度 10 的 Boss 血量 ×22 → ×17', { health: 17 }),
    make('C：難度 9 的 `levelBonus` 34 → 37', { prevBonus: 37 }),
    make('A＋C：0.25 與 37', { gain: 0.25, prevBonus: 37 }),
  ];
}

function issueSection(): string {
  const j = (v: readonly number[]): string => v.map(f1).join('／');
  const top = ENEMY_DIFFICULTY.tiers.length - 1;
  const gate = BOSSES[0]!;
  return [
    '## 6. 已知問題：難度 10 的 Boss 過長（未套用，待試玩決定）',
    '',
    `每格依序為 ${BOSSES.map((b) => b.name).join('／')}，單位分鐘；設計上限 15 分鐘。`,
    '',
    table(['方案（難度 10）', '同級裝備', '上一級裝備', '深潛極限（同級）', '深潛極限（上一級）', '難度 1–10 最長'], bossOptions().map((o) => [o.name, ...o.times.map(j), f1(o.longest)])),
    '',
    '- **A／A2（建議 A2）**：`src/endgame/config.ts` 的 `bossHealthGain`，改一個數字，只影響深潛的 Boss。A2 是列出的方案中唯一讓所有難度都在 15 分鐘內的；代價是深層 Boss 的血量幾乎不再成長，深層的難度依賴傷害倍率與修飾詞。',
    '- **B**：`src/ai/difficulty.ts` 目前沒有 Boss 專用的血量倍率，需要新增欄位。一般任務的難度 10 也會變短，影響最廣。',
    '- **C**：`src/ai/difficulty.ts` 難度 9 的 `levelBonus`。難度 9 的掉落、軍需官與強化上限一起提高 3 級，難度 10 相對變簡單；同級裝備的時間不變。',
    '- **A＋C**：難度 10 都在 15 分鐘內，保留較多深潛成長；但難度 9 在深潛極限配上一級裝備仍會超過（見最後一欄）。',
    '',
    `落後很多的裝備（${gate.name}、難度 10）：Lv 10 為 ${f0(bossMinutes(gate, top, 10))} 分、Lv 20 為 ${f0(bossMinutes(gate, top, 20))} 分、Lv 30 為 ${f0(bossMinutes(gate, top, 30))} 分、Lv ${onLevel(top - 1)} 為 ${f1(bossMinutes(gate, top, onLevel(top - 1)))} 分。難度 10 需要先完成難度 9 才解鎖，正常遊玩不會帶 Lv 10 裝備進場；建議用提示處理（任務終端顯示建議物品等級，低於 8 級以上時警告），不必為此降低血量。`,
  ].join('\n');
}

// ── 建議清單 ──

function suggestionSection(): string {
  const samples = missionSamples();
  const train = trainingIncome();
  const h = ENDGAME_MODEL.missionsPerHour;
  const inc = (i: number): number => {
    const r = perMission(i, samples[i]!);
    return (r.credits + r.sell) * h;
  };
  const stacks = stackRows();
  const worst = stacks.reduce((x, y) => (y.steps.at(-1)! / y.steps[0]! > x.steps.at(-1)! / x.steps[0]! ? y : x));
  const rows = affixRows();
  const gain = (id: string): AffixRow => rows.find((r) => r.affix.id === id)!;
  const nova = nodePerkParams(skillNode('tech.nova')!, 1).damage!;
  const hp10 = sentinelHp * ENEMY_DIFFICULTY.tiers[9]!.health;
  const mids = ARCHETYPE_IDS.map((a) => ({ a, v: sustained(classSamples(a, 'rare', 10)) })).sort((a, b) => b.v - a.v);
  const s4 = perMission(3, samples[3]!);
  const n = (a: ArchetypeId): string => WEAPON_TYPES[a].name;
  const momentum = gain('legendary.momentum');
  const topMomentum = ARCHETYPE_IDS.map((a) => ({ a, g: affixGain('legendary.momentum', a) ?? 0 })).sort((x, y) => y.g - x.g);
  const otherLegendary = Math.max(...rows.filter((r) => r.affix.category === 'legendary' && r !== momentum).map((r) => r.mean ?? 0));
  const best = bossOptions();
  const first = perMission(0, samples[0]!);
  const last = perMission(9, samples[9]!);
  const base = perMission(0);
  const rerollShare = (i: number): string => {
    const r = perMission(i, samples[i]!);
    const c = sampleCost('rare', onLevel(i), { op: 'reroll', slot: 0 });
    return `${f1(100 * Math.max(c.credits / (r.credits + r.sell / 2), c.shards / (r.salvage / 2)))}%`;
  };
  const growth = (d: number, damage = 1): string => `${f1(shieldSurvival(d, null, null, damage))}／${f1(shieldSurvival(d, 'tech', null, damage))}`;
  // 脈衝實驗室：不會過熱的慢射速武器，以及自然冷卻降到 20% 後的比例。
  const pulse = weaponOutliers()
    .combos.filter((o) => o.manufacturer === 'pulse' && o.rarity === 'rare' && o.level === 10 && o.ratio > 1.05)
    .map((o) => {
      const slowed = weaponSamples(o.archetype, 'pulse', 'rare', 10).map(({ def }) => {
        const d = cloneWeaponDef(def);
        if (d.ammo.type === 'heat') d.ammo.coolRate *= 0.2;
        return estimateWeapon(d, { targets: [] }).sustainedDps;
      });
      return { type: n(o.archetype), now: o.ratio, after: (o.ratio * median(slowed)) / sustained(weaponSamples(o.archetype, 'pulse', 'rare', 10)) };
    });
  const list: [string, string, string][] = [
    [
      `訓練場可以無限刷：上限約 ${f0(train.credits)} 晶幣／時，是難度 1 任務（${f0(inc(0))}）的 ${f1(train.credits / inc(0))} 倍、難度 10（${f0(inc(9))}）的 ${f1(train.credits / inc(9))} 倍，而且沒有風險`,
      '寶箱改成每次進場只開一次，並關閉無人機掉落（`TRAINING_LOOT_CONFIG.droneDrops`）',
      '改變訓練場現有的行為，需要使用者同意；任務不受影響',
    ],
    [
      `難度 10 的 Boss 用上一級裝備在深潛最長 ${f1(Math.max(...best[0]!.times[3]))} 分鐘（所有難度最長 ${f1(best[0]!.longest)}）`,
      `第 6 節的 A2：\`bossHealthGain\` 0.5 → 0.1，最長變成 ${f1(best[2]!.longest)} 分鐘`,
      '只影響深潛的 Boss',
    ],
    [
      `收入遠高於花費：重鑄稀有武器只占一場收入的 ${rerollShare(0)}（難度 1）到 ${rerollShare(9)}（難度 10）；賣出掉落占難度 10 收入的 ${f0((100 * last.sell) / (last.sell + last.credits))}%`,
      '`sellRatio` 0.25 → 0.1，製作的晶幣與碎片比例 ×3。先用試玩的實際拾取量確認',
      '晶幣與碎片重新有取捨；已存的晶幣不受影響',
    ],
    [
      `慣性引擎的期望增益 ${pct(momentum.mean!)}，其他傳說最高 ${pct(otherLegendary)}；全部疊滿時 ${n(worst.archetype)} 可達 ×${f1(worst.steps.at(-1)! / worst.steps[0]!)}`,
      '「不耗彈」改成 50% 機率，或拿掉射速加成',
      `換彈時間占比高的武器影響最大（${topMomentum.slice(0, 3).map((x) => `${n(x.a)} ${pct(x.g)}`).join('、')}）`,
    ],
    [
      `脈衝實驗室的慢射速武器散熱比加熱快，幾乎不用停火散熱：持續 DPS 是同類的 ${pulse.map((x) => `×${f2(x.now)}（${x.type}）`).join('、')}`,
      `脈衝實驗室過熱轉換的 \`coolRate\` 降到 20%：變成 ${pulse.map((x) => `×${f2(x.after)}`).join('、')}`,
      '自動武器的持續射擊不變；所有脈衝實驗室武器停火後冷卻變慢',
    ],
    [
      `高難度的存活時間短：稀有護盾模組在難度 7 為 ${growth(6)} 秒、難度 10 為 ${growth(9)} 秒（不配點／科技樹）；護盾每級只成長 ${MODULE_CONFIG.capacityGrowth * 100}%，跟不上敵人傷害`,
      `難度 7–10 的傷害倍率 ×0.8：難度 7 變成 ${growth(6, 0.8)}、難度 10 變成 ${growth(9, 0.8)} 秒。高難度本來就該危險，先試玩再決定`,
      '難度 7–10 與從這些難度開始的深潛變簡單',
    ],    [
      `固定傷害的技能在高難度失效：破盾震波 ${nova} 傷害只有難度 10 哨兵血量的 ${Math.max(1, Math.round((nova / hp10) * 100))}%，手雷則維持在一半以上（2.4）`,
      '破盾震波與反應爐乘上目前武器的等級倍率（與手雷相同）',
      '科技樹在難度 5 以上變強；低難度不變',
    ],
    [
      `元素差距：熱能 ${pct(gain('element.thermal').mean!)}、電弧 ${pct(gain('element.arc').mean!)}，腐蝕 ${pct(gain('element.corrosive').mean!)}、冷凍 ${pct(gain('element.cryo').mean!)}（冷凍另有控場）。大多數敵人的血量在機體，裝甲占比低`,
      '腐蝕對機體的倍率 0.75 → 0.9，或讓裝甲敵人出現得更多',
      '只改 `LAYER_MULTIPLIERS`；敵人也使用同一張表時要一起檢查',
    ],
    [
      `類型差距：${n(mids[0]!.a)} ${f0(mids[0]!.v)}、${n(mids[1]!.a)} ${f0(mids[1]!.v)}，${n(mids.at(-1)!.a)} ${f0(mids.at(-1)!.v)}、${n(mids.at(-2)!.a)} ${f0(mids.at(-2)!.v)}（Lv 10 稀有持續 DPS）`,
      `先看試玩的命中率；手感相近時把${n(mids.at(-1)!.a)}與${n(mids.at(-2)!.a)}的傷害 +10%`,
      '只改武器資料表；舊物品同步套用',
    ],
    [
      `深潛的碎片太少：難度 4 第 1 層 ${delveShards(onLevel(3), 1)}，分解同一層的掉落約 ${f0(s4.salvage)}；第 10 層之後要 ${Math.round(delveRows(3, [10])[0]!.breakEven * 100)}% 以上的成功率才值得繼續`,
      '`shardsPerLayer` 30 → 120，或 `rewardGain` 2.5 → 4',
      '深潛比重複刷任務更有理由；若採用第 3 項要一起調整',
    ],
    [
      `M5-03 的收入表假設每場 ${ENDGAME_MODEL.kills} 個擊毀、${ENDGAME_MODEL.chests} 個寶箱，實際生成約 ${f0(samples[0]!.kills)} 個與 ${f1(samples[0]!.chests)} 次擲骰；全清的收入是該表的 ${f1((first.credits + first.sell) / (base.credits + base.sell))} 倍（難度 1）`,
      '試玩時記錄實際擊毀數、開箱數與時間，再更新 `ENDGAME_MODEL`',
      '只影響估算，不影響遊戲',
    ],
  ];
  return ['## 7. 建議清單（依優先順序；都還沒套用）', '', table(['優先', '問題', '建議', '影響'], list.map((r, i) => [i + 1, ...r]))].join('\n');
}
let cached: string | null = null;

/** docs/balance.md 的全部內容。 */
export function balanceReport(): string {
  return (cached ??= [
    '# 平衡總表（草稿）',
    '',
    '> 這份文件由 `src/balance/report.ts` 產生，不要手動修改。更新：`npx vitest run tests/balance-report.test.ts -u`。',
    '> 設定改了但沒有更新文件時，`tests/balance-report.test.ts` 會失敗。',
    '',
    '數值從目前的設定、物品生成器與任務生成器計算（固定種子）。這些是模型的估計，沒有真人試玩資料；數值要在試玩後才定案。第 6、7 節的建議都還沒有套用。',
    '',
    weaponSection(),
    '',
    affixSection(),
    '',
    enemySection(),
    '',
    economySection(),
    '',
    delveSection(),
    '',
    issueSection(),
    '',
    suggestionSection(),
    '',
  ].join('\n'));
}