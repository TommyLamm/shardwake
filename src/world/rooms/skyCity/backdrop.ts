// 晴空市區的遠景（M4-03）：模組（或 M4-04 拼好的整張地圖）外圍的高樓群、玻璃天橋、懸浮軌道與巨型全息招牌。
// - 純資料：產生無碰撞、不進導航網格的 LevelData 基本體與看板（LevelBuilder 依材質合併：遠景高樓一個 draw call，
//   結構與發光條併進關卡本身的同材質網格），以及列車路線（BiomeSystem 以 InstancedMesh 播放）。
// - 遠景高樓與結構用不投射陰影的材質（cityFacadeFar／cityTrimFar），貼圖與模組內的立面、結構共用（同一個圖樣規格）。
// - 數值在 SKY_CITY_BACKDROP（調參面板「房間模組/遠景」），同一個種子永遠產生同一片天際線。
import { Rng } from '@/core/Rng';
import type { DecorItem, LevelLabel, LevelPrimitive, Vec3Tuple } from '@/world/LevelData';
import type { TrainLine } from '@/world/rooms/RoomFormat';
import { landmarkDecor, landmarkPlace, type LandmarkArea } from '@/world/rooms/skyCity/landmark';

export interface SkyCityBackdropConfig {
  enabled: boolean;
  seed: number;
  /** 高樓數量、離關卡邊界的最近與最遠距離（m）。 */
  towers: number;
  ringGap: number;
  ringDepth: number;
  /** 高樓寬度（m）與頂端高度範圍（m，關卡地面 = 0），底部高度（雲層以下，霧會蓋住）。 */
  widthMin: number;
  widthMax: number;
  heightMin: number;
  heightMax: number;
  baseY: number;
  /** 退縮的上段、頂冠發光條、航空警示燈的機率（0–1）。 */
  setbackChance: number;
  crownGlowChance: number;
  beaconChance: number;
  /** 遠景玻璃天橋的數量。 */
  skybridges: number;
  /** 懸浮軌道：條數、高度範圍（m）、離邊界距離（m）、支柱間距（m）。 */
  rails: number;
  railYMin: number;
  railYMax: number;
  railDistance: number;
  railLength: number;
  pylonSpacing: number;
  /** 列車：速度（m/s）、車廂數。 */
  trainSpeed: number;
  trainCars: number;
  /** 巨型全息招牌的數量與文字高度（m）。 */
  signs: number;
  signHeight: number;
}


export const SKY_CITY_BACKDROP: SkyCityBackdropConfig = {
  enabled: true,
  seed: 0x5c1c17,
  towers: 72,
  ringGap: 34,
  ringDepth: 300,
  widthMin: 16,
  widthMax: 42,
  heightMin: 30,
  heightMax: 175,
  baseY: -140,
  setbackChance: 0.45,
  crownGlowChance: 0.6,
  beaconChance: 0.35,
  skybridges: 6,
  rails: 3,
  railYMin: 26,
  railYMax: 58,
  railDistance: 70,
  railLength: 760,
  pylonSpacing: 76,
  trainSpeed: 38,
  trainCars: 6,
  signs: 0,
  signHeight: 7,
};

/** 遠景招牌的文字（原創：中文或自創的字樣，不使用現實品牌）。 */
export const SKY_CITY_SIGN_TEXT: readonly (readonly [string, string?])[] = [
  ['晴空市區', '第三街區'],
  ['碎晶航運', 'SHARDWAKE CARGO'],
  ['LUMA·RA', '航運・碎晶港'],
  ['QELVO 水務', '每一滴都乾淨'],
  ['晴空電台', 'FM 88.6'],
  ['第七環線', 'RING LINE 7'],
  ['天穹大道', '→ 中央車站'],
  ['VEYRA', '義體診所・24 小時'],
  ['晴空市集', '週末夜市'],
  ['ORREN 製藥', '修復凝膠'],
];

export const SKY_CITY_SIGN_COLORS: readonly number[] = [0x9ff4ff, 0xffb070, 0xe8f2ff, 0xff9cf4];

export interface BackdropResult {
  primitives: LevelPrimitive[];
  labels: LevelLabel[];
  trainLines: TrainLine[];
  /** 遠景巨像與列柱大道（M7-05 臨時版，M7-08 取代）。 */
  decor: DecorItem[];
  /** 統計：高樓、天橋、軌道數。 */
  stats: { towers: number; skybridges: number; rails: number; signs: number };
}

