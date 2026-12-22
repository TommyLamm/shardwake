// M5-03：工坊（重鑄、強化、注入：互斥、上限、費用、拒絕、可重現、裝備中的物品、存檔）與經濟（沒有套利、平衡表與文件一致）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ElementId } from '@/combat/DamagePipeline';
import { CRAFT_CONFIG } from '@/crafting/config';
import { ELEMENT_IDS, craft, craftBlock, craftCost, craftCount, craftOutcome, elementOf, elementSlot, enhanceCap, rerollCandidates, type CraftRequest } from '@/crafting/craft';
import { setupWorkshop } from '@/crafting/setup';
import { craftMarkdown, incomeMarkdown, incomeRow, sampleCost } from '@/endgame/balance';
import { generateModule } from '@/gear/ModuleGenerator';
import type { GearItem } from '@/gear/ModuleItem';
import { MODULE_SLOT_IDS } from '@/gear/ModuleTables';
import { VENDOR_CONFIG } from '@/hub/HubConfig';
import { Vendor, buyPrice, generateStock, sellPrice } from '@/hub/Vendor';
import { Inventory } from '@/inventory/Inventory';
import { salvageShards } from '@/inventory/InventoryConfig';
import { Backpack } from '@/loot/Backpack';
import { generate, toWeaponDef } from '@/loot/WeaponGenerator';
import { AFFIXES } from '@/loot/affixes/defs';
import { affixAllowed } from '@/loot/affixes/roll';
import type { ItemInstance } from '@/loot/ItemInstance';
import { RARITY_IDS } from '@/loot/tables/rarity';
import { WEAPON_TYPES } from '@/loot/tables/weaponTypes';
import { createSaveData, parseSave, serializeSave, utf8Bytes } from '@/save';
import { defaultLoadout } from '@/weapons/archetypes';
import { WeaponSim } from './helpers/weaponSim';

const RICH = { credits: 1e9, shards: 1e9 };
const wallet = (credits = 1e9, shards = 1e9) => ({
  credits,
  shards,
  spendCredits(n: number) {
    if (this.credits < n) return false;
    this.credits -= n;
    return true;
  },
  spendShards(n: number) {
    if (this.shards < n) return false;
    this.shards -= n;
    return true;
  },
});
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const weapon = (seed: number, extra: Partial<Parameters<typeof generate>[0]> = {}): ItemInstance => generate({ level: 20, seed, ...extra });
/** 有元素詞綴的史詩武器。 */
function elemental(from = 1): ItemInstance {
  for (let s = from; s < from + 5000; s++) {
    const w = weapon(s, { rarity: 'epic' });
    if (w.uniqueId === undefined && elementOf(w)) return w;
  }
  throw new Error('no elemental');
}

