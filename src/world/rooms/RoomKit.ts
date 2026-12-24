// 房間模組的編寫工具（M4-03）：用少量的高階積木（外殼、門洞、平台、坡道、天橋、懸浮軌道、水池、花台、掩體、看板、抓鉤點、跑牆面板）
// 組出 RoomModule，同時登記給生成器驗證用的標記（掩體站位、抓鉤點、跑牆面、寶物點、生成點）。
// 座標與方向見 RoomFormat.ts（模組 local 空間，邊界 x ∈ ±size.x/2、y ∈ [0, size.y]、z ∈ ±size.z/2，-Z 為北）。
// 外殼（shell）：地板（頂面 y = 0）、四面邊界牆（牆厚 ROOM_KIT_CONFIG.wallThickness，在邊界內側，連接點處開門洞）、頂部隱形天頂、
// 石造門框、基座、壁柱、腰線與牆頂簷口（M6-03）。牆一律從地面到邊界頂，所以邊界面除了門洞以外都是封閉的。
import type { LevelMaterialId } from '@/world/MaterialDefs';
import type { Checkpoint, CylinderPrimitive, DecorItem, LevelLabel, LevelPrimitive, NavLink, PrimitiveFlags, SpawnPoint, Vec3Tuple, Zone } from '@/world/LevelData';
import {
  ROOM_KIT_CONFIG,
  dirVector,
  dirYaw,
  type ConnectorDir,
  type CoverPoint,
  type EnemySpawnMarker,
  type GrappleAnchor,
  type LootSpot,
  type LootSpotKind,
  type RoomConnector,
  type RoomKind,
  type RoomKitConfig,
  type RoomModule,
  type RoomTag,
  type TrainLine,
  type WallRunSurface,
} from '@/world/rooms/RoomFormat';
import { Rng, hashSeed } from '@/core/Rng';
import type { ArchParams } from '@/world/ruins/arches';
import type { ColossusParams } from '@/world/ruins/colossus';
import type { ColumnParams } from '@/world/ruins/columns';
import type { CrownParams } from '@/world/ruins/crowns';
import type { BarrelParams, DomeParams } from '@/world/ruins/vaults';
import { leafBlob, mergeMeshes, plantSeed } from '@/world/rooms/domeGarden/plants';
import { grappleVisuals, hullMesh, propPrimitive, type PropMesh } from '@/world/rooms/props';

/** 看板顏色（M6-03：刻在深色金屬牌上的字）：象牙白（主色）、琥珀（警示）、淺白、灰青（少量）。 */
export const SIGN = { main: 0xeadfc8, warn: 0xe8a35c, plain: 0xf0ece0, accent: 0xa8cfca } as const;

export interface ShellOptions {
  floor?: LevelMaterialId;
  wall?: LevelMaterialId;
  /** 各面的牆材質覆寫。 */
  walls?: Partial<Record<ConnectorDir, LevelMaterialId>>;
  /** 牆頂簷口（結構色的橫帶）高度，0 = 不加。 */
  cornice?: number;
}

/** 遺跡構件（M7-04）的擺放；seed 省略時由房間 id 與順序決定，每次相同。 */
export interface RuinPlacement {
  /** 繞 Y（度）；rot 給完整的旋轉。 */
  yaw?: number;
  rot?: Vec3Tuple;
  scale?: number;
  seed?: number;
  /** 主題（省略 = 房間的生態區）。 */
  theme?: string;
  /** 透光構件的光束長度（m，到地面）與強度倍率。 */
  beam?: DecorItem['beam'];
  /** 可省略的小飾件：低畫質只放一部分。 */
  minor?: boolean;
  /** 懸在半空的主角構件：離地幾公尺以上不受凸出限制（≥ 3）。 */
  overhang?: number;
  /** 遠景（房間範圍外）。 */
  far?: boolean;
}

export interface RoomMeta {
  name: string;
  kind: RoomKind;
  tags: RoomTag[];
  floorLevels: number[];
  encounterBudget: number;
  flyHeight?: readonly [number, number];
  /** 出生點（腳底、yaw 度）；省略時在第一個連接點內側 3 m、面向模組中心。 */
  spawn?: { pos: Vec3Tuple; yaw: number };
}

export class RoomKit {
  readonly P: LevelPrimitive[] = [];
  readonly labels: LevelLabel[] = [];
  readonly connectors: RoomConnector[] = [];
  readonly enemySpawns: EnemySpawnMarker[] = [];
  readonly coverPoints: CoverPoint[] = [];
  readonly lootSpots: LootSpot[] = [];
  readonly grappleAnchors: GrappleAnchor[] = [];
  readonly wallRunSurfaces: WallRunSurface[] = [];
  readonly navLinks: NavLink[] = [];
  readonly zones: Zone[] = [];
  readonly checkpoints: Checkpoint[] = [];
  readonly trainLines: TrainLine[] = [];
  readonly decor: DecorItem[] = [];
  private seq = 0;

  constructor(
    readonly id: string,
    readonly size: Vec3Tuple,
    readonly cfg: RoomKitConfig = ROOM_KIT_CONFIG,
    readonly biome = 'skyCity',
  ) {}

  get hx(): number {
    return this.size[0] / 2;
  }
  get hz(): number {
    return this.size[2] / 2;
  }
  get H(): number {
    return this.size[1];
  }
  get t(): number {
    return this.cfg.wallThickness;
  }

  private nid(prefix: string): string {
    return `${prefix}-${this.seq++}`;
  }

  // ── 基本體 ─────────────────────────────────────────

