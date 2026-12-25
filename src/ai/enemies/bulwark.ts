// 堡壘 Bulwark（M3-02）：重裝履帶機。正面能量盾（120° 內的傷害 × 0.1，狀態持續傷害照算）；
// 中遠距離：蓄力 0.8 s 後火箭齊射 4 發（每發落點都有紅色範圍圈，飛行 1.3 s，會追著玩家的預判位置）、肩砲三連發（蓄力 0.5 s）；
// 近距離：預警 1.0 s 的震地（半徑 6.5 m），震地的預警到收招期間能量盾放下。轉向很慢（75°/s）。
// 弱點：背部核心（×2）、側面（沒有能量盾）。
// 克制：用 Dash、抓鉤、跑牆繞到側面與背後（它轉不過來）；火箭看落點圈持續移動；震地時跳起（可跳過 1.0 m）或 Dash 出圈，
// 震地的預警與收招期間正面也打得進去。
import { attack, type EnemyDef } from '@/ai/EnemyDef';
import { ballHit, boxHit, brainDef, movementDef, perceptionDef } from '@/ai/enemies/common';
import { bulwarkVisual } from '@/ai/warden/models/bulwark';

export const BULWARK_GLOW = 0xffc21a;
export const BULWARK_SHIELD = 0x3fd8ff;
export const ROCKET_COLOR = 0xff3a2a;
export const QUAKE_COLOR = 0xff7a1a;

export const BULWARK: EnemyDef = {
  id: 'bulwark',
  name: '堡壘',
  role: '重裝：正面能量盾、火箭齊射、震地',
  locomotion: 'ground',
  dragMult: 0.35,
  defense: { shield: 0, armor: 380, hull: 420, shieldRegenDelay: 5, shieldRegenRate: 0 },
  perception: perceptionDef({ sightRange: 45, fovDeg: 120, closeRange: 7, reactionTime: 0.8, farReactionMult: 2, memoryTime: 8, hearingMult: 0.8, eyeHeight: 2.5 }),
  movement: movementDef({ speed: 2.6, combatSpeed: 2.8, acceleration: 8, turnRate: 75, radius: 1, height: 2.8, centerY: 1.5 }),
  brain: brainDef({ preferredMin: 6, preferredMax: 18, flankWeight: 0.1, losWeight: 1.2, repositionMin: 3, repositionMax: 5, patrolRadius: 6, searchTime: 5 }),
  frontShield: { arcDeg: 120, damageMult: 0.1 },
  attacks: [
    attack({
      id: 'salvo',
      name: '火箭齊射',
      kind: 'lob',
      damage: 16,
      rangeMin: 8,
      rangeMax: 40,
      cooldown: 6.5,
      burst: 4,
      burstInterval: 0.22,
      radius: 2.6,
      edgeMult: 0.5,
      lobTime: 1.3,
      fuse: 0.1,
      scatter: 2.4,
      lead: 0.6,
      projectileRadius: 0.16,
      trail: 2.2,
      muzzle: [-0.98, 2.42, -0.38],
      telegraph: { kind: 'charge', duration: 0.8, lockTime: 0, color: ROCKET_COLOR },
      weight: 1.5,
    }),
    attack({
      id: 'cannon',
      name: '肩砲',
      kind: 'projectile',
      damage: 9,
      rangeMin: 0,
      rangeMax: 30,
      cooldown: 2.8,
      projectileSpeed: 26,
      projectileRadius: 0.22,
      projectileLifetime: 2.5,
      burst: 3,
      burstInterval: 0.25,
      spreadDeg: 2.5,
      lead: 0.25,
      muzzle: [0.98, 2.4, -0.42],
      telegraph: { kind: 'charge', duration: 0.5, lockTime: 0, color: BULWARK_GLOW },
      weight: 1,
    }),
    attack({
      id: 'quake',
      name: '震地',
      kind: 'slam',
      damage: 42,
      rangeMin: 0,
      rangeMax: 6.5,
      cooldown: 5.5,
      radius: 6.5,
      edgeMult: 0.4,
      jumpClear: 1,
      target: 'self',
      recover: 1.1,
      dropsShield: true,
      telegraph: { kind: 'ground', duration: 1, lockTime: 0, color: QUAKE_COLOR },
      weight: 2,
    }),
  ],
  hitboxes: [
    boxHit('hull', 'body', [0.65, 0.5, 0.65], [0, 1.1, 0.05]),
    boxHit('upper', 'body', [0.8, 0.42, 0.5], [0, 1.95, 0]),
    boxHit('treads', 'body', [0.85, 0.3, 0.85], [0, 0.3, 0], 0.7),
    boxHit('head', 'body', [0.3, 0.18, 0.28], [0, 2.5, -0.2]),
    ballHit('core', 'crit', 0.28, [0, 1.9, 0.64], 2),
  ],
  visual: { ...bulwarkVisual(), boltColor: BULWARK_GLOW, shieldColor: BULWARK_SHIELD },
  loot: 'enemy',
  lootChance: 1,
};
