// 晶格層（M7-04）：後來加上的鋼構——外露骨架、裝甲板殘片、斷管束、垂纜、支撐架。直角、模組化；破損的地方是撕裂與外露的鋼筋。
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import { block, boxOf, circle, clamp, frameAlong, lathe, len, mad, norm, plainBox, sub, tube, type RuinMesh, type V3 } from '@/world/ruins/mesh';
import { catenary, rebar, rod } from '@/world/ruins/profiles';

/** 型鋼：a 到 b 的方形樑（兩端不封），side = 半寬。 */
export function beam(m: RuinMesh, a: V3, b: V3, side: number, deep = side, hint: V3 = [0, 0, 1], capped = false): void {
  plainBox(m, 'steel', [-side, 0, -deep], [side, len(sub(b, a)), deep], frameAlong(a, b, hint), capped ? [] : ['-y', '+y']);
}

// ── 外露骨架 ────────────────────────────────────────────

export type FrameParams = { width: number; height: number; depth: number; /** 撕裂度：上方缺多少（0–1）。 */ tear: number; plates: boolean };

function buildFrame(m: RuinMesh, p: FrameParams, c: RuinContext): void {
  const { rng } = c;
  const nx = clamp(Math.round(p.width / 3), 1, 4);
  const ny = clamp(Math.round(p.height / 3), 1, 6);
  const d = p.depth / 2;
  const w = clamp(p.width * 0.018, 0.09, 0.24);
  const X = (i: number): number => -p.width / 2 + (p.width * i) / nx;
  // 每根柱子留到不同的高度，頂端彎折。
  const tops = Array.from({ length: nx + 1 }, (_, i) => p.height * clamp(1 - p.tear * (0.15 + 0.75 * rng.float() * (0.5 + i / nx)), 0.25, 1));
  for (let i = 0; i <= nx; i++) {
    for (const z of [-d, d]) {
      const top = tops[i]! * (z > 0 ? 1 : rng.range(0.85, 1));
      beam(m, [X(i), 0, z], [X(i), top, z], w, w, [1, 0, 0]);
      if (top < p.height * 0.97) beam(m, [X(i), top, z], [X(i) + rng.range(-0.5, 0.5), top + rng.range(0.4, 0.9), z + rng.range(-0.4, 0.4)], w * 0.9, w * 0.3, [1, 0, 0], true);
      boxOf(m, 'steel', [X(i) - w * 2, 0, z - w * 2], [X(i) + w * 2, 0.08, z + w * 2], { bevel: 0, skip: ['-y'] });
    }
  }
  for (let j = 1; j <= ny; j++) {
    const y = (p.height * j) / ny - w;
    for (let i = 0; i < nx; i++) {
      const a = tops[i]!;
      const b = tops[i + 1]!;
      if (y > Math.max(a, b)) continue;
      for (const z of [-d, d]) {
        if (y <= Math.min(a, b)) beam(m, [X(i), y, z], [X(i + 1), y, z], w * 0.75, w * 0.75, [0, 0, 1]);
        else {
          // 只剩一端：懸臂，末端下垂。
          const from = a > b ? X(i) : X(i + 1);
          const to = a > b ? X(i + 1) : X(i);
          beam(m, [from, y, z], [from + (to - from) * rng.range(0.4, 0.8), y - rng.range(0.1, 0.8), z], w * 0.75, w * 0.75, [0, 0, 1], true);
        }
      }
    }
    for (let i = 0; i <= nx; i++) if (y < tops[i]! * 0.85) beam(m, [X(i), y, -d], [X(i), y, d], w * 0.6, w * 0.6, [1, 0, 0]);
  }
  // 斜撐：交錯的單根拉桿。
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      const y1 = (p.height * (j + 1)) / ny - w;
      if (y1 > Math.min(tops[i]!, tops[i + 1]!)) continue;
      const s = (i + j) % 2 === 0;
      rod(m, 'steel', [X(s ? i : i + 1), (p.height * j) / ny, d], [X(s ? i + 1 : i), y1, d], w * 0.28, 4);
    }
  }
  // 殘留的裝甲板與黃銅節點。
  if (p.plates) {
    for (let k = 0; k < Math.min(3, nx * ny); k++) {
      const i = rng.int(0, nx - 1);
      const j = rng.int(0, Math.max(0, ny - 2));
      const y = (p.height * (j + 0.5)) / ny;
      const h = (p.height / ny) * 0.46;
      if (y + h > Math.min(tops[i]!, tops[i + 1]!)) continue;
      const cx = (X(i) + X(i + 1)) / 2;
      const tilt = rng.range(-0.04, 0.04);
      const cut = rng.range(0.1, 0.5);
      block(m, 'plate', [(p.width / nx) * 0.46, h, 0.05], (x, yy, z) => [cx + x, y + yy * (1 - cut * (0.5 + x / ((p.width / nx) * 0.92))) + x * tilt, d + w + 0.05 + z], { bevel: 0.02 });
    }
    for (let i = 0; i <= nx; i++) boxOf(m, 'brass', [X(i) - w * 1.5, Math.min(tops[i]!, p.height / ny) - w * 1.6, d - w * 1.5], [X(i) + w * 1.5, Math.min(tops[i]!, p.height / ny) + w * 0.2, d + w * 1.5], { bevel: 0 });
  }
  m.solid([-p.width / 2, 0, -d], [-p.width / 2 + w * 2, p.height * 0.7, d]);
}

