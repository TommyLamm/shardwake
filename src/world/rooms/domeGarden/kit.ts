// 穹頂花園的編寫工具（M5-04c）：沿用 RoomKit 的積木，輸出時把市區材質換成花園的材質（GARDEN_MATERIAL_MAP），
// 並加上這一區的積木：溫室穹頂、樹、蕨叢、垂藤、花台、種子架、溫室艙，以及三種機關（彈射藤蔓、孢子霧、移動平台；同時登記標記）。
// 植物與穹頂在這裡只登記位置（有碰撞的部分照舊建立），外觀由 theme.ts 換成聖林的構件（M7-12）。
//
// 植物的規則（tests/sacred-grove.test.ts 檢查）：葉子全部無碰撞；樹冠只放在牆邊、角落或飛行敵人的高度以上，貼地的草不超過 0.35 m——
// 戰鬥空間的視線不被葉子擋住，看得到敵人的輪廓與弱點。
import type { LevelMaterialId } from '@/world/MaterialDefs';
import type { Vec3Tuple } from '@/world/LevelData';
import { launchVelocity, type MoverMarker, type SporeCloud, type VineMarker } from '@/hazards/gardenHazards';
import { ROOM_KIT_CONFIG, type ConnectorDir, type RoomKitConfig, type RoomModule } from '@/world/rooms/RoomFormat';
import { RoomKit, type RoomMeta } from '@/world/rooms/RoomKit';
import type { RoomTheme } from '@/world/rooms/theme';

/** 市區材質 → 穹頂花園材質（表面類型與跑牆、抓鉤旗標一致，玩法不變）。生成器的隱藏平台與競技場也用這張表。 */
export const GARDEN_MATERIAL_MAP: Readonly<Partial<Record<string, LevelMaterialId>>> = {
  cityPaving: 'gardenFloor',
  cityTerrace: 'gardenDeck',
  cityFacade: 'gardenWall',
  cityHall: 'gardenHall',
  cityFacadeFar: 'gardenWallFar',
  cityRunWall: 'gardenRunWall',
  cityTrim: 'gardenTrim',
  cityTrimFar: 'gardenTrimFar',
  cityGlass: 'gardenGlass',
  cityPool: 'gardenPool',
  cityWater: 'gardenWater',
  cityPlanter: 'gardenPlanter',
  cityFoliage: 'gardenLeaf',
  cityAccent: 'gardenAccent',
  trimStone: 'gardenPlanter',
};

/** 樹冠的樹種（flora.ts 的 LeafKind）：闊葉、嫩葉、花樹、金葉。 */
export type TreeLeaf = 'broad' | 'fine' | 'bloom' | 'gold';

/** 登記過的樹：樹幹的碰撞圓柱 id、中心、底面高、樹冠中心離底面多高、樹幹直徑、樹冠半徑與高。 */
export interface TreeMark {
  id: string;
  x: number;
  y: number;
  z: number;
  h: number;
  d: number;
  r: number;
  ch: number;
  leaf: TreeLeaf;
}

/** 彈道標記用的重力（與 MOVEMENT_CONFIG.gravity 的預設相同；只影響標記點的位置）。 */
const ARC_GRAVITY = 24;

export class GardenKit extends RoomKit {
  readonly vines: VineMarker[] = [];
  readonly sporeClouds: SporeCloud[] = [];
  readonly movers: MoverMarker[] = [];
  readonly trees: TreeMark[] = [];
  readonly ferns: { x: number; y: number; z: number; r: number }[] = [];
  readonly hangs: { x: number; z: number; y0: number; y1: number; w: number; d: number; n: number }[] = [];
  /** 種子架、溫室艙的碰撞方塊（圓柱）id。 */
  readonly shelves = new Set<string>();
  readonly pods: string[] = [];
  /** 溫室穹頂：起拱高與拱肋的間距。 */
  vaultAt: { y0: number; spacing: number } | null = null;

  constructor(id: string, size: Vec3Tuple, cfg: RoomKitConfig = ROOM_KIT_CONFIG, theme?: RoomTheme) {
    super(id, size, cfg, 'domeGarden', theme);
  }

  // ── 穹頂 ───────────────────────────────────────────

  /** 溫室穹頂：沿 z 的筒形拱（起拱高 y0，拱頂在天頂下 0.7 m），每 spacing 公尺一道結構拱肋。沒有碰撞。 */
  dome(y0: number, spacing = 8): this {
    this.vaultAt = { y0, spacing };
    return this;
  }

  // ── 植物 ───────────────────────────────────────────

  /** 樹：實心樹幹（直徑 d、高到樹冠）、樹冠（半徑 r、中心高 y + h、高 ch）。 */
  tree(id: string, x: number, z: number, o: { d?: number; h: number; r: number; ch?: number; y?: number; leaf?: TreeLeaf }): this {
    const y = o.y ?? 0;
    const d = o.d ?? 0.7;
    const ch = o.ch ?? o.r * 1.3;
    this.cyl(id, 'gardenBark', x, z, d, y, y + o.h - ch * 0.2, undefined, 12);
    this.trees.push({ id, x, y, z, h: o.h, d, r: o.r, ch, leaf: o.leaf ?? 'broad' });
    return this;
  }

  /** 蕨叢（貼地）。 */
  fern(x: number, z: number, r = 1, y = 0): this {
    this.ferns.push({ x, y, z, r });
    return this;
  }

  /** 垂藤：從 y1 垂下。 */
  hang(x: number, z: number, y0: number, y1: number, spreadX: number, spreadZ: number, n = 6): this {
    this.hangs.push({ x, z, y0, y1, w: spreadX, d: spreadZ, n });
    return this;
  }