describe('重鑄', () => {
  it('武器：換成不同的詞綴，同類不重複、符合範本；其他欄位、uid、名稱、等級不變', () => {
    let done = 0;
    for (let s = 1; s <= 250; s++) {
      for (const rarity of ['uncommon', 'rare', 'epic', 'legendary'] as const) {
        const it0 = weapon(s, { rarity });
        for (let slot = 0; slot < it0.affixes.length; slot++) {
          const it = clone(it0);
          const kind = it0.affixes[slot]!.kind;
          const r = craft(it, { op: 'reroll', slot }, wallet(), 50);
          if (rerollCandidates(it0, slot).length === 0) {
            expect(r.ok).toBe(false);
            continue;
          }
          expect(r.ok).toBe(true);
          done++;
          const a = it.affixes[slot]!;
          expect(a.id).not.toBe(it0.affixes[slot]!.id);
          expect(a.kind).toBe(kind);
          const def = AFFIXES[a.id!]!;
          expect(def.category === 'legendary').toBe(kind === 'legendary');
          expect(affixAllowed(def, it.archetype, WEAPON_TYPES[it.archetype])).toBe(true);
          const groups = it.affixes.map((x) => AFFIXES[x.id!]!.group);
          expect(new Set(groups).size, `${it.uid} ${groups.join()}`).toBe(groups.length);
          expect(a.roll).toBeGreaterThanOrEqual(0);
          expect(a.roll).toBeLessThanOrEqual(1);
          it.affixes.forEach((x, i) => i !== slot && expect(x).toEqual(it0.affixes[i]));
          expect([it.uid, it.name, it.itemLevel, it.seed]).toEqual([it0.uid, it0.name, it0.itemLevel, it0.seed]);
          expect(craftCount(it)).toBe(1);
          expect(() => toWeaponDef(it)).not.toThrow();
        }
      }
    }
    expect(done).toBeGreaterThan(1500);
  });

  it('模組：同欄位的一般詞綴、不重複；沒有其他選擇的欄位拒絕而且不扣費', () => {
    let refused = 0;
    for (let s = 1; s <= 200; s++) {
      for (const slot of MODULE_SLOT_IDS) {
        const m = generateModule({ level: 20, seed: s, rarity: 'legendary', slot });
        m.affixes.forEach((a, i) => {
          const it = clone(m) as GearItem;
          const w = wallet();
          const r = craft(it, { op: 'reroll', slot: i }, w, 50);
          if (!r.ok) {
            refused++;
            expect(r.reason).toBe('noCandidate');
            expect(w).toMatchObject(RICH);
            expect(it).toEqual(m);
            return;
          }
          expect(it.affixes[i]!.kind).toBe(a.kind);
          expect(it.affixes[i]!.id).not.toBe(a.id);
          expect(new Set(it.affixes.map((x) => x.id)).size).toBe(it.affixes.length);
        });
      }
    }
    expect(refused).toBeGreaterThan(0);
  });

  it('可重現：同一件物品的第 N 次結果固定，存檔往返後相同；下一次不同', () => {
    const a = weapon(11, { rarity: 'epic' });
    const b = clone(a);
    const seq = (it: GearItem) => Array.from({ length: 12 }, (_, i) => (craft(it, { op: 'reroll', slot: i % 3 }, wallet(), 50), clone(it.affixes)));
    const x = seq(a);
    expect(seq(b)).toEqual(x);
    expect(new Set(x.map((v) => JSON.stringify(v))).size).toBeGreaterThan(8);
    // 存檔後再抽第 13 次：與沒有重新整理時相同（次數在物品上）。
    const d = createSaveData(1, 5);
    d.inventory.push(a);
    const p = parseSave(JSON.parse(JSON.stringify(serializeSave(d, { savedAt: 1, gameVersion: '0.1.0' }))));
    if (p.kind !== 'ok') throw new Error('parse');
    const loaded = p.data.inventory[0]!;
    expect(craftCount(loaded)).toBe(12);
    craft(loaded, { op: 'reroll', slot: 1 }, wallet(), 50);
    craft(a, { op: 'reroll', slot: 1 }, wallet(), 50);
    expect(loaded.affixes).toEqual(a.affixes);
  });
});

describe('強化', () => {
  it('上限跟著最高已解鎖難度；不能超過，也不能是 0 或負數', () => {
    expect([1, 2, 4, 5, 10].map((n) => enhanceCap(n))).toEqual([10, 13, 20, 24, 50]);
    const it = weapon(3, { level: 10, rarity: 'rare' });
    const w = wallet();
    for (const levels of [4, 0, -1, NaN]) expect(craft(it, { op: 'enhance', levels }, w, 13)).toEqual({ ok: false, reason: 'cap' });
    expect(w).toMatchObject(RICH);
    expect(craft(it, { op: 'enhance', levels: 3 }, w, 13).ok).toBe(true);
    expect(it.itemLevel).toBe(13);
    expect(craft(it, { op: 'enhance', levels: 1 }, w, 13)).toEqual({ ok: false, reason: 'cap' });
    // 強化不算改造次數。
    expect(craftCount(it)).toBe(0);
  });

  it('武器傷害與模組數值提高；詞綴不變；一次多級與逐級的費用幾乎相同（只差取整）', () => {
    const a = weapon(5, { level: 10, rarity: 'epic' });
    const before = toWeaponDef(a).damage.base;
    const affixes = clone(a.affixes);
    const all = craftCost(a, { op: 'enhance', levels: 10 });
    let credits = 0;
    let shards = 0;
    for (let i = 0; i < 10; i++) {
      const r = craft(a, { op: 'enhance', levels: 1 }, wallet(), 50);
      if (!r.ok) throw new Error(r.reason);
      credits += r.cost.credits;
      shards += r.cost.shards;
    }
    expect(toWeaponDef(a).damage.base).toBeGreaterThan(before * 1.8);
    expect(a.affixes).toEqual(affixes);
    expect(all.credits).toBeLessThanOrEqual(credits);
    expect(all.credits).toBeGreaterThan(credits - 10 * CRAFT_CONFIG.creditRound);
    expect(all.shards).toBeLessThanOrEqual(shards);
    const m = generateModule({ level: 10, seed: 3, rarity: 'rare', slot: 'shield' });
    expect(craft(m, { op: 'enhance', levels: 5 }, wallet(), 50).ok).toBe(true);
    expect(m.itemLevel).toBe(15);
  });
});

