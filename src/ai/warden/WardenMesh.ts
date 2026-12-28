// 守陵者的網格（M7-14）：把 EnemyVisualDef.parts 依細節等級做成「一種敵人一級一份」的合併幾何。
//
// 以前是「動畫群組 × 材質」各一個 InstancedMesh；現在每個頂點自己帶骨頭編號、材質編號與顏色，一級只要一個 draw call：
//   position  敵人本地座標（沒有動畫的姿勢；圖樣的投影也用它，所以動作時花紋不會滑動）
//   normal    int8 × 4
//   aTint     uint8 × 4：底色（開根號存，著色器平方還原）、粗糙度
//   aOut      int8 × 4：冰殼往外推的方向（M7-17；同位置的頂點方向相同，推開時不裂）
//   aPart     uint8 × 4：骨頭、材質（WARDEN_MAT）、鍵（1–24 外甲片、40 + n 精英冠冕）、圖樣投影面（0 yz、1 xz、2 xy）
//   aMask     uint8 × 4：材質參數（眼縫離中央多遠、縫隙離武器多遠、布的擺動權重）、頂點遮蔽、金屬度、明暗亂數
// 布放在索引的最後面：低、中畫質用 drawRange 整段省略，不需要另一份幾何。
// 純函式、沒有亂數來源以外的狀態：同樣的資料永遠得到同樣的網格。
import * as THREE from 'three';
import type { EnemyVisualDef, PartAnim, PartMaterial, Vec3T, VisualPart } from '@/ai/EnemyDef';
import { GLYPHS, GLYPH_GRID } from '@/world/glyphs';

/** 細節等級：0 極致的近級、1 近、2 中、3 遠。 */
export type WardenLevel = 0 | 1 | 2 | 3;
export const WARDEN_TRIANGLES: Readonly<Record<WardenLevel, number>> = { 0: 9000, 1: 3500, 2: 1200, 3: 350 };

/** 骨頭順序（狀態貼圖的格子）；legL／legR 和 legFL／legFR 擺動方向相同，共用一根。 */
export const WARDEN_BONES = ['none', 'bob', 'head', 'legFL', 'legFR', 'legBL', 'legBR', 'flapL', 'flapR', 'spin', 'wheel', 'crown', 'armL', 'armR', 'maskL', 'maskR', 'tail'] as const;
export type WardenBone = (typeof WARDEN_BONES)[number];
export const BONE_COUNT = WARDEN_BONES.length;

export function boneOf(anim: PartAnim | undefined): number {
  if (anim === 'legL') return 3;
  if (anim === 'legR') return 4;
  return Math.max(0, WARDEN_BONES.indexOf((anim ?? 'none') as WardenBone));
}

/** 材質編號（著色器用同一組數字；≥ 5 是發光）。 */
export const WARDEN_MAT = { lit: 0, plate: 1, mask: 2, cloth: 3, crystal: 4, eye: 5, seam: 6, ember: 7, weak: 8 } as const;
const MAT_OF: Readonly<Record<Exclude<PartMaterial, 'shield'>, number>> = { body: 0, trim: 0, plate: 1, mask: 2, cloth: 3, crystal: 4, eye: 5, glow: 5, seam: 6, ember: 7, weak: 8 };

/** 外甲片的鍵 1–24；精英冠冕 40 + 詞綴數。 */
export const PLATE_KEYS = 24;
export const CROWN_KEY = 40;

type V3 = [number, number, number];

export interface WardenGeometry {
  position: Float32Array;
  normal: Int8Array;
  tint: Uint8Array;
  part: Uint8Array;
  mask: Uint8Array;
  index: Uint16Array | Uint32Array;
  /** 布以外的索引數（低、中畫質只畫到這裡）。 */
  solidIndices: number;
  triangles: number;
  vertices: number;
  /** 每個三角形屬於哪一個部件（索引順序；測試與展示工具用）。 */
  partOfTri: Uint16Array;
  /** 每根骨頭：重心與半徑（死亡時倒塌用；沒有部件的骨頭半徑 0）。 */
  bones: { center: V3; radius: number; low: number }[];
  /** 每片外甲的中心（鍵 1 起；受擊時找最近的一片）。 */
  plates: { key: number; center: V3; size: number; color: number }[];
  /** 包圍盒。 */
  min: V3;
  max: V3;
}

/** 部件的三角形（每個頂點 3 個數字）與每頂點參數。 */
interface Soup {
  p: number[];
  x: number[];
}

const RAD = Math.PI / 180;

const pushTri = (s: Soup, a: V3, b: V3, c: V3, x = 0, y = x, z = x): void => {
  s.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  s.x.push(x, y, z);
};
/** 兩點相距不到 2 mm（收成尖的圈）。 */
const near = (a: V3, b: V3): boolean => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 < 4e-6;
const pushQuad = (s: Soup, a: V3, b: V3, c: V3, d: V3): void => {
  pushTri(s, a, b, c);
  pushTri(s, a, c, d);
};

/** 圓周段數：近級的段數 × 等級倍率。 */
function ring(n: number, level: WardenLevel, min = 3): number {
  return Math.max(min, Math.round(n * [1.7, 1, 0.55, 0.36][level]!));
}

/** 遠級最細的半徑（m）：40 m 外一個像素約 5 cm（1080p、垂直視角 70.5 度），更細的東西會斷斷續續。 */
const FAR_THIN = 0.024;
/** 明寫 lod 到遠級的部件：遠級也要保留輪廓（不因為太小省略、薄片加厚並保留側面）。 */
const bold = (p: VisualPart, level: WardenLevel): boolean => level === 3 && p.lod?.[1] === 3;

// ── 形狀 ───────────────────────────────────────────────

