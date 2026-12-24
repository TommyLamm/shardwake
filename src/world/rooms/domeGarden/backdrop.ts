// 穹頂花園外圍的高架接駁軌（M5-04c；M7-08 起遠景的外觀由 world/vista 取代，這裡只剩路線）。
// 路線寫進 LevelData.trainLines，屬於任務資料：同一個種子不能改變，所以「排位置」的部分照原來的順序消耗亂數（不再產生任何東西）。
import { Rng } from '@/core/Rng';
import type { Vec3Tuple } from '@/world/LevelData';
import { crown } from '@/world/rooms/domeGarden/plants';
import type { TrainLine } from '@/world/rooms/RoomFormat';
import type { VistaArea } from '@/world/vista/spec';

export interface GardenBackdropConfig {
  enabled: boolean;
  seed: number;
  /** 排位置用（改了會連帶改變路線）：數量、環帶與半徑（m）、有樹丘的比例。 */
  domes: number;
  ringGap: number;
  ringDepth: number;
  radiusMin: number;
  radiusMax: number;
  grovesChance: number;
  /** 接駁軌：條數、高度範圍、離邊界距離、長度（m）。 */
  rails: number;
  railYMin: number;
  railYMax: number;
  railDistance: number;
  railLength: number;
  tramSpeed: number;
  tramCars: number;
}

export const GARDEN_BACKDROP: GardenBackdropConfig = {
  enabled: true,
  seed: 0x9a2de4,
  domes: 26,
  ringGap: 42,
  ringDepth: 260,
  radiusMin: 14,
  radiusMax: 42,
  grovesChance: 0.85,
  rails: 2,
  railYMin: 18,
  railYMax: 40,
  railDistance: 60,
  railLength: 640,
  tramSpeed: 18,
  tramCars: 4,
};

export function gardenBackdrop(area: VistaArea, cfg: GardenBackdropConfig = GARDEN_BACKDROP): TrainLine[] {
  const out: TrainLine[] = [];
  if (!cfg.enabled) return out;
  const rng = new Rng(cfg.seed);
  const cx = (area.min[0] + area.max[0]) / 2;
  const cz = (area.min[1] + area.max[1]) / 2;
  const hx = (area.max[0] - area.min[0]) / 2;
  const hz = (area.max[1] - area.min[1]) / 2;
  // 消耗亂數（見檔頭）；樹丘用掉的數量由樹冠的葉片數決定，所以照樣呼叫 crown()。
  const slots: { x: number; z: number; r: number }[] = [];
  for (let tries = 0; slots.length < cfg.domes && tries < cfg.domes * 40; tries++) {
    const ang = rng.range(0, Math.PI * 2);
    const dist = cfg.ringGap + rng.float() * cfg.ringDepth;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    const r = rng.range(cfg.radiusMin, cfg.radiusMax);
    const away = Math.min(hx / Math.max(1e-6, Math.abs(dx)), hz / Math.max(1e-6, Math.abs(dz))) + dist + r;
    rng.float();
    const x = cx + dx * away;
    const z = cz + dz * away;
    if (Math.abs(x - cx) - r < hx + cfg.ringGap * 0.6 && Math.abs(z - cz) - r < hz + cfg.ringGap * 0.6) continue;
    if (slots.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + r + 8)) continue;
    slots.push({ x, z, r });
  }
  for (const s of slots) {
    if (rng.float() >= cfg.grovesChance) continue;
    rng.float();
    crown(0, 0, 0, s.r * 0.82, s.r * 0.7, rng, 6);
  }

  const first = rng.int(0, 3);
  for (let i = 0; i < cfg.rails; i++) {
    const side = (first + i) % 4;
    const y = rng.range(cfg.railYMin, cfg.railYMax);
    const off = cfg.railDistance + rng.range(0, cfg.ringDepth * 0.2);
    const alongX = side % 2 === 0;
    const sign = side < 2 ? -1 : 1;
    const at = alongX ? cz + sign * (hz + off) : cx + sign * (hx + off);
    const c = alongX ? cx : cz;
    const half = cfg.railLength / 2;
    const ty = y + 1.4;
    const [p0, p1] = rng.chance(0.5) ? [c + half, c - half] : [c - half, c + half];
    const end = (p: number): Vec3Tuple => (alongX ? [p, ty, at] : [at, ty, p]);
    out.push({ id: `bd-tram-${i}`, a: end(p0), b: end(p1), speed: cfg.tramSpeed * rng.range(0.85, 1.15), cars: cfg.tramCars, phase: rng.float() });
  }
  return out;
}
