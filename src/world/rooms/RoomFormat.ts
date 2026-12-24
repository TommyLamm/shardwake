// 房間模組格式（M4-03）：擴充 M1-04 的 LevelData，給 M4-04 的任務地圖生成器拼接、M5-04 的新生態區沿用。
//
// 座標（模組自己的 local 空間，單位公尺，y 向上，-Z 為北）：
//   模組邊界 = x ∈ [-size.x/2, size.x/2]、y ∈ [0, size.y]、z ∈ [-size.z/2, size.z/2]；所有幾何、標記與看板都在邊界內。
//   邊界頂面是隱形的「天頂」碰撞體（不畫、不進導航網格），玩家不會從模組上方離開到隔壁模組的空間。
// 連接點（connectors）：開在邊界的四個側面上的門洞。
//   pos = 門洞底邊的中心（在邊界面上，y = 門口地面高度）；dir = 朝外的方向（N = -Z、E = +X、S = +Z、W = -X）；
//   width／height = 門洞尺寸，必須等於某一種連接點規格（ROOM_KIT_CONFIG.connectors）；規格相同的兩個連接點才能相接。
//   兩個模組相接時：連接點位置重合、方向相反（alignTransform），兩邊的門洞與門口地面完全對齊、沒有縫隙（validateRoomModule 檢查
//   每個門洞內淨空、門口地面延伸到邊界面、邊界面除了門洞以外都被牆封住）。
// 旋轉只允許 90° 的倍數（yaw，正值向左轉，與 LevelData 相同）；平移任意。
// 標記（給生成器驗證與內容填入）：enemySpawns（遭遇戰生成點，依群組；可帶地面高度）、coverPoints（掩體後的站位）、
//   lootSpots（寶箱、補給、需要抓鉤或跑牆才到得了的隱藏點）、grappleAnchors（抓鉤點）、wallRunSurfaces（可跑牆的牆面）、
//   floorLevels（可走的樓層高度）、encounterBudget（M3-03 的威脅值預算）。
// 純資料與純函式（幾何包圍盒用 LevelBuilder 的世界幾何計算），可無頭測試。
import type { LevelMaterialId } from '@/world/MaterialDefs';
import type { SpawnArea, SpawnAreaPoint } from '@/encounters/spawnPoints';
import { primitiveWorldGeometry } from '@/world/LevelBuilder';
import {
  validateLevelData,
  type Checkpoint,
  type DecorItem,
  type KillVolume,
  type LevelData,
  type LevelLabel,
  type LevelPrimitive,
  type LightGap,
  type NavLink,
  type SpawnPoint,
  type Vec3Tuple,
  type Zone,
} from '@/world/LevelData';
import type { MaterialTable } from '@/world/MaterialDefs';
import { validateRoomHazards, type IceZone, type VentMarker } from '@/hazards/roomHazards';
import { validateForgeHazards, type BeltZone, type MoltenZone, type PressMarker } from '@/hazards/forgeMarkers';
import { validateGardenHazards, type MoverMarker, type SporeCloud, type VineMarker } from '@/hazards/gardenHazards';

// ── 型別 ───────────────────────────────────────────────

export type ConnectorDir = 'N' | 'E' | 'S' | 'W';
export const CONNECTOR_DIRS: readonly ConnectorDir[] = ['N', 'E', 'S', 'W'];

/** 模組類型（M4-04 依類型挑模組：入口、走廊、小型／大型戰鬥、垂直井、寶物房、Boss 前廳）。 */
export type RoomKind = 'entry' | 'corridor' | 'smallCombat' | 'largeCombat' | 'shaft' | 'loot' | 'antechamber';
export const ROOM_KINDS: readonly RoomKind[] = ['entry', 'corridor', 'smallCombat', 'largeCombat', 'shaft', 'loot', 'antechamber'];

/** 標籤（計畫的 combat／corridor／loot／vertical／boss，加上入口 entry）。 */
export type RoomTag = 'entry' | 'combat' | 'corridor' | 'loot' | 'vertical' | 'boss';
export const ROOM_TAGS: readonly RoomTag[] = ['entry', 'combat', 'corridor', 'loot', 'vertical', 'boss'];

export interface ConnectorSpec {
  width: number;
  height: number;
}

export interface RoomConnector {
  id: string;
  /** 連接點規格 id（ROOM_KIT_CONFIG.connectors 的 key）。 */
  spec: string;
  /** 門洞底邊的中心（local，在邊界面上）。 */
  pos: Vec3Tuple;
  dir: ConnectorDir;
  width: number;
  height: number;
}

export interface EnemySpawnMarker {
  /** 群組名稱（遭遇戰資料以群組指定生成位置；M3-03 的 north／east／west／south／center 等）。 */
  group: string;
  /** 地面點（腳底）。飛行敵人在此點上方 flyHeight 生成。 */
  pos: Vec3Tuple;
}

export interface CoverPoint {
  /** 掩體後的站位（腳底）。 */
  pos: Vec3Tuple;
  /** 掩體朝向（度，0 = 掩體在站位的 -Z 側；與 LevelData yaw 相同）。 */
  yaw: number;
}

