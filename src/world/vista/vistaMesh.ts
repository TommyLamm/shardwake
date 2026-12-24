// 遠景的網格資料（M7-08）：構圖（compose.ts）→ 幾個合併好的頂點陣列。純函式、不依賴 Three.js，可無頭測試三角形數與包圍盒。
// 每批一個 draw call：主角、會動的（星盤環、船、鎖鏈）、依方位切成幾塊的群眾（視錐外的整塊不畫）、底部地形；碎晶、裂紋與粒子另外三批。
// 頂點格式：位置 f32×3、法線 i8×4、uv f32×2（公尺）、aSurf u8×4（底色開根號、圖樣編號）；會動的多 aPivot、aSpin 各 f32×4。
import { Rng, hashSeed } from '@/core/Rng';
import { buildRuin } from '@/world/ruins/catalog';
import { RuinMesh, cross, norm, sub, type BakedPart, type RuinSlot, type V3 } from '@/world/ruins/mesh';
import { SHELL_PALETTE, VISTA_GROUND, patternId, vistaPalette, type VistaPalette, type VistaSurface } from '@/world/vista/palette';
import type { VistaItem, VistaPlan } from '@/world/vista/compose';
import { VISTA_PIECES } from '@/world/vista/pieces';
import { VISTA_CONFIG, azimuthOf, levelDistance, type VistaMain, type VistaSpec } from '@/world/vista/spec';

export interface VistaBatch {
  name: string;
  position: Float32Array;
  normal: Int8Array;
  uv: Float32Array;
  surf: Uint8Array;
  index: Uint32Array;
  /** 會動的才有。 */
  pivot?: Float32Array;
  spin?: Float32Array;
}

/** 群眾依方位切成幾塊。 */
export const VISTA_SECTORS = 6;

const linear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

/** 底色 → u8（線性值開根號，暗部才不會斷階）；value、saturation 是倍率。 */
export function encodeSurface([color, pattern]: VistaSurface, value = 1, saturation = 1): [number, number, number, number] {
  const c = [(color >> 16) & 255, (color >> 8) & 255, color & 255].map((v) => linear(v / 255));
  const y = c[0]! * 0.2126 + c[1]! * 0.7152 + c[2]! * 0.0722;
  const q = c.map((v) => Math.round(Math.sqrt(Math.min(1, Math.max(0, (y + (v - y) * saturation) * value))) * 255));
  return [q[0]!, q[1]!, q[2]!, patternId(pattern)];
}

/** 會自己長大的頂點緩衝（先收集、最後 build() 一次切到剛好的長度）。 */
export class VistaBuffer {
  private cap = 4096;
  private nv = 0;
  private ni = 0;
  private p = new Float32Array(this.cap * 3);
  private n = new Int8Array(this.cap * 4);
  private t = new Float32Array(this.cap * 2);
  private s = new Uint8Array(this.cap * 4);
  private i = new Uint32Array(this.cap * 3);
  private pivot: Float32Array;
  private spin: Float32Array;

  constructor(
    readonly name: string,
    private readonly moving = false,
  ) {
    this.pivot = new Float32Array(moving ? this.cap * 4 : 0);
    this.spin = new Float32Array(moving ? this.cap * 4 : 0);
  }

