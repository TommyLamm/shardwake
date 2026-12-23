// M4-02：錨點站——商人（種子刷新可重現、價格、買回 10 件）、倉庫（容量、批次轉移）、存檔往返與舊存檔相容、
// 錨點站關卡資料與建構／釋放、場景切換保留玩家狀態。
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateModule } from '@/gear/ModuleGenerator';
import type { GearItem } from '@/gear/ModuleItem';
import { STASH_CONFIG, VENDOR_CONFIG, type StashConfig, type VendorConfig } from '@/hub/HubConfig';
import { MISSION_RETURNS_STAT, hubParticipant, missionReturns } from '@/hub/HubSave';
import { Stash } from '@/hub/Stash';
import { Vendor, buyPrice, generateStock, sellPrice, vendorSeed } from '@/hub/Vendor';
import { Backpack } from '@/loot/Backpack';
import { RARITIES } from '@/loot/tables/rarity';
import { generate } from '@/loot/WeaponGenerator';
import { createSaveData, parseSave, serializeSave } from '@/save';
import * as THREE from 'three';
import { TargetManager } from '@/combat/targets/TargetManager';
import { TARGET_CONFIG, TRAINING_TARGET_LAYOUT } from '@/combat/targets/TargetConfig';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { HUB_TARGET_LAYOUT, TRAINING_RETURN_TERMINAL } from '@/hub/setup';
import { SceneFlow, type TravelTarget } from '@/hub/SceneFlow';
import { Physics } from '@/physics/Physics';
import { buildLevel } from '@/world/LevelBuilder';
import { LevelManager, type Level } from '@/world/Level';
import { courseCheckpoints, validateLevelData, zoneSpawn } from '@/world/LevelData';
import { LEVEL_MATERIAL_TABLE } from '@/world/MaterialDefs';
import { MaterialLibrary } from '@/world/Materials';
import { TextureCache, syncGenerator } from '@/world/Textures';
import { HUB_GRAPPLE_POINTS, HUB_ID, HUB_LAYOUT, HUB_SPAWNS, HUB_STATIONS, Hub, createHubData } from '@/world/levels/Hub';
import { TRAINING_GROUND_ID, TrainingGround, createTrainingGroundData } from '@/world/levels/TrainingGround';
import { AmmoPools } from '@/weapons/AmmoPools';

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
});

const vendorCfg = (patch: Partial<VendorConfig> = {}): VendorConfig => ({
  ...VENDOR_CONFIG,
  rarityWeights: { ...VENDOR_CONFIG.rarityWeights },
  basePrice: { ...VENDOR_CONFIG.basePrice },
  ...patch,
});

function weapon(seed: number, extra: Partial<Parameters<typeof generate>[0]> = {}): GearItem {
  return { ...generate({ level: 10, seed, ...extra }), acquiredAt: 1_700_000_000_000 + seed };
}

function withCredits(n: number, capacity = 60): Backpack {
  const bp = new Backpack(5, { capacity });
  bp.addCredits(n);
  return bp;
}

describe('軍需官：庫存刷新（種子 = 任務返回次數）', () => {
  it('同一個任務次數生成完全相同的庫存；不同次數不同', () => {
    const a = generateStock(3);
    const b = generateStock(3);
    expect(a).toEqual(b);
    expect(a.length).toBe(VENDOR_CONFIG.weaponStock + VENDOR_CONFIG.moduleStock);
    const c = generateStock(4);
    expect(c.map((it) => it.uid)).not.toEqual(a.map((it) => it.uid));
    expect(vendorSeed(3)).toBe(vendorSeed(3));
    expect(vendorSeed(3)).not.toBe(vendorSeed(4));
  });

  it('庫存：武器在前、模組在後；不賣普通與原型；等級在設定範圍內', () => {
    for (let n = 0; n < 20; n++) {
      const stock = generateStock(n);
      const kinds = stock.map((it) => it.kind);
      expect(kinds.slice(0, VENDOR_CONFIG.weaponStock).every((k) => k === 'weapon')).toBe(true);
      expect(kinds.slice(VENDOR_CONFIG.weaponStock).every((k) => k === 'module')).toBe(true);
      for (const it of stock) {
        expect(['common', 'prototype']).not.toContain(it.rarity);
        expect(it.itemLevel).toBeGreaterThanOrEqual(VENDOR_CONFIG.level + VENDOR_CONFIG.levelOffsetMin);
        expect(it.itemLevel).toBeLessThanOrEqual(VENDOR_CONFIG.level + VENDOR_CONFIG.levelOffsetMax);
      }
      expect(new Set(stock.map((it) => it.uid)).size).toBe(stock.length);
    }
  });

  it('Vendor.refresh：同一個任務次數不重新生成（買走的不會回來）；次數改變時補貨，買回清單保留', () => {
    const v = new Vendor({ now: () => 42 });
    expect(v.refresh(2)).toBe(true);
    const first = v.stock.map((it) => it.uid);
    const bp = withCredits(1_000_000);
    expect(v.buy(first[0]!, bp).ok).toBe(true);
    expect(v.refresh(2)).toBe(false);
    expect(v.stock.map((it) => it.uid)).toEqual(first.slice(1));
    // 賣一件進買回清單，再刷新。
    const sold = bp.items[0]!.uid;
    expect(v.sell(sold, bp).ok).toBe(true);
    expect(v.refresh(3)).toBe(true);
    expect(v.stock.map((it) => it.uid)).toEqual(generateStock(3).map((it) => it.uid));
    expect(v.buyback.map((e) => e.item.uid)).toEqual([sold]);
  });

  it('調參面板改了庫存數量後 regenerate：同一批次以新設定重新生成', () => {
    const cfg = vendorCfg();
    const v = new Vendor({ config: cfg });
    v.refresh(5);
    cfg.weaponStock = 3;
    cfg.moduleStock = 1;
    v.regenerate();
    expect(v.refreshIndex).toBe(5);
    expect(v.stock.length).toBe(4);
    expect(v.stock).toEqual(generateStock(5, cfg));
  });
});