export type LootSpotKind = 'chest' | 'cache' | 'secret';

export interface LootSpot {
  id: string;
  pos: Vec3Tuple;
  /** chest = 寶箱位置；cache = 小型補給；secret = 需要抓鉤或跑牆才到得了的隱藏點（M4-04 放較好的獎勵）。 */
  kind: LootSpotKind;
  /** 到達需要的移動技（給生成器與除錯顯示；secret 至少要有一項）。 */
  access?: readonly ('grapple' | 'wallrun' | 'jump')[];
}

export interface GrappleAnchor {
  id: string;
  /** 抓鉤點中心。 */
  pos: Vec3Tuple;
}

export interface WallRunSurface {
  id: string;
  /** 牆面上可跑的一段（底邊的兩端，牆面內側）。 */
  a: Vec3Tuple;
  b: Vec3Tuple;
  /** 可跑區段的高度（m）。 */
  height: number;
}

/** 懸浮軌道上往返的列車（裝飾，M4-03 的生態區動態物件；無碰撞）。 */
export interface TrainLine {
  id: string;
  a: Vec3Tuple;
  b: Vec3Tuple;
  /** 速度（m/s）、車廂數、相位偏移（0–1）。 */
  speed: number;
  cars: number;
  phase: number;
}

export interface RoomModule extends LevelData {
  /** 生態區（例如 'skyCity'）。 */
  biome: string;
  kind: RoomKind;
  /** 模組邊界 [x, y, z]（見檔頭）。 */
  size: Vec3Tuple;
  connectors: readonly RoomConnector[];
  tags: readonly RoomTag[];
  enemySpawns: readonly EnemySpawnMarker[];
  coverPoints: readonly CoverPoint[];
  lootSpots: readonly LootSpot[];
  grappleAnchors: readonly GrappleAnchor[];
  wallRunSurfaces: readonly WallRunSurface[];
  /** 可走的樓層高度（m，由低到高）。 */
  floorLevels: readonly number[];
  /** 遭遇戰預算（M3-03 的威脅值；0 = 不放遭遇戰）。 */
  encounterBudget: number;
  /** 飛行敵人生成高度（離生成點地面 m）。 */
  flyHeight: readonly [number, number];
  trainLines?: readonly TrainLine[];
  /** 結冰地面與液氮噴口（M5-04a；世界座標由 placeHazards 變換）。 */
  iceZones?: readonly IceZone[];
  vents?: readonly VentMarker[];
  /** 熔融地面、輸送帶與液壓機（M5-04b）。 */
  moltenZones?: readonly MoltenZone[];
  belts?: readonly BeltZone[];
  presses?: readonly PressMarker[];
  /** 彈射藤蔓、孢子霧、移動平台（M5-04c）。 */
  vines?: readonly VineMarker[];
  sporeClouds?: readonly SporeCloud[];
  movers?: readonly MoverMarker[];
}

// ── 設定（調參面板「房間模組/規格」可調；改了之後重新產生模組）──────────────

export interface RoomKitConfig {
  /** 模組尺寸（x、z）與連接點水平位置的格點（m）。 */
  gridUnit: number;
  /** 連接點高度的級距（m；M4-04 限制高度變化時以此為單位）。 */
  heightStep: number;
  /** 邊界牆厚（m；牆在邊界內側，兩個模組相接時門洞深 2 × 牆厚）。 */
  wallThickness: number;
  /** 連接點規格：door = 一般門洞（走廊、小型房間）、gate = 大型門洞（大型戰鬥、Boss 前廳）。 */
  connectors: Record<string, ConnectorSpec>;
  /** 門口內側必須有地板的深度（m）。 */
  thresholdDepth: number;
  /** 幾何比較的容差（m）。 */
  tolerance: number;
  /** 每個模組至少的高低差（m；支援二段跳、跑牆、抓鉤的高低差）。 */
  minHeightDelta: number;
  /** 垂直井（vertical 標籤）至少的高低差（m）。 */
  verticalMinDelta: number;
  /** 戰鬥模組至少的生成點數、群組數、掩體站位數。 */
  minCombatSpawns: number;
  minCombatGroups: number;
  minCombatCover: number;
  /** 寶物房至少的寶物點數（含至少一個隱藏點）。 */
  minLootSpots: number;
  /** 預覽：封住未使用的連接點（M4-04 的封牆模組也用 connectorSeal）。 */
  previewSeals: boolean;
  /** 預覽與任務地圖：killVolume 在最低樓層下方幾公尺。 */
  killDepth: number;
}

export const ROOM_KIT_CONFIG: RoomKitConfig = {
  gridUnit: 2,
  heightStep: 3,
  wallThickness: 1,
  connectors: {
    door: { width: 6, height: 6 },
    gate: { width: 10, height: 8 },
  },
  thresholdDepth: 1.5,
  tolerance: 0.02,
  minHeightDelta: 2,
  verticalMinDelta: 9,
  minCombatSpawns: 6,
  minCombatGroups: 2,
  minCombatCover: 4,
  minLootSpots: 3,
  previewSeals: true,
  killDepth: 24,
};