  private reserve(vertices: number, indices: number): void {
    if (this.nv + vertices > this.cap) {
      while (this.nv + vertices > this.cap) this.cap *= 2;
      const grow = <T extends Float32Array | Int8Array | Uint8Array>(src: T, size: number): T => {
        const out = new (src.constructor as new (n: number) => T)(this.cap * size);
        out.set(src);
        return out;
      };
      this.p = grow(this.p, 3);
      this.n = grow(this.n, 4);
      this.t = grow(this.t, 2);
      this.s = grow(this.s, 4);
      if (this.moving) {
        this.pivot = grow(this.pivot, 4);
        this.spin = grow(this.spin, 4);
      }
    }
    if (this.ni + indices > this.i.length) {
      const out = new Uint32Array(Math.max(this.i.length * 2, this.ni + indices));
      out.set(this.i);
      this.i = out;
    }
  }

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, surf: readonly number[], pivot?: readonly number[], spin?: readonly number[]): number {
    if (this.nv === this.cap) this.reserve(1, 0);
    const k = this.nv++;
    this.p[k * 3] = x;
    this.p[k * 3 + 1] = y;
    this.p[k * 3 + 2] = z;
    this.n[k * 4] = Math.round(nx * 127);
    this.n[k * 4 + 1] = Math.round(ny * 127);
    this.n[k * 4 + 2] = Math.round(nz * 127);
    this.t[k * 2] = u;
    this.t[k * 2 + 1] = v;
    for (let q = 0; q < 4; q++) this.s[k * 4 + q] = surf[q]!;
    if (pivot) this.pivot.set(pivot, k * 4);
    if (spin) this.spin.set(spin, k * 4);
    return k;
  }

  tri(a: number, b: number, c: number): void {
    this.reserve(0, 3);
    this.i[this.ni++] = a;
    this.i[this.ni++] = b;
    this.i[this.ni++] = c;
  }

  /** 加一組烘好的構件；m = 3×4 矩陣（列優先，只有旋轉、等比縮放與平移）。 */
  add(parts: readonly BakedPart[], m: readonly number[], surface: (slot: RuinSlot) => readonly number[], pivot?: readonly number[], spin?: readonly number[]): void {
    const k = Math.hypot(m[0]!, m[4]!, m[8]!) || 1;
    for (const part of parts) {
      const surf = surface(part.slot);
      const base = this.nv;
      const count = part.position.length / 3;
      this.reserve(count, part.index.length);
      this.nv += count;
      const { position, normal, uv } = part;
      const { p, n, t } = this;
      const [m0, m1, m2, m3, m4, m5, m6, m7, m8, m9, m10, m11] = m as [number, number, number, number, number, number, number, number, number, number, number, number];
      const q = 127 / k;
      // 每個頂點四個 u8 一次寫。
      const packed = new Uint32Array(new Uint8Array(surf).buffer)[0]!;
      new Uint32Array(this.s.buffer).fill(packed, base, base + count);
      for (let i = 0, a = 0, o = base * 3, w = base * 4, u = base * 2; i < count; i++, a += 3, o += 3, w += 4, u += 2) {
        const x = position[a]!;
        const y = position[a + 1]!;
        const z = position[a + 2]!;
        const nx = normal[a]! * q;
        const ny = normal[a + 1]! * q;
        const nz = normal[a + 2]! * q;
        p[o] = m0 * x + m1 * y + m2 * z + m3;
        p[o + 1] = m4 * x + m5 * y + m6 * z + m7;
        p[o + 2] = m8 * x + m9 * y + m10 * z + m11;
        n[w] = Math.round(m0 * nx + m1 * ny + m2 * nz);
        n[w + 1] = Math.round(m4 * nx + m5 * ny + m6 * nz);
        n[w + 2] = Math.round(m8 * nx + m9 * ny + m10 * nz);
        t[u] = uv[i * 2]! * k;
        t[u + 1] = uv[i * 2 + 1]! * k;
      }
      if (this.moving) for (let i = base; i < base + count; i++) {
        if (pivot) this.pivot.set(pivot, i * 4);
        if (spin) this.spin.set(spin, i * 4);
      }
      for (let i = 0; i < part.index.length; i++) this.i[this.ni++] = base + part.index[i]!;
    }
  }

  build(): VistaBatch | null {
    if (this.ni === 0) return null;
    const { nv } = this;
    return {
      name: this.name,
      position: this.p.slice(0, nv * 3),
      normal: this.n.slice(0, nv * 4),
      uv: this.t.slice(0, nv * 2),
      surf: this.s.slice(0, nv * 4),
      index: this.i.slice(0, this.ni),
      ...(this.moving ? { pivot: this.pivot.slice(0, nv * 4), spin: this.spin.slice(0, nv * 4) } : {}),
    };
  }
}