  /** 花台（實心、可當掩體）：石槽高 h，花與蕨最多再高 0.45 m。 */
  bed(id: string, x0: number, z0: number, x1: number, z1: number, h = 0.8, coverSide?: ConnectorDir, y = 0): this {
    const xa = Math.min(x0, x1);
    const xb = Math.max(x0, x1);
    const za = Math.min(z0, z1);
    const zb = Math.max(z0, z1);
    this.box(id, 'cityPlanter', [xa, y, za], [xb, y + h, zb]);
    if (coverSide) this.coverAt((xa + xb) / 2, (za + zb) / 2, xb - xa, zb - za, coverSide, y);
    return this;
  }

  /** 種子架（高掩體，擋視線）：高 2.5 m。 */
  shelf(id: string, x: number, z: number, w: number, d: number, coverSide?: ConnectorDir, y = 0): this {
    this.box(id, 'cityTrim', [x - w / 2, y, z - d / 2], [x + w / 2, y + 2.5, z + d / 2]);
    this.shelves.add(id);
    if (coverSide) this.coverAt(x, z, w, d, coverSide, y);
    return this;
  }

  /** 溫室艙（圓柱艙體 + 結構頂，可抓鉤）。 */
  pod(id: string, x: number, z: number, diameter: number, height: number, coverSide?: ConnectorDir, y = 0): this {
    this.cyl(id, 'cityPlanter', x, z, diameter, y, y + 1, undefined, 24);
    this.cyl(`${id}-glass`, 'cityGlass', x, z, diameter - 0.2, y + 1, y + height - 0.5, undefined, 24);
    this.cyl(`${id}-cap`, 'cityTrim', x, z, diameter + 0.2, y + height - 0.5, y + height, undefined, 24);
    this.pods.push(id);
    if (coverSide) this.coverAt(x, z, diameter, diameter, coverSide, y);
    return this;
  }

  // ── 機關 ───────────────────────────────────────────

  /** 彈射藤蔓：弧線標記與落點圈；登記 VineMarker。花苞由 GardenHazardVisuals 畫。 */
  vine(id: string, pos: Vec3Tuple, target: Vec3Tuple, time: number, radius = 1.1): this {
    const [x, y, z] = pos;
    // 落點：同色的圈（中間是地板色）。
    const [tx, ty, tz] = target;
    this.cyl(`vine-${id}-land-0`, 'lampCool', tx, tz, 2.2, ty, ty + 0.03, { noCollide: true }, 28);
    this.cyl(`vine-${id}-land-1`, 'cityTerrace', tx, tz, 1.9, ty, ty + 0.04, { noCollide: true }, 28);
    this.cyl(`vine-${id}-land-2`, 'lampCool', tx, tz, 0.5, ty, ty + 0.05, { noCollide: true }, 16);
    // 弧線：沿彈道的小光點（指出方向與高度）。
    const v = launchVelocity({ x, y, z }, target, time, ARC_GRAVITY);
    for (let i = 1; i <= 5; i++) {
      const t = (time * i) / 6;
      const px = x + v.x * t;
      const py = y + v.y * t - (ARC_GRAVITY / 2) * t * t + 0.9;
      const pz = z + v.z * t;
      this.deco(`vine-${id}-arc-${i}`, 'lampCool', [px - 0.06, py - 0.06, pz - 0.06], [px + 0.06, py + 0.06, pz + 0.06]);
    }
    this.vines.push({ id: `vine-${id}`, pos, radius, target, time });
    return this;
  }

  /** 孢子霧：地面的警示圈（剛好是判定範圍）；菌叢由主題放，霧由 GardenHazardVisuals 畫。登記 SporeCloud。 */
  spores(id: string, x: number, z: number, radius: number, y = 0, height = 2.6): this {
    this.cyl(`spore-${id}-rim`, 'glowOrange', x, z, radius * 2, y, y + 0.02, { noCollide: true }, 40);
    this.cyl(`spore-${id}-bed`, y > 0 ? 'cityTerrace' : 'cityPaving', x, z, radius * 2 - 0.16, y, y + 0.025, { noCollide: true }, 40);
    this.sporeClouds.push({ id: `spore-${id}`, pos: [x, y, z], radius, height });
    return this;
  }

  /** 移動平台：頂面中心 from ↔ to。平台本身由 MoverSystem 建立；這裡登記標記，並沿路線放導引點（兩端大、中間小）。 */
  mover(id: string, from: Vec3Tuple, to: Vec3Tuple, travel: number, o: { size?: Vec3Tuple; dwell?: number; phase?: number } = {}): this {
    const size = o.size ?? [3, 0.4, 3];
    const n = Math.max(2, Math.round(Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) / 2.2));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const [x, y, z] = [0, 1, 2].map((k) => from[k]! + (to[k]! - from[k]!) * t) as [number, number, number];
      const r = i === 0 || i === n ? 0.12 : 0.05;
      const top = y - size[1] - 0.92;
      this.deco(`mover-${id}-path-${i}`, 'glowOrange', [x - r, top - r * 2, z - r], [x + r, top, z + r]);
    }
    this.movers.push({ id: `mover-${id}`, from, to, size, travel, dwell: o.dwell ?? 1.5, phase: o.phase ?? 0 });
    return this;
  }

  override build(meta: RoomMeta): RoomModule {
    for (const p of this.P) p.material = GARDEN_MATERIAL_MAP[p.material] ?? p.material;
    const m = super.build(meta);
    if (this.vines.length > 0) m.vines = this.vines;
    if (this.sporeClouds.length > 0) m.sporeClouds = this.sporeClouds;
    if (this.movers.length > 0) m.movers = this.movers;
    return m;
  }
}
