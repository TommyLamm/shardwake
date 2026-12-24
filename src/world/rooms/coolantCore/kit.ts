// 冷卻核心的編寫工具（M5-04a）：沿用 RoomKit 的積木，輸出時把市區材質換成冷卻核心的材質（COOLANT_MATERIAL_MAP），
// 並加上這一區的積木：冷卻槽、泵浦、冷櫃、結冰地面與液氮噴口（同時登記機關標記）。
import type { LevelMaterialId } from '@/world/MaterialDefs';
import type { Vec3Tuple } from '@/world/LevelData';
import type { IceZone, VentMarker } from '@/hazards/roomHazards';
import { ROOM_KIT_CONFIG, dirVector, type ConnectorDir, type RoomKitConfig, type RoomModule } from '@/world/rooms/RoomFormat';
import { RoomKit, type RoomMeta } from '@/world/rooms/RoomKit';
import type { RoomTheme } from '@/world/rooms/theme';

/** 市區材質 → 冷卻核心材質（表面類型與跑牆、抓鉤旗標一致，玩法不變）。生成器的隱藏平台與競技場也用這張表。 */
export const COOLANT_MATERIAL_MAP: Readonly<Partial<Record<string, LevelMaterialId>>> = {
  cityPaving: 'coolFloor',
  cityTerrace: 'coolDeck',
  cityFacade: 'coolWall',
  cityHall: 'coolHall',
  cityFacadeFar: 'coolWallFar',
  cityRunWall: 'coolRunWall',
  cityTrim: 'coolTrim',
  cityTrimFar: 'coolTrimFar',
  cityGlass: 'coolGlass',
  cityPool: 'coolBasin',
  cityWater: 'coolLiquid',
  cityPlanter: 'coolCurb',
  cityFoliage: 'coolFrost',
  cityAccent: 'coolAccent',
  trimStone: 'coolTrim',
};

export type VentDir = ConnectorDir | 'U';

export class CoolantKit extends RoomKit {
  readonly iceZones: IceZone[] = [];
  readonly vents: VentMarker[] = [];

  constructor(id: string, size: Vec3Tuple, cfg: RoomKitConfig = ROOM_KIT_CONFIG, theme?: RoomTheme) {
    super(id, size, cfg, 'coolantCore', theme);
  }

  /** 結冰地面：薄冰層（無碰撞，地板照舊）＋ 兩側結霜的邊；登記 IceZone。 */
  ice(id: string, x0: number, z0: number, x1: number, z1: number, y = 0): this {
    this.deco(`ice-${id}`, 'coolIce', [x0, y, z0], [x1, y + 0.03, z1]);
    const w = 0.25;
    this.deco(null, 'coolFrost', [x0, y, z0], [x1, y + 0.05, z0 + w]);
    this.deco(null, 'coolFrost', [x0, y, z1 - w], [x1, y + 0.05, z1]);
    this.deco(null, 'coolFrost', [x0, y, z0 + w], [x0 + w, y + 0.05, z1 - w]);
    this.deco(null, 'coolFrost', [x1 - w, y, z0 + w], [x1, y + 0.05, z1 - w]);
    this.iceZones.push({ id: `ice-${id}`, pos: [(x0 + x1) / 2, y, (z0 + z1) / 2], size: [x1 - x0, 1, z1 - z0] });
    return this;
  }

  /** 液氮噴口：噴嘴（無碰撞）、警示圈；dir = 'U' 往上，或水平方向。(x, y, z) = 噴嘴口。 */
  vent(id: string, x: number, y: number, z: number, dir: VentDir, length: number, radius: number, phase: number): this {
    if (dir === 'U') {
      this.cyl(null, 'glowOrange', x, z, radius * 2 + 0.2, y, y + 0.05, { noCollide: true }, 24);
      this.cyl(null, 'coolTrim', x, z, radius * 2 - 0.1, y, y + 0.08, { noCollide: true }, 24);
      this.cyl(null, 'coolFrost', x, z, radius * 0.9, y, y + 0.14, { noCollide: true }, 16);
      this.vents.push({ id: `vent-${id}`, pos: [x, y + 0.1, z], dir: [0, 1, 0], length, radius, phase });
      return this;
    }
    const [dx, dz] = dirVector(dir);
    const h = 0.7;
    const t = 0.18;
    const min: Vec3Tuple = [x - (dx !== 0 ? (dx < 0 ? t : 0) : h), y - h, z - (dz !== 0 ? (dz < 0 ? t : 0) : h)];
    const max: Vec3Tuple = [x + (dx !== 0 ? (dx > 0 ? t : 0) : h), y + h, z + (dz !== 0 ? (dz > 0 ? t : 0) : h)];
    this.deco(null, 'coolTrim', min, max);
    this.deco(null, 'glowOrange', [min[0] - (dx === 0 ? 0.08 : 0), y + h, min[2] - (dz === 0 ? 0.08 : 0)], [max[0] + (dx === 0 ? 0.08 : 0), y + h + 0.1, max[2] + (dz === 0 ? 0.08 : 0)]);
    this.vents.push({ id: `vent-${id}`, pos: [x + dx * t, y, z + dz * t], dir: [dx, 0, dz], length, radius, phase });
    return this;
  }