// ── 方向與變換 ─────────────────────────────────────────

/** 方向的單位向量（x, z）。 */
export function dirVector(d: ConnectorDir): readonly [number, number] {
  switch (d) {
    case 'N':
      return [0, -1];
    case 'S':
      return [0, 1];
    case 'E':
      return [1, 0];
    case 'W':
      return [-1, 0];
  }
}

export function oppositeDir(d: ConnectorDir): ConnectorDir {
  return d === 'N' ? 'S' : d === 'S' ? 'N' : d === 'E' ? 'W' : 'E';
}

/** 方向的 yaw（度；N = 0、W = 90、S = 180、E = -90，與 LevelData yaw 相同：0 面向 -Z，正值向左）。 */
export function dirYaw(d: ConnectorDir): number {
  return d === 'N' ? 0 : d === 'W' ? 90 : d === 'S' ? 180 : -90;
}

/** 方向轉 quarter 個 90°（正值向左：N → W → S → E）。 */
export function rotateDir(d: ConnectorDir, quarter: number): ConnectorDir {
  const order: ConnectorDir[] = ['N', 'W', 'S', 'E'];
  const i = order.indexOf(d);
  return order[(((i + quarter) % 4) + 4) % 4]!;
}

/** 模組的擺放：先繞 y 轉 quarter × 90°（正值向左），再平移 pos。 */
export interface RoomTransform {
  pos: Vec3Tuple;
  quarter: number;
}

export const IDENTITY_TRANSFORM: RoomTransform = { pos: [0, 0, 0], quarter: 0 };

/** local 點 → 世界（只有 90° 倍數的旋轉，結果精確）。 */
export function transformPoint(p: Vec3Tuple, t: RoomTransform): Vec3Tuple {
  const q = (((t.quarter % 4) + 4) % 4) as 0 | 1 | 2 | 3;
  // yaw +90°（向左）：(x, z) → (z, -x)（與 Three.js 繞 +Y 旋轉相同：(0, 0, -1) → (-1, 0, 0)）。
  let x = p[0];
  let z = p[2];
  for (let i = 0; i < q; i++) {
    const nx = z;
    const nz = -x;
    x = nx;
    z = nz;
  }
  return [x + t.pos[0], p[1] + t.pos[1], z + t.pos[2]];
}

/** 尺寸經過旋轉（x、z 互換）。 */
export function transformSize(s: Vec3Tuple, quarter: number): Vec3Tuple {
  return (((quarter % 4) + 4) % 4) % 2 === 1 ? [s[2], s[1], s[0]] : [s[0], s[1], s[2]];
}

export interface WorldConnector {
  id: string;
  spec: string;
  pos: Vec3Tuple;
  dir: ConnectorDir;
  width: number;
  height: number;
}

export function connectorWorld(c: RoomConnector, t: RoomTransform): WorldConnector {
  return { id: c.id, spec: c.spec, pos: transformPoint(c.pos, t), dir: rotateDir(c.dir, t.quarter), width: c.width, height: c.height };
}

/** 兩個連接點可以相接（規格與尺寸相同）。 */
export function connectorsCompatible(a: Pick<RoomConnector, 'spec' | 'width' | 'height'>, b: Pick<RoomConnector, 'spec' | 'width' | 'height'>): boolean {
  return a.spec === b.spec && Math.abs(a.width - b.width) < 1e-6 && Math.abs(a.height - b.height) < 1e-6;
}

/**
 * 對齊：已擺好的連接點 fixed（世界座標）與要擺的模組的連接點 moving（local），回傳讓兩者重合、方向相反的擺放。
 */
export function alignTransform(fixed: WorldConnector, moving: RoomConnector): RoomTransform {
  const want = oppositeDir(fixed.dir);
  let quarter = 0;
  while (rotateDir(moving.dir, quarter) !== want) quarter++;
  const rotated = transformPoint(moving.pos, { pos: [0, 0, 0], quarter });
  return { pos: [fixed.pos[0] - rotated[0], fixed.pos[1] - rotated[1], fixed.pos[2] - rotated[2]], quarter };
}

/** 模組邊界（local AABB）。 */
export function roomBounds(m: Pick<RoomModule, 'size'>): { min: Vec3Tuple; max: Vec3Tuple } {
  const [sx, sy, sz] = m.size;
  return { min: [-sx / 2, 0, -sz / 2], max: [sx / 2, sy, sz / 2] };
}

/** 擺放後的世界 AABB（給 M4-04 的重疊檢查）。 */
export function worldBounds(m: Pick<RoomModule, 'size'>, t: RoomTransform): { min: Vec3Tuple; max: Vec3Tuple } {
  const s = transformSize(m.size, t.quarter);
  return { min: [t.pos[0] - s[0] / 2, t.pos[1], t.pos[2] - s[2] / 2], max: [t.pos[0] + s[0] / 2, t.pos[1] + s[1], t.pos[2] + s[2] / 2] };
}