function boxSoup(size: Vec3T, bevel: number): Soup {
  const s: Soup = { p: [], x: [] };
  const h: V3 = [size[0] / 2, size[1] / 2, size[2] / 2];
  if (bevel <= 0) {
    const c = (i: number): V3 => [i & 1 ? h[0] : -h[0], i & 2 ? h[1] : -h[1], i & 4 ? h[2] : -h[2]];
    for (const [a, b, d, e] of [
      [0, 2, 3, 1],
      [4, 5, 7, 6],
      [0, 4, 6, 2],
      [1, 3, 7, 5],
      [0, 1, 5, 4],
      [2, 6, 7, 3],
    ] as const) pushQuad(s, c(a), c(b), c(d), c(e));
    return s;
  }
  const b = Math.min(bevel, h[0] * 0.8, h[1] * 0.8, h[2] * 0.8);
  /** 角 (sx, sy, sz) 在第 k 軸那一面上的點。 */
  const pt = (sx: number, sy: number, sz: number, k: number): V3 => {
    const sg = [sx, sy, sz];
    return [0, 1, 2].map((i) => sg[i]! * (i === k ? h[i]! : h[i]! - b)) as V3;
  };
  for (let k = 0; k < 3; k++) {
    const u = (k + 1) % 3;
    const v = (k + 2) % 3;
    for (const sg of [-1, 1]) {
      const at = (a: number, c: number): V3 => {
        const q = [0, 0, 0];
        q[k] = sg;
        q[u] = a;
        q[v] = c;
        return pt(q[0]!, q[1]!, q[2]!, k);
      };
      const f = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)] as const;
      if (sg > 0) pushQuad(s, f[0], f[1], f[2], f[3]);
      else pushQuad(s, f[3], f[2], f[1], f[0]);
    }
    // 沿 k 軸的四條邊。
    for (const su of [-1, 1]) for (const sv of [-1, 1]) {
      const at = (e: number, face: number): V3 => {
        const q = [0, 0, 0];
        q[k] = e;
        q[u] = su;
        q[v] = sv;
        return pt(q[0]!, q[1]!, q[2]!, face);
      };
      const f = [at(-1, u), at(1, u), at(1, v), at(-1, v)] as const;
      if (su * sv < 0) pushQuad(s, f[0], f[1], f[2], f[3]);
      else pushQuad(s, f[3], f[2], f[1], f[0]);
    }
  }
  for (let i = 0; i < 8; i++) {
    const q = [i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1] as const;
    const t = [0, 1, 2].map((k) => pt(q[0], q[1], q[2], k)) as [V3, V3, V3];
    if (q[0] * q[1] * q[2] > 0) pushTri(s, t[0], t[1], t[2]);
    else pushTri(s, t[0], t[2], t[1]);
  }
  return s;
}

/** 相鄰兩圈之間補面；端面以扇形封住（半徑太小的圈自然收成尖）。 */
function skin(rings: V3[][], cap: boolean): Soup {
  const s: Soup = { p: [], x: [] };
  const n = rings[0]!.length;
  for (let r = 1; r < rings.length; r++) {
    const a = rings[r - 1]!;
    const b = rings[r]!;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (!near(a[i]!, a[j]!)) pushTri(s, a[i]!, a[j]!, b[j]!);
      if (!near(b[i]!, b[j]!)) pushTri(s, a[i]!, b[j]!, b[i]!);
    }
  }
  if (cap) {
    const lid = (q: V3[], flip: boolean): void => {
      if (near(q[0]!, q[1]!)) return;
      for (let i = 1; i < n - 1; i++) {
        if (flip) pushTri(s, q[0]!, q[i + 1]!, q[i]!);
        else pushTri(s, q[0]!, q[i]!, q[i + 1]!);
      }
    };
    lid(rings[0]!, true);
    lid(rings[rings.length - 1]!, false);
  }
  return s;
}

function latheSoup(profile: readonly (readonly [number, number])[], n: number): Soup {
  const rings = profile.map(([r, y]) => {
    const q: V3[] = [];
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * Math.PI * 2;
      q.push([Math.cos(a) * r, y, Math.sin(a) * r]);
    }
    return q;
  });
  return skin(rings, true);
}

/** 圓環（外徑 sx、管徑 sy，環面在 XZ 平面，深度 sz）。 */
function torusSoup(size: Vec3T, n: number, m: number): Soup {
  const tube = Math.max(0.004, size[1] / 2);
  const R = Math.max(tube, size[0] / 2 - tube);
  const k = size[2] / Math.max(1e-3, size[0]);
  const rings: V3[][] = [];
  for (let i = 0; i <= n; i++) {
    const a = ((i % n) / n) * Math.PI * 2;
    const q: V3[] = [];
    for (let j = 0; j < m; j++) {
      // 遠級只有兩段：斜放的帶子，從環的正面和側面看都有寬度。
      const b = ((j + (m === 2 ? 0.75 : 0.5)) / m) * Math.PI * 2;
      const r = R + Math.cos(b) * tube;
      q.push([Math.cos(a) * r, Math.sin(b) * tube, Math.sin(a) * r * k]);
    }
    rings.push(q);
  }
  return skin(rings, false);
}

