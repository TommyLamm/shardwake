// 遺跡構件的網格工具（M7-04）：構件函式用 RuinMesh 收集三角形（依材質槽分開），bake() 產生可以直接給 GPU 的陣列。
// - 座標是構件自己的公尺（y 往上、原點在底部），貼圖座標以公尺計（RuinDecor 再換成關卡的 UV 單位）；沒給 UV 的面依法線做盒狀投影。
// - 一次 group() 是一塊東西：先依體積正負自動把面轉成朝外，再用「面積加權、夾角小於 crease 才平滑」算法線——
//   倒角的窄面會跟著相鄰的大面走，光線下看起來是圓邊；90° 的稜保持銳利。
// - 每個頂點帶表面著色器的邊緣屬性（swBox／swHalf）：block() 給精確的稜邊，其餘用 edge（到稜邊的距離，0 = 稜上）。
// 純函式、不依賴 Three.js，可無頭測試；同樣的輸入結果相同。
import type { Rng } from '@/core/Rng';

export type V2 = readonly [number, number];
export type V3 = readonly [number, number, number];

/** 材質槽：各生態區對應到哪個材質見 themes.ts。 */
export const RUIN_SLOTS = [
  'stone', 'core', 'shade', 'steel', 'plate', 'brass', 'cloth', 'lamp', 'band', 'bandLive', 'procession', 'motif',
  'leaf', 'leafLight', 'bark', 'bloom', 'snow', 'ice', 'slag', 'molten', 'inlay',
] as const;
export type RuinSlot = (typeof RUIN_SLOTS)[number];

// ── 向量 ────────────────────────────────────────────────

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
/** a + b × k */
export const mad = (a: V3, b: V3, k: number): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3): number => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
export const norm = (a: V3): V3 => {
  const l = len(a);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
};
export const mix = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
export const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
export const TAU = Math.PI * 2;
export const RAD = Math.PI / 180;

/** 沒有稜邊資訊時的邊緣距離（m）。 */
const NO_WEAR = 10;
/** 用 edge／height 表示屬性時，y 軸的半尺寸（要大於任何構件的高度）。 */
const TALL = 500;

/** 三角形的收集緩衝（一個材質槽）。 */
interface Buffer {
  p: number[];
  n: number[];
  uv: number[];
  att: number[];
}

/** 一塊烘焙好的網格（一個材質槽）。 */
export interface BakedPart {
  slot: RuinSlot;
  position: Float32Array;
  normal: Float32Array;
  /** 公尺。 */
  uv: Float32Array;
  swBox: Float32Array;
  swHalf: Float32Array;
  index: Uint32Array;
}

/** 葉片的面片種類（M7-12）：clump 葉叢（三片斜面，朝法線鼓起）、tuft 直立的草與花、strand 垂掛、pad 平貼。 */
export const SPRIG_SHAPES = ['clump', 'tuft', 'strand', 'pad', 'fall', 'foam'] as const;
export type SprigShape = (typeof SPRIG_SHAPES)[number];
/** 每種面片幾個三角形（fall、foam 是水，見 RuinMesh.fall）。 */
export const SPRIG_TRIANGLES: Readonly<Record<SprigShape, number>> = { clump: 6, tuft: 4, strand: 4, pad: 2, fall: 48, foam: 2 };
/** 一片佔幾個數字：種類、圖集格子、位置 3、法線 3（垂掛的填 0, 1, 0）、繞法線轉幾弧度、寬、長、深淺 0–1、多遠收掉（m，0 = 不收）、擺幅（m）。 */
export const SPRIG_STRIDE = 14;

export interface SprigOptions {
  /** 繞法線轉幾弧度。 */
  yaw?: number;
  /** 長（預設 = 寬）。 */
  height?: number;
  /** 深淺（0–1）。 */
  tint?: number;
  /** 多遠收掉（m；0 = 不收）。 */
  fade?: number;
  /** 擺幅（m，尖端）。 */
  sway?: number;
}

export interface FallOptions {
  /** 離開石唇後往外拋多遠（m）。 */
  out?: number;
  /** 水量（0–1；0.5 = 一般，越小縫隙越多）。 */
  flow?: number;
  /** 半空散成水珠的程度（0 = 落到底才散，1 = 一半就開始散）。 */
  scatter?: number;
  /** 水絲從圖樣的哪裡開始（每一道不同）。 */
  seed?: number;
}

export interface Box {
  min: [number, number, number];
  max: [number, number, number];
}

export interface GroupOptions {
  /** 夾角小於幾度才平滑（預設 50）。 */
  crease?: number;
  /** 依體積正負自動翻面（預設 true；布料、貼面這種開放的面要設 false）。 */
  solid?: boolean;
}

