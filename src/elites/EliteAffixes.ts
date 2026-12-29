// 精英詞綴（M3-03）：資料表、精英設定、詞綴抽選與成本。M5-03 擴充（更多詞綴、終局組合）。
//
// - 精英 = 一般敵人 + 1–3 個詞綴：血量 × healthMult、傷害 × damageMult、外觀與受擊範圍 × sizeScale，
//   名牌顯示「精英 名稱」與每個詞綴的圖示和名稱，身上掛著同一個圖形的象徵物（eliteShapes.ts；M7-20 取代色環）。
// - 數值型效果（迅捷、堅甲、分裂的血量）以 StatMod 寫進敵人數值的 buff 層（ai/EnemyStats.ts，共用 M2-06 的 StatAggregator）；
//   行為型效果（再生、反射護盾、死亡爆炸、電磁脈衝、分裂、狂暴、傳送）在 elites/EliteState.ts，參數在 ELITE_CONFIG。
// - 強力效果都有預警：反射護盾開啟前 warnTime 秒鏡片合攏、死亡爆炸有地面範圍標記與引信、傳送前起點蓄力光與落點地面標記、
//   狂暴觸發時發出吼聲並閃光。電磁脈衝命中時 HUD 提示「Dash 停止回充」。
// 原創設計：詞綴的組合、數值與外觀都是本作自訂。
import type { EnemyDef } from '@/ai/EnemyDef';
import type { EnemyStatMod } from '@/ai/EnemyStats';
import type { ConfigSchema } from '@/debug/DebugPanel';
import type { Rng } from '@/core/Rng';
import type { CombatRole } from '@/fx/language/VisualLanguage';

export const ELITE_AFFIX_IDS = ['swift', 'armored', 'regen', 'reflect', 'volatile', 'emp', 'splitter', 'berserk', 'blink'] as const;
export type EliteAffixId = (typeof ELITE_AFFIX_IDS)[number];

export interface EliteAffixDef {
  id: EliteAffixId;
  name: string;
  /** 說明（調參面板、名牌提示）。 */
  description: string;
  /** 象徵物發光的角色（M7-20；顏色一律由 roleHex 取得）：訊號紅只給會傷到玩家的反射與狂暴。 */
  role: CombatRole;
  /** 抽選權重（0 = 不出現）。 */
  weight: number;
  /** 數值修正（敵人數值的 buff 層）。 */
  mods: EnemyStatMod[];
  /** 不能同時出現的詞綴。 */
  excludes: EliteAffixId[];
  /** 只能用在這種移動方式（省略 = 都可以）。 */
  requires?: 'ground' | 'flying';
  /** 不能用在這些 EnemyDef。 */
  excludeDefs?: string[];
}

export const ELITE_AFFIXES: Record<EliteAffixId, EliteAffixDef> = {
  swift: {
    id: 'swift',
    name: '迅捷',
    description: '移動 × 1.3、攻擊冷卻 × 0.8、反應更快',
    role: 'kinetic',
    weight: 1,
    mods: [
      { stat: 'speed', mul: 1.3 },
      { stat: 'cooldown', mul: 0.8 },
      { stat: 'reaction', mul: 0.75 },
      { stat: 'turnRate', mul: 1.4 },
    ],
    excludes: [],
  },
  armored: {
    id: 'armored',
    name: '堅甲',
    description: '加上機體 80% 的裝甲層（腐蝕剋制）',
    role: 'armor',
    weight: 1,
    mods: [{ stat: 'armorFromHull', add: 0.8 }],
    excludes: [],
  },
  regen: {
    id: 'regen',
    name: '再生',
    description: '停止受傷 2.5 秒後每秒回復 5% 機體（持續傷害可壓制）',
    role: 'kinetic',
    weight: 1,
    mods: [],
    excludes: [],
  },
  reflect: {
    id: 'reflect',
    name: '反射護盾',
    description: '週期性展開反射護盾：期間受到的傷害 × 0.3，並把一部分反射給玩家；展開前鏡片合攏',
    role: 'threat',
    weight: 0.8,
    mods: [],
    excludes: [],
  },
  volatile: {
    id: 'volatile',
    name: '死亡爆炸',
    description: '被擊毀後留下地面範圍標記，1.1 秒後爆炸',
    role: 'thermal',
    weight: 1,
    mods: [],
    excludes: [],
  },
  emp: {
    id: 'emp',
    name: '電磁脈衝',
    description: '攻擊命中後 2 秒內 Dash 停止回充',
    role: 'arc',
    weight: 1,
    mods: [],
    excludes: [],
  },
  splitter: {
    id: 'splitter',
    name: '分裂',
    description: '被擊毀時分裂成 2 個較小、較弱的同型機（不掉落）',
    role: 'kinetic',
    weight: 0.8,
    mods: [{ stat: 'health', mul: 0.85 }],
    excludes: [],
    excludeDefs: ['bulwark'],
  },
  berserk: {
    id: 'berserk',
    name: '狂暴',
    description: '機體低於 50% 時傷害 × 1.3、速度 × 1.25、攻擊冷卻 × 0.7（觸發時吼叫閃光）',
    role: 'threat',
    weight: 1,
    mods: [],
    excludes: [],
  },
  blink: {
    id: 'blink',
    name: '傳送',
    description: '交戰中每隔幾秒或受到重創時傳送到側面（起點蓄力光、落點地面標記預警 0.6 秒）',
    role: 'void',
    weight: 0.9,
    mods: [],
    excludes: [],
    requires: 'ground',
    excludeDefs: ['bulwark'],
  },
};

