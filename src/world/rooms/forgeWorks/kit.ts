// 熔爐工區的編寫工具（M5-04b）：沿用 RoomKit 的積木，輸出時把市區材質換成熔爐工區的材質（FORGE_MATERIAL_MAP），
// 並加上這一區的積木：坩堝、機台、模具架、熔融地面、輸送帶與液壓機（同時登記機關標記）。
import type { LevelMaterialId } from '@/world/MaterialDefs';
import type { Vec3Tuple } from '@/world/LevelData';
import type { BeltZone, MoltenZone, PressMarker } from '@/hazards/forgeMarkers';
import { ROOM_KIT_CONFIG, dirVector, type ConnectorDir, type RoomKitConfig, type RoomModule } from '@/world/rooms/RoomFormat';
import { RoomKit, type RoomMeta } from '@/world/rooms/RoomKit';
import type { RoomTheme } from '@/world/rooms/theme';

/** 市區材質 → 熔爐工區材質（表面類型與跑牆、抓鉤旗標一致，玩法不變）。生成器的隱藏平台與競技場也用這張表。 */
export const FORGE_MATERIAL_MAP: Readonly<Partial<Record<string, LevelMaterialId>>> = {
  cityPaving: 'forgeFloor',
  cityTerrace: 'forgeDeck',
  cityFacade: 'forgeWall',
  cityHall: 'forgeHall',
  cityFacadeFar: 'forgeWallFar',
  cityRunWall: 'forgeRunWall',
  cityTrim: 'forgeTrim',
  cityTrimFar: 'forgeTrimFar',
  cityGlass: 'forgeGlass',
  cityPool: 'forgeBasin',
  cityWater: 'forgeGlass',
  cityPlanter: 'forgeCurb',
  cityFoliage: 'forgeSlag',
  cityAccent: 'forgeAccent',
  trimStone: 'forgeTrim',
};

export class ForgeKit extends RoomKit {
  readonly moltenZones: MoltenZone[] = [];
  readonly belts: BeltZone[] = [];
  readonly presses: PressMarker[] = [];

  constructor(id: string, size: Vec3Tuple, cfg: RoomKitConfig = ROOM_KIT_CONFIG, theme?: RoomTheme) {
    super(id, size, cfg, 'forgeWorks', theme);
  }

  /** 熔融地面：發光的薄層（無碰撞，地板照舊）、發光框線與外圍的警示帶；登記 MoltenZone（範圍 = 框線內）。 */
  molten(id: string, x0: number, z0: number, x1: number, z1: number, y = 0): this {
    this.deco(`molten-${id}`, 'forgeMolten', [x0, y, z0], [x1, y + 0.03, z1]);
    const ring = (mat: LevelMaterialId, inner: number, outer: number, h: number): void => {
      this.deco(null, mat, [x0 - outer, y, z0 - outer], [x1 + outer, y + h, z0 - inner]);
      this.deco(null, mat, [x0 - outer, y, z1 + inner], [x1 + outer, y + h, z1 + outer]);
      this.deco(null, mat, [x0 - outer, y, z0 - inner], [x0 - inner, y + h, z1 + inner]);
      this.deco(null, mat, [x1 + inner, y, z0 - inner], [x1 + outer, y + h, z1 + inner]);
    };
    ring('glowMolten', 0, 0.12, 0.06);
    ring('hazard', 0.12, 0.5, 0.02);
    this.moltenZones.push({ id: `molten-${id}`, pos: [(x0 + x1) / 2, y, (z0 + z1) / 2], size: [x1 - x0, 1, z1 - z0] });
    return this;
  }

