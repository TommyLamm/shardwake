// 關卡資料格式：同一份資料同時生成網格與碰撞體（LevelBuilder）。M4 的房間模組沿用這個格式。
//
// 座標與單位：公尺，y 向上；角度一律為「度」。
//   rot = [x, y, z]：以 Euler 'YXZ'（先 yaw、再 pitch、最後 roll）套用。
//   yaw：0 面向 -Z，正值向左轉（與 M1-03 的視角慣例相同）。
// 基本體（primitives）：
//   box       pos = 中心，size = [寬 x, 高 y, 深 z]。
//   ramp      pos = 斜坡底面（腳印）的中心、高度為坡底；size = [寬 x, 上升高度 rise, 水平長度 run]；
//             坡面從 local +Z 端（高 0）升到 -Z 端（高 rise）；碰撞體是旋轉過的 cuboid（厚度 thickness，預設 0.5 m）。
//   cylinder  pos = 中心，size = [直徑, 高, 直徑]（x 與 z 必須相同），軸向 local Y。
//   trimesh   pos／rot 為變換，vertices（local，xyz 攤平）與 indices（三角形）直接給；size 可省略。
// material 為材質 id（材質表 LEVEL_MATERIALS，見 world/MaterialDefs.ts）；材質決定表面類型與預設旗標，
// flags 可逐一覆寫。
import type { SurfaceType } from '@/physics/SurfaceRegistry';
import type { EpicWeatherId } from '@/world/looks/variants';
import type { VistaSpec } from '@/world/vista/spec';

export type Vec3Tuple = readonly [number, number, number];

export interface PrimitiveFlags {
  /** 可跑牆（未指定時用材質預設）。 */
  wallRunnable?: boolean;
  /** 可抓鉤（未指定時用材質預設）。 */
  grappleable?: boolean;
  /** 覆寫材質的表面類型。 */
  surface?: SurfaceType;
  /** 只有網格、沒有碰撞體（裝飾）。 */
  noCollide?: boolean;
  /** 只有碰撞體、沒有網格（隱形牆）。 */
  noRender?: boolean;
  /** 不放進導航網格（M3-04：Boss 競技場等不需要地面敵人尋路的區域，避免導航網格的範圍與建置時間變大）。 */
  noNav?: boolean;
}

interface PrimitiveBase {
  /** 選填的 id（除錯、命中判定的 owner）；未給時由 LevelBuilder 以索引命名。 */
  id?: string;
  pos: Vec3Tuple;
  /** 旋轉（度，Euler YXZ）；預設 [0, 0, 0]。 */
  rot?: Vec3Tuple;
  material: string;
  flags?: PrimitiveFlags;
}

export interface BoxPrimitive extends PrimitiveBase {
  type: 'box';
  size: Vec3Tuple;
}

export interface RampPrimitive extends PrimitiveBase {
  type: 'ramp';
  /** [寬, 上升高度, 水平長度]。 */
  size: Vec3Tuple;
  /** 坡板厚度（公尺），預設 0.5。 */
  thickness?: number;
}

export interface CylinderPrimitive extends PrimitiveBase {
  type: 'cylinder';
  /** [直徑, 高, 直徑]。 */
  size: Vec3Tuple;
  /** 網格的圓周分段數（4 的倍數），預設 24。 */
  segments?: number;
}

export interface TrimeshPrimitive extends PrimitiveBase {
  type: 'trimesh';
  /** local 頂點（x, y, z 攤平）。 */
  vertices: readonly number[];
  /** 三角形索引（每 3 個一個三角形）。 */
  indices: readonly number[];
  /** 選填的頂點 UV（公尺，u/v 攤平，與 vertices 一一對應；M4-01：半管的弧長 UV，避免曲面拉伸）。 */
  uvs?: readonly number[];
  /** 選填的頂點法線（與 vertices 一一對應；M6-03：葉叢、曲面的平滑著色）。省略時每個三角形平面著色。 */
  normals?: readonly number[];
  size?: Vec3Tuple;
}

export type LevelPrimitive = BoxPrimitive | RampPrimitive | CylinderPrimitive | TrimeshPrimitive;
export type PrimitiveType = LevelPrimitive['type'];