  box(id: string | null, material: LevelMaterialId, min: Vec3Tuple, max: Vec3Tuple, flags?: PrimitiveFlags): this {
    const p: LevelPrimitive = {
      id: id ?? this.nid('b'),
      type: 'box',
      material,
      pos: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
      size: [Math.abs(max[0] - min[0]), Math.abs(max[1] - min[1]), Math.abs(max[2] - min[2])],
    };
    if (flags) p.flags = flags;
    this.P.push(p);
    return this;
  }

  /** 無碰撞的裝飾。 */
  deco(id: string | null, material: LevelMaterialId, min: Vec3Tuple, max: Vec3Tuple): this {
    return this.box(id, material, min, max, { noCollide: true });
  }

  cyl(id: string | null, material: LevelMaterialId, x: number, z: number, diameter: number, y0: number, y1: number, flags?: PrimitiveFlags, segments = 24): this {
    const p: CylinderPrimitive = { id: id ?? this.nid('c'), type: 'cylinder', material, pos: [x, (y0 + y1) / 2, z], size: [diameter, y1 - y0, diameter], segments };
    if (flags) p.flags = flags;
    this.P.push(p);
    return this;
  }

  /**
   * 坡道：腳印中心 (x, z)、寬、上升高度、水平長度，往 dir 方向升高；base = 坡底高度。
   */
  ramp(id: string | null, material: LevelMaterialId, x: number, z: number, width: number, rise: number, run: number, dir: ConnectorDir, base = 0): this {
    this.P.push({ id: id ?? this.nid('r'), type: 'ramp', material, pos: [x, base, z], size: [width, rise, run], rot: [0, dirYaw(dir), 0], thickness: 0.5 });
    return this;
  }

  // ── 遺跡構件（M7-04）───────────────────────────────
  // 只往 decor 加東西，不動基本體：碰撞、導航與任務雜湊都不變。放置規則見 ruins/rules.ts。

  /** 任何一種構件（kind 見 ruins/catalog.ts）。 */
  ruin(kind: string, pos: Vec3Tuple, params?: DecorItem['params'], o: RuinPlacement = {}): this {
    const rot = o.rot ?? (o.yaw ? ([0, o.yaw, 0] as Vec3Tuple) : undefined);
    this.decor.push({
      kind,
      pos,
      seed: o.seed ?? hashSeed(`${this.id}:${kind}:${this.decor.length}`) % 9973,
      ...(params ? { params } : {}),
      ...(rot ? { rot } : {}),
      ...(o.scale !== undefined ? { scale: o.scale } : {}),
      ...(o.theme !== undefined ? { theme: o.theme } : {}),
      ...(o.beam ? { beam: o.beam } : {}),
      ...(o.minor ? { minor: true } : {}),
      ...(o.overhang !== undefined ? { overhang: o.overhang } : {}),
      ...(o.far ? { far: true } : {}),
    });
    return this;
  }

  arch(pos: Vec3Tuple, params?: Partial<ArchParams>, o?: RuinPlacement): this {
    return this.ruin('arch', pos, params, o);
  }

  column(pos: Vec3Tuple, params?: Partial<ColumnParams>, o?: RuinPlacement): this {
    return this.ruin('column', pos, params, o);
  }

  /** 穹頂：pos = 起拱線的中心（通常是牆頂 H）。 */
  ruinDome(pos: Vec3Tuple, params?: Partial<DomeParams>, o?: RuinPlacement): this {
    return this.ruin('dome', pos, params, o);
  }

  ruinBarrel(pos: Vec3Tuple, params?: Partial<BarrelParams>, o?: RuinPlacement): this {
    return this.ruin('barrel', pos, params, o);
  }

  /** 牆頂：dir 面的邊界牆上，沿面座標 u0–u1。 */
  crown(dir: ConnectorDir, u0: number, u1: number, params?: Partial<CrownParams>, o: RuinPlacement = {}): this {
    const mid = (this.inner(dir) + (dir === 'N' ? -this.hz : dir === 'S' ? this.hz : dir === 'W' ? -this.hx : this.hx)) / 2;
    const u = (u0 + u1) / 2;
    const ns = dir === 'N' || dir === 'S';
    return this.ruin('crown', ns ? [u, this.H, mid] : [mid, this.H, u], { length: Math.abs(u1 - u0), depth: this.t, ...params }, { ...o, yaw: dirYaw(dir) });
  }

  /** 貼牆的構件（壁龕、盲拱、門廊、裝甲板、旗、藤……）：dir 面內側、沿面座標 u、底邊高度 y。 */
  onWall(kind: string, dir: ConnectorDir, u: number, y: number, params?: DecorItem['params'], o: RuinPlacement = {}): this {
    const w = this.inner(dir);
    return this.ruin(kind, dir === 'N' || dir === 'S' ? [u, y, w] : [w, y, u], params, { ...o, yaw: dirYaw(dir) });
  }

  /** 大階梯飾邊：參數和 ramp() 相同，蓋在同一座坡道上。 */
  stairs(x: number, z: number, width: number, rise: number, run: number, dir: ConnectorDir, base = 0, params?: DecorItem['params'], o: RuinPlacement = {}): this {
    return this.ruin('stairTrim', [x, base, z], { width, rise, run, ...params }, { ...o, yaw: dirYaw(dir) });
  }

  colossus(pos: Vec3Tuple, params?: Partial<ColossusParams>, o?: RuinPlacement): this {
    return this.ruin('colossus', pos, params, o);
  }

  // ── 連接點與外殼 ───────────────────────────────────

