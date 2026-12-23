// 槍模部件與幾何（M6-02）：倒角方塊、側面輪廓擠出（prism）、車削件（cyl／lathe／tube）、瞄具框（frame）與鏡片（pane）。
//
// - 全部是程序幾何。size 的意義：box／prism／frame／pane = 寬、高、長（外框）；cyl／lathe／tube = 半徑、半徑、長（軸沿 Z）。
// - prism 的 profile 是側面輪廓 [z, y]（相對 pos），沿 X 擠出 size[0] 寬；taper = 前端（z 最小處）的寬度比例。
// - frame 的 profile 是正面外框 [x, y]（相對 pos），往內縮 wall 得到開口，沿 Z 擠出 size[2]。pane 是同一平面上的薄片。
// - 倒角面寫入「邊緣距離 = 0」的 swBox／swHalf，表面著色器就只在倒角上露出金屬磨損；其他面寫入「離邊緣很遠」。
// - 所有幾何都是非索引、屬性一致（position、normal、uv、swBox、swHalf），可以直接合併。
import * as THREE from 'three';
import { DEG2RAD } from '@/core/math';

/**
 * body／accent 烤漆、metal 槍鋼、trim 拋光鑲邊、dark 聚合物、grip 滾花握把、glow 發光、lens 不透明鏡面、
 * reticle 分劃鏡片（半透明）、suit 手套布料、armor 前臂裝甲、heat 散熱鰭片。
 */
export type ModelMaterialKey = 'body' | 'accent' | 'metal' | 'trim' | 'dark' | 'grip' | 'glow' | 'lens' | 'reticle' | 'suit' | 'armor' | 'heat';
export type ModelPartGroup = 'static' | 'magazine' | 'pump' | 'spin';
export type ModelShape = 'box' | 'cyl' | 'prism' | 'lathe' | 'tube' | 'frame' | 'pane';
export type V2 = [number, number];
export type V3 = [number, number, number];

export interface ModelPart {
  name: string;
  shape: ModelShape;
  size: V3;
  pos: V3;
  /** 度（YXZ 順序）。 */
  rot?: V3;
  mat: ModelMaterialKey;
  group: ModelPartGroup;
  /** 細節部件：低細節版省略。 */
  detail?: boolean;
  /** 圓形的分段數（預設依細節）。 */
  segments?: number;
  /** 倒角（m；省略時依尺寸自動，0 = 不倒角）。 */
  bevel?: number;
  /** prism：[z, y]；lathe：[z, r]（z 由前往後）；frame／pane：[x, y]。都相對 pos。 */
  profile?: V2[];
  /** prism：前端寬度比例（預設 1）。 */
  taper?: number;
  /** tube：內半徑；frame：框厚。 */
  wall?: number;
}

/** 從 a 指向 b 的方向換成 YXZ 歐拉角（度），讓 +Z 軸對齊該方向。 */
export function lookRotation(dx: number, dy: number, dz: number): V3 {
  const yaw = Math.atan2(dx, dz);
  const pitch = Math.atan2(-dy, Math.hypot(dx, dz));
  return [pitch / DEG2RAD, yaw / DEG2RAD, 0];
}

/** 圓角矩形外框（逆時針，中心在原點）。 */
export function roundedRect(w: number, h: number, r: number, seg = 3): V2[] {
  const rr = Math.min(r, w / 2, h / 2);
  const out: V2[] = [];
  const corners: [number, number, number][] = [
    [w / 2 - rr, h / 2 - rr, 0],
    [-w / 2 + rr, h / 2 - rr, 90],
    [-w / 2 + rr, -h / 2 + rr, 180],
    [w / 2 - rr, -h / 2 + rr, 270],
  ];
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= seg; i++) {
      const a = (a0 + (90 * i) / seg) * DEG2RAD;
      out.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
    }
  }
  return out;
}

/** 正多邊形或圓（逆時針）。 */
export function regularPolygon(r: number, n: number, phaseDeg = 0, sy = 1): V2[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (phaseDeg + (360 * i) / n) * DEG2RAD;
    return [Math.cos(a) * r, Math.sin(a) * r * sy] as V2;
  });
}

