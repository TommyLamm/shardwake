// 冷卻核心外圍的高架管線與冷卻液艙（M5-04；M7-08 起遠景的外觀由 world/vista 取代，這裡只剩路線）。
// 路線寫進 LevelData.trainLines，屬於任務資料：同一個種子不能改變，所以「排位置」的部分照原來的順序消耗亂數（不再產生任何東西）。
import { Rng } from '@/core/Rng';
import type { Vec3Tuple } from '@/world/LevelData';
import type { TrainLine } from '@/world/rooms/RoomFormat';
import type { VistaArea } from '@/world/vista/spec';

export interface CoolantBackdropConfig {
  enabled: boolean;
  seed: number;
  /** 排位置用（改了會連帶改變路線）：數量、環帶（m）、直徑與高度範圍、頂端裝飾的機率。 */
  towers: number;
  ringGap: number;
  ringDepth: number;
  diameterMin: number;
  diameterMax: number;
  /** 管線：條數、高度範圍、離邊界距離、長度（m）。 */
  pipes: number;
  pipeYMin: number;
  pipeYMax: number;
  pipeDistance: number;
  pipeLength: number;
  podSpeed: number;
  podCount: number;
}

export const COOLANT_BACKDROP: CoolantBackdropConfig = {
  enabled: true,
  seed: 0xc001c0,
  towers: 46,
  ringGap: 38,
  ringDepth: 280,
  diameterMin: 18,
  diameterMax: 46,
  pipes: 3,
  pipeYMin: 22,
  pipeYMax: 50,
  pipeDistance: 64,
  pipeLength: 700,
  podSpeed: 20,
  podCount: 5,
};

export function coolantBackdrop(area: VistaArea, cfg: CoolantBackdropConfig = COOLANT_BACKDROP): TrainLine[] {
  const out: TrainLine[] = [];
  if (!cfg.enabled) return out;
  const rng = new Rng(cfg.seed);
  const cx = (area.min[0] + area.max[0]) / 2;
  const cz = (area.min[1] + area.max[1]) / 2;
  const hx = (area.max[0] - area.min[0]) / 2;
  const hz = (area.max[1] - area.min[1]) / 2;
  // 消耗亂數（見檔頭）。
  const slots: { x: number; z: number; d: number }[] = [];
  for (let tries = 0; slots.length < cfg.towers && tries < cfg.towers * 30; tries++) {
    const ang = rng.range(0, Math.PI * 2);
    const dist = cfg.ringGap + rng.float() * cfg.ringDepth;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    const d = rng.range(cfg.diameterMin, cfg.diameterMax);
    const r = Math.min(hx / Math.max(1e-6, Math.abs(dx)), hz / Math.max(1e-6, Math.abs(dz))) + dist + d / 2;
    rng.float();
    const x = cx + dx * r;
    const z = cz + dz * r;
    if (Math.abs(x - cx) - d / 2 < hx + cfg.ringGap * 0.6 && Math.abs(z - cz) - d / 2 < hz + cfg.ringGap * 0.6) continue;
    if (slots.some((o) => Math.hypot(o.x - x, o.z - z) < (o.d + d) / 2 + 6)) continue;
    slots.push({ x, z, d });
  }
  for (let i = 0; i < slots.length * 3; i++) rng.float();

  const first = rng.int(0, 3);
  for (let i = 0; i < cfg.pipes; i++) {
    const side = (first + i) % 4;
    const y = rng.range(cfg.pipeYMin, cfg.pipeYMax);
    const off = cfg.pipeDistance + rng.range(0, cfg.ringDepth * 0.2);
    const alongX = side % 2 === 0;
    const sign = side < 2 ? -1 : 1;
    const at = alongX ? cz + sign * (hz + off) : cx + sign * (hx + off);
    const c = alongX ? cx : cz;
    const half = cfg.pipeLength / 2;
    const ty = y + 1.4;
    const [p0, p1] = rng.chance(0.5) ? [c + half, c - half] : [c - half, c + half];
    const end = (p: number): Vec3Tuple => (alongX ? [p, ty, at] : [at, ty, p]);
    out.push({ id: `bd-pod-${i}`, a: end(p0), b: end(p1), speed: cfg.podSpeed * rng.range(0.85, 1.15), cars: cfg.podCount, phase: rng.float() });
  }
  return out;
}
