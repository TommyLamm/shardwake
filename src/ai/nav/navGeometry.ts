// 導航網格的輸入幾何（M3-01）：由 LevelData 的基本體產生世界座標三角形（與碰撞體同一份資料、同一個變換）。
// 只取有碰撞的基本體（noCollide 的裝飾、發光條不算；noRender 的隱形牆要算；noNav 的基本體不算，M3-04）。純函式，可無頭測試。
import { primitiveWorldGeometry } from '@/world/LevelBuilder';
import type { LevelData, NavLink } from '@/world/LevelData';

export interface NavGeometry {
  positions: Float32Array;
  indices: Uint32Array;
  triangles: number;
  /** 包圍盒（世界座標）。 */
  min: [number, number, number];
  max: [number, number, number];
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
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx), triangles: idx.length / 3, min, max };
}

/** 關卡的導航連結（沒有時為空陣列）。 */
export function levelNavLinks(data: Pick<LevelData, 'navLinks'>): readonly NavLink[] {
  return data.navLinks ?? [];
}
