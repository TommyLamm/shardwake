// 生態區的敵人變體（M5-04a）：遭遇戰資料產生後，把一部分名額換成這一區的變體。
// 不消耗亂數；沒有設定變體的生態區（晴空市區）原樣回傳同一個物件。變體的威脅值與原型相同（EncounterDef.ENEMY_THREAT），預算不變。
import type { ParamSpec } from '@/debug/DebugPanel';
import type { EncounterDef } from '@/encounters/EncounterDef';

export interface VariantConfig {
  /** 換成變體的比例（0–1）：抽選池依權重拆分；固定成員依數量四捨五入。 */
  share: number;
}

export const VARIANT_CONFIG: VariantConfig = { share: 0.5 };
export const VARIANT_PANEL: Partial<Record<keyof VariantConfig, ParamSpec>> = { share: { label: '變體比例', min: 0, max: 1, step: 0.05 } };

/** 生態區 → 原型 id → 變體 id。 */
export const BIOME_VARIANTS: Readonly<Partial<Record<string, Readonly<Partial<Record<string, string>>>>>> = {
  coolantCore: { mite: 'frostMite', sentinel: 'frostSentinel' },
  forgeWorks: { hound: 'slagHound', bulwark: 'slagBulwark' },
  domeGarden: { stinger: 'pollenStinger', hound: 'thornHound' },
};

export function applyEnemyVariants(def: EncounterDef, biome: string, cfg: Readonly<VariantConfig> = VARIANT_CONFIG): EncounterDef {
  const map = BIOME_VARIANTS[biome];
  const share = Math.min(1, Math.max(0, cfg.share));
  if (!map || share === 0) return def;
  const split = (list: [string, number][], whole: boolean): [string, number][] =>
    list.flatMap(([id, n]): [string, number][] => {
      const v = map[id];
      if (!v) return [[id, n]];
      const b = whole ? Math.round(n * share) : n * share;
      const out: [string, number][] = [];
      if (n - b > 0) out.push([id, n - b]);
      if (b > 0) out.push([v, b]);
      return out;
    });
  return {
    ...def,
    waves: def.waves.map((w) => ({
      ...w,
      composition: {
        ...w.composition,
        ...(w.composition.members ? { members: split(w.composition.members, true) } : {}),
        ...(w.composition.pool ? { pool: split(w.composition.pool, false) } : {}),
      },
    })),
  };
}