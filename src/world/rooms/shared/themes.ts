// 共用房型（M6-04）的生態區主題：同一個房型在四個生態區用各自的編寫工具、地標、掩體、機關與名稱。
// 幾何骨架在 rooms.ts；這裡只決定「放什麼」。所有積木都登記在各區的 RoomKit 子類別上，驗證規則與手工房間相同。
import type { Vec3Tuple } from '@/world/LevelData';
import type { ConnectorDir, RoomKitConfig } from '@/world/rooms/RoomFormat';
import type { CoolantKit } from '@/world/rooms/coolantCore/kit';
import { COOLANT_THEME, coolantKit } from '@/world/rooms/coolantCore/theme';
import { GardenKit } from '@/world/rooms/domeGarden/kit';
import type { ForgeKit } from '@/world/rooms/forgeWorks/kit';
import { FORGE_THEME, forgeKit } from '@/world/rooms/forgeWorks/theme';
import type { RoomKit } from '@/world/rooms/RoomKit';
import { SKY_THEME, skyKit } from '@/world/rooms/skyCity/theme';
import type { SharedRoomKey } from '@/world/rooms/shared/params';
import { CLASSIC_THEME, type RoomTheme } from '@/world/rooms/theme';

/** 門、牆、牆頂、方柱、主角與地面見 RoomTheme（M7-09）；還沒改版的生態區展開 CLASSIC_THEME，外觀和 M6-03 相同。 */
export interface SharedTheme<K extends RoomKit = RoomKit> extends RoomTheme<K> {
  biome: string;
  make(id: string, size: Vec3Tuple, cfg?: RoomKitConfig): K;
  /** 地標：實心、直徑約 d、高 h，中心 (x, z)、底面 y。 */
  landmark(k: K, id: string, x: number, z: number, d: number, h: number, y?: number): void;
  /** 低掩體（約 3.6 × 1.6 m、1.1–1.4 m 高）。 */
  low(k: K, id: string, x: number, z: number, axis: 'x' | 'z', side: ConnectorDir, y?: number): void;
  /** 高掩體（2.8 m，擋視線）。 */
  high(k: K, id: string, x: number, z: number, w: number, d: number, side: ConnectorDir, y?: number): void;
  /** 地面機關（矩形範圍；晴空市區沒有機關，放地面標線）。 */
  hazard(k: K, id: string, x0: number, z0: number, x1: number, z1: number): void;
  /** 骨架完成後的裝飾（無碰撞）。 */
  dress?(k: K, key: SharedRoomKey): void;
  /** 房間名稱與看板副標。 */
  names: Record<SharedRoomKey, readonly [string, string]>;
}

const CITY: SharedTheme = {
  ...SKY_THEME,
  biome: 'skyCity',
  make: (id, size, cfg) => skyKit(id, size, cfg),
  landmark(k, id, x, z, d, h, y = 0) {
    // 紀念碑：石座、方碑、銅環。
    k.cyl(`${id}-base`, 'cityPlanter', x, z, d, y, y + 1, undefined, 24);
    k.cyl(null, 'trimBrass', x, z, d + 0.06, y + 0.86, y + 0.96, { noCollide: true }, 24);
    k.box(`${id}-stele`, 'trimStone', [x - d * 0.2, y + 1, z - d * 0.2], [x + d * 0.2, y + h, z + d * 0.2]);
    k.box(`${id}-cap`, 'cityTrim', [x - d * 0.24, y + h - 0.5, z - d * 0.24], [x + d * 0.24, y + h, z + d * 0.24]);
    k.deco(null, 'trimBrass', [x - d * 0.21, y + h * 0.6, z - d * 0.21], [x + d * 0.21, y + h * 0.6 + 0.25, z + d * 0.21]);
  },
  low(k, id, x, z, axis, side, y = 0) {
    if (y > 0) k.cover(id, x, z, axis === 'x' ? 3.4 : 1.1, axis === 'x' ? 1.1 : 3.4, 1.1, side, y);
    else k.planter(id, x - (axis === 'x' ? 1.8 : 0.8), z - (axis === 'x' ? 0.8 : 1.8), x + (axis === 'x' ? 1.8 : 0.8), z + (axis === 'x' ? 0.8 : 1.8), 0.9, side);
  },
  high(k, id, x, z, w, d, side, y = 0) {
    // 售貨亭／機房：實牆、腰線、出挑的頂蓋。
    k.box(id, 'cityTrim', [x - w / 2, y, z - d / 2], [x + w / 2, y + 2.8, z + d / 2]);
    k.deco(null, 'cityAccent', [x - w / 2 - 0.25, y + 2.5, z - d / 2 - 0.25], [x + w / 2 + 0.25, y + 2.66, z + d / 2 + 0.25]);
    k.deco(null, 'trimStone', [x - w / 2 - 0.04, y, z - d / 2 - 0.04], [x + w / 2 + 0.04, y + 0.3, z + d / 2 + 0.04]);
    k.deco(null, 'trimBrass', [x - w / 2 - 0.02, y + 1.1, z - d / 2 - 0.02], [x + w / 2 + 0.02, y + 1.18, z + d / 2 + 0.02]);
    k.coverAt(x, z, w, d, side, y);
  },
  hazard(k, id, x0, z0, x1, z1) {
    k.deco(`${id}-inlay`, 'trimBrass', [x0, 0, z0], [x1, 0.012, z1]);
    k.deco(null, 'cityTerrace', [x0 + 0.12, 0, z0 + 0.12], [x1 - 0.12, 0.02, z1 - 0.12]);
  },
  names: {
    hangar: ['環港機庫', '七號泊位・裝卸中'],
    overlook: ['雲梯觀景台', '前方：第三街區'],
    colonnade: ['拱柱長廊', '步行區'],
    cross: ['雙層路口', '上層車道 ←→'],
    descent: ['天階', '往下層街區'],
    mound: ['紀念碑廣場', '建城百年'],
    split: ['河岸街', '高低差 3 m'],
    stacks: ['貨運中轉站', '貨架勿攀爬'],
    theatre: ['露天劇場', '本日停演'],
    spire: ['鐘塔廣場', 'LUMA·RA 舊市政廳'],
    steps: ['三階大道', '國會前'],
    islands: ['雙塔橋', '中央航道'],
    coil: ['環塔天井', '↑ 頂層 18 m'],
    crypt: ['市立金庫', '授權人員限定'],
    hall: ['守衛長廊', '前方：守門者'],
  },
};

