// 場地機關的預警（M7-19）：各機關系統的週期與判定值 → 威脅。只讀，由機關系統的 telegraph() 呼叫（EnemyManager.telegraphHooks）。
//   會傷人：訊號紅、斷續的邊（不是衝著你來）。噴口 = 箭道或圓、液壓機 = 由邊緣往內填滿的方框、孢子霧與熔融、坑緣 = 常駐的邊線
//   不傷人：互動色的細線與箭頭，沒有尖齒。彈射藤蔓 = 雙環加方向、移動平台 = 往哪裡走，停靠前 1 秒換成象牙白
import { MOVER_TURN, moverHeading } from '@/fx/threat/movers';
import { STANDING, jetLane, jetRadius, pressBox, pressImpact, type Body } from '@/fx/threat/footprints';
import type { ThreatSink, ThreatSystem } from '@/fx/threat/ThreatSystem';
import type { MoltenZone } from '@/hazards/forgeMarkers';
import type { PressConfig, PressRuntime } from '@/hazards/ForgeHazards';
import type { SporeCloud, VineMarker } from '@/hazards/gardenHazards';
import type { Mover } from '@/hazards/MoverSystem';
import type { VentMarker } from '@/hazards/roomHazards';
import type { VentConfig, VentState } from '@/hazards/VentSystem';
import type { Vec3Like } from '@/physics/Physics';

const _p: Vec3Like = { x: 0, y: 0, z: 0 };
const _q: Vec3Like = { x: 0, y: 0, z: 0 };
const ENV = { environment: true } as const;
const ventOptions = { active: 0, element: 'cryo' as const, environment: true };

/** 液氮噴口：warn = 這一輪的預警時間（s）。噴發中邊框一直亮著（斷續），噴流本體是冰霧。 */
export function drawVent(tg: Pick<ThreatSink, 'ground' | 'charge' | 'add' | 'floor'>, m: Readonly<VentMarker>, s: Readonly<VentState>, cfg: Readonly<VentConfig>, warn: number, body: Body): void {
  const elapsed = s.stage === 'warn' ? s.progress * warn : warn + s.progress * cfg.active;
  _p.x = m.pos[0];
  _p.y = m.pos[1];
  _p.z = m.pos[2];
  if (m.dir[1] > 0.5) {
    ventOptions.active = cfg.active;
    tg.ground(_p, jetRadius(m, body), elapsed, warn, ventOptions);
  } else {
    const t = tg.add(elapsed, warn, cfg.active);
    _q.x = m.pos[0] + m.dir[0] * m.length * 0.5;
    _q.y = m.pos[1];
    _q.z = m.pos[2] + m.dir[2] * m.length * 0.5;
    jetLane(t.draw, m, tg.floor(_q, m.pos[1] - 1.1), body);
    t.draw.element = 'cryo';
    t.draw.dashed = true;
    t.offscreen = true;
  }
  if (s.stage === 'warn') tg.charge(_p, s.progress);
}

/** 液壓機：填滿 = 壓板碰到站著的人的頭；之後到上升為止都會壓到人，邊框留著。 */
export function drawPress(tg: Pick<ThreatSink, 'add'>, r: Readonly<PressRuntime>, cfg: Readonly<PressConfig>, warn: number, floorGap: number): void {
  const s = r.state;
  const lead = warn + pressImpact(r.marker, cfg, floorGap, STANDING);
  const elapsed = s.stage === 'warn' ? s.progress * warn : s.stage === 'slam' ? warn + s.progress * cfg.slam : warn + cfg.slam + s.progress * cfg.hold;
  const t = tg.add(elapsed, lead, warn + cfg.slam + cfg.hold - lead);
  pressBox(t.draw, r.marker, STANDING);
  t.draw.dashed = true;
  t.offscreen = true;
}

/** 孢子霧：常駐的斷續邊線；站在裡面累積時加亮，腳邊的小圈填滿 = 開始受傷。 */
export function drawSpore(tg: ThreatSystem, c: Readonly<SporeCloud>, inside: boolean): void {
  tg.border(c.pos[0], c.pos[1], c.pos[2], c.radius, inside ? 1.8 : 1);
}
export function drawExposure(tg: Pick<ThreatSink, 'ground'>, feet: Readonly<Vec3Like>, exposure: number, fill: number): void {
  tg.ground(feet, 0.75, exposure * fill, fill, ENV);
}

// ── 常駐的邊線（熔融、墜落區）────────────────────────────

/** 一段邊：中心、半長、朝向（局部 +z = 安全的那一側）。 */
export interface HazardEdge {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly half: number;
  readonly yaw: number;
}

const inZone = (z: MoltenZone, x: number, y: number, zz: number): boolean => Math.abs(y - z.pos[1]) < 0.2 && Math.abs(x - z.pos[0]) <= z.size[0] / 2 + 0.01 && Math.abs(zz - z.pos[2]) <= z.size[2] / 2 + 0.01;

/** 矩形的四邊；和別的熔融相連的邊不畫（那裡不是安全與危險的交界）。 */
export function moltenEdges(zones: readonly MoltenZone[]): HazardEdge[] {
  const out: HazardEdge[] = [];
  for (const z of zones)
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const x = z.pos[0] + (nx * z.size[0]) / 2;
      const zz = z.pos[2] + (nz * z.size[2]) / 2;
      if (zones.some((o) => o !== z && inZone(o, x + nx * 0.1, z.pos[1], zz + nz * 0.1))) continue;
      out.push({ x, y: z.pos[1], z: zz, half: (nx !== 0 ? z.size[2] : z.size[0]) / 2, yaw: Math.atan2(nx, nz) });
    }
  return out;
}