describe('軍需官：價格', () => {
  it('依稀有度與等級：高稀有度、高等級較貴；模組乘 modulePriceScale；取整到 priceRound', () => {
    const cfg = vendorCfg({ priceRound: 5 });
    const p = (rarity: GearItem['rarity'], itemLevel: number, kind: GearItem['kind'] = 'weapon') => buyPrice({ rarity, itemLevel, kind }, cfg);
    expect(p('uncommon', 1)).toBe(110);
    expect(p('rare', 1)).toBe(280);
    expect(p('legendary', 1)).toBe(1800);
    // 等級 11：×(1 + 0.08 × 10) = ×1.8。
    expect(p('rare', 11)).toBe(505);
    expect(p('rare', 11, 'module')).toBe(Math.round((280 * 1.8 * 0.85) / 5) * 5);
    const tiers = (['common', 'uncommon', 'rare', 'epic', 'legendary', 'prototype'] as const).map((r) => p(r, 10));
    for (let i = 1; i < tiers.length; i++) expect(tiers[i]!).toBeGreaterThan(tiers[i - 1]!);
    expect(p('epic', 20)).toBeGreaterThan(p('epic', 10));
    for (const v of tiers) expect(v % 5).toBe(0);
  });

  it('賣價 = 買價 × sellRatio（至少 1）；調參即時生效', () => {
    const cfg = vendorCfg();
    const it = { rarity: 'epic' as const, itemLevel: 12, kind: 'weapon' as const };
    expect(sellPrice(it, cfg)).toBe(Math.round(buyPrice(it, cfg) * 0.25));
    cfg.sellRatio = 0.5;
    expect(sellPrice(it, cfg)).toBe(Math.round(buyPrice(it, cfg) * 0.5));
    cfg.basePrice.common = 0;
    expect(sellPrice({ rarity: 'common', itemLevel: 1, kind: 'weapon' }, cfg)).toBeGreaterThanOrEqual(1);
  });

  it('買入：扣晶幣、放進背包；晶幣不足、背包滿都拒絕且不改狀態', () => {
    const v = new Vendor({ now: () => 99 });
    v.refresh(0);
    const target = v.stock[0]!;
    const price = v.priceOf(target);
    const poor = withCredits(price - 1);
    expect(v.buy(target.uid, poor)).toEqual({ ok: false, reason: 'credits' });
    expect(poor.credits).toBe(price - 1);
    const full = withCredits(price * 10, 1);
    full.add(weapon(1));
    expect(v.buy(target.uid, full)).toEqual({ ok: false, reason: 'full' });
    expect(v.stock[0]!.uid).toBe(target.uid);
    const bp = withCredits(price + 7);
    const r = v.buy(target.uid, bp);
    expect(r.ok).toBe(true);
    expect(bp.credits).toBe(7);
    expect(bp.items.map((it) => it.uid)).toEqual([target.uid]);
    expect(bp.items[0]!.acquiredAt).toBe(99);
    expect(v.stock.some((it) => it.uid === target.uid)).toBe(false);
    expect(v.buy('nope', bp)).toEqual({ ok: false, reason: 'missing' });
  });

  it('賣出：鎖定的不能賣；垃圾一鍵賣出', () => {
    const v = new Vendor();
    const bp = withCredits(0);
    const a = weapon(11, { rarity: 'rare' });
    const b = weapon(12);
    const c = weapon(13);
    a.locked = true;
    b.junk = true;
    c.junk = true;
    bp.add(a);
    bp.add(b);
    bp.add(c);
    expect(v.sell(a.uid, bp)).toEqual({ ok: false, reason: 'locked' });
    const r = v.sellJunk(bp);
    expect(r.count).toBe(2);
    expect(r.credits).toBe(v.sellValue(b) + v.sellValue(c));
    expect(bp.credits).toBe(r.credits);
    expect(bp.items.map((it) => it.uid)).toEqual([a.uid]);
  });
});

