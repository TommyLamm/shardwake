import { t, type StringKey } from '@/i18n';
import { MISSION_FLOW_CONFIG, type ModifierConfig, type ModifierId } from '@/missions/flow/config';

/** 終端、每週挑戰與下潛預覽共用同一組修飾詞數值。 */
export function modifierText(id: ModifierId, m: ModifierConfig = MISSION_FLOW_CONFIG.modifiers): string {
  const value = {
    lowGravity: m.lowGravity.gravityScale,
    eliteSurge: m.eliteSurge.otherWaveElites,
    shieldBoost: m.shieldBoost.shieldMult,
    timeLimit: +(m.timeLimit.seconds / 60).toFixed(2),
    frenzy: m.frenzy.damageMult,
    attrition: m.attrition.respawns,
  };
  return t(`mission.modDesc.${id}` as StringKey, {
    v: value[id], last: m.eliteSurge.lastWaveElites, armor: m.shieldBoost.armorMult, speed: m.frenzy.speedMult,
  });
}

export function describeModifier(id: ModifierId): string {
  return `${t(`mission.mod.${id}` as StringKey)}（${modifierText(id)}）`;
}