// ── 擺放：把模組變換成世界座標的 LevelData（M4-04 拼接用；預覽用 IDENTITY_TRANSFORM）───────────

function yawAdd(rot: Vec3Tuple | undefined, quarter: number): Vec3Tuple | undefined {
  if (quarter % 4 === 0) return rot;
  const r = rot ?? [0, 0, 0];
  return [r[0], r[1] + quarter * 90, r[2]];
}

/** 軸對齊盒經過旋轉（中心變換、x／z 尺寸互換）。 */
function transformBox<T extends { pos: Vec3Tuple; size: Vec3Tuple }>(b: T, t: RoomTransform): T {
  return { ...b, pos: transformPoint(b.pos, t), size: transformSize(b.size, t.quarter) };
}

export function transformPrimitive(p: LevelPrimitive, t: RoomTransform, idPrefix = ''): LevelPrimitive {
  const rot = yawAdd(p.rot, t.quarter);
  const out = { ...p, pos: transformPoint(p.pos, t), ...(rot ? { rot } : {}) } as LevelPrimitive;
  if (p.id && idPrefix) out.id = `${idPrefix}${p.id}`;
  return out;
}

/** 遺跡構件（M7-04）的擺放：中心變換、繞 Y 加上 90° 的倍數。 */
export function placeDecor(d: DecorItem, t: RoomTransform): DecorItem {
  const rot = yawAdd(d.rot, t.quarter);
  return { ...d, pos: transformPoint(d.pos, t), ...(rot ? { rot } : {}) };
}

/**
 * 模組 → 世界座標的 LevelData 片段（基本體、出生點、檢查點、區域、看板、導航連結；id 加上前綴）。
 * 區域與 killVolume 是軸對齊盒，旋轉後 x／z 互換（只允許 90° 倍數，結果仍是軸對齊）。
 */
export function placeRoom(m: RoomModule, t: RoomTransform, idPrefix = ''): Pick<LevelData, 'primitives' | 'spawnPoints' | 'checkpoints' | 'killVolumes' | 'zones' | 'labels' | 'navLinks' | 'lightGaps' | 'decor'> {
  const pre = (id: string): string => `${idPrefix}${id}`;
  const dyaw = t.quarter * 90;
  return {
    primitives: m.primitives.map((p) => transformPrimitive(p, t, idPrefix)),
    spawnPoints: m.spawnPoints.map((s): SpawnPoint => ({ ...s, id: pre(s.id), pos: transformPoint(s.pos, t), yaw: s.yaw + dyaw })),
    checkpoints: m.checkpoints.map((c): Checkpoint => ({ ...c, id: pre(c.id), pos: transformPoint(c.pos, t), yaw: c.yaw + dyaw })),
    killVolumes: m.killVolumes.map((k): KillVolume => ({ ...transformBox(k, t), id: pre(k.id) })),
    zones: m.zones.map((z): Zone => {
      const out: Zone = { ...transformBox(z, t), id: pre(z.id) };
      if (z.spawn) out.spawn = { pos: transformPoint(z.spawn.pos, t), yaw: z.spawn.yaw + dyaw };
      return out;
    }),
    labels: m.labels.map((l): LevelLabel => ({ ...l, pos: transformPoint(l.pos, t), yaw: l.yaw + dyaw })),
    navLinks: (m.navLinks ?? []).map((l): NavLink => ({ ...l, id: pre(l.id), start: transformPoint(l.start, t), end: transformPoint(l.end, t) })),
    ...(m.lightGaps ? { lightGaps: m.lightGaps.map((g): LightGap => ({ ...g, pos: transformPoint(g.pos, t), yaw: (g.yaw ?? 0) + dyaw })) } : {}),
    ...(m.decor ? { decor: m.decor.map((d): DecorItem => placeDecor(d, t)) } : {}),
  };
}

// ── 遭遇戰區域 ─────────────────────────────────────────

/** 模組的遭遇戰區域（M3-03 的 SpawnArea；生成點帶各自的地面高度）。 */
export function roomSpawnArea(m: RoomModule, t: RoomTransform = IDENTITY_TRANSFORM, id = m.id): SpawnArea {
  const groups: Record<string, SpawnAreaPoint[]> = {};
  for (const s of m.enemySpawns) {
    const w = transformPoint(s.pos, t);
    (groups[s.group] ??= []).push([w[0], w[2], w[1]]);
  }
  const c = transformPoint([0, 0, 0], t);
  return { id, y: t.pos[1] + (m.floorLevels[0] ?? 0), flyHeight: m.flyHeight, center: [c[0], c[2]], groups };
}

// ── 封住連接點（預覽；M4-04 的封牆模組沿用）──────────────────

/**
 * 封住一個連接點的基本體：門洞內的封板（鋼製閘門：橫肋、下緣一道警示條）與上方一盞短的橘燈（不影響門洞外的空間）。
 * 封板厚度 = 牆厚，貼齊邊界面。
 */
