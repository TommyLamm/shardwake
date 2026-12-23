// 穹頂花園的編寫工具（M5-04c）：沿用 RoomKit 的積木，輸出時把市區材質換成花園的材質（GARDEN_MATERIAL_MAP），
// 並加上這一區的積木：玻璃拱頂、樹、蕨叢、花叢、垂藤，以及三種機關（彈射藤蔓、孢子霧、移動平台；同時登記標記）。
//
// 植物的規則（tests/dome-garden.test.ts 檢查）：葉子全部無碰撞；樹冠只放在牆邊、角落或飛行敵人的高度以上，貼地的植物不超過 1.3 m——
// 戰鬥空間的視線不被葉子擋住，看得到敵人的輪廓與弱點。
import type { LevelMaterialId } from '@/world/MaterialDefs';
import type { TrimeshPrimitive, Vec3Tuple } from '@/world/LevelData';
import { Rng } from '@/core/Rng';
import { launchVelocity, type MoverMarker, type SporeCloud, type VineMarker } from '@/hazards/gardenHazards';
import { ROOM_KIT_CONFIG, type ConnectorDir, type RoomKitConfig, type RoomModule } from '@/world/rooms/RoomFormat';
import { RoomKit, type RoomMeta } from '@/world/rooms/RoomKit';
import { crown, fern, hangingVines, leafBlob, mergeMeshes, plantSeed, vault, vaultPoint, type PlantMesh } from '@/world/rooms/domeGarden/plants';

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

type LeafMaterial = 'gardenLeaf' | 'gardenLeafLight' | 'gardenBloom';

/** 彈道標記用的重力（與 MOVEMENT_CONFIG.gravity 的預設相同；只影響標記點的位置）。 */
const ARC_GRAVITY = 24;

export class GardenKit extends RoomKit {
  readonly vines: VineMarker[] = [];
  readonly sporeClouds: SporeCloud[] = [];
  readonly movers: MoverMarker[] = [];
  private plantSeq = 0;

  constructor(id: string, size: Vec3Tuple, cfg: RoomKitConfig = ROOM_KIT_CONFIG) {
    super(id, size, cfg, 'domeGarden');
  }

  private rng(): Rng {
    return new Rng(plantSeed(`${this.id}:${this.plantSeq}`));
  }

  /** 植物網格（無碰撞、不進導航網格）。 */
  private mesh(material: LevelMaterialId, m: PlantMesh, kind: string): this {
    const p: TrimeshPrimitive = { id: `${kind}-${this.plantSeq++}`, type: 'trimesh', material, pos: [0, 0, 0], vertices: m.vertices, indices: m.indices, ...(m.normals ? { normals: m.normals } : {}), flags: { noCollide: true, noNav: true } };
    this.P.push(p);
    return this;
  }

  // ── 穹頂 ───────────────────────────────────────────

  /** 玻璃拱頂：沿 z 的筒形穹頂（起拱高 y0，拱頂在天頂下 0.7 m）＋ 每 spacing 公尺一道結構拱肋。全部無碰撞。 */
  dome(y0: number, spacing = 8): this {
    const hw = this.hx - this.t - 0.1;
    const hz = this.hz - this.t - 0.1;
    const y1 = this.H - 0.7;
    const segs = 12;
    this.mesh('gardenGlass', vault(hw, y0, y1, -hz, hz, segs), 'dome');
    const n = Math.max(1, Math.round((hz * 2) / spacing));
    for (let k = 0; k <= n; k++) {
      const z = -hz + 0.2 + ((hz * 2 - 0.4) * k) / n;
      for (let i = 0; i < segs; i++) {
        const [ax, ay] = vaultPoint(hw - 0.2, y0, y1 - 0.2, i / segs);
        const [bx, by] = vaultPoint(hw - 0.2, y0, y1 - 0.2, (i + 1) / segs);
        const len = Math.hypot(bx - ax, by - ay);
        this.P.push({
          id: `rib-${k}-${i}`,
          type: 'box',
          material: 'gardenTrim',
          pos: [(ax + bx) / 2, (ay + by) / 2, z],
          size: [len, 0.22, 0.3],
          rot: [0, 0, (Math.atan2(by - ay, bx - ax) * 180) / Math.PI],
          flags: { noCollide: true, noNav: true },
        });
      }
    }
    return this;
  }

  // ── 植物 ───────────────────────────────────────────