export interface TriOptions {
  uv?: readonly [V2, V2, V2];
  /** 每個頂點到稜邊的距離（m；省略 = 不磨損）。 */
  edge?: readonly [number, number, number];
  /** 直接給 swBox、swHalf（各 3 個數字，三個頂點）。 */
  att?: readonly number[];
}

const HASH = 4096;

/** warp 之後低於這個高度（m）的部分切掉。 */
const GROUND_CUT = -0.4;

export class RuinMesh {
  private readonly bufs = new Map<RuinSlot, Buffer>();
  private cur: Buffer | null = null;
  private start = 0;
  /** 大型構件的近似方塊（環境光遮蔽用；local）。 */
  readonly solids: Box[] = [];
  triangles = 0;
  /** 葉片（SPRIG_STRIDE 個數字一片；由 RuinDecor 實例化，不進三角形網格）。 */
  private readonly sprigData: number[] = [];
  private readonly waterData: number[] = [];
  sprigTriangles = 0;
  waterTriangles = 0;
  /** 巨像眼縫的材質槽（遠景用 bandLive，史詩天候時亮起；M7-08）。 */
  eyeSlot: RuinSlot = 'shade';
  /** 不做倒角（最低細節）。 */
  plain = false;
  /** 不要稜邊屬性（遠景用自己的著色器；swBox、swHalf 是空陣列）。 */
  bare = false;
  /** 加面之前先套用的變換（埋在地裡、傾斜的巨像）；完全在地下的面會略過。 */
  warp: ((p: V3) => V3) | null = null;
  /** warp 之後低於這個高度的部分切掉（吊掛、貼在高牆上的構件設成 −Infinity）。 */
  cut = GROUND_CUT;

  /** 一塊東西：fn 裡用 tri／quad 加面。 */
  group(slot: RuinSlot, fn: () => void, o: GroupOptions = {}): void {
    let b = this.bufs.get(slot);
    if (!b) this.bufs.set(slot, (b = { p: [], n: [], uv: [], att: [] }));
    const outer = this.cur;
    if (outer) throw new Error('RuinMesh.group 不能巢狀');
    this.cur = b;
    this.start = b.p.length / 9;
    fn();
    this.cur = null;
    this.finish(b, this.start, o);
  }

  tri(a: V3, b: V3, c: V3, o: TriOptions = {}): void {
    if (this.warp) {
      a = this.warp(a);
      b = this.warp(b);
      c = this.warp(c);
      // 埋在地面下的部分切掉（切口在地面下，看不到）。
      const low = [a, b, c].filter((p) => p[1] < this.cut).length;
      if (low === 3) return;
      if (low > 0 && !o.att) {
        this.clipped(a, b, c, o);
        return;
      }
    }
    this.push(a, b, c, o);
  }

  private clipped(a: V3, b: V3, c: V3, o: TriOptions): void {
    const src = [a, b, c].map((p, i) => ({ p, uv: o.uv?.[i], e: o.edge?.[i] }));
    const out: typeof src = [];
    src.forEach((s, i) => {
      const t = src[(i + 1) % 3]!;
      if (s.p[1] >= this.cut) out.push(s);
      if (s.p[1] >= this.cut !== t.p[1] >= this.cut) {
        const k = (this.cut - s.p[1]) / (t.p[1] - s.p[1]);
        out.push({
          p: [lerp(s.p[0], t.p[0], k), this.cut, lerp(s.p[2], t.p[2], k)],
          uv: s.uv && t.uv ? [lerp(s.uv[0], t.uv[0], k), lerp(s.uv[1], t.uv[1], k)] : undefined,
          e: s.e !== undefined && t.e !== undefined ? lerp(s.e, t.e, k) : undefined,
        });
      }
    });
    for (let i = 2; i < out.length; i++) {
      const [x, y, z] = [out[0]!, out[i - 1]!, out[i]!];
      this.push(x.p, y.p, z.p, {
        ...(x.uv && y.uv && z.uv ? { uv: [x.uv, y.uv, z.uv] as const } : {}),
        ...(x.e !== undefined && y.e !== undefined && z.e !== undefined ? { edge: [x.e, y.e, z.e] as const } : {}),
      });
    }
  }

  private push(a: V3, b: V3, c: V3, o: TriOptions): void {
    const B = this.cur!;
    // 面積太小（邊長 1 mm 以下的碎片）直接略過，網格裡不會有退化三角形。
    const n = cross(sub(b, a), sub(c, a));
    if (n[0] * n[0] + n[1] * n[1] + n[2] * n[2] < 4e-12) return;
    // 變換後切在地面的細條：兩個角近到會被併成同一個頂點（5e-4 m）的也不要。
    if (this.warp && Math.min(len(sub(b, a)), len(sub(c, b)), len(sub(a, c))) < 1e-3) return;
    B.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    if (o.uv) B.uv.push(o.uv[0][0], o.uv[0][1], o.uv[1][0], o.uv[1][1], o.uv[2][0], o.uv[2][1]);
    else B.uv.push(NaN, NaN, NaN, NaN, NaN, NaN);
    if (this.bare) return;
    if (o.att) for (let i = 0; i < 18; i++) B.att.push(o.att[i]!);
    else {
      const pts = [a, b, c];
      for (let i = 0; i < 3; i++) B.att.push(0, Math.max(0, pts[i]![1]) - TALL, 0, o.edge?.[i] ?? NO_WEAR, TALL, 0);
    }
  }