const FAR = { noCollide: true, noNav: true } as const;

interface Tower {
  x: number;
  z: number;
  w: number;
  d: number;
  top: number;
}

/**
 * 產生遠景。area = 關卡（模組或拼好的地圖）的水平範圍（local 座標，地面 y = 0）。
 * 高樓擺在範圍外 ringGap–ringGap + ringDepth 的環帶上（矩形環：沿四邊外推），互不重疊。
 */
export function skyCityBackdrop(area: LandmarkArea, cfg: SkyCityBackdropConfig = SKY_CITY_BACKDROP): BackdropResult {
  const out: BackdropResult = { primitives: [], labels: [], trainLines: [], decor: [], stats: { towers: 0, skybridges: 0, rails: 0, signs: 0 } };
  if (!cfg.enabled) return out;
  const rng = new Rng(cfg.seed);
  const P = out.primitives;
  let n = 0;
  const id = (p: string): string => `bd-${p}-${n++}`;
  // 巨像前後的視線要淨空：落在走廊裡的高樓不畫（亂數照常消耗，列車路線與其他高樓不變）。
  let hidden = false;
  const box = (prefix: string, material: string, min: Vec3Tuple, max: Vec3Tuple): void => {
    if (hidden) return;
    P.push({
      id: id(prefix),
      type: 'box',
      material,
      pos: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
      size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
      flags: FAR,
    });
  };
  const cx = (area.min[0] + area.max[0]) / 2;
  const cz = (area.min[1] + area.max[1]) / 2;
  const hx = (area.max[0] - area.min[0]) / 2;
  const hz = (area.max[1] - area.min[1]) / 2;

  // ── 高樓 ──
  const towers: Tower[] = [];
  const overlaps = (t: Tower): boolean => towers.some((o) => Math.abs(o.x - t.x) < (o.w + t.w) / 2 + 6 && Math.abs(o.z - t.z) < (o.d + t.d) / 2 + 6);
  let tries = 0;
  while (towers.length < cfg.towers && tries < cfg.towers * 30) {
    tries++;
    const ang = rng.range(0, Math.PI * 2);
    const dist = cfg.ringGap + Math.pow(rng.float(), 0.8) * cfg.ringDepth;
    // 方向上的單位向量，外推到矩形邊界外 dist。
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    const edge = Math.min(hx / Math.max(1e-6, Math.abs(dx)), hz / Math.max(1e-6, Math.abs(dz)));
    const r = edge + dist;
    const w = rng.range(cfg.widthMin, cfg.widthMax);
    const d = rng.range(cfg.widthMin, cfg.widthMax);
    // 越遠越高（天際線），近處偏矮讓視線越過。
    const far = Math.min(1, dist / cfg.ringDepth);
    const top = cfg.heightMin + (cfg.heightMax - cfg.heightMin) * Math.min(1, rng.float() * 0.75 + far * 0.45);
    const t: Tower = { x: cx + dx * r, z: cz + dz * r, w, d, top };
    // 高樓整棟都在環帶外。
    if (Math.abs(t.x - cx) - w / 2 < hx + cfg.ringGap * 0.6 && Math.abs(t.z - cz) - d / 2 < hz + cfg.ringGap * 0.6) continue;
    if (overlaps(t)) continue;
    towers.push(t);
  }
  const site = landmarkPlace(area);
  const inView = (t: Tower): boolean => site !== null && t.z < area.min[1] && Math.abs(t.x - site.x) < t.w / 2 + site.clear;
  for (const t of towers) {
    hidden = inView(t);
    const x0 = t.x - t.w / 2;
    const x1 = t.x + t.w / 2;
    const z0 = t.z - t.d / 2;
    const z1 = t.z + t.d / 2;
    let top = t.top;
    let ix0 = x0;
    let ix1 = x1;
    let iz0 = z0;
    let iz1 = z1;
    if (rng.float() < cfg.setbackChance && t.top > 60) {
      // 下段到 65–80%，上段退縮。
      const split = t.top * rng.range(0.62, 0.8);
      box('tower', 'cityFacadeFar', [x0, cfg.baseY, z0], [x1, split, z1]);
      box('ledge', 'cityTrimFar', [x0 - 0.6, split, z0 - 0.6], [x1 + 0.6, split + 1.2, z1 + 0.6]);
      const inset = Math.min(t.w, t.d) * rng.range(0.14, 0.24);
      ix0 = x0 + inset;
      ix1 = x1 - inset;
      iz0 = z0 + inset;
      iz1 = z1 - inset;
      box('tower', 'cityFacadeFar', [ix0, split + 1.2, iz0], [ix1, top, iz1]);
    } else {
      box('tower', 'cityFacadeFar', [x0, cfg.baseY, z0], [x1, top, z1]);
    }
    // 頂冠：結構板 + 發光邊（白天也看得到的青色細線）。
    box('crown', 'cityTrimFar', [ix0 - 0.5, top, iz0 - 0.5], [ix1 + 0.5, top + 2.2, iz1 + 0.5]);
    if (rng.float() < cfg.crownGlowChance) box('crown-glow', 'trimBrass', [ix0 - 0.55, top + 1.5, iz0 - 0.55], [ix1 + 0.55, top + 1.8, iz1 + 0.55]);
    if (rng.float() < cfg.beaconChance) {
      const mx = (ix0 + ix1) / 2;
      const mz = (iz0 + iz1) / 2;
      box('mast', 'cityTrimFar', [mx - 0.3, top + 2.2, mz - 0.3], [mx + 0.3, top + 14, mz + 0.3]);
      box('beacon', 'glowOrange', [mx - 0.7, top + 14, mz - 0.7], [mx + 0.7, top + 15.4, mz + 0.7]);
    }
    top += 2.2;
    t.top = top;
  }
  hidden = false;
  out.stats.towers = towers.length;

  // ── 遠景玻璃天橋：相鄰的兩棟高樓之間（同一高度，玻璃 + 結構樑 + 底部發光條）──
  const pairs: [Tower, Tower][] = [];
  for (let i = 0; i < towers.length; i++) {
    for (let j = i + 1; j < towers.length; j++) {
      const a = towers[i]!;
      const b = towers[j]!;
      const gap = Math.hypot(a.x - b.x, a.z - b.z) - (Math.max(a.w, a.d) + Math.max(b.w, b.d)) / 2;
      if (gap > 6 && gap < 44 && Math.min(a.top, b.top) > 50) pairs.push([a, b]);
    }
  }
  for (let i = 0; i < cfg.skybridges && pairs.length > 0; i++) {
    const [a, b] = pairs.splice(rng.int(0, pairs.length - 1), 1)[0]!;
    const y = Math.min(a.top, b.top) * rng.range(0.35, 0.7);
    hidden = inView(a) || inView(b);
    const alongX = Math.abs(a.x - b.x) >= Math.abs(a.z - b.z);
    if (alongX) {
      const [l, r] = a.x < b.x ? [a, b] : [b, a];
      const z = (l.z + r.z) / 2;
      const xa = l.x + l.w / 2;
      const xb = r.x - r.w / 2;
      if (xb - xa < 4 || Math.abs(l.z - r.z) > (l.d + r.d) / 2 - 8) continue;
      box('bridge', 'cityGlass', [xa, y, z - 2.6], [xb, y + 3.6, z + 2.6]);
      box('bridge-deck', 'cityTrimFar', [xa, y - 0.8, z - 3], [xb, y, z + 3]);
      box('bridge-glow', 'trimBrass', [xa, y - 0.9, z - 3.05], [xb, y - 0.7, z - 2.95]);
    } else {
      const [l, r] = a.z < b.z ? [a, b] : [b, a];
      const x = (l.x + r.x) / 2;
      const za = l.z + l.d / 2;
      const zb = r.z - r.d / 2;
      if (zb - za < 4 || Math.abs(l.x - r.x) > (l.w + r.w) / 2 - 8) continue;
      box('bridge', 'cityGlass', [x - 2.6, y, za], [x + 2.6, y + 3.6, zb]);
      box('bridge-deck', 'cityTrimFar', [x - 3, y - 0.8, za], [x + 3, y, zb]);
      box('bridge-glow', 'trimBrass', [x - 3.05, y - 0.9, za], [x - 2.95, y - 0.7, zb]);
    }
    out.stats.skybridges++;
  }
  hidden = false;

  // ── 懸浮軌道：關卡外側的長直線（四邊輪流），支柱落到雲層下；列車在軌道上方 ──
  const sides = ['N', 'E', 'S', 'W'] as const;
  for (let i = 0; i < cfg.rails; i++) {
    const side = sides[(i + rng.int(0, 3)) % 4]!;
    const y = rng.range(cfg.railYMin, cfg.railYMax);
    const off = cfg.railDistance + rng.range(0, cfg.ringDepth * 0.25);
    const half = cfg.railLength / 2;
    const along = side === 'N' || side === 'S' ? 'x' : 'z';
    const at = side === 'N' ? cz - hz - off : side === 'S' ? cz + hz + off : side === 'W' ? cx - hx - off : cx + hx + off;
    const c = along === 'x' ? cx : cz;
    const a0 = c - half;
    const a1 = c + half;
    const beam = (prefix: string, mat: string, y0: number, y1: number, w: number): void => {
      if (along === 'x') box(prefix, mat, [a0, y0, at - w / 2], [a1, y1, at + w / 2]);
      else box(prefix, mat, [at - w / 2, y0, a0], [at + w / 2, y1, a1]);
    };
    beam('rail', 'cityTrimFar', y - 1.6, y, 3.4);
    beam('rail-glow', 'trimBrass', y - 1.75, y - 1.55, 3.5);
    for (let s = a0 + cfg.pylonSpacing / 2; s < a1; s += cfg.pylonSpacing) {
      if (along === 'x') box('pylon', 'cityTrimFar', [s - 1.2, cfg.baseY, at - 1.2], [s + 1.2, y - 1.6, at + 1.2]);
      else box('pylon', 'cityTrimFar', [at - 1.2, cfg.baseY, s - 1.2], [at + 1.2, y - 1.6, s + 1.2]);
    }
    const ty = y + 1.4;
    const dirSign = rng.float() < 0.5 ? 1 : -1;
    const pa: Vec3Tuple = along === 'x' ? [dirSign > 0 ? a0 : a1, ty, at] : [at, ty, dirSign > 0 ? a0 : a1];
    const pb: Vec3Tuple = along === 'x' ? [dirSign > 0 ? a1 : a0, ty, at] : [at, ty, dirSign > 0 ? a1 : a0];
    out.trainLines.push({ id: `bd-train-${i}`, a: pa, b: pb, speed: cfg.trainSpeed * rng.range(0.85, 1.15), cars: cfg.trainCars, phase: rng.float() });
    out.stats.rails++;
  }

  // ── 巨型全息招牌：離關卡最近的高樓，貼在朝向關卡的那一面 ──
  out.decor.push(...landmarkDecor(area));
  const near = [...towers].filter((t) => t.top > 45 && !inView(t)).sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz));
  const pool = [...SKY_CITY_SIGN_TEXT];
  for (let i = 0; i < cfg.signs && i < near.length && pool.length > 0; i++) {
    const t = near[i]!;
    const [text, sub] = pool.splice(rng.int(0, pool.length - 1), 1)[0]!;
    const dx = cx - t.x;
    const dz = cz - t.z;
    const y = Math.min(t.top - cfg.signHeight * 1.5, rng.range(18, 40) + cfg.signHeight);
    let pos: Vec3Tuple;
    let yaw: number;
    if (Math.abs(dx) * t.d > Math.abs(dz) * t.w) {
      // 東或西面。
      const sx = dx > 0 ? 1 : -1;
      pos = [t.x + sx * (t.w / 2 + 0.6), y, t.z];
      yaw = sx > 0 ? 90 : -90;
    } else {
      const sz = dz > 0 ? 1 : -1;
      pos = [t.x, y, t.z + sz * (t.d / 2 + 0.6)];
      yaw = sz > 0 ? 0 : 180;
    }
    const label: LevelLabel = { text, pos, yaw, height: cfg.signHeight * rng.range(0.8, 1.2), color: SKY_CITY_SIGN_COLORS[i % SKY_CITY_SIGN_COLORS.length]! };
    if (sub) label.sub = sub;
    out.labels.push(label);
    out.stats.signs++;
  }
  return out;
}
