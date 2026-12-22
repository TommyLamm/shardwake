// M2-05：背包模型（裝備、卸下、鎖定、垃圾、分解）、排序與篩選、DPS／擊殺時間估算、存檔整合（晶核碎片、旗標）、
// 背包配色對比度、選單根畫面與暫停原因、新按鍵的預設綁定。
import { describe, expect, it } from 'vitest';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { Game } from '@/core/Game';
import { ACTIONS, ACTION_INFO } from '@/input/Actions';
import { BROWSER_RESERVED_CODES, Bindings, DEFAULT_BINDINGS, validateCode } from '@/input/Bindings';
import {
  INVENTORY_CONFIG,
  Inventory,
  defaultQuery,
  estimateWeapon,
  magCycle,
  perShotDamage,
  queryItems,
  salvageShards,
  sanitizeQuery,
  timeToKill,
  ttkTargetsText,
  type InventoryEvent,
  type InventoryWeapons,
} from '@/inventory';
import { Backpack } from '@/loot/Backpack';
import { serializeItem, type ItemInstance } from '@/loot/ItemInstance';
import { createPityState } from '@/loot/LootTables';
import { generate, summarizeDef, toWeaponDef } from '@/loot/WeaponGenerator';
import { RARITY_IDS } from '@/loot/tables/rarity';
import { SAVE_FORMAT, createSaveData, loadoutParticipant, parseSave, serializeSave } from '@/save';
import { detailCells, statCells, compareDirection } from '@/ui/inventory/itemStats';
import { INVENTORY_PALETTE, inventoryContrast, rarityTextColor } from '@/ui/inventory/itemView';
import { MenuNav, rootForMode } from '@/ui/menu/MenuNav';
import { AMMO_CONFIG, AmmoPools } from '@/weapons/AmmoPools';
import { cloneWeaponDef, type WeaponDef } from '@/weapons/WeaponDef';
import { ASSAULT_RIFLE, defaultLoadout } from '@/weapons/archetypes';
import { WeaponSim } from './helpers/weaponSim';

class FakeWeapons implements InventoryWeapons {
  slots: ({ def: WeaponDef } | null)[] = defaultLoadout().map((def) => ({ def }));
  activeSlot = 0;
  equip(slot: number, def: WeaponDef | null) {
    this.slots[slot] = def ? { def } : null;
    return null;
  }
  selectSlot(slot: number) {
    if (!this.slots[slot] || slot === this.activeSlot) return false;
    this.activeSlot = slot;
    return true;
  }
}

function item(seed: number, extra: Parameters<typeof generate>[0] extends infer O ? Partial<O> : never = {}): ItemInstance {
  const it = generate({ level: 10, seed, ...extra });
  it.acquiredAt = 1000 + seed;
  return it;
}

function rig(capacity = 60) {
  const weapons = new FakeWeapons();
  const backpack = new Backpack(weapons.slots.length, { capacity });
  const inv = new Inventory({ backpack, weapons, toDef: (it) => toWeaponDef(it), defaults: defaultLoadout });
  const events: InventoryEvent[] = [];
  inv.subscribe((e) => events.push(e));
  return { weapons, backpack, inv, events };
}