  /**
   * 連接點：dir 面上、沿面座標 u（N／S 面為 x，E／W 面為 z）、門口地面高 y、規格 spec。
   */
  door(id: string, dir: ConnectorDir, u: number, y = 0, spec = 'door'): RoomConnector {
    const s = this.cfg.connectors[spec];
    if (!s) throw new Error(`未知的連接點規格 ${spec}`);
    const pos: Vec3Tuple = dir === 'N' ? [u, y, -this.hz] : dir === 'S' ? [u, y, this.hz] : dir === 'W' ? [-this.hx, y, u] : [this.hx, y, u];
    const c: RoomConnector = { id, spec, pos, dir, width: s.width, height: s.height };
    this.connectors.push(c);
    // 每個連接點內側 3 m 一個重生檢查點（面向模組內部）。
    const [dx, dz] = dirVector(dir);
    this.checkpoints.push({ id: `cp-${id}`, pos: [pos[0] - dx * 3, y, pos[2] - dz * 3], yaw: dirYaw(dir) + 180 });
    return c;
  }

  /** 牆面內側平面座標（N／S 為 z，E／W 為 x）。 */
  inner(dir: ConnectorDir): number {
    const t = this.t;
    return dir === 'N' ? -this.hz + t : dir === 'S' ? this.hz - t : dir === 'W' ? -this.hx + t : this.hx - t;
  }

  /** 外殼：地板、四面邊界牆（含門洞）、天頂、門框、基座、壁柱、腰線、簷口。所有連接點要先用 door() 加好。 */
  shell(o: ShellOptions = {}): this {
    const { hx, hz, H, t } = this;
    const floor = o.floor ?? 'cityPaving';
    this.box('floor', floor, [-hx, -1, -hz], [hx, 0, hz]);
    // 天頂：隱形、不進導航網格（玩家不會從模組上方離開）。
    this.box('sky-lid', 'citySkyLid', [-hx, H - 0.2, -hz], [hx, H, hz], { noRender: true, noNav: true });
    for (const d of ['N', 'S', 'W', 'E'] as const) this.faceWall(d, o.walls?.[d] ?? o.wall ?? 'cityFacade', o.cornice ?? 1.2);
    return this;
  }

  private faceWall(d: ConnectorDir, material: LevelMaterialId, cornice: number): void {
    const { hx, hz, H, t } = this;
    // N／S 牆橫跨整個 x；E／W 牆只在 N／S 牆之間（角落不重疊）。
    const ns = d === 'N' || d === 'S';
    const lo = ns ? -hx : -hz + t;
    const hi = ns ? hx : hz - t;
    const plane = ns ? (d === 'N' ? -hz : hz) : d === 'W' ? -hx : hx;
    const inward = ns ? (d === 'N' ? 1 : -1) : d === 'W' ? 1 : -1;
    const a = plane;
    const b = plane + inward * t;
    const span = (u0: number, u1: number, y0: number, y1: number, mat: LevelMaterialId = material, id: string | null = null, flags?: PrimitiveFlags): void => {
      if (u1 - u0 < 1e-6 || y1 - y0 < 1e-6) return;
      const min: Vec3Tuple = ns ? [u0, y0, Math.min(a, b)] : [Math.min(a, b), y0, u0];
      const max: Vec3Tuple = ns ? [u1, y1, Math.max(a, b)] : [Math.max(a, b), y1, u1];
      if (flags) this.box(id, mat, min, max, flags);
      else this.box(id, mat, min, max);
    };
    // 牆面浮雕（M6-03）：貼在牆內側、凸出 depth 公尺的裝飾，無碰撞（跑牆與射擊照舊以牆面計算）。
    const relief = (u0: number, u1: number, y0: number, y1: number, depth: number, mat: LevelMaterialId): void => {
      if (u1 - u0 < 0.02 || y1 - y0 < 0.02 || y1 > H) return;
      const f0 = plane + inward * (t - 0.05);
      const f1 = plane + inward * (t + depth);
      this.deco(null, mat, ns ? [u0, y0, Math.min(f0, f1)] : [Math.min(f0, f1), y0, u0], ns ? [u1, y1, Math.max(f0, f1)] : [Math.max(f0, f1), y1, u1]);
    };
    const opens = this.connectors
      .filter((c) => c.dir === d)
      .map((c) => ({ c, u: ns ? c.pos[0] : c.pos[2] }))
      .sort((p, q) => p.u - q.u);
    let cursor = lo;
    for (const { c, u } of opens) {
      const u0 = u - c.width / 2;
      const u1 = u + c.width / 2;
      span(cursor, u0, 0, H, material, `wall-${d}-${this.seq++}`);
      span(u0, u1, c.pos[1] + c.height, H, material, `lintel-${c.id}`);
      span(u0, u1, 0, c.pos[1], material, `sill-${c.id}`);
      cursor = u1;
      // 門框（M6-03）：石造門柱與門楣、黃銅內緣、門楣上的一盞暖色燈。都在門洞外側，無碰撞。
      const y0 = c.pos[1];
      const y1 = c.pos[1] + c.height;
      const J = 0.6;
      relief(u0 - J, u0 - 0.06, y0, y1 + 0.1, 0.3, 'trimStone');
      relief(u1 + 0.06, u1 + J, y0, y1 + 0.1, 0.3, 'trimStone');
      relief(u0 - J - 0.2, u1 + J + 0.2, y1 + 0.1, y1 + 0.75, 0.4, 'trimStone');
      relief(u0 - J - 0.35, u1 + J + 0.35, y1 + 0.75, y1 + 0.9, 0.5, 'trimDark');
      relief(u0 - 0.06, u0, y0, y1, 0.12, 'trimBrass');
      relief(u1, u1 + 0.06, y0, y1, 0.12, 'trimBrass');
      relief(u0 - 0.06, u1 + 0.06, y1, y1 + 0.06, 0.12, 'trimBrass');
      relief(u - 1.1, u + 1.1, y1 + 0.36, y1 + 0.46, 0.44, 'lampWarm');
    }
    span(cursor, hi, 0, H, material, `wall-${d}-${this.seq++}`);
    // 牆頂簷口：結構色橫帶（略凸出牆面）。
    if (cornice > 0) {
      const f0 = plane + inward * t;
      const f1 = plane + inward * (t + 0.35);
      const min: Vec3Tuple = ns ? [lo, H - cornice, Math.min(f0, f1)] : [Math.min(f0, f1), H - cornice, lo];
      const max: Vec3Tuple = ns ? [hi, H - 0.2, Math.max(f0, f1)] : [Math.max(f0, f1), H - 0.2, hi];
      this.box(`cornice-${d}`, 'cityTrim', min, max);
    }
    if (cornice > 0) relief(lo, hi, H - cornice - 0.35, H - cornice, 0.2, 'trimStone');
    // 牆面分段（M6-03）：石材基座、每 6–10 m 一道壁柱、每 5 m 一道腰線；門洞兩側各留一段。
    const inside = ns ? [lo + t, hi - t] : [lo, hi];
    const top = H - Math.max(cornice, 0.2) - 0.35;
    const G = 1.3;
    const segment = (a0: number, a1: number, y0: number, y1: number): void => {
      if (a1 - a0 < 1.2 || y1 - y0 < 1) return;
      if (y0 < 0.01) relief(a0, a1, 0, 0.75, 0.13, 'trimStone');
      for (let y = 5; y < y1 - 1; y += 5) if (y > y0 + 0.2) relief(a0, a1, y, y + 0.4, 0.13, 'trimStone');
    };
    let cur = inside[0]!;
    for (const { c, u } of opens) {
      const g0 = u - c.width / 2 - G;
      const g1 = u + c.width / 2 + G;
      segment(cur, g0, 0, top);
      segment(g0, g1, c.pos[1] + c.height + 1.2, top);
      if (c.pos[1] > 2) segment(g0, g1, 0, c.pos[1] - 0.8);
      cur = g1;
    }
    segment(cur, inside[1]!, 0, top);
    const n = Math.max(2, Math.round((inside[1]! - inside[0]!) / 8));
    for (let i = 0; i <= n; i++) {
      const u = inside[0]! + 0.55 + ((inside[1]! - inside[0]! - 1.1) * i) / n;
      const door = opens.find(({ c, u: du }) => Math.abs(u - du) < c.width / 2 + G + 0.5);
      if (!door) relief(u - 0.5, u + 0.5, 0, top, 0.2, 'trimStone');
      else relief(u - 0.5, u + 0.5, door.c.pos[1] + door.c.height + 1.2, top, 0.2, 'trimStone');
    }
  }

