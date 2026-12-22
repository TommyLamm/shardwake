// Boss 外觀的換色（M5-04a）：機體模型共用，依 Boss 換機體色、發光色與附加的冰刺。沒有登記的 Boss 用守門者的外觀（BOSS_VISUAL_STYLE）。
// 弱點（發射器、晶核）一律維持暖橘色：與全遊戲的弱點語言一致。機體仍是深色（M2-00：受光亮度遠低於 Bloom 閾值的 70%）。
import * as THREE from 'three';
import type { BossVisualStyle } from '@/boss/BossVisuals';
import { CAST_COLOSSUS_ID } from '@/boss/castColossus';
import { FROST_VEIN_ID } from '@/boss/frostVein';
import { SPROUT_MIND_ID } from '@/boss/sproutMind';

export interface BossSkin {
  /** 覆寫的外觀數值（其他沿用調參面板「Boss/外觀」）。 */
  style: Partial<BossVisualStyle>;
  body: number;
  trim: number;
  armor: number;
  /** 顯示冰刺。 */
  spikes: boolean;
  /** 顯示外掛的鑄錠（M5-04b；省略 = 不顯示）。 */
  ingots?: boolean;
  /** 顯示根與葉（M5-04c）。 */
  growth?: boolean;
}

export const BOSS_SKINS: Readonly<Record<string, BossSkin>> = {
  [FROST_VEIN_ID]: {
    style: { glowColor: 0x6fd6ff, enrageColor: 0x7a6bff, armorColor: 0xb4ecff, shieldColor: 0x62b8ff, barrierColor: 0x7fdcff },
    body: 0x2c3a47,
    trim: 0x6d8596,
    armor: 0x7f9cad,
    spikes: true,
  },
  [CAST_COLOSSUS_ID]: {
    style: { glowColor: 0xff4a1c, enrageColor: 0xff1f3a, armorColor: 0xffc7a0, shieldColor: 0xff9466, barrierColor: 0xff7a4a },
    body: 0x4a4541,
    trim: 0x9a938b,
    armor: 0xb9b3aa,
    spikes: false,
    ingots: true,
  },
  [SPROUT_MIND_ID]: {
    style: { glowColor: 0xb884ff, enrageColor: 0xff5a80, armorColor: 0xd8c2ff, shieldColor: 0xb884ff, barrierColor: 0xc9a6ff },
    body: 0x35402f,
    trim: 0x748a58,
    armor: 0x8f9a7c,
    spikes: false,
    growth: true,
  },
};

/** 環繞機體的冰刺（本地座標；避開杯口與左右發射器的伸出路徑）。由呼叫端合併成一個網格。 */
export function iceSpikes(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const add = (x: number, y: number, z: number, dir: THREE.Vector3, len: number, r: number): void => {
    const g = new THREE.ConeGeometry(r, len, 5).translate(0, len / 2, 0).toNonIndexed();
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir.normalize()));
    g.translate(x, y, z);
    out.push(g);
  };
  for (let i = 0; i < 16; i++) {
    const a = ((i + 0.5) / 16) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    // 發射器在本地 ±X：附近只放往下的短刺。
    const nearArm = Math.abs(c) > 0.9;
    if (!nearArm) add(c * 2.3, 0.75, s * 2.3, new THREE.Vector3(c, 0.75, s), i % 2 === 0 ? 1.35 : 0.85, 0.17);
    add(c * 1.75, -1.1, s * 1.75, new THREE.Vector3(c * 0.7, -1, s * 0.7), i % 2 === 0 ? 0.9 : 0.6, 0.14);
  }
  return out;
}