describe('軍需官：買回', () => {
  it('最近賣掉的 10 件可以用賣出價買回（新的在前）；第 11 件擠掉最舊的', () => {
    const v = new Vendor();
    const bp = withCredits(0);
    const items = Array.from({ length: 11 }, (_, i) => weapon(100 + i, { rarity: i % 2 ? 'rare' : 'uncommon' }));
    for (const it of items) bp.add(it);
    const prices: number[] = [];
    for (const it of items) {
      const r = v.sell(it.uid, bp);
      expect(r.ok).toBe(true);
      if (r.ok) prices.push(r.price);
    }
    expect(VENDOR_CONFIG.buybackSize).toBe(10);
    expect(v.buyback.length).toBe(10);
    expect(v.buyback.map((e) => e.item.uid)).toEqual(items.slice(1).reverse().map((it) => it.uid));
    expect(v.buyback.map((e) => e.price)).toEqual(prices.slice(1).reverse());
    const total = prices.reduce((a, b) => a + b, 0);
    expect(bp.credits).toBe(total);
    // 買回全部 10 件：花的晶幣 = 賣出拿到的（不含被擠掉的第 1 件）。
    for (const e of [...v.buyback]) expect(v.buyBack(e.item.uid, bp).ok).toBe(true);
    expect(v.buyback.length).toBe(0);
    expect(bp.credits).toBe(prices[0]);
    expect(bp.items.map((it) => it.uid).sort()).toEqual(items.slice(1).map((it) => it.uid).sort());
  });

  it('買回價固定為賣出價（之後調整賣價比例不影響）；晶幣不足、背包滿時拒絕', () => {
    const cfg = vendorCfg();
    const v = new Vendor({ config: cfg });
    const bp = withCredits(0, 1);
    const it = weapon(7, { rarity: 'epic' });
    bp.add(it);
    const r = v.sell(it.uid, bp);
    expect(r.ok).toBe(true);
    const price = r.ok ? r.price : 0;
    cfg.sellRatio = 0.9;
    expect(v.buyback[0]!.price).toBe(price);
    bp.add(weapon(8));
    expect(v.buyBack(it.uid, bp)).toEqual({ ok: false, reason: 'full' });
    bp.remove(bp.items[0]!.uid);
    expect(bp.spendCredits(bp.credits - (price - 1))).toBe(true);
    expect(v.buyBack(it.uid, bp)).toEqual({ ok: false, reason: 'credits' });
    bp.addCredits(1);
    expect(v.buyBack(it.uid, bp).ok).toBe(true);
    expect(bp.credits).toBe(0);
  });
});