function loftSoup(sections: VisualPart['sections'] & {}, n: number, smooth: boolean, coarse: boolean, half: boolean): Soup {
  let list = sections.map((s) => [s[0], s[1], s[2], Math.max(1e-4, s[3]), Math.max(1e-4, s[4]), s[5] ?? 2.6]);
  // 中、遠級：隔一個截面省略（頭尾保留）。
  // 遠級：尖端以外不細於 FAR_THIN。
  if (coarse) list = list.map((s) => (Math.max(s[3]!, s[4]!) < 0.008 ? s : [s[0]!, s[1]!, s[2]!, Math.max(FAR_THIN, s[3]!), Math.max(FAR_THIN, s[4]!), s[5]!]));
  if (coarse && list.length > 3) list = [list[0]!, list[Math.floor(list.length / 2)]!, list[list.length - 1]!];
  else if (half && list.length > 4) list = list.filter((_, i) => i === 0 || i === list.length - 1 || i % 2 === 1);
  if (smooth && list.length >= 3) {
    // 極致：相鄰截面之間補一個（Catmull-Rom），輪廓更圓。
    const out: number[][] = [];
    for (let i = 0; i < list.length - 1; i++) {
      const [a, b, c, d] = [list[Math.max(0, i - 1)]!, list[i]!, list[i + 1]!, list[Math.min(list.length - 1, i + 2)]!];
      out.push(b);
      out.push(b.map((v, k) => (k > 4 ? (v + c[k]!) / 2 : Math.max(k > 2 ? 1e-4 : -Infinity, (9 * (v + c[k]!) - a[k]! - d[k]!) / 16))));
    }
    out.push(list[list.length - 1]!);
    list = out;
  }
  const first = list[0]!;
  const last = list[list.length - 1]!;
  const dir = new THREE.Vector3(last[0]! - first[0]!, last[1]! - first[1]!, last[2]! - first[2]!);
  const tall = Math.abs(dir.y) > 0.72 * dir.length();
  const ref = tall ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
  const t = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const rings = list.map((s, i) => {
    const a = list[Math.max(0, i - 1)]!;
    const b = list[Math.min(list.length - 1, i + 1)]!;
    t.set(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!);
    if (t.lengthSq() < 1e-12) t.copy(dir);
    t.normalize();
    right.crossVectors(t, ref);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize();
    up.crossVectors(right, t).normalize();
    const q: V3[] = [];
    for (let k = 0; k < n; k++) {
      const ang = ((k + 0.5) / n) * Math.PI * 2;
      const c = Math.cos(ang);
      const d = Math.sin(ang);
      const e = 2 / s[5]!;
      const u = Math.sign(c) * Math.abs(c) ** e * s[3]!;
      const v = Math.sign(d) * Math.abs(d) ** e * s[4]!;
      q.push([s[0]! + right.x * u + up.x * v, s[1]! + right.y * u + up.y * v, s[2]! + right.z * u + up.z * v]);
    }
    return q;
  });
  // 遠級的細東西不封口。
  return skin(rings, !coarse || Math.max(...list.map((s) => Math.min(s[3]!, s[4]!))) > 0.08);
}

function plateSoup(p: VisualPart, level: WardenLevel): Soup {
  let out = p.outline!.map(([x, y]) => new THREE.Vector2(x, y));
  if (THREE.ShapeUtils.isClockWise(out)) out = out.reverse();
  const n = out.length;
  const t = Math.max(bold(p, level) ? FAR_THIN : 0, (p.thickness ?? 0.04) / 2);
  const bevel = level >= 2 ? 0 : (p.bevel ?? Math.min(0.02, t));
  const s: Soup = { p: [], x: [] };
  const at = (q: THREE.Vector2, z: number): V3 => [q.x, q.y, z];
  const inner = bevel > 0
    ? out.map((q, i) => {
        const a = out[(i + n - 1) % n]!;
        const b = out[(i + 1) % n]!;
        const d1 = q.clone().sub(a).normalize();
        const d2 = b.clone().sub(q).normalize();
        const n1 = new THREE.Vector2(-d1.y, d1.x);
        const n2 = new THREE.Vector2(-d2.y, d2.x);
        const m = n1.clone().add(n2);
        const k = bevel / Math.max(0.35, 0.5 * m.lengthSq());
        return q.clone().add(m.multiplyScalar(Math.min(k, bevel * 1.6)));
      })
    : out;
  const faces = (list: THREE.Vector2[], z: number, back: boolean): void => {
    for (const f of THREE.ShapeUtils.triangulateShape(list, [])) {
      const [a, b, c] = [at(list[f[0]!]!, z), at(list[f[1]!]!, z), at(list[f[2]!]!, z)];
      // 正面朝 −Z。
      if (back) pushTri(s, a, b, c);
      else pushTri(s, a, c, b);
    }
  };
  faces(inner, -t, false);
  faces(out, t, true);
  // 遠級的薄片不要側面。
  if (level < 3 || t > 0.04 || bold(p, level)) for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (bevel > 0) pushQuad(s, at(inner[i]!, -t), at(inner[j]!, -t), at(out[j]!, -t + bevel), at(out[i]!, -t + bevel));
    pushQuad(s, at(out[i]!, -t + bevel), at(out[j]!, -t + bevel), at(out[j]!, t), at(out[i]!, t));
  }
  const R = p.bend ?? 0;
  if (R !== 0) {
    // 橫向跨太多角度的邊從中間切開（同一條邊兩側的三角形做同樣的判斷，不會裂開）。
    const lim = Math.abs(R) * [0.24, 0.42, 0.95, 1.3][level]!;
    let src = s.p;
    for (let pass = 0; pass < 7; pass++) {
      const dst: number[] = [];
      let cut = false;
      for (let i = 0; i < src.length; i += 9) {
        const v: V3[] = [0, 3, 6].map((o) => [src[i + o]!, src[i + o + 1]!, src[i + o + 2]!]);
        const d = [0, 1, 2].map((k) => Math.abs(v[k]![0] - v[(k + 1) % 3]![0]));
        const k = d.indexOf(Math.max(...d));
        if (d[k]! <= lim) {
          for (const q of v) dst.push(...q);
          continue;
        }
        cut = true;
        const [a, b, c] = [v[k]!, v[(k + 1) % 3]!, v[(k + 2) % 3]!];
        const m: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
        dst.push(...a, ...m, ...c, ...m, ...b, ...c);
      }
      src = dst;
      if (!cut) break;
    }
    for (let i = 0; i < src.length; i += 3) {
      const a = src[i]! / R;
      const r = R - src[i + 2]!;
      src[i] = r * Math.sin(a);
      src[i + 2] = R - r * Math.cos(a);
    }
    s.p = src;
    s.x = new Array<number>(src.length / 3).fill(0);
  }
  return s;
}

