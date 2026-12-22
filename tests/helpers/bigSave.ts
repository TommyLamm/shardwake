// 最壞情況的存檔（M5-05）：背包、倉庫、裝備、軍需官庫存與買回清單全滿，物品取序列化後最長的稀有度，
// 每件都改造過、鎖定、有取得時間；另外填滿各種紀錄。雲端存檔的大小上限以此測試。
import { MODULE_SLOT_IDS } from '@/gear/ModuleTables';
import { generateModule } from '@/gear/ModuleGenerator';
import type { GearItem } from '@/gear/ModuleItem';
import { STASH_CONFIG, VENDOR_CONFIG } from '@/hub/HubConfig';
import { BACKPACK_CONFIG } from '@/loot/Backpack';
import type { ItemInstance } from '@/loot/ItemInstance';
import { generate } from '@/loot/WeaponGenerator';
import { createSaveData, type SaveData } from '@/save';

const NOW = 1_797_900_000_000;

/** 種子以 32 位元雜湊散開（和實際掉落一樣是大數）。 */
const seedOf = (i: number): number => (Math.imul(i + 1, 0x9e3779b1) ^ 0x5bd1e995) >>> 0;

function dress<T extends GearItem>(item: T, i: number): T {
  item.locked = true;
  item.acquiredAt = NOW + ((i * 7919 * 1013) % 86_400_000);
  item.crafts = 10 + (i % 90);
  return item;
}

export function bigWeapon(i: number): ItemInstance {
  return dress(generate({ seed: seedOf(i), rarity: 'legendary', level: 50 }), i);
}

/** mix = true：武器與模組各半（平均情況）；false：全部是最長的傳說武器（最壞情況）。 */
export function worstSave(mix = false): SaveData {
  const d = createSaveData(NOW, 5);
  let n = 0;
  const next = (): GearItem => {
    const i = n++;
    return mix && i % 2 === 1 ? dress(generateModule({ seed: seedOf(i), slot: MODULE_SLOT_IDS[i % MODULE_SLOT_IDS.length]!, rarity: 'legendary', level: 50 }), i) : bigWeapon(i);
  };
  d.profile.playTime = 3_600_000.5;
  for (let i = 0; i < BACKPACK_CONFIG.capacity; i++) d.inventory.push(next());
  for (let i = 0; i < 5; i++) d.equipped.weapons[i] = bigWeapon(n++);
  for (const slot of MODULE_SLOT_IDS) d.equipped.modules[slot] = dress(generateModule({ seed: seedOf(n), slot, rarity: 'legendary', level: 50 }), n++);
  for (let i = 0; i < STASH_CONFIG.capacity; i++) d.stash.push(next());
  d.vendor = {
    refresh: 9999,
    stock: Array.from({ length: VENDOR_CONFIG.weaponStock + VENDOR_CONFIG.moduleStock }, next),
    buyback: Array.from({ length: VENDOR_CONFIG.buybackSize }, (_, i) => ({ item: next(), price: 20_000 + i })),
    extra: {},
  };
  d.currencies = { credits: 999_999_999, shards: 99_999_999 };
  d.ammo = { normal: 999, special: 999, heavy: 99 };
  d.progression = { level: 50, xp: 123_456, missionXp: 99_999_999, skills: Object.fromEntries(Array.from({ length: 45 }, (_, i) => [`branch.skillNode${i}`, 5])) };
  for (const k of Object.keys(d.stats)) d.stats[k] = 99_999_999;
  d.bosses = Object.fromEntries(['warden', 'bossB', 'bossC'].map((id) => [id, { attempts: 9999, kills: 9999, bestTime: 123.45, highestTier: 10, firstClearAt: NOW, extra: {} }]));
  d.missions = {
    completed: 99_999, failed: 99_999, abandoned: 99_999, xp: 99_999_999, credits: 999_999_999, bestTime: 123.4, seed: 0xfffffffe, seedState: 0xfffffffd,
    selection: { biome: 'skyCity', difficulty: 9, objective: 'exterminate', modifiers: ['lowGravity', 'eliteSurge', 'shieldBoost', 'timeLimit'] },
    last: { result: 'success', seedText: '0123-4567', time: 1234.5, kills: 999, xp: 99_999, credits: 99_999, objective: 'exterminate', difficulty: 9 },
    extra: {},
  };
  d.endgame = { unlocked: 10, delve: { deepest: 999, deepestTier: 9, dives: 9999, extracted: 9999, lost: 9999, extra: {} }, weekly: { week: 2960, bestTime: 321.1, clears: 999, extra: {} }, extra: {} };
  return d;
}
