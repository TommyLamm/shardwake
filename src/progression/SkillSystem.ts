// 技能效果的套用（M5-01）：把技能配置寫進玩家數值的 skill 層，並設定事件效果（沿用裝備模組與武器詞綴的 hook）。
// 配點、重置、讀檔後立即呼叫 apply()；暫停中也會立即反映在最終數值（數值是讀取時計算的）。
import type { ExtraPerkRef } from '@/gear/GearSystem';
import '@/progression/perks';
import { nodeMods, nodePerkParams, type SkillNodeDef } from '@/progression/skills';
import { PLAYER_STAT_INFO, WEAPON_CLASS_STAT, weaponClassOf, type PlayerStatId, type PlayerStats } from '@/stats/PlayerStats';
import type { WeaponMods } from '@/weapons/Weapon';
import type { WeaponPerkRef } from '@/weapons/WeaponDef';

/** 某節點在玩家數值中的來源 id。 */
export const skillSource = (id: string): string => `skill:${id}`;

export interface SkillTargets {
  stats: PlayerStats;
  gear: { setExtraPerks(refs: readonly ExtraPerkRef[]): void };
  weapons: { setGlobalPerks(refs: readonly WeaponPerkRef[]): void; refreshMods(): void };
}

type RankOf = (id: string) => number;

/** 這份配置的事件效果。 */
export function skillPerks(nodes: readonly SkillNodeDef[], rankOf: RankOf): { gear: ExtraPerkRef[]; weapon: WeaponPerkRef[] } {
  const gear: ExtraPerkRef[] = [];
  const weapon: WeaponPerkRef[] = [];
  for (const n of nodes) {
    const rank = rankOf(n.id);
    if (rank <= 0 || !n.perk) continue;
    const params = nodePerkParams(n, rank);
    if (n.perk.kind === 'gear') gear.push({ key: skillSource(n.id), id: n.perk.id, params });
    else weapon.push({ id: n.perk.id, params });
  }
  return { gear, weapon };
}

/** 只寫玩家數值（平衡計算、測試共用）。 */
export function applySkillStats(stats: PlayerStats, nodes: readonly SkillNodeDef[], rankOf: RankOf): void {
  for (const n of nodes) stats.setSource(skillSource(n.id), 'skill', nodeMods(n, rankOf(n.id)));
}

export class SkillSystem {
  /** 套用次數（測試、面板）。 */
  applied = 0;

  constructor(
    private readonly progression: { readonly nodes: readonly SkillNodeDef[]; rankOf(id: string): number },
    private readonly targets: SkillTargets,
  ) {}

  apply(): void {
    const rankOf: RankOf = (id) => this.progression.rankOf(id);
    applySkillStats(this.targets.stats, this.progression.nodes, rankOf);
    const perks = skillPerks(this.progression.nodes, rankOf);
    this.targets.gear.setExtraPerks(perks.gear);
    this.targets.weapons.setGlobalPerks(perks.weapon);
    this.targets.weapons.refreshMods();
    this.applied++;
  }
}

/** 玩家數值 → 武器修正（WeaponManager 每步呼叫；不配置物件）。archetype 決定武器類型專精。 */
export function weaponModsFrom(stats: PlayerStats, archetype: string | null, out: WeaponMods): void {
  const cls = archetype === null ? null : weaponClassOf(archetype);
  out.damage = cls === null ? 1 : stats.get(WEAPON_CLASS_STAT[cls]);
  out.crit = stats.get('weaponCrit');
  out.recoil = stats.get('weaponRecoil');
  out.spread = stats.get('weaponSpread');
  out.adsTime = 1 / stats.get('weaponAdsSpeed');
  out.swapTime = 1 / stats.get('weaponSwapSpeed');
  out.reloadTime = 1 / stats.get('weaponReloadSpeed');
  out.mag = stats.get('weaponMagazine');
}

/** 節點升 1 級的數值變化（介面用；滿級時 next 等於 now）。 */
export interface SkillStatRow {
  stat: PlayerStatId;
  label: string;
  unit: string;
  now: number;
  next: number;
  lowerBetter: boolean;
}

export function previewSkill(stats: PlayerStats, def: Readonly<SkillNodeDef>, rank: number): SkillStatRow[] {
  const next = nodeMods(def, Math.min(def.maxRank, rank + 1));
  return (def.mods ?? []).map((m) => {
    const info = PLAYER_STAT_INFO[m.stat];
    return {
      stat: m.stat,
      label: info.label,
      unit: info.unit,
      now: stats.get(m.stat),
      next: stats.preview(m.stat, { [skillSource(def.id)]: { layer: 'skill', mods: next } }),
      lowerBetter: info.lowerBetter === true,
    };
  });
}