/** 先傾斜（x 俯仰、z 側傾）再轉方位、縮放、平移。 */
export function itemMatrix(it: Pick<VistaItem, 'pos' | 'yaw' | 'tilt' | 'scale'>): number[] {
  const r = Math.PI / 180;
  const [pitch, roll] = it.tilt ?? [0, 0];
  const [cy, sy] = [Math.cos(it.yaw * r), Math.sin(it.yaw * r)];
  const [cx, sx] = [Math.cos(pitch * r), Math.sin(pitch * r)];
  const [cz, sz] = [Math.cos(roll * r), Math.sin(roll * r)];
  const k = it.scale;
  // YXZ：Ry · Rx · Rz
  return [
    (cy * cz + sy * sx * sz) * k, (sy * sx * cz - cy * sz) * k, sy * cx * k, it.pos[0],
    cx * sz * k, cx * cz * k, -sx * k, it.pos[1],
    (cy * sx * sz - sy * cz) * k, (cy * sx * cz + sy * sz) * k, cy * cx * k, it.pos[2],
  ];
}

/** 一件東西的網格（自己的座標）。 */
export function pieceParts(it: VistaItem, main: VistaMain | null, biome: string): BakedPart[] {
  if (it.piece === 'colossus' || it.piece === 'colossus:ring') {
    const params = { pose: main?.pose ?? 'ringbearer', size: it.params.size!, human: false };
    return buildRuin({ kind: 'colossus', params, seed: it.seed, theme: biome }, { detail: it.detail, density: 1, part: it.piece === 'colossus' ? 'body' : 'ring' }, biome).parts;
  }
  const m = new RuinMesh();
  m.plain = it.detail === 0;
  m.bare = true;
  VISTA_PIECES[it.piece](m, it.params, { rng: new Rng(it.seed), d: it.detail });
  return m.bake();
}

// ── 底部 ────────────────────────────────────────────────

/** 底部地形：冰原與裂谷、熔流河、樹海的地面（晴空市區是雲海，畫在天空著色器裡）。觀看點地面以下 DROP 公尺。 */
export const VISTA_GROUND_DROP = 92;

function hills(x: number, z: number, seed: number): number {
  const s = (seed % 97) * 0.13;
  return 0.5 + 0.26 * Math.sin(x * 0.011 + s) * Math.cos(z * 0.013 - s) + 0.16 * Math.sin(x * 0.031 - z * 0.017 + s * 2) + 0.08 * Math.sin(z * 0.053 + x * 0.041);
}

/** 河道／裂谷離中線多遠（m）：一條主流從主角腳下蜿蜒經過關卡旁邊，一條支流。 */
function valley(spec: VistaSpec, x: number, z: number): number {
  const a = (spec.heading * Math.PI) / 180;
  const cx = (spec.area.min[0] + spec.area.max[0]) / 2;
  const cz = (spec.area.min[1] + spec.area.max[1]) / 2;
  const u = (x - cx) * Math.sin(a) - (z - cz) * Math.cos(a);
  const v = (x - cx) * Math.cos(a) + (z - cz) * Math.sin(a);
  const one = Math.abs(v - 90 - 60 * Math.sin(u * 0.011 + 0.8));
  const two = Math.abs(v + 170 + 46 * Math.sin(u * 0.015) + u * 0.22);
  return Math.min(one, two);
}