describe('Inventory 模型', () => {
  it('裝備：背包物品進武器欄，原型被取代；已有物品時交換到原本的位置', () => {
    const { weapons, backpack, inv, events } = rig();
    const a = item(1, { rarity: 'rare' });
    const b = item(2, { rarity: 'epic' });
    const c = item(3);
    backpack.add(a);
    backpack.add(b);
    backpack.add(c);
    const v0 = backpack.version;
    expect(inv.equip(a.uid, 2).ok).toBe(true);
    expect(weapons.slots[2]!.def.id).toBe(a.uid);
    expect(inv.slotItem(2)).toBe(a);
    expect(backpack.items.map((i) => i.uid)).toEqual([b.uid, c.uid]);
    expect(backpack.version).toBeGreaterThan(v0);
    // b 換到欄位 2：a 回到 b 原本的位置（第 0 格）。
    expect(inv.equip(b.uid, 2).ok).toBe(true);
    expect(inv.slotItem(2)).toBe(b);
    expect(backpack.items.map((i) => i.uid)).toEqual([a.uid, c.uid]);
    expect(events.filter((e) => e.type === 'equip').length).toBe(2);
    const last = events.filter((e) => e.type === 'equip').at(-1)!;
    expect(last.type === 'equip' && last.replaced?.uid).toBe(a.uid);
  });

  it('滿背包也能交換裝備（一進一出）；欄位之間交換，目標是原型時來源欄恢復自己的原型', () => {
    const { weapons, backpack, inv } = rig(2);
    const a = item(1);
    const b = item(2);
    backpack.add(a);
    backpack.add(b);
    expect(backpack.full).toBe(true);
    expect(inv.equip(a.uid, 0).ok).toBe(true);
    expect(inv.equip(b.uid, 0).ok).toBe(true);
    expect(backpack.count).toBe(1);
    expect(inv.slotItem(0)).toBe(b);
    // 欄位 0 的 b 移到欄位 3（原型）：欄位 0 恢復欄位 0 的原型。
    const proto0 = defaultLoadout()[0]!.id;
    expect(inv.equip(b.uid, 3).ok).toBe(true);
    expect(inv.slotItem(3)).toBe(b);
    expect(inv.slotItem(0)).toBeNull();
    expect(weapons.slots[0]!.def.id).toBe(proto0);
    // 欄位之間交換物品。
    expect(inv.equip(a.uid, 0).ok).toBe(true);
    expect(inv.equip(b.uid, 0).ok).toBe(true);
    expect(inv.slotItem(0)).toBe(b);
    expect(inv.slotItem(3)).toBe(a);
    expect(inv.equip(b.uid, 0)).toEqual({ ok: false, reason: 'same' });
    expect(inv.equip('nope', 0)).toEqual({ ok: false, reason: 'missing' });
    expect(inv.equip(a.uid, 9)).toEqual({ ok: false, reason: 'slot' });
  });

  it('卸下：放回背包第一格、欄位恢復原型；背包滿時拒絕', () => {
    const { weapons, backpack, inv } = rig(2);
    const a = item(1);
    backpack.add(a);
    inv.equip(a.uid, 1);
    expect(inv.unequip(1).ok).toBe(true);
    expect(backpack.items[0]).toBe(a);
    expect(weapons.slots[1]!.def.id).toBe(defaultLoadout()[1]!.id);
    expect(inv.unequip(1)).toEqual({ ok: false, reason: 'missing' });
    inv.equip(a.uid, 1);
    backpack.add(item(2));
    backpack.add(item(3));
    expect(inv.unequip(1)).toEqual({ ok: false, reason: 'full' });
  });

  it('鎖定與垃圾：鎖定清除垃圾、鎖定的不能標垃圾或分解；裝備中的不能標垃圾或分解；裝備時清除垃圾', () => {
    const { backpack, inv } = rig();
    const a = item(1, { rarity: 'common' });
    const b = item(2, { rarity: 'common' });
    backpack.add(a);
    backpack.add(b);
    expect(inv.setJunk(a.uid, true).ok).toBe(true);
    expect(a.junk).toBe(true);
    const v = backpack.version;
    expect(inv.toggleLock(a.uid).ok).toBe(true);
    expect(backpack.version).toBeGreaterThan(v);
    expect(a.locked).toBe(true);
    expect(a.junk).toBe(false);
    expect(inv.setJunk(a.uid, true)).toEqual({ ok: false, reason: 'locked' });
    expect(inv.salvage(a.uid)).toEqual({ ok: false, reason: 'locked' });
    inv.toggleJunk(b.uid);
    expect(b.junk).toBe(true);
    inv.equip(b.uid, 0);
    expect(b.junk).toBe(false);
    expect(inv.setJunk(b.uid, true)).toEqual({ ok: false, reason: 'equipped' });
    expect(inv.salvage(b.uid)).toEqual({ ok: false, reason: 'equipped' });
    // 裝備中的物品可以鎖定。
    expect(inv.toggleLock(b.uid).ok).toBe(true);
    expect(b.locked).toBe(true);
  });

  it('分解得到晶核碎片；一鍵分解只處理沒有鎖定的垃圾', () => {
    const { backpack, inv, events } = rig();
    const items = [item(1, { rarity: 'common' }), item(2, { rarity: 'rare' }), item(3, { rarity: 'epic' }), item(4, { rarity: 'legendary' })];
    for (const it of items) backpack.add(it);
    const r = inv.salvage(items[1]!.uid);
    expect(r.ok && r.shards).toBe(salvageShards('rare', 10));
    expect(backpack.shards).toBe(salvageShards('rare', 10));
    inv.setJunk(items[0]!.uid, true);
    inv.setJunk(items[2]!.uid, true);
    expect(inv.junkItems().length).toBe(2);
    const before = backpack.shards;
    const all = inv.salvageJunk();
    expect(all.ok && all.count).toBe(2);
    expect(backpack.shards - before).toBe(salvageShards('common', 10) + salvageShards('epic', 10));
    expect(backpack.items.map((i) => i.uid)).toEqual([items[3]!.uid]);
    expect(inv.salvageJunk()).toEqual({ ok: false, reason: 'missing' });
    expect(events.some((e) => e.type === 'salvage' && e.items.length === 2)).toBe(true);
    expect(events.some((e) => e.type === 'denied')).toBe(true);
  });

  it('分解確認：沒有標記垃圾、稀有度 ≥ confirmFromTier 才需要確認', () => {
    const { inv } = rig();
    expect(inv.needsConfirm(item(1, { rarity: 'rare' }))).toBe(false);
    const epic = item(2, { rarity: 'epic' });
    expect(inv.needsConfirm(epic)).toBe(true);
    epic.junk = true;
    expect(inv.needsConfirm(epic)).toBe(false);
  });

  it('碎片換算：稀有度越高越多、等級加成、資料表可調', () => {
    let last = -1;
    for (const r of RARITY_IDS) {
      const v = salvageShards(r, 1);
      expect(v).toBeGreaterThan(last);
      last = v;
    }
    expect(salvageShards('rare', 26)).toBe(Math.round(INVENTORY_CONFIG.salvage.shards.rare * (1 + INVENTORY_CONFIG.salvage.perLevel * 25)));
    expect(salvageShards('rare', Number.NaN)).toBe(INVENTORY_CONFIG.salvage.shards.rare);
  });
});