function signedArea(p: readonly V2[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, y0] = p[i]!;
    const [x1, y1] = p[(i + 1) % p.length]!;
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

/** 每個頂點沿角平分線往內縮 d（逆時針多邊形；尖角限制最長 3d）。 */
export function insetPolygon(p: readonly V2[], d: number): V2[] {
  const n = p.length;
  return p.map((cur, i) => {
    const a = p[(i + n - 1) % n]!;
    const b = p[(i + 1) % n]!;
    const e0 = norm(cur[0] - a[0], cur[1] - a[1]);
    const e1 = norm(b[0] - cur[0], b[1] - cur[1]);
    // 逆時針多邊形的內側法線 = (-dy, dx)。
    const n0: V2 = [-e0[1], e0[0]];
    const n1: V2 = [-e1[1], e1[0]];
    const m = norm(n0[0] + n1[0], n0[1] + n1[1]);
    const cos = m[0] * n0[0] + m[1] * n0[1];
    const k = d / Math.max(1 / 3, cos);
    return [cur[0] + m[0] * k, cur[1] + m[1] * k];
  });
}

/** 切掉每個角（兩側各 c，最多用掉邊長的 40%）。 */
export function chamferPolygon(p: readonly V2[], c: number): V2[] {
  const n = p.length;
  const out: V2[] = [];
  for (let i = 0; i < n; i++) {
    const cur = p[i]!;
    const a = p[(i + n - 1) % n]!;
    const b = p[(i + 1) % n]!;
    const la = Math.hypot(a[0] - cur[0], a[1] - cur[1]);
    const lb = Math.hypot(b[0] - cur[0], b[1] - cur[1]);
    const cross = (cur[0] - a[0]) * (b[1] - cur[1]) - (cur[1] - a[1]) * (b[0] - cur[0]);
    const turn = Math.abs(cross) / Math.max(1e-12, la * lb);
    if (turn < 0.35) {
      out.push(cur);
      continue;
    }
    const ca = Math.min(c, la * 0.4) / Math.max(1e-9, la);
    const cb = Math.min(c, lb * 0.4) / Math.max(1e-9, lb);
    out.push([cur[0] + (a[0] - cur[0]) * ca, cur[1] + (a[1] - cur[1]) * ca], [cur[0] + (b[0] - cur[0]) * cb, cur[1] + (b[1] - cur[1]) * cb]);
  }
  return out;
}

function norm(x: number, y: number): V2 {
  const l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
}

const FAR = 1e4;

/** 三角形收集器：position、normal、uv（0）、swBox（0）、swHalf（倒角或一般面）。 */
class Tris {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly half: number[] = [];

  vertex(p: Readonly<V3>, n: Readonly<V3>, edge: boolean): void {
    this.pos.push(p[0], p[1], p[2]);
    this.nrm.push(n[0], n[1], n[2]);
    if (edge) this.half.push(FAR, 0, 0);
    else this.half.push(0, FAR, FAR);
  }

  /** 平面三角形（法線由繞行方向決定）。 */
  tri(a: V3, b: V3, c: V3, edge = false): void {
    const n = normalOf(a, b, c);
    if (!n) return;
    this.vertex(a, n, edge);
    this.vertex(b, n, edge);
    this.vertex(c, n, edge);
  }

  quad(a: V3, b: V3, c: V3, d: V3, edge = false): void {
    this.tri(a, b, c, edge);
    this.tri(a, c, d, edge);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    const n = this.pos.length / 3;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.nrm), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    g.setAttribute('swBox', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('swHalf', new THREE.BufferAttribute(new Float32Array(this.half), 3));
    return g;
  }
}

function normalOf(a: V3, b: V3, c: V3): V3 | null {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const x = uy * vz - uz * vy;
  const y = uz * vx - ux * vz;
  const z = ux * vy - uy * vx;
  const l = Math.hypot(x, y, z);
  return l > 1e-14 ? [x / l, y / l, z / l] : null;
}

function triangulate(p: readonly V2[]): number[][] {
  return THREE.ShapeUtils.triangulateShape(p.map(([x, y]) => new THREE.Vector2(x, y)), []);
}

/** 側面輪廓擠出（沿 X）：倒角 = 兩側面的邊緣各縮 bevel，輪廓的轉角也切掉。 */
function prismGeometry(profile: readonly V2[], width: number, bevel: number, taper: number): THREE.BufferGeometry {
  // 輪廓座標 (z, y)：從 +X 看過去 z 往左。統一成 (−z, y) 逆時針，之後 +X 面的繞行就是正的。
  let pts = profile.map(([z, y]) => [-z, y] as V2);
  if (signedArea(pts) < 0) pts = pts.reverse();
  if (bevel > 0) pts = chamferPolygon(pts, bevel);
  const inner = bevel > 0 ? insetPolygon(pts, bevel) : pts;
  const zs = pts.map((p) => -p[0]);
  const z0 = Math.min(...zs);
  const z1 = Math.max(...zs);
  const half = width / 2;
  const at = (p: V2, side: number, inset: number): V3 => {
    const z = -p[0];
    const k = z1 > z0 ? taper + ((1 - taper) * (z - z0)) / (z1 - z0) : 1;
    return [side * (half * k - inset), p[1], z];
  };
  const t = new Tris();
  const faces = triangulate(inner);
  const n = pts.length;
  for (const f of faces) {
    const [a, b, c] = f as [number, number, number];
    t.tri(at(inner[a]!, 1, 0), at(inner[b]!, 1, 0), at(inner[c]!, 1, 0));
    t.tri(at(inner[c]!, -1, 0), at(inner[b]!, -1, 0), at(inner[a]!, -1, 0));
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const p = pts[i]!;
    const q = pts[j]!;
    t.quad(at(p, -1, bevel), at(q, -1, bevel), at(q, 1, bevel), at(p, 1, bevel));
    if (bevel > 0) {
      t.quad(at(p, 1, bevel), at(q, 1, bevel), at(inner[j]!, 1, 0), at(inner[i]!, 1, 0), true);
      t.quad(at(q, -1, bevel), at(p, -1, bevel), at(inner[i]!, -1, 0), at(inner[j]!, -1, 0), true);
    }
  }
  return t.build();
}

/** 車削（繞 Z 軸）：profile 由前往後 [z, r]；繞圓周平滑，沿輪廓的轉折保持銳利。 */
function latheGeometry(profile: readonly V2[], segments: number, edges?: readonly boolean[], closed = false): THREE.BufferGeometry {
  const t = new Tris();
  const cos: number[] = [];
  const sin: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = ((i % segments) / segments) * Math.PI * 2;
    cos.push(Math.cos(a));
    sin.push(Math.sin(a));
  }
  const count = closed ? profile.length : profile.length - 1;
  for (let k = 0; k < count; k++) {
    const [z0, r0] = profile[k]!;
    const [z1, r1] = profile[(k + 1) % profile.length]!;
    if (r0 < 1e-9 && r1 < 1e-9) continue;
    const [nz, nr] = norm(-(r1 - r0), z1 - z0);
    const edge = edges?.[k] ?? false;
    for (let i = 0; i < segments; i++) {
      const p = (z: number, r: number, j: number): V3 => [cos[j]! * r, sin[j]! * r, z];
      const m = (j: number): V3 => [cos[j]! * nr, sin[j]! * nr, nz];
      if (r0 > 1e-9) {
        t.vertex(p(z0, r0, i), m(i), edge);
        t.vertex(p(z0, r0, i + 1), m(i + 1), edge);
        t.vertex(p(z1, r1, i), m(i), edge);
      }
      if (r1 > 1e-9) {
        t.vertex(p(z0, r0, i + 1), m(i + 1), edge);
        t.vertex(p(z1, r1, i + 1), m(i + 1), edge);
        t.vertex(p(z1, r1, i), m(i), edge);
      }
    }
  }
  return t.build();
}