export interface EliteConfig {
  /** 精英的血量、傷害、大小倍率。 */
  healthMult: number;
  damageMult: number;
  sizeScale: number;
  /** 預算成本 = 一般成本 × (costMult + costPerAffix × (詞綴數 − 1))。 */
  costMult: number;
  costPerAffix: number;
  /** 不會成為精英的敵人（自爆的蟎雷、部署的砲台）。 */
  excludedDefs: string[];
  /** 掉落：來源固定為「精英」，每多一個詞綴有這個機率多擲一次掉落。 */
  extraRollChancePerAffix: number;
}

export const ELITE_CONFIG: EliteConfig = {
  healthMult: 2.4,
  damageMult: 1.1,
  sizeScale: 1.18,
  costMult: 2.2,
  costPerAffix: 0.5,
  excludedDefs: ['mite', 'weaver-turret', 'frostMite'],
  extraRollChancePerAffix: 0.5,
};

/** 行為型詞綴的參數（調參面板「精英/詞綴參數」）。 */
export interface EliteBehaviorConfig {
  regen: { delay: number; rate: number };
  reflect: { onTime: number; offTime: number; warnTime: number; damageMult: number; fraction: number; maxPerSecond: number };
  volatile: { fuse: number; radius: number; damage: number; edgeMult: number };
  emp: { duration: number };
  splitter: { count: number; healthMult: number; sizeScale: number; spread: number };
  berserk: { threshold: number; damageMult: number; speedMult: number; cooldownMult: number };
  blink: { intervalMin: number; intervalMax: number; warnTime: number; distMin: number; distMax: number; minPlayerDistance: number; burstFraction: number; burstWindow: number };
}

export const ELITE_BEHAVIOR: EliteBehaviorConfig = {
  regen: { delay: 2.5, rate: 0.05 },
  reflect: { onTime: 2.5, offTime: 5, warnTime: 0.6, damageMult: 0.3, fraction: 0.3, maxPerSecond: 18 },
  volatile: { fuse: 1.1, radius: 4.5, damage: 38, edgeMult: 0.4 },
  emp: { duration: 2 },
  splitter: { count: 2, healthMult: 0.35, sizeScale: 0.72, spread: 1.6 },
  berserk: { threshold: 0.5, damageMult: 1.3, speedMult: 1.25, cooldownMult: 0.7 },
  blink: { intervalMin: 6, intervalMax: 10, warnTime: 0.6, distMin: 8, distMax: 14, minPlayerDistance: 5, burstFraction: 0.25, burstWindow: 1.5 },
};

export const ELITE_CONFIG_PANEL: ConfigSchema<EliteConfig> = {
  healthMult: { label: '血量倍率', min: 1, max: 10, step: 0.05, description: '下次生成生效' },
  damageMult: { label: '傷害倍率', min: 0.5, max: 5, step: 0.05 },
  sizeScale: { label: '大小倍率', min: 1, max: 2, step: 0.01 },
  costMult: { label: '預算成本倍率', min: 1, max: 10, step: 0.1 },
  costPerAffix: { label: '每多一個詞綴的成本', min: 0, max: 5, step: 0.05 },
  extraRollChancePerAffix: { label: '每個額外詞綴多掉一次的機率', min: 0, max: 1, step: 0.05 },
};

/** 這種敵人可以成為精英。 */
export function eliteEligible(def: Readonly<EnemyDef>, cfg: Readonly<EliteConfig> = ELITE_CONFIG): boolean {
  return !cfg.excludedDefs.includes(def.id) && !def.stationary;
}

