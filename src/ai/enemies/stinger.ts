// 蜂刺 Stinger（M3-02）：小型飛行機。成群繞著玩家飛（每隻固定一個繞行方向），邊繞邊掃射；冷卻好了就蓄力 0.5 s 後俯衝穿過玩家。
// 弱點：血量低、護盾少；前方的感測眼是弱點。
// 克制：俯衝是直線、出手前蓄力（黃光 + 上行音）→ 往側面移動或 Dash 就閃過；繞飛時速度快但很脆，連發或散彈一下就掉。
import { attack, type EnemyDef } from '@/ai/EnemyDef';
import { BODY_GRAPHITE, TRIM_STEEL, WEAK_ORANGE, ballHit, brainDef, mirror, movementDef, part, perceptionDef } from '@/ai/enemies/common';

export const STINGER_GLOW = 0xffd21a;

export const STINGER: EnemyDef = {
  id: 'stinger',
  name: '蜂刺',
  role: '小型飛行：成群繞飛掃射、俯衝',
  locomotion: 'flying',
  defense: { shield: 20, armor: 0, hull: 45, shieldRegenDelay: 3, shieldRegenRate: 15 },
  perception: perceptionDef({ sightRange: 50, fovDeg: 200, fovVerticalDeg: 160, closeRange: 8, reactionTime: 0.35, farReactionMult: 1.8, memoryTime: 5, hearingMult: 1.2, eyeHeight: 0.05 }),
  movement: movementDef({ speed: 10, combatSpeed: 11, acceleration: 22, turnRate: 420, radius: 0.45, height: 0.6, flyHeightMin: 3, flyHeightMax: 7, centerY: 0 }),
  brain: brainDef({ preferredMin: 8, preferredMax: 16, flankWeight: 0.6, losWeight: 1.2, repositionMin: 0.7, repositionMax: 1.3, patrolRadius: 12, searchTime: 3, orbitStep: 55 }),
  attacks: [
    attack({
      id: 'strafe',
      name: '掃射',
      kind: 'projectile',
      damage: 4,
      rangeMin: 0,
      rangeMax: 30,
      cooldown: 1.6,
      projectileSpeed: 34,
      projectileRadius: 0.12,
      projectileLifetime: 2,
      burst: 4,
      burstInterval: 0.09,
      spreadDeg: 3,
      lead: 0.2,
      muzzle: [0, -0.16, -0.62],
      moveMult: 1,
      fireSound: 'enemy.needle',
      trail: 1.2,
      weight: 2,
    }),
    attack({
      id: 'dive',
      name: '俯衝',
      kind: 'dive',
      damage: 14,
      rangeMin: 5,
      rangeMax: 18,
      cooldown: 4.5,
      radius: 0.9,
      diveSpeed: 24,
      diveTime: 0.9,
      recover: 0.4,
      muzzle: [0, 0, -0.62],
      telegraph: { kind: 'charge', duration: 0.5, lockTime: 0, color: STINGER_GLOW },
      weight: 1,
    }),
  ],
  hitboxes: [ballHit('body', 'body', 0.42, [0, 0, 0]), ballHit('sensor', 'crit', 0.13, [0, 0.05, -0.62])],
  visual: {
    bodyColor: BODY_GRAPHITE,
    trimColor: TRIM_STEEL,
    glowColor: STINGER_GLOW,
    weakColor: WEAK_ORANGE,
    parts: [
      part('sphere', [0.5, 0.42, 0.9], [0, 0, 0.08], 'body', 'bob'),
      part('sphere', [0.42, 0.38, 0.42], [0, 0.02, -0.4], 'body', 'bob'),
      part('sphere', [0.2, 0.14, 0.1], [0, 0.06, -0.62], 'weak', 'bob'),
      part('cone', [0.16, 0.55, 0.16], [0, -0.02, 0.62], 'trim', 'bob', [90, 0, 0]),
      part('sphere', [0.09, 0.09, 0.09], [0, -0.02, 0.9], 'glow', 'bob'),
      part('box', [0.54, 0.08, 0.1], [0, 0.02, 0.18], 'trim', 'bob'),
      part('box', [0.5, 0.08, 0.1], [0, 0.01, 0.36], 'trim', 'bob'),
      ...mirror('box', [0.08, 0.08, 0.32], [0.18, -0.16, -0.42], 'trim', 'bob'),
      part('box', [0.3, 0.04, 0.05], [0, -0.17, -0.2], 'glow', 'bob'),
      ...mirror('box', [0.72, 0.02, 0.28], [0.5, 0.2, -0.12], 'trim', 'flapL', 'flapR'),
      ...mirror('box', [0.56, 0.02, 0.2], [0.42, 0.17, 0.12], 'trim', 'flapL', 'flapR'),
    ],
  },
  loot: 'enemy',
  lootChance: 0.35,
};