  /** 樹：實心樹幹（直徑 d、高到樹冠）、樹冠（半徑 r、中心高 y + h、高 ch）。material 可換嫩葉或花樹。 */
  tree(id: string, x: number, z: number, o: { d?: number; h: number; r: number; ch?: number; y?: number; material?: LeafMaterial }): this {
    const y = o.y ?? 0;
    const d = o.d ?? 0.7;
    const ch = o.ch ?? o.r * 1.3;
    this.cyl(id, 'gardenBark', x, z, d, y, y + o.h - ch * 0.2, undefined, 12);
    return this.mesh(o.material ?? 'gardenLeaf', crown(x, y + o.h, z, o.r, ch, this.rng()), 'crown');
  }

  /** 蕨叢（貼地）。 */
  fern(x: number, z: number, r = 1, h = 0.8, y = 0, material: LeafMaterial = 'gardenLeafLight'): this {
    return this.mesh(material, fern(x, y, z, r, h, this.rng()), 'fern');
  }

  /** 垂藤：從 y1 垂下。 */
  hang(x: number, z: number, y0: number, y1: number, spreadX: number, spreadZ: number, n = 6): this {
    return this.mesh('gardenLeaf', hangingVines(x, z, y0, y1, spreadX, spreadZ, n, this.rng()), 'hang');
  }