  /** 高處連接點的門口平台：從邊界面往內 depth（不含牆厚）、寬 = 門寬 + 2 × margin，頂面 = 門口高度。 */
  landing(c: RoomConnector, depth: number, margin = 1, material: LevelMaterialId = 'cityTerrace', thickness = 0.6): this {
    const [dx, dz] = dirVector(c.dir);
    const along = dx === 0;
    const d0 = 0;
    const d1 = this.t + depth;
    const hw = c.width / 2 + margin;
    const y = c.pos[1];
    if (along) {
      const z0 = c.pos[2] - dz * d0;
      const z1 = c.pos[2] - dz * d1;
      this.box(`landing-${c.id}`, material, [c.pos[0] - hw, y - thickness, Math.min(z0, z1)], [c.pos[0] + hw, y, Math.max(z0, z1)]);
    } else {
      const x0 = c.pos[0] - dx * d0;
      const x1 = c.pos[0] - dx * d1;
      this.box(`landing-${c.id}`, material, [Math.min(x0, x1), y - thickness, c.pos[2] - hw], [Math.max(x0, x1), y, c.pos[2] + hw]);
    }
    return this;
  }

  // ── 積木 ───────────────────────────────────────────

  /** 平台（樓板厚 thickness，頂面 y）＋ 邊緣的黃銅收邊（沿 edges 指定的邊）。solid = 從地面實心堆到 y（例如台座）。 */
  terrace(id: string, x0: number, z0: number, x1: number, z1: number, y: number, o: { material?: LevelMaterialId; thickness?: number; solid?: boolean; edges?: ConnectorDir[]; glow?: LevelMaterialId } = {}): this {
    const th = o.solid ? y : (o.thickness ?? 0.6);
    this.box(id, o.material ?? 'cityTerrace', [Math.min(x0, x1), y - th, Math.min(z0, z1)], [Math.max(x0, x1), y, Math.max(z0, z1)]);
    const gm = o.glow ?? 'trimBrass';
    for (const e of o.edges ?? []) {
      const xa = Math.min(x0, x1);
      const xb = Math.max(x0, x1);
      const za = Math.min(z0, z1);
      const zb = Math.max(z0, z1);
      if (e === 'N') this.deco(null, gm, [xa, y - 0.12, za - 0.04], [xb, y - 0.04, za]);
      if (e === 'S') this.deco(null, gm, [xa, y - 0.12, zb], [xb, y - 0.04, zb + 0.04]);
      if (e === 'W') this.deco(null, gm, [xa - 0.04, y - 0.12, za], [xa, y - 0.04, zb]);
      if (e === 'E') this.deco(null, gm, [xb, y - 0.12, za], [xb + 0.04, y - 0.04, zb]);
    }
    return this;
  }

  /** 欄杆（玻璃面板 + 結構扶手，高 1.1 m；有碰撞）：沿 x 或 z 方向的一段。 */
  railing(id: string, axis: 'x' | 'z', from: number, to: number, at: number, y: number): this {
    const a = Math.min(from, to);
    const b = Math.max(from, to);
    if (axis === 'x') {
      this.box(id, 'cityGlass', [a, y, at - 0.04], [b, y + 1.0, at + 0.04]);
      this.deco(null, 'cityTrim', [a, y + 1.0, at - 0.06], [b, y + 1.1, at + 0.06]);
    } else {
      this.box(id, 'cityGlass', [at - 0.04, y, a], [at + 0.04, y + 1.0, b]);
      this.deco(null, 'cityTrim', [at - 0.06, y + 1.0, a], [at + 0.06, y + 1.1, b]);
    }
    return this;
  }