const COOLANT: SharedTheme<CoolantKit> = {
  ...COOLANT_THEME,
  biome: 'coolantCore',
  make: (id, size, cfg) => coolantKit(id, size, cfg),
  landmark: (k, id, x, z, d, h, y = 0) => void k.tank(id, x, z, d, h, y),
  low: (k, id, x, z, axis, side, y = 0) => void k.pump(id, x, z, axis, side, y),
  high: (k, id, x, z, w, d, side, y = 0) => void k.rack(id, x, z, w, d, side, y),
  hazard: (k, id, x0, z0, x1, z1) => void k.ice(id, x0, z0, x1, z1),
  names: {
    hangar: ['低溫機庫', '泊位除霜中'],
    overlook: ['壓力艙觀景台', '前方：第二循環'],
    colonnade: ['導管長廊', '管內 −120 °C'],
    cross: ['分流路口', '上層：主幹管'],
    descent: ['洩洪階', '往低壓區'],
    mound: ['蓄冷台', '核心溫度穩定'],
    split: ['雙壓艙', '高壓側 +3 m'],
    stacks: ['冷櫃陣列', '櫃門勿開'],
    theatre: ['監控講堂', '值班交接'],
    spire: ['主冷凝塔', '第一循環'],
    steps: ['三級沉降池', '由上往下排'],
    islands: ['雙泵平台', '中央排水道'],
    coil: ['螺旋冷井', '↑ 頂層 18 m'],
    crypt: ['樣本冷藏庫', '授權人員限定'],
    hall: ['霜柱大廳', '前方：霜脈'],
  },
};

const FORGE: SharedTheme<ForgeKit> = {
  ...FORGE_THEME,
  biome: 'forgeWorks',
  make: (id, size, cfg) => forgeKit(id, size, cfg),
  landmark: (k, id, x, z, d, h, y = 0) => void k.crucible(id, x, z, d, h, y),
  low: (k, id, x, z, axis, side, y = 0) => void k.machine(id, x, z, axis, side, y),
  high: (k, id, x, z, w, d, side, y = 0) => void k.mold(id, x, z, w, d, side, y),
  hazard: (k, id, x0, z0, x1, z1) => void k.molten(id, x0, z0, x1, z1),
  names: {
    hangar: ['礦船機庫', '卸礦區・注意高溫'],
    overlook: ['爐頂觀景台', '前方：鑄造線'],
    colonnade: ['耐火長廊', '限速通行'],
    cross: ['天車路口', '上層：吊運道'],
    descent: ['出渣階', '往爐底'],
    mound: ['澆鑄台', '高溫作業'],
    split: ['雙線工段', '精煉側 +3 m'],
    stacks: ['模具庫', '勿堆高'],
    theatre: ['點工場', '班前會議'],
    spire: ['主高爐', '一號爐・運轉中'],
    steps: ['三級爐床', '由上往下流'],
    islands: ['雙爐平台', '中央渣道'],
    coil: ['煙道天井', '↑ 頂層 18 m'],
    crypt: ['合金庫', '授權人員限定'],
    hall: ['鑄像長廊', '前方：鑄核'],
  },
};