describe('倉庫：容量與批次轉移', () => {
  it('預設容量 200；存入到滿為止，回報搬移與略過的件數', () => {
    expect(STASH_CONFIG.capacity).toBe(200);
    const cfg: StashConfig = { capacity: 5 };
    const stash = new Stash(cfg);
    const bp = new Backpack(5, { capacity: 60 });
    for (let i = 0; i < 8; i++) bp.add(weapon(200 + i));
    const r = stash.depositAll(bp);
    expect(r).toEqual({ moved: 5, skipped: 3, full: true });
    expect(stash.count).toBe(5);
    expect(stash.full).toBe(true);
    expect(bp.count).toBe(3);
    cfg.capacity = 200;
    expect(stash.free).toBe(195);
    expect(stash.depositAll(bp)).toEqual({ moved: 3, skipped: 0, full: false });
    expect(bp.count).toBe(0);
  });

  it('依選取順序批次存入、取出；背包滿時取出停止；不在清單的 uid 略過', () => {
    const stash = new Stash({ capacity: 200 });
    const bp = new Backpack(5, { capacity: 4 });
    const items = Array.from({ length: 4 }, (_, i) => weapon(300 + i));
    for (const it of items) bp.add(it);
    const pick = [items[2]!.uid, items[0]!.uid, 'missing'];
    expect(stash.deposit(pick, bp)).toEqual({ moved: 2, skipped: 1, full: false });
    expect(stash.items.map((it) => it.uid)).toEqual([items[2]!.uid, items[0]!.uid]);
    expect(bp.items.map((it) => it.uid)).toEqual([items[1]!.uid, items[3]!.uid]);
    // 背包再放兩件到滿 → 取出全部時一件也放不下。
    bp.add(weapon(400));
    bp.add(weapon(401));
    expect(stash.withdrawAll(bp)).toEqual({ moved: 0, skipped: 2, full: true });
    bp.remove(bp.items[0]!.uid);
    expect(stash.withdrawAll(bp)).toEqual({ moved: 1, skipped: 1, full: true });
    expect(bp.full).toBe(true);
  });

  it('200 件倉庫：全部取出到背包（容量 60）只搬 60 件；鎖定與垃圾標記跟著物品；模組也能存', () => {
    const stash = new Stash();
    const bp = new Backpack(5);
    const many: GearItem[] = [];
    for (let i = 0; i < 200; i++) many.push(i % 10 === 0 ? generateModule({ level: 10, seed: 500 + i }) : weapon(500 + i));
    many[1]!.locked = true;
    many[2]!.junk = true;
    stash.restore(many);
    expect(stash.full).toBe(true);
    const r = stash.withdrawAll(bp);
    expect(r.moved).toBe(60);
    expect(r.full).toBe(true);
    expect(stash.count).toBe(140);
    expect(bp.items[1]!.locked).toBe(true);
    expect(bp.items[2]!.junk).toBe(true);
    expect(bp.items.some((it) => it.kind === 'module')).toBe(true);
    // 只存武器。
    const w = stash.withdrawAll(new Backpack(5, { capacity: 200 }), (it) => it.kind === 'module');
    expect(w.moved).toBe(14);
  });

  it('讀檔時超過容量也全部保留（不丟物品），只是不能再存入', () => {
    const stash = new Stash({ capacity: 3 });
    stash.restore([weapon(1), weapon(2), weapon(3), weapon(4)]);
    expect(stash.count).toBe(4);
    const bp = new Backpack(5);
    bp.add(weapon(5));
    expect(stash.depositAll(bp)).toEqual({ moved: 0, skipped: 1, full: true });
  });
});

