// 遠景構圖的規格（M7-08）：主角（守序者巨像）在哪個方位、離多遠、多大，以及配角與群眾要遵守的淨空規則。純函式、不依賴 Three.js。
//
// 方位：0 = 北（−Z），順時針。heading 是「從觀看點看向主角」的方位；色調檔的太陽、巨星、碎晶環與裂紋一起加上它（LookController.heading）。
// - 任務地圖：入口 → Boss 競技場的方向，玩家朝神像走就是朝 Boss 走，走錯路時神像會在背後。
//   地圖裡有天穹廣場而且它的巨門方向與 Boss 方向差 snapDeg 以內時，改用巨門的方向，並把神像對準門的中線。
// - 沒有任務地圖（訓練場、錨點站、房間預覽）：正北偏東 20 度；同樣會對準天穹廣場的門。
// 大小：神像的視角大小沿用 M7-05 的決定（PLAZA_LANDMARK：140 m 處高 120 m、腳底高 40 m），離得越遠就等比例放大，上限 maxScale。
import type { Vec3Tuple } from '@/world/LevelData';
import type { TrainLine } from '@/world/rooms/RoomFormat';
import { PLAZA_LANDMARK } from '@/world/rooms/skyCity/plazaConfig';

export type WardenPose = 'ringbearer' | 'sleeper' | 'smith' | 'grower';

export interface VistaArea {
  /** 關卡的水平範圍（世界座標 x、z）。 */
  min: [number, number];
  max: [number, number];
}

export interface VistaSpec {
  biome: string;
  seed: number;
  /** 主角方位（度）。 */
  heading: number;
  area: VistaArea;
  /** 每間房的水平範圍（選填）：有給時遠景只避開房間，可以站進地圖外框的凹角；沒給就避開整個 area。 */
  rooms?: VistaArea[];
  /** 方位的起點（地面）：從這裡往 heading 走就是主角。 */
  focus: Vec3Tuple;
  /** 主角的大小與高度以站在哪裡看為準（地面；省略 = focus）。任務地圖是入口後第一個戰鬥區。 */
  eye?: Vec3Tuple;
  /** 主角多轉幾度（M7-13；180 = 背對關卡，錨點站的窗外）。 */
  turn?: number;
  /** 群眾的數量倍率與最高的頂端（世界 y）：窗外要空曠時用（M7-13）；省略 = 1、不限。 */
  crowd?: number;
  crowdTop?: number;
  /** 不放配角（錨點站的窗外只留主角、巨星與碎晶航跡；M7-13）。 */
  bare?: boolean;
  /** 對準了巨門（天穹廣場的構圖，大小與高度照 PLAZA_LANDMARK）。 */
  gate?: boolean;
  /** 遠景軌道與列車的路線（已避開主角；只有外觀，LevelData.trainLines 不動）。 */
  lines?: TrainLine[];
}

/** 每一區的主角：姿態與大小（m，在 PLAZA_LANDMARK.distance 處；越遠越大）、腳底高度、佔地半徑（占大小的比例）、膝蓋高度（比例）。 */
export interface VistaMainDef {
  pose: WardenPose;
  size: number;
  base: number;
  radius: number;
  knee: number;
}

export const VISTA_MAINS: Readonly<Record<string, VistaMainDef>> = {
  // 高度的比例依計畫：持環者 120、沉眠者 90、鍛者 100、育者 110；腳底依高度補到頂端差不多一樣高（約 160），肩膀才露得出房間的牆頂。
  skyCity: { pose: 'ringbearer', size: 120, base: 40, radius: 0.3, knee: 0.27 },
  coolantCore: { pose: 'sleeper', size: 90, base: 74, radius: 0.55, knee: 0.3 },
  forgeWorks: { pose: 'smith', size: 100, base: 76, radius: 0.45, knee: 0.24 },
  domeGarden: { pose: 'grower', size: 110, base: 52, radius: 0.36, knee: 0.27 },
};