  /**
   * 玻璃天橋：沿 axis 從 from 到 to（另一軸中心 at），頂面 y、寬 width。玻璃樓板（可走）、兩側玻璃欄杆、底下兩道結構樑（可抓鉤）。
   */
  bridge(id: string, axis: 'x' | 'z', from: number, to: number, at: number, y: number, width = 3.2, rails = true): this {
    const a = Math.min(from, to);
    const b = Math.max(from, to);
    const hw = width / 2;
    if (axis === 'x') {
      this.box(`${id}-deck`, 'cityGlass', [a, y - 0.15, at - hw], [b, y, at + hw]);
      for (const s of [-1, 1]) this.box(`${id}-beam${s}`, 'cityTrim', [a, y - 0.75, at + s * hw - (s > 0 ? 0.35 : 0)], [b, y - 0.15, at + s * hw + (s < 0 ? 0.35 : 0)]);
      this.deco(null, 'trimBrass', [a, y - 0.78, at - hw - 0.02], [b, y - 0.7, at - hw + 0.02]);
      this.deco(null, 'trimBrass', [a, y - 0.78, at + hw - 0.02], [b, y - 0.7, at + hw + 0.02]);
      if (rails) {
        this.railing(`${id}-rail-a`, 'x', a, b, at - hw + 0.05, y);
        this.railing(`${id}-rail-b`, 'x', a, b, at + hw - 0.05, y);
      }
    } else {
      this.box(`${id}-deck`, 'cityGlass', [at - hw, y - 0.15, a], [at + hw, y, b]);
      for (const s of [-1, 1]) this.box(`${id}-beam${s}`, 'cityTrim', [at + s * hw - (s > 0 ? 0.35 : 0), y - 0.75, a], [at + s * hw + (s < 0 ? 0.35 : 0), y - 0.15, b]);
      this.deco(null, 'trimBrass', [at - hw - 0.02, y - 0.78, a], [at - hw + 0.02, y - 0.7, b]);
      this.deco(null, 'trimBrass', [at + hw - 0.02, y - 0.78, a], [at + hw + 0.02, y - 0.7, b]);
      if (rails) {
        this.railing(`${id}-rail-a`, 'z', a, b, at - hw + 0.05, y);
        this.railing(`${id}-rail-b`, 'z', a, b, at + hw - 0.05, y);
      }
    }
    return this;
  }

  /**
   * 懸浮軌道：沿 axis 的導軌樑（頂面 y，寬 1.6 m，可站上去、底面可抓鉤），頂面兩側黃銅導軌、每 spacing 公尺一根支柱（到地面 groundY）。
   * pylons = false 時是懸空的磁浮段（兩端靠牆）。
   */
  rail(id: string, axis: 'x' | 'z', from: number, to: number, at: number, y: number, o: { spacing?: number; groundY?: number; pylons?: boolean } = {}): this {
    const a = Math.min(from, to);
    const b = Math.max(from, to);
    const w = 0.8;
    if (axis === 'x') {
      this.box(`${id}-beam`, 'cityTrim', [a, y - 1, at - w], [b, y, at + w]);
      this.deco(null, 'trimBrass', [a, y, at - w], [b, y + 0.05, at - w + 0.12]);
      this.deco(null, 'trimBrass', [a, y, at + w - 0.12], [b, y + 0.05, at + w]);
    } else {
      this.box(`${id}-beam`, 'cityTrim', [at - w, y - 1, a], [at + w, y, b]);
      this.deco(null, 'trimBrass', [at - w, y, a], [at - w + 0.12, y + 0.05, b]);
      this.deco(null, 'trimBrass', [at + w - 0.12, y, a], [at + w, y + 0.05, b]);
    }
    if (o.pylons !== false) {
      const sp = o.spacing ?? 12;
      const n = Math.max(1, Math.floor((b - a) / sp));
      for (let i = 0; i <= n; i++) {
        const u = a + 2 + ((b - a - 4) * i) / Math.max(1, n);
        const x = axis === 'x' ? u : at;
        const z = axis === 'x' ? at : u;
        this.cyl(`${id}-pylon-${i}`, 'cityTrim', x, z, 1.1, o.groundY ?? 0, y - 1, undefined, 16);
      }
    }
    return this;
  }

  /** 列車（裝飾）：沿 a → b 往返。 */
  train(id: string, a: Vec3Tuple, b: Vec3Tuple, speed = 22, cars = 4, phase = 0): this {
    this.trainLines.push({ id, a, b, speed, cars, phase });
    return this;
  }

