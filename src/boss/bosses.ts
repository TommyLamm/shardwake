// 生態區 → Boss（M5-04a）。沒有生態區的關卡（訓練場）與沒有登記的生態區用守門者。
import type { BossDef } from '@/boss/BossDef';
import { CAST_COLOSSUS } from '@/boss/castColossus';
import { FROST_VEIN } from '@/boss/frostVein';
import { GATEKEEPER } from '@/boss/gatekeeper';
import { SPROUT_MIND } from '@/boss/sproutMind';

export const BIOME_BOSSES: Readonly<Record<string, BossDef>> = { skyCity: GATEKEEPER, coolantCore: FROST_VEIN, forgeWorks: CAST_COLOSSUS, domeGarden: SPROUT_MIND };

export function bossForBiome(biome: string | null | undefined): BossDef {
  return (biome && Object.hasOwn(BIOME_BOSSES, biome) ? BIOME_BOSSES[biome] : undefined) ?? GATEKEEPER;
}