describe('排序與篩選', () => {
  const list = (): ItemInstance[] => {
    const a = item(1, { rarity: 'common', archetype: 'shotgun', level: 30 });
    const b = item(2, { rarity: 'legendary', archetype: 'smg', level: 5 });
    const c = item(3, { rarity: 'rare', archetype: 'assaultRifle', level: 20 });
    const d = item(4, { rarity: 'rare', archetype: 'beamGun', level: 25 });
    a.acquiredAt = 40;
    b.acquiredAt = 10;
    c.acquiredAt = 30;
    d.acquiredAt = 20;
    d.locked = true;
    a.junk = true;
    return [a, b, c, d];
  };

  it('四種排序 + DPS 排序', () => {
    const items = list();
    const ids = (sort: Parameters<typeof queryItems>[1]['sort'], helpers = {}) => queryItems(items, { ...defaultQuery(), sort }, helpers).map((i) => i.seed);
    expect(ids('rarity')).toEqual([2, 4, 3, 1]);
    expect(ids('level')).toEqual([1, 4, 3, 2]);
    expect(ids('type')).toEqual([3, 1, 2, 4]);
    expect(ids('acquired')).toEqual([1, 3, 4, 2]);
    expect(ids('dps', { dpsOf: (it: ItemInstance) => it.seed * 10 })).toEqual([4, 3, 2, 1]);
  });

  it('篩選：稀有度（複選）、類型、元素、標記；模組頁籤目前是空的', () => {
    const items = list();
    const q = (patch: Partial<ReturnType<typeof defaultQuery>>) => queryItems(items, { ...defaultQuery(), ...patch }, { elementOf: (it) => (it.seed === 3 ? 'arc' : null) }).map((i) => i.seed);
    expect(q({ rarities: ['rare'] })).toEqual([4, 3]);
    expect(q({ rarities: ['rare', 'common'] })).toEqual([4, 3, 1]);
    expect(q({ archetype: 'smg' })).toEqual([2]);
    expect(q({ element: 'arc' })).toEqual([3]);
    expect(q({ element: 'kinetic' })).toEqual([2, 4, 1]);
    expect(q({ mark: 'locked' })).toEqual([4]);
    expect(q({ mark: 'junk' })).toEqual([1]);
    expect(q({ mark: 'unmarked' })).toEqual([2, 3]);
    expect(q({ category: 'module' })).toEqual([]);
    expect(q({ category: 'weapon' })).toEqual(q({ category: 'all' }));
  });

  it('存起來的偏好：不認得的值改用預設', () => {
    expect(sanitizeQuery(null)).toEqual(defaultQuery());
    const q = sanitizeQuery({ category: 'module', sort: 'level', rarities: ['epic', 'bogus', 'common'], archetype: 'nope', element: 'cryo', mark: 'junk', extra: 1 });
    expect(q).toEqual({ category: 'module', sort: 'level', rarities: ['common', 'epic'], archetype: 'all', element: 'cryo', mark: 'junk', moduleSlot: 'all' });
    // M2-06：模組欄篩選
    expect(sanitizeQuery({ moduleSlot: 'thruster' }).moduleSlot).toBe('thruster');
    expect(sanitizeQuery({ moduleSlot: 'jetpack' }).moduleSlot).toBe('all');
  });
});