  /** 淺水池（高起的池緣 + 池底磁磚 + 水面）：池緣有碰撞（高 rim，可當掩體），水面無碰撞。 */
  pool(id: string, x0: number, z0: number, x1: number, z1: number, o: { rim?: number; rimWidth?: number; y?: number } = {}): this {
    const rim = o.rim ?? 0.55;
    const rw = o.rimWidth ?? 0.5;
    const y = o.y ?? 0;
    const xa = Math.min(x0, x1);
    const xb = Math.max(x0, x1);
    const za = Math.min(z0, z1);
    const zb = Math.max(z0, z1);
    this.box(`${id}-rim-n`, 'cityPlanter', [xa, y, za], [xb, y + rim, za + rw]);
    this.box(`${id}-rim-s`, 'cityPlanter', [xa, y, zb - rw], [xb, y + rim, zb]);
    this.box(`${id}-rim-w`, 'cityPlanter', [xa, y, za + rw], [xa + rw, y + rim, zb - rw]);
    this.box(`${id}-rim-e`, 'cityPlanter', [xb - rw, y, za + rw], [xb, y + rim, zb - rw]);
    this.deco(`${id}-tile`, 'cityPool', [xa + rw, y, za + rw], [xb - rw, y + 0.02, zb - rw]);
    this.deco(`${id}-water`, 'cityWater', [xa + rw, y + rim - 0.2, za + rw], [xb - rw, y + rim - 0.16, zb - rw]);
    this.deco(null, 'trimBrass', [xa + rw, y + rim - 0.24, za + rw - 0.02], [xb - rw, y + rim - 0.2, za + rw]);
    return this;
  }

  /** 花台（混凝土台 + 綠籬，可當掩體）：登記掩體站位在 coverSide 側（花台另一側 1 m）。 */
  planter(id: string, x0: number, z0: number, x1: number, z1: number, h = 0.9, coverSide?: ConnectorDir): this {
    const xa = Math.min(x0, x1);
    const xb = Math.max(x0, x1);
    const za = Math.min(z0, z1);
    const zb = Math.max(z0, z1);
    this.box(id, 'cityPlanter', [xa, 0, za], [xb, h, zb]);
    // 綠籬：碰撞是一個盒子，看到的是葉叢（M6-03）。
    this.box(`${id}-hedge`, 'cityFoliage', [xa + 0.15, h, za + 0.15], [xb - 0.15, h + 0.45, zb - 0.15], { noRender: true });
    this.hedge(xa + 0.1, za + 0.1, xb - 0.1, zb - 0.1, h);
    if (coverSide) this.coverAt((xa + xb) / 2, (za + zb) / 2, xb - xa, zb - za, coverSide);
    return this;
  }

  /** 葉叢：一排大小不一的葉團，蓋住 [x0, x1] × [z0, z1]、高約 0.55 m。無碰撞。 */
  hedge(x0: number, z0: number, x1: number, z1: number, y: number): this {
    const rng = new Rng(plantSeed(`${this.id}:hedge:${this.seq}`));
    const w = x1 - x0;
    const d = z1 - z0;
    const long = Math.max(w, d);
    const wide = Math.min(w, d);
    const rowsN = Math.max(1, Math.round(wide / 1.1));
    const n = Math.max(2, Math.round(long / 0.9));
    const blobs = [];
    for (let j = 0; j < rowsN; j++) {
      for (let i = 0; i < n; i++) {
        const a = -long / 2 + (long * (i + 0.5)) / n + rng.range(-0.1, 0.1);
        const b = -wide / 2 + (wide * (j + 0.5)) / rowsN;
        const px = (x0 + x1) / 2 + (w >= d ? a : b);
        const pz = (z0 + z1) / 2 + (w >= d ? b : a);
        const ra = (long / n) * 0.68;
        const rb = (wide / rowsN) * 0.56;
        blobs.push(leafBlob(px, y + 0.12, pz, w >= d ? ra : rb, rng.range(0.32, 0.5), w >= d ? rb : ra, rng));
      }
    }
    return this.prop('cityFoliage', mergeMeshes(blobs), 'hedge');
  }

  /** 裝飾網格（無碰撞、不進導航）。 */
  prop(material: LevelMaterialId, m: PropMesh, kind = 'prop', pos: Vec3Tuple = [0, 0, 0], yaw = 0): this {
    this.P.push(propPrimitive(this.nid(kind), material, m, pos, yaw));
    return this;
  }

  /** 掩體塊（厚鋼板，底座與頂蓋略凸出）：中心 (x, z)、尺寸、高；coverSide = 站位在掩體的哪一側。 */
  cover(id: string, x: number, z: number, w: number, d: number, h: number, coverSide?: ConnectorDir, y = 0): this {
    this.box(id, 'cover', [x - w / 2, y, z - d / 2], [x + w / 2, y + h, z + d / 2]);
    // 底座、頂蓋與側肋：凸出 5 cm，讓輪廓有層次。
    const o = 0.05;
    this.deco(null, 'trimDark', [x - w / 2 - o, y, z - d / 2 - o], [x + w / 2 + o, y + 0.16, z + d / 2 + o]);
    this.deco(null, 'trimDark', [x - w / 2 - o, y + h - 0.12, z - d / 2 - o], [x + w / 2 + o, y + h + 0.015, z + d / 2 + o]);
    const ribs = Math.max(1, Math.round(Math.max(w, d) / 1.6));
    for (let i = 0; i <= ribs; i++) {
      const u = -0.5 + i / ribs;
      if (w >= d) this.deco(null, 'trimDark', [x + u * (w - 0.18) - 0.09, y + 0.16, z - d / 2 - o * 0.7], [x + u * (w - 0.18) + 0.09, y + h - 0.12, z + d / 2 + o * 0.7]);
      else this.deco(null, 'trimDark', [x - w / 2 - o * 0.7, y + 0.16, z + u * (d - 0.18) - 0.09], [x + w / 2 + o * 0.7, y + h - 0.12, z + u * (d - 0.18) + 0.09]);
    }
    if (coverSide) this.coverAt(x, z, w, d, coverSide, y);
    return this;
  }

  /** 登記掩體站位：在掩體 (x, z, w, d) 的 side 側 0.9 m。 */
  coverAt(x: number, z: number, w: number, d: number, side: ConnectorDir, y = 0): this {
    const [dx, dz] = dirVector(side);
    const pos: Vec3Tuple = [x + dx * (w / 2 + 0.9), y, z + dz * (d / 2 + 0.9)];
    // yaw：掩體相對於站位的方向（站位在 side 側，掩體在反方向）。
    this.coverPoints.push({ pos, yaw: dirYaw(side) + 180 });
    return this;
  }