// ── 裝甲板殘片 ──────────────────────────────────────────

export type PlatesParams = { width: number; height: number; /** 撕裂度。 */ tear: number };

/** 貼在牆上（z = 0 是牆面、往 +z 凸出 ≤ 0.2 m）的裝甲板：大小不一，邊角撕裂、有幾片掉了露出底下的格架。 */
function buildPlates(m: RuinMesh, p: PlatesParams, c: RuinContext): void {
  const { rng } = c;
  const cols = clamp(Math.round(p.width / 1.8), 1, 5);
  const rows = clamp(Math.round(p.height / 1.6), 1, 4);
  const w = p.width / cols;
  const h = p.height / rows;
  for (let i = 0; i <= cols; i++) plainBox(m, 'steel', [-p.width / 2 + i * w - 0.05, 0, 0], [-p.width / 2 + i * w + 0.05, p.height * (i % 2 ? 0.97 : 1), 0.08], undefined, ['-z']);
  for (let j = 0; j <= rows; j++) plainBox(m, 'steel', [-p.width / 2, clamp(j * h - 0.04, 0, p.height), 0], [p.width / 2, clamp(j * h + 0.04, 0.08, p.height), 0.06], undefined, ['-z', '-x', '+x']);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const cx = -p.width / 2 + (i + 0.5) * w;
      const cy = (j + 0.5) * h;
      const gone = rng.float() < p.tear * (0.35 + (0.5 * j) / rows);
      if (gone) {
        rebar(m, [cx, cy, 0.04], [rng.range(-1, 1), rng.range(-0.5, 0.5), 0.04], w * 0.6, 0.025, [0, -0.5, 0]);
        continue;
      }
      const cut = rng.chance(p.tear) ? rng.range(0.15, 0.55) : 0;
      const side = rng.sign();
      const lift = rng.range(0, 0.03);
      block(m, 'plate', [w * 0.47, h * 0.47, 0.035], (x, y, z) => [cx + x, cy + y - (y > 0 ? cut * h * (0.5 + (side * x) / (w * 0.94)) : 0), 0.115 + lift + z], { bevel: 0.022, skip: ['-z'] });
      if (i % 2 === 0) for (const s of [-1, 1]) boxOf(m, 'brass', [cx + s * w * 0.38 - 0.04, cy - h * 0.38, 0.15 + lift], [cx + s * w * 0.38 + 0.04, cy - h * 0.38 + 0.08, 0.175 + lift], { bevel: 0, skip: ['-z'] });
    }
  }
}

// ── 斷管束 ──────────────────────────────────────────────

export type PipesParams = { length: number; count: number; /** 斷在哪（比例；1 = 沒斷）。 */ breakAt: number };