/** 測試用的簡單武器：每發 100、600 rpm、彈匣 mag、換彈 2 s。 */
function simpleDef(mag: number, extra: (d: WeaponDef) => void = () => {}): WeaponDef {
  const d = cloneWeaponDef(ASSAULT_RIFLE) as WeaponDef;
  d.fire = { ...d.fire, mode: 'auto', rpm: 600, pellets: 1 };
  delete d.fire.spinUp;
  d.damage = { ...d.damage, base: 100 };
  delete d.projectile;
  delete d.element;
  d.ammo = { type: 'mag', mag, reloadTactical: 1.5, reloadEmpty: 2, reloadAmmoPoint: 0.5, reserve: 'infinite' };
  extra(d);
  return d;
}

describe('DPS 與擊殺時間估算', () => {
  const target = (shield: number, armor: number, hull: number) => ({ id: 't', name: 't', shield, armor, hull });

  it('過熱式武器：射擊間隔夠長時自然冷卻，持續 DPS 與實際射擊相符（M5-08）', () => {
    for (const archetype of ['railSniper', 'shotgun', 'plasmaLauncher', 'handCannon', 'assaultRifle', 'smg'] as const) {
      const item = generate({ level: 10, seed: 7, rarity: 'common', archetype, manufacturer: 'pulse' });
      const def = toWeaponDef(item);
      expect(def.ammo.type, archetype).toBe('heat');
      const e = estimateWeapon(def);
      const sim = new WeaponSim({ loadout: [def] });
      sim.run(1);
      const before = sim.count('weapon:fire');
      for (let i = 0; i < 120 * 60; i++) {
        if (def.fire.mode === 'auto') sim.input.down('fire');
        else if (i % 4 === 0) sim.input.up('fire').down('fire');
        sim.step();
      }
      const real = ((sim.count('weapon:fire') - before) / 60) * e.perShot;
      expect(e.sustainedDps / real, archetype).toBeGreaterThan(0.94);
      expect(e.sustainedDps / real, archetype).toBeLessThan(1.06);
    }
    // 自動武器（沒有冷卻的間隔）維持原本的算法：1 / heatPerShot 發後散熱。
    const smg = toWeaponDef(generate({ level: 10, seed: 7, rarity: 'common', archetype: 'smg', manufacturer: 'pulse' }));
    if (smg.ammo.type !== 'heat') throw new Error('smg');
    expect(magCycle(smg)).toEqual({ shots: Math.round(1 / smg.ammo.heatPerShot), reload: smg.ammo.overheatTime });
  });
  it('每發傷害、彈匣循環與爆發／持續 DPS', () => {
    const d = simpleDef(30);
    expect(perShotDamage(d)).toBe(100);
    expect(magCycle(d)).toEqual({ shots: 30, reload: 2 });
    const e = estimateWeapon(d);
    expect(e.burstDps).toBeCloseTo(1000, 6);
    // 一個循環：29 個間隔（2.9 s）+ 換彈 2 s，打出 30 發。
    expect(e.sustainedDps).toBeCloseTo(3000 / 4.9, 6);
    expect(e.layerDps.armor).toBeCloseTo(e.sustainedDps * 0.8, 6);
  });

  it('擊殺時間：逐發時間軸、換彈、元素倍率', () => {
    expect(timeToKill(simpleDef(30), target(0, 0, 1000))).toBeCloseTo(0.9, 6);
    // 彈匣 4：第 5 發在 0.3 + 2 = 2.3 s，第 9 發在 4.6 s，第 10 發 4.7 s。
    expect(timeToKill(simpleDef(4), target(0, 0, 1000))).toBeCloseTo(4.7, 6);
    // 電弧對護盾 ×2：5 發。
    const arc = simpleDef(30, (d) => (d.element = { type: 'arc', chance: 0, potency: 1 }));
    expect(timeToKill(arc, target(1000, 0, 0))).toBeCloseTo(0.4, 6);
    // 動能對裝甲 ×0.8：每發 80 → 13 發（第 13 發在 1.2 s）。
    expect(timeToKill(simpleDef(30), target(0, 1000, 0))).toBeCloseTo(1.2, 6);
    // 三層：護盾 500（5 發）→ 裝甲 500（每發 80，跨層的殘量換算）→ 機體 1000。
    const t3 = timeToKill(simpleDef(100), target(500, 500, 1000));
    expect(t3).toBeGreaterThan(0.9 + 0.5);
    expect(timeToKill(simpleDef(30), target(0, 0, 0))).toBe(0);
  });

  it('打不動或超過上限為 Infinity；顯示「> 上限」', () => {
    const zero = simpleDef(30, (d) => (d.damage.base = 0));
    expect(timeToKill(zero, target(0, 0, 1000))).toBe(Infinity);
    expect(timeToKill(simpleDef(1), target(0, 0, 1e6), { cap: 10 })).toBe(Infinity);
    const cells = detailCells(estimateWeapon(zero), estimateWeapon(simpleDef(30)));
    expect(cells.find((c) => c.label.includes('機體'))!.value).toBe(`> ${INVENTORY_CONFIG.ttkCap}s`);
    expect(cells.find((c) => c.label.includes('機體'))!.dir).toBe(-1);
  });

  it('連發與射速爬升的時間軸', () => {
    const burst = simpleDef(30, (d) => (d.fire = { ...d.fire, mode: 'burst', rpm: 120, burstCount: 3, burstRpm: 1200 }));
    // 每輪 3 發（輪內 0.05 s），每輪開始間隔 0.5 s：第 4 發在 0.5 s。
    expect(timeToKill(burst, target(0, 0, 400))).toBeCloseTo(0.5, 6);
    const e = estimateWeapon(burst);
    expect(e.burstDps).toBeGreaterThan(0);
    const spin = simpleDef(200, (d) => (d.fire.spinUp = { startMult: 0.5, time: 1, decay: 1 }));
    const flat = simpleDef(200);
    expect(timeToKill(spin, target(0, 0, 3000))).toBeGreaterThan(timeToKill(flat, target(0, 0, 3000)));
  });

  it('生成武器：爆發 DPS 與物品卡的每秒傷害一致（同一個每發傷害與射速）', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const def = toWeaponDef(generate({ level: 15, seed }));
      const e = estimateWeapon(def);
      const s = summarizeDef(def);
      expect(Number.isFinite(e.sustainedDps)).toBe(true);
      expect(e.sustainedDps).toBeLessThanOrEqual(e.burstDps + 1e-6);
      if (!def.fire.spinUp) expect(Math.abs(e.burstDps - s.dps) / Math.max(1, s.dps)).toBeLessThan(0.02);
      for (const tg of INVENTORY_CONFIG.ttkTargets) expect(e.ttk[tg.id]).toBeGreaterThan(0);
    }
  });

  it('比較列：越大越好與越小越好、彈匣與過熱不互比', () => {
    const a = summarizeDef(simpleDef(30));
    const b = summarizeDef(simpleDef(20, (d) => (d.damage.base = 120)));
    const cells = statCells(a, b);
    const dmg = cells.find((c) => c.label === '傷害')!;
    expect(dmg.dir).toBe(-1);
    expect(dmg.delta).toBe('▼20');
    const mag = cells.find((c) => c.label === '彈匣')!;
    expect(mag.dir).toBe(1);
    expect(statCells(a, null).every((c) => c.delta === '' && c.otherBar === -1)).toBe(true);
    expect(compareDirection(Infinity, 3, true)).toBe(-1);
    expect(compareDirection(3, Infinity, true)).toBe(1);
    expect(ttkTargetsText()).toContain('三層 護盾 500＋裝甲 500＋機體 1000');
  });
});

