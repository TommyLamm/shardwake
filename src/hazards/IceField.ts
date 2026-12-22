// 結冰地面的規則（M5-04a）：站在冰面範圍內時，地面摩擦與加速度降低、滑鏟更快更遠；離開冰面立刻恢復。
// 冰面不是另外的碰撞體（地板照舊），PlayerController 每步用 iceQuery 查詢。不在冰上時倍率完全不參與計算，既有的移動結果逐位元不變。
import type { ParamSpec } from '@/debug/DebugPanel';
import type { IceZone } from '@/hazards/roomHazards';

export interface IceConfig {
  enabled: boolean;
  /** 跑步的摩擦與加速度倍率（摩擦低 = 停得慢；加速度也降低，轉向較滑但仍可控）。 */
  frictionMult: number;
  accelMult: number;
  /** 滑鏟：摩擦倍率、起始加速（m/s）與加速上限（m/s）的加成、轉向倍率。 */
  slideFrictionMult: number;
  slideBoostAdd: number;
  slideBoostMaxAdd: number;
  slideSteerMult: number;
  /** 腳底在冰面以下／以上多少公尺內算站在冰上。 */
  below: number;
  above: number;
}

export const ICE_CONFIG: IceConfig = {
  enabled: true,
  frictionMult: 0.3,
  accelMult: 0.5,
  slideFrictionMult: 0.35,
  slideBoostAdd: 1.5,
  slideBoostMaxAdd: 2,
  slideSteerMult: 1.15,
  below: 0.3,
  above: 0.35,
};

export const ICE_PANEL: Partial<Record<keyof IceConfig, ParamSpec>> = {
  enabled: { label: '啟用' },
  frictionMult: { label: '跑步摩擦倍率', min: 0.05, max: 1, step: 0.01 },
  accelMult: { label: '跑步加速度倍率', min: 0.1, max: 1, step: 0.01 },
  slideFrictionMult: { label: '滑鏟摩擦倍率', min: 0, max: 1, step: 0.01 },
  slideBoostAdd: { label: '滑鏟起始加速 +m/s', min: 0, max: 6, step: 0.1 },
  slideBoostMaxAdd: { label: '滑鏟加速上限 +m/s', min: 0, max: 8, step: 0.1 },
  slideSteerMult: { label: '滑鏟轉向倍率', min: 0.5, max: 2, step: 0.05 },
  below: { label: '判定深度 m', min: 0, max: 1, step: 0.05 },
  above: { label: '判定高度 m', min: 0, max: 1, step: 0.05 },
};

export class IceField {
  zones: readonly IceZone[] = [];

  constructor(readonly config: IceConfig = ICE_CONFIG) {}

  /** (x, y, z)（腳底）是否在任何一塊冰面上。 */
  at(x: number, y: number, z: number): boolean {
    const c = this.config;
    if (!c.enabled) return false;
    for (const i of this.zones) {
      const dy = y - i.pos[1];
      if (dy < -c.below || dy > c.above) continue;
      if (Math.abs(x - i.pos[0]) <= i.size[0] / 2 && Math.abs(z - i.pos[2]) <= i.size[2] / 2) return true;
    }
    return false;
  }
}