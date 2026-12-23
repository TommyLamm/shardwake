// 程序植物與穹頂的幾何（M5-04c）：全部是頂點／索引陣列（LevelData 的 trimesh），LevelBuilder 依材質合併，每種葉材質一個 draw call。
// 不用外部素材；形狀由 Rng 種子決定，同一個 id 永遠長一樣。純資料，可無頭測試。
import { Rng } from '@/core/Rng';

export interface PlantMesh {
  vertices: number[];
  indices: number[];
  /** 頂點法線（M6-03：葉叢用球形法線，受光柔和）。 */
  normals?: number[];
}

/** 字串 → 種子（FNV-1a）。 */
export function plantSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

const r3 = (x: number): number => Math.round(x * 1000) / 1000;

export function mergeMeshes(list: readonly PlantMesh[]): PlantMesh {
  const normals: number[] = [];
  const out: PlantMesh = { vertices: [], indices: [] };
  const smooth = list.length > 0 && list.every((m) => m.normals);
  for (const m of list) {
    const base = out.vertices.length / 3;
    for (const v of m.vertices) out.vertices.push(v);
    for (const i of m.indices) out.indices.push(base + i);
    if (smooth) for (const v of m.normals!) normals.push(v);
  }
  if (smooth) out.normals = normals;
  return out;
}

// ── 單位球（正二十面體細分一次：42 頂點、80 三角形）──
const UNIT = ((): { v: [number, number, number][]; f: number[] } => {
  const t = (1 + Math.sqrt(5)) / 2;
  const v: [number, number, number][] = (
    [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]] as [number, number, number][]
  ).map(([x, y, z]) => {
    const l = Math.hypot(x, y, z);
    return [x / l, y / l, z / l];
  });
  const faces = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
  const mids = new Map<string, number>();
  const mid = (a: number, b: number): number => {
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    const hit = mids.get(key);
    if (hit !== undefined) return hit;
    const p = v[a]!;
    const q = v[b]!;
    const m: [number, number, number] = [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
    const l = Math.hypot(...m);
    v.push([m[0] / l, m[1] / l, m[2] / l]);
    mids.set(key, v.length - 1);
    return v.length - 1;
  };
  const f: number[] = [];
  for (let i = 0; i < faces.length; i += 3) {
    const [a, b, c] = [faces[i]!, faces[i + 1]!, faces[i + 2]!];
    const [ab, bc, ca] = [mid(a, b), mid(b, c), mid(c, a)];
    f.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca);
  }
  return { v, f };
})();

/** 葉片密度：每平方公尺（橢球表面近似）的葉數，以及一團的上下限。 */
const LEAF_DENSITY = 16;
const LEAF_MIN = 14;
const LEAF_MAX = 90;

/**
 * 葉團（M6-03）：半徑 rx／ry／rz 內，中間是較小的不規則球（遮住後面），表面散布許多尖橢圓的葉片。
 * 法線都朝外（球形），受光時像一叢葉子，不是一顆多面體。葉片與頂點不超出半徑。
 */