/** 這個詞綴可以用在這種敵人。 */
export function affixAllowed(id: EliteAffixId, def: Readonly<EnemyDef>, table: Readonly<Record<EliteAffixId, EliteAffixDef>> = ELITE_AFFIXES): boolean {
  const a = table[id];
  if (!a || !(a.weight > 0)) return false;
  if (a.requires && a.requires !== def.locomotion) return false;
  if (a.excludeDefs?.includes(def.id)) return false;
  return true;
}

/**
 * 抽 count 個（夾在 1–3）不重複、彼此不互斥、適用於 def 的詞綴（依權重）。可用的詞綴不夠時回傳較少的數量。
 * 同一個亂數狀態 → 同一組結果。
 */
export function rollEliteAffixes(rng: Rng, def: Readonly<EnemyDef>, count: number, table: Readonly<Record<EliteAffixId, EliteAffixDef>> = ELITE_AFFIXES): EliteAffixId[] {
  const n = Math.max(1, Math.min(3, Math.round(Number.isFinite(count) ? count : 1)));
  const out: EliteAffixId[] = [];
  const pool = ELITE_AFFIX_IDS.filter((id) => affixAllowed(id, def, table));
  for (let i = 0; i < n; i++) {
    const avail = pool.filter((id) => !out.includes(id) && compatible(id, out, table));
    if (avail.length === 0) break;
    const pick = rng.weighted(avail, (id) => table[id].weight);
    if (!pick) break;
    out.push(pick);
  }
  return out;
}

/** id 與已選的詞綴都不互斥（雙向檢查）。 */
export function compatible(id: EliteAffixId, chosen: readonly EliteAffixId[], table: Readonly<Record<EliteAffixId, EliteAffixDef>> = ELITE_AFFIXES): boolean {
  for (const c of chosen) {
    if (c === id) return false;
    if (table[id].excludes.includes(c) || table[c].excludes.includes(id)) return false;
  }
  return true;
}

/** 詞綴清單合法（不重複、1–3 個、互不排斥、都適用於 def）。 */
export function validAffixSet(ids: readonly EliteAffixId[], def: Readonly<EnemyDef>, table: Readonly<Record<EliteAffixId, EliteAffixDef>> = ELITE_AFFIXES): boolean {
  if (ids.length < 1 || ids.length > 3) return false;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]!;
    if (!table[id] || !affixAllowed(id, def, table)) return false;
    if (!compatible(id, ids.slice(0, i), table)) return false;
  }
  return true;
}

/** 精英的預算成本倍率（詞綴越多越貴）。 */
export function eliteCostMult(affixCount: number, cfg: Readonly<EliteConfig> = ELITE_CONFIG): number {
  return Math.max(1, cfg.costMult + Math.max(0, cfg.costPerAffix) * Math.max(0, affixCount - 1));
}

/** 精英的數值修正（精英本身 + 每個詞綴），以來源 id 分組（寫進敵人數值的 buff 層）。 */
export function eliteStatSources(
  ids: readonly EliteAffixId[],
  cfg: Readonly<EliteConfig> = ELITE_CONFIG,
  table: Readonly<Record<EliteAffixId, EliteAffixDef>> = ELITE_AFFIXES,
): { source: string; mods: EnemyStatMod[] }[] {
  const out: { source: string; mods: EnemyStatMod[] }[] = [
    {
      source: 'elite',
      mods: [
        { stat: 'health', mul: cfg.healthMult },
        { stat: 'damage', mul: cfg.damageMult },
        { stat: 'size', mul: cfg.sizeScale },
      ],
    },
  ];
  for (const id of ids) {
    const a = table[id];
    if (a && a.mods.length > 0) out.push({ source: `elite:${id}`, mods: a.mods.map((m) => ({ ...m })) });
  }
  return out;
}

/** 精英被擊毀時的掉落次數：1 + 每個額外詞綴以 extraRollChancePerAffix 的機率多一次。 */
export function eliteLootRolls(rng: Rng, affixCount: number, cfg: Readonly<EliteConfig> = ELITE_CONFIG): number {
  let n = 1;
  for (let i = 1; i < affixCount; i++) if (rng.float() < cfg.extraRollChancePerAffix) n++;
  return n;
}

/** 名牌文字：「精英 哨兵」。 */
export function eliteTitle(def: Readonly<EnemyDef>): string {
  return `精英 ${def.name}`;
}
