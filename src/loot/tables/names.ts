// 名稱字庫（M2-01）：「廠商簡稱＋形容詞＋型號（原型簡稱）」，例如「鐵砧『崩雷』霰彈槍」。
// 形容詞依「詞綴」決定：M2-02 加入詞綴後以詞綴的 nameKey 查表；在那之前（以及沒有詞綴的普通武器）用擲骰最高的數值。
// 同一個 key 有多個候選，由物品種子挑選（可重現）。

import type { StatId } from '@/loot/tables/weaponTypes';

/** 形容詞候選：key 為數值 id（M2-02 加入詞綴的 nameKey）。 */
export const NAME_ADJECTIVES: Record<string, readonly string[]> = {
  damage: ['崩雷', '裂岩', '重擊', '碎骨'],
  fireRate: ['疾雨', '連珠', '驟風', '蜂群'],
  capacity: ['滿倉', '長河', '湧潮', '不歇'],
  reload: ['迅裝', '回旋', '換羽', '翻掌'],
  handling: ['輕羽', '游隼', '靈蛇', '掠影'],
  accuracy: ['垂線', '針尖', '定星', '鷹眼'],
  stability: ['磐石', '定錨', '穩舵', '靜湖'],
  range: ['遠望', '長空', '穿雲', '天際'],
} satisfies Record<StatId, readonly string[]>;

/** 找不到 key 時的候選。 */
export const NAME_FALLBACK: readonly string[] = ['無名', '拾得', '流星', '碎晶'];