const hash1 = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** 一片布：從 offset 往下掛，正面朝 −Z；下緣破爛，有直向的摺。兩面都有。 */
function clothSoup(p: VisualPart, level: WardenLevel, seed: number): Soup {
  const [top, length, bottom] = p.size;
  const cols = [8, 4, 3, 2][level]!;
  const rows = [10, 5, 2, 1][level]!;
  const R = p.bend ?? 0;
  const grid: V3[][] = [];
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    const w = top + (bottom - top) * v;
    const line: V3[] = [];
    for (let c = 0; c <= cols; c++) {
      const u = c / cols - 0.5;
      let y = -length * v;
      if (r === rows) y += length * (hash1(seed * 7 + c) * 0.2 - (c % 2 ? 0.06 : 0));
      const fold = level <= 1 ? Math.sin(u * 15 + seed) * 0.022 * v * Math.min(1, top * 3) : 0;
      let x = u * w;
      let z = fold;
      if (R !== 0) {
        const a = x / R;
        const rr = R - z;
        x = rr * Math.sin(a);
        z = R - rr * Math.cos(a);
      }
      line.push([x, y, z]);
    }
    grid.push(line);
  }
  const s: Soup = { p: [], x: [] };
  const w = (r: number): number => (r / rows) ** 1.4;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const [a, b, d, e] = [grid[r]![c]!, grid[r]![c + 1]!, grid[r + 1]![c + 1]!, grid[r + 1]![c]!];
    const [w0, w1] = [w(r), w(r + 1)];
    pushTri(s, a, b, d, w0, w0, w1);
    pushTri(s, a, d, e, w0, w1, w1);
    pushTri(s, a, d, b, w0, w1, w0);
    pushTri(s, a, e, d, w0, w1, w1);
  }
  return s;
}

/** 晶紋：貼在表面的筆畫（正面朝 −Z）。 */
function glyphSoup(p: VisualPart): Soup {
  const s: Soup = { p: [], x: [] };
  const g = GLYPHS[(p.glyph ?? 0) % GLYPHS.length]!;
  const k = p.size[0] / GLYPH_GRID;
  const w = p.size[1] / 2;
  const pt = (q: readonly [number, number]): V3 => [(q[0] - GLYPH_GRID / 2) * k, (q[1] - GLYPH_GRID / 2) * k, 0];
  const bar = (a: V3, b: V3): void => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    const [nx, ny] = [(-dy / l) * w, (dx / l) * w];
    pushQuad(s, [a[0] + nx, a[1] + ny, 0], [b[0] + nx, b[1] + ny, 0], [b[0] - nx, b[1] - ny, 0], [a[0] - nx, a[1] - ny, 0]);
  };
  for (const st of g.strokes) {
    if (st.t === 'line') bar(pt(st.a), pt(st.b));
    else if (st.t === 'arc') {
      const n = Math.max(3, Math.ceil((st.to - st.from) / 36));
      const q = (i: number): V3 => {
        const a = (st.from + ((st.to - st.from) * i) / n) * RAD;
        return pt([st.c[0] + Math.cos(a) * st.r, st.c[1] + Math.sin(a) * st.r]);
      };
      for (let i = 0; i < n; i++) bar(q(i), q(i + 1));
    } else {
      const c = pt(st.c);
      const r = w * 1.6;
      pushQuad(s, [c[0], c[1] + r, 0], [c[0] + r, c[1], 0], [c[0], c[1] - r, 0], [c[0] - r, c[1], 0]);
    }
  }
  return s;
}

function shapeSoup(p: VisualPart, level: WardenLevel, seed: number): Soup {
  const z = p.size;
  const scale = (s: Soup): Soup => {
    for (let i = 0; i < s.p.length; i++) s.p[i] = s.p[i]! * z[i % 3]!;
    return s;
  };
  const sides = (n: number, min = 3): number => (p.sides !== undefined && p.sides <= 6 ? p.sides : ring(p.sides ?? n, level, min));
  switch (p.shape) {
    case 'box':
      return boxSoup(z, level >= 2 ? 0 : (p.bevel ?? Math.min(z[0], z[1], z[2]) * 0.16));
    case 'sphere': {
      const rows = ring(9, level, 4);
      const profile: [number, number][] = [];
      for (let i = 0; i <= rows; i++) profile.push([Math.sin((i / rows) * Math.PI) * 0.5, -Math.cos((i / rows) * Math.PI) * 0.5]);
      return scale(latheSoup(profile, sides(12, 5)));
    }
    case 'cylinder':
      return scale(latheSoup([[0.5, -0.5], [0.5, 0.5]], sides(12, 5)));
    case 'cone':
      return scale(latheSoup([[0.5, -0.5], [0.001, 0.5]], sides(10, 4)));
    case 'torus':
      return torusSoup(level === 3 ? [z[0], Math.max(z[1], FAR_THIN * 2), z[2]] : z, sides(20, 7), [8, 4, 3, 2][level]!);
    case 'lathe': {
      const q = p.profile!;
      return scale(latheSoup(level >= 2 && q.length > (level === 3 ? 4 : 5) ? q.filter((_, i) => i === 0 || i === q.length - 1 || i % 2 === 1) : q, sides(12, 5)));
    }
    case 'loft': {
      const boxy = (p.sections![0]![5] ?? 2.6) >= 4;
      return scale(loftSoup(p.sections!, level === 3 ? (p.sides && p.sides >= 10 ? 6 : 4) : Math.min(p.sides ?? 99, level === 2 && p.sides ? Math.max(4, Math.ceil(p.sides * 0.7)) : 99, [16, boxy ? 8 : 10, boxy ? 8 : Math.max(...p.sections!.map((s) => Math.min(s[3], s[4]))) > 0.12 ? 6 : 5][level]!), level === 0 && !p.flat, level === 3, level === 2));
    }
    case 'plate':
      return scale(plateSoup(p, level));
    case 'cloth':
      return clothSoup(p, level, seed);
    case 'glyph':
      return glyphSoup(p);
  }
}

// ── 合併 ───────────────────────────────────────────────