/** 瞄具框：外框往內縮 wall 的環，沿 Z 擠出，前後外緣倒角。 */
function frameGeometry(outer: readonly V2[], wall: number, length: number, bevel: number): THREE.BufferGeometry {
  const pts = signedArea(outer) < 0 ? [...outer].reverse() : [...outer];
  const inner = insetPolygon(pts, wall);
  const lip = bevel > 0 ? insetPolygon(pts, bevel) : pts;
  const z0 = -length / 2;
  const z1 = length / 2;
  const t = new Tris();
  const n = pts.length;
  const at = (p: V2, z: number): V3 => [p[0], p[1], z];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [a, b] = [pts[i]!, pts[j]!];
    const [c, d] = [inner[i]!, inner[j]!];
    const [e, f] = [lip[i]!, lip[j]!];
    t.quad(at(a, z1 - bevel), at(a, z0 + bevel), at(b, z0 + bevel), at(b, z1 - bevel));
    t.quad(at(d, z1), at(d, z0), at(c, z0), at(c, z1));
    t.quad(at(e, z1), at(f, z1), at(d, z1), at(c, z1));
    t.quad(at(f, z0), at(e, z0), at(c, z0), at(d, z0));
    if (bevel > 0) {
      t.quad(at(a, z1 - bevel), at(b, z1 - bevel), at(f, z1), at(e, z1), true);
      t.quad(at(b, z0 + bevel), at(a, z0 + bevel), at(e, z0), at(f, z0), true);
    }
  }
  return t.build();
}