  /** 輸送帶：深色帶面、兩側的白色護條與兩端滾輪（無碰撞，地板照舊）；箭頭由 ForgeHazardVisuals 畫。 */
  belt(id: string, x0: number, z0: number, x1: number, z1: number, dir: ConnectorDir, speed = 2.6, y = 0): this {
    const [dx, dz] = dirVector(dir);
    this.deco(`belt-${id}`, 'forgeBelt', [x0, y, z0], [x1, y + 0.04, z1]);
    const w = 0.18;
    if (dx !== 0) {
      this.deco(`belt-${id}-rail-1`, 'forgeAccent', [x0, y, z0 - w], [x1, y + 0.07, z0]);
      this.deco(`belt-${id}-rail-2`, 'forgeAccent', [x0, y, z1], [x1, y + 0.07, z1 + w]);
      this.deco(`belt-${id}-rail-3`, 'forgeTrim', [x0 - 0.3, y, z0 - w], [x0, y + 0.06, z1 + w]);
      this.deco(`belt-${id}-rail-4`, 'forgeTrim', [x1, y, z0 - w], [x1 + 0.3, y + 0.06, z1 + w]);
    } else {
      this.deco(`belt-${id}-rail-1`, 'forgeAccent', [x0 - w, y, z0], [x0, y + 0.07, z1]);
      this.deco(`belt-${id}-rail-2`, 'forgeAccent', [x1, y, z0], [x1 + w, y + 0.07, z1]);
      this.deco(`belt-${id}-rail-3`, 'forgeTrim', [x0 - w, y, z0 - 0.3], [x1 + w, y + 0.06, z0]);
      this.deco(`belt-${id}-rail-4`, 'forgeTrim', [x0 - w, y, z1], [x1 + w, y + 0.06, z1 + 0.3]);
    }
    this.belts.push({ id: `belt-${id}`, pos: [(x0 + x1) / 2, y, (z0 + z1) / 2], size: [x1 - x0, 1, z1 - z0], dir: [dx, 0, dz], speed });
    return this;
  }

  /**
   * 液壓機：懸吊的機座（壓板縮在裡面，由 ForgeHazards 移動）、吊桿（到 rodTop）與地面的警示框。
   * 機座底面離地 travel 公尺；四周 PRESS_CLEARANCE 內不能有其他碰撞體（validateForgeHazards 檢查）。
   */
  press(id: string, x: number, z: number, w: number, d: number, phase: number, y = 0, travel = 3.4, rodTop = this.H - 0.2): this {
    const top = y + travel * 2 + 1.2;
    const e = 0.15;
    this.box(`press-${id}`, 'forgeMachine', [x - w / 2 - e, y + travel + 0.02, z - d / 2 - e], [x + w / 2 + e, top, z + d / 2 + e]);
    this.box(`press-${id}-crown`, 'forgeTrim', [x - w / 2 - 0.35, top - 0.7, z - d / 2 - 0.35], [x + w / 2 + 0.35, top, z + d / 2 + 0.35]);
    if (rodTop > top + 0.2) this.box(`press-${id}-rod`, 'forgeTrim', [x - 0.45, top, z - 0.45], [x + 0.45, rodTop, z + 0.45]);
    this.deco(null, 'glowMolten', [x - w / 2 - e - 0.03, y + travel + 0.12, z - d / 2 - e - 0.03], [x + w / 2 + e + 0.03, y + travel + 0.24, z + d / 2 + e + 0.03]);
    const o = 0.35;
    this.deco(`press-${id}-frame-1`, 'hazard', [x - w / 2 - o, y, z - d / 2 - o], [x + w / 2 + o, y + 0.02, z - d / 2]);
    this.deco(`press-${id}-frame-2`, 'hazard', [x - w / 2 - o, y, z + d / 2], [x + w / 2 + o, y + 0.02, z + d / 2 + o]);
    this.deco(`press-${id}-frame-3`, 'hazard', [x - w / 2 - o, y, z - d / 2], [x - w / 2, y + 0.02, z + d / 2]);
    this.deco(`press-${id}-frame-4`, 'hazard', [x + w / 2, y, z - d / 2], [x + w / 2 + o, y + 0.02, z + d / 2]);
    this.deco(null, 'forgeTrim', [x - w / 2, y, z - d / 2], [x + w / 2, y + 0.03, z + d / 2]);
    this.presses.push({ id: `press-${id}`, pos: [x, y, z], size: [w, travel, d], phase });
    return this;
  }