describe('注入', () => {
  it('換成指定元素，等級與數值保留；同元素、沒有元素、原型武器與模組拒絕', () => {
    const it = elemental();
    const slot = elementSlot(it);
    const old = clone(it.affixes[slot]!);
    const from = elementOf(it)!;
    for (const to of ELEMENT_IDS) {
      const c = clone(it);
      const r = craft(c, { op: 'infuse', element: to }, wallet(), 50);
      if (to === from) {
        expect(r).toEqual({ ok: false, reason: 'sameElement' });
        continue;
      }
      expect(r.ok).toBe(true);
      expect(elementOf(c)).toBe(to);
      expect(c.affixes[slot]).toMatchObject({ roll: old.roll, tier: old.tier, kind: old.kind });
      expect(toWeaponDef(c).element?.type).toBe(to);
      expect(craftCount(c)).toBe(1);
    }
    let plain: ItemInstance | null = null;
    let proto: ItemInstance | null = null;
    for (let s = 1; s < 4000 && !(plain && proto); s++) {
      const a = weapon(s, { rarity: 'common' });
      if (!elementOf(a)) plain ??= a;
      const b = weapon(s, { rarity: 'prototype' });
      if (b.uniqueId !== undefined) proto ??= b;
    }
    const no = (x: GearItem | null, element: ElementId = 'arc') => craft(x, { op: 'infuse', element }, wallet(), 50);
    expect(no(plain)).toEqual({ ok: false, reason: 'noElement' });
    expect(no(generateModule({ level: 10, seed: 1 }))).toEqual({ ok: false, reason: 'moduleElement' });
    expect(no(null)).toEqual({ ok: false, reason: 'missing' });
    const block = craftBlock(proto, { op: 'infuse', element: ELEMENT_IDS.find((e) => e !== elementOf(proto!))! }, RICH, 50);
    expect(block === null || block === 'unique').toBe(true);
    proto!.affixes.forEach((a, i) => a.kind === 'unique' && expect(craftBlock(proto, { op: 'reroll', slot: i }, RICH, 50)).toBe('unique'));
  });
});

describe('費用與拒絕', () => {
  it('隨稀有度、等級、改造次數成長；次數有上限', () => {
    const req: CraftRequest = { op: 'reroll', slot: 0 };
    const ids = ['uncommon', 'rare', 'epic', 'legendary'] as const;
    for (let i = 1; i < ids.length; i++) {
      expect(sampleCost(ids[i]!, 20, req).credits).toBeGreaterThan(sampleCost(ids[i - 1]!, 20, req).credits);
      expect(sampleCost(ids[i]!, 20, req).shards).toBeGreaterThan(sampleCost(ids[i - 1]!, 20, req).shards);
    }
    for (let n = 1; n <= CRAFT_CONFIG.countCap; n++) expect(sampleCost('epic', 20, req, n).credits).toBeGreaterThan(sampleCost('epic', 20, req, n - 1).credits);
    expect(sampleCost('epic', 20, req, 1e6)).toEqual(sampleCost('epic', 20, req, CRAFT_CONFIG.countCap));
    expect(sampleCost('epic', 50, req).credits).toBeGreaterThan(sampleCost('epic', 10, req).credits);
  });

  it('餘額不足或鎖定：物品與錢包都不變', () => {
    const it = weapon(9, { rarity: 'epic' });
    const same = clone(it);
    const cost = craftCost(it, { op: 'reroll', slot: 0 });
    for (const [w, reason] of [[wallet(cost.credits - 1, 1e6), 'credits'], [wallet(1e6, cost.shards - 1), 'shards']] as const) {
      const [c, s] = [w.credits, w.shards];
      expect(craft(it, { op: 'reroll', slot: 0 }, w, 50)).toEqual({ ok: false, reason });
      expect([w.credits, w.shards]).toEqual([c, s]);
      expect(it).toEqual(same);
    }
    it.locked = true;
    for (const req of [{ op: 'reroll', slot: 0 }, { op: 'enhance', levels: 1 }] as CraftRequest[]) expect(craft(it, req, wallet(), 50)).toEqual({ ok: false, reason: 'locked' });
    it.locked = false;
    const exact = wallet(cost.credits, cost.shards);
    expect(craft(it, { op: 'reroll', slot: 0 }, exact, 50).ok).toBe(true);
    expect([exact.credits, exact.shards]).toEqual([0, 0]);
  });

  it('預覽（craftOutcome）不改原物件，而且與實際結果相同', () => {
    const it = elemental(300);
    const same = clone(it);
    for (const req of [{ op: 'reroll', slot: 1 }, { op: 'enhance', levels: 2 }, { op: 'infuse', element: ELEMENT_IDS.find((e) => e !== elementOf(it))! }] as CraftRequest[]) {
      const out = craftOutcome(it, req);
      expect(it).toEqual(same);
      const real = clone(it);
      craft(real, req, wallet(), 50);
      expect(real).toEqual(out);
    }
  });
});