const GARDEN: SharedTheme<GardenKit> = {
  ...CLASSIC_THEME,
  biome: 'domeGarden',
  make: (id, size, cfg) => new GardenKit(id, size, cfg),
  landmark(k, id, x, z, d, h, y = 0) {
    k.pod(id, x, z, Math.min(d, 4.4), Math.min(h, 6.5), undefined, y);
  },
  low: (k, id, x, z, axis, side, y = 0) => void k.bed(id, x - (axis === 'x' ? 1.8 : 0.8), z - (axis === 'x' ? 0.8 : 1.8), x + (axis === 'x' ? 1.8 : 0.8), z + (axis === 'x' ? 0.8 : 1.8), 0.8, side, y),
  high: (k, id, x, z, w, d, side, y = 0) => void k.shelf(id, x, z, w, d, side, y),
  hazard: (k, id, x0, z0, x1, z1) => void k.spores(id, (x0 + x1) / 2, (z0 + z1) / 2, Math.min(3.4, (Math.min(x1 - x0, z1 - z0) / 2))),
  dress(k, key) {
    // 玻璃拱頂（有橫樑或屋架的房間不加）、牆頂垂下的藤、牆腳的蕨叢。蕨叢長在該處最高的地面上（低於 10 m 的實心平台也算）。
    if (key === 'mound' || key === 'split' || key === 'stacks' || key === 'theatre' || key === 'spire' || key === 'islands' || key === 'cross') k.dome(k.H * 0.62);
    const ground = (x: number, z: number): number => {
      let y = 0;
      for (const p of k.P) {
        if (p.type !== 'box' || p.flags?.noCollide || !p.size) continue;
        const top = p.pos[1] + p.size[1] / 2;
        if (top > y && top < 10 && Math.abs(x - p.pos[0]) < p.size[0] / 2 && Math.abs(z - p.pos[2]) < p.size[2] / 2) y = top;
      }
      return y;
    };
    const wx = k.hx - 1.5;
    const wz = k.hz - 1.5;
    const top = k.H - 1.6;
    // 北牆中央留給看板。
    for (const u of [-0.78, -0.5, 0.56, 0.82]) {
      k.hang(u * wx, -wz, top - 7 - 3 * Math.abs(u), top, 2.4, 0.3, 7);
      k.hang(-u * wx, wz, top - 5 - 4 * Math.abs(u), top, 2.4, 0.3, 6);
    }
    for (const s of [-1, 1]) for (const u of [-0.6, 0.1, 0.7]) k.hang(s * wx, u * s * wz, top - 6 - 3 * Math.abs(u), top, 0.3, 2.6, 7);
    const spots: [number, number][] = [[-wx + 0.4, -wz + 0.4], [wx - 0.4, -wz + 0.4], [-wx + 0.4, wz - 0.4], [wx - 0.4, wz - 0.4], [-wx + 0.2, wz * 0.45], [wx - 0.2, -wz * 0.4]];
    for (const [x, z] of spots) k.fern(x, z, 1.3, 1, ground(x, z), z < 0 ? 'gardenLeafLight' : 'gardenLeaf');
  },
  names: {
    hangar: ['種子船塢', '檢疫中・請勿觸摸'],
    overlook: ['林冠觀景台', '前方：第二溫室'],
    colonnade: ['藤廊', '授粉季'],
    cross: ['棧橋路口', '上層：林冠步道'],
    descent: ['梯田步道', '往低地溫室'],
    mound: ['母樹台', '請輕聲'],
    split: ['雙層苗圃', '高床 +3 m'],
    stacks: ['育苗庫', '濕度 82 %'],
    theatre: ['植物學講堂', '今日：食蟲植物'],
    spire: ['溫室主塔', '第一穹頂'],
    steps: ['三層梯田', '灌溉中'],
    islands: ['雙島花圃', '中央水道'],
    coil: ['攀藤天井', '↑ 頂層 18 m'],
    crypt: ['種源庫', '授權人員限定'],
    hall: ['神木長廊', '前方：主機'],
  },
};

export const SHARED_THEMES = { skyCity: CITY, coolantCore: COOLANT, forgeWorks: FORGE, domeGarden: GARDEN } as const;
