// 廠商資料表（M2-01）：5 家廠商的名稱、數值傾向（WeaponDef 欄位的倍率／加值）、特色機制、配色與槍模風格。純資料。
// - mods：依 WeaponDef 路徑套用（mul 乘、add 加；路徑不存在時略過，例如沒有投射物的武器的 projectile.*）。
// - PULSE 的過熱：把彈匣換成過熱式彈藥（heat）；SCRAPWORKS 的怪癖：依擲骰值 rolls.quirk 從 quirks 挑一個。
// - UMBRA 的機動：移動與空中散布、開鏡移速、衝刺轉射擊；「移動時傷害加成」類的機動詞綴在 M2-02。
// - 槍模：style 對應 WeaponModelFactory 的 MODEL_STYLES（部件組與表面風格），colors 為槍身與配色。

export type ManufacturerId = 'cyros' | 'anvilcore' | 'pulse' | 'scrapworks' | 'umbra';
export const MANUFACTURER_IDS: readonly ManufacturerId[] = ['cyros', 'anvilcore', 'pulse', 'scrapworks', 'umbra'];

/** WeaponDef 路徑上的修正（mul 先乘、add 再加；整數欄位由生成器取整）。 */
export interface StatMod {
  path: string;
  mul?: number;
  add?: number;
}

export interface Quirk {
  id: string;
  name: string;
  description: string;
  mods: StatMod[];
}

/** 過熱式彈藥的換算（PULSE）。 */
export interface HeatConversion {
  /** 到過熱的發數 = 彈匣 × capacityMult（至少 minShots）。 */
  capacityMult: number;
  minShots: number;
  coolRate: number;
  coolDelay: number;
  /** 過熱散熱 = 範本空倉換彈時間 × overheatMult；手動散熱 = × ventMult（再乘 reload 擲骰）。 */
  overheatMult: number;
  ventMult: number;
}

export interface ManufacturerDef {
  id: ManufacturerId;
  name: string;
  /** 名稱用的簡稱（「鐵砧『崩雷』霰彈槍」的「鐵砧」）。 */
  short: string;
  english: string;
  tendency: string;
  feature: string;
  /** 槍身、配色（sRGB）；槍模風格 id。 */
  colors: { body: string; accent: string };
  style: string;
  mods: StatMod[];
  heat?: HeatConversion;
  quirks?: Quirk[];
  /** 帶元素的機率（M2-02 使用；目前只是資料）。 */
  elementChance: number;
  weight: number;
}