describe('裝備中的物品', () => {
  function rig() {
    const sim = new WeaponSim({ loadout: defaultLoadout() });
    const backpack = new Backpack(5);
    const inventory = new Inventory({ backpack, weapons: sim.manager, toDef: toWeaponDef, defaults: defaultLoadout });
    const calls = { sync: 0, clear: 0, flush: 0 };
    const ws = setupWorkshop({
      inventory,
      weapons: sim.manager,
      toDef: toWeaponDef,
      gear: { sync: () => ++calls.sync },
      stats: { clear: () => void calls.clear++ },
      save: { request: () => undefined, flush: () => (calls.flush++, null) },
      unlocked: () => 10,
    });
    backpack.addCredits(1e6);
    backpack.addShards(1e5);
    return { sim, backpack, inventory, ws, calls };
  }

  it('武器：仍在裝備中、傷害立即更新、彈匣不會補滿、立即存檔', () => {
    const r = rig();
    const it = weapon(21, { rarity: 'epic', archetype: 'assaultRifle' } as never);
    r.backpack.add(it);
    r.inventory.equip(it.uid, 0);
    const w = r.sim.manager.slots[0]!;
    const dmg = w.def.damage.base;
    w.ammo = 3;
    expect(r.ws.craft(it.uid, { op: 'enhance', levels: 5 }).ok).toBe(true);
    expect(r.inventory.isEquipped(it.uid)).toBe(true);
    const now = r.sim.manager.slots[0]!;
    expect(now.def.damage.base).toBeGreaterThan(dmg);
    expect(now.ammo).toBe(3);
    for (let i = 0; i < 6; i++) {
      expect(r.ws.craft(it.uid, { op: 'reroll', slot: i % it.affixes.length }).ok).toBe(true);
      expect(r.sim.manager.slots[0]!.ammo).toBeLessThanOrEqual(3);
      expect(r.sim.manager.slots[0]!.def.id).toBe(it.uid);
    }
    expect(r.calls).toMatchObject({ clear: 7, flush: 7, sync: 0 });
  });

  it('模組：強制重算玩家數值；背包物品不動武器欄', () => {
    const r = rig();
    const m = generateModule({ level: 10, seed: 5, rarity: 'rare', slot: 'shield' });
    r.backpack.add(m);
    expect(r.inventory.equipModule(m.uid).ok).toBe(true);
    expect(r.ws.craft(m.uid, { op: 'enhance', levels: 1 }).ok).toBe(true);
    expect(r.calls.sync).toBe(1);
    expect(r.inventory.moduleAt('shield')!.itemLevel).toBe(11);
    const b = weapon(8, { rarity: 'rare' });
    r.backpack.add(b);
    const slots = [...r.sim.manager.slots];
    expect(r.ws.craft(b.uid, { op: 'reroll', slot: 0 }).ok).toBe(true);
    expect(r.sim.manager.slots).toEqual(slots);
    expect(r.ws.craft('nope', { op: 'enhance', levels: 1 })).toEqual({ ok: false, reason: 'missing' });
    expect(r.calls.flush).toBe(2);
  });
});

