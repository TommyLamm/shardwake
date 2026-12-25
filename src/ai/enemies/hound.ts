// 獵犬 Hound（M3-02）：四足突擊機。高速直線追向玩家（交戰速度 8.5 m/s：比跑步快、比衝刺慢），
// 4–11 m 內預警 0.6 s（玩家腳下出現紅色落點圈、身體下蹲）後跳撲；貼身時咬擊（小範圍、預警 0.4 s）。跳撲落地後收招 0.9 s。
// 弱點：背部散熱口（從上方或後上方打；×1.5）。
// 克制：看到落點圈就 Dash、滑鏟離開或跳起（落地範圍可跳過 0.9 m）；落地收招時繞到後面或跳起往下打散熱口；
// 衝刺與滑鏟可以甩開它。
import { attack, type EnemyDef } from '@/ai/EnemyDef';
import { boxHit, brainDef, movementDef, perceptionDef } from '@/ai/enemies/common';
import { houndVisual } from '@/ai/warden/models/hound';

export const HOUND_GLOW = 0xff3b5c;

export const HOUND: EnemyDef = {
  id: 'hound',
  name: '獵犬',
  role: '四足突擊：高速接近、跳撲近戰',
  locomotion: 'ground',
  defense: { shield: 0, armor: 50, hull: 140, shieldRegenDelay: 5, shieldRegenRate: 0 },
  perception: perceptionDef({ sightRange: 40, fovDeg: 140, closeRange: 6, reactionTime: 0.45, farReactionMult: 2, memoryTime: 7, hearingMult: 1.3, eyeHeight: 0.95 }),
  movement: movementDef({ speed: 5.5, combatSpeed: 8.5, acceleration: 24, turnRate: 300, radius: 0.55, height: 1.15, centerY: 0.8 }),
  brain: brainDef({ preferredMin: 3, preferredMax: 8, flankWeight: 1.2, repositionMin: 0.5, repositionMax: 0.9, patrolRadius: 12, searchTime: 4, chase: true }),
  attacks: [
    attack({
      id: 'pounce',
      name: '跳撲',
      kind: 'leap',
      damage: 26,
      rangeMin: 3.5,
      rangeMax: 11,
      cooldown: 3.2,
      radius: 2,
      edgeMult: 0.6,
      jumpClear: 0.9,
      leapTime: 0.42,
      leapHeight: 1.3,
      recover: 0.9,
      telegraph: { kind: 'ground', duration: 0.6, lockTime: 0, color: HOUND_GLOW },
      weight: 2,
    }),
    attack({
      id: 'bite',
      name: '咬擊',
      kind: 'slam',
      damage: 12,
      rangeMin: 0,
      rangeMax: 2.6,
      cooldown: 1.3,
      radius: 2.1,
      edgeMult: 0.7,
      jumpClear: 1,
      target: 'self',
      recover: 0.3,
      telegraph: { kind: 'ground', duration: 0.4, lockTime: 0, color: HOUND_GLOW },
      weight: 1,
    }),
  ],
  hitboxes: [
    boxHit('body', 'body', [0.3, 0.22, 0.75], [0, 0.8, -0.05]),
    { id: 'head', zone: 'body', multiplier: 1, shape: 'ball', size: [0.22, 0, 0], offset: [0, 0.9, -0.9] },
    boxHit('legs', 'body', [0.3, 0.3, 0.6], [0, 0.3, 0], 0.7),
    boxHit('vents', 'crit', [0.2, 0.08, 0.3], [0, 1.1, 0.22], 1.5),
  ],
  visual: { ...houndVisual(), boltColor: HOUND_GLOW },
  loot: 'enemy',
  lootChance: 0.8,
};
