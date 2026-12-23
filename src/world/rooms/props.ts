// 程序道具的網格（M6-03）：放樣車身、抓鉤點的碎晶與金屬環。純資料（LevelData 的 trimesh），不用外部素材。

import type { TrimeshPrimitive, Vec3Tuple } from '@/world/LevelData';
import type { LevelMaterialId } from '@/world/MaterialDefs';

export interface PropMesh {
  vertices: number[];
  indices: number[];
  normals?: number[];
}

const r3 = (x: number): number => Math.round(x * 1000) / 1000;

/**
 * 沿 X 放樣的外殼：每個截面 [x, 半寬, 底, 頂]，截面是切角的八邊形（切角 chamfer 公尺），前後封口。平面著色。
 */
export function hullMesh(sections: readonly (readonly [number, number, number, number])[], chamfer: number): PropMesh {
  const vertices: number[] = [];
  const indices: number[] = [];
  const N = 8;
  for (const [x, hw, y0, y1] of sections) {
    const c = Math.min(chamfer, hw * 0.6, (y1 - y0) * 0.45);
    // 從 +Z 側下方起，往上、往 −Z 繞一圈。
    const ring: [number, number][] = [
      [hw - c, y0],
      [hw, y0 + c],
      [hw, y1 - c],
      [hw - c, y1],
      [-hw + c, y1],
      [-hw, y1 - c],
      [-hw, y0 + c],
      [-hw + c, y0],
    ];
    for (const [z, y] of ring) vertices.push(r3(x), r3(y), r3(z));
  }
  for (let s = 0; s + 1 < sections.length; s++) {
    for (let i = 0; i < N; i++) {
      const a = s * N + i;
      const b = s * N + ((i + 1) % N);
      const c = a + N;
      const d = b + N;
      indices.push(a, c, b, b, c, d);
    }
  }
  const last = (sections.length - 1) * N;
  for (let i = 1; i + 1 < N; i++) {
    indices.push(0, i, i + 1);
    indices.push(last, last + i + 1, last + i);
  }
  return { vertices, indices };
}

/** 碎晶：六角雙錐（半徑 r、上下各 h），下半略長。 */
export function crystalMesh(r: number, h: number): PropMesh {
  const vertices: number[] = [0, h, 0, 0, -h * 1.15, 0];
  const indices: number[] = [];
  const N = 6;
  for (const [k, y] of [
    [1, h * 0.28],
    [0.86, -h * 0.3],
  ] as const) {
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      vertices.push(r3(Math.cos(a) * r * k), r3(y), r3(Math.sin(a) * r * k));
    }
  }
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    const a = 2 + i;
    const b = 2 + j;
    const c = a + N;
    const d = b + N;
    indices.push(0, b, a, a, b, c, b, d, c, 1, c, d);
  }
  return { vertices, indices };
}

/** 直立的圓環（在 XY 平面，半徑 r、管半徑 tube）。平滑著色。 */
export function ringMesh(r: number, tube: number, segments: number, sides: number): PropMesh {
  const vertices: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    for (let j = 0; j < sides; j++) {
      const b = (j / sides) * Math.PI * 2;
      const n = [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)] as const;
      vertices.push(r3(Math.cos(a) * r + n[0] * tube), r3(Math.sin(a) * r + n[1] * tube), r3(n[2] * tube));
      normals.push(r3(n[0]), r3(n[1]), r3(n[2]));
    }
  }
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * sides + j;
      const b = i * sides + ((j + 1) % sides);
      const c = ((i + 1) % segments) * sides + j;
      const d = ((i + 1) % segments) * sides + ((j + 1) % sides);
      indices.push(a, c, b, b, c, d);
    }
  }
  return { vertices, indices, normals };
}

/** 裝飾網格 → trimesh 基本體（無碰撞、不進導航）。 */
export function propPrimitive(id: string, material: LevelMaterialId, m: PropMesh, pos: Vec3Tuple, yaw = 0): TrimeshPrimitive {
  return {
    id,
    type: 'trimesh',
    material,
    pos,
    ...(yaw !== 0 ? { rot: [0, yaw, 0] as Vec3Tuple } : {}),
    vertices: m.vertices,
    indices: m.indices,
    ...(m.normals ? { normals: m.normals } : {}),
    flags: { noCollide: true, noNav: true },
  };
}

/** 抓鉤點的外觀：一枚碎晶，外面兩圈互相垂直的金屬環。碰撞另外用 1 m 的盒子（noRender）。 */
export function grappleVisuals(id: string, pos: Vec3Tuple): TrimeshPrimitive[] {
  return [
    propPrimitive(`${id}-core`, 'grapple', crystalMesh(0.2, 0.42), pos),
    propPrimitive(`${id}-ring`, 'trimDark', ringMesh(0.5, 0.065, 20, 6), pos),
    propPrimitive(`${id}-ring2`, 'trimBrass', ringMesh(0.4, 0.025, 20, 5), pos, 90),
  ];
}