export function connectorSeal(c: RoomConnector, cfg: RoomKitConfig = ROOM_KIT_CONFIG, idPrefix = 'seal-'): LevelPrimitive[] {
  const [dx, dz] = dirVector(c.dir);
  const t = cfg.wallThickness;
  const along = dx === 0; // 門洞沿 x 方向展開
  const cx = c.pos[0] - dx * (t / 2);
  const cz = c.pos[2] - dz * (t / 2);
  const sx = along ? c.width : t;
  const sz = along ? t : c.width;
  // 貼在封板室內側的飾條：高度 [y0, y1]、凸出 depth。
  const band = (tag: string, material: LevelMaterialId, y0: number, y1: number, depth: number, inset = 0): LevelPrimitive => ({
    id: `${idPrefix}${c.id}-${tag}`,
    type: 'box',
    material,
    pos: [c.pos[0] - dx * (t + depth / 2), c.pos[1] + (y0 + y1) / 2, c.pos[2] - dz * (t + depth / 2)],
    size: [along ? c.width - inset * 2 : depth, y1 - y0, along ? depth : c.width - inset * 2],
    flags: { noCollide: true },
  });
  const ribs: LevelPrimitive[] = [];
  for (let y = 1.3, i = 0; y < c.height - 0.6; y += 0.75, i++) ribs.push(band(`rib${i}`, 'trimDark', y, y + 0.12, 0.07, 0.1));
  return [
    { id: `${idPrefix}${c.id}`, type: 'box', material: 'cover', pos: [cx, c.pos[1] + c.height / 2, cz], size: [sx, c.height, sz] },
    band('kick', 'hazard', 0.35, 0.75, 0.05),
    ...ribs,
    band('glow', 'glowOrange', c.height - 0.24, c.height - 0.18, 0.08, c.width * 0.36),
  ];
}

// ── 包圍盒 ─────────────────────────────────────────────

export interface Aabb {
  min: [number, number, number];
  max: [number, number, number];
}

/** 基本體的世界 AABB（由 LevelBuilder 的世界幾何計算，含旋轉）。 */
export function primitiveAabb(p: LevelPrimitive): Aabb {
  const geo = primitiveWorldGeometry(p, 5);
  geo.computeBoundingBox();
  const b = geo.boundingBox!;
  geo.dispose();
  return { min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] };
}

function inAabb(b: Aabb, x: number, y: number, z: number, eps = 0): boolean {
  return x >= b.min[0] - eps && x <= b.max[0] + eps && y >= b.min[1] - eps && y <= b.max[1] + eps && z >= b.min[2] - eps && z <= b.max[2] + eps;
}

function aabbOverlap(a: Aabb, b: Aabb, shrink: number): boolean {
  for (let i = 0; i < 3; i++) if (a.max[i]! - shrink <= b.min[i]! || b.max[i]! - shrink <= a.min[i]!) return false;
  return true;
}

/** 碰撞體（有碰撞的基本體）的 AABB 與材質。 */
export function solidAabbs(m: Pick<LevelData, 'primitives'>): { prim: LevelPrimitive; box: Aabb }[] {
  return m.primitives.filter((p) => !p.flags?.noCollide).map((prim) => ({ prim, box: primitiveAabb(prim) }));
}

/** 連接點的門洞範圍（local AABB）：從邊界面往內 depth 公尺。 */
export function doorwayBox(c: RoomConnector, depth: number): Aabb {
  const [dx, dz] = dirVector(c.dir);
  const along = dx === 0;
  const hw = c.width / 2;
  const x0 = along ? c.pos[0] - hw : dx > 0 ? c.pos[0] - depth : c.pos[0];
  const x1 = along ? c.pos[0] + hw : dx > 0 ? c.pos[0] : c.pos[0] + depth;
  const z0 = along ? (dz > 0 ? c.pos[2] - depth : c.pos[2]) : c.pos[2] - hw;
  const z1 = along ? (dz > 0 ? c.pos[2] : c.pos[2] + depth) : c.pos[2] + hw;
  return { min: [x0, c.pos[1], z0], max: [x1, c.pos[1] + c.height, z1] };
}

// ── 驗證 ───────────────────────────────────────────────

function onGrid(v: number, unit: number, eps: number): boolean {
  return Math.abs(v / unit - Math.round(v / unit)) * unit <= eps;
}

function within(p: Vec3Tuple, min: Vec3Tuple, max: Vec3Tuple, eps: number): boolean {
  return p[0] >= min[0] - eps && p[0] <= max[0] + eps && p[1] >= min[1] - eps && p[1] <= max[1] + eps && p[2] >= min[2] - eps && p[2] <= max[2] + eps;
}

/** 連接點在所在面上的水平座標（沿面展開的軸）與面的半寬。 */
function faceAxis(m: Pick<RoomModule, 'size'>, d: ConnectorDir): { coord: (p: Vec3Tuple) => number; half: number; plane: number; axis: 'x' | 'z' } {
  const [sx, , sz] = m.size;
  if (d === 'N' || d === 'S') return { coord: (p) => p[0], half: sx / 2, plane: d === 'N' ? -sz / 2 : sz / 2, axis: 'z' };
  return { coord: (p) => p[2], half: sz / 2, plane: d === 'W' ? -sx / 2 : sx / 2, axis: 'x' };
}