  /** 懸浮車（可當掩體）：沿 axis 的長車身。 */
  vehicle(id: string, x: number, z: number, axis: 'x' | 'z', coverSide?: ConnectorDir, y = 0): this {
    const L = 4.4;
    const W = 2;
    const sx = axis === 'x' ? L : W;
    const sz = axis === 'x' ? W : L;
    this.box(`${id}-body`, 'cityTrim', [x - sx / 2, y + 0.35, z - sz / 2], [x + sx / 2, y + 1.15, z + sz / 2], { noRender: true });
    this.box(`${id}-cab`, 'cityGlass', [x - sx / 2 + (axis === 'x' ? 1 : 0.2), y + 1.15, z - sz / 2 + (axis === 'x' ? 0.2 : 1)], [x + sx / 2 - (axis === 'x' ? 1 : 0.2), y + 1.75, z + sz / 2 - (axis === 'x' ? 0.2 : 1)], { noRender: true });
    // 外觀（M6-03）：流線車身、深色底盤、座艙與前後燈。車頭朝 +X（axis = x）或 −Z。
    const yaw = axis === 'x' ? 0 : 90;
    const at: Vec3Tuple = [x, y, z];
    this.prop('cityTrain', hullMesh([[-2.2, 0.62, 0.6, 0.95], [-1.9, 0.92, 0.48, 1.12], [-0.4, 1, 0.45, 1.16], [1.2, 0.98, 0.45, 1.08], [1.95, 0.84, 0.48, 0.92], [2.2, 0.6, 0.55, 0.76]], 0.16), 'car', at, yaw);
    this.prop('trimDark', hullMesh([[-1.8, 0.78, 0.3, 0.5], [0, 0.86, 0.28, 0.5], [1.8, 0.74, 0.3, 0.5]], 0.08), 'car', at, yaw);
    this.prop('trimDark', hullMesh([[-1.55, 0.62, 1.05, 1.2], [-0.9, 0.74, 1.05, 1.68], [0.35, 0.72, 1.05, 1.7], [1.35, 0.6, 1, 1.12]], 0.14), 'car', at, yaw);
    this.prop('lampWarm', hullMesh([[2.12, 0.5, 0.66, 0.7], [2.2, 0.48, 0.66, 0.7]], 0.01), 'car', at, yaw);
    this.prop('glowOrange', hullMesh([[-2.21, 0.5, 0.78, 0.82], [-2.14, 0.52, 0.78, 0.82]], 0.01), 'car', at, yaw);
    if (coverSide) this.coverAt(x, z, sx, sz, coverSide, y);
    return this;
  }

  /** 室內的高樓量體（帷幕牆，可跑牆）：從 y0 到 y1，頂上加簷口。 */
  tower(id: string, x0: number, z0: number, x1: number, z1: number, y1: number, y0 = 0, material: LevelMaterialId = 'cityFacade'): this {
    const xa = Math.min(x0, x1);
    const xb = Math.max(x0, x1);
    const za = Math.min(z0, z1);
    const zb = Math.max(z0, z1);
    this.box(id, material, [xa, y0, za], [xb, y1, zb]);
    if (y1 - y0 > 4) this.box(`${id}-crown`, 'cityTrim', [xa - 0.25, y1 - 0.8, za - 0.25], [xb + 0.25, y1, zb + 0.25]);
    this.deco(null, 'trimBrass', [xa - 0.27, y1 - 0.86, za - 0.27], [xb + 0.27, y1 - 0.8, zb + 0.27]);
    return this;
  }

  /** 玻璃雨遮（無碰撞的玻璃面 + 結構框）。 */
  canopy(id: string, x0: number, z0: number, x1: number, z1: number, y: number): this {
    const xa = Math.min(x0, x1);
    const xb = Math.max(x0, x1);
    const za = Math.min(z0, z1);
    const zb = Math.max(z0, z1);
    this.deco(`${id}-glass`, 'cityGlass', [xa, y, za], [xb, y + 0.08, zb]);
    this.box(`${id}-frame-n`, 'cityTrim', [xa, y - 0.25, za], [xb, y, za + 0.2]);
    this.box(`${id}-frame-s`, 'cityTrim', [xa, y - 0.25, zb - 0.2], [xb, y, zb]);
    return this;
  }

  /** 全息招牌：看板 + 背後的深色框（無碰撞）。yaw：0 = 字面朝 +Z。 */
  sign(text: string, sub: string | undefined, pos: Vec3Tuple, yaw: number, height = 1.6, color: number = SIGN.main): this {
    const l: LevelLabel = { text, pos, yaw, height, color };
    if (sub) l.sub = sub;
    this.labels.push(l);
    return this;
  }

  /** 抓鉤點（發光的碎晶，碰撞為 1 m 立方）＋ 選擇性的吊桿（往上到 rodTop）。 */
  grapple(id: string, x: number, y: number, z: number, rodTop?: number): this {
    // 碰撞是 1 m 的盒子；看到的是一枚碎晶與外圈的金屬環（M6-03）。
    this.box(`grapple-${id}`, 'grapple', [x - 0.5, y - 0.5, z - 0.5], [x + 0.5, y + 0.5, z + 0.5], { noRender: true });
    this.P.push(...grappleVisuals(`grapple-${id}`, [x, y, z]));
    if (rodTop !== undefined && rodTop > y + 0.6) this.box(`grapple-${id}-rod`, 'cityTrim', [x - 0.07, y + 0.5, z - 0.07], [x + 0.07, rodTop, z + 0.07]);
    this.grappleAnchors.push({ id, pos: [x, y, z] });
    return this;
  }

