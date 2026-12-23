// 熔爐工區的遠景（M5-04b）：外圍一圈白色高爐與長廠房、爐口的熔融光、高架軌道（料斗車往返）與全息標示。
// 純資料，全部無碰撞、不進導航網格；同一個種子永遠產生同一片遠景。數值在調參面板「熔爐工區/遠景」。
import { Rng } from '@/core/Rng';
import type { LevelLabel, LevelPrimitive, Vec3Tuple } from '@/world/LevelData';
import type { TrainLine } from '@/world/rooms/RoomFormat';

export interface ForgeBackdropConfig {
  enabled: boolean;
  seed: number;
  /** 高爐與廠房數量、離關卡邊界的最近距離與環帶深度（m）。 */
  furnaces: number;
  halls: number;
  ringGap: number;
  ringDepth: number;
  heightMin: number;
  heightMax: number;
  baseY: number;
  /** 高架軌道：條數、高度範圍、離邊界距離、長度、支柱間距（m）與料斗車。 */
  tracks: number;
  trackYMin: number;
  trackYMax: number;
  trackDistance: number;
  trackLength: number;
  pylonSpacing: number;
  carSpeed: number;
  carCount: number;
  signs: number;
  signHeight: number;
}

export const FORGE_BACKDROP: ForgeBackdropConfig = {
  enabled: true,
  seed: 0xf0c6e,
  furnaces: 20,
  halls: 26,
  ringGap: 40,
  ringDepth: 270,
  heightMin: 24,
  heightMax: 115,
  baseY: -140,
  tracks: 3,
  trackYMin: 20,
  trackYMax: 46,
  trackDistance: 62,
  trackLength: 700,
  pylonSpacing: 60,
  carSpeed: 16,
  carCount: 6,
  signs: 6,
  signHeight: 6,
};

export const FORGE_SIGN_TEXT: readonly (readonly [string, string?])[] = [
  ['熔爐工區', '鑄造一廠'],
  ['1540 °C', '出鋼溫度'],
  ['第三鍛壓線', '產能 104%'],
  ['高爐 01–08', '連續運轉'],
  ['高溫作業區', '穿著隔熱裝備'],
  ['鑄核計畫', '授權人員限定'],
];

const SIGN_COLORS: readonly number[] = [0xffc79a, 0xe8f2ff, 0x9ff4ff];
const FAR = { noCollide: true, noNav: true } as const;