  /** 坩堝：白色圓柱、結構環頂（可抓鉤）、熔融液位環。 */
  crucible(id: string, x: number, z: number, diameter: number, height: number, y = 0): this {
    this.cyl(id, 'forgeMachine', x, z, diameter, y, y + height - 0.6, undefined, 28);
    this.cyl(`${id}-crown`, 'forgeTrim', x, z, diameter + 0.3, y + height - 0.6, y + height, undefined, 28);
    this.cyl(null, 'glowMolten', x, z, diameter + 0.06, y + height * 0.7, y + height * 0.7 + 0.16, { noCollide: true }, 28);
    this.cyl(null, 'forgeTrim', x, z, diameter + 0.12, y, y + 0.4, { noCollide: true }, 28);
    return this;
  }

  /** 機台（低掩體）：長 3.6 m、寬 1.6 m、高 1.3 m。 */
  machine(id: string, x: number, z: number, axis: 'x' | 'z', coverSide?: ConnectorDir, y = 0): this {
    const sx = axis === 'x' ? 3.6 : 1.6;
    const sz = axis === 'x' ? 1.6 : 3.6;
    this.box(id, 'forgeMachine', [x - sx / 2, y, z - sz / 2], [x + sx / 2, y + 1.3, z + sz / 2]);
    this.deco(null, 'forgeTrim', [x - sx / 2 + 0.25, y + 1.3, z - sz / 2 + 0.25], [x + sx / 2 - 0.25, y + 1.5, z + sz / 2 - 0.25]);
    this.deco(null, 'forgeAccent', [x - sx / 2 - 0.01, y + 0.95, z - sz / 2 - 0.01], [x + sx / 2 + 0.01, y + 1.1, z + sz / 2 + 0.01]);
    this.deco(null, 'forgeTrim', [x - sx / 2 - 0.02, y, z - sz / 2 - 0.02], [x + sx / 2 + 0.02, y + 0.2, z + sz / 2 + 0.02]);
    if (coverSide) this.coverAt(x, z, sx, sz, coverSide, y);
    return this;
  }

  /** 模具架（高掩體，擋視線）：高 2.8 m。 */
  mold(id: string, x: number, z: number, w: number, d: number, coverSide?: ConnectorDir, y = 0): this {
    this.box(id, 'forgeTrim', [x - w / 2, y, z - d / 2], [x + w / 2, y + 2.8, z + d / 2]);
    this.deco(null, 'forgeMachine', [x - w / 2 - 0.03, y + 0.3, z - d / 2 - 0.03], [x + w / 2 + 0.03, y + 1.2, z + d / 2 + 0.03]);
    this.deco(null, 'forgeMachine', [x - w / 2 - 0.03, y + 1.5, z - d / 2 - 0.03], [x + w / 2 + 0.03, y + 2.4, z + d / 2 + 0.03]);
    this.deco(null, 'glowMolten', [x - w / 2 - 0.02, y + 1.32, z - d / 2 - 0.02], [x + w / 2 + 0.02, y + 1.38, z + d / 2 + 0.02]);
    if (coverSide) this.coverAt(x, z, w, d, coverSide, y);
    return this;
  }

  override build(meta: RoomMeta): RoomModule {
    for (const p of this.P) p.material = FORGE_MATERIAL_MAP[p.material] ?? p.material;
    const m = super.build(meta);
    if (this.moltenZones.length > 0) m.moltenZones = this.moltenZones;
    if (this.belts.length > 0) m.belts = this.belts;
    if (this.presses.length > 0) m.presses = this.presses;
    return m;
  }
}
