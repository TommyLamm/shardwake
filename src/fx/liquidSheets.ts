// 沒有碰撞的水面、熔岩面與薄冰（M7-18）：它們是鋪在地板上的裝飾薄板，子彈實際打到的是下面的地板。
// 只給命中特效用：地板的彈著點落在薄板底下時，外觀換成那片液體，位置移到液面。碰撞與命中判定不變。
import type { Vec3Like } from '@/physics/Physics';
import { MATERIAL_LOOK, type ImpactLook } from '@/fx/impactLooks';
import type { LevelPrimitive } from '@/world/LevelData';

/** 沿世界軸的薄板。 */
export interface LiquidSheet {
  readonly material: string;
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
  readonly top: number;
}

/** 薄板最厚、液面離下方地板最遠（m）。 */
const THICK = 0.3;
const DEEP = 0.8;
const LOOKS: ReadonlySet<ImpactLook> = new Set<ImpactLook>(['water', 'molten', 'ice']);

export function liquidSheets(primitives: readonly LevelPrimitive[]): LiquidSheet[] {
  const out: LiquidSheet[] = [];
  for (const p of primitives) {
    if (p.type !== 'box' || !p.flags?.noCollide || p.size[1] > THICK) continue;
    const look = (MATERIAL_LOOK as Readonly<Record<string, ImpactLook | undefined>>)[p.material];
    if (!look || !LOOKS.has(look)) continue;
    const [rx, ry, rz] = p.rot ?? [0, 0, 0];
    const quarter = Math.round(ry / 90);
    if (rx !== 0 || rz !== 0 || Math.abs(ry - quarter * 90) > 0.01) continue;
    const [w, d] = quarter % 2 === 0 ? [p.size[0], p.size[2]] : [p.size[2], p.size[0]];
    const [x, y, z] = p.pos;
    out.push({ material: p.material, x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, top: y + p.size[1] / 2 });
  }
  return out;
}

/** 從 from 打到地板 end：先穿過哪一片液面；out = 液面上的點。 */
export function crossLiquid(sheets: readonly LiquidSheet[], from: Readonly<Vec3Like>, end: Readonly<Vec3Like>, out: Vec3Like): LiquidSheet | null {
  const fall = from.y - end.y;
  if (!(fall > 1e-3)) return null;
  let hit: LiquidSheet | null = null;
  for (const s of sheets) {
    if (end.y > s.top + 0.02 || end.y < s.top - DEEP || from.y <= s.top || (hit && s.top <= hit.top)) continue;
    const t = Math.min(1, (from.y - s.top) / fall);
    const x = from.x + (end.x - from.x) * t;
    const z = from.z + (end.z - from.z) * t;
    if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) continue;
    hit = s;
    out.x = x;
    out.y = s.top;
    out.z = z;
  }
  return hit;
}
