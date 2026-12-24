// 晴空市區外圍的懸浮軌道（M4-03；M7-08 起高樓、天橋與招牌由 world/vista 取代，這裡只剩列車的路線）。
// - 路線寫進 LevelData.trainLines（BiomeSystem 以 InstancedMesh 播放列車、放列車聲），屬於任務資料，同一個種子不能改變。
// - 所以下面「排位置」的部分仍然照原來的順序消耗亂數：它不再產生任何東西，只為了讓路線和既有的種子一致。
//   軌道與支柱的外觀由 world/vista 依同一份路線畫（避開主角之後的 VistaSpec.lines）。
import { Rng } from '@/core/Rng';
import type { Vec3Tuple } from '@/world/LevelData';
import type { TrainLine } from '@/world/rooms/RoomFormat';
import type { VistaArea } from '@/world/vista/spec';

export interface SkyCityBackdropConfig {
  enabled: boolean;
  seed: number;
  /** 排位置用（改了會連帶改變路線）：數量、環帶、寬度、高度、退縮的機率、天橋數。 */
  towers: number;
  ringGap: number;
  ringDepth: number;
  widthMin: number;
  widthMax: number;
  heightMin: number;
  heightMax: number;
  setbackChance: number;
  skybridges: number;
  /** 懸浮軌道：條數、高度範圍（m）、離邊界距離（m）、長度（m）。 */
  rails: number;
  railYMin: number;
  railYMax: number;
  railDistance: number;
  railLength: number;
  /** 列車：速度（m/s）、車廂數。 */
  trainSpeed: number;
  trainCars: number;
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
  setbackChance: 0.45,
  skybridges: 6,
  rails: 3,
  railYMin: 26,
  railYMax: 58,
  railDistance: 70,
  railLength: 760,
  trainSpeed: 38,
  trainCars: 6,
};

interface Slot {
  x: number;
  z: number;
  w: number;
  d: number;
  top: number;
}

/** 照原來的順序消耗亂數（見檔頭）。 */
function burn(rng: Rng, area: VistaArea, cfg: SkyCityBackdropConfig): void {
  const cx = (area.min[0] + area.max[0]) / 2;
  const cz = (area.min[1] + area.max[1]) / 2;
  const hx = (area.max[0] - area.min[0]) / 2;
  const hz = (area.max[1] - area.min[1]) / 2;
  const slots: Slot[] = [];
  for (let tries = 0; slots.length < cfg.towers && tries < cfg.towers * 30; tries++) {
    const ang = rng.range(0, Math.PI * 2);
    const dist = cfg.ringGap + Math.pow(rng.float(), 0.8) * cfg.ringDepth;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    const r = Math.min(hx / Math.max(1e-6, Math.abs(dx)), hz / Math.max(1e-6, Math.abs(dz))) + dist;
    const w = rng.range(cfg.widthMin, cfg.widthMax);
    const d = rng.range(cfg.widthMin, cfg.widthMax);
    const far = Math.min(1, dist / cfg.ringDepth);
    const top = cfg.heightMin + (cfg.heightMax - cfg.heightMin) * Math.min(1, rng.float() * 0.75 + far * 0.45);
    const t: Slot = { x: cx + dx * r, z: cz + dz * r, w, d, top };
    if (Math.abs(t.x - cx) - w / 2 < hx + cfg.ringGap * 0.6 && Math.abs(t.z - cz) - d / 2 < hz + cfg.ringGap * 0.6) continue;
    if (slots.some((o) => Math.abs(o.x - t.x) < (o.w + t.w) / 2 + 6 && Math.abs(o.z - t.z) < (o.d + t.d) / 2 + 6)) continue;
    slots.push(t);
  }
  for (const t of slots) {
    if (rng.float() < cfg.setbackChance && t.top > 60) {
      rng.float();
      rng.float();
    }
    rng.float();
    rng.float();
    t.top += 2.2;
  }
  let pairs = 0;
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const a = slots[i]!;
      const b = slots[j]!;
      const gap = Math.hypot(a.x - b.x, a.z - b.z) - (Math.max(a.w, a.d) + Math.max(b.w, b.d)) / 2;
      if (gap > 6 && gap < 44 && Math.min(a.top, b.top) > 50) pairs++;
    }
  }
  for (let i = 0; i < cfg.skybridges && pairs > 0; i++, pairs--) {
    rng.int(0, pairs - 1);
    rng.float();
  }
}

/** 關卡外側的長直線（四邊輪流）。area = 關卡的水平範圍。 */
export function skyCityBackdrop(area: VistaArea, cfg: SkyCityBackdropConfig = SKY_CITY_BACKDROP): TrainLine[] {
  const out: TrainLine[] = [];
  if (!cfg.enabled) return out;
  const rng = new Rng(cfg.seed);
  burn(rng, area, cfg);
  const cx = (area.min[0] + area.max[0]) / 2;
  const cz = (area.min[1] + area.max[1]) / 2;
  const hx = (area.max[0] - area.min[0]) / 2;
  const hz = (area.max[1] - area.min[1]) / 2;
  const sides = ['N', 'E', 'S', 'W'] as const;
  for (let i = 0; i < cfg.rails; i++) {
    const side = sides[(i + rng.int(0, 3)) % 4]!;
    const y = rng.range(cfg.railYMin, cfg.railYMax);
    const off = cfg.railDistance + rng.range(0, cfg.ringDepth * 0.25);
    const half = cfg.railLength / 2;
    const alongX = side === 'N' || side === 'S';
    const at = side === 'N' ? cz - hz - off : side === 'S' ? cz + hz + off : side === 'W' ? cx - hx - off : cx + hx + off;
    const c = alongX ? cx : cz;
    const ty = y + 1.4;
    const [p0, p1] = rng.float() < 0.5 ? [c - half, c + half] : [c + half, c - half];
    const end = (p: number): Vec3Tuple => (alongX ? [p, ty, at] : [at, ty, p]);
    out.push({ id: `bd-train-${i}`, a: end(p0), b: end(p1), speed: cfg.trainSpeed * rng.range(0.85, 1.15), cars: cfg.trainCars, phase: rng.float() });
  }
  return out;
}