  /** 四邊形 a-b-c-d（繞一圈）。 */
  quad(a: V3, b: V3, c: V3, d: V3, o: { uv?: readonly [V2, V2, V2, V2]; edge?: readonly [number, number, number, number] } = {}): void {
    const { uv, edge } = o;
    this.tri(a, b, c, { ...(uv ? { uv: [uv[0], uv[1], uv[2]] as const } : {}), ...(edge ? { edge: [edge[0], edge[1], edge[2]] as const } : {}) });
    this.tri(a, c, d, { ...(uv ? { uv: [uv[0], uv[2], uv[3]] as const } : {}), ...(edge ? { edge: [edge[0], edge[2], edge[3]] as const } : {}) });
  }

  /** 一片葉（M7-12）：cell = 圖集格子（foliagePattern.ts 的 LEAF_CELLS）。 */
  sprig(shape: SprigShape, cell: number, at: V3, up: V3, width: number, o: SprigOptions = {}): void {
    const p = this.warp ? this.warp(at) : at;
    const n = norm(up);
    this.sprigData.push(SPRIG_SHAPES.indexOf(shape), cell, p[0], p[1], p[2], n[0], n[1], n[2], o.yaw ?? 0, width, o.height ?? width, o.tint ?? 0.5, o.fade ?? 0, o.sway ?? 0.05);
    this.sprigTriangles += SPRIG_TRIANGLES[shape];
  }

  /** 一道落下的水：at = 上緣中央，往 out 方向拋出、往下 length。和葉片用同一種實例資料，但低畫質也畫（分開收集）。 */
  fall(at: V3, dir: V3, width: number, length: number, o: FallOptions = {}): void {
    const n = norm([dir[0], 0, dir[2]]);
    this.waterData.push(SPRIG_SHAPES.indexOf('fall'), o.seed ?? 0, at[0], at[1], at[2], n[0], 0, n[2], o.out ?? 0.2, width, length, o.flow ?? 0.5, o.scatter ?? 0, 0.05);
    this.waterTriangles += SPRIG_TRIANGLES.fall;
  }

  /** 水落下的地方：一灘濕地（橢圓，寬 × 深，m），中間是翻騰的白沫（froth 0–1）。 */
  foam(at: V3, width: number, depth: number, o: { froth?: number; seed?: number; /** 地面往 +x 升高的斜率（坡道）。 */ slope?: number } = {}): void {
    const n = norm([-(o.slope ?? 0), 1, 0]);
    this.waterData.push(SPRIG_SHAPES.indexOf('foam'), o.seed ?? 0, at[0], at[1], at[2], n[0], n[1], n[2], 0, width, depth, o.froth ?? 0.5, 0, 0);
    this.waterTriangles += SPRIG_TRIANGLES.foam;
  }

  /** 水的資料；沒有水時為 null。 */
  bakeWater(mirror = false): Float32Array | null {
    return this.bakeCards(this.waterData, mirror);
  }

  /** 葉片的資料；沒有葉片時為 null。 */
  bakeSprigs(mirror = false): Float32Array | null {
    return this.bakeCards(this.sprigData, mirror);
  }

  private bakeCards(data: readonly number[], mirror: boolean): Float32Array | null {
    if (data.length === 0) return null;
    const out = new Float32Array(data);
    if (mirror) for (let i = 0; i < out.length; i += SPRIG_STRIDE) {
      out[i + 2] = -out[i + 2]!;
      out[i + 5] = -out[i + 5]!;
      if (SPRIG_SHAPES[out[i]!] !== 'fall') out[i + 8] = -out[i + 8]!;
    }
    return out;
  }

  /** 登記一個遮蔽用的方塊（體積 ≤ 1 m³ 的不計）。 */
  solid(min: V3, max: V3): void {
    if ((max[0] - min[0]) * (max[1] - min[1]) * (max[2] - min[2]) > 1) this.solids.push({ min: [...min], max: [...max] });
  }

