// 蟎雷 Mite（M3-02）：自爆小機。成群衝向玩家（交戰速度 9 m/s，衝刺 10.5 m/s 甩得掉），
// 2.4 m 內停下並引爆：預警 0.6 s（腳下紅橘色範圍圈、核心越閃越快、急促嗶聲），之後爆炸（半徑 3.2 m）並自毀（不掉落）。
// 弱點：一擊即毀（機體 1）；頂部的黃色核心算爆頭（爆頭回饋）。
// 克制：遠距離掃掉；被追上時跳起或二段跳（範圍可跳過 1.1 m）、Dash 或滑鏟出圈；衝刺與滑鏟拉開距離。
import { attack, type EnemyDef } from '@/ai/EnemyDef';
import { BODY_GRAPHITE, TRIM_STEEL, ballHit, brainDef, movementDef, part, perceptionDef } from '@/ai/enemies/common';

export const MITE_GLOW = 0xff4a1a;
export const MITE_CORE = 0xffd21a;

export const MITE: EnemyDef = {
  id: 'mite',
  name: '蟎雷',
  role: '自爆：成群衝鋒，接近後爆炸',
  locomotion: 'ground',
  defense: { shield: 0, armor: 0, hull: 1, shieldRegenDelay: 5, shieldRegenRate: 0 },
  perception: perceptionDef({ sightRange: 40, fovDeg: 220, fovVerticalDeg: 140, closeRange: 10, reactionTime: 0.3, farReactionMult: 1.5, memoryTime: 6, hearingMult: 1.4, eyeHeight: 0.45 }),
  movement: movementDef({ speed: 5, combatSpeed: 9, acceleration: 30, turnRate: 540, radius: 0.35, height: 0.55, centerY: 0.4 }),
  brain: brainDef({ preferredMin: 0, preferredMax: 1, flankWeight: 0.4, repositionMin: 0.25, repositionMax: 0.45, patrolRadius: 8, searchTime: 3, chase: true }),
  attacks: [
    attack({
      id: 'detonate',
      name: '自爆',
      kind: 'slam',
      damage: 34,
      rangeMin: 0,
      rangeMax: 2.4,
      cooldown: 0,
      radius: 3.2,
      edgeMult: 0.45,
      jumpClear: 1.1,
      target: 'self',
      selfDestruct: true,
      moveMult: 0,
      telegraph: { kind: 'ground', duration: 0.6, lockTime: 0, color: MITE_GLOW, sound: 'enemy.arm' },
    }),
  ],
  hitboxes: [ballHit('body', 'body', 0.34, [0, 0.4, 0]), ballHit('core', 'crit', 0.15, [0, 0.6, 0])],
  visual: {
    bodyColor: BODY_GRAPHITE,
    trimColor: TRIM_STEEL,
    glowColor: MITE_GLOW,
    weakColor: MITE_CORE,
    parts: [
      part('sphere', [0.55, 0.32, 0.6], [0, 0.4, 0], 'body', 'bob'),
      part('sphere', [0.26, 0.18, 0.26], [0, 0.56, 0], 'weak', 'bob'),
      part('box', [0.3, 0.05, 0.04], [0, 0.42, -0.3], 'glow', 'bob'),
      part('cylinder', [0.62, 0.08, 0.62], [0, 0.3, 0], 'trim', 'bob'),
      part('box', [0.07, 0.34, 0.07], [-0.27, 0.17, -0.18], 'trim', 'legFL'),
      part('box', [0.07, 0.34, 0.07], [0.27, 0.17, -0.18], 'trim', 'legFR'),
      part('box', [0.07, 0.34, 0.07], [-0.27, 0.17, 0.18], 'trim', 'legBL'),
      part('box', [0.07, 0.34, 0.07], [0.27, 0.17, 0.18], 'trim', 'legBR'),
    ],
  },
  loot: 'enemy',
  lootChance: 0.2,
};