  /** 花圃：植栽槽（實心、可當掩體）＋ 低矮的葉團與花。總高 h + 0.45。 */
  bed(id: string, x0: number, z0: number, x1: number, z1: number, h = 0.8, coverSide?: ConnectorDir, y = 0): this {
    const xa = Math.min(x0, x1);
    const xb = Math.max(x0, x1);
    const za = Math.min(z0, z1);
    const zb = Math.max(z0, z1);
    this.box(id, 'cityPlanter', [xa, y, za], [xb, y + h, zb]);
    const rng = this.rng();
    const w = xb - xa;
    const d = zb - za;
    const n = Math.max(2, Math.round(Math.max(w, d) / 1.1));
    const leaves: PlantMesh[] = [];
    const blooms: PlantMesh[] = [];
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n;
      const px = w >= d ? xa + w * u : (xa + xb) / 2;
      const pz = w >= d ? (za + zb) / 2 : za + d * u;
      const rx = w >= d ? w / n / 2 + 0.1 : w / 2 - 0.12;
      const rz = w >= d ? d / 2 - 0.12 : d / n / 2 + 0.1;
      leaves.push(leafBlob(px, y + h + 0.05, pz, Math.min(rx, w / 2), 0.36, Math.min(rz, d / 2), rng));
      if (i % 2 === 0) blooms.push(leafBlob(px + rng.range(-0.15, 0.15), y + h + 0.32, pz + rng.range(-0.15, 0.15), 0.2, 0.12, 0.2, rng));
    }
    this.mesh('gardenLeaf', mergeMeshes(leaves), 'bed-leaf');
    this.mesh('gardenBloom', mergeMeshes(blooms), 'bed-bloom');
    if (coverSide) this.coverAt((xa + xb) / 2, (za + zb) / 2, w, d, coverSide, y);
    return this;
  }

  /** 育苗架（高掩體，擋視線）：三層層架、生長燈條與層間的嫩葉；高 2.8 m。 */
  shelf(id: string, x: number, z: number, w: number, d: number, coverSide?: ConnectorDir, y = 0): this {
    this.box(id, 'cityTrim', [x - w / 2, y, z - d / 2], [x + w / 2, y + 2.5, z + d / 2]);
    const rng = this.rng();
    const leaves: PlantMesh[] = [];
    const n = Math.max(2, Math.round(Math.max(w, d) / 1.2));
    for (const h of [0.75, 1.6, 2.5]) {
      this.deco(null, 'trimBrass', [x - w / 2 - 0.02, y + h - 0.16, z - d / 2 - 0.02], [x + w / 2 + 0.02, y + h - 0.11, z + d / 2 + 0.02]);
      if (h < 2.5) continue;
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n - 0.5;
        leaves.push(leafBlob(x + (w >= d ? w * u : 0), y + h + 0.05, z + (w >= d ? 0 : d * u), w >= d ? w / n / 2 : w / 2 - 0.05, 0.28, w >= d ? d / 2 - 0.05 : d / n / 2, rng));
      }
    }
    this.mesh('gardenLeafLight', mergeMeshes(leaves), 'shelf-leaf');
    if (coverSide) this.coverAt(x, z, w, d, coverSide, y);
    return this;
  }

  /** 溫室艙（圓柱玻璃艙體 + 結構頂，可抓鉤）：裡面一叢蕨。 */
  pod(id: string, x: number, z: number, diameter: number, height: number, coverSide?: ConnectorDir, y = 0): this {
    this.cyl(id, 'cityPlanter', x, z, diameter, y, y + 1, undefined, 24);
    this.cyl(`${id}-glass`, 'cityGlass', x, z, diameter - 0.2, y + 1, y + height - 0.5, undefined, 24);
    this.cyl(`${id}-cap`, 'cityTrim', x, z, diameter + 0.2, y + height - 0.5, y + height, undefined, 24);
    this.cyl(null, 'trimBrass', x, z, diameter + 0.06, y + 0.86, y + 0.94, { noCollide: true }, 24);
    this.mesh('gardenLeafLight', fern(x, y + 1, z, diameter * 0.4, 1.2, this.rng(), 9), 'pod-fern');
    if (coverSide) this.coverAt(x, z, diameter, diameter, coverSide, y);
    return this;
  }

  // ── 機關 ───────────────────────────────────────────

  /** 彈射藤蔓：盤繞的墊子（發光圈）、弧線標記、落點圈；登記 VineMarker。 */
  vine(id: string, pos: Vec3Tuple, target: Vec3Tuple, time: number, radius = 1.1): this {
    const [x, y, z] = pos;
    this.cyl(null, 'gardenLeafLight', x, z, radius * 2, y, y + 0.06, { noCollide: true }, 20);
    this.cyl(null, 'lampCool', x, z, radius * 1.5, y, y + 0.08, { noCollide: true }, 20);
    this.cyl(null, 'gardenLeaf', x, z, radius * 1.25, y, y + 0.1, { noCollide: true }, 20);
    this.fern(x, z, radius * 1.35, 0.5, y, 'gardenLeaf');
    // 落點：同色的圈（中間是地板色）。
    const [tx, ty, tz] = target;
    this.cyl(null, 'lampCool', tx, tz, 2.2, ty, ty + 0.03, { noCollide: true }, 28);
    this.cyl(null, 'gardenDeck', tx, tz, 1.9, ty, ty + 0.04, { noCollide: true }, 28);
    this.cyl(null, 'lampCool', tx, tz, 0.5, ty, ty + 0.05, { noCollide: true }, 16);
    // 弧線：沿彈道的小光點（指出方向與高度）。
    const v = launchVelocity({ x, y, z }, target, time, ARC_GRAVITY);
    for (let i = 1; i <= 5; i++) {
      const t = (time * i) / 6;
      const px = x + v.x * t;
      const py = y + v.y * t - (ARC_GRAVITY / 2) * t * t + 0.9;
      const pz = z + v.z * t;
      this.deco(null, 'lampCool', [px - 0.06, py - 0.06, pz - 0.06], [px + 0.06, py + 0.06, pz + 0.06]);
    }
    this.vines.push({ id: `vine-${id}`, pos, radius, target, time });
    return this;
  }

  /** 孢子霧：地面一圈孢子菇與警示圈；霧由 GardenHazardVisuals 畫。登記 SporeCloud。 */
  spores(id: string, x: number, z: number, radius: number, y = 0, height = 2.6): this {
    this.cyl(null, 'glowOrange', x, z, radius * 2, y, y + 0.02, { noCollide: true }, 40);
    this.cyl(null, y > 0 ? 'gardenDeck' : 'gardenFloor', x, z, radius * 2 - 0.16, y, y + 0.025, { noCollide: true }, 40);
    const rng = this.rng();
    const caps: PlantMesh[] = [];
    for (let i = 0; i < 6; i++) {
      const a = ((i + rng.range(-0.3, 0.3)) / 6) * Math.PI * 2;
      const d = i === 0 ? 0 : radius * rng.range(0.35, 0.8);
      const s = rng.range(0.16, 0.3);
      caps.push(leafBlob(x + Math.cos(a) * d, y + s, z + Math.sin(a) * d, s * 1.3, s * 0.7, s * 1.3, rng));
    }
    this.mesh('gardenBloom', mergeMeshes(caps), 'spore-caps');
    this.sporeClouds.push({ id: `spore-${id}`, pos: [x, y, z], radius, height });
    return this;
  }

  /** 移動平台：頂面中心 from ↔ to。平台本身由 MoverSystem 建立；這裡只登記標記與路線兩端的光點。 */
  mover(id: string, from: Vec3Tuple, to: Vec3Tuple, travel: number, o: { size?: Vec3Tuple; dwell?: number; phase?: number } = {}): this {
    const size = o.size ?? [3, 0.4, 3];
    for (const p of [from, to]) this.deco(null, 'glowOrange', [p[0] - 0.12, p[1] - size[1] - 0.3, p[2] - 0.12], [p[0] + 0.12, p[1] - size[1] - 0.06, p[2] + 0.12]);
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
