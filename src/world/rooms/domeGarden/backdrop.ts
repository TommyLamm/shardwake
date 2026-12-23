// 穹頂花園的遠景（M5-04c）：外圍一圈玻璃穹頂溫室（白色底座、緯線骨架、裡面的樹丘）、連接它們的高架接駁軌與全息標示。
// 純資料，全部無碰撞、不進導航網格；同一個種子永遠產生同一片遠景。數值在調參面板「穹頂花園/遠景」。
import { Rng } from '@/core/Rng';
import type { LevelLabel, LevelPrimitive, Vec3Tuple } from '@/world/LevelData';
import type { TrainLine } from '@/world/rooms/RoomFormat';
import { crown, hemisphere, type PlantMesh } from '@/world/rooms/domeGarden/plants';

export interface GardenBackdropConfig {
  enabled: boolean;
  seed: number;
  /** 穹頂數量、離關卡邊界的最近距離與環帶深度（m）。 */
  domes: number;
  ringGap: number;
  ringDepth: number;
  radiusMin: number;
  radiusMax: number;
  /** 底座頂面的高度範圍與底部高度（m）。 */
  deckMin: number;
  deckMax: number;
  baseY: number;
  /** 裡面有樹丘的比例。 */
  grovesChance: number;
  rails: number;
  railYMin: number;
  railYMax: number;
  railDistance: number;
  railLength: number;
  pylonSpacing: number;
  tramSpeed: number;
  tramCars: number;
  signs: number;
  signHeight: number;
}

export const GARDEN_BACKDROP: GardenBackdropConfig = {
  enabled: true,
  seed: 0x9a2de4,
  domes: 26,
  ringGap: 42,
  ringDepth: 260,
  radiusMin: 14,
  radiusMax: 42,
  deckMin: -20,
  deckMax: 26,
  baseY: -140,
  grovesChance: 0.85,
  rails: 2,
  railYMin: 18,
  railYMax: 40,
  railDistance: 60,
  railLength: 640,
  pylonSpacing: 80,
  tramSpeed: 18,
  tramCars: 4,
  signs: 5,
  signHeight: 6,
};

export const GARDEN_SIGN_TEXT: readonly (readonly [string, string?])[] = [
  ['穹頂花園', '生態保存區'],
  ['第二溫室', '熱帶林'],
  ['第三溫室', '高山草原'],
  ['種子計畫', '保存 412,000 種'],
  ['授粉機群', '運轉中'],
];

const SIGN_COLORS: readonly number[] = [0x9ff4ff, 0xe8f2ff, 0xffb070];
const FAR = { noCollide: true, noNav: true } as const;