  private finish(b: Buffer, from: number, o: GroupOptions): void {
    const to = b.p.length / 9;
    const count = to - from;
    if (count <= 0) return;
    this.triangles += count;
    const p = b.p;
    if (o.solid !== false) {
      let cx = 0;
      let cy = 0;
      let cz = 0;
      for (let i = from * 9; i < to * 9; i += 3) {
        cx += p[i]!;
        cy += p[i + 1]!;
        cz += p[i + 2]!;
      }
      cx /= count * 3;
      cy /= count * 3;
      cz /= count * 3;
      let vol = 0;
      for (let t = from; t < to; t++) {
        const k = t * 9;
        const ax = p[k]! - cx;
        const ay = p[k + 1]! - cy;
        const az = p[k + 2]! - cz;
        const bx = p[k + 3]! - cx;
        const by = p[k + 4]! - cy;
        const bz = p[k + 5]! - cz;
        const dx = p[k + 6]! - cx;
        const dy = p[k + 7]! - cy;
        const dz = p[k + 8]! - cz;
        vol += ax * (by * dz - bz * dy) + ay * (bz * dx - bx * dz) + az * (bx * dy - by * dx);
      }
      if (vol < 0) for (let t = from; t < to; t++) swapCorners(b, t);
    }
    smoothNormals(b, from, to, Math.cos((o.crease ?? 50) * RAD));
    autoUv(b, from, to);
  }

  /** 三角形總數與各材質槽的陣列；mirror = 左右對調（字形的貼圖座標反向，字不會反過來）。 */
  bake(mirror = false): BakedPart[] {
    const out: BakedPart[] = [];
    for (const slot of RUIN_SLOTS) {
      const b = this.bufs.get(slot);
      if (!b || b.p.length === 0) continue;
      out.push(bakePart(slot, b, mirror));
    }
    return out;
  }
}

function swapCorners(b: Buffer, t: number): void {
  const swap = (arr: number[], stride: number): void => {
    const i = t * 3 * stride + stride;
    for (let k = 0; k < stride; k++) {
      const v = arr[i + k]!;
      arr[i + k] = arr[i + stride + k]!;
      arr[i + stride + k] = v;
    }
  };
  swap(b.p, 3);
  swap(b.uv, 2);
  if (b.att.length > 0) swap(b.att, 6);
}

const head = new Int32Array(HASH);

/** 同一塊之內，位置相同（1 mm）的角共用法線：面積加權，夾角大於 crease 的面不算。 */
function smoothNormals(b: Buffer, from: number, to: number, cosCrease: number): void {
  const { p, n } = b;
  const corners = (to - from) * 3;
  const face = new Float64Array((to - from) * 3);
  const unit = new Float64Array((to - from) * 3);
  for (let t = from, f = 0; t < to; t++, f += 3) {
    const k = t * 9;
    const ux = p[k + 3]! - p[k]!;
    const uy = p[k + 4]! - p[k + 1]!;
    const uz = p[k + 5]! - p[k + 2]!;
    const vx = p[k + 6]! - p[k]!;
    const vy = p[k + 7]! - p[k + 1]!;
    const vz = p[k + 8]! - p[k + 2]!;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    face[f] = nx;
    face[f + 1] = ny;
    face[f + 2] = nz;
    unit[f] = nx / l;
    unit[f + 1] = ny / l;
    unit[f + 2] = nz / l;
  }
  // 雜湊表：同一位置的角串成鏈（next）。
  head.fill(-1);
  const next = new Int32Array(corners).fill(-1);
  const first = new Int32Array(corners);
  const q = (x: number): number => Math.round(x * 1000);
  for (let c = 0; c < corners; c++) {
    const i = from * 9 + c * 3;
    const x = q(p[i]!);
    const y = q(p[i + 1]!);
    const z = q(p[i + 2]!);
    const h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (HASH - 1);
    let r = head[h]!;
    // 桶裡找同一位置的代表（代表之間用負數編碼的第二條鏈）。
    while (r >= 0) {
      const j = from * 9 + r * 3;
      if (q(p[j]!) === x && q(p[j + 1]!) === y && q(p[j + 2]!) === z) break;
      r = bucket[r]!;
    }
    if (r < 0) {
      if (c >= bucket.length) growBucket(corners);
      bucket[c] = head[h]!;
      head[h] = c;
      first[c] = c;
    } else {
      first[c] = r;
      next[c] = next[r]!;
      next[r] = c;
    }
  }
  for (let c = 0; c < corners; c++) {
    const f = ((c / 3) | 0) * 3;
    const ux = unit[f]!;
    const uy = unit[f + 1]!;
    const uz = unit[f + 2]!;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let d = first[c]!; d >= 0; d = next[d]!) {
      const g = ((d / 3) | 0) * 3;
      if (unit[g]! * ux + unit[g + 1]! * uy + unit[g + 2]! * uz < cosCrease) continue;
      nx += face[g]!;
      ny += face[g + 1]!;
      nz += face[g + 2]!;
    }
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    // 平均後背向自己的面（尖角）時用面法線。
    if (l > 1e-12 && nx * ux + ny * uy + nz * uz > l * 0.05) n.push(nx / l, ny / l, nz / l);
    else n.push(ux, uy, uz);
  }
}

let bucket = new Int32Array(1024);
function growBucket(size: number): void {
  const b = new Int32Array(Math.max(size, bucket.length * 2));
  b.set(bucket);
  bucket = b;
}

