// 名稱字庫（M2-01）：「廠商簡稱＋形容詞＋型號（原型簡稱）」，例如「鐵砧『崩雷』霰彈槍」。
// 形容詞依「詞綴」決定：M2-02 加入詞綴後以詞綴的 nameKey 查表；在那之前（以及沒有詞綴的普通武器）用擲骰最高的數值。
// 同一個 key 有多個候選，由物品種子挑選（可重現）。

import type { StatId } from '@/loot/tables/weaponTypes';

/** 形容詞候選：key 為數值 id 與詞綴的 nameKey（M2-02）。 */
export const NAME_ADJECTIVES: Record<string, readonly string[]> = {
  damage: ['崩雷', '裂岩', '重擊', '碎骨'],
  fireRate: ['疾雨', '連珠', '驟風', '蜂群'],
  capacity: ['滿倉', '長河', '湧潮', '不歇'],
  reload: ['迅裝', '回旋', '換羽', '翻掌'],
  handling: ['輕羽', '游隼', '靈蛇', '掠影'],
  accuracy: ['垂線', '針尖', '定星', '鷹眼'],
  stability: ['磐石', '定錨', '穩舵', '靜湖'],
  range: ['遠望', '長空', '穿雲', '天際'],
  // ── 詞綴（M2-02）──
  crit: ['斷頸', '點睛', '一線', '穿心'],
  arc: ['雷鳴', '電弧', '閃擊', '躍電'],
  thermal: ['熔火', '焚風', '赤焰', '餘燼'],
  corrosive: ['蝕骨', '酸雨', '鏽牙', '腐沼'],
  cryo: ['霜降', '冰封', '凜冬', '寒星'],
  explosive: ['爆裂', '轟鳴', '震天', '火花'],
  ricochet: ['迴響', '彈跳', '折光', '回馬'],
  pierce: ['貫日', '穿甲', '透骨', '破壁'],
  overdrive: ['狂熱', '加速', '暴走', '奔流'],
  freeAmmo: ['無盡', '節儉', '豐收', '長存'],
  killRefill: ['掠奪', '飢狼', '貪食', '收割'],
  critShield: ['守護', '回盾', '壁壘', '護心'],
  mark: ['獵印', '標靶', '烙印', '死兆'],
  homing: ['尋獵', '追蹤', '獵犬', '不逃'],
  kinetic: ['動能', '疾行', '衝鋒', '追風'],
  aerial: ['飛燕', '凌空', '鷹擊', '浮雲'],
  slideReload: ['滑翔', '流沙', '滑步', '貼地'],
  dashCharge: ['瞬步', '閃身', '電掣', '突進'],
  grapple: ['鉤爪', '盪索', '飛索', '擒拿'],
  wallFocus: ['壁行', '蛛步', '攀岩', '貼壁'],
  landingShock: ['隕星', '墜地', '天降', '震地'],
  chainReaction: ['連環'],
  momentum: ['不息'],
  phantomStep: ['幻步'],
  overcharge: ['超載'],
  gravityWell: ['重力'],
} satisfies Record<StatId, readonly string[]> & Record<string, readonly string[]>;

/** 找不到 key 時的候選。 */
export const NAME_FALLBACK: readonly string[] = ['無名', '拾得', '流星', '碎晶'];
