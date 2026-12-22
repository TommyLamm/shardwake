// 導航網格的輸入幾何（M3-01）：由 LevelData 的基本體產生世界座標三角形（與碰撞體同一份資料、同一個變換）。
// 只取有碰撞的基本體（noCollide 的裝飾、發光條不算；noRender 的隱形牆要算；noNav 的基本體不算，M3-04）。純函式，可無頭測試。
// 實心體內部另外補上不可走的隔層（M5-08）：Recast 只看表面，高台與大箱子裡面有底、有頂、淨空夠高，會被當成一塊封閉的可走區域，
// 靠牆的敵人吸附到最近的網格點時就會跑進去，玩家打不到，房間清不完。
import * as THREE from 'three';
import { primitiveTransform, primitiveWorldGeometry } from '@/world/LevelBuilder';
import type { LevelData, LevelPrimitive, NavLink } from '@/world/LevelData';

export interface NavGeometry {
  positions: Float32Array;
  indices: Uint32Array;
  triangles: number;
  /** 包圍盒（世界座標）。 */
  min: [number, number, number];
  max: [number, number, number];
}

/** 隔層的間距（m）：小於代理高度（NAV_CONFIG.agentHeight 1.9），隔層之間就不夠站。 */
const FILL_STEP = 0.9;
/** 隔層內縮（m）：不超出實心體的側面。 */
const FILL_INSET = 0.02;
const CYLINDER_FILL_SEGMENTS = 12;
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _axis = new THREE.Vector3();
const _p = new THREE.Vector3();

/** 實心體（方塊、圓柱）內部的水平隔層。面朝下：本身不可走，只用來擋掉內部的淨空。 */
function pushInteriorFill(p: LevelPrimitive, pos: number[], idx: number[]): void {
  if (p.type !== 'box' && p.type !== 'cylinder') return;
  primitiveTransform(p, _pos, _quat);
  // 沿最接近垂直的本地軸分層（方塊可能是轉倒的）。
  let up = 1;
  let best = -1;
  for (let k = 0; k < 3; k++) {
    const y = Math.abs(_axis.set(k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0).applyQuaternion(_quat).y);
    if (y > best + 1e-6) {
      best = y;
      up = k;
    }
  }
  // 躺著的圓柱：截面不是固定的多邊形，略過（目前的關卡沒有大到能站人的）。
  if (p.type === 'cylinder' && up !== 1) return;
  const height = p.size[up]!;
  if (height <= FILL_STEP) return;
  const a = (up + 1) % 3;
  const b = (up + 2) % 3;
  const ring: [number, number][] = [];
  if (p.type === 'cylinder') {
    const r = p.size[0] / 2 - FILL_INSET;
    if (r <= 0) return;
    for (let i = 0; i < CYLINDER_FILL_SEGMENTS; i++) ring.push([Math.cos((i / CYLINDER_FILL_SEGMENTS) * Math.PI * 2) * r, Math.sin((i / CYLINDER_FILL_SEGMENTS) * Math.PI * 2) * r]);
  } else {
    const ha = p.size[a]! / 2 - FILL_INSET;
    const hb = p.size[b]! / 2 - FILL_INSET;
    if (ha <= 0 || hb <= 0) return;
    ring.push([-ha, -hb], [ha, -hb], [ha, hb], [-ha, hb]);
  }
  // 本地 (a, b) 逆時針的法線是 +up；世界座標的法線要朝下。
  _axis.set(up === 0 ? 1 : 0, up === 1 ? 1 : 0, up === 2 ? 1 : 0).applyQuaternion(_quat);
  const flip = _axis.y > 0;
  const layers = Math.ceil(height / FILL_STEP) - 1;
  for (let n = 1; n <= layers; n++) {
    const base = pos.length / 3;
    for (const [u, v] of ring) {
      _p.setComponent(up, -height / 2 + (height * n) / (layers + 1));
      _p.setComponent(a, u);
      _p.setComponent(b, v);
      _p.applyQuaternion(_quat).add(_pos);
      pos.push(_p.x, _p.y, _p.z);
    }
    for (let i = 1; i < ring.length - 1; i++) {
      if (flip) idx.push(base, base + i + 1, base + i);
      else idx.push(base, base + i, base + i + 1);
    }
  }
}

/** 關卡資料 → 導航網格輸入三角形。 */
export function levelNavGeometry(data: Pick<LevelData, 'primitives'>): NavGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const p of data.primitives) {
    if (p.flags?.noCollide || p.flags?.noNav) continue;
    const geo = primitiveWorldGeometry(p, 5);
    const attr = geo.getAttribute('position');
    const base = pos.length / 3;
    for (let i = 0; i < attr.count; i++) {
      const x = attr.getX(i);
      const y = attr.getY(i);
      const z = attr.getZ(i);
      pos.push(x, y, z);
      if (x < min[0]) min[0] = x;
      if (y < min[1]) min[1] = y;
      if (z < min[2]) min[2] = z;
      if (x > max[0]) max[0] = x;
      if (y > max[1]) max[1] = y;
      if (z > max[2]) max[2] = z;
    }
    const index = geo.index;
    if (index) for (let i = 0; i < index.count; i++) idx.push(base + index.getX(i));
    else for (let i = 0; i < attr.count; i++) idx.push(base + i);
    geo.dispose();
    pushInteriorFill(p, pos, idx);
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx), triangles: idx.length / 3, min, max };
}

/** 關卡的導航連結（沒有時為空陣列）。 */
export function levelNavLinks(data: Pick<LevelData, 'navLinks'>): readonly NavLink[] {
  return data.navLinks ?? [];
}