/** 沒給 UV 的面：依面法線的主軸投影（公尺）；側面的 u 朝面向它時的右手邊，和 LevelBuilder 一致。 */
function autoUv(b: Buffer, from: number, to: number): void {
  const { p, uv } = b;
  for (let t = from; t < to; t++) {
    if (!Number.isNaN(uv[t * 6]!)) continue;
    const k = t * 9;
    const ux = p[k + 3]! - p[k]!;
    const uy = p[k + 4]! - p[k + 1]!;
    const uz = p[k + 5]! - p[k + 2]!;
    const vx = p[k + 6]! - p[k]!;
    const vy = p[k + 7]! - p[k + 1]!;
    const vz = p[k + 8]! - p[k + 2]!;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const ax = Math.abs(nx);
    const ay = Math.abs(ny);
    const az = Math.abs(nz);
    for (let i = 0; i < 3; i++) {
      const x = p[k + i * 3]!;
      const y = p[k + i * 3 + 1]!;
      const z = p[k + i * 3 + 2]!;
      let u: number;
      let v: number;
      if (ay >= ax && ay >= az) {
        u = x;
        v = z;
      } else if (ax >= az) {
        u = nx > 0 ? -z : z;
        v = y;
      } else {
        u = nz > 0 ? x : -x;
        v = y;
      }
      uv[t * 6 + i * 2] = u;
      uv[t * 6 + i * 2 + 1] = v;
    }
  }
}

/** 三角形湯 → 有索引的陣列（全部屬性相同的角合併）。 */
function bakePart(slot: RuinSlot, b: Buffer, mirror: boolean): BakedPart {
  const corners = b.p.length / 3;
  const size = 1 << Math.ceil(Math.log2(corners * 2 + 1));
  const table = new Int32Array(size).fill(-1);
  const index = new Uint32Array(corners);
  const keep = new Int32Array(corners);
  let count = 0;
  const { p, n, uv, att } = b;
  const bare = att.length === 0;
  const r = (x: number, k: number): number => Math.round(x * k);
  for (let c = 0; c < corners; c++) {
    const i = c * 3;
    const j = c * 2;
    const k = c * 6;
    let h = Math.imul(r(p[i]!, 1000), 73856093) ^ Math.imul(r(p[i + 1]!, 1000), 19349663) ^ Math.imul(r(p[i + 2]!, 1000), 83492791);
    h ^= Math.imul(r(n[i]!, 100), 2654435) ^ Math.imul(r(n[i + 1]!, 100), 40503) ^ Math.imul(r(uv[j]!, 200), 97) ^ (bare ? 0 : Math.imul(r(att[k + 3]!, 100), 31));
    h = (h ^ (h >>> 15)) & (size - 1);
    for (;;) {
      const v = table[h]!;
      if (v < 0) {
        table[h] = count;
        keep[count] = c;
        index[c] = count++;
        break;
      }
      const d = keep[v]!;
      if (same(p, i, d * 3, 3, 5e-4) && same(n, i, d * 3, 3, 5e-3) && same(uv, j, d * 2, 2, 1e-3) && (bare || same(att, k, d * 6, 6, 1e-3))) {
        index[c] = v;
        break;
      }
      h = (h + 1) & (size - 1);
    }
  }
  const out: BakedPart = {
    slot,
    position: new Float32Array(count * 3),
    normal: new Float32Array(count * 3),
    uv: new Float32Array(count * 2),
    swBox: new Float32Array(bare ? 0 : count * 3),
    swHalf: new Float32Array(bare ? 0 : count * 3),
    index,
  };
  const sx = mirror ? -1 : 1;
  for (let v = 0; v < count; v++) {
    const c = keep[v]!;
    out.position[v * 3] = p[c * 3]! * sx;
    out.position[v * 3 + 1] = p[c * 3 + 1]!;
    out.position[v * 3 + 2] = p[c * 3 + 2]!;
    out.normal[v * 3] = n[c * 3]! * sx;
    out.normal[v * 3 + 1] = n[c * 3 + 1]!;
    out.normal[v * 3 + 2] = n[c * 3 + 2]!;
    out.uv[v * 2] = uv[c * 2]! * sx;
    out.uv[v * 2 + 1] = uv[c * 2 + 1]!;
    if (!bare) for (let k = 0; k < 3; k++) {
      out.swBox[v * 3 + k] = att[c * 6 + k]!;
      out.swHalf[v * 3 + k] = att[c * 6 + 3 + k]!;
    }
  }
  if (mirror) {
    for (let i = 0; i < index.length; i += 3) {
      const t = index[i + 1]!;
      index[i + 1] = index[i + 2]!;
      index[i + 2] = t;
    }
  }
  return out;
}

