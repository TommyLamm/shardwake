// 武器原型資料表（M2-01）：9 種原型的範本（weapons/archetypes.ts 的 WeaponDef）、顯示名稱與各數值的擲骰範圍。
// 純資料：最終數值 = 範圍內插（擲骰值 0 → lo、1 → hi）。物品只存擲骰值，所以改這裡的範圍會套用到舊物品（M2-04 存檔）。
//
// 數值（StatId）與套用方式：
// - damage   絕對值：每顆彈丸（投射物直擊）的 1 級傷害；範圍傷害依同比例縮放。再乘物品等級曲線（config.ts）。
// - fireRate 絕對值：RPM（連發為每輪節奏；射速爬升為滿速）。
// - capacity 絕對值：彈匣發數（過熱式為「到過熱的發數」）；capacityStep 取整的倍數（連發 3）。
// - reload / handling / accuracy / stability / range：倍率（× 範本數值），lo 為最差、hi 為最好。
//   reload：換彈（逐發、散熱）時間；handling：掏收槍、開鏡、衝刺轉射擊時間；accuracy：散布；stability：後座；range：衰減距離。
import {
  ALL_ARCHETYPES,
  ASSAULT_RIFLE,
  BEAM_GUN,
  BURST_RIFLE,
  HAND_CANNON,
  MACHINE_GUN,
  PLASMA_LAUNCHER,
  RAIL_SNIPER,
  SCATTER_SHOTGUN,
  SMG,
} from '@/weapons/archetypes';
import type { WeaponDef } from '@/weapons/WeaponDef';

export type ArchetypeId =
  | 'assaultRifle'
  | 'shotgun'
  | 'handCannon'
  | 'railSniper'
  | 'plasmaLauncher'
  | 'smg'
  | 'burstRifle'
  | 'beamGun'
  | 'machineGun';

export const ARCHETYPE_IDS: readonly ArchetypeId[] = [
  'assaultRifle',
  'shotgun',
  'handCannon',
  'railSniper',
  'plasmaLauncher',
  'smg',
  'burstRifle',
  'beamGun',
  'machineGun',
];

export type StatId = 'damage' | 'fireRate' | 'capacity' | 'reload' | 'handling' | 'accuracy' | 'stability' | 'range';
export const STAT_IDS: readonly StatId[] = ['damage', 'fireRate', 'capacity', 'reload', 'handling', 'accuracy', 'stability', 'range'];

/** 數值的顯示名稱（面板、名稱字庫）。 */
export const STAT_NAMES: Record<StatId, string> = {
  damage: '傷害',
  fireRate: '射速',
  capacity: '彈匣',
  reload: '換彈',
  handling: '操控',
  accuracy: '精準',
  stability: '穩定',
  range: '射程',
};

/** [擲骰 0 的值, 擲骰 1 的值]。 */
export type StatRange = [number, number];

export interface WeaponTypeDef {
  id: ArchetypeId;
  /** 完整名稱與名稱用的簡稱（「鐵砧『崩雷』霰彈槍」的「霰彈槍」）。 */
  name: string;
  short: string;
  /** 型號字首（物品卡與除錯用，例如 AR）。 */
  code: string;
  /** 範本（深複製後套用擲骰；id、名稱、廠商與稀有度由生成器改寫）。 */
  template: Readonly<WeaponDef>;
  ranges: Record<StatId, StatRange>;
  /** 彈匣取整的倍數（連發步槍 3：一輪 3 發）。 */
  capacityStep: number;
  /** 生成權重（未指定原型時）。 */
  weight: number;
}

const MULT: Pick<Record<StatId, StatRange>, 'reload' | 'handling' | 'accuracy' | 'stability' | 'range'> = {
  reload: [1.15, 0.85],
  handling: [1.15, 0.85],
  accuracy: [1.2, 0.8],
  stability: [1.2, 0.8],
  range: [0.85, 1.2],
};

const type = (
  id: ArchetypeId,
  name: string,
  short: string,
  code: string,
  template: WeaponDef,
  abs: { damage: StatRange; fireRate: StatRange; capacity: StatRange },
  capacityStep = 1,
): WeaponTypeDef => ({ id, name, short, code, template, ranges: { ...MULT, ...abs }, capacityStep, weight: 1 });

export const WEAPON_TYPES: Record<ArchetypeId, WeaponTypeDef> = {
  assaultRifle: type('assaultRifle', '突擊步槍', '突擊步槍', 'AR', ASSAULT_RIFLE, { damage: [15.5, 20], fireRate: [560, 660], capacity: [28, 36] }),
  shotgun: type('shotgun', '散射霰彈槍', '霰彈槍', 'SG', SCATTER_SHOTGUN, { damage: [10.5, 13.5], fireRate: [70, 92], capacity: [5, 8] }),
  handCannon: type('handCannon', '重型手炮', '手炮', 'HC', HAND_CANNON, { damage: [52, 68], fireRate: [140, 180], capacity: [6, 9] }),
  railSniper: type('railSniper', '磁軌狙擊槍', '狙擊槍', 'RS', RAIL_SNIPER, { damage: [120, 160], fireRate: [48, 62], capacity: [3, 5] }),
  plasmaLauncher: type('plasmaLauncher', '電漿發射器', '發射器', 'PL', PLASMA_LAUNCHER, { damage: [78, 100], fireRate: [60, 80], capacity: [3, 5] }),
  smg: type('smg', '衝鋒槍', '衝鋒槍', 'SM', SMG, { damage: [9.5, 12.5], fireRate: [820, 980], capacity: [26, 36] }),
  burstRifle: type('burstRifle', '連發步槍', '連發步槍', 'BR', BURST_RIFLE, { damage: [19, 25], fireRate: [195, 245], capacity: [27, 36] }, 3),
  beamGun: type('beamGun', '光束槍', '光束槍', 'BM', BEAM_GUN, { damage: [8.5, 11.5], fireRate: [840, 960], capacity: [50, 72] }),
  machineGun: type('machineGun', '機槍', '機槍', 'MG', MACHINE_GUN, { damage: [14, 18], fireRate: [920, 1080], capacity: [80, 120] }, 10),
};

export function isArchetypeId(x: unknown): x is ArchetypeId {
  return typeof x === 'string' && (ARCHETYPE_IDS as readonly string[]).includes(x);
}

// 範本必須涵蓋全部原型（weapons/archetypes.ts 新增原型時這裡也要加）。
for (const def of ALL_ARCHETYPES) {
  if (!isArchetypeId(def.archetype)) throw new Error(`原型「${def.archetype}」沒有生成器資料表`);
}
