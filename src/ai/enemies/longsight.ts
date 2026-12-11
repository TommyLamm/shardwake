// 長眼 Longsight（M3-02）：三足狙擊機。在 26–48 m 外找有視線的位置，雷射瞄準 1.2 s（紅色瞄準線一路追蹤玩家，
// 出手前 0.35 s 鎖定：線變粗、閃爍、鎖定音），射出高速軌道彈（45）；射擊後一定換位，玩家靠近到 14 m 內就後退。
// 弱點：透鏡（頭部前方的橘色鏡片，×2）。
// 克制：瞄準時滑鏟或跑到掩體後斷開視線；鎖定音一響就橫移或 Dash（鎖定後不追蹤）；用抓鉤、二段跳拉近距離，逼它換位時打透鏡。
import { attack, type EnemyDef } from '@/ai/EnemyDef';
import { BODY_DARK, TRIM_GREY, WEAK_ORANGE, ballHit, boxHit, brainDef, capsuleHit, movementDef, part, perceptionDef } from '@/ai/enemies/common';

export const LONGSIGHT_GLOW = 0xff2d55;

export const LONGSIGHT: EnemyDef = {
  id: 'longsight',
  name: '長眼',
  role: '狙擊：雷射瞄準預警 1.2 s，射擊後換位',
  locomotion: 'ground',
  defense: { shield: 70, armor: 0, hull: 100, shieldRegenDelay: 5, shieldRegenRate: 20 },
  perception: perceptionDef({ sightRange: 75, fovDeg: 80, fovVerticalDeg: 90, closeRange: 6, reactionTime: 0.75, farReactionMult: 1.6, memoryTime: 7, hearingMult: 0.9, eyeHeight: 2.05 }),
  movement: movementDef({ speed: 4, combatSpeed: 4.6, acceleration: 14, turnRate: 240, radius: 0.45, height: 2.3, centerY: 1.5 }),
  brain: brainDef({
    preferredMin: 26,
    preferredMax: 48,
    coverWeight: 0.8,
    flankWeight: 0.3,
    losWeight: 1.6,
    coverOnShieldBreak: true,
    coverTime: 2,
    retreatHealth: 0.4,
    repositionMin: 4,
    repositionMax: 7,
    patrolRadius: 8,
    searchTime: 5,
    relocateAfterAttack: true,
    kiteDistance: 14,
  }),
  attacks: [
    attack({
      id: 'rail',
      name: '軌道狙擊',
      kind: 'projectile',
      damage: 45,
      rangeMin: 6,
      rangeMax: 75,
      cooldown: 3.2,
      projectileSpeed: 150,
      projectileRadius: 0.12,
      projectileLifetime: 0.8,
      burst: 1,
      spreadDeg: 0.12,
      lead: 0,
      recover: 0.5,
      trail: 7,
      fireSound: 'enemy.rail',
      muzzle: [0.24, 1.95, -1.3],
      telegraph: { kind: 'laser', duration: 1.2, lockTime: 0.35, color: LONGSIGHT_GLOW },
    }),
  ],
  hitboxes: [
    capsuleHit('mast', 'body', 0.25, 0.35, [0, 1.6, 0]),
    boxHit('legs', 'body', [0.35, 0.55, 0.3], [0, 0.6, 0.05], 0.7),
    boxHit('head', 'body', [0.21, 0.16, 0.25], [0, 2.05, 0.02]),
    ballHit('lens', 'crit', 0.13, [0, 2.05, -0.3], 2),
  ],
  visual: {
    bodyColor: BODY_DARK,
    trimColor: TRIM_GREY,
    glowColor: LONGSIGHT_GLOW,
    weakColor: WEAK_ORANGE,
    parts: [
      // 三足（左前、右前、後）與腳。
      part('box', [0.1, 1.2, 0.1], [-0.3, 0.6, -0.12], 'trim', 'legL'),
      part('box', [0.2, 0.06, 0.24], [-0.3, 0.03, -0.16], 'trim', 'legL'),
      part('box', [0.1, 1.2, 0.1], [0.3, 0.6, -0.12], 'trim', 'legR'),
      part('box', [0.2, 0.06, 0.24], [0.3, 0.03, -0.16], 'trim', 'legR'),
      part('box', [0.1, 1.2, 0.1], [0, 0.6, 0.32], 'trim', 'legBL'),
      part('box', [0.2, 0.06, 0.24], [0, 0.03, 0.36], 'trim', 'legBL'),
      part('cylinder', [0.5, 0.22, 0.5], [0, 1.25, 0], 'trim', 'bob'),
      part('box', [0.36, 0.6, 0.36], [0, 1.62, 0], 'body', 'bob'),
      part('box', [0.24, 0.3, 0.14], [0, 1.6, 0.24], 'trim', 'bob'),
      // 頭：鏡頭外殼、透鏡（弱點）與鏡圈、長槍管與槍口、尾翼、天線。
      part('box', [0.42, 0.32, 0.5], [0, 2.05, 0], 'body', 'head'),
      part('cylinder', [0.22, 0.08, 0.22], [0, 2.05, -0.28], 'weak', 'head', [90, 0, 0]),
      part('torus', [0.3, 0.05, 0.3], [0, 2.05, -0.27], 'trim', 'head', [90, 0, 0]),
      part('box', [0.1, 0.1, 1.4], [0.24, 1.95, -0.55], 'trim', 'head'),
      part('box', [0.06, 0.06, 0.04], [0.24, 1.95, -1.27], 'glow', 'head'),
      part('box', [0.04, 0.3, 0.3], [-0.24, 2.1, 0.2], 'trim', 'head'),
      part('box', [0.03, 0.4, 0.03], [0, 2.42, 0.15], 'glow', 'head'),
    ],
  },
  loot: 'enemy',
  lootChance: 1,
};