  /** 冷卻槽：圓柱槽體、結構環頂（可抓鉤）、發光液位環與底部結霜。 */
  tank(id: string, x: number, z: number, diameter: number, height: number, y = 0): this {
    this.cyl(id, 'coolTank', x, z, diameter, y, y + height - 0.6, undefined, 28);
    this.cyl(`${id}-crown`, 'coolTrim', x, z, diameter + 0.3, y + height - 0.6, y + height, undefined, 28);
    this.cyl(null, 'trimBrass', x, z, diameter + 0.06, y + height * 0.62, y + height * 0.62 + 0.12, { noCollide: true }, 28);
    this.cyl(null, 'coolFrost', x, z, diameter + 0.12, y, y + 0.3, { noCollide: true }, 28);
    return this;
  }

  /** 泵浦機組（低掩體）：長 3.6 m、寬 1.6 m、高 1.3 m。 */
  pump(id: string, x: number, z: number, axis: 'x' | 'z', coverSide?: ConnectorDir, y = 0): this {
    const sx = axis === 'x' ? 3.6 : 1.6;
    const sz = axis === 'x' ? 1.6 : 3.6;
    this.box(id, 'coolTrim', [x - sx / 2, y, z - sz / 2], [x + sx / 2, y + 1.3, z + sz / 2]);
    this.deco(null, 'coolTank', [x - sx / 2 + 0.3, y + 1.3, z - sz / 2 + 0.3], [x + sx / 2 - 0.3, y + 1.6, z + sz / 2 - 0.3]);
    this.deco(null, 'trimBrass', [x - sx / 2 - 0.02, y + 0.9, z - sz / 2 - 0.02], [x + sx / 2 + 0.02, y + 1.0, z + sz / 2 + 0.02]);
    this.deco(null, 'coolAccent', [x - sx / 2 - 0.01, y + 0.1, z - sz / 2 - 0.01], [x + sx / 2 + 0.01, y + 0.22, z + sz / 2 + 0.01]);
    if (coverSide) this.coverAt(x, z, sx, sz, coverSide, y);
    return this;
  }

  /** 冷櫃（高掩體，擋視線）：高 2.8 m、門縫發光。 */
  rack(id: string, x: number, z: number, w: number, d: number, coverSide?: ConnectorDir, y = 0): this {
    this.box(id, 'coolTrim', [x - w / 2, y, z - d / 2], [x + w / 2, y + 2.8, z + d / 2]);
    this.deco(null, 'coolFrost', [x - w / 2 - 0.03, y + 2.6, z - d / 2 - 0.03], [x + w / 2 + 0.03, y + 2.86, z + d / 2 + 0.03]);
    for (const h of [0.7, 1.4, 2.1]) this.deco(null, 'trimBrass', [x - w / 2 - 0.02, y + h, z - d / 2 - 0.02], [x + w / 2 + 0.02, y + h + 0.05, z + d / 2 + 0.02]);
    if (coverSide) this.coverAt(x, z, w, d, coverSide, y);
    return this;
  }

  override build(meta: RoomMeta): RoomModule {
    for (const p of this.P) p.material = COOLANT_MATERIAL_MAP[p.material] ?? p.material;
    const m = super.build(meta);
    if (this.iceZones.length > 0) m.iceZones = this.iceZones;
    if (this.vents.length > 0) m.vents = this.vents;
    return m;
  }
}