/** 墜落區：主地板的四邊（危險在外側）；bridge = 有橋的那一段留空。 */
export function pitEdges(floor: Readonly<{ pos: readonly number[]; size: readonly number[] }>, bridge: Readonly<{ pos: readonly number[]; size: readonly number[] }> | null): HazardEdge[] {
  const y = floor.pos[1]! + floor.size[1]! / 2;
  const out: HazardEdge[] = [];
  for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const x = floor.pos[0]! + (nx * floor.size[0]!) / 2;
    const z = floor.pos[2]! + (nz * floor.size[2]!) / 2;
    const alongX = nz !== 0;
    const c = alongX ? x : z;
    const half = (alongX ? floor.size[0]! : floor.size[2]!) / 2;
    const cuts: [number, number][] = [[c - half, c + half]];
    if (bridge) {
      const [bc, bh, bo, boh] = alongX ? [bridge.pos[0]!, bridge.size[0]! / 2, bridge.pos[2]!, bridge.size[2]! / 2] : [bridge.pos[2]!, bridge.size[2]! / 2, bridge.pos[0]!, bridge.size[0]! / 2];
      if (Math.abs((alongX ? z : x) - bo) <= boh + 0.2 && Math.abs(bc - c) < half) cuts.splice(0, 1, [c - half, bc - bh], [bc + bh, c + half]);
    }
    for (const [a, b] of cuts) if (b - a > 0.2) out.push({ x: alongX ? (a + b) / 2 : x, y, z: alongX ? z : (a + b) / 2, half: (b - a) / 2, yaw: Math.atan2(-nx, -nz) });
  }
  return out;
}

/** 畫附近的邊線：最近點在 range 內才畫，靠近 nearBoost 公尺內加亮。 */
export function drawEdges(tg: ThreatSystem, list: readonly HazardEdge[], feet: Readonly<Vec3Like>, boost: number, range = tg.style.hazardRange): void {
  for (const e of list) {
    const c = Math.cos(e.yaw);
    const s = Math.sin(e.yaw);
    const dx = feet.x - e.x;
    const dz = feet.z - e.z;
    const along = Math.abs(dx * c - dz * s) - e.half;
    const d = Math.hypot(Math.max(0, along), dx * s + dz * c, feet.y - e.y);
    if (d > range) continue;
    tg.edge(e.x, e.y, e.z, e.half, e.yaw, Math.min(2.2, 1 + boost + (d < tg.style.nearBoost ? 1 - d / tg.style.nearBoost : 0)));
  }
}

// ── 不傷人的機關 ─────────────────────────────────────────

/** 彈射藤蔓：互動色的雙環，加上往彈道方向走的箭頭。 */
export function drawVine(tg: ThreatSystem, v: Readonly<VineMarker>): void {
  tg.border(v.pos[0], v.pos[1], v.pos[2], v.radius, 1, 'interact');
  tg.border(v.pos[0], v.pos[1], v.pos[2], v.radius * 0.72, 1, 'interact');
  const dx = v.target[0] - v.pos[0];
  const dz = v.target[2] - v.pos[2];
  const l = Math.max(1e-3, Math.hypot(dx, dz));
  _p.x = v.pos[0];
  _p.y = v.pos[1] + 0.5;
  _p.z = v.pos[2];
  _q.x = _p.x + (dx / l) * 2.2;
  _q.y = _p.y + 1.6;
  _q.z = _p.z + (dz / l) * 2.2;
  tg.beam(_p, _q, 0.2, 'link').role = 'interact';
}

/** 移動平台：前緣的箭頭指向移動的方向；停靠前 1 秒換成象牙白（準備停）。 */
export function drawMover(tg: ThreatSystem, m: Readonly<Mover>, clock: number, alpha: number): void {
  const h = moverHeading(m.marker, clock);
  const [ax, ay, az] = h.back ? m.marker.to : m.marker.from;
  const [bx, by, bz] = h.back ? m.marker.from : m.marker.to;
  const l = Math.max(1e-3, Math.hypot(bx - ax, by - ay, bz - az));
  const ux = (bx - ax) / l;
  const uy = (by - ay) / l;
  const uz = (bz - az) / l;
  const x = m.previous.x + (m.current.x - m.previous.x) * alpha;
  const y = m.previous.y + (m.current.y - m.previous.y) * alpha - m.marker.size[1] - 0.25;
  const z = m.previous.z + (m.current.z - m.previous.z) * alpha;
  const reach = Math.max(1, Math.abs(ux) * m.marker.size[0] * 0.5 + Math.abs(uz) * m.marker.size[2] * 0.5);
  _p.x = x - ux * reach * 0.6;
  _p.y = y - uy * 0.6;
  _p.z = z - uz * reach * 0.6;
  _q.x = x + ux * (reach + 1);
  _q.y = y + uy * (reach + 1);
  _q.z = z + uz * (reach + 1);
  tg.beam(_p, _q, 0.24, 'link').role = h.left < MOVER_TURN ? 'aegis' : 'interact';
}