export function forgeBackdrop(area: { min: [number, number]; max: [number, number] }, cfg: ForgeBackdropConfig = FORGE_BACKDROP): { primitives: LevelPrimitive[]; labels: LevelLabel[]; trainLines: TrainLine[] } {
  const out = { primitives: [] as LevelPrimitive[], labels: [] as LevelLabel[], trainLines: [] as TrainLine[] };
  if (!cfg.enabled) return out;
  const rng = new Rng(cfg.seed);
  let n = 0;
  const box = (prefix: string, material: string, min: Vec3Tuple, max: Vec3Tuple): void => {
    out.primitives.push({
      id: `bd-${prefix}-${n++}`,
      type: 'box',
      material,
      pos: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
      size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
      flags: FAR,
    });
  };
  const cyl = (prefix: string, material: string, x: number, z: number, d: number, y0: number, y1: number): void => {
    out.primitives.push({ id: `bd-${prefix}-${n++}`, type: 'cylinder', material, pos: [x, (y0 + y1) / 2, z], size: [d, y1 - y0, d], segments: 28, flags: FAR });
  };
  const cx = (area.min[0] + area.max[0]) / 2;
  const cz = (area.min[1] + area.max[1]) / 2;
  const hx = (area.max[0] - area.min[0]) / 2;
  const hz = (area.max[1] - area.min[1]) / 2;

  // ── 位置：環帶內互不重疊（以外接圓判定）──
  const placed: { x: number; z: number; r: number; top: number }[] = [];
  const place = (r: number): { x: number; z: number; far: number } | null => {
    for (let tries = 0; tries < 30; tries++) {
      const ang = rng.range(0, Math.PI * 2);
      const dist = cfg.ringGap + rng.float() * cfg.ringDepth;
      const dx = Math.cos(ang);
      const dz = Math.sin(ang);
      const d = Math.min(hx / Math.max(1e-6, Math.abs(dx)), hz / Math.max(1e-6, Math.abs(dz))) + dist + r;
      const x = cx + dx * d;
      const z = cz + dz * d;
      if (Math.abs(x - cx) - r < hx + cfg.ringGap * 0.6 && Math.abs(z - cz) - r < hz + cfg.ringGap * 0.6) continue;
      if (placed.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + r + 6)) continue;
      return { x, z, far: dist / cfg.ringDepth };
    }
    return null;
  };
  const height = (far: number): number => cfg.heightMin + (cfg.heightMax - cfg.heightMin) * Math.min(1, rng.float() * 0.7 + far * 0.4);

  // ── 高爐：粗的爐身、收窄的爐喉、爐口的熔融光與斜的上料橋 ──
  for (let i = 0; i < cfg.furnaces; i++) {
    const d = rng.range(18, 34);
    const p = place(d / 2);
    if (!p) continue;
    const top = height(p.far);
    placed.push({ x: p.x, z: p.z, r: d / 2, top });
    const belly = top * rng.range(0.5, 0.62);
    cyl('furnace', 'forgeWallFar', p.x, p.z, d, cfg.baseY, belly);
    cyl('ring', 'forgeTrimFar', p.x, p.z, d + 1.4, belly, belly + 1.6);
    cyl('glow', 'glowMolten', p.x, p.z, d * 0.84, belly + 1.6, belly + 2.6);
    cyl('throat', 'forgeWallFar', p.x, p.z, d * 0.72, belly + 2.6, top);
    cyl('crown', 'forgeTrimFar', p.x, p.z, d * 0.8, top, top + 2);
    for (const s of [-1, 1]) cyl('stack', 'forgeTrimFar', p.x + s * d * 0.62, p.z, 3, cfg.baseY, top + rng.range(4, 14));
  }

  // ── 長廠房：白色量體、鋸齒天窗與青色窗帶 ──
  for (let i = 0; i < cfg.halls; i++) {
    const w = rng.range(22, 34);
    const l = rng.range(36, 64);
    const alongX = rng.chance(0.5);
    const p = place(Math.hypot(w, l) / 2);
    if (!p) continue;
    const top = height(p.far) * 0.7;
    placed.push({ x: p.x, z: p.z, r: Math.hypot(w, l) / 2, top });
    const ex = (alongX ? l : w) / 2;
    const ez = (alongX ? w : l) / 2;
    box('hall', 'forgeWallFar', [p.x - ex, cfg.baseY, p.z - ez], [p.x + ex, top, p.z + ez]);
    box('band', 'trimBrass', [p.x - ex - 0.1, top - 5, p.z - ez - 0.1], [p.x + ex + 0.1, top - 4.5, p.z + ez + 0.1]);
    const teeth = 4;
    for (let k = 0; k < teeth; k++) {
      const a = -1 + (2 * k + 0.3) / teeth;
      const b = -1 + (2 * k + 1.3) / teeth;
      if (alongX) box('skylight', 'forgeTrimFar', [p.x + a * ex, top, p.z - ez + 1], [p.x + b * ex, top + 3.5, p.z + ez - 1]);
      else box('skylight', 'forgeTrimFar', [p.x - ex + 1, top, p.z + a * ez], [p.x + ex - 1, top + 3.5, p.z + b * ez]);
    }
  }

  // ── 高架軌道（關卡外側的長直線，四邊輪流）與料斗車 ──
  const first = rng.int(0, 3);
  for (let i = 0; i < cfg.tracks; i++) {
    const side = (first + i) % 4;
    const y = rng.range(cfg.trackYMin, cfg.trackYMax);
    const off = cfg.trackDistance + rng.range(0, cfg.ringDepth * 0.2);
    const alongX = side % 2 === 0;
    const sign = side < 2 ? -1 : 1;
    const at = alongX ? cz + sign * (hz + off) : cx + sign * (hx + off);
    const c = alongX ? cx : cz;
    const a0 = c - cfg.trackLength / 2;
    const a1 = c + cfg.trackLength / 2;
    const beam = (prefix: string, mat: string, y0: number, y1: number, o0: number, o1: number): void => {
      if (alongX) box(prefix, mat, [a0, y0, at + o0], [a1, y1, at + o1]);
      else box(prefix, mat, [at + o0, y0, a0], [at + o1, y1, a1]);
    };
    beam('track', 'forgeTrimFar', y - 1.4, y, -1.6, -0.9);
    beam('track', 'forgeTrimFar', y - 1.4, y, 0.9, 1.6);
    for (let s = a0 + cfg.pylonSpacing / 2; s < a1; s += cfg.pylonSpacing) cyl('pylon', 'forgeTrimFar', alongX ? s : at, alongX ? at : s, 2.4, cfg.baseY, y - 1.4);
    const flip = rng.chance(0.5);
    const p0 = flip ? a1 : a0;
    const p1 = flip ? a0 : a1;
    const ty = y + 1.3;
    out.trainLines.push({
      id: `bd-hopper-${i}`,
      a: alongX ? [p0, ty, at] : [at, ty, p0],
      b: alongX ? [p1, ty, at] : [at, ty, p1],
      speed: cfg.carSpeed * rng.range(0.85, 1.15),
      cars: cfg.carCount,
      phase: rng.float(),
    });
  }

  // ── 全息標示：浮在最近的廠房前，面向關卡 ──
  const near = placed.filter((t) => t.top > 26).sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz));
  for (let i = 0; i < Math.min(cfg.signs, near.length, FORGE_SIGN_TEXT.length); i++) {
    const t = near[i]!;
    const [text, sub] = FORGE_SIGN_TEXT[i]!;
    const dx = cx - t.x;
    const dz = cz - t.z;
    const y = Math.max(16, Math.min(t.top - cfg.signHeight, rng.range(20, 36)));
    const alongX = Math.abs(dx) > Math.abs(dz);
    const s = Math.sign(alongX ? dx : dz) || 1;
    const gap = t.r + 1;
    const label: LevelLabel = {
      text,
      pos: alongX ? [t.x + s * gap, y, t.z] : [t.x, y, t.z + s * gap],
      yaw: alongX ? (s > 0 ? 90 : -90) : s > 0 ? 0 : 180,
      height: cfg.signHeight * rng.range(0.8, 1.2),
      color: SIGN_COLORS[i % SIGN_COLORS.length]!,
    };
    if (sub) label.sub = sub;
    out.labels.push(label);
  }
  return out;
}