export interface SpawnPoint {
  id: string;
  /** 腳底位置。 */
  pos: Vec3Tuple;
  /** 面向（度）。 */
  yaw: number;
}

export interface Checkpoint {
  id: string;
  /** 重生的腳底位置。 */
  pos: Vec3Tuple;
  yaw: number;
  /** 觸發半徑（公尺），計時賽環形檢查點用（M1-15）；預設 3。 */
  radius?: number;
  /** 所屬路線（例如 'parkour'）；沒有路線的檢查點只當重生點。 */
  course?: string;
  /** 路線中的順序（0 起算）。 */
  order?: number;
  /** 是否當作重生點（預設 true；計時賽的環形檢查點設 false，避免落坑後跳過關卡）。 */
  respawn?: boolean;
}

/** 落入就回到最近檢查點的範圍（軸對齊盒）。 */
export interface KillVolume {
  id: string;
  pos: Vec3Tuple;
  size: Vec3Tuple;
}

export interface Zone {
  id: string;
  /** 顯示名稱（繁體中文）。 */
  name: string;
  /** 範圍（軸對齊盒的中心與大小）。 */
  pos: Vec3Tuple;
  size: Vec3Tuple;
  /** 進入時發出的觸發事件名稱（`level:zone` 的 event 欄位），例如 'arena:enter'。 */
  event?: string;
  /** 傳送目標（除錯傳送、計時賽起點）；未給時用範圍中心的地面。 */
  spawn?: { pos: Vec3Tuple; yaw: number };
}

export interface LevelLabel {
  text: string;
  /** 第二行小字（選填）。 */
  sub?: string;
  /** 看板中心。 */
  pos: Vec3Tuple;
  /** 看板正面朝向（度）：0 = 正面朝 +Z（給面向 -Z 的人看）。 */
  yaw: number;
  /** 主文字高度（公尺），預設 1。 */
  height?: number;
  /** 文字顏色（0xRRGGBB），預設白。 */
  color?: number;
}

/**
 * 導航連結（M3-01）：地面敵人跳上／跳下的連結（Detour off-mesh connection）。start／end 是兩端的地面點（腳底），
 * 兩端都要落在可行走的導航網格上（離網格 radius 以內）。bidirectional 為 false 時只能 start → end（例如往下跳）。
 */
export interface NavLink {
  id: string;
  start: Vec3Tuple;
  end: Vec3Tuple;
  /** 雙向（預設 true）。 */
  bidirectional?: boolean;
  /** 端點的吸附半徑（公尺），預設 0.6。 */
  radius?: number;
}

/**
 * 透光的開口（M7-03；M7-04 的遺跡構件會輸出）：斷裂的穹頂、窗、屋頂的裂縫。高畫質在這裡放光束面片（方向跟著太陽），
 * 極致用光線步進，直接看幾何，不讀這個標記。只影響畫面。
 */
export interface LightGap {
  /** 開口中心。 */
  pos: Vec3Tuple;
  /** 開口的寬（x）與深（z），公尺；直立的窗也以水平投影的寬與深表示。 */
  size: [number, number];
  /** 開口繞 Y 軸的角度（度，預設 0）。 */
  yaw?: number;
  /** 光束長度（m，預設 12）：約等於開口沿光線到地面的距離。 */
  length?: number;
  /** 強度倍率（預設 1）。 */
  strength?: number;
}

/**
 * 遺跡構件（M7-04）：純裝飾，沒有碰撞、不進導航，和 primitives 分開，所以不影響玩法與任務雜湊。
 * kind 與 params 見 world/ruins/catalog.ts；放置規則見 world/ruins/rules.ts。
 */