function ground(plan: VistaPlan, rich: boolean): VistaBatch | null {
  const { spec } = plan;
  const g = VISTA_GROUND[spec.biome];
  if (!g) return null;
  const out = new VistaBuffer('ground');
  // 聖林的地面幾乎都在霧與樹海底下，格子可以粗一點。
  const n = rich && spec.biome !== 'domeGarden' ? 56 : 38;
  // 格點的亂數位移：整數雜湊，和種子無關。
  const jitter = (i: number, j: number): number => {
    const h = Math.imul(i * 73 + 11, 0x9e3779b1) ^ Math.imul(j * 151 + 7, 0x85ebca6b);
    return (((h ^ (h >>> 13)) >>> 0) % 1000) / 1000 - 0.5;
  };
  const half = 620;
  const cx = (spec.area.min[0] + spec.area.max[0]) / 2;
  const cz = (spec.area.min[1] + spec.area.max[1]) / 2;
  const base = spec.focus[1] - VISTA_GROUND_DROP;
  const cut = spec.biome === 'domeGarden' ? 0 : 1;
  const at = (i: number, j: number): V3 => {
    // 中間密、外圈疏；格點錯開才不會看出棋盤。
    const f = (t: number): number => Math.sign(t) * Math.abs(t) ** 1.25;
    const jx = jitter(i, j) * 0.7;
    const jz = jitter(j + 500, i) * 0.7;
    const x = cx + f(((i + (i > 0 && i < n ? jx : 0)) / n) * 2 - 1) * half;
    const z = cz + f(((j + (j > 0 && j < n ? jz : 0)) / n) * 2 - 1) * half;
    const d = valley(spec, x, z);
    const near = Math.min(1, levelDistance(spec, x, z) / 120);
    const relief = spec.biome === 'domeGarden' ? 16 : 34;
    // 關卡正下方保持低平，不會頂到地板；谷的兩側陡。
    const deep = cut * (d < 26 ? 1 : d < 46 ? (46 - d) / 20 : 0);
    return [x, base + relief * (hills(x, z, spec.seed) - 0.5) * (0.35 + 0.65 * near) + (d < 80 && cut ? 8 * (1 - deep) : 0) - deep * 34, z];
  };
  const pts = Array.from({ length: (n + 1) * (n + 1) }, (_, q) => at(q % (n + 1), Math.floor(q / (n + 1))));
  const low = encodeSurface(g.low);
  const high = encodeSurface(g.high);
  const tri = (a: V3, b: V3, c: V3): void => {
    const nn = norm(cross(sub(b, a), sub(c, a)));
    const y = (a[1] + b[1] + c[1]) / 3 - base;
    const s = y > 3 + 5 * nn[1] || nn[1] > 0.96 ? high : low;
    const v = [a, b, c].map((p) => out.vertex(p[0], p[1], p[2], nn[0], nn[1], nn[2], p[0], p[2], s));
    out.tri(v[0]!, v[1]!, v[2]!);
  };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const [a, b, c, d] = [pts[j * (n + 1) + i]!, pts[j * (n + 1) + i + 1]!, pts[(j + 1) * (n + 1) + i + 1]!, pts[(j + 1) * (n + 1) + i]!];
      if ((i + j) % 2) {
        tri(a, d, b);
        tri(b, d, c);
      } else {
        tri(a, c, b);
        tri(a, d, c);
      }
    }
  }
  if (g.vein && cut) {
    // 谷底的平面：熔流或裂谷的深色。
    const s = encodeSurface(g.vein);
    const y = base - 24;
    const v = [[-half, -half], [half, -half], [half, half], [-half, half]].map(([x, z]) => out.vertex(cx + x!, y, cz + z!, 0, 1, 0, x!, z!, s));
    out.tri(v[0]!, v[2]!, v[1]!);
    out.tri(v[0]!, v[3]!, v[2]!);
  }
  return out.build();
}

// ── 整組 ────────────────────────────────────────────────

export interface VistaMeshes {
  /** 主角（會參加遠距陰影）在第一批。 */
  batches: VistaBatch[];
  triangles: number;
}