describe('經濟', () => {
  const levels = [1, 5, 10, 13, 20, 33, 49];

  it('沒有套利：買 → 強化 → 賣、強化 → 分解、重鑄或注入 → 賣都不會賺', () => {
    for (const kind of ['weapon', 'module'] as const) {
      for (const rarity of RARITY_IDS) {
        for (const lv of levels) {
          const at = (itemLevel: number) => ({ kind, rarity, itemLevel, affixes: [] }) as unknown as GearItem;
          for (const n of [1, 5, 50 - lv]) {
            if (lv + n > 50) continue;
            const cost = craftCost(at(lv), { op: 'enhance', levels: n });
            const name = `${kind} ${rarity} ${lv}+${n}`;
            expect(cost.credits, name).toBeGreaterThan(sellPrice(at(lv + n)) - sellPrice(at(lv)));
            expect(cost.shards, name).toBeGreaterThanOrEqual(salvageShards(rarity, lv + n) - salvageShards(rarity, lv));
            expect(buyPrice(at(lv)) + cost.credits, name).toBeGreaterThan(sellPrice(at(lv + n)));
          }
          expect(buyPrice(at(lv))).toBeGreaterThan(sellPrice(at(lv)));
        }
      }
    }
  });

  it('重鑄與注入不改變賣價與分解值', () => {
    const it = elemental(900);
    const v = [sellPrice(it), salvageShards(it.rarity, it.itemLevel), buyPrice(it)];
    craft(it, { op: 'reroll', slot: 0 }, wallet(), 50);
    craft(it, { op: 'reroll', slot: 1 }, wallet(), 50);
    expect([sellPrice(it), salvageShards(it.rarity, it.itemLevel), buyPrice(it)]).toEqual(v);
  });

  it('收入隨難度增加；難度 4 一小時買得起數次傳說改造，但買不起無限次', () => {
    for (let d = 1; d < 10; d++) {
      const [a, b] = [incomeRow(d - 1), incomeRow(d)];
      for (const k of ['reward', 'pickup', 'sell', 'salvage'] as const) expect(b[k]).toBeGreaterThan(a[k]);
    }
    const r = incomeRow(3);
    const c = sampleCost('legendary', 20, { op: 'reroll', slot: 0 }, 5);
    const n = Math.min((r.reward + r.pickup) / c.credits, r.salvage / c.shards);
    expect(n).toBeGreaterThan(5);
    expect(n).toBeLessThan(40);
  });

  it('軍需官：庫存等級跟著最高已解鎖難度；難度 1 的庫存與之前完全相同', () => {
    expect(generateStock(3, VENDOR_CONFIG, 0)).toEqual(generateStock(3));
    const avg = (b: number) => generateStock(3, VENDOR_CONFIG, b).reduce((a, x) => a + x.itemLevel, 0) / generateStock(3, VENDOR_CONFIG, b).length;
    expect(avg(10)).toBeCloseTo(avg(0) + 8, 1);
    expect(Math.max(...generateStock(3, VENDOR_CONFIG, 40).map((x) => x.itemLevel))).toBeLessThanOrEqual(50);
    // 解鎖不會改掉目前的庫存，下一次補貨才生效。
    let bonus = 0;
    const v = new Vendor({ levelBonus: () => bonus });
    v.refresh(1);
    const s = clone(v.stock);
    bonus = 40;
    v.refresh(1);
    expect(clone(v.stock)).toEqual(s);
    v.refresh(2);
    expect(Math.min(...v.stock.map((x) => x.itemLevel))).toBeGreaterThan(30);
  });

  it('滿背包、每件都改造過的存檔仍 < 64 KiB；不認得的次數不影響讀取', () => {
    const d = createSaveData(0, 5);
    for (let i = 0; i < 60; i++) d.inventory.push({ ...weapon(100 + i, { rarity: RARITY_IDS[i % 6]! }), crafts: 999, acquiredAt: 1_700_000_000_000 + i });
    for (let i = 0; i < 5; i++) d.equipped.weapons[i] = { ...weapon(200 + i, { rarity: 'legendary' }), crafts: 999, acquiredAt: 1_700_000_000_000 };
    const json = JSON.stringify(serializeSave(d, { savedAt: Date.now(), gameVersion: '0.1.0' }));
    expect(utf8Bytes(json)).toBeLessThan(64 * 1024);
    const raw = JSON.parse(json);
    raw.inventory[0].crafts = 'many';
    const p = parseSave(raw);
    expect(p.kind).toBe('ok');
    if (p.kind === 'ok') expect(p.data.inventory.length + p.data.preserved.items.length).toBe(60);
  });

  it('計畫文件的收入表與製作費用表和程式一致', () => {
    const doc = readFileSync(join(process.cwd(), 'docs/plans/M5-03-difficulty-endgame.md'), 'utf8').replace(/\r\n/g, '\n');
    expect(doc).toContain(incomeMarkdown());
    expect(doc).toContain(craftMarkdown());
  });
});