/** 沿 x 的管束（原點在左端底部）；斷口露出深色的管內，末端彎垂。 */
function buildPipes(m: RuinMesh, p: PipesParams, c: RuinContext): void {
  const { rng } = c;
  let z = 0;
  for (let i = 0; i < p.count; i++) {
    const r = rng.range(0.07, 0.19);
    const slot = i % 3 === 1 ? 'brass' : 'steel';
    z += r + 0.04;
    const y = r + 0.12;
    const cut = p.breakAt >= 1 ? p.length : p.length * clamp(p.breakAt + rng.range(-0.15, 0.12), 0.1, 0.98);
    const path: V3[] = [[0, y, z], [cut * 0.6, y, z], [cut * 0.92, y - 0.01, z]];
    if (p.breakAt < 1) path.push([cut, y - rng.range(0.02, 0.09), z + rng.range(-0.1, 0.1)]);
    else path.push([cut, y, z]);
    tube(m, slot, path, r, 8, { capB: false, crease: 60 });
    // 管內：斷口往內縮一點的深色圓面。
    const e = path[path.length - 1]!;
    const f = frameAlong(mad(e, norm(sub(e, path[path.length - 2]!)), -0.02), e);
    m.group('shade', () => {
      const ring = circle(8, r * 0.98, f);
      for (let k = 1; k + 1 < ring.length; k++) m.tri(ring[0]!, ring[k]!, ring[k + 1]!);
    }, { solid: false });
    lathe(m, slot === 'brass' ? 'steel' : 'brass', [[r * 1.02, 0], [r * 1.22, 0], [r * 1.22, 0.1], [r * 1.02, 0.1]], 8, { frame: { o: [p.length * 0.12, y, z], x: [0, 1, 0], y: [1, 0, 0], z: [0, 0, -1] }, capA: false, capB: false });
    z += r;
  }
  const clamps = Math.max(2, Math.round((p.length * Math.min(1, p.breakAt)) / 2.2));
  for (let i = 0; i < clamps; i++) {
    const x = (p.length * Math.min(1, p.breakAt) * (i + 0.4)) / clamps;
    boxOf(m, 'steel', [x - 0.06, 0, -0.06], [x + 0.06, 0.12, z + 0.1], { bevel: 0, skip: ['-y'] });
  }
}

// ── 垂纜 ────────────────────────────────────────────────

export type CablesParams = { span: number; sag: number; count: number; /** 斷掉垂下的比例。 */ cut: number };

/** 從原點往 +x 方向懸掛的電纜；y = 0 是掛點，整件往下垂。 */
function buildCables(m: RuinMesh, p: CablesParams, c: RuinContext): void {
  const { rng } = c;
  for (let i = 0; i < p.count; i++) {
    const z = (i - (p.count - 1) / 2) * 0.16 + rng.range(-0.05, 0.05);
    const r = rng.range(0.022, 0.055);
    const sag = p.sag * rng.range(0.55, 1);
    const slot = i % 4 === 3 ? 'brass' : 'steel';
    if (rng.float() < p.cut) {
      // 斷掉：沿牆垂下，末端捲起。
      const L = p.sag * rng.range(0.7, 1.2);
      const x = rng.chance(0.5) ? 0 : p.span;
      const s = x === 0 ? 1 : -1;
      const pts: V3[] = [];
      for (let k = 0; k <= 7; k++) {
        const t = k / 7;
        pts.push([x + s * (0.5 * t * L * 0.35 + 0.1 * Math.sin(t * 5 + i)), -L * t + (k === 7 ? 0.12 : 0), z + 0.12 * Math.sin(t * 4 + i * 2)]);
      }
      tube(m, slot, pts, r, 5, { crease: 80 });
    } else tube(m, slot, catenary([0, 0, z], [p.span, 0, z], sag, 10), r, 5, { crease: 80 });
  }
  for (const x of [0, p.span]) boxOf(m, 'steel', [x - 0.12, -0.1, -0.1 * p.count - 0.08], [x + 0.12, 0.1, 0.1 * p.count + 0.08], { bevel: 0.02 });
}

// ── 支撐架 ──────────────────────────────────────────────

export type BraceParams = { height: number; reach: number; width: number };