/** 開放位址的雜湊表（位置與頂點去重；重複使用同一塊記憶體）。 */
class Welder {
  private head = new Int32Array(1 << 15);
  private next: Int32Array = new Int32Array(1 << 14);
  begin(n: number): void {
    this.head.fill(-1);
    if (this.next.length < n) this.next = new Int32Array(n * 2);
  }
  find(h: number, same: (j: number) => boolean): number {
    for (let j = this.head[h & 32767]!; j >= 0; j = this.next[j]!) if (same(j)) return j;
    return -1;
  }
  add(h: number, i: number): void {
    this.next[i] = this.head[h & 32767]!;
    this.head[h & 32767] = i;
  }
}
const weld = new Welder();
const mix = (a: number, b: number, c: number): number => (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791)) >>> 0;

/** 同一個部件裡位置相同、夾角小於 crease 的角共用法線（面積加權）。 */
function normalsOf(p: ArrayLike<number>, crease: number): Float32Array {
  const corners = p.length / 3;
  const face = new Float32Array(corners); // 前三格一組：未正規化的面法線
  const unit = new Float32Array(corners);
  for (let t = 0; t < corners; t += 3) {
    const o = t * 3;
    const ax = p[o + 3]! - p[o]!;
    const ay = p[o + 4]! - p[o + 1]!;
    const az = p[o + 5]! - p[o + 2]!;
    const bx = p[o + 6]! - p[o]!;
    const by = p[o + 7]! - p[o + 1]!;
    const bz = p[o + 8]! - p[o + 2]!;
    const n = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
    const l = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
    for (let k = 0; k < 3; k++) {
      face[t + k] = n[k]!;
      unit[t + k] = n[k]! / l;
    }
  }
  const out = new Float32Array(corners * 3);
  const cos = Math.cos(crease * RAD);
  const q = (i: number): number => Math.round(p[i]! * 5000);
  const group = new Int32Array(corners);
  const members: number[][] = [];
  weld.begin(corners);
  for (let i = 0; i < corners; i++) {
    const [x, y, z] = [q(i * 3), q(i * 3 + 1), q(i * 3 + 2)];
    const h = mix(x, y, z);
    const j = weld.find(h, (k) => q(k * 3) === x && q(k * 3 + 1) === y && q(k * 3 + 2) === z);
    if (j < 0) {
      weld.add(h, i);
      group[i] = members.length;
      members.push([i]);
    } else {
      group[i] = group[j]!;
      members[group[i]!]!.push(i);
    }
  }
  for (let i = 0; i < corners; i++) {
    const t = i - (i % 3);
    let [x, y, z] = [0, 0, 0];
    for (const m of members[group[i]!]!) {
      const u = m - (m % 3);
      if (u !== t && unit[t]! * unit[u]! + unit[t + 1]! * unit[u + 1]! + unit[t + 2]! * unit[u + 2]! < cos) continue;
      x += face[u]!;
      y += face[u + 1]!;
      z += face[u + 2]!;
    }
    const l = Math.hypot(x, y, z);
    out[i * 3] = l > 1e-12 ? x / l : unit[t]!;
    out[i * 3 + 1] = l > 1e-12 ? y / l : unit[t + 1]!;
    out[i * 3 + 2] = l > 1e-12 ? z / l : unit[t + 2]!;
  }
  return out;
}

const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

interface Look {
  color: number;
  rough: number;
  metal: number;
}

/** 部件沒有另外指定時，各材質的顏色、粗糙度、金屬度。 */
/** 一種材質在這種敵人身上的顏色、粗糙度、金屬度（部件可以另外指定）。 */
export function lookOf(v: EnemyVisualDef, m: PartMaterial): Look {
  const plate = { color: v.plateColor ?? v.trimColor, rough: v.plateFinish?.[0] ?? 0.68, metal: v.plateFinish?.[1] ?? 0.05 };
  switch (m) {
    case 'trim':
      return { color: v.trimColor, rough: 0.42, metal: 0.7 };
    case 'plate':
    case 'mask':
      return plate;
    case 'cloth':
      return { color: v.clothColor ?? 0x3a2f38, rough: 0.95, metal: 0 };
    case 'crystal':
      return { color: 0x9fc4d4, rough: 0.22, metal: 0 };
    case 'body':
      return { color: v.bodyColor, rough: 0.52, metal: 0.5 };
    default:
      return { color: 0x0b0b0e, rough: 0.6, metal: 0 };
  }
}

export const inLevel = (p: VisualPart, level: WardenLevel): boolean => !p.lod || (level >= p.lod[0] && level <= p.lod[1]);

/** 骨頭的樞紐點：沒有指定時沿用 M3-01 的規則（腿在頂端、翅膀在靠身體的一側、頭／環／輪在中心、其他在原點）。 */
export function pivotOf(v: EnemyVisualDef, bone: number): V3 {
  for (const [k, p] of Object.entries(v.pivots ?? {})) if (boneOf(k as PartAnim) === bone) return [...p];
  const p = v.parts.find((x) => boneOf(x.anim) === bone);
  if (!p) return [0, 0, 0];
  const name = WARDEN_BONES[bone]!;
  if (name.startsWith('leg')) return [p.offset[0], p.offset[1] + p.size[1] / 2, p.offset[2]];
  if (name === 'flapL') return [p.offset[0] + p.size[0] / 2, p.offset[1], p.offset[2]];
  if (name === 'flapR') return [p.offset[0] - p.size[0] / 2, p.offset[1], p.offset[2]];
  if (name === 'head' || name === 'spin' || name === 'wheel') return [...p.offset];
  return [0, 0, 0];
}

const _mat = new THREE.Matrix4();
const _eul = new THREE.Euler();