/** 朝 +Z 的薄片；uv = 以外框半徑正規化的座標（−1..1，鏡片邊緣的暗角用）。 */
function paneGeometry(outline: readonly V2[]): THREE.BufferGeometry {
  const pts = signedArea(outline) < 0 ? [...outline].reverse() : [...outline];
  const t = new Tris();
  for (const f of triangulate(pts)) {
    const [a, b, c] = f as [number, number, number];
    t.tri([pts[a]![0], pts[a]![1], 0], [pts[b]![0], pts[b]![1], 0], [pts[c]![0], pts[c]![1], 0]);
  }
  const g = t.build();
  const hw = Math.max(1e-6, ...pts.map((p) => Math.abs(p[0])));
  const hh = Math.max(1e-6, ...pts.map((p) => Math.abs(p[1])));
  const pos = g.getAttribute('position');
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / hw, pos.getY(i) / hh);
  return g;
}

function cylinderProfile(r: number, len: number, c: number): { profile: V2[]; edges: boolean[] } {
  const h = len / 2;
  if (c <= 0) return { profile: [[-h, 0], [-h, r], [h, r], [h, 0]], edges: [false, false, false] };
  return {
    profile: [[-h, 0], [-h, r - c], [-h + c, r], [h - c, r], [h, r - c], [h, 0]],
    edges: [false, true, false, true, false],
  };
}

/** 自動倒角：最薄邊的 16%，最多 2.2 mm；太薄的部件不倒角。 */
function autoBevel(min: number): number {
  return min < 0.0045 ? 0 : Math.min(0.0022, min * 0.16);
}

export interface PartGeometryOptions {
  segments: number;
  /** 低細節版：不倒角。 */
  simple?: boolean;
}