export function leafBlob(x: number, y: number, z: number, rx: number, ry: number, rz: number, rng: Rng): PlantMesh {
  const vertices: number[] = [];
  const normals: number[] = [];
  for (const [ux, uy, uz] of UNIT.v) {
    const k = rng.range(0.62, 0.8);
    vertices.push(r3(x + ux * rx * k), r3(y + uy * ry * k), r3(z + uz * rz * k));
    normals.push(r3(ux), r3(uy), r3(uz));
  }
  const indices = [...UNIT.f];
  const m = (rx + ry + rz) / 3;
  const len = Math.min(0.5, Math.max(0.12, m * 0.42));
  const n = Math.min(LEAF_MAX, Math.max(LEAF_MIN, Math.round((4 * Math.PI * m * m * LEAF_DENSITY * 0.09) / (len * len))));
  for (let i = 0; i < n; i++) {
    // 球面均勻分布；葉片沿切線方向伸展、微微翹起。
    const uy = 1 - ((i + 0.5) / n) * 1.85;
    const a = i * 2.39996 + rng.range(-0.4, 0.4);
    const h = Math.sqrt(Math.max(0, 1 - uy * uy));
    const o: [number, number, number] = [Math.cos(a) * h, uy, Math.sin(a) * h];
    const t = rng.range(0, Math.PI * 2);
    // 切線基底：e1 水平、e2 = o × e1。
    const e1: [number, number, number] = h > 1e-3 ? [-o[2] / h, 0, o[0] / h] : [1, 0, 0];
    const e2: [number, number, number] = [o[1] * e1[2] - o[2] * e1[1], o[2] * e1[0] - o[0] * e1[2], o[0] * e1[1] - o[1] * e1[0]];
    const dir = [0, 1, 2].map((q) => e1[q]! * Math.cos(t) + e2[q]! * Math.sin(t));
    const side = [0, 1, 2].map((q) => -e1[q]! * Math.sin(t) + e2[q]! * Math.cos(t));
    const k = rng.range(0.66, 0.86);
    const c = [x + o[0] * rx * k, y + o[1] * ry * k, z + o[2] * rz * k];
    const l = len * rng.range(0.7, 1);
    const w = l * rng.range(0.24, 0.34);
    const R = [rx, ry, rz];
    const C = [x, y, z];
    const put = (al: number, si: number, up: number): void => {
      for (let q = 0; q < 3; q++) {
        const v = c[q]! + dir[q]! * al + side[q]! * si + o[q]! * up;
        vertices.push(r3(Math.min(C[q]! + R[q]!, Math.max(C[q]! - R[q]!, v))));
      }
      normals.push(r3(o[0]), r3(o[1]), r3(o[2]));
    };
    const base = vertices.length / 3;
    put(-l * 0.5, 0, 0);
    put(0, -w, l * 0.16);
    put(l * 0.5, 0, l * 0.3);
    put(0, w, l * 0.16);
    // 單面（朝外）：背面只在邊緣看得到，後面還有內層的球擋著。
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { vertices, indices, normals };
}

/** 樹冠：中心一大團 + 周圍 n 團，全部在半徑 r、高 h 的橢球範圍內。 */
export function crown(x: number, y: number, z: number, r: number, h: number, rng: Rng, n = 5): PlantMesh {
  const list = [leafBlob(x, y, z, r * 0.68, h * 0.5, r * 0.68, rng)];
  const a0 = rng.range(0, Math.PI * 2);
  for (let i = 0; i < n; i++) {
    const a = a0 + ((i + rng.range(-0.2, 0.2)) / n) * Math.PI * 2;
    const s = rng.range(0.36, 0.46);
    const d = r * (1 - s);
    list.push(leafBlob(x + Math.cos(a) * d, y + h * rng.range(-0.16, 0.12), z + Math.sin(a) * d, r * s, h * 0.34, r * s, rng));
  }
  return mergeMeshes(list);
}

/** 一片葉（雙面、三節，往外彎下）：底部 (x, y, z)、方向角 a、長 len、寬 w、抬高 lift。 */
function blade(x: number, y: number, z: number, a: number, len: number, w: number, lift: number): PlantMesh {
  const dx = Math.cos(a);
  const dz = Math.sin(a);
  const vertices: number[] = [];
  const rows: [number, number, number][] = [
    [0, 0, 0.35],
    [0.45, lift, 1],
    [0.8, lift * 0.95, 0.7],
    [1, lift * 0.6, 0.06],
  ];
  for (const [t, up, k] of rows) {
    const hw = (w / 2) * k;
    vertices.push(r3(x + dx * len * t - dz * hw), r3(y + up), r3(z + dz * len * t + dx * hw), r3(x + dx * len * t + dz * hw), r3(y + up), r3(z + dz * len * t - dx * hw));
  }
  const indices: number[] = [];
  for (let i = 0; i < 3; i++) {
    const a0 = i * 2;
    indices.push(a0, a0 + 2, a0 + 1, a0 + 1, a0 + 2, a0 + 3);
    indices.push(a0, a0 + 1, a0 + 2, a0 + 1, a0 + 3, a0 + 2);
  }
  return { vertices, indices };
}

/** 蕨叢：n 片葉，水平範圍 r、高 h。 */
export function fern(x: number, y: number, z: number, r: number, h: number, rng: Rng, n = 7): PlantMesh {
  const list: PlantMesh[] = [];
  for (let i = 0; i < n; i++) {
    const a = ((i + rng.range(-0.3, 0.3)) / n) * Math.PI * 2;
    list.push(blade(x, y, z, a, r * rng.range(0.75, 1), r * 0.32, h * rng.range(0.65, 1)));
  }
  return mergeMeshes(list);
}

/** 垂藤：從 (x, y1, z) 垂到約 y0 的 n 條細長葉帶，散布在 ±spread 的水平範圍。 */
export function hangingVines(x: number, z: number, y0: number, y1: number, spreadX: number, spreadZ: number, n: number, rng: Rng): PlantMesh {
  const list: PlantMesh[] = [];
  for (let i = 0; i < n; i++) {
    const px = x + rng.range(-spreadX, spreadX);
    const pz = z + rng.range(-spreadZ, spreadZ);
    const bottom = y0 + (y1 - y0) * rng.range(0, 0.45);
    const a = rng.range(0, Math.PI);
    const w = rng.range(0.12, 0.22);
    const cx = Math.cos(a) * w;
    const cz = Math.sin(a) * w;
    const vertices = [px - cx, y1, pz - cz, px + cx, y1, pz + cz, px - cx * 0.4, bottom, pz - cz * 0.4, px + cx * 0.4, bottom, pz + cz * 0.4].map(r3);
    list.push({ vertices, indices: [0, 2, 1, 1, 2, 3, 0, 1, 2, 1, 3, 2] });
  }
  return mergeMeshes(list);
}

/** 半球（緯線 rings × 經線 segs；inside = 內側可見，否則外側）。 */
export function hemisphere(x: number, y: number, z: number, r: number, segs: number, rings: number, inside = false, squash = 1): PlantMesh {
  const vertices: number[] = [];
  const indices: number[] = [];
  for (let j = 0; j <= rings; j++) {
    const e = (j / rings) * (Math.PI / 2);
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      vertices.push(r3(x + Math.cos(a) * Math.cos(e) * r), r3(y + Math.sin(e) * r * squash), r3(z + Math.sin(a) * Math.cos(e) * r));
    }
  }
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * segs + i;
      const b = j * segs + ((i + 1) % segs);
      const c = a + segs;
      const d = b + segs;
      if (inside) indices.push(a, b, c, b, d, c);
      else indices.push(a, c, b, b, c, d);
    }
  }
  return { vertices, indices };
}

/** 筒形拱頂的一段（沿 z 從 z0 到 z1，半跨 hw、起拱高 y0、拱頂高 y1），內側可見。 */
export function vault(hw: number, y0: number, y1: number, z0: number, z1: number, segs: number): PlantMesh {
  const vertices: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const [px, py] = vaultPoint(hw, y0, y1, i / segs);
    vertices.push(r3(px), r3(py), z0, r3(px), r3(py), z1);
    if (i < segs) {
      const a = i * 2;
      // 法線朝下（室內看得到）。
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  return { vertices, indices };
}

/** 拱頂曲線（半橢圓）：t 0 → 1 = −x 側 → +x 側。 */
export function vaultPoint(hw: number, y0: number, y1: number, t: number): [number, number] {
  const a = Math.PI * (1 - t);
  return [Math.cos(a) * hw, y0 + Math.sin(a) * (y1 - y0)];
}