export function buildVistaMeshes(plan: VistaPlan): VistaMeshes {
  const { spec, main } = plan;
  const base = vistaPalette(spec.biome);
  const palettes: Record<VistaItem['palette'], VistaPalette> = { main: base, crowd: base, shell: SHELL_PALETTE };
  const bufs = new Map<string, VistaBuffer>();
  const cx = (spec.area.min[0] + spec.area.max[0]) / 2;
  const cz = (spec.area.min[1] + spec.area.max[1]) / 2;
  const cache = new Map<string, BakedPart[]>();
  for (const it of plan.items) {
    const moving = it.motion !== undefined;
    const name = moving ? 'moving' : it.palette === 'main' ? 'main' : `sector${Math.floor((((azimuthOf(it.pos[0] - cx, it.pos[2] - cz) - spec.heading + 360 + 180 / VISTA_SECTORS) % 360) / 360) * VISTA_SECTORS)}`;
    let buf = bufs.get(name);
    if (!buf) bufs.set(name, (buf = new VistaBuffer(name, moving)));
    const key = `${it.piece}:${it.detail}:${it.seed}:${JSON.stringify(it.params)}`;
    let parts = cache.get(key);
    if (!parts) cache.set(key, (parts = pieceParts(it, main, spec.biome)));
    // 群眾一棟一棟的深淺略有不同，疊在一起時分得開。
    const tone = it.palette === 'main' ? VISTA_CONFIG.mainValue : 0.88 + (hashSeed(it.id) % 100) / 400;
    const sat = it.palette === 'main' ? VISTA_CONFIG.mainSaturation : 0.85;
    const pal = palettes[it.palette];
    const memo = new Map<RuinSlot, readonly number[]>();
    const surface = (slot: RuinSlot): readonly number[] => {
      let s = memo.get(slot);
      if (!s) {
        const src = pal[slot] ?? pal.stone;
        const glow = src[1] === 'lamp' || src[1] === 'seam' || src[1] === 'molten';
        memo.set(slot, (s = encodeSurface(src, glow ? 1 : tone, glow ? 1 : sat)));
      }
      return s;
    };
    let pivot: number[] | undefined;
    let spin: number[] | undefined;
    if (it.motion && 'spin' in it.motion) {
      pivot = [...it.motion.spin.pivot, 0];
      spin = [...it.motion.spin.axis, it.motion.spin.speed];
    } else if (it.motion) pivot = [0, 0, 0, it.motion.sway];
    buf.add(parts, itemMatrix(it), surface, pivot, spin);
  }
  const batches: VistaBatch[] = [];
  const order = ['main', 'moving', ...Array.from({ length: VISTA_SECTORS }, (_, i) => `sector${i}`)];
  for (const name of order) {
    const b = bufs.get(name)?.build();
    if (b) batches.push(b);
  }
  const g = ground(plan, plan.items.some((i) => i.group === 'crowd' && i.detail > 0));
  if (g) batches.push(g);
  return { batches, triangles: batches.reduce((s, b) => s + b.index.length / 3, 0) };
}

// ── 天空的道具：碎晶、裂紋、粒子（跟著相機，全部關卡共用） ────────────

/**
 * 近處翻滾的碎晶：排在環面上（local：環的法線 = +y，缺口中央 = +x），離相機 640–820 m。
 * 尺寸四級（40、100、200、300 m 的碎塊太大會擋住天空，實際長度依級數 9–64 m），越大越少。
 */
export function beltShardBatch(count: number, widthDeg: number, gapDeg: number): VistaBatch | null {
  const out = new VistaBuffer('shards', true);
  const rng = new Rng(0x5a4d);
  const surf = [encodeSurface([0xbfd6e4, 'crystal']), encodeSurface([0xd8ccc0, 'crystal']), encodeSurface([0x98b4cc, 'crystal'])];
  const rad = Math.PI / 180;
  for (let i = 0; i < count; i++) {
    let a = rng.range(gapDeg * 0.9, 360 - gapDeg * 0.9);
    // 缺口的兩側比較密：看得出是被什麼撞開的。
    if (rng.chance(0.3)) a = (rng.chance(0.5) ? 1 : -1) * gapDeg * (0.9 + rng.float() ** 2 * 1.4);
    const tier = rng.float();
    const size = tier > 0.985 ? 58 : tier > 0.92 ? 32 : tier > 0.7 ? 17 : 9;
    const spread = (rng.float() + rng.float() + rng.float() - 1.5) * widthDeg * 1.3;
    const r = rng.range(640, 820);
    const c: V3 = [Math.cos(a * rad) * Math.cos(spread * rad) * r, Math.sin(spread * rad) * r, Math.sin(a * rad) * Math.cos(spread * rad) * r];
    const axis = norm([rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)]);
    // 碎晶：六角雙錐，歪斜、上下不等長。
    const len = size * rng.range(0.42, 0.6);
    const w = size * rng.range(0.13, 0.22);
    const up = norm([rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)]);
    const sx = norm(cross(up, Math.abs(up[1]) > 0.8 ? [1, 0, 0] : [0, 1, 0]));
    const sz = cross(sx, up);
    const sides = size > 20 ? 6 : 5;
    const at = (u: number, v: number, h: number): V3 => [c[0] + sx[0] * u + sz[0] * v + up[0] * h, c[1] + sx[1] * u + sz[1] * v + up[1] * h, c[2] + sx[2] * u + sz[2] * v + up[2] * h];
    const ring = (h: number, k: number): V3[] => Array.from({ length: sides }, (_, q) => at(Math.cos((q / sides) * 6.2832) * w * k * (q % 2 ? 1 : 0.8), Math.sin((q / sides) * 6.2832) * w * k, h));
    const lo = ring(-len * 0.35, 1);
    const hi = ring(len * 0.3, 0.86);
    const tipA = at(w * 0.3, 0, len);
    const tipB = at(-w * 0.2, w * 0.2, -len * 0.8);
    const pivot = [c[0], c[1], c[2], 0];
    // 小的轉得快一點；一圈 60–300 s。
    const spin = [axis[0], axis[1], axis[2], (rng.sign() * 6.2832) / rng.range(60 + size * 2, 160 + size * 3)];
    const s = surf[i % surf.length]!;
    const face = (p: V3, q: V3, t: V3): void => {
      let n = norm(cross(sub(q, p), sub(t, p)));
      const m: V3 = [(p[0] + q[0] + t[0]) / 3 - c[0], (p[1] + q[1] + t[1]) / 3 - c[1], (p[2] + q[2] + t[2]) / 3 - c[2]];
      const flip = n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0;
      if (flip) n = [-n[0], -n[1], -n[2]];
      const v = (flip ? [p, t, q] : [p, q, t]).map((e) => out.vertex(e[0], e[1], e[2], n[0], n[1], n[2], 0, 0, s, pivot, spin));
      out.tri(v[0]!, v[1]!, v[2]!);
    };
    for (let q = 0; q < sides; q++) {
      const k = (q + 1) % sides;
      face(lo[q]!, lo[k]!, hi[k]!);
      face(lo[q]!, hi[k]!, hi[q]!);
      face(hi[q]!, hi[k]!, tipA);
      face(lo[k]!, lo[q]!, tipB);
    }
  }
  return out.build();
}