export interface DecorItem {
  kind: string;
  /** 覆寫構件的預設參數（公尺、度、比例或選項）。 */
  params?: Readonly<Record<string, number | string | boolean>>;
  /** 構件原點（多半是底面中心）。 */
  pos: Vec3Tuple;
  /** 旋轉（度，Euler YXZ）。 */
  rot?: Vec3Tuple;
  /** 等比縮放（預設 1）。 */
  scale?: number;
  /** 破損與隨機細節的種子（預設 0）。 */
  seed?: number;
  /** 生態區（決定石材、字形與植物；省略 = 關卡的生態區）。 */
  theme?: string;
  /** 左右對調的副本（鏡像房間）：形狀反過來，字形不反。 */
  mirror?: boolean;
  /** 透光構件（破穹頂、斷拱）的光束：長度（m，沿陽光到地面）與強度倍率；構件只知道自己的大小，離地多高由擺放的人填。 */
  beam?: { length?: number; strength?: number };
  /** 可省略的小飾件：低畫質依 decorDensity 只放一部分。 */
  minor?: boolean;
  /** 中、低畫質改用的參數（同一個構件的簡單樣式）。 */
  lite?: Readonly<Record<string, number | string | boolean>>;
  /** 整片蓋在牆上（競技場的束柱）：低畫質也先畫，後面的牆就不必再算一次光。 */
  cover?: boolean;
  /**
   * 懸在半空的主角構件（M7-05）：離地這麼高（m，≥ 3）以上的部分不受「凸出 ≤ 0.35 m」限制（放置規則 2）；其餘規則照舊。
   * 只給一間房一兩件的主角用——玩家與子彈會穿過這一段，所以要在頭頂以上、敵人走不到的地方。
   */
  overhang?: number;
  /** 遠景（M7-05）：在地圖範圍外、玩家到不了；M7-08 起關卡有 vista 時由 world/vista 畫。不投影、不收影子、不算環境光遮蔽，也不進遠距陰影。 */
  far?: boolean;
  /** 屬於任務的第幾間房（拼裝時填）：同一間房合併成一批，不跨房間。 */
  room?: number;
}

export interface LevelData {
  id: string;
  name: string;
  /** 格式版本（目前 1）。 */
  version: 1;
  primitives: readonly LevelPrimitive[];
  spawnPoints: readonly SpawnPoint[];
  checkpoints: readonly Checkpoint[];
  killVolumes: readonly KillVolume[];
  zones: readonly Zone[];
  labels: readonly LevelLabel[];
  /** 導航連結（M3-01，選填）。 */
  navLinks?: readonly NavLink[];
  /** 是否建導航網格（M4-02，預設 true）：沒有地面敵人的關卡（錨點站）設 false，省下建置時間。 */
  navigation?: boolean;
  /**
   * 生態區（M4-03，選填）：例如 'skyCity'（晴空市區）。有給時套用該生態區的色調檔、遠景與環境音（world/rooms/biomes.ts）；
   * 沒有給時沿用關卡自己的設定（訓練場 = 晴空、錨點站 = 錨點站色調檔）。
   */
  biome?: string;
  /** 色調檔 id（M6-04，選填）：任務依種子挑的天候與時段；省略 = 生態區的基本色調檔。 */
  look?: string;
  /** 透光的開口（M7-03，選填）。 */
  lightGaps?: readonly LightGap[];
  /** 遺跡構件（M7-04，選填）：純裝飾。 */
  decor?: readonly DecorItem[];
  /** 史詩天候（M7-08，選填）：任務種子約 10% 抽中；有值時蓋過 look 的外觀（looks/variants.ts 的 levelLook）。 */
  epic?: EpicWeatherId;
  /** 熱光用哪一組（HEAT_LOOKS 的 key，M7-13，選填）：沒有生態區的關卡也能有暖光；省略 = 依生態區。 */
  heat?: string;
  /** 遠景的規格（M7-08，選填）：省略 = 依關卡範圍用預設方位（world/vista），null = 不要遠景。 */
  vista?: VistaSpec | null;
}

export const RAMP_DEFAULT_THICKNESS = 0.5;
export const CYLINDER_DEFAULT_SEGMENTS = 24;
export const CHECKPOINT_DEFAULT_RADIUS = 3;

// ── 小工具 ─────────────────────────────────────────────

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** 點是否在軸對齊盒內（含邊界）。 */
export function boxContains(pos: Vec3Tuple, size: Vec3Tuple, p: { x: number; y: number; z: number }): boolean {
  return (
    Math.abs(p.x - pos[0]) <= size[0] / 2 &&
    Math.abs(p.y - pos[1]) <= size[1] / 2 &&
    Math.abs(p.z - pos[2]) <= size[2] / 2
  );
}

