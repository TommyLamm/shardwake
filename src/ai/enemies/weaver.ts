// 織網者 Weaver（M3-02）：浮游支援機。躲在隊伍後方（16–26 m，玩家靠近 10 m 內就退），
// 蓄力 0.7 s（薄荷色光束連向同伴）替 18 m 內最多 3 個同伴加 80 護盾 10 秒（同伴外面罩一層護盾泡泡）；
// 蓄力 0.9 s 後在下方地面部署砲台（同時最多 2 座，28 秒後或織網者被擊毀時停機）；空檔時射兩發針彈。
// 織網者被擊毀時，它給的護盾立即消失。
// 弱點：護盾發生器（機身下方的橘色球，×1.75）。
// 克制：先殺它（護盾與砲台跟著沒了）；它高掛在後方，用抓鉤、二段跳與噴射接近，從下方打發生器。
import { attack, type EnemyDef } from '@/ai/EnemyDef';
import { ballHit, boxHit, brainDef, movementDef, perceptionDef } from '@/ai/enemies/common';
import { turretVisual, weaverVisual } from '@/ai/warden/models/weaver';

export const WEAVER_GLOW = 0x2dffb0;

/** 織網者部署的砲台（固定式，不算 7 種之一；不掉落）。 */
export const WEAVER_TURRET: EnemyDef = {
  id: 'weaver-turret',
  name: '織網砲台',
  role: '織網者部署的固定砲台',
  locomotion: 'ground',
  stationary: true,
  lifetime: 28,
  defense: { shield: 0, armor: 30, hull: 50, shieldRegenDelay: 5, shieldRegenRate: 0 },
  perception: perceptionDef({ sightRange: 40, fovDeg: 360, fovVerticalDeg: 140, closeRange: 8, reactionTime: 0.4, farReactionMult: 1.5, memoryTime: 5, eyeHeight: 0.82 }),
  movement: movementDef({ speed: 0.1, combatSpeed: 0.1, acceleration: 1, turnRate: 180, radius: 0.4, height: 1.1, centerY: 0.7 }),
  brain: brainDef({ preferredMin: 0, preferredMax: 40, flankWeight: 0, repositionMin: 99, repositionMax: 99, patrolRadius: 0, searchTime: 2 }),
  attacks: [
    attack({
      id: 'burst',
      name: '砲台連射',
      kind: 'projectile',
      damage: 5,
      rangeMin: 0,
      rangeMax: 38,
      cooldown: 1.8,
      projectileSpeed: 30,
      projectileRadius: 0.14,
      projectileLifetime: 2,
      burst: 3,
      burstInterval: 0.12,
      spreadDeg: 2.5,
      lead: 0.2,
      fireSound: 'enemy.needle',
      muzzle: [0, 0.8, -0.64],
    }),
  ],
  hitboxes: [
    boxHit('head', 'body', [0.22, 0.14, 0.22], [0, 0.8, 0]),
    boxHit('base', 'body', [0.3, 0.33, 0.3], [0, 0.33, 0], 0.8),
    ballHit('core', 'crit', 0.1, [0, 0.8, 0.24], 1.5),
  ],
  visual: { ...turretVisual(), boltColor: WEAVER_GLOW },
  loot: null,
};

export const WEAVER: EnemyDef = {
  id: 'weaver',
  name: '織網者',
  role: '支援：替友軍上護盾、部署砲台',
  locomotion: 'flying',
  defense: { shield: 100, armor: 0, hull: 130, shieldRegenDelay: 3.5, shieldRegenRate: 30 },
  perception: perceptionDef({ sightRange: 50, fovDeg: 220, fovVerticalDeg: 160, closeRange: 8, reactionTime: 0.6, farReactionMult: 2, memoryTime: 7, eyeHeight: 0 }),
  movement: movementDef({ speed: 5, combatSpeed: 5.5, acceleration: 10, turnRate: 200, radius: 0.6, height: 1.2, flyHeightMin: 3.5, flyHeightMax: 6.5, centerY: 0 }),
  brain: brainDef({
    preferredMin: 16,
    preferredMax: 26,
    coverWeight: 1.4,
    flankWeight: 0,
    losWeight: 0.4,
    coverOnShieldBreak: true,
    coverTime: 2.5,
    retreatHealth: 0.35,
    repositionMin: 2.5,
    repositionMax: 4,
    kiteDistance: 10,
  }),
  attacks: [
    attack({
      id: 'ward',
      name: '護盾編織',
      kind: 'ward',
      damage: 0,
      rangeMin: 0,
      rangeMax: 60,
      cooldown: 7,
      radius: 18,
      wardShield: 80,
      wardTime: 10,
      wardTargets: 3,
      recover: 0.4,
      muzzle: [0, 0, 0],
      telegraph: { kind: 'charge', duration: 0.7, lockTime: 0, color: WEAVER_GLOW },
      weight: 3,
    }),
    attack({
      id: 'deploy',
      name: '部署砲台',
      kind: 'deploy',
      damage: 0,
      rangeMin: 0,
      rangeMax: 60,
      cooldown: 11,
      deployDef: WEAVER_TURRET,
      deployMax: 2,
      deployDistance: 3,
      recover: 0.5,
      muzzle: [0, -0.5, 0],
      telegraph: { kind: 'charge', duration: 0.9, lockTime: 0, color: WEAVER_GLOW },
      weight: 2,
    }),
    attack({
      id: 'needle',
      name: '針彈',
      kind: 'projectile',
      damage: 6,
      rangeMin: 0,
      rangeMax: 35,
      cooldown: 2.2,
      projectileSpeed: 28,
      projectileRadius: 0.14,
      projectileLifetime: 2.2,
      burst: 2,
      burstInterval: 0.15,
      spreadDeg: 2,
      lead: 0.2,
      fireSound: 'enemy.needle',
      muzzle: [0, 0.08, -0.42],
      weight: 1,
    }),
  ],
  hitboxes: [ballHit('core', 'body', 0.42, [0, 0, 0]), ballHit('generator', 'crit', 0.2, [0, -0.5, 0], 1.75)],
  visual: { ...weaverVisual(), boltColor: WEAVER_GLOW },
  loot: 'enemy',
  lootChance: 1,
};