/** 部件在敵人本地座標的三角形（測試與展示工具也用）。 */
export function partTriangles(p: VisualPart, level: WardenLevel, seed: number): Soup {
  const s = shapeSoup(p, level, seed);
  const r = p.rot;
  _mat.makeRotationFromEuler(_eul.set((r?.[0] ?? 0) * RAD, (r?.[1] ?? 0) * RAD, (r?.[2] ?? 0) * RAD));
  const m = _mat.elements;
  const fx = p.flip ? -1 : 1;
  const [ox, oy, oz] = p.offset;
  const q = s.p;
  for (let i = 0; i < q.length; i += 3) {
    const [x, y, z] = [q[i]!, q[i + 1]!, q[i + 2]!];
    q[i] = fx * (m[0]! * x + m[4]! * y + m[8]! * z + ox);
    q[i + 1] = m[1]! * x + m[5]! * y + m[9]! * z + oy;
    q[i + 2] = m[2]! * x + m[6]! * y + m[10]! * z + oz;
  }
  // 立體的東西依體積正負翻面；布與晶紋是開放的面，鏡像時才翻。
  let flip = p.flip ?? false;
  if (p.shape !== 'cloth' && p.shape !== 'glyph') {
    let vol = 0;
    const [cx, cy, cz] = [q[0]!, q[1]!, q[2]!];
    for (let i = 0; i < q.length; i += 9) {
      const [ax, ay, az] = [q[i]! - cx, q[i + 1]! - cy, q[i + 2]! - cz];
      const [bx, by, bz] = [q[i + 3]! - cx, q[i + 4]! - cy, q[i + 5]! - cz];
      const [dx, dy, dz] = [q[i + 6]! - cx, q[i + 7]! - cy, q[i + 8]! - cz];
      vol += ax * (by * dz - bz * dy) + ay * (bz * dx - bx * dz) + az * (bx * dy - by * dx);
    }
    flip = vol < 0;
  }
  if (flip) for (let i = 0; i < q.length; i += 9) {
    for (let k = 0; k < 3; k++) {
      const v = q[i + 3 + k]!;
      q[i + 3 + k] = q[i + 6 + k]!;
      q[i + 6 + k] = v;
    }
    const j = i / 3;
    const w = s.x[j + 1]!;
    s.x[j + 1] = s.x[j + 2]!;
    s.x[j + 2] = w;
  }
  return s;
}

/** 眼縫：沿最長的軸的位置（0–1，中央 = 0.5；著色器再換成離中央多遠，面中間沒有頂點也能內插）。 */
function slitCoords(s: Soup, p: VisualPart): void {
  const q = s.p;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < q.length; i++) {
    min[i % 3] = Math.min(min[i % 3]!, q[i]!);
    max[i % 3] = Math.max(max[i % 3]!, q[i]!);
  }
  const d = [0, 1, 2].map((k) => max[k]! - min[k]!);
  const k = d.indexOf(Math.max(...d));
  void p;
  for (let i = 0; i < s.x.length; i++) s.x[i] = Math.min(1, Math.max(0, (q[i * 3 + k]! - min[k]!) / Math.max(1e-4, d[k]!)));
}

/** 頂點遮蔽：把立體部件塞進體素格，沿法線半球走幾步看有沒有被擋住（凹處、甲片下面變暗）。 */
class Occupancy {
  private readonly cell: number;
  private readonly n: [number, number, number];
  private readonly o: V3;
  private readonly bits: Uint8Array;
  constructor(min: V3, max: V3) {
    const size = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
    this.cell = Math.min(0.055, Math.max(0.018, size / 48));
    this.o = [min[0] - this.cell, min[1] - this.cell, min[2] - this.cell];
    this.n = [0, 1, 2].map((k) => Math.ceil((max[k]! - min[k]!) / this.cell) + 3) as [number, number, number];
    this.bits = new Uint8Array(this.n[0] * this.n[1] * this.n[2]);
  }
  private at(x: number, y: number, z: number): number {
    const i = Math.floor((x - this.o[0]) / this.cell);
    const j = Math.floor((y - this.o[1]) / this.cell);
    const k = Math.floor((z - this.o[2]) / this.cell);
    if (i < 0 || j < 0 || k < 0 || i >= this.n[0] || j >= this.n[1] || k >= this.n[2]) return -1;
    return i + this.n[0] * (j + this.n[1] * k);
  }
  add(q: ArrayLike<number>): void {
    const step = this.cell * 0.8;
    for (let i = 0; i < q.length; i += 9) {
      const e1 = Math.hypot(q[i + 3]! - q[i]!, q[i + 4]! - q[i + 1]!, q[i + 5]! - q[i + 2]!);
      const e2 = Math.hypot(q[i + 6]! - q[i]!, q[i + 7]! - q[i + 1]!, q[i + 8]! - q[i + 2]!);
      const e3 = Math.hypot(q[i + 6]! - q[i + 3]!, q[i + 7]! - q[i + 4]!, q[i + 8]! - q[i + 5]!);
      const n = Math.min(60, Math.ceil(Math.max(e1, e2, e3) / step));
      for (let a = 0; a <= n; a++) for (let b = 0; b <= n - a; b++) {
        const [u, v] = [a / n, b / n];
        const w = 1 - u - v;
        const c = this.at(q[i]! * w + q[i + 3]! * u + q[i + 6]! * v, q[i + 1]! * w + q[i + 4]! * u + q[i + 7]! * v, q[i + 2]! * w + q[i + 5]! * u + q[i + 8]! * v);
        if (c >= 0) this.bits[c] = 1;
      }
    }
  }
  open(p: ArrayLike<number>, i: number, nx: number, ny: number, nz: number): number {
    const c = this.cell;
    let sum = 0;
    let hit = 0;
    const [x, y, z] = [p[i]! + nx * c * 1.7, p[i + 1]! + ny * c * 1.7, p[i + 2]! + nz * c * 1.7];
    for (const d of AO_DIRS) {
      const k = d[0] * nx + d[1] * ny + d[2] * nz;
      if (k < 0.2) continue;
      sum += k;
      for (let s = 1; s <= 6; s++) {
        const j = this.at(x + d[0] * c * s, y + d[1] * c * s, z + d[2] * c * s);
        if (j < 0) break;
        if (this.bits[j]) {
          hit += k * (1 - (s - 1) / 7);
          break;
        }
      }
    }
    return sum > 0 ? 1 - hit / sum : 1;
  }
}
const AO_DIRS: readonly V3[] = (() => {
  const out: V3[] = [];
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
    const l = Math.hypot(x, y, z);
    if (l > 0) out.push([x / l, y / l, z / l]);
  }
  return out;
})();

