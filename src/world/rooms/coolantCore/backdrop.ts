// 冷卻核心的遠景（M5-04a）：外圍一圈巨大的冷卻塔與儲槽、連接它們的高架管線（有冷卻液艙往返）與全息標示。
// 純資料，全部無碰撞、不進導航網格；同一個種子永遠產生同一片遠景。數值在調參面板「冷卻核心/遠景」。
import { Rng } from '@/core/Rng';
import type { LevelLabel, LevelPrimitive, Vec3Tuple } from '@/world/LevelData';
import type { TrainLine } from '@/world/rooms/RoomFormat';

export interface CoolantBackdropConfig {
  enabled: boolean;
  seed: number;
  /** 冷卻塔數量、離關卡邊界的最近距離與環帶深度（m）。 */
  towers: number;
  ringGap: number;
  ringDepth: number;
  diameterMin: number;
  diameterMax: number;
  heightMin: number;
  heightMax: number;
  baseY: number;
  crownGlowChance: number;
  beaconChance: number;
  /** 管線：條數、高度範圍、離邊界距離、長度、支柱間距（m）。 */
  pipes: number;
  pipeYMin: number;
  pipeYMax: number;
  pipeDistance: number;
  pipeLength: number;
  pylonSpacing: number;
  podSpeed: number;
  podCount: number;
  signs: number;
  signHeight: number;
}

export const COOLANT_BACKDROP: CoolantBackdropConfig = {
  enabled: true,
  seed: 0xc001c0,
  towers: 46,
  ringGap: 38,
  ringDepth: 280,
  diameterMin: 18,
  diameterMax: 46,
  heightMin: 22,
  heightMax: 130,
  baseY: -140,
  crownGlowChance: 0.65,
  beaconChance: 0.3,
  pipes: 3,
  pipeYMin: 22,
  pipeYMax: 50,
  pipeDistance: 64,
  pipeLength: 700,
  pylonSpacing: 70,
  podSpeed: 20,
  podCount: 5,
  signs: 6,
  signHeight: 6,
};

export const COOLANT_SIGN_TEXT: readonly (readonly [string, string?])[] = [
  ['冷卻核心', '總循環區'],
  ['−196 °C', '液氮儲槽'],
  ['第二循環', '回流正常'],
  ['熱交換塔', '01–12'],
  ['低溫作業區', '穿著防護裝備'],
  ['主幹管', '壓力 4.2 MPa'],
];

const SIGN_COLORS: readonly number[] = [0x9ff4ff, 0xe8f2ff, 0xffb070];
const FAR = { noCollide: true, noNav: true } as const;