function same(a: readonly number[], i: number, j: number, k: number, eps: number): boolean {
  for (let q = 0; q < k; q++) if (Math.abs(a[i + q]! - a[j + q]!) > eps) return false;
  return true;
}

// ── 基本形 ──────────────────────────────────────────────

/** 方塊面的順序：−x、+x、−y、+y、−z、+z。 */
export type BlockFace = '-x' | '+x' | '-y' | '+y' | '-z' | '+z';

export interface BlockOptions {
  /** 倒角（m）；0 = 沒有。 */
  bevel?: number;
  /** 看不到的面（不產生）。 */
  skip?: readonly BlockFace[];
  /** 八個角隨機移動多少（m），石塊不再完全方正。 */
  jitter?: number;
  rng?: Rng;
}

/**
 * 倒角方塊：半尺寸 h，map 把方塊自己的座標換成構件座標（拱石的彎曲、傾斜都在這裡）。44 個三角形。
 */
export function block(m: RuinMesh, slot: RuinSlot, h: V3, map: (x: number, y: number, z: number) => V3, o: BlockOptions = {}): void {
  const c = m.plain ? 0 : Math.min(o.bevel ?? 0.05, h[0] * 0.45, h[1] * 0.45, h[2] * 0.45);
  const off: V3[] = [];
  const j = o.jitter ?? 0;
  if (j > 0 && o.rng) for (let i = 0; i < 8; i++) off.push([o.rng.range(-j, j), o.rng.range(-j, j), o.rng.range(-j, j)]);
  const at = (q: V3): V3 => {
    const w = map(q[0], q[1], q[2]);
    if (off.length === 0) return w;
    let r = w;
    const f = [q[0] / h[0] / 2 + 0.5, q[1] / h[1] / 2 + 0.5, q[2] / h[2] / 2 + 0.5];
    for (let i = 0; i < 8; i++) r = mad(r, off[i]!, (i & 1 ? f[0]! : 1 - f[0]!) * (i & 2 ? f[1]! : 1 - f[1]!) * (i & 4 ? f[2]! : 1 - f[2]!));
    return r;
  };
  const skip = new Set(o.skip ?? []);
  const name = (a: number, s: number): BlockFace => `${s < 0 ? '-' : '+'}${'xyz'[a]}` as BlockFace;
  // 屬性把 y 和 z 對調：著色器的「離底部的高度」變成深度方向，石塊下緣不會各自積一圈灰。
  const att = (q: V3): number[] => [q[0], q[2], q[1], h[0], h[2], h[1]];
  const poly = (pts: readonly V3[], n: V3): void => {
    const g = cross(sub(pts[1]!, pts[0]!), sub(pts[2]!, pts[0]!));
    const list = dot(g, n) < 0 ? [...pts].reverse() : pts;
    const w = list.map(at);
    const t = list.map(att);
    for (let i = 1; i + 1 < list.length; i++) m.tri(w[0]!, w[i]!, w[i + 1]!, { att: [...t[0]!, ...t[i]!, ...t[i + 1]!] });
  };
  const corner = (a: number, s: V3): V3 => [s[0] * (h[0] - (a === 0 ? 0 : c)), s[1] * (h[1] - (a === 1 ? 0 : c)), s[2] * (h[2] - (a === 2 ? 0 : c))];
  const sign = (a: number, s: number, b: number, sb: number, e: number, se: number): V3 => {
    const v: [number, number, number] = [0, 0, 0];
    v[a] = s;
    v[b] = sb;
    v[e] = se;
    return v;
  };
  const axis = (a: number, s: number): V3 => sign(a, s, (a + 1) % 3, 0, (a + 2) % 3, 0);
  m.group(slot, () => {
    for (let a = 0; a < 3; a++) {
      const b = (a + 1) % 3;
      const e = (a + 2) % 3;
      for (const s of [-1, 1]) {
        if (!skip.has(name(a, s))) poly([corner(a, sign(a, s, b, -1, e, -1)), corner(a, sign(a, s, b, 1, e, -1)), corner(a, sign(a, s, b, 1, e, 1)), corner(a, sign(a, s, b, -1, e, 1))], axis(a, s));
        if (c <= 0) continue;
        for (const sb of [-1, 1]) {
          if (skip.has(name(a, s)) && skip.has(name(b, sb))) continue;
          const v0 = sign(a, s, b, sb, e, -1);
          const v1 = sign(a, s, b, sb, e, 1);
          poly([corner(a, v0), corner(a, v1), corner(b, v1), corner(b, v0)], add(axis(a, s), axis(b, sb)));
        }
      }
    }
    if (c > 0) for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) poly([corner(0, [x, y, z]), corner(1, [x, y, z]), corner(2, [x, y, z])], [x, y, z]);
  }, { crease: 50, solid: false });
}

/** 局部座標系：原點與三個軸。 */
export interface Frame {
  o: V3;
  x: V3;
  y: V3;
  z: V3;
}