/** 沒有指定級數的小零件：中級省略 16 cm 以下、遠級省略 30 cm 以下的（眼縫與弱點永遠保留）。 */
function tooSmall(p: VisualPart, s: Soup, level: WardenLevel): boolean {
  if (p.material === 'eye' || p.material === 'weak' || p.material === 'glow' || p.crown) return false;
  let size = 0;
  for (let k = 0; k < 3; k++) {
    let [lo, hi] = [Infinity, -Infinity];
    for (let i = k; i < s.p.length; i += 3) {
      lo = Math.min(lo, s.p[i]!);
      hi = Math.max(hi, s.p[i]!);
    }
    size = Math.max(size, hi - lo);
  }
  return size < (level === 3 ? 0.3 : 0.16);
}

/** 做出一級細節。 */
export function buildWarden(v: EnemyVisualDef, level: WardenLevel): WardenGeometry {
  interface Piece {
    p: VisualPart;
    index: number;
    soup: Soup;
    normal: Float32Array;
    key: number;
  }
  const pieces: Piece[] = [];
  let plate = 0;
  v.parts.forEach((p, index) => {
    // 外甲片的鍵只看資料順序，各級相同。
    const key = p.crown ? CROWN_KEY + p.crown : p.material === 'plate' && plate < PLATE_KEYS ? ++plate : 0;
    if (p.material === 'shield' || !inLevel(p, level)) return;
    const soup = partTriangles(p, level, index + 1);
    if (!p.lod && level >= 2 && tooSmall(p, soup, level)) return;
    if (p.material === 'eye' || p.material === 'glow') slitCoords(soup, p);
    pieces.push({ p, index, soup, normal: normalsOf(soup.p, p.flat ? 1 : p.shape === 'cloth' ? 80 : 44), key });
  });
  // 布放最後（drawRange 可以整段省略）。
  pieces.sort((a, b) => Number(a.p.material === 'cloth') - Number(b.p.material === 'cloth'));
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  let corners = 0;
  for (const { soup } of pieces) {
    corners += soup.x.length;
    for (let i = 0; i < soup.p.length; i++) {
      min[i % 3] = Math.min(min[i % 3]!, soup.p[i]!);
      max[i % 3] = Math.max(max[i % 3]!, soup.p[i]!);
    }
  }
  if (corners === 0) {
    min.fill(0);
    max.fill(0);
  }
  const occ = level <= 2 ? new Occupancy(min, max) : null;
  if (occ) for (const c of pieces) if (c.p.material !== 'cloth' && c.p.shape !== 'glyph') occ.add(c.soup.p);
  const focus = v.focus ?? [0, (min[1] + max[1]) / 2, min[2]];
  const reach = Math.max(0.3, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) * 0.62);

  const pos = new Float32Array(corners * 3);
  const nrm = new Int8Array(corners * 4);
  const tint = new Uint8Array(corners * 4);
  const part = new Uint8Array(corners * 4);
  const mask = new Uint8Array(corners * 4);
  const index: number[] = [];
  const triPart: number[] = [];
  const bones: WardenGeometry['bones'] = WARDEN_BONES.map(() => ({ center: [0, 0, 0] as V3, radius: 0, low: 0 }));
  const boneN = new Array<number>(BONE_COUNT).fill(0);
  const plates: WardenGeometry['plates'] = [];
  let count = 0;
  let solidIndices = 0;
  weld.begin(corners);
  const u8 = (x: number): number => Math.max(0, Math.min(255, Math.round(x * 255)));
  for (const { p, index: pi, soup, normal, key } of pieces) {
    const look = lookOf(v, p.material);
    const hex = p.color ?? look.color;
    const shade = p.shade ?? 1;
    const rgb = [16, 8, 0].map((s) => u8(Math.sqrt(Math.min(1, toLinear(((hex >> s) & 255) / 255) * shade))));
    const rough = u8(p.roughness ?? look.rough);
    const metal = u8(p.metalness ?? look.metal);
    const bone = boneOf(p.anim);
    const mat = MAT_OF[p.material as Exclude<PartMaterial, 'shield'>];
    const vary = u8(hash1(pi * 3.7 + 1));
    const q = soup.p;
    const c: V3 = [0, 0, 0];
    for (let i = 0; i < q.length; i++) c[i % 3] = c[i % 3]! + q[i]! / soup.x.length;
    if (key > 0 && key <= PLATE_KEYS) {
      let size = 0;
      for (let i = 0; i < q.length; i += 3) size = Math.max(size, Math.hypot(q[i]! - c[0], q[i + 1]! - c[1], q[i + 2]! - c[2]));
      plates.push({ key, center: c, size, color: hex });
    }
    if (key < CROWN_KEY) {
      const b = bones[bone]!;
      for (let k = 0; k < 3; k++) b.center[k] = b.center[k]! + c[k]! * soup.x.length;
      boneN[bone] = boneN[bone]! + soup.x.length;
    }
    for (let t = 0; t < soup.x.length; t += 3) {
      const o = t * 3;
      // 太小的三角形（端面收成尖的地方）略過。
      const ax = q[o + 3]! - q[o]!;
      const ay = q[o + 4]! - q[o + 1]!;
      const az = q[o + 5]! - q[o + 2]!;
      const bx = q[o + 6]! - q[o]!;
      const by = q[o + 7]! - q[o + 1]!;
      const bz = q[o + 8]! - q[o + 2]!;
      const fx = ay * bz - az * by;
      const fy = az * bx - ax * bz;
      const fz = ax * by - ay * bx;
      if (fx * fx + fy * fy + fz * fz < 1e-12) continue;
      const [gx, gy, gz] = [Math.abs(fx), Math.abs(fy), Math.abs(fz)];
      const plane = gy >= gx && gy >= gz ? 1 : gx >= gz ? 0 : 2;
      for (let k = 0; k < 3; k++) {
        const s = t + k;
        const [x, y, z] = [q[s * 3]!, q[s * 3 + 1]!, q[s * 3 + 2]!];
        const [nx, ny, nz] = [normal[s * 3]!, normal[s * 3 + 1]!, normal[s * 3 + 2]!];
        const [ix, iy, iz] = [Math.round(nx * 127), Math.round(ny * 127), Math.round(nz * 127)];
        const px = mat === WARDEN_MAT.seam || mat === WARDEN_MAT.ember ? Math.min(1, Math.hypot(x - focus[0], y - focus[1], z - focus[2]) / reach) : soup.x[s]!;
        const m0 = u8(px);
        const h = mix(Math.round(x * 4000), Math.round(y * 4000), Math.round(z * 4000)) ^ mix(ix, iy, iz * 4 + plane) ^ pi;
        let j = weld.find(h, (e) => part[e * 4 + 3] === plane && triPartOf[e] === pi && nrm[e * 4] === ix && nrm[e * 4 + 1] === iy && nrm[e * 4 + 2] === iz && mask[e * 4] === m0 && Math.abs(pos[e * 3]! - x) + Math.abs(pos[e * 3 + 1]! - y) + Math.abs(pos[e * 3 + 2]! - z) < 2e-4);
        if (j < 0) {
          j = count++;
          triPartOf[j] = pi;
          pos.set([x, y, z], j * 3);
          nrm.set([ix, iy, iz, 0], j * 4);
          tint.set([rgb[0]!, rgb[1]!, rgb[2]!, rough], j * 4);
          part.set([bone, mat, key, plane], j * 4);
          mask.set([m0, u8(occ ? occ.open(q, s * 3, nx, ny, nz) : 1), metal, vary], j * 4);
          weld.add(h, j);
        }
        index.push(j);
      }
      triPart.push(pi);
    }
    if (p.material !== 'cloth') solidIndices = index.length;
  }
  triPartOf.length = 0;
  for (let b = 0; b < BONE_COUNT; b++) {
    const n = boneN[b]!;
    const e = bones[b]!;
    if (n === 0) continue;
    for (let k = 0; k < 3; k++) e.center[k] = e.center[k]! / n;
    // 半徑取平均距離（倒塌時當成一塊石頭落地）。
    let sum = 0;
    let m = 0;
    let low = Infinity;
    for (let i = 0; i < count; i++) {
      if (part[i * 4] !== b || part[i * 4 + 2]! >= CROWN_KEY) continue;
      sum += Math.hypot(pos[i * 3]! - e.center[0], pos[i * 3 + 1]! - e.center[1], pos[i * 3 + 2]! - e.center[2]);
      low = Math.min(low, pos[i * 3 + 1]!);
      m++;
    }
    e.radius = m > 0 ? sum / m : 0;
    e.low = Number.isFinite(low) ? low : 0;
  }
  return {
    position: pos.slice(0, count * 3),
    normal: nrm.slice(0, count * 4),
    tint: tint.slice(0, count * 4),
    part: part.slice(0, count * 4),
    mask: mask.slice(0, count * 4),
    index: count > 65535 ? new Uint32Array(index) : new Uint16Array(index),
    solidIndices,
    triangles: index.length / 3,
    vertices: count,
    partOfTri: new Uint16Array(triPart),
    bones,
    plates,
    min,
    max,
  };
}