export const MANUFACTURERS: Record<ManufacturerId, ManufacturerDef> = {
  cyros: {
    id: 'cyros',
    name: '賽洛斯精工',
    short: '賽洛斯',
    english: 'CYROS',
    tendency: '精準',
    feature: '爆頭倍率高、開鏡快',
    colors: { body: '#c3ccd6', accent: '#2a3542' },
    style: 'cyros',
    mods: [
      { path: 'damage.critMult', mul: 1.2 },
      { path: 'handling.adsTime', mul: 0.75 },
      { path: 'handling.adsZoom', mul: 1.1 },
      { path: 'spread.ads', mul: 0.75 },
      { path: 'fire.rpm', mul: 0.95 },
    ],
    elementChance: 0.1,
    weight: 1,
  },
  anvilcore: {
    id: 'anvilcore',
    name: '鐵砧重工',
    short: '鐵砧',
    english: 'ANVILCORE',
    tendency: '重火力',
    feature: '高傷害、低射速、穿甲、後座重',
    colors: { body: '#3a3d42', accent: '#d8962a' },
    style: 'anvilcore',
    mods: [
      { path: 'damage.base', mul: 1.25 },
      { path: 'projectile.splashDamage', mul: 1.2 },
      { path: 'fire.rpm', mul: 0.82 },
      { path: 'fire.burstRpm', mul: 0.9 },
      { path: 'damage.penetration', add: 1 },
      { path: 'recoil.pitchPerShot.0', mul: 1.3 },
      { path: 'recoil.pitchPerShot.1', mul: 1.3 },
      { path: 'recoil.maxClimb', mul: 1.2 },
      { path: 'feel.trauma', mul: 1.25 },
      { path: 'handling.adsTime', mul: 1.1 },
    ],
    elementChance: 0.08,
    weight: 1,
  },
  pulse: {
    id: 'pulse',
    name: '脈衝實驗室',
    short: '脈衝',
    english: 'PULSE',
    tendency: '能量',
    feature: '用過熱取代彈匣、常帶元素',
    colors: { body: '#2a2740', accent: '#8b6cff' },
    style: 'pulse',
    mods: [{ path: 'damage.base', mul: 0.97 }],
    heat: { capacityMult: 1.5, minShots: 8, coolRate: 0.5, coolDelay: 0.3, overheatMult: 1.1, ventMult: 0.8 },
    elementChance: 0.6,
    weight: 1,
  },
  scrapworks: {
    id: 'scrapworks',
    name: '拾荒聯合',
    short: '拾荒',
    english: 'SCRAPWORKS',
    tendency: '量大',
    feature: '大彈匣、便宜、隨機怪癖',
    colors: { body: '#4a4637', accent: '#c46a2a' },
    style: 'scrapworks',
    mods: [
      { path: 'ammo.mag', mul: 1.5 },
      { path: 'damage.base', mul: 0.92 },
      { path: 'spread.hip', mul: 1.1 },
    ],
    quirks: [
      { id: 'overstuffed', name: '過量裝填', description: '彈匣再多 25%，換彈慢 20%', mods: [{ path: 'ammo.mag', mul: 1.25 }, { path: 'ammo.reloadTactical', mul: 1.2 }, { path: 'ammo.reloadEmpty', mul: 1.2 }] },
      { id: 'looseTrigger', name: '鬆脫扳機', description: '射速 +12%，散布 +25%', mods: [{ path: 'fire.rpm', mul: 1.12 }, { path: 'spread.hip', mul: 1.25 }, { path: 'spread.ads', mul: 1.25 }] },
      { id: 'weightedBarrel', name: '加重槍管', description: '傷害 +8%，掏槍與開鏡慢 20%', mods: [{ path: 'damage.base', mul: 1.08 }, { path: 'handling.adsTime', mul: 1.2 }, { path: 'handling.swapIn', mul: 1.2 }] },
      { id: 'salvagedCore', name: '回收彈芯', description: '後座 −15%，傷害 −5%', mods: [{ path: 'recoil.pitchPerShot.0', mul: 0.85 }, { path: 'recoil.pitchPerShot.1', mul: 0.85 }, { path: 'damage.base', mul: 0.95 }] },
      { id: 'rushJob', name: '急就章', description: '換彈快 20%，彈匣 −15%', mods: [{ path: 'ammo.reloadTactical', mul: 0.8 }, { path: 'ammo.reloadEmpty', mul: 0.8 }, { path: 'ammo.reloadPerShell', mul: 0.8 }, { path: 'ammo.mag', mul: 0.85 }] },
    ],
    elementChance: 0.15,
    weight: 1,
  },
  umbra: {
    id: 'umbra',
    name: '幽影工坊',
    short: '幽影',
    english: 'UMBRA',
    tendency: '機動',
    feature: '移動、空中、滑鏟時有加成',
    colors: { body: '#1d1c24', accent: '#5b4a78' },
    style: 'umbra',
    mods: [
      { path: 'spread.moveMult', mul: 0.85 },
      { path: 'spread.airMult', mul: 0.75 },
      { path: 'handling.adsMoveSpeedMult', add: 0.12 },
      { path: 'handling.sprintToFire', mul: 0.6 },
      { path: 'handling.swapIn', mul: 0.8 },
      { path: 'handling.swapOut', mul: 0.8 },
      { path: 'damage.base', mul: 0.97 },
    ],
    elementChance: 0.2,
    weight: 1,
  },
};

export function isManufacturerId(x: unknown): x is ManufacturerId {
  return typeof x === 'string' && (MANUFACTURER_IDS as readonly string[]).includes(x);
}