describe('錨點站存檔：倉庫與商人', () => {
  function rig() {
    const stash = new Stash();
    const vendor = new Vendor({ now: () => 5 });
    return { stash, vendor, participant: hubParticipant(stash, vendor) };
  }

  it('存讀往返：倉庫物品（武器與模組）、商人批次號、庫存（買走的不回來）、買回清單與價格', () => {
    const a = rig();
    a.stash.restore([weapon(1, { rarity: 'legendary' }), generateModule({ level: 9, seed: 2 }), weapon(3)]);
    a.stash.items[0]!.locked = true;
    a.vendor.refresh(4);
    const bp = withCredits(1_000_000);
    a.vendor.buy(a.vendor.stock[1]!.uid, bp);
    const sold = weapon(9, { rarity: 'epic' });
    bp.add(sold);
    a.vendor.sell(sold.uid, bp);
    const data = createSaveData(1);
    data.stats[MISSION_RETURNS_STAT] = 4;
    a.participant.write(data);
    const json = JSON.parse(JSON.stringify(serializeSave(data, { savedAt: 2, gameVersion: '0.4.0' })));
    expect(json.format).toBe(1);
    expect(json.stash).toHaveLength(3);
    expect(json.vendor.refresh).toBe(4);
    const r = parseSave(json);
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.warnings).toEqual([]);
    expect(missionReturns(r.data)).toBe(4);
    const b = rig();
    b.participant.read(r.data, 'load');
    expect(b.stash.items).toEqual(a.stash.items);
    expect(b.vendor.refreshIndex).toBe(4);
    expect(b.vendor.stock).toEqual(a.vendor.stock);
    expect(b.vendor.buyback).toEqual(a.vendor.buyback);
    // 同一批次不重新生成（買走的那件不會回來）。
    expect(b.vendor.refresh(missionReturns(r.data))).toBe(false);
    expect(b.vendor.stock.length).toBe(VENDOR_CONFIG.weaponStock + VENDOR_CONFIG.moduleStock - 1);
  });

  it('舊存檔（沒有 stash／vendor，但有背包、武器欄、模組欄與 Boss 紀錄）照常讀取：空倉庫、商人未生成，其他內容不變', () => {
    const d = createSaveData(1000, 5);
    d.inventory = [weapon(21), generateModule({ level: 8, seed: 22 })];
    d.equipped.weapons[0] = weapon(23, { rarity: 'rare' }) as never;
    d.equipped.modules.shield = generateModule({ level: 8, seed: 24, slot: 'shield' });
    d.currencies.credits = 777;
    d.bosses = { gatekeeper: { attempts: 3, kills: 1, bestTime: 200, highestTier: 1, firstClearAt: 9, extra: {} } };
    const old = JSON.parse(JSON.stringify(serializeSave(d, { savedAt: 1, gameVersion: '0.3.0' }))) as Record<string, unknown>;
    expect('stash' in old).toBe(false);
    expect('vendor' in old).toBe(false);
    const r = parseSave(old);
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.warnings).toEqual([]);
    expect(r.data.inventory).toEqual(d.inventory);
    expect(r.data.equipped.weapons[0]).toEqual(d.equipped.weapons[0]);
    expect(r.data.equipped.modules.shield).toEqual(d.equipped.modules.shield);
    expect(r.data.currencies.credits).toBe(777);
    expect(r.data.bosses.gatekeeper?.kills).toBe(1);
    expect(r.data.stash).toEqual([]);
    expect(r.data.vendor).toBeNull();
    const h = rig();
    h.participant.read(r.data, 'load');
    expect(h.stash.count).toBe(0);
    expect(h.vendor.refreshIndex).toBe(-1);
    // 沒有新內容時寫回也不多出欄位（舊版本讀到的內容與原本相同）。
    h.participant.write(r.data);
    const back = serializeSave(r.data, { savedAt: 2, gameVersion: '0.4.0' });
    expect('stash' in back).toBe(false);
    expect('vendor' in back).toBe(false);
    expect(back.format).toBe(1);
  });

  it('無法解讀的倉庫物品與買回項目原樣保留；庫存的壞物品略過；vendor 不認得的欄位保留', () => {
    const a = rig();
    a.stash.restore([weapon(31)]);
    a.vendor.refresh(1);
    const bp = withCredits(0);
    const sold = weapon(32);
    bp.add(sold);
    a.vendor.sell(sold.uid, bp);
    const data = createSaveData(1);
    a.participant.write(data);
    const json = JSON.parse(JSON.stringify(serializeSave(data, { savedAt: 2, gameVersion: '0.4.0' })));
    json.stash.push({ kind: 'future-item', x: 1 });
    json.vendor.stock.push({ broken: true });
    json.vendor.buyback.push({ item: { nope: 1 }, price: 3 });
    json.vendor.futureField = { rotation: 'weekly' };
    const r = parseSave(json);
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.warnings.length).toBe(3);
    expect(r.data.stash.length).toBe(1);
    expect(r.data.vendor?.stock.length).toBe(VENDOR_CONFIG.weaponStock + VENDOR_CONFIG.moduleStock);
    const b = rig();
    b.participant.read(r.data, 'load');
    b.participant.write(r.data);
    const back = JSON.parse(JSON.stringify(serializeSave(r.data, { savedAt: 3, gameVersion: '0.4.0' })));
    expect(back.stash).toHaveLength(2);
    expect(back.stash[1]).toEqual({ kind: 'future-item', x: 1 });
    expect(back.vendor.buyback).toHaveLength(2);
    expect(back.vendor.buyback[1]).toEqual({ item: { nope: 1 }, price: 3 });
    expect(back.vendor.futureField).toEqual({ rotation: 'weekly' });
    expect(back.vendor.stock).toHaveLength(VENDOR_CONFIG.weaponStock + VENDOR_CONFIG.moduleStock);
  });

  it('stash／vendor 整個不是陣列／物件時：原樣保留並寫回', () => {
    const raw = serializeSave(createSaveData(1), { savedAt: 1, gameVersion: '0.4.0' }) as Record<string, unknown>;
    raw.stash = 'weird';
    raw.vendor = [1, 2];
    const r = parseSave(raw);
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.data.stash).toEqual([]);
    expect(r.data.vendor).toBeNull();
    const back = serializeSave(r.data, { savedAt: 2, gameVersion: '0.4.0' });
    expect(back.stash).toBe('weird');
    expect(back.vendor).toEqual([1, 2]);
  });

  it('稀有度表不變（價格表的 key 與稀有度一致）', () => {
    expect(Object.keys(VENDOR_CONFIG.basePrice).sort()).toEqual(Object.keys(RARITIES).sort());
    expect(Object.keys(VENDOR_CONFIG.rarityWeights).sort()).toEqual(Object.keys(RARITIES).sort());
  });
});

// ── 錨點站關卡與場景切換 ────────────────────────────────