/** 撐住石造構件的斜撐：腳座在原點，往上斜到 (reach, height)。 */
function buildBrace(m: RuinMesh, p: BraceParams): void {
  const w = p.width / 2;
  const s = clamp(p.height * 0.025, 0.07, 0.22);
  for (const z of [-w, w]) {
    beam(m, [0, 0.1, z], [p.reach, p.height, z], s, s, [0, 0, 1]);
    beam(m, [p.reach * 0.96, 0, z], [p.reach, p.height, z], s * 0.8, s * 0.8, [0, 0, 1]);
    beam(m, [p.reach * 0.34, p.height * 0.36, z], [p.reach * 0.97, p.height * 0.1, z], s * 0.55, s * 0.55, [0, 0, 1]);
    beam(m, [p.reach * 0.68, p.height * 0.69, z], [p.reach * 0.98, p.height * 0.42, z], s * 0.55, s * 0.55, [0, 0, 1]);
    boxOf(m, 'steel', [-s * 3, 0, z - s * 2.4], [s * 3, 0.1, z + s * 2.4], { bevel: 0.02, skip: ['-y'] });
    boxOf(m, 'steel', [p.reach * 0.96 - s * 2.4, 0, z - s * 2.4], [p.reach * 0.96 + s * 2.4, 0.1, z + s * 2.4], { bevel: 0.02, skip: ['-y'] });
    lathe(m, 'brass', [[s * 1.7, -s * 1.3], [s * 1.7, s * 1.3]], 8, { frame: { o: [p.reach * 0.5, p.height * 0.52, z], x: [1, 0, 0], y: [0, 0, 1], z: [0, 1, 0] } });
  }
  const n = clamp(Math.round(p.height / 2), 2, 6);
  for (let i = 1; i <= n; i++) {
    const t = i / (n + 0.3);
    beam(m, [p.reach * t, 0.1 + (p.height - 0.1) * t, -w], [p.reach * t, 0.1 + (p.height - 0.1) * t, w], s * 0.5, s * 0.5, [1, 0, 0]);
  }
  boxOf(m, 'plate', [p.reach - s * 1.5, p.height - s, -w - s * 2], [p.reach + s * 2.5, p.height + s * 2.2, w + s * 2], { bevel: s * 0.3 });
  tube(m, 'steel', catenary([p.reach * 0.3, p.height * 0.34, w + s], [p.reach, p.height * 0.92, w + s], p.height * 0.12, 6), 0.03, 4, { crease: 80 });
}

export const LATTICE = [
  defineRuin<FrameParams>({
    kind: 'frame', label: '外露骨架', group: 'lattice', limit: () => 700,
    defaults: { width: 6, height: 7, depth: 1.6, tear: 0.5, plates: true },
    ranges: { width: [2, 16, 0.5], height: [2, 24, 0.5], depth: [0.4, 6, 0.1], tear: [0, 1, 0.05] },
    variants: [{ label: '外露骨架', params: { tear: 0 } }, { label: '骨架・撕裂', params: { tear: 0.8 } }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.8, 0, -p.depth / 2 - 0.7], max: [p.width / 2 + 0.8, p.height + 1, p.depth / 2 + 0.7] }),
    build: buildFrame,
  }),
  defineRuin<PlatesParams>({
    kind: 'plates', label: '裝甲板殘片', group: 'lattice', limit: () => 700,
    defaults: { width: 5, height: 4, tear: 0.5 },
    ranges: { width: [1, 12, 0.25], height: [1, 8, 0.25], tear: [0, 1, 0.05] },
    variants: [{ label: '裝甲板', params: { tear: 0 } }, { label: '裝甲板・撕裂', params: { tear: 0.8 } }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.4, 0, 0], max: [p.width / 2 + 0.4, p.height + 0.1, 0.2] }),
    build: buildPlates,
  }),
  defineRuin<PipesParams>({
    kind: 'pipes', label: '斷管束', group: 'lattice', limit: () => 700,
    defaults: { length: 5, count: 4, breakAt: 0.75 },
    ranges: { length: [1, 20, 0.5], count: [1, 5, 1], breakAt: [0.2, 1, 0.05] },
    variants: [{ label: '斷管束', params: {} }],
    bounds: (p) => ({ min: [-0.05, -0.02, -0.15], max: [p.length + 0.1, 0.6, p.count * 0.46 + 0.25] }),
    build: buildPipes,
  }),
  defineRuin<CablesParams>({
    kind: 'cables', soft: true, label: '垂纜', group: 'lattice', limit: () => 700,
    defaults: { span: 6, sag: 1.6, count: 5, cut: 0.35 },
    ranges: { span: [1, 24, 0.5], sag: [0.2, 6, 0.1], count: [1, 6, 1], cut: [0, 1, 0.05] },
    variants: [{ label: '垂纜', params: {} }],
    bounds: (p) => ({ min: [-0.4 - p.sag * 0.3, -p.sag * 1.35, -p.count * 0.12 - 0.3], max: [p.span + 0.4 + p.sag * 0.3, 0.12, p.count * 0.12 + 0.3] }),
    build: buildCables,
  }),
  defineRuin<BraceParams>({
    kind: 'brace', label: '支撐架', group: 'lattice', limit: () => 700,
    defaults: { height: 5, reach: 2.2, width: 1.4 },
    ranges: { height: [1.5, 20, 0.25], reach: [0.5, 10, 0.1], width: [0.4, 5, 0.1] },
    variants: [{ label: '支撐架', params: {} }],
    bounds: (p) => ({ min: [-0.9, 0, -p.width / 2 - 0.8], max: [p.reach + 0.9, p.height + 0.7, p.width / 2 + 0.8] }),
    build: buildBrace,
  }),
];