export const VISTA_CONFIG = {
  enabled: true,
  /** 沒有任務地圖時的主角方位（度）。 */
  defaultHeading: 20,
  /** 巨門方向與 Boss 方向差幾度以內就對準巨門。 */
  snapDeg: 25,
  /** 主角的佔地邊緣至少離關卡範圍幾公尺；離觀看點至少幾公尺。 */
  clearance: 46,
  minDistance: 230,
  /** 整體大小倍率（1 = M7-05 的視角大小）與最大放大倍率（相對於 140 m 處）。 */
  sizeScale: 1,
  maxScale: 4,
  /** 任務地圖（沒有對準巨門時）腳底多墊高幾公尺（140 m 處）。 */
  missionLift: 44,
  /** 對準巨門時往右挪幾公尺（140 m 處）：讓出門上的斷拱，神像的臉才看得見（M7-05 的構圖）。 */
  gateShift: 14,
  /** 視角大小以觀看點往後退幾公尺的地方為準（廣場南端的階梯，M7-05 定案的取景位置）。 */
  viewBack: 24,
  /** 主角前方淨空的扇形（全角，度）：裡面的東西不高過主角的膝蓋。 */
  frontFan: 60,
  /** 配角、群眾的數量倍率。 */
  crowd: 1,
  /** 遠景的最遠距離（從關卡最遠的角落水平量，m）：要在遠裁切面 900 m 內；只有神像的頭頂可能超過，著色器把超過的深度夾在裁切面上，不會被切掉。 */
  reach: 850,
  /** 晶格外殼殘片的數量（0 = 不放）。 */
  shells: 4,
  /** 繞著主角飛的運輸船（≤ 10）。 */
  ships: 8,
  /** 主角的亮度與飽和度倍率（低於戰鬥區，不搶戲）。 */
  mainValue: 0.86,
  mainSaturation: 0.62,
  /** 眼縫與晶紋的發光（只在史詩天候亮起）。 */
  epicGlow: 1,
  /** 遠景動態的速度倍率。 */
  motion: 1,
};

const RAD = Math.PI / 180;
export const dirOf = (deg: number): [number, number] => [Math.sin(deg * RAD), -Math.cos(deg * RAD)];
export const azimuthOf = (dx: number, dz: number): number => ((Math.atan2(dx, -dz) / RAD) % 360 + 360) % 360;
/** 兩個方位的差（0–180）。 */
export const azimuthGap = (a: number, b: number): number => Math.abs(((((a - b) % 360) + 540) % 360) - 180);

/** 地圖裡的巨門（天穹廣場）：廣場中心與門的朝向。 */
export interface VistaGate {
  center: Vec3Tuple;
  azimuth: number;
}

export interface VistaHeading {
  heading: number;
  focus: Vec3Tuple;
  /** 有沒有對準巨門。 */
  snapped: boolean;
}

/** 主角方位：wanted = 入口看 Boss 的方位（或預設方位），focus = 入口。 */
export function vistaHeading(wanted: number, focus: Vec3Tuple, gates: readonly VistaGate[] = [], cfg = VISTA_CONFIG): VistaHeading {
  const base = ((wanted % 360) + 360) % 360;
  for (const g of gates) if (azimuthGap(g.azimuth, base) <= cfg.snapDeg) return { heading: ((g.azimuth % 360) + 360) % 360, focus: g.center, snapped: true };
  return { heading: base, focus, snapped: false };
}

export interface VistaMain extends VistaMainDef {
  /** 腳底中心。 */
  pos: Vec3Tuple;
  /** 實際高度（m）與相對於 140 m 處的放大倍率。 */
  height: number;
  scale: number;
  /** 佔地半徑（m）。 */
  foot: number;
  /** 膝蓋的高度（世界座標 y）。 */
  kneeY: number;
  /** 離觀看點多遠。 */
  distance: number;
  heading: number;
  /** 面向（DecorItem.rot 的 y，度）：正面朝觀看點。 */
  yaw: number;
}

/** 點到矩形的距離（在裡面是 0）。 */
export const rectDistance = (a: VistaArea, x: number, z: number): number => Math.hypot(Math.max(a.min[0] - x, 0, x - a.max[0]), Math.max(a.min[1] - z, 0, z - a.max[1]));

/** 點離關卡（房間）多遠。 */
export const levelDistance = (s: Pick<VistaSpec, 'area' | 'rooms'>, x: number, z: number): number => (s.rooms ? s.rooms.reduce((d, r) => Math.min(d, rectDistance(r, x, z)), Infinity) : rectDistance(s.area, x, z));

/** 從關卡最遠的角落到 (x, z)、半徑 r 的東西的最遠點有多遠。 */
export const farthest = (a: VistaArea, x: number, z: number, r: number): number => Math.hypot(Math.max(x - a.min[0], a.max[0] - x), Math.max(z - a.min[1], a.max[1] - z)) + r;