describe('錨點站關卡資料', () => {
  const data = createHubData();

  it('資料合法；約 68 × 76 m；不建導航網格；沒有計時賽路線', () => {
    expect(validateLevelData(data, Object.keys(LEVEL_MATERIAL_TABLE))).toEqual([]);
    expect(data.id).toBe(HUB_ID);
    expect(HUB_LAYOUT.max[0] - HUB_LAYOUT.min[0]).toBe(68);
    expect(HUB_LAYOUT.max[1] - HUB_LAYOUT.min[1]).toBe(74);
    expect(data.navigation).toBe(false);
    expect(courseCheckpoints(data, 'parkour')).toEqual([]);
    for (const id of ['arrival', 'deck', 'concourse', 'mezzanine', 'vendor', 'stash', 'range', 'training-door']) expect(data.zones.map((z) => z.id)).toContain(id);
  });

  it('捷徑：可跑牆的牆面與抓鉤點都存在；天花板不投射陰影；觀景窗是玻璃', () => {
    const table = LEVEL_MATERIAL_TABLE as Record<string, { wallRunnable?: boolean; grappleable?: boolean; castShadow?: boolean; kind?: string }>;
    const runwalls = data.primitives.filter((p) => p.id?.startsWith('runwall-'));
    expect(runwalls.length).toBe(2);
    for (const p of runwalls) expect(table[p.material]?.wallRunnable).toBe(true);
    const grapples = data.primitives.filter((p) => p.material === 'grapple' && !p.flags?.noCollide);
    expect(grapples.length).toBe(HUB_GRAPPLE_POINTS.length);
    expect(table.grapple?.grappleable).toBe(true);
    expect(table.hubCeiling?.castShadow).toBe(false);
    expect(table[data.primitives.find((p) => p.id === 'window-glass')!.material]?.kind).toBe('glass');
  });

  it('材質合併：網格數（draw call）< 45，看板合併成一個', () => {
    const lib = new MaterialLibrary({ textures: new TextureCache({ size: 16, tileMeters: 5, maxAnisotropy: 0 }, 1, syncGenerator), textureConfig: { size: 16, tileMeters: 5, maxAnisotropy: 0 }, maxAnisotropy: 1 });
    const build = buildLevel(data, { visuals: lib, skipLabels: true });
    expect(build.meshes.length).toBeLessThan(45);
    build.dispose();
    lib.releaseOwner(data.id);
    lib.dispose();
  });
});

describe('錨點站：碰撞與站位', () => {
  let physics: Physics;
  let manager: LevelManager;
  let hub: Hub;
  const DOWN = { x: 0, y: -1, z: 0 };
  const groundAt = (x: number, z: number, from = 30): number | null => physics.raycast({ x, y: from, z }, DOWN, 80)?.point.y ?? null;

  beforeAll(async () => {
    await Physics.init();
    physics = new Physics();
    manager = new LevelManager({ physics, scene: new THREE.Scene() });
    hub = new Hub();
    await manager.load(hub);
  });
  afterAll(() => {
    manager.dispose();
    physics.dispose();
  });

  it('出生點、檢查點與各區傳送點腳下有地面，且在區域內', () => {
    for (const s of hub.data.spawnPoints) expect(groundAt(s.pos[0], s.pos[2], s.pos[1] + 0.5), s.id).toBeCloseTo(s.pos[1], 2);
    for (const c of hub.data.checkpoints) expect(groundAt(c.pos[0], c.pos[2], c.pos[1] + 0.5), c.id).toBeCloseTo(c.pos[1], 2);
    for (const z of hub.data.zones) {
      const sp = zoneSpawn(z);
      expect(groundAt(sp.pos[0], sp.pos[2], sp.pos[1] + 0.5), z.id).toBeCloseTo(sp.pos[1], 2);
    }
    expect(hub.zoneAt({ x: HUB_SPAWNS.arrival.pos[0], y: 1, z: HUB_SPAWNS.arrival.pos[2] })?.id).toBe('arrival');
  });

  it('終端站位在地面上（y = 0），前方 1.5 m 站得住且沒有擋住', () => {
    for (const [id, s] of Object.entries(HUB_STATIONS)) {
      expect(groundAt(s.pos[0], s.pos[2], 0.5), id).toBeCloseTo(0, 2);
      const yaw = (s.yaw * Math.PI) / 180;
      const fx = s.pos[0] + Math.sin(yaw) * 1.5;
      const fz = s.pos[2] + Math.cos(yaw) * 1.5;
      expect(groundAt(fx, fz, 2.5), `${id} 前方`).toBeCloseTo(0, 2);
    }
  });

  it('二樓迴廊（y = 5）由坡道連到地面；觀景台高 0.9 m；觀景步道 y = 7.5', () => {
    expect(groundAt(-14, 0, 6)).toBeCloseTo(HUB_LAYOUT.mezzanineY, 2);
    const mid = groundAt(-14, 28, 6)!;
    expect(mid).toBeGreaterThan(1);
    expect(mid).toBeLessThan(HUB_LAYOUT.mezzanineY);
    expect(groundAt(0, -25, 3)).toBeCloseTo(HUB_LAYOUT.deckY, 2);
    expect(groundAt(0, -34.2, 9)).toBeCloseTo(HUB_LAYOUT.catwalk.y, 2);
  });

  it('站內是封閉的：從抵達區往四個方向水平打都會撞到牆或窗', () => {
    const eye = { x: 0, y: 1.6, z: 27 };
    for (const dir of [
      { x: 1, y: 0, z: 0 },
      { x: -1, y: 0, z: 0 },
      { x: 0, y: 0, z: 1 },
      { x: 0, y: 0, z: -1 },
    ]) {
      const hit = physics.raycast(eye, dir, 200);
      expect(hit, JSON.stringify(dir)).not.toBeNull();
    }
  });

  it('站內靶場：只有假人與移動靶（沒有無人機，所以不會掉落物品）', () => {
    const bus = new EventBus<GameEvents>();
    const targets = new TargetManager({ physics, bus, config: TARGET_CONFIG, dronesEnabled: () => true });
    targets.build(HUB_TARGET_LAYOUT);
    expect(targets.drones.length).toBe(0);
    expect(targets.dummies.length).toBe(HUB_TARGET_LAYOUT.dummies.length + (HUB_TARGET_LAYOUT.defenseDummies?.length ?? 0) + HUB_TARGET_LAYOUT.rails.length);
    for (const d of targets.dummies) expect(groundAt(d.position.x, d.position.z, 0.5)).toBeCloseTo(0, 2);
    // 換回訓練場的擺放：無人機回來。
    targets.build(TRAINING_TARGET_LAYOUT);
    expect(targets.drones.length).toBeGreaterThan(0);
    targets.dispose();
  });
});