describe('存檔整合', () => {
  it('晶核碎片、鎖定與垃圾旗標往返；格式 1 沒有碎片時為 0（不需要升格式）', () => {
    const weapons = new FakeWeapons();
    const backpack = new Backpack(weapons.slots.length);
    const ammo = new AmmoPools({ config: AMMO_CONFIG });
    const p = loadoutParticipant({ weapons, backpack, ammo, pity: createPityState() });
    const a = item(1);
    const b = item(2);
    a.locked = true;
    b.junk = true;
    backpack.add(a);
    backpack.add(b);
    backpack.addShards(37);
    backpack.addCredits(5);
    const d = createSaveData(1, weapons.slots.length);
    p.write(d);
    expect(d.currencies).toEqual({ credits: 5, shards: 37 });
    const json = JSON.parse(JSON.stringify(serializeSave(d, { savedAt: 2, gameVersion: 't' })));
    expect(json.format).toBe(SAVE_FORMAT);
    const r = parseSave(json);
    if (r.kind !== 'ok') throw new Error(r.kind);
    const w2 = new FakeWeapons();
    const bp2 = new Backpack(w2.slots.length);
    loadoutParticipant({ weapons: w2, backpack: bp2, ammo, pity: createPityState() }).read(r.data, 'load');
    expect(bp2.shards).toBe(37);
    expect(bp2.items.map((i) => [i.uid, i.locked, i.junk])).toEqual([
      [a.uid, true, false],
      [b.uid, false, true],
    ]);
    // M2-04 寫的格式 1 存檔（沒有 shards）。
    const old = { format: 1, inventory: [serializeItem(a)], equipped: { weapons: [null, null, null, null, null], activeSlot: 0 }, currencies: { credits: 9 } };
    const r2 = parseSave(old);
    if (r2.kind !== 'ok') throw new Error(r2.kind);
    const bp3 = new Backpack(5);
    loadoutParticipant({ weapons: new FakeWeapons(), backpack: bp3, ammo, pity: createPityState() }).read(r2.data, 'load');
    expect(bp3.shards).toBe(0);
    expect(bp3.credits).toBe(9);
    expect(bp3.items[0]!.locked).toBe(true);
  });
});