/** 去重時每個頂點屬於哪個部件（重複使用）。 */
const triPartOf: number[] = [];

/** 轉成 three 的幾何（InstancedMesh 用；包圍球固定，不做視錐剔除）。 */
/**
 * 冰殼往外推的方向（M7-17）：同一根骨頭、同一個位置的頂點取法線的平均，所以硬邊推開之後不會裂開。
 * Int8 × 4（第四格不用），一個頂點 4 bytes。
 */
function outwardOf(g: WardenGeometry): Int8Array {
  const n = g.vertices;
  const sum = new Map<number, number[]>();
  const keys = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const q = (k: number): number => Math.round(g.position[i * 3 + k]! * 500) + 16384;
    keys[i] = (((q(0) * 32768 + q(1)) * 32768 + q(2)) % 9007199254740881) + g.part[i * 4]! * 0.03125;
    let a = sum.get(keys[i]!);
    if (!a) sum.set(keys[i]!, (a = [0, 0, 0]));
    for (let k = 0; k < 3; k++) a[k] = a[k]! + g.normal[i * 4 + k]!;
  }
  const out = new Int8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const a = sum.get(keys[i]!)!;
    const l = Math.hypot(a[0]!, a[1]!, a[2]!) || 1;
    for (let k = 0; k < 3; k++) out[i * 4 + k] = Math.round((a[k]! / l) * 127);
  }
  return out;
}

export function wardenBufferGeometry(g: WardenGeometry): THREE.BufferGeometry {
  const b = new THREE.BufferGeometry();
  b.setAttribute('position', new THREE.BufferAttribute(g.position, 3));
  b.setAttribute('normal', new THREE.BufferAttribute(g.normal, 4, true));
  b.setAttribute('aTint', new THREE.BufferAttribute(g.tint, 4, true));
  b.setAttribute('aPart', new THREE.BufferAttribute(g.part, 4, false));
  b.setAttribute('aMask', new THREE.BufferAttribute(g.mask, 4, true));
  b.setAttribute('aOut', new THREE.BufferAttribute(outwardOf(g), 4, true));
  b.setIndex(new THREE.BufferAttribute(g.index, 1));
  b.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 4);
  return b;
}