describe('關卡輪流載入：貼圖、材質、碰撞體回到基準（M4-01 待驗證項）', () => {
  it('錨點站 ↔ 訓練場 20 次：貼圖與材質數、場景子物件、碰撞體數回到同一個關卡的基準', { timeout: 20_000 }, async () => {
    await Physics.init();
    const cfg = { size: 16, tileMeters: 5, maxAnisotropy: 0 };
    const lib = new MaterialLibrary({ textures: new TextureCache(cfg, 1, syncGenerator), textureConfig: cfg, maxAnisotropy: 1 });
    const physics = new Physics();
    const scene = new THREE.Scene();
    const m = new LevelManager({ physics, scene, visuals: lib });
    const base = { textures: lib.textures.size, materials: lib.all().length };
    const seen: Record<string, { textures: number; materials: number; colliders: number }> = {};
    for (let i = 0; i < 20; i++) {
      for (const lvl of [new Hub(), new TrainingGround()] as Level[]) {
        await m.load(lvl, { waitForVisuals: false });
        const now = { textures: lib.textures.size, materials: lib.all().length, colliders: physics.world.colliders.len() };
        if (!seen[lvl.id]) seen[lvl.id] = now;
        else expect(now, `${lvl.id} 第 ${i + 1} 次`).toEqual(seen[lvl.id]);
        expect(scene.children.length).toBe(1);
      }
    }
    m.unload();
    expect(lib.textures.size).toBe(base.textures);
    expect(lib.all().length).toBe(base.materials);
    expect(physics.world.colliders.len()).toBe(0);
    // 錨點站專屬的材質（站內地板、牆板、天花板…）卸載後釋放；共用的發光條保留。
    expect(seen[HUB_ID]!.materials).toBeGreaterThan(base.materials);
    expect(seen[TRAINING_GROUND_ID]!.materials).toBeGreaterThan(base.materials);
    lib.dispose();
    physics.dispose();
  });
});