/** 部件幾何（已套用旋轉與位置）。 */
export function partGeometry(p: Readonly<ModelPart>, options: PartGeometryOptions): THREE.BufferGeometry {
  const seg = Math.max(3, p.segments !== undefined ? Math.min(p.segments, options.segments) : options.segments);
  const [sx, sy, sz] = p.size;
  const bevel = options.simple ? 0 : (p.bevel ?? autoBevel(p.shape === 'cyl' ? Math.min(sx * 1.4, sz) : p.shape === 'prism' || p.shape === 'box' ? Math.min(sx, sy, sz) : 0.006));
  let g: THREE.BufferGeometry;
  switch (p.shape) {
    case 'box':
      g = prismGeometry([[-sz / 2, -sy / 2], [sz / 2, -sy / 2], [sz / 2, sy / 2], [-sz / 2, sy / 2]], sx, bevel, p.taper ?? 1);
      break;
    case 'prism':
      g = prismGeometry(p.profile!, sx, bevel, p.taper ?? 1);
      break;
    case 'lathe':
      g = latheGeometry(p.profile!, seg);
      break;
    case 'tube': {
      const h = sz / 2;
      const r = sx;
      const ri = p.wall ?? r * 0.8;
      const c = options.simple ? 0 : Math.min(0.0015, (r - ri) * 0.35);
      g =
        c > 0
          ? latheGeometry([[-h, ri], [-h, r - c], [-h + c, r], [h - c, r], [h, r - c], [h, ri]], seg, [false, true, false, true, false, false], true)
          : latheGeometry([[-h, ri], [-h, r], [h, r], [h, ri]], seg, undefined, true);
      break;
    }
    case 'frame':
      g = frameGeometry(p.profile!, p.wall ?? 0.003, sz, options.simple ? 0 : Math.min(0.0012, (p.wall ?? 0.003) * 0.35));
      break;
    case 'pane':
      g = paneGeometry(p.profile!);
      break;
    default: {
      const { profile, edges } = cylinderProfile(sx, sz, bevel);
      g = latheGeometry(profile, seg, edges);
    }
  }
  if (p.rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(p.rot[0] * DEG2RAD, p.rot[1] * DEG2RAD, p.rot[2] * DEG2RAD, 'YXZ')));
  g.translate(p.pos[0], p.pos[1], p.pos[2]);
  return g;
}

export function triangleCount(g: THREE.BufferGeometry): number {
  return g.index ? g.index.count / 3 : g.getAttribute('position').count / 3;
}

/** 部件清單建構器。 */
export class PartList {
  readonly parts: ModelPart[] = [];
  /** 之後加入的部件都標成細節部件（低細節省略）。 */
  detail = false;
  /** 彈匣群組改成 static（過熱式武器的固定散熱匣）。 */
  staticMagazine = false;

  push(p: ModelPart): ModelPart {
    if (this.detail) p.detail = true;
    if (this.staticMagazine && p.group === 'magazine') p.group = 'static';
    this.parts.push(p);
    return p;
  }

  box(name: string, size: V3, pos: V3, mat: ModelMaterialKey, group: ModelPartGroup = 'static', rot?: V3): ModelPart {
    return this.push(rot ? { name, shape: 'box', size, pos, rot, mat, group } : { name, shape: 'box', size, pos, mat, group });
  }

  /** 側面輪廓（絕對座標 [z, y]）沿 X 擠出，中心在 x。 */
  prism(name: string, width: number, outline: readonly V2[], mat: ModelMaterialKey, group: ModelPartGroup = 'static', extra: { x?: number; taper?: number; bevel?: number } = {}): ModelPart {
    const zs = outline.map((p) => p[0]);
    const ys = outline.map((p) => p[1]);
    const z0 = Math.min(...zs);
    const z1 = Math.max(...zs);
    const y0 = Math.min(...ys);
    const y1 = Math.max(...ys);
    const cz = (z0 + z1) / 2;
    const cy = (y0 + y1) / 2;
    const p: ModelPart = { name, shape: 'prism', size: [width, y1 - y0, z1 - z0], pos: [extra.x ?? 0, cy, cz], profile: outline.map(([z, y]) => [z - cz, y - cy]), mat, group };
    if (extra.taper !== undefined) p.taper = extra.taper;
    if (extra.bevel !== undefined) p.bevel = extra.bevel;
    return this.push(p);
  }

  /** 圓柱（軸沿 Z）。 */
  cyl(name: string, radius: number, length: number, pos: V3, mat: ModelMaterialKey, group: ModelPartGroup = 'static', rot?: V3, segments?: number): ModelPart {
    const p: ModelPart = { name, shape: 'cyl', size: [radius, radius, length], pos, mat, group };
    if (rot) p.rot = rot;
    if (segments !== undefined) p.segments = segments;
    return this.push(p);
  }

  /** 圓柱（軸沿 X）。 */
  cylX(name: string, radius: number, length: number, pos: V3, mat: ModelMaterialKey, group: ModelPartGroup = 'static', segments?: number): ModelPart {
    return this.cyl(name, radius, length, pos, mat, group, [0, 90, 0], segments);
  }