/**
 * 天頂凝固的裂紋：四區看到的是同一個形狀（固定種子）。像一塊玻璃被敲了一下——撞擊點、十來條放射的裂縫、幾圈不完整的同心裂縫，
 * 裂縫圍出來的玻璃片有幾片錯開了，比旁邊的天空亮一點或暗一點。
 * local：貼在 +y 方向的球面上（半徑 850 m）；uv.x = 淡化量。
 */
export function crackBatch(): VistaBatch {
  const out = new VistaBuffer('crack');
  const rng = new Rng(0xc4ac);
  const R = 850;
  const gapSurf = encodeSurface([0x2c3444, 'void']);
  const lipSurf = encodeSurface([0xf2f4f6, 'void']);
  const paneLight = encodeSurface([0xe2ebf2, 'void']);
  const paneDark = encodeSurface([0x4a566a, 'void']);
  type P2 = readonly [number, number];
  // p：離撞擊點幾度。
  const at = (p: P2, r: number): V3 => {
    const l = Math.hypot(p[0], p[1]);
    const d = l * (Math.PI / 180);
    const k = l > 1e-6 ? Math.sin(d) / l : 0;
    return [p[0] * k * r, Math.cos(d) * r, p[1] * k * r];
  };
  const put = (p: P2, r: number, fade: number, s: readonly number[]): number => out.vertex(...at(p, r), 0, -1, 0, fade, 0, s);
  // 從下面往上看：兩個繞向都加，不必管正反面。
  const quad = (a: number, b: number, c: number, d: number): void => {
    out.tri(a, b, c);
    out.tri(a, c, d);
    out.tri(a, c, b);
    out.tri(a, d, c);
  };
  /** 一條裂縫：深色的縫，旁邊一道受光的斷面。w0、w1 = 兩端的半寬（度）。 */
  const seam = (a: P2, b: P2, w0: number, w1: number, f0: number, f1: number): void => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const n: P2 = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    const off = (p: P2, k: number): P2 => [p[0] + n[0] * k, p[1] + n[1] * k];
    quad(put(off(a, w0), R - 6, f0, gapSurf), put(off(b, w1), R - 6, f1, gapSurf), put(off(b, -w1), R - 6, f1, gapSurf), put(off(a, -w0), R - 6, f0, gapSurf));
    const e = 0.45;
    quad(put(off(a, w0), R - 5, f0 * 0.55, lipSurf), put(off(b, w1), R - 5, f1 * 0.55, lipSurf), put(off(b, w1 * (1 + e) + 0.02), R - 5, f1 * 0.55, lipSurf), put(off(a, w0 * (1 + e) + 0.03), R - 5, f0 * 0.55, lipSurf));
  };
  const spokes = 11;
  const rings = [2.4, 6, 11, 17.5, 26];
  // 放射線：方向不平均、每一節稍微折一下、長短不一。
  const reach = Array.from({ length: spokes }, (_, i) => (i % 3 === 0 ? 5 : i % 3 === 1 ? 4 : 3));
  const ang: number[][] = [];
  for (let i = 0; i < spokes; i++) {
    let a = ((i + rng.range(-0.28, 0.28)) / spokes) * Math.PI * 2;
    ang.push(rings.map(() => (a += rng.range(-0.09, 0.09))));
  }
  const node = (i: number, k: number): P2 => {
    const q = ((i % spokes) + spokes) % spokes;
    const r = rings[k]! * (1 + 0.1 * Math.sin(q * 2.4 + k));
    return [Math.cos(ang[q]![k]!) * r, Math.sin(ang[q]![k]!) * r];
  };
  const width = (k: number): number => 0.19 * (1 - k / 5.4) ** 1.2 + 0.025;
  const fade = (k: number): number => 1 - (k / rings.length) ** 2 * 0.75;
  for (let i = 0; i < spokes; i++) {
    seam([0, 0], node(i, 0), width(0), width(0), 1, 1);
    for (let k = 0; k + 1 < reach[i]!; k++) seam(node(i, k), node(i, k + 1), width(k), k + 2 === reach[i] ? 0.01 : width(k + 1), fade(k), k + 2 === reach[i] ? 0 : fade(k + 1));
  }
  for (let k = 0; k < 4; k++) {
    for (let i = 0; i < spokes; i++) {
      if (Math.min(reach[i]!, reach[(i + 1) % spokes]!) <= k || rng.chance([0.05, 0.25, 0.42, 0.6][k]!)) continue;
      seam(node(i, k), node(i + 1, k), width(k) * 0.55, width(k) * 0.55, fade(k) * 0.9, fade(k) * 0.9);
      // 圍起來的玻璃片：錯開的幾片明暗不同。
      if (k === 0 || !rng.chance(0.55)) continue;
      const s = rng.chance(0.55) ? paneLight : paneDark;
      const f = rng.range(0.08, 0.18);
      quad(put(node(i, k - 1), R, f, s), put(node(i + 1, k - 1), R, f, s), put(node(i + 1, k), R, f, s), put(node(i, k), R, f, s));
    }
  }
  return out.build()!;
}