export function coolantBackdrop(area: { min: [number, number]; max: [number, number] }, cfg: CoolantBackdropConfig = COOLANT_BACKDROP): { primitives: LevelPrimitive[]; labels: LevelLabel[]; trainLines: TrainLine[] } {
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
    out.primitives.push({ id: `bd-${prefix}-${n++}`, type: 'cylinder', material, pos: [x, (y0 + y1) / 2, z], size: [d, y1 - y0, d], segments: 32, flags: FAR });
  };
  const cx = (area.min[0] + area.max[0]) / 2;
  const cz = (area.min[1] + area.max[1]) / 2;
  const hx = (area.max[0] - area.min[0]) / 2;
  const hz = (area.max[1] - area.min[1]) / 2;

  // ── 冷卻塔 ──
  const towers: { x: number; z: number; d: number; top: number }[] = [];
  for (let tries = 0; towers.length < cfg.towers && tries < cfg.towers * 30; tries++) {
    const ang = rng.range(0, Math.PI * 2);
    const dist = cfg.ringGap + rng.float() * cfg.ringDepth;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    const d = rng.range(cfg.diameterMin, cfg.diameterMax);
    const r = Math.min(hx / Math.max(1e-6, Math.abs(dx)), hz / Math.max(1e-6, Math.abs(dz))) + dist + d / 2;
    const top = cfg.heightMin + (cfg.heightMax - cfg.heightMin) * Math.min(1, rng.float() * 0.7 + (dist / cfg.ringDepth) * 0.4);
    const x = cx + dx * r;
    const z = cz + dz * r;
    if (Math.abs(x - cx) - d / 2 < hx + cfg.ringGap * 0.6 && Math.abs(z - cz) - d / 2 < hz + cfg.ringGap * 0.6) continue;
    if (towers.some((o) => Math.hypot(o.x - x, o.z - z) < (o.d + d) / 2 + 6)) continue;
    towers.push({ x, z, d, top });
  }
  for (const t of towers) {
    // 寬的塔座、收窄的塔身、塔口外擴。
    const waist = t.top * rng.range(0.45, 0.6);
    cyl('tower', 'coolWallFar', t.x, t.z, t.d, cfg.baseY, waist);
    cyl('ring', 'coolTrimFar', t.x, t.z, t.d + 1.2, waist, waist + 1.4);
    cyl('tower', 'coolWallFar', t.x, t.z, t.d * 0.8, waist + 1.4, t.top);
    cyl('crown', 'coolTrimFar', t.x, t.z, t.d * 0.88, t.top, t.top + 2.4);
    if (rng.float() < cfg.crownGlowChance) cyl('crown-glow', 'trimBrass', t.x, t.z, t.d * 0.89, t.top + 1.5, t.top + 1.8);
    if (rng.float() < cfg.beaconChance) {
      box('mast', 'coolTrimFar', [t.x - 0.3, t.top + 2.4, t.z - 0.3], [t.x + 0.3, t.top + 12, t.z + 0.3]);
      box('beacon', 'glowOrange', [t.x - 0.7, t.top + 12, t.z - 0.7], [t.x + 0.7, t.top + 13.4, t.z + 0.7]);
    }
  }

  // ── 高架管線（關卡外側的長直線，四邊輪流）與冷卻液艙 ──
  const first = rng.int(0, 3);
  for (let i = 0; i < cfg.pipes; i++) {
    const side = (first + i) % 4;
    const y = rng.range(cfg.pipeYMin, cfg.pipeYMax);
    const off = cfg.pipeDistance + rng.range(0, cfg.ringDepth * 0.2);
    const alongX = side % 2 === 0;
    const sign = side < 2 ? -1 : 1;
    const at = alongX ? cz + sign * (hz + off) : cx + sign * (hx + off);
    const c = alongX ? cx : cz;
    const a0 = c - cfg.pipeLength / 2;
    const a1 = c + cfg.pipeLength / 2;
    const beam = (prefix: string, mat: string, y0: number, y1: number, w: number): void => {
      if (alongX) box(prefix, mat, [a0, y0, at - w / 2], [a1, y1, at + w / 2]);
      else box(prefix, mat, [at - w / 2, y0, a0], [at + w / 2, y1, a1]);
    };
    beam('pipe', 'coolTrimFar', y - 2, y, 3);
    beam('pipe-glow', 'trimBrass', y - 1.1, y - 0.9, 3.1);
    for (let s = a0 + cfg.pylonSpacing / 2; s < a1; s += cfg.pylonSpacing) cyl('pylon', 'coolTrimFar', alongX ? s : at, alongX ? at : s, 2.6, cfg.baseY, y - 2);
    const flip = rng.chance(0.5);
    const p0 = flip ? a1 : a0;
    const p1 = flip ? a0 : a1;
    const ty = y + 1.4;
    out.trainLines.push({
      id: `bd-pod-${i}`,
      a: alongX ? [p0, ty, at] : [at, ty, p0],
      b: alongX ? [p1, ty, at] : [at, ty, p1],
      speed: cfg.podSpeed * rng.range(0.85, 1.15),
      cars: cfg.podCount,
      phase: rng.float(),
    });
  }

  // ── 全息標示：浮在最近的冷卻塔前，面向關卡 ──
  const near = towers.filter((t) => t.top > 35).sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz));
  for (let i = 0; i < Math.min(cfg.signs, near.length, COOLANT_SIGN_TEXT.length); i++) {
    const t = near[i]!;
    const [text, sub] = COOLANT_SIGN_TEXT[i]!;
    const dx = cx - t.x;
    const dz = cz - t.z;
    const y = Math.min(t.top - cfg.signHeight, rng.range(18, 34) + cfg.signHeight);
    const alongX = Math.abs(dx) > Math.abs(dz);
    const s = Math.sign(alongX ? dx : dz) || 1;
    const gap = t.d / 2 + 1;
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