  /** 圓柱（軸沿 Y）。 */
  cylY(name: string, radius: number, length: number, pos: V3, mat: ModelMaterialKey, group: ModelPartGroup = 'static', segments?: number): ModelPart {
    return this.cyl(name, radius, length, pos, mat, group, [-90, 0, 0], segments);
  }

  /** 車削件：profile 由前往後 [z（絕對）, r]，軸通過 (x, y)。 */
  lathe(name: string, x: number, y: number, profile: readonly V2[], mat: ModelMaterialKey, group: ModelPartGroup = 'static', segments?: number): ModelPart {
    const z0 = Math.min(...profile.map((p) => p[0]));
    const z1 = Math.max(...profile.map((p) => p[0]));
    const r = Math.max(...profile.map((p) => p[1]));
    const cz = (z0 + z1) / 2;
    const p: ModelPart = { name, shape: 'lathe', size: [r, r, z1 - z0], pos: [x, y, cz], profile: profile.map(([z, rr]) => [z - cz, rr]), mat, group };
    if (segments !== undefined) p.segments = segments;
    return this.push(p);
  }

  /** 空心管（軸沿 Z）。 */
  tube(name: string, outer: number, inner: number, length: number, pos: V3, mat: ModelMaterialKey, group: ModelPartGroup = 'static', segments?: number): ModelPart {
    const p: ModelPart = { name, shape: 'tube', size: [outer, outer, length], pos, mat, group, wall: inner };
    if (segments !== undefined) p.segments = segments;
    return this.push(p);
  }

  /** 瞄具框：正面外框 [x, y]（相對 pos），框厚 wall。 */
  frame(name: string, outline: readonly V2[], wall: number, length: number, pos: V3, mat: ModelMaterialKey, rot?: V3): ModelPart {
    const w = Math.max(...outline.map((p) => p[0])) - Math.min(...outline.map((p) => p[0]));
    const h = Math.max(...outline.map((p) => p[1])) - Math.min(...outline.map((p) => p[1]));
    const p: ModelPart = { name, shape: 'frame', size: [w, h, length], pos, profile: outline.map(([x, y]) => [x, y]), mat, group: 'static', wall };
    if (rot) p.rot = rot;
    return this.push(p);
  }

  /** 朝 +Z 的薄片（鏡片）。 */
  pane(name: string, outline: readonly V2[], pos: V3, mat: ModelMaterialKey = 'reticle'): ModelPart {
    const w = Math.max(...outline.map((p) => p[0])) - Math.min(...outline.map((p) => p[0]));
    const h = Math.max(...outline.map((p) => p[1])) - Math.min(...outline.map((p) => p[1]));
    return this.push({ name, shape: 'pane', size: [w, h, 0.0002], pos, profile: outline.map(([x, y]) => [x, y]), mat, group: 'static' });
  }

  /** 兩點之間的長方條（a → b）。 */
  strut(name: string, a: V3, b: V3, thickness: number, mat: ModelMaterialKey, group: ModelPartGroup = 'static', width = thickness): ModelPart {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    return this.push({
      name,
      shape: 'box',
      size: [width, thickness, Math.hypot(dx, dy, dz)],
      pos: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
      rot: lookRotation(dx, dy, dz),
      mat,
      group,
    });
  }

  /** 兩點之間的錐形車削件（ra → rb；prof 為 [t 0..1, 半徑倍率] 的凹凸輪廓）。 */
  limb(name: string, a: V3, b: V3, ra: number, rb: number, mat: ModelMaterialKey, group: ModelPartGroup = 'static', shape: readonly V2[] = [[0, 1], [1, 1]], segments = 14): ModelPart {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    const prof: V2[] = shape.map(([t, k]) => [(t - 0.5) * len, (ra + (rb - ra) * t) * k]);
    prof.unshift([prof[0]![0], 0]);
    prof.push([prof.at(-1)![0], 0]);
    const r = Math.max(...prof.map((p) => p[1]));
    return this.push({
      name,
      shape: 'lathe',
      size: [r, r, len],
      pos: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
      rot: lookRotation(dx, dy, dz),
      profile: prof,
      mat,
      group,
      segments,
    });
  }
}
