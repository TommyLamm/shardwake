// 敵人陣容（M3-02）的共用工具：感知、決策、移動的預設值與部件、受擊範圍的簡寫，以及統一的顏色語言。
//
// 顏色語言（M2-00 亮度定標與可讀性規則）：
//   機體 石墨／深灰（受光亮度遠低於 Bloom 閾值的 70%），飾條 中灰；在白牆與天空前剪影清楚。
//   眼睛與發光部件：每種敵人一個飽和色相（玩家遠遠就能分辨種類）；發光強度由 EnemyVisuals 依 calibratedGlow 定標（≥ 閾值 2 倍）。
//   弱點：一律是熱橘色（WEAK_ORANGE），「橘色發光 = 打這裡」；蟎雷的核心是黃色（整隻一擊即毀）。
//   預警：飽和色加深色核心或描邊（TelegraphVisuals），與該敵人的眼睛同色系，地面範圍有清楚的外圈。
import type { BrainDef, HitboxDef, MovementDef, PartAnim, PartMaterial, PartShape, PerceptionDef, Vec3T, VisualPart } from '@/ai/EnemyDef';

export const BODY_GRAPHITE = 0x23272e;
export const BODY_DARK = 0x2a2f38;
export const TRIM_GREY = 0x56606e;
export const TRIM_STEEL = 0x4b5462;
export const WEAK_ORANGE = 0xff8a1a;

export function perceptionDef(p: Partial<PerceptionDef> = {}): PerceptionDef {
  return {
    sightRange: 45,
    fovDeg: 110,
    fovVerticalDeg: 120,
    closeRange: 5,
    reactionTime: 0.55,
    farReactionMult: 2,
    memoryTime: 6,
    hearingMult: 1,
    eyeHeight: 1.6,
    ...p,
  };
}

export function brainDef(p: Partial<BrainDef> = {}): BrainDef {
  return {
    preferredMin: 10,
    preferredMax: 20,
    coverWeight: 0,
    flankWeight: 0.5,
    losWeight: 1,
    coverOnShieldBreak: false,
    coverTime: 2,
    retreatHealth: 0,
    repositionMin: 2.5,
    repositionMax: 4.5,
    patrolRadius: 10,
    searchTime: 4,
    ...p,
  };
}

export function movementDef(p: Partial<MovementDef> & Pick<MovementDef, 'speed' | 'combatSpeed' | 'radius' | 'height' | 'centerY'>): MovementDef {
  return { acceleration: 16, turnRate: 360, flyHeightMin: 0, flyHeightMax: 0, ...p };
}

/** 部件簡寫。 */
export function part(shape: PartShape, size: Vec3T, offset: Vec3T, material: PartMaterial, anim: PartAnim = 'none', rot?: Vec3T): VisualPart {
  const p: VisualPart = { shape, size, offset, material, anim };
  if (rot) p.rot = rot;
  return p;
}

/** 左右對稱的一對部件（offset 的 x 取正值，左邊為 −x）。 */
export function mirror(shape: PartShape, size: Vec3T, offset: Vec3T, material: PartMaterial, anim: PartAnim = 'none', animR: PartAnim = anim, rot?: Vec3T): VisualPart[] {
  const r = rot ? ([rot[0], -rot[1], -rot[2]] as Vec3T) : undefined;
  return [part(shape, size, [-Math.abs(offset[0]), offset[1], offset[2]], material, anim, rot), part(shape, size, [Math.abs(offset[0]), offset[1], offset[2]], material, animR, r)];
}

export function ballHit(id: string, zone: HitboxDef['zone'], r: number, offset: Vec3T, multiplier = 1): HitboxDef {
  return { id, zone, multiplier, shape: 'ball', size: [r, 0, 0], offset };
}

export function boxHit(id: string, zone: HitboxDef['zone'], half: Vec3T, offset: Vec3T, multiplier = 1): HitboxDef {
  return { id, zone, multiplier, shape: 'box', size: half, offset };
}

export function capsuleHit(id: string, zone: HitboxDef['zone'], r: number, halfHeight: number, offset: Vec3T, multiplier = 1): HitboxDef {
  return { id, zone, multiplier, shape: 'capsule', size: [r, halfHeight, 0], offset };
}