/** 區域的傳送目標：有 spawn 用 spawn，否則用範圍中心的底面。 */
export function zoneSpawn(zone: Zone): { pos: Vec3Tuple; yaw: number } {
  if (zone.spawn) return zone.spawn;
  return { pos: [zone.pos[0], zone.pos[1] - zone.size[1] / 2, zone.pos[2]], yaw: 0 };
}

/** 依路線取出排序好的檢查點。 */
export function courseCheckpoints(data: Pick<LevelData, 'checkpoints'>, course: string): Checkpoint[] {
  return data.checkpoints
    .filter((c) => c.course === course)
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

/** 離 p 最近的重生檢查點（3D 距離，略過 respawn = false）；沒有時回傳 null。 */
export function nearestCheckpoint(
  data: Pick<LevelData, 'checkpoints'>,
  p: { x: number; y: number; z: number },
): Checkpoint | null {
  let best: Checkpoint | null = null;
  let bestD = Infinity;
  for (const c of data.checkpoints) {
    if (c.respawn === false) continue;
    const d = (c.pos[0] - p.x) ** 2 + (c.pos[1] - p.y) ** 2 + (c.pos[2] - p.z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

/** p 落在哪個 killVolume（沒有則 null）。 */
export function killVolumeAt(
  data: Pick<LevelData, 'killVolumes'>,
  p: { x: number; y: number; z: number },
): KillVolume | null {
  for (const k of data.killVolumes) if (boxContains(k.pos, k.size, p)) return k;
  return null;
}

/** p 所在的區域（第一個符合者；沒有則 null）。 */
export function zoneAt(data: Pick<LevelData, 'zones'>, p: { x: number; y: number; z: number }): Zone | null {
  for (const z of data.zones) if (boxContains(z.pos, z.size, p)) return z;
  return null;
}

// ── 驗證 ───────────────────────────────────────────────

function finiteTuple(v: unknown): v is Vec3Tuple {
  return Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
}

function positiveTuple(v: unknown): boolean {
  return finiteTuple(v) && v.every((n) => n > 0);
}

/**
 * 檢查關卡資料，回傳錯誤訊息清單（空陣列 = 合法）。knownMaterials 有給時一併檢查材質 id。
 */
export function validateLevelData(data: LevelData, knownMaterials?: ReadonlySet<string> | readonly string[]): string[] {
  const errors: string[] = [];
  const materials = knownMaterials ? new Set(knownMaterials) : null;
  if (!data.id) errors.push('缺少關卡 id');
  if (data.version !== 1) errors.push(`不支援的關卡格式版本 ${String(data.version)}`);
  const primitiveIds = new Set<string>();
  data.primitives.forEach((p, i) => {
    const where = `primitives[${i}]${p.id ? `（${p.id}）` : ''}`;
    if (p.id) {
      if (primitiveIds.has(p.id)) errors.push(`${where}：id 重複`);
      primitiveIds.add(p.id);
    }
    if (!finiteTuple(p.pos)) errors.push(`${where}：pos 必須是 3 個有限數字`);
    if (p.rot !== undefined && !finiteTuple(p.rot)) errors.push(`${where}：rot 必須是 3 個有限數字`);
    if (materials && !materials.has(p.material)) errors.push(`${where}：未知材質「${p.material}」`);
    switch (p.type) {
      case 'box':
        if (!positiveTuple(p.size)) errors.push(`${where}：box size 必須都 > 0`);
        break;
      case 'ramp':
        if (!positiveTuple(p.size)) errors.push(`${where}：ramp size 必須都 > 0`);
        if (p.thickness !== undefined && !(p.thickness > 0)) errors.push(`${where}：ramp thickness 必須 > 0`);
        break;
      case 'cylinder':
        if (!positiveTuple(p.size)) errors.push(`${where}：cylinder size 必須都 > 0`);
        else if (Math.abs(p.size[0] - p.size[2]) > 1e-9) errors.push(`${where}：cylinder 的 x 與 z 直徑必須相同`);
        if (p.segments !== undefined && (p.segments < 4 || p.segments % 4 !== 0)) {
          errors.push(`${where}：cylinder segments 必須是 ≥ 4 的 4 的倍數`);
        }
        break;
      case 'trimesh': {
        const nv = p.vertices.length;
        if (nv < 9 || nv % 3 !== 0 || !p.vertices.every(Number.isFinite)) {
          errors.push(`${where}：trimesh vertices 長度必須是 3 的倍數（至少一個三角形）且為有限數字`);
        }
        if (p.indices.length < 3 || p.indices.length % 3 !== 0) errors.push(`${where}：trimesh indices 長度必須是 3 的倍數`);
        const count = nv / 3;
        if (p.indices.some((ix) => !Number.isInteger(ix) || ix < 0 || ix >= count)) {
          errors.push(`${where}：trimesh indices 超出範圍`);
        }
        if (p.uvs && (p.uvs.length !== (nv / 3) * 2 || !p.uvs.every(Number.isFinite))) {
          errors.push(`${where}：trimesh uvs 長度必須是頂點數 × 2 且為有限數字`);
        }
        break;
      }
      default:
        errors.push(`${where}：未知的基本體類型 ${String((p as { type?: unknown }).type)}`);
    }
  });
  data.lightGaps?.forEach((g, i) => {
    const where = `lightGaps[${i}]`;
    if (!finiteTuple(g.pos)) errors.push(`${where}：pos 必須是 3 個有限數字`);
    if (!(g.size[0] > 0 && g.size[1] > 0)) errors.push(`${where}：size 必須都 > 0`);
    if (g.length !== undefined && !(g.length > 0)) errors.push(`${where}：length 必須 > 0`);
  });
  data.decor?.forEach((d, i) => {
    const where = `decor[${i}]（${d.kind}）`;
    if (!d.kind) errors.push(`${where}：缺少 kind`);
    if (!finiteTuple(d.pos)) errors.push(`${where}：pos 必須是 3 個有限數字`);
    if (d.rot !== undefined && !finiteTuple(d.rot)) errors.push(`${where}：rot 必須是 3 個有限數字`);
    if (d.scale !== undefined && !(d.scale > 0)) errors.push(`${where}：scale 必須 > 0`);
  });
  const uniq = (kind: string, list: readonly { id: string }[]): void => {
    const seen = new Set<string>();
    for (const item of list) {
      if (!item.id) errors.push(`${kind}：缺少 id`);
      else if (seen.has(item.id)) errors.push(`${kind}：id「${item.id}」重複`);
      seen.add(item.id);
    }
  };
  uniq('spawnPoints', data.spawnPoints);
  uniq('checkpoints', data.checkpoints);
  uniq('killVolumes', data.killVolumes);
  uniq('zones', data.zones);
  uniq('navLinks', data.navLinks ?? []);
  for (const l of data.navLinks ?? []) {
    if (!finiteTuple(l.start) || !finiteTuple(l.end)) errors.push(`navLinks「${l.id}」：start／end 不合法`);
    if (l.radius !== undefined && !(l.radius > 0)) errors.push(`navLinks「${l.id}」：radius 必須 > 0`);
  }
  if (data.spawnPoints.length === 0) errors.push('至少需要一個 spawnPoint');
  for (const s of data.spawnPoints) if (!finiteTuple(s.pos)) errors.push(`spawnPoints「${s.id}」：pos 不合法`);
  for (const c of data.checkpoints) if (!finiteTuple(c.pos)) errors.push(`checkpoints「${c.id}」：pos 不合法`);
  for (const k of data.killVolumes) {
    if (!finiteTuple(k.pos) || !positiveTuple(k.size)) errors.push(`killVolumes「${k.id}」：範圍不合法`);
  }
  for (const z of data.zones) {
    if (!finiteTuple(z.pos) || !positiveTuple(z.size)) errors.push(`zones「${z.id}」：範圍不合法`);
    if (!z.name) errors.push(`zones「${z.id}」：缺少名稱`);
  }
  data.labels.forEach((l, i) => {
    if (!l.text) errors.push(`labels[${i}]：缺少文字`);
    if (!finiteTuple(l.pos)) errors.push(`labels[${i}]：pos 不合法`);
  });
  return errors;
}