describe('介面與輸入', () => {
  it('背包配色：主要文字與稀有度文字在面板上對比度 ≥ 4.5', () => {
    for (const k of ['text', 'dim', 'good', 'bad', 'accent', 'warn'] as const) expect(inventoryContrast(INVENTORY_PALETTE[k])).toBeGreaterThanOrEqual(4.5);
    for (const r of RARITY_IDS) expect(inventoryContrast(rarityTextColor(r))).toBeGreaterThanOrEqual(4.5);
  });

  it('暫停原因 inventory → 選單根畫面 inventory；改原因不改模式、發 game:pauseReason', () => {
    expect(rootForMode('paused', 'inventory')).toBe('inventory');
    expect(rootForMode('paused', 'user')).toBe('pause');
    const nav = new MenuNav();
    nav.syncMode('paused', 'inventory');
    expect(nav.current).toBe('inventory');
    const bus = new EventBus<GameEvents>();
    const game = new Game({ bus });
    const seen: string[] = [];
    bus.on('game:mode', (e) => seen.push(`${e.from}>${e.to}:${e.reason ?? ''}`));
    bus.on('game:pauseReason', (e) => seen.push(`reason:${e.reason}`));
    game.setMode('title');
    expect(game.setPauseReason('user')).toBe(false);
    game.start();
    expect(game.pause('inventory')).toBe(true);
    expect(game.setPauseReason('pointerlock')).toBe(true);
    expect(game.mode).toBe('paused');
    expect(game.pauseReason).toBe('pointerlock');
    nav.syncMode(game.mode, game.pauseReason);
    expect(nav.current).toBe('pause');
    expect(seen).toEqual(['boot>title:', 'title>playing:', 'playing>paused:inventory', 'reason:pointerlock']);
  });

  it('新動作接在尾端、預設 Tab／I 與 Z，不是瀏覽器保留鍵，可以重新綁定', () => {
    // M5-01 之後在尾端加入 skills（順序決定 InputFrame 的位元，只能往後加）。
    // 位元位置固定：M5-02 只在後面再加（手雷、超載）。
    expect(ACTIONS.slice(27, 30)).toEqual(['inventory', 'compare', 'skills']);
    expect(ACTION_INFO.inventory.immediate).toBe(true);
    expect(DEFAULT_BINDINGS.inventory).toEqual(['Tab', 'KeyI']);
    expect(DEFAULT_BINDINGS.compare).toEqual(['KeyZ']);
    for (const c of [...DEFAULT_BINDINGS.inventory, ...DEFAULT_BINDINGS.compare]) {
      expect(BROWSER_RESERVED_CODES.has(c)).toBe(false);
      expect(validateCode('inventory', c).error).toBeUndefined();
    }
    const b = new Bindings();
    expect(b.actionsFor('Tab')).toEqual(['inventory']);
    expect(b.bind('inventory', 0, 'KeyB').ok).toBe(true);
    expect(b.actionsFor('KeyB')).toEqual(['inventory']);
    expect(b.bind('inventory', 0, 'F5').ok).toBe(false);
  });
});
