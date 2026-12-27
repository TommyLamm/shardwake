// 鑄核巨像的光構計算（M7-16）：巨手的 21 個關節、爆燃時四根柱子擋出的陰影。純數學，不配置記憶體。
import * as THREE from 'three';
import { HAND_JOINTS } from '@/boss/visuals/LightConstruct';
import { BOSS_ARENA, pylonYaw } from '@/world/levels/BossArena';

/** 一隻巨手的姿勢：手腕、手指方向、掌心方向、握拳的程度 0–1、張開的程度。 */
export interface HandState {
  readonly at: THREE.Vector3;
  readonly dir: THREE.Vector3;
  readonly palm: THREE.Vector3;
  curl: number;
  spread: number;
}
export const handState = (): HandState => ({ at: new THREE.Vector3(), dir: new THREE.Vector3(0, 1, 0), palm: new THREE.Vector3(0, 0, 1), curl: 0.4, spread: 0.2 });
export const handJoints = (): THREE.Vector3[] => Array.from({ length: HAND_JOINTS }, () => new THREE.Vector3());

/** 掌寬 5 m：四指指根的左右位置、離手腕的高度、三節的長度（m）。 */
const FINGERS = [
  { x: -1.95, y: 4.1, l: [1.9, 1.5, 1.15] },
  { x: -0.65, y: 4.5, l: [2.2, 1.7, 1.3] },
  { x: 0.65, y: 4.4, l: [2.1, 1.6, 1.25] },
  { x: 1.95, y: 3.9, l: [1.6, 1.2, 1] },
] as const;
const THUMB = { x: -1.7, y: 1.3, l: [1.8, 1.5, 1.2] } as const;
const x_ = new THREE.Vector3();
const y_ = new THREE.Vector3();
const z_ = new THREE.Vector3();
const d_ = new THREE.Vector3();

/** 關節的世界座標：0 手腕、1–4 拇指、5–20 四指。side = +1／−1（拇指在哪一側）；scale = 整體大小。 */
export function solveHand(s: Readonly<HandState>, side: number, scale: number, out: readonly THREE.Vector3[]): void {
  y_.copy(s.dir).normalize();
  z_.copy(s.palm).addScaledVector(y_, -s.palm.dot(y_));
  if (z_.lengthSq() < 1e-6) z_.set(0, 0, 1).addScaledVector(y_, -y_.z);
  z_.normalize();
  x_.crossVectors(y_, z_).multiplyScalar(side);
  out[0]!.copy(s.at);
  const c = Math.min(1, Math.max(0, s.curl));
  for (let f = 0; f < 5; f++) {
    const F = f === 0 ? THUMB : FINGERS[f - 1]!;
    const b = 1 + f * 4;
    out[b]!.copy(s.at).addScaledVector(x_, F.x * scale).addScaledVector(y_, F.y * scale).addScaledVector(z_, f === 0 ? 0.4 * scale : 0);
    // 指根的方向：四指微張、拇指往外。
    let bend = f === 0 ? 0.25 + 0.5 * c : 0.12;
    const lean = f === 0 ? -0.75 + 0.95 * c : F.x * s.spread * (1 - c);
    for (let k = 0; k < 3; k++) {
      bend += c * (f === 0 ? 0.35 : 1.45);
      d_.copy(y_).multiplyScalar(Math.cos(bend)).addScaledVector(z_, Math.sin(bend)).addScaledVector(x_, lean * Math.max(0.15, Math.cos(bend) * 0.8 + 0.2)).normalize();
      out[b + k + 1]!.copy(out[b + k]!).addScaledVector(d_, F.l[k]! * scale);
    }
  }
}

/** 四根跑牆柱的角（世界 xz）：和判定用的碰撞盒同一份資料（BOSS_ARENA）。競技場轉 90° 的倍數時四根柱子互換，形狀不變。 */
export function pylonCorners(center: readonly [number, number]): Float32Array {
  const out = new Float32Array(4 * 8);
  const [l, , t] = BOSS_ARENA.pylonSize;
  BOSS_ARENA.pylons.forEach(([px, pz], i) => {
    const yaw = (pylonYaw(px, pz) * Math.PI) / 180;
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    const [ox, oz] = [center[0] + px - BOSS_ARENA.center[0], center[1] + pz - BOSS_ARENA.center[1]];
    for (let k = 0; k < 4; k++) {
      const u = (k & 1 ? 1 : -1) * (l / 2);
      const v = (k & 2 ? 1 : -1) * (t / 2);
      out[i * 8 + k * 2] = ox + u * c + v * s;
      out[i * 8 + k * 2 + 1] = oz - u * s + v * c;
    }
  });
  return out;
}

/** 從爐心看每根柱子的左右兩個輪廓點（相對爐心，由 (x,y) 逆時針到 (z,w)）：兩點之間、比兩點連線更遠的地方就是陰影。 */
export function blazeShade(corners: Readonly<Float32Array>, ox: number, oz: number, out: readonly THREE.Vector4[]): void {
  for (let i = 0; i < 4; i++) {
    let [mx, mz] = [0, 0];
    for (let k = 0; k < 4; k++) {
      mx += corners[i * 8 + k * 2]! - ox;
      mz += corners[i * 8 + k * 2 + 1]! - oz;
    }
    let [lo, hi, a, b] = [Infinity, -Infinity, 0, 0];
    for (let k = 0; k < 4; k++) {
      const x = corners[i * 8 + k * 2]! - ox;
      const z = corners[i * 8 + k * 2 + 1]! - oz;
      const w = Math.atan2(mx * z - mz * x, mx * x + mz * z);
      if (w < lo) [lo, a] = [w, k];
      if (w > hi) [hi, b] = [w, k];
    }
    out[i]!.set(corners[i * 8 + a * 2]! - ox, corners[i * 8 + a * 2 + 1]! - oz, corners[i * 8 + b * 2]! - ox, corners[i * 8 + b * 2 + 1]! - oz);
  }
}

/** 和著色器（LightConstruct 的 forge，爆燃）同一個算法：這一點離陰影的邊多遠（正 = 畫成安全）。margin = 往內縮（BLAZE_MARGIN）。 */
export function blazeDepth(shade: readonly Readonly<THREE.Vector4>[], ox: number, oz: number, x: number, z: number, margin: number): number {
  const [px, pz] = [x - ox, z - oz];
  let sd = -1e3;
  for (const s of shade) {
    const [l, q] = [Math.max(Math.hypot(s.x, s.y), 1e-3), Math.max(Math.hypot(s.z, s.w), 1e-3)];
    const [bx, bz] = [s.z - s.x, s.w - s.y];
    const b = Math.max(Math.hypot(bx, bz), 1e-5);
    sd = Math.max(sd, Math.min((s.x * pz - s.y * px) / l, (px * s.w - pz * s.z) / q, ((px - s.x) * bz - (pz - s.y) * bx) / b));
  }
  return sd - margin;
}
