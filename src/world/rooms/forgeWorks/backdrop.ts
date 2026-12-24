// 熔爐工區外圍的高架軌道與料斗車（M5-04；M7-08 起遠景的外觀由 world/vista 取代，這裡只剩路線）。
// 路線寫進 LevelData.trainLines，屬於任務資料：同一個種子不能改變，所以「排位置」的部分照原來的順序消耗亂數（不再產生任何東西）。
import { Rng } from '@/core/Rng';
import type { Vec3Tuple } from '@/world/LevelData';
import type { TrainLine } from '@/world/rooms/RoomFormat';
import type { VistaArea } from '@/world/vista/spec';

export interface ForgeBackdropConfig {
  enabled: boolean;
  seed: number;
  /** 排位置用（改了會連帶改變路線）：兩種建築的數量、環帶（m）。 */
  furnaces: number;
  halls: number;
  ringGap: number;
  ringDepth: number;
  /** 高架軌道：條數、高度範圍、離邊界距離、長度（m）與料斗車。 */
  tracks: number;
  trackYMin: number;
  trackYMax: number;
  trackDistance: number;
  trackLength: number;
  carSpeed: number;
  carCount: number;
}

export const FORGE_BACKDROP: ForgeBackdropConfig = {
  enabled: true,
  seed: 0xf0c6e,
  furnaces: 20,
  halls: 26,
  ringGap: 40,
  ringDepth: 270,
  tracks: 3,
  trackYMin: 20,
  trackYMax: 46,
  trackDistance: 62,
  trackLength: 700,
  carSpeed: 16,
  carCount: 6,
};

export function forgeBackdrop(area: VistaArea, cfg: ForgeBackdropConfig = FORGE_BACKDROP): TrainLine[] {
  const out: TrainLine[] = [];
  if (!cfg.enabled) return out;
  const rng = new Rng(cfg.seed);
  const cx = (area.min[0] + area.max[0]) / 2;
  const cz = (area.min[1] + area.max[1]) / 2;
  const hx = (area.max[0] - area.min[0]) / 2;
  const hz = (area.max[1] - area.min[1]) / 2;
  // 消耗亂數（見檔頭）。
  const placed: { x: number; z: number; r: number }[] = [];
  const place = (r: number): boolean => {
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
      placed.push({ x, z, r });
      return true;
    }
    return false;
  };
  for (let i = 0; i < cfg.furnaces; i++) if (place(rng.range(18, 34) / 2)) for (let k = 0; k < 4; k++) rng.float();
  for (let i = 0; i < cfg.halls; i++) {
    const w = rng.range(22, 34);
    const l = rng.range(36, 64);
    rng.chance(0.5);
    if (place(Math.hypot(w, l) / 2)) rng.float();
  }

  const first = rng.int(0, 3);
  for (let i = 0; i < cfg.tracks; i++) {
    const side = (first + i) % 4;
    const y = rng.range(cfg.trackYMin, cfg.trackYMax);
    const off = cfg.trackDistance + rng.range(0, cfg.ringDepth * 0.2);
    const alongX = side % 2 === 0;
    const sign = side < 2 ? -1 : 1;
    const at = alongX ? cz + sign * (hz + off) : cx + sign * (hx + off);
    const c = alongX ? cx : cz;
    const half = cfg.trackLength / 2;
    const ty = y + 1.3;
    const [p0, p1] = rng.chance(0.5) ? [c + half, c - half] : [c - half, c + half];
    const end = (p: number): Vec3Tuple => (alongX ? [p, ty, at] : [at, ty, p]);
    out.push({ id: `bd-hopper-${i}`, a: end(p0), b: end(p1), speed: cfg.carSpeed * rng.range(0.85, 1.15), cars: cfg.carCount, phase: rng.float() });
  }
  return out;
}