export interface RoomValidationOptions {
  materials?: MaterialTable;
  config?: RoomKitConfig;
  /** 做幾何檢查（邊界、門洞淨空、門口地面、邊界面封閉；預設 true）。 */
  geometry?: boolean;
}

/**
 * 檢查房間模組，回傳錯誤訊息清單（空陣列 = 合法）：
 * - LevelData 本身合法；尺寸在格點上；
 * - 連接點：規格與尺寸、方向、位置在邊界面上、門洞在面內且不重疊、高度在級距上；
 * - 標記：都在邊界內、id 不重複、各類型與標籤需要的標記數量；抓鉤點與跑牆面對得到有對應旗標的幾何；高低差；
 * - 幾何：所有基本體與看板在邊界內；門洞內淨空；門口地面延伸到邊界面；邊界面除了門洞以外都被牆封住（沒有縫隙）。
 */
export function validateRoomModule(m: RoomModule, options: RoomValidationOptions = {}): string[] {
  const cfg = options.config ?? ROOM_KIT_CONFIG;
  const eps = cfg.tolerance;
  const errors = validateLevelData(m, options.materials ? Object.keys(options.materials) : undefined);
  const [sx, sy, sz] = m.size;
  if (!(sx > 0 && sy > 0 && sz > 0)) errors.push('size 必須都 > 0');
  if (!onGrid(sx, cfg.gridUnit, eps) || !onGrid(sz, cfg.gridUnit, eps)) errors.push(`size 的 x、z 必須是格點 ${cfg.gridUnit} m 的倍數`);
  if (!ROOM_KINDS.includes(m.kind)) errors.push(`未知的模組類型 ${String(m.kind)}`);
  for (const tag of m.tags) if (!ROOM_TAGS.includes(tag)) errors.push(`未知的標籤 ${String(tag)}`);
  if (!m.biome) errors.push('缺少 biome');
  if (!(m.encounterBudget >= 0)) errors.push('encounterBudget 必須 ≥ 0');
  const { min, max } = roomBounds(m);

  // 連接點。
  if (m.connectors.length === 0) errors.push('至少需要一個連接點');
  const connIds = new Set<string>();
  for (const c of m.connectors) {
    const where = `連接點「${c.id}」`;
    if (connIds.has(c.id)) errors.push(`${where}：id 重複`);
    connIds.add(c.id);
    if (!CONNECTOR_DIRS.includes(c.dir)) {
      errors.push(`${where}：方向必須是 N／E／S／W`);
      continue;
    }
    const spec = cfg.connectors[c.spec];
    if (!spec) errors.push(`${where}：未知的規格「${c.spec}」`);
    else if (Math.abs(spec.width - c.width) > eps || Math.abs(spec.height - c.height) > eps) {
      errors.push(`${where}：尺寸 ${c.width} × ${c.height} 與規格「${c.spec}」（${spec.width} × ${spec.height}）不符`);
    }
    const f = faceAxis(m, c.dir);
    const planeCoord = f.axis === 'z' ? c.pos[2] : c.pos[0];
    if (Math.abs(planeCoord - f.plane) > eps) errors.push(`${where}：位置不在 ${c.dir} 面上（應在 ${f.axis} = ${f.plane}）`);
    const u = f.coord(c.pos);
    if (Math.abs(u) + c.width / 2 > f.half - cfg.wallThickness + eps) errors.push(`${where}：門洞超出面的範圍（兩側至少留一個牆厚）`);
    if (!onGrid(u, cfg.gridUnit / 2, eps)) errors.push(`${where}：水平位置必須在 ${cfg.gridUnit / 2} m 格點上`);
    if (!onGrid(c.pos[1], cfg.heightStep, eps)) errors.push(`${where}：高度 ${c.pos[1]} 必須是 ${cfg.heightStep} m 的倍數`);
    if (c.pos[1] < -eps || c.pos[1] + c.height > sy - 2 + eps) errors.push(`${where}：門洞高度超出模組（頂上至少留 2 m）`);
    for (const o of m.connectors) {
      if (o === c || o.dir !== c.dir) continue;
      const du = Math.abs(f.coord(o.pos) - u);
      const vy = c.pos[1] < o.pos[1] + o.height && o.pos[1] < c.pos[1] + c.height;
      if (du < (c.width + o.width) / 2 + cfg.wallThickness - eps && vy && c.id < o.id) errors.push(`${where}：與「${o.id}」重疊或太近`);
    }
  }

  // 標記。
  const markerIn = (kind: string, id: string, p: Vec3Tuple): void => {
    if (!within(p, min, max, eps)) errors.push(`${kind}「${id}」在模組邊界外`);
  };
  m.enemySpawns.forEach((s, i) => markerIn('生成點', `${s.group}#${i}`, s.pos));
  m.coverPoints.forEach((c, i) => markerIn('掩體站位', `#${i}`, c.pos));
  const ids = new Set<string>();
  const uniqueId = (kind: string, id: string): void => {
    if (!id) errors.push(`${kind}：缺少 id`);
    else if (ids.has(`${kind}:${id}`)) errors.push(`${kind}「${id}」重複`);
    ids.add(`${kind}:${id}`);
  };
  for (const l of m.lootSpots) {
    uniqueId('寶物點', l.id);
    markerIn('寶物點', l.id, l.pos);
    if (l.kind === 'secret' && !(l.access && l.access.length > 0)) errors.push(`寶物點「${l.id}」：隱藏點要標明到達方式（access）`);
  }
  for (const g of m.grappleAnchors) {
    uniqueId('抓鉤點', g.id);
    markerIn('抓鉤點', g.id, g.pos);
  }
  for (const w of m.wallRunSurfaces) {
    uniqueId('跑牆面', w.id);
    markerIn('跑牆面', w.id, w.a);
    markerIn('跑牆面', w.id, w.b);
    if (!(w.height > 0)) errors.push(`跑牆面「${w.id}」：height 必須 > 0`);
  }
  for (const t of m.trainLines ?? []) {
    markerIn('列車軌道', t.id, t.a);
    markerIn('列車軌道', t.id, t.b);
  }
  errors.push(...validateRoomHazards(m, min, max, eps));
  errors.push(...validateForgeHazards(m, min, max, eps));
  errors.push(...validateGardenHazards(m, min, max, eps));
  for (const l of m.labels) markerIn('看板', l.text, l.pos);
  for (const s of m.spawnPoints) markerIn('出生點', s.id, s.pos);
  for (const c of m.checkpoints) markerIn('檢查點', c.id, c.pos);

  // 類型與標籤需要的內容。
  const tagOf = (t: RoomTag): boolean => m.tags.includes(t);
  const needTag: Record<RoomKind, RoomTag> = {
    entry: 'entry',
    corridor: 'corridor',
    smallCombat: 'combat',
    largeCombat: 'combat',
    shaft: 'vertical',
    loot: 'loot',
    antechamber: 'boss',
  };
  if (!tagOf(needTag[m.kind])) errors.push(`類型 ${m.kind} 必須有標籤 ${needTag[m.kind]}`);
  if (tagOf('combat')) {
    const groups = new Set(m.enemySpawns.map((s) => s.group));
    if (m.enemySpawns.length < cfg.minCombatSpawns) errors.push(`戰鬥模組至少要 ${cfg.minCombatSpawns} 個生成點（目前 ${m.enemySpawns.length}）`);
    if (groups.size < cfg.minCombatGroups) errors.push(`戰鬥模組至少要 ${cfg.minCombatGroups} 個生成點群組`);
    if (m.coverPoints.length < cfg.minCombatCover) errors.push(`戰鬥模組至少要 ${cfg.minCombatCover} 個掩體站位`);
    if (!(m.encounterBudget > 0)) errors.push('戰鬥模組的 encounterBudget 必須 > 0');
  }
  if (tagOf('loot')) {
    if (m.lootSpots.length < cfg.minLootSpots) errors.push(`寶物房至少要 ${cfg.minLootSpots} 個寶物點`);
    if (!m.lootSpots.some((l) => l.kind === 'secret')) errors.push('寶物房至少要一個隱藏點（secret）');
  }
  if (m.encounterBudget > 0 && m.enemySpawns.length === 0) errors.push('有遭遇戰預算但沒有生成點');
  // 移動：跑牆面、抓鉤點、高低差。
  if (m.grappleAnchors.length === 0) errors.push('至少需要一個抓鉤點');
  if (m.wallRunSurfaces.length === 0) errors.push('至少需要一面可跑牆的牆面');
  if (m.floorLevels.length === 0) errors.push('缺少 floorLevels');
  else {
    const lo = Math.min(...m.floorLevels);
    const hi = Math.max(...m.floorLevels);
    if (hi - lo < cfg.minHeightDelta - eps) errors.push(`高低差 ${hi - lo} m 小於 ${cfg.minHeightDelta} m`);
    if (tagOf('vertical') && hi - lo < cfg.verticalMinDelta - eps) errors.push(`垂直模組的高低差 ${hi - lo} m 小於 ${cfg.verticalMinDelta} m`);
  }
  if (m.spawnPoints.length === 0) errors.push('缺少玩家出生點');

  if (options.geometry === false) return errors;

  // ── 幾何 ──
  const solids = solidAabbs(m);
  const allBoxes = m.primitives.map((p) => ({ prim: p, box: primitiveAabb(p) }));
  // 地板板厚 = 牆厚，可以在 y = 0 以下（坡道的厚度也是）；其餘都要在邊界內。
  const floorMin = min[1] - cfg.wallThickness;
  for (const { prim, box } of allBoxes) {
    if (box.min[0] < min[0] - eps || box.min[1] < floorMin - eps || box.min[2] < min[2] - eps || box.max[0] > max[0] + eps || box.max[1] > max[1] + eps || box.max[2] > max[2] + eps) {
      errors.push(`基本體「${prim.id ?? '?'}」超出模組邊界`);
    }
  }
  const table = options.materials;
  const flagOf = (p: LevelPrimitive, key: 'wallRunnable' | 'grappleable'): boolean => p.flags?.[key] ?? table?.[p.material]?.[key] ?? false;
  for (const g of m.grappleAnchors) {
    const ok = solids.some(({ prim, box }) => flagOf(prim, 'grappleable') && inAabb(box, g.pos[0], g.pos[1], g.pos[2], 0.6));
    if (table && !ok) errors.push(`抓鉤點「${g.id}」附近沒有可抓鉤的幾何`);
  }
  for (const w of m.wallRunSurfaces) {
    const mid: Vec3Tuple = [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2 + w.height / 2, (w.a[2] + w.b[2]) / 2];
    const ok = solids.some(({ prim, box }) => flagOf(prim, 'wallRunnable') && inAabb(box, mid[0], mid[1], mid[2], 0.6));
    if (table && !ok) errors.push(`跑牆面「${w.id}」附近沒有可跑牆的幾何`);
  }

  for (const c of m.connectors) {
    if (!CONNECTOR_DIRS.includes(c.dir)) continue;
    const where = `連接點「${c.id}」`;
    // 門洞淨空：從邊界面往內（牆厚 + 0.5 m）不能有碰撞體。
    const door = doorwayBox(c, cfg.wallThickness + 0.5);
    for (const { prim, box } of solids) {
      if (aabbOverlap(box, door, 0.05)) errors.push(`${where}：門洞內有碰撞體「${prim.id ?? '?'}」`);
    }
    // 門口地面：從邊界面往內 thresholdDepth，橫跨門寬，都要有頂面 = 門口高度的地板。
    const [dx, dz] = dirVector(c.dir);
    const along = dx === 0;
    for (const depth of [0.05, cfg.thresholdDepth * 0.5, cfg.thresholdDepth]) {
      for (const frac of [-0.45, 0, 0.45]) {
        const x = along ? c.pos[0] + frac * c.width : c.pos[0] - dx * depth;
        const z = along ? c.pos[2] - dz * depth : c.pos[2] + frac * c.width;
        const support = solids.some(({ box }) => Math.abs(box.max[1] - c.pos[1]) <= eps * 2 && x >= box.min[0] - eps && x <= box.max[0] + eps && z >= box.min[2] - eps && z <= box.max[2] + eps);
        if (!support) {
          errors.push(`${where}：門口地面在 (${x.toFixed(2)}, ${z.toFixed(2)}) 缺少頂面高 ${c.pos[1]} m 的地板`);
          break;
        }
      }
    }
  }

  // 邊界面封閉：在每個面的牆厚中線上取樣，門洞以外的點都要在碰撞體內。
  for (const d of CONNECTOR_DIRS) {
    const f = faceAxis(m, d);
    const [dx, dz] = dirVector(d);
    const inset = cfg.wallThickness / 2;
    const openings = m.connectors.filter((c) => c.dir === d);
    let gaps = 0;
    for (let u = -f.half + 0.25; u <= f.half - 0.25 + 1e-6; u += 1) {
      for (let y = 0.5; y <= sy - 0.25 + 1e-6; y += 1.5) {
        const inOpening = openings.some((c) => Math.abs(u - f.coord(c.pos)) < c.width / 2 + 0.25 && y > c.pos[1] - 0.25 && y < c.pos[1] + c.height + 0.25);
        if (inOpening) continue;
        const x = f.axis === 'z' ? u : f.plane - dx * inset;
        const z = f.axis === 'z' ? f.plane - dz * inset : u;
        if (!solids.some(({ box }) => inAabb(box, x, y, z, eps))) gaps++;
      }
    }
    if (gaps > 0) errors.push(`${d} 面有 ${gaps} 個取樣點沒有被牆封住（縫隙）`);
  }
  return errors;
}

// ── 預覽關卡資料 ───────────────────────────────────────

/**
 * 模組 → 可單獨載入的 LevelData（預覽與單模組遊玩）：模組本身 + （選擇性）封住所有連接點 + 下方的 killVolume。
 */
export function roomPreviewData(m: RoomModule, cfg: RoomKitConfig = ROOM_KIT_CONFIG, seals = cfg.previewSeals): RoomModule {
  const extra: LevelPrimitive[] = seals ? m.connectors.flatMap((c) => connectorSeal(c, cfg)) : [];
  const lo = Math.min(0, ...m.floorLevels);
  const kill: KillVolume = { id: 'room-void', pos: [0, lo - cfg.killDepth - 30, 0], size: [m.size[0] + 400, 60, m.size[2] + 400] };
  return {
    ...m,
    primitives: [...m.primitives, ...extra],
    killVolumes: [...m.killVolumes.filter((k) => k.id !== kill.id), kill],
  };
}