/** 氣氛粒子：餘燼（下落、會轉的薄片）或花粉（較小的光點），數量固定，出現幾顆由 uMote 決定。 */
export function moteBatch(kind: 'ember' | 'pollen', count: number): VistaBatch {
  const out = new VistaBuffer('motes', true);
  const rng = new Rng(kind === 'ember' ? 0xe3b : 0x901);
  const surf = kind === 'ember' ? [encodeSurface([0xb8785c, 'ember']), encodeSurface([0x6c5a54, 'ember'])] : [encodeSurface([0xf0e2a4, 'pollen']), encodeSurface([0xdce6b0, 'pollen'])];
  for (let i = 0; i < count; i++) {
    const s = kind === 'ember' ? rng.range(0.03, 0.075) : rng.range(0.022, 0.045);
    const pivot = [rng.float(), rng.float(), rng.float(), (i + 0.5) / count];
    const axis = norm([rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)]);
    const spin = [...axis, -100];
    const c = surf[rng.chance(0.4) ? 1 : 0]!;
    const h = kind === 'ember' ? 0.5 : 1;
    const v = [[-s, 0, -s * h], [s, 0, -s * h], [s * 0.7, s * 0.4, s * h], [-s * 0.7, s * 0.4, s * h]].map(([x, y, z]) => out.vertex(x!, y!, z!, 0, 1, 0, 0, 0, c, pivot, spin));
    out.tri(v[0]!, v[1]!, v[2]!);
    out.tri(v[0]!, v[2]!, v[3]!);
    out.tri(v[0]!, v[2]!, v[1]!);
    out.tri(v[0]!, v[3]!, v[2]!);
  }
  return out.build()!;
}
