// 哨兵 Sentinel（M3-02）：標準步兵機（雙足）。保持中距離點射（三連發）；護盾被打破就找掩體，掩體裡可探頭射擊；
// 玩家在中距離時丟手雷（拋物線，落點從出手起就有橘色範圍圈）。
// 弱點：頭部感測器（爆頭）。
// 克制：手雷飛行 + 引信約 1.4 s，看到落點圈就滑鏟或 Dash 離開；三連發有預判但彈速中等，橫向跑動或跑牆就能閃掉大半；
// 躲在掩體後時用跑牆、抓鉤繞到側面打頭。
import { attack, type EnemyDef } from '@/ai/EnemyDef';
import { ballHit, brainDef, capsuleHit, movementDef, perceptionDef } from '@/ai/enemies/common';
import { sentinelVisual } from '@/ai/warden/models/sentinel';

export const SENTINEL_GLOW = 0x22e4ff;
export const GRENADE_COLOR = 0xff8a1a;

export const SENTINEL: EnemyDef = {
  id: 'sentinel',
  name: '哨兵',
  role: '標準步兵：找掩體、點射、丟手雷',
  locomotion: 'ground',
  defense: { shield: 60, armor: 0, hull: 120, shieldRegenDelay: 4, shieldRegenRate: 25 },
  perception: perceptionDef({ sightRange: 45, fovDeg: 110, closeRange: 5, reactionTime: 0.55, farReactionMult: 2.2, memoryTime: 6, eyeHeight: 1.72 }),
  movement: movementDef({ speed: 4.2, combatSpeed: 4, acceleration: 16, turnRate: 360, radius: 0.45, height: 1.9, centerY: 1.1 }),
  brain: brainDef({
    preferredMin: 10,
    preferredMax: 22,
    coverWeight: 1.2,
    flankWeight: 0.5,
    losWeight: 1,
    coverOnShieldBreak: true,
    coverTime: 2.5,
    retreatHealth: 0.3,
    repositionMin: 2.5,
    repositionMax: 4.5,
  }),
  attacks: [
    attack({
      id: 'burst',
      name: '三連發',
      kind: 'projectile',
      damage: 7,
      rangeMin: 0,
      rangeMax: 40,
      cooldown: 1.5,
      projectileSpeed: 32,
      projectileRadius: 0.18,
      projectileLifetime: 2.5,
      burst: 3,
      burstInterval: 0.13,
      spreadDeg: 2.2,
      lead: 0.3,
      muzzle: [0.38, 1.3, -0.96],
      weight: 3,
    }),
    attack({
      id: 'grenade',
      name: '手雷',
      kind: 'lob',
      damage: 30,
      rangeMin: 6,
      rangeMax: 26,
      cooldown: 7,
      radius: 3.2,
      edgeMult: 0.4,
      lobTime: 1.05,
      fuse: 0.35,
      scatter: 0.6,
      lead: 0.4,
      projectileRadius: 0.14,
      trail: 0.8,
      muzzle: [-0.4, 1.22, -0.46],
      telegraph: { kind: 'charge', duration: 0.45, lockTime: 0, color: GRENADE_COLOR },
      weight: 1.2,
    }),
  ],
  hitboxes: [
    capsuleHit('torso', 'body', 0.33, 0.2, [0, 1.2, 0]),
    capsuleHit('legs', 'body', 0.22, 0.22, [0, 0.48, 0], 0.8),
    ballHit('sensor', 'crit', 0.17, [0, 1.73, -0.03]),
  ],
  visual: { ...sentinelVisual(), boltColor: SENTINEL_GLOW },
  loot: 'enemy',
  lootChance: 0.9,
};