  /**
   * 跑牆面板：貼在 dir 面的牆內側（厚 0.25 m，塗裝裝甲板），沿面座標 u0 → u1、高 y0 → y1；登記跑牆面標記。
   */
  runPanel(id: string, dir: ConnectorDir, u0: number, u1: number, y0: number, y1: number): this {
    const f = this.inner(dir);
    const inward = dir === 'N' || dir === 'W' ? 1 : -1;
    const g = f + inward * 0.25;
    const ua = Math.min(u0, u1);
    const ub = Math.max(u0, u1);
    if (dir === 'N' || dir === 'S') {
      this.box(`run-${id}`, 'cityRunWall', [ua, y0, Math.min(f, g)], [ub, y1, Math.max(f, g)]);
      this.wallRunSurfaces.push({ id, a: [ua, y0, g], b: [ub, y0, g], height: y1 - y0 });
    } else {
      this.box(`run-${id}`, 'cityRunWall', [Math.min(f, g), y0, ua], [Math.max(f, g), y1, ub]);
      this.wallRunSurfaces.push({ id, a: [g, y0, ua], b: [g, y0, ub], height: y1 - y0 });
    }
    return this;
  }

  /** 跑牆面標記（牆面本身已經是可跑牆的材質，例如高樓立面）。 */
  runMark(id: string, a: Vec3Tuple, b: Vec3Tuple, height: number): this {
    this.wallRunSurfaces.push({ id, a, b, height });
    return this;
  }

  /** 遭遇戰生成點（群組、地面點）。 */
  spawn(group: string, x: number, z: number, y = 0): this {
    this.enemySpawns.push({ group, pos: [x, y, z] });
    return this;
  }

  loot(id: string, kind: LootSpotKind, pos: Vec3Tuple, access?: ('grapple' | 'wallrun' | 'jump')[]): this {
    const l: LootSpot = { id, kind, pos };
    if (access) l.access = access;
    this.lootSpots.push(l);
    // 寶物點的台座（隱藏點加橘色發光圈，提示「這裡有東西」）。
    if (kind === 'secret') this.cyl(null, 'glowOrange', pos[0], pos[2], 1.6, pos[1], pos[1] + 0.04, { noCollide: true }, 24);
    return this;
  }

  zone(id: string, name: string, min: Vec3Tuple, max: Vec3Tuple, spawn?: { pos: Vec3Tuple; yaw: number }): this {
    const z: Zone = {
      id,
      name,
      pos: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
      size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
    };
    if (spawn) z.spawn = spawn;
    this.zones.push(z);
    return this;
  }

  /** 導航連結（地面敵人跳上／跳下）。 */
  link(id: string, start: Vec3Tuple, end: Vec3Tuple, bidirectional = true): this {
    this.navLinks.push({ id, start, end, bidirectional });
    return this;
  }

  // ── 完成 ───────────────────────────────────────────

  /** 貼牆的看板往內推，露在壁柱（凸出 0.2 m）與腰線前面（M6-03）。 */
  private mountSigns(): void {
    const off = this.t + 0.34;
    for (const l of this.labels) {
      const y = ((l.yaw % 360) + 360) % 360;
      // yaw 0 = 字面朝 +Z（掛在北牆）、180 = 南牆、90 = 西牆、270 = 東牆。
      if (y === 0 && l.pos[2] < -this.hz + off) l.pos = [l.pos[0], l.pos[1], -this.hz + off];
      else if (y === 180 && l.pos[2] > this.hz - off) l.pos = [l.pos[0], l.pos[1], this.hz - off];
      else if (y === 90 && l.pos[0] < -this.hx + off) l.pos = [-this.hx + off, l.pos[1], l.pos[2]];
      else if (y === 270 && l.pos[0] > this.hx - off) l.pos = [this.hx - off, l.pos[1], l.pos[2]];
    }
  }

  build(meta: RoomMeta): RoomModule {
    this.mountSigns();
    const first = this.connectors[0];
    let spawn = meta.spawn;
    if (!spawn && first) {
      const [dx, dz] = dirVector(first.dir);
      spawn = { pos: [first.pos[0] - dx * 3, first.pos[1], first.pos[2] - dz * 3], yaw: dirYaw(first.dir) + 180 };
    }
    const spawnPoints: SpawnPoint[] = spawn ? [{ id: 'start', pos: spawn.pos, yaw: spawn.yaw }] : [];
    const zones = this.zones.length > 0 ? this.zones : [];
    const all: Zone = {
      id: 'room',
      name: meta.name,
      pos: [0, this.H / 2, 0],
      size: [this.size[0] - 0.01, this.H, this.size[2] - 0.01],
      ...(spawn ? { spawn } : {}),
    };
    const m: RoomModule = {
      id: this.id,
      name: meta.name,
      version: 1,
      biome: this.biome,
      kind: meta.kind,
      size: this.size,
      connectors: this.connectors,
      tags: meta.tags,
      primitives: this.P,
      spawnPoints,
      checkpoints: this.checkpoints,
      killVolumes: [],
      zones: [...zones, all],
      labels: this.labels,
      navLinks: this.navLinks,
      enemySpawns: this.enemySpawns,
      coverPoints: this.coverPoints,
      lootSpots: this.lootSpots,
      grappleAnchors: this.grappleAnchors,
      wallRunSurfaces: this.wallRunSurfaces,
      floorLevels: [...meta.floorLevels].sort((a, b) => a - b),
      encounterBudget: meta.encounterBudget,
      flyHeight: meta.flyHeight ?? [5, 9],
    };
    if (this.trainLines.length > 0) m.trainLines = this.trainLines;
    if (this.decor.length > 0) m.decor = this.decor;
    return m;
  }
}