export const IDENTITY: Frame = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

export function toFrame(f: Frame, x: number, y: number, z: number): [number, number, number] {
  return [f.o[0] + f.x[0] * x + f.y[0] * y + f.z[0] * z, f.o[1] + f.x[1] * x + f.y[1] * y + f.z[1] * z, f.o[2] + f.x[2] * x + f.y[2] * y + f.z[2] * z];
}

/** 以 yaw、pitch、roll（度，YXZ 順序）與位置建立座標系。 */
export function frame(o: V3, yaw = 0, pitch = 0, roll = 0): Frame {
  const cy = Math.cos(yaw * RAD);
  const sy = Math.sin(yaw * RAD);
  const cp = Math.cos(pitch * RAD);
  const sp = Math.sin(pitch * RAD);
  const cr = Math.cos(roll * RAD);
  const sr = Math.sin(roll * RAD);
  return {
    o,
    x: [cy * cr + sy * sp * sr, cp * sr, -sy * cr + cy * sp * sr],
    y: [-cy * sr + sy * sp * cr, cp * cr, sy * sr + cy * sp * cr],
    z: [sy * cp, -sp, cy * cp],
  };
}

/** 兩點之間的座標系：y 軸由 a 指向 b；hint = x 軸大概的方向。 */
export function frameAlong(a: V3, b: V3, hint: V3 = [1, 0, 0]): Frame {
  const y = norm(sub(b, a));
  let z = cross(hint, y);
  if (len(z) < 1e-3) z = cross([0, 0, 1], y);
  z = norm(z);
  return { o: a, x: cross(y, z), y, z };
}

/** 軸對齊（或在 f 座標系裡）的倒角盒子：min–max。 */
export function boxOf(m: RuinMesh, slot: RuinSlot, min: V3, max: V3, o: BlockOptions & { frame?: Frame } = {}): void {
  const c: V3 = mul(add(min, max), 0.5);
  const h: V3 = [(max[0] - min[0]) / 2, (max[1] - min[1]) / 2, (max[2] - min[2]) / 2];
  const f = o.frame ?? IDENTITY;
  block(m, slot, h, (x, y, z) => toFrame(f, c[0] + x, c[1] + y, c[2] + z), o);
}

/** 不倒角的盒子（細長的鋼構、飾條）；12 個三角形。 */
export function plainBox(m: RuinMesh, slot: RuinSlot, min: V3, max: V3, f: Frame = IDENTITY, skip: readonly BlockFace[] = []): void {
  boxOf(m, slot, min, max, { bevel: 0, frame: f, skip });
}

export interface LoftOptions extends GroupOptions {
  /** 兩端封口（預設 true）。 */
  capA?: boolean;
  capB?: boolean;
  /** 每個截面的邊緣距離（m；0 = 稜上）。 */
  edges?: readonly number[];
  /** 截面本身不封閉（例如半圓的淺浮雕）。 */
  open?: boolean;
  /** 貼圖座標的位移（m；讓相鄰的構件不要長一樣）。 */
  uvOffset?: V2;
}

/** 放樣：每個截面點數相同；u = 沿截面的弧長、v = 沿路徑的距離。 */
export function loft(m: RuinMesh, slot: RuinSlot, rings: readonly (readonly V3[])[], o: LoftOptions = {}): void {
  const n = rings[0]!.length;
  const span = o.open ? n - 1 : n;
  const u0 = o.uvOffset?.[0] ?? 0;
  const v0 = o.uvOffset?.[1] ?? 0;
  // u 以平均弧長計算（各截面共用），收分時不會歪斜。
  const u: number[] = [0];
  for (let i = 0; i < span; i++) {
    let s = 0;
    for (const r of rings) s += len(sub(r[(i + 1) % n]!, r[i]!));
    u.push(u[i]! + s / rings.length);
  }
  const v: number[] = [0];
  for (let k = 0; k + 1 < rings.length; k++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += len(sub(rings[k + 1]![i]!, rings[k]![i]!));
    v.push(v[k]! + s / n);
  }
  m.group(slot, () => {
    for (let k = 0; k + 1 < rings.length; k++) {
      const A = rings[k]!;
      const B = rings[k + 1]!;
      const ea = o.edges?.[k] ?? NO_WEAR;
      const eb = o.edges?.[k + 1] ?? NO_WEAR;
      for (let i = 0; i < span; i++) {
        const j = (i + 1) % n;
        m.quad(A[i]!, A[j]!, B[j]!, B[i]!, {
          uv: [[u0 + u[i]!, v0 + v[k]!], [u0 + u[i + 1]!, v0 + v[k]!], [u0 + u[i + 1]!, v0 + v[k + 1]!], [u0 + u[i]!, v0 + v[k + 1]!]],
          edge: [ea, ea, eb, eb],
        });
      }
    }
    if (!o.open) {
      if (o.capA !== false) cap(m, rings[0]!, true);
      if (o.capB !== false) cap(m, rings[rings.length - 1]!, false);
    }
  }, o);
}