/** 主角站在哪：沿方位往外走，直到佔地離關卡範圍夠遠。 */
export function vistaMain(spec: Pick<VistaSpec, 'biome' | 'heading' | 'area' | 'rooms' | 'focus' | 'eye' | 'gate' | 'turn'>, cfg = VISTA_CONFIG): VistaMain | null {
  if (!cfg.enabled || !PLAZA_LANDMARK.enabled) return null;
  const def = VISTA_MAINS[spec.biome] ?? VISTA_MAINS.skyCity!;
  const [dx, dz] = dirOf(spec.heading);
  const [fx, , fz] = spec.focus;
  const eye = spec.eye ?? spec.focus;
  // PLAZA_LANDMARK 是使用者可調的視角大小；各區依自己的比例套用。
  const k = PLAZA_LANDMARK.size / 120;
  const lift = PLAZA_LANDMARK.base / 40;
  let distance = cfg.minDistance;
  let scale = 1;
  let foot = 0;
  const at = (d: number): [number, number] => {
    const side = spec.gate ? (cfg.gateShift * d) / PLAZA_LANDMARK.distance : 0;
    return [fx + dx * d - dz * side, fz + dz * d + dx * side];
  };
  for (; distance < 900; distance += 4) {
    scale = Math.min(cfg.maxScale, (Math.hypot(fx + dx * distance - eye[0], fz + dz * distance - eye[2]) + cfg.viewBack) / (PLAZA_LANDMARK.distance + cfg.viewBack)) * cfg.sizeScale;
    foot = def.size * k * scale * def.radius;
    if (levelDistance(spec, ...at(distance)) >= foot + cfg.clearance) break;
  }
  const height = def.size * k * scale;
  // 任務裡的房間有 18–24 m 的牆：腳底再墊高一點，頭與肩才露得出牆頂（對準巨門的廣場沒有這個問題，維持 M7-05 的構圖）。
  const y = eye[1] + def.base * lift * scale + (spec.eye && !spec.gate ? cfg.missionLift * scale : 0);
  return { ...def, pos: [at(distance)[0], y, at(distance)[1]], height, scale, foot, kneeY: y + def.knee * height, distance, heading: spec.heading, yaw: -spec.heading + (spec.turn ?? 0) };
}

/** (x, z) 半徑 r 的東西會不會進到主角前方的扇形（頂點在主角、朝向關卡）；behind 內的背後也算，輪廓後面要乾淨。 */
export function inFront(m: VistaMain, x: number, z: number, r: number, cfg = VISTA_CONFIG): boolean {
  const [hx, hz] = dirOf(m.heading);
  const dx = x - m.pos[0];
  const dz = z - m.pos[2];
  const d = Math.hypot(dx, dz);
  if (d <= m.foot + r) return true;
  const half = Math.asin(Math.min(1, r / d)) / RAD;
  // 從主角看向關卡的方向是 −heading。
  const off = Math.acos(Math.max(-1, Math.min(1, -(dx * hx + dz * hz) / d))) / RAD;
  return off < cfg.frontFan / 2 + half;
}

/** 從觀看點看過去離主角多少度（0–180）。 */
export function bearingOff(spec: Pick<VistaSpec, 'heading' | 'focus'>, x: number, z: number): number {
  return azimuthGap(azimuthOf(x - spec.focus[0], z - spec.focus[2]), spec.heading);
}

/** 讓軌道從主角前面經過：直線穿過主角的佔地時，往關卡這一側平移。 */
export function routeLines(lines: readonly TrainLine[], m: VistaMain | null, area: VistaArea): TrainLine[] {
  if (!m) return lines.map((l) => ({ ...l }));
  const keep = m.foot + 14;
  return lines.map((l) => {
    const axis = Math.abs(l.a[0] - l.b[0]) > Math.abs(l.a[2] - l.b[2]) ? 2 : 0;
    const at = l.a[axis];
    const lo = area.min[axis === 0 ? 0 : 1];
    const hi = area.max[axis === 0 ? 0 : 1];
    const c = m.pos[axis];
    if (Math.abs(at - c) >= keep) return { ...l };
    // 關卡這一側最靠外、又離主角夠遠的位置；擠不下時改走主角背後。
    const inner = at > (lo + hi) / 2 ? c - keep : c + keep;
    const room = at > (lo + hi) / 2 ? inner - hi : lo - inner;
    const to = room >= 24 ? inner : at > (lo + hi) / 2 ? c + keep : c - keep;
    const move = (p: Vec3Tuple): Vec3Tuple => (axis === 0 ? [to, p[1], p[2]] : [p[0], p[1], to]);
    return { ...l, a: move(l.a), b: move(l.b) };
  });
}
