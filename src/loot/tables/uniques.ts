// 原型武器（最高稀有度，M2-01）：專屬名稱、說明、固定的廠商、原型、擲骰值與專屬詞綴 id。
// 專屬詞綴的實作在 M2-02（loot/affixes）；這裡只保留 id 與說明文字，生成時放進 affixes 的 'unique' 欄位。
import type { ManufacturerId } from '@/loot/tables/manufacturers';
import type { ArchetypeId, StatId } from '@/loot/tables/weaponTypes';

export interface UniqueDef {
  id: string;
  name: string;
  description: string;
  archetype: ArchetypeId;
  manufacturer: ManufacturerId;
  /** 固定擲骰值（未列出的數值為 defaultRoll）。 */
  rolls: Partial<Record<StatId, number>>;
  defaultRoll: number;
  /** 專屬詞綴（M2-02 實作）。 */
  affix: string;
  /** 一般掉落的權重；0 = 只從指定來源掉落（例如 Boss 專屬，M3-04；生成時以 uniqueId 指定）。 */
  weight: number;
}

export const UNIQUES: Record<string, UniqueDef> = {
  zeroPoint: {
    id: 'zeroPoint',
    name: '零點',
    description: '開鏡靜止 1 秒後，下一發必定命中弱點並貫穿所有目標。',
    archetype: 'railSniper',
    manufacturer: 'cyros',
    rolls: { accuracy: 1, damage: 0.9 },
    defaultRoll: 0.85,
    affix: 'unique.zeroPoint',
    weight: 1,
  },
  forgeHeart: {
    id: 'forgeHeart',
    name: '熔爐之心',
    description: '槍管轉到滿速後，每發都點燃目標，每隔幾次命中在命中處留下熔渣。',
    archetype: 'machineGun',
    manufacturer: 'anvilcore',
    rolls: { damage: 1, capacity: 0.9 },
    defaultRoll: 0.85,
    affix: 'unique.forgeHeart',
    weight: 1,
  },
  crystalChoir: {
    id: 'crystalChoir',
    name: '晶歌',
    description: '光束命中同一目標越久傷害越高，過熱時對周圍放出電弧。',
    archetype: 'beamGun',
    manufacturer: 'pulse',
    rolls: { damage: 0.95, capacity: 1 },
    defaultRoll: 0.85,
    affix: 'unique.crystalChoir',
    weight: 1,
  },
  magpie: {
    id: 'magpie',
    name: '喜鵲',
    description: '擊殺時把敵人身上的碎晶彈回彈匣；彈匣越空射速越快。',
    archetype: 'smg',
    manufacturer: 'scrapworks',
    rolls: { fireRate: 1, capacity: 0.95 },
    defaultRoll: 0.85,
    affix: 'unique.magpie',
    weight: 1,
  },
  severedShadow: {
    id: 'severedShadow',
    name: '斷影',
    description: '空中或滑鏟時一輪連發變成 5 發，命中弱點回充 1 格 Dash。',
    archetype: 'burstRifle',
    manufacturer: 'umbra',
    rolls: { handling: 1, stability: 0.95 },
    defaultRoll: 0.85,
    affix: 'unique.severedShadow',
    weight: 1,
  },
  // M3-04：Boss「守門者」專屬（weight 0：一般的原型擲骰不會抽到，只由 Boss 勝利掉落以 uniqueId 指定）。
  gatebreaker: {
    id: 'gatebreaker',
    name: '破閘者',
    description: '守門者的鑰匙。空中或跑牆時命中累積「破閘」，滿層後下一發引發電弧爆炸。',
    archetype: 'handCannon',
    manufacturer: 'pulse',
    rolls: { damage: 1, handling: 0.95 },
    defaultRoll: 0.85,
    affix: 'unique.gatebreaker',
    weight: 0,
  },
};