export function centroid(ring: readonly V3[]): V3 {
  let c: V3 = [0, 0, 0];
  for (const p of ring) c = add(c, p);
  return mul(c, 1 / ring.length);
}

/** 以中心點放射的封口（截面只要對中心是星形就行）。 */
function cap(m: RuinMesh, ring: readonly V3[], flip: boolean): void {
  const c = centroid(ring);
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    if (flip) m.tri(c, b, a, { edge: [NO_WEAR, 0, 0] });
    else m.tri(c, a, b, { edge: [NO_WEAR, 0, 0] });
  }
}

/** 圓形截面。 */
export function circle(sides: number, r: number, f: Frame = IDENTITY, phase = 0, y = 0): V3[] {
  const out: V3[] = [];
  for (let i = 0; i < sides; i++) {
    const a = ((i + phase) / sides) * TAU;
    out.push(toFrame(f, Math.cos(a) * r, y, -Math.sin(a) * r));
  }
  return out;
}

/** 車削：profile 是 [半徑, 高度]，繞 y 軸。 */
export function lathe(m: RuinMesh, slot: RuinSlot, profile: readonly V2[], sides: number, o: LoftOptions & { frame?: Frame; phase?: number } = {}): void {
  loft(m, slot, profile.map(([r, y]) => circle(sides, Math.max(r, 0.002), o.frame ?? IDENTITY, o.phase ?? 0, y)), o);
}

/** 沿路徑的管子（平行移動座標系，不會扭轉）。radius 可以隨 t（0–1）改變。 */
export function tube(m: RuinMesh, slot: RuinSlot, path: readonly V3[], radius: number | ((t: number) => number), sides: number, o: LoftOptions = {}): void {
  const n = path.length;
  if (n < 2) return;
  const r = typeof radius === 'number' ? (): number => radius : radius;
  let t0 = norm(sub(path[1]!, path[0]!));
  let x: V3 = norm(cross(Math.abs(t0[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], t0));
  const rings: V3[][] = [];
  for (let i = 0; i < n; i++) {
    const t = norm(sub(path[Math.min(n - 1, i + 1)]!, path[Math.max(0, i - 1)]!));
    // 把上一個座標系的 x 軸投影到新的截面。
    x = norm(mad(x, t, -dot(x, t)));
    t0 = t;
    const y = cross(t0, x);
    const ring: V3[] = [];
    const rad = r(i / (n - 1));
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * TAU;
      ring.push(mad(mad(path[i]!, x, Math.cos(a) * rad), y, Math.sin(a) * rad));
    }
    rings.push(ring);
  }
  loft(m, slot, rings, { crease: 80, ...o });
}

/** 布料：grid[列][行]，兩面都有（背面另外一層）。 */
export function sheet(m: RuinMesh, slot: RuinSlot, grid: readonly (readonly V3[])[], holes?: (row: number, col: number) => boolean): void {
  for (const back of [false, true]) {
    m.group(slot, () => {
      for (let j = 0; j + 1 < grid.length; j++) {
        for (let i = 0; i + 1 < grid[j]!.length; i++) {
          if (holes?.(j, i)) continue;
          const a = grid[j]![i]!;
          const b = grid[j]![i + 1]!;
          const c = grid[j + 1]![i + 1]!;
          const d = grid[j + 1]![i]!;
          if (back) m.quad(c, b, a, d); // 對角線和正面相同，兩層完全重合
          else m.quad(a, b, c, d);
        }
      }
    }, { solid: false, crease: 80 });
  }
}

/** 不規則的石塊（12 個三角形）：八個角亂移的方塊。c = 底面中心；高不超過 2 × h[1]。 */
export function rock(m: RuinMesh, slot: RuinSlot, c: V3, h: V3, rng: Rng, yaw = rng.range(0, 360)): void {
  const f = frame(c, yaw);
  const j = (): number => rng.range(0.55, 1);
  const pts: V3[] = [];
  for (let i = 0; i < 8; i++) {
    const top = (i & 2) !== 0;
    pts.push(toFrame(f, (i & 1 ? 1 : -1) * h[0] * j() * (top ? 0.8 : 1), top ? h[1] * 2 * rng.range(0.6, 1) : 0, (i & 4 ? 1 : -1) * h[2] * j() * (top ? 0.8 : 1)));
  }
  const p = (i: number): V3 => pts[i]!;
  m.group(slot, () => {
    m.quad(p(2), p(6), p(7), p(3));
    m.quad(p(0), p(4), p(6), p(2));
    m.quad(p(5), p(1), p(3), p(7));
    m.quad(p(4), p(5), p(7), p(6));
    m.quad(p(1), p(0), p(2), p(3));
  }, { crease: 20, solid: false });
}