describe('場景切換（SceneFlow）', () => {
  async function rig(opts: { failOn?: TravelTarget } = {}) {
    await Physics.init();
    const physics = new Physics();
    const bus = new EventBus<GameEvents>();
    const levels = new LevelManager({ physics, scene: new THREE.Scene(), bus });
    await levels.load(new Hub());
    const backpack = new Backpack(5);
    for (let i = 0; i < 5; i++) backpack.add(weapon(900 + i, { rarity: 'rare' }));
    backpack.equipped[0] = generate({ level: 10, seed: 950, rarity: 'epic' });
    backpack.modules.thruster = generateModule({ level: 10, seed: 951, slot: 'thruster' });
    backpack.addCredits(1234);
    backpack.addShards(56);
    const ammo = new AmmoPools();
    ammo.amounts.normal -= 17;
    const player = { pos: [0, 0, 0] as [number, number, number], yaw: 0, health: 30 };
    const calls: string[] = [];
    let frozen = false;
    const flow = new SceneFlow({
      levels,
      create: (t) => {
        if (t === opts.failOn) return new (class extends Hub {
          override build(): void {
            throw new Error('建構失敗（測試）');
          }
        })();
        return t === 'hub' ? new Hub() : new TrainingGround();
      },
      nameOf: (t) => (t === 'hub' ? '錨點站' : '訓練室'),
      targetOf: (id) => (id === HUB_ID ? 'hub' : id === TRAINING_GROUND_ID ? 'training' : null),
      textures: () => ({ done: 1, total: 1 }),
      saveFlush: () => calls.push('save'),
      beforeUnload: () => calls.push('beforeUnload'),
      place: (lvl, spawnId) => {
        const s = lvl.getSpawn(spawnId);
        player.pos = [s.pos.x, s.pos.y, s.pos.z];
        player.yaw = s.yaw;
        player.health = 100;
        calls.push(`place:${lvl.id}:${spawnId ?? ''}`);
      },
      warmup: async () => void calls.push('warmup'),
      freeze: (on) => {
        frozen = on;
        calls.push(on ? 'freeze' : 'unfreeze');
      },
      config: { fadeIn: 0, fadeOut: 0, minShow: 0, holdTime: 0.5 },
      wait: async () => undefined,
    });
    return { physics, bus, levels, backpack, ammo, player, calls, flow, isFrozen: () => frozen };
  }

  it('錨點站 → 訓練室 → 錨點站：背包、武器欄、模組、晶幣、碎片、備彈不變；出生點依目的地；流程順序', async () => {
    const r = await rig();
    const snap = () => JSON.stringify({ items: r.backpack.items, eq: r.backpack.equipped, mod: r.backpack.modules, c: r.backpack.credits, s: r.backpack.shards, ammo: { ...r.ammo.amounts } });
    const before = snap();
    expect(r.flow.here).toBe('hub');
    const a = await r.flow.travel('training');
    expect(a?.ok).toBe(true);
    expect(r.levels.current?.id).toBe(TRAINING_GROUND_ID);
    expect(r.flow.here).toBe('training');
    expect(r.player.pos).toEqual([0, 0.3, 62]);
    expect(r.calls).toEqual(['freeze', 'save', 'beforeUnload', `place:${TRAINING_GROUND_ID}:`, 'warmup', 'unfreeze']);
    expect(snap()).toBe(before);
    // 已在目的地：不動作。
    expect(await r.flow.travel('training')).toBeNull();
    r.calls.length = 0;
    const b = await r.flow.travel('hub', 'from-training');
    expect(b?.ok).toBe(true);
    expect(r.levels.current?.id).toBe(HUB_ID);
    expect(r.player.pos).toEqual([...HUB_SPAWNS.fromTraining.pos]);
    expect(r.calls.at(-3)).toBe(`place:${HUB_ID}:from-training`);
    expect(snap()).toBe(before);
    expect(r.flow.history.map((h) => h.to)).toEqual(['training', 'hub']);
    expect(r.isFrozen()).toBe(false);
    r.levels.dispose();
    r.physics.dispose();
  });

  it('切換中再要求切換：忽略（回傳 null）', async () => {
    const r = await rig();
    const p1 = r.flow.travel('training');
    expect(r.flow.busy).toBe(true);
    expect(await r.flow.travel('training')).toBeNull();
    expect((await p1)?.ok).toBe(true);
    expect(r.flow.busy).toBe(false);
    r.levels.dispose();
    r.physics.dispose();
  });

  it('建構失敗：回到出發的關卡、恢復模擬，結果記錄錯誤', async () => {
    const r = await rig({ failOn: 'training' });
    const res = await r.flow.travel('training');
    expect(res?.ok).toBe(false);
    expect(res?.error).toMatch(/建構失敗/);
    expect(r.levels.current?.id).toBe(HUB_ID);
    expect(r.isFrozen()).toBe(false);
    expect(r.flow.busy).toBe(false);
    r.levels.dispose();
    r.physics.dispose();
  });

  it('訓練場的「返回錨點站」終端在出生平台上', async () => {
    await Physics.init();
    const physics = new Physics();
    const m = new LevelManager({ physics, scene: new THREE.Scene() });
    await m.load(new TrainingGround());
    const p = TRAINING_RETURN_TERMINAL.pos;
    expect(physics.raycast({ x: p[0], y: 3, z: p[2] }, { x: 0, y: -1, z: 0 }, 10)?.point.y).toBeCloseTo(p[1], 2);
    expect(createTrainingGroundData().spawnPoints[0]!.pos[1]).toBe(p[1]);
    m.dispose();
    physics.dispose();
  });
});