export function gardenBackdrop(area: { min: [number, number]; max: [number, number] }, cfg: GardenBackdropConfig = GARDEN_BACKDROP): { primitives: LevelPrimitive[]; labels: LevelLabel[]; trainLines: TrainLine[] } {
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
  const cyl = (prefix: string, material: string, x: number, z: number, d: number, y0: number, y1: number, segments = 32): void => {
    out.primitives.push({ id: `bd-${prefix}-${n++}`, type: 'cylinder', material, pos: [x, (y0 + y1) / 2, z], size: [d, y1 - y0, d], segments, flags: FAR });
  };
  const mesh = (prefix: string, material: string, m: PlantMesh): void => {
    out.primitives.push({ id: `bd-${prefix}-${n++}`, type: 'trimesh', material, pos: [0, 0, 0], vertices: m.vertices, indices: m.indices, ...(m.normals ? { normals: m.normals } : {}), flags: FAR });
  };
  const cx = (area.min[0] + area.max[0]) / 2;
  const cz = (area.min[1] + area.max[1]) / 2;
  const hx = (area.max[0] - area.min[0]) / 2;
  const hz = (area.max[1] - area.min[1]) / 2;

  // ── 穹頂溫室 ──
  const domes: { x: number; z: number; r: number; deck: number }[] = [];
  for (let tries = 0; domes.length < cfg.domes && tries < cfg.domes * 40; tries++) {
    const ang = rng.range(0, Math.PI * 2);
    const far = rng.float();
    const dist = cfg.ringGap + far * cfg.ringDepth;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    const r = rng.range(cfg.radiusMin, cfg.radiusMax);
    const away = Math.min(hx / Math.max(1e-6, Math.abs(dx)), hz / Math.max(1e-6, Math.abs(dz))) + dist + r;
    const deck = cfg.deckMin + (cfg.deckMax - cfg.deckMin) * Math.min(1, rng.float() * 0.6 + far * 0.4);
    const x = cx + dx * away;
    const z = cz + dz * away;
    if (Math.abs(x - cx) - r < hx + cfg.ringGap * 0.6 && Math.abs(z - cz) - r < hz + cfg.ringGap * 0.6) continue;
    if (domes.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + r + 8)) continue;
    domes.push({ x, z, r, deck });
  }
  for (const d of domes) {
    // 收窄的支柱、寬的底座、發光腰線。
    cyl('stem', 'gardenWallFar', d.x, d.z, d.r * 1.1, cfg.baseY, d.deck - 6);
    cyl('deck', 'gardenWallFar', d.x, d.z, d.r * 2 + 3, d.deck - 6, d.deck);
    cyl('deck-glow', 'trimBrass', d.x, d.z, d.r * 2 + 3.2, d.deck - 1.4, d.deck - 1);
    // 玻璃穹頂與緯線骨架（三圈）。
    mesh('dome', 'gardenGlass', hemisphere(d.x, d.deck, d.z, d.r, 20, 6, false, 0.8));
    for (const e of [0.28, 0.56, 0.82]) {
      const a = (e * Math.PI) / 2;
      cyl('rib', 'gardenTrimFar', d.x, d.z, Math.cos(a) * d.r * 2 + 0.8, d.deck + Math.sin(a) * d.r * 0.8 - 0.35, d.deck + Math.sin(a) * d.r * 0.8 + 0.35, 24);
    }
    cyl('finial', 'gardenTrimFar', d.x, d.z, 1.6, d.deck + d.r * 0.8 - 0.5, d.deck + d.r * 0.8 + 5, 12);
    if (rng.float() < cfg.grovesChance) mesh('grove', rng.float() < 0.6 ? 'gardenLeaf' : 'gardenLeafLight', crown(d.x, d.deck + d.r * 0.12, d.z, d.r * 0.82, d.r * 0.7, rng, 6));
  }

  // ── 高架接駁軌 ──
  const first = rng.int(0, 3);
  for (let i = 0; i < cfg.rails; i++) {
    const side = (first + i) % 4;
    const y = rng.range(cfg.railYMin, cfg.railYMax);
    const off = cfg.railDistance + rng.range(0, cfg.ringDepth * 0.2);
    const alongX = side % 2 === 0;
    const sign = side < 2 ? -1 : 1;
    const at = alongX ? cz + sign * (hz + off) : cx + sign * (hx + off);
    const c = alongX ? cx : cz;
    const a0 = c - cfg.railLength / 2;
    const a1 = c + cfg.railLength / 2;
    const beam = (prefix: string, mat: string, y0: number, y1: number, w: number): void => {
      if (alongX) box(prefix, mat, [a0, y0, at - w / 2], [a1, y1, at + w / 2]);
      else box(prefix, mat, [at - w / 2, y0, a0], [at + w / 2, y1, a1]);
    };
    beam('rail', 'gardenTrimFar', y - 1.4, y, 2);
    beam('rail-glow', 'trimBrass', y - 0.8, y - 0.65, 2.1);
    for (let s = a0 + cfg.pylonSpacing / 2; s < a1; s += cfg.pylonSpacing) cyl('pylon', 'gardenTrimFar', alongX ? s : at, alongX ? at : s, 2.2, cfg.baseY, y - 1.4, 12);
    const flip = rng.chance(0.5);
    const p0 = flip ? a1 : a0;
    const p1 = flip ? a0 : a1;
    const ty = y + 1.4;
    out.trainLines.push({
      id: `bd-tram-${i}`,
      a: alongX ? [p0, ty, at] : [at, ty, p0],
      b: alongX ? [p1, ty, at] : [at, ty, p1],
      speed: cfg.tramSpeed * rng.range(0.85, 1.15),
      cars: cfg.tramCars,
      phase: rng.float(),
    });
  }

  // ── 全息標示：浮在最近的穹頂前，面向關卡 ──
  const near = domes.slice().sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz));
  for (let i = 0; i < Math.min(cfg.signs, near.length, GARDEN_SIGN_TEXT.length); i++) {
    const d = near[i]!;
    const [text, sub] = GARDEN_SIGN_TEXT[i]!;
    const dx = cx - d.x;
    const dz = cz - d.z;
    const y = d.deck + d.r * 0.5 + cfg.signHeight;
    const alongX = Math.abs(dx) > Math.abs(dz);
    const s = Math.sign(alongX ? dx : dz) || 1;
    const gap = d.r + 3;
    const label: LevelLabel = {
      text,
      pos: alongX ? [d.x + s * gap, y, d.z] : [d.x, y, d.z + s * gap],
      yaw: alongX ? (s > 0 ? 90 : -90) : s > 0 ? 0 : 180,
      height: cfg.signHeight * rng.range(0.8, 1.2),
      color: SIGN_COLORS[i % SIGN_COLORS.length]!,
    };
    if (sub) label.sub = sub;
    out.labels.push(label);
  }
  return out;
}
