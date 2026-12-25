// 各種關卡的遠景規格（M7-08）：任務地圖、房間預覽、其他關卡（訓練場、錨點站）。純函式。
import { hashSeed } from '@/core/Rng';
import type { Box, MissionLayout } from '@/missions/generator/layout';
import type { DecorItem, LevelData, Vec3Tuple } from '@/world/LevelData';
import type { RoomModule, TrainLine } from '@/world/rooms/RoomFormat';
import { VISTA_CONFIG, azimuthOf, routeLines, vistaHeading, vistaMain, type VistaArea, type VistaGate, type VistaSpec } from '@/world/vista/spec';

/** 有巨門（正北）的主角房間：門的方向會對準神像。其他生態區的主角房間把模組 id 的開頭加進來即可（冷卻核心與熔爐工區只有入口大廳：觀景台北面立著自己的像，再對準神像會疊在一起）。 */
export const VISTA_GATE_ROOMS: readonly string[] = ['city-plaza', 'city-entry', 'city-overlook', 'cool-entry', 'forge-entry', 'dome-entry'];

const floorCenter = (b: Box): Vec3Tuple => [(b.min[0] + b.max[0]) / 2, b.min[1], (b.min[2] + b.max[2]) / 2];

function finish(spec: VistaSpec, lines: readonly TrainLine[]): VistaSpec {
  return lines.length > 0 ? { ...spec, lines: routeLines(lines, vistaMain(spec), spec.area) } : spec;
}

/** 入口看 Boss 競技場的方位（度）。 */
export function bossHeading(layout: Pick<MissionLayout, 'rooms' | 'bossReserve' | 'mainPath'>): number {
  const a = floorCenter(layout.rooms[layout.mainPath[0] ?? 0]!.bounds);
  const b = floorCenter(layout.bossReserve);
  return azimuthOf(b[0] - a[0], b[2] - a[2]);
}

/** 任務地圖：主角在入口 → Boss 競技場的方向；有巨門而且方向接近時對準巨門。 */
export function missionVista(layout: MissionLayout, biome: string, lines: readonly TrainLine[]): VistaSpec {
  const entry = floorCenter(layout.rooms[layout.mainPath[0] ?? 0]!.bounds);
  const gates: VistaGate[] = layout.rooms.filter((r) => VISTA_GATE_ROOMS.some((id) => r.moduleId.startsWith(id))).map((r) => ({ center: floorCenter(r.bounds), azimuth: (360 - r.transform.quarter * 90) % 360 }));
  const { heading, focus, snapped } = vistaHeading(bossHeading(layout), entry, gates);
  const flat = (b: Box): VistaArea => ({ min: [b.min[0], b.min[2]], max: [b.max[0], b.max[2]] });
  const first = layout.mainPath.map((i) => layout.rooms[i]!).find((r) => r.role === 'combat');
  const eye = snapped || !first ? focus : floorCenter(first.bounds);
  return finish({ biome, seed: layout.seed, heading, area: flat(layout.bounds), rooms: [...layout.rooms.map((r) => flat(r.bounds)), flat(layout.bossReserve)], focus, eye, ...(snapped ? { gate: true } : {}) }, lines);
}

/** 房間預覽：預設方位（有巨門的房間對準門）。 */
export function roomVista(module: Pick<RoomModule, 'id' | 'size' | 'biome'>, lines: readonly TrainLine[]): VistaSpec {
  const gates: VistaGate[] = VISTA_GATE_ROOMS.some((id) => module.id.startsWith(id)) ? [{ center: [0, 0, 0], azimuth: 0 }] : [];
  const { heading, focus, snapped } = vistaHeading(VISTA_CONFIG.defaultHeading, [0, 0, 0], gates);
  const [hx, hz] = [module.size[0] / 2, module.size[2] / 2];
  return finish({ biome: module.biome ?? 'skyCity', seed: hashSeed(`vista:${module.id}`), heading, area: { min: [-hx, -hz], max: [hx, hz] }, focus, ...(snapped ? { gate: true } : {}) }, lines);
}

/** 關卡的遠景規格：有寫的照寫，沒寫的（訓練場、錨點站）以碰撞範圍與出生點高度組一份。null = 不要遠景。 */
export function levelVista(data: LevelData | null): VistaSpec | null {
  if (!data || data.vista === null) return null;
  if (data.vista) return data.vista;
  const area: VistaArea = { min: [Infinity, Infinity], max: [-Infinity, -Infinity] };
  for (const p of data.primitives) {
    if (p.flags?.noCollide || !p.size) continue;
    const r = p.rot?.[1] ? Math.hypot(p.size[0], p.size[2]) / 2 : 0;
    for (const [i, k] of [[0, 0], [1, 2]] as const) {
      area.min[i] = Math.min(area.min[i], p.pos[k] - (r || p.size[k] / 2));
      area.max[i] = Math.max(area.max[i], p.pos[k] + (r || p.size[k] / 2));
    }
  }
  if (!Number.isFinite(area.min[0])) return null;
  const focus: Vec3Tuple = [(area.min[0] + area.max[0]) / 2, data.spawnPoints[0]?.pos[1] ?? 0, (area.min[1] + area.max[1]) / 2];
  return { biome: data.biome ?? 'skyCity', seed: hashSeed(`vista:${data.id}`), heading: VISTA_CONFIG.defaultHeading, area, focus };
}

/** 放進 LevelData.decor 的主角（標記 far）：LandmarkLife 與之後的系統靠它找到神像。 */
export function mainDecor(spec: VistaSpec): DecorItem[] {
  const m = vistaMain(spec);
  return m ? [{ kind: 'colossus', params: { pose: m.pose, size: m.height, human: false }, pos: m.pos, rot: [0, m.yaw, 0], seed: 7, theme: spec.biome, far: true }] : [];
}
