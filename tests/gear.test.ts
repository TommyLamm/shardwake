// M2-06 裝備模組：StatAggregator（順序、快取與失效）、玩家數值接線、模組生成（種子可重現）、模組效果、
// GearSystem（換裝即時生效、事件效果、暫時效果）、背包與 Inventory 的模組欄、存檔往返與舊存檔相容、掉落表。
import { describe, expect, it } from 'vitest';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { Rng } from '@/core/Rng';
import { PlayerHealth, defaultPlayerHealthConfig } from '@/combat/PlayerHealth';
import { GearSystem, gearSource, previewModuleSwap } from '@/gear/GearSystem';
import type { GearHost } from '@/gear/GearPerks';
import { MODULE_TABLES, generateModule, moduleAffixText, moduleEffects, moduleScore, summarizeModule } from '@/gear/ModuleGenerator';
import { MODULE_ITEM_FORMAT, parseModule, serializeModule, type ModuleItem } from '@/gear/ModuleItem';
import { buildModuleGeometry } from '@/gear/ModuleModel';
import { MODULE_AFFIXES, MODULE_RARITY_SLOTS, MODULE_SLOT_IDS, MODULE_TYPES } from '@/gear/ModuleTables';
import { Inventory, queryItems, defaultQuery, type InventoryWeapons } from '@/inventory/Inventory';
import { Backpack } from '@/loot/Backpack';
import { serializeItem } from '@/loot/ItemInstance';
import { createPityState, rollDrops, DROP_CONFIG } from '@/loot/LootTables';
import { generate, toWeaponDef } from '@/loot/WeaponGenerator';
import { RARITY_IDS } from '@/loot/tables/rarity';
import { Abilities } from '@/player/Abilities';
import { defaultMovementConfig } from '@/player/MovementConfig';
import { SAVE_FORMAT, createSaveData, parseSave, serializeSave } from '@/save';
import { createPlayerStats } from '@/stats/PlayerStats';
import { StatAggregator } from '@/stats/StatAggregator';
import { moduleStatCells, previewCells } from '@/ui/inventory/moduleView';
import { defaultLoadout } from '@/weapons/archetypes';
import type { WeaponDef } from '@/weapons/WeaponDef';

function mod(slot: ModuleItem['slot'], affixes: string[] = [], seed = 7, rarity: ModuleItem['rarity'] = 'epic', level = 10): ModuleItem {
  return generateModule({ level, seed, rarity, slot, affixes, acquiredAt: 1000 + seed });
}

class FakeHost implements GearHost {
  shieldValue = 100;
  maxShield = 100;
  alive = true;
  shockwaves: [number, number][] = [];
  impulses: { x: number; y: number; z: number }[] = [];
  restored: number[] = [];
  yanks = 0;
  yankHit = true;
  range = 30;
  shield() {
    return { alive: this.alive, shield: this.shieldValue, maxShield: this.maxShield };
  }
  restoreShield(amount: number) {
    const add = Math.min(amount, this.maxShield - this.shieldValue);
    this.shieldValue += add;
    this.restored.push(amount);
    return add;
  }
  shockwave(radius: number, damage: number) {
    this.shockwaves.push([radius, damage]);
    return true;
  }
  impulse(dv: { x: number; y: number; z: number }) {
    this.impulses.push({ ...dv });
  }
  viewDir(out: { x: number; y: number; z: number }) {
    out.x = 0;
    out.y = 0;
    out.z = -1;
    return out;
  }
  yank() {
    this.yanks++;
    return this.yankHit;
  }
  grappleRange() {
    return this.range;
  }
}

function gearRig() {
  const bus = new EventBus<GameEvents>();
  const stats = createPlayerStats({ movement: defaultMovementConfig(), health: defaultPlayerHealthConfig() });
  const backpack = new Backpack(5);
  const host = new FakeHost();
  const gear = new GearSystem({ stats, bus, host, getModules: () => backpack.modules });
  return { bus, stats, backpack, host, gear };
}

describe('StatAggregator', () => {
  it('依 base → gear → skill → buff 計算（每層先加後乘），套用規則（整數、上下限）', () => {
    const base = { a: 10, b: 2.6 };
    const agg = new StatAggregator<'a' | 'b'>({ keys: ['a', 'b'], base: (k) => base[k], rules: { b: { integer: true, min: 0, max: 5 } } });
    expect(agg.get('a')).toBe(10);
    agg.setSource('g', 'gear', [{ stat: 'a', add: 5 }, { stat: 'a', mul: 2 }]);
    agg.setSource('s', 'skill', [{ stat: 'a', add: 1 }]);
    agg.setSource('x', 'buff', [{ stat: 'a', mul: 0.5 }]);
    // ((10 + 5) × 2 + 1) × 0.5
    expect(agg.get('a')).toBeCloseTo(15.5);
    const b = agg.breakdown('a');
    expect(b.base).toBe(10);
    expect(b.layers.gear.value).toBeCloseTo(30);
    expect(b.layers.skill.value).toBeCloseTo(31);
    expect(b.final).toBeCloseTo(15.5);
    agg.setSource('b', 'gear', [{ stat: 'b', add: 10 }]);
    expect(agg.get('b')).toBe(5);
    agg.setSource('b', 'gear', [{ stat: 'b', add: 0.3 }]);
    expect(agg.get('b')).toBe(2);
  });

  it('快取：沒有改變時命中；修正改變或基礎值改變（調參面板）時重算', () => {
    const base = { a: 1 };
    const agg = new StatAggregator<'a'>({ keys: ['a'], base: (k) => base[k] });
    agg.get('a');
    const misses = agg.counters.misses;
    for (let i = 0; i < 5; i++) agg.get('a');
    expect(agg.counters.misses).toBe(misses);
    expect(agg.counters.hits).toBeGreaterThanOrEqual(5);
    const rev = agg.revision;
    agg.setSource('g', 'gear', [{ stat: 'a', add: 1 }]);
    expect(agg.revision).toBeGreaterThan(rev);
    expect(agg.get('a')).toBe(2);
    expect(agg.counters.misses).toBe(misses + 1);
    // 同樣的修正再設一次：不改版本。
    const rev2 = agg.revision;
    agg.setSource('g', 'gear', [{ stat: 'a', add: 1 }]);
    expect(agg.revision).toBe(rev2);
    // 基礎值改變（調參面板改 MovementConfig）。
    base.a = 5;
    expect(agg.get('a')).toBe(6);
    // 移除來源、單一修正的移除函式。
    agg.removeSource('g');
    expect(agg.get('a')).toBe(5);
    const off = agg.addModifier({ stat: 'a', mul: 2 });
    expect(agg.get('a')).toBe(10);
    off();
    expect(agg.get('a')).toBe(5);
    // 不認得的數值被忽略。
    agg.setSource('bad', 'gear', [{ stat: 'zzz' as 'a', add: 100 }]);
    expect(agg.get('a')).toBe(5);
  });

  it('preview：預覽換掉來源後的數值，不改變目前的修正與版本', () => {
    const agg = new StatAggregator<'a'>({ keys: ['a'], base: () => 2 });
    agg.setSource('g', 'gear', [{ stat: 'a', add: 1 }]);
    const rev = agg.revision;
    expect(agg.preview('a', { g: { layer: 'gear', mods: [{ stat: 'a', add: 3 }] } })).toBe(5);
    expect(agg.preview('a', { g: null })).toBe(2);
    expect(agg.get('a')).toBe(3);
    expect(agg.revision).toBe(rev);
  });

  it('subscribe：修正改變時通知', () => {
    const agg = new StatAggregator<'a'>({ keys: ['a'], base: () => 1 });
    let n = 0;
    const off = agg.subscribe(() => n++);
    agg.setSource('g', 'gear', [{ stat: 'a', add: 1 }]);
    agg.clearLayer('gear');
    off();
    agg.setSource('g', 'gear', [{ stat: 'a', add: 1 }]);
    expect(n).toBe(2);
  });
});

describe('玩家數值接線', () => {
  it('Abilities 讀最終值：推進器模組「額外 Dash」讓 Dash 充能 2 → 3，卸下回 2；不修改 MovementConfig', () => {
    const cfg = defaultMovementConfig();
    const stats = createPlayerStats({ movement: cfg });
    const abilities = new Abilities(cfg, stats);
    const before = abilities.dash.max;
    stats.setSource(gearSource('thruster'), 'gear', moduleEffects(mod('thruster', ['thruster.extraDash'])).mods);
    expect(abilities.dash.max).toBe(before + 1);
    expect(cfg.dashCharges).toBe(before);
    stats.setSource(gearSource('thruster'), 'gear', []);
    expect(abilities.dash.max).toBe(before);
  });

  it('Abilities.modifiers 寫入同一個彙整（buff 層），與模組疊加', () => {
    const cfg = defaultMovementConfig();
    const stats = createPlayerStats({ movement: cfg });
    const abilities = new Abilities(cfg, stats);
    stats.setSource('gear:thruster', 'gear', [{ stat: 'dashCharges', add: 1 }]);
    const off = abilities.modifiers.add({ stat: 'dashCharges', add: 1, source: 'test' });
    expect(abilities.stat('dashCharges')).toBe(cfg.dashCharges + 2);
    off();
    expect(abilities.stat('dashCharges')).toBe(cfg.dashCharges + 1);
  });

  it('PlayerHealth 讀護盾的最終值：容量增加後上限立即改變，回復速度使用修正值', () => {
    const cfg = defaultPlayerHealthConfig();
    const stats = createPlayerStats({ movement: defaultMovementConfig(), health: cfg });
    const health = new PlayerHealth({ config: cfg, stats });
    expect(health.state.maxShield).toBe(cfg.maxShield);
    stats.setSource('gear:shield', 'gear', [{ stat: 'maxShield', add: 30 }, { stat: 'shieldRegenRate', mul: 2 }]);
    health.step(1 / 60);
    expect(health.state.maxShield).toBe(cfg.maxShield + 30);
    expect(health.shieldRegenRate).toBeCloseTo(cfg.shieldRegenRate * 2);
    // 新增的容量從 0 開始回復（這一步已回復一點）；回滿後護盾 = 新上限。
    expect(health.restoreShield(1000)).toBeGreaterThan(25);
    expect(health.state.shield).toBeCloseTo(cfg.maxShield + 30, 5);
  });
});

describe('模組生成', () => {
  it('同種子同結果（可重現）；不同種子不同 uid', () => {
    const a = generateModule({ level: 12, seed: 42 });
    const b = generateModule({ level: 12, seed: 42 });
    expect(a).toEqual(b);
    const c = generateModule({ level: 12, seed: 43 });
    expect(c.uid).not.toBe(a.uid);
    expect(a.kind).toBe('module');
    expect(MODULE_SLOT_IDS).toContain(a.slot);
  });

  it('稀有度決定詞綴數；指定的詞綴優先；傳說與原型有傳說詞綴', () => {
    for (const rarity of RARITY_IDS) {
      for (let seed = 1; seed < 30; seed++) {
        const m = generateModule({ level: 10, seed, rarity });
        const slots = MODULE_RARITY_SLOTS[rarity];
        expect(m.affixes.length).toBe(slots.normal + slots.legendary);
        for (const a of m.affixes) {
          if (!a.id) continue;
          const def = MODULE_AFFIXES[a.id]!;
          expect(def.slot).toBe(m.slot);
        }
      }
    }
    const forced = mod('thruster', ['thruster.extraDash']);
    expect(forced.affixes.map((a) => a.id)).toContain('thruster.extraDash');
    const legend = generateModule({ level: 10, seed: 5, rarity: 'legendary', slot: 'grapple' });
    expect(legend.affixes.some((a) => a.id?.includes('.legend.'))).toBe(true);
  });

  it('基礎數值在範圍內且等級越高容量越大；說明文字與實際修正一致', () => {
    const lo = generateModule({ level: 1, seed: 9, slot: 'shield', rarity: 'rare' });
    const hi = generateModule({ level: 40, seed: 9, slot: 'shield', rarity: 'rare' });
    const cap = (m: ModuleItem) => moduleEffects(m).mods.find((x) => x.stat === 'maxShield' && x.add !== undefined)!.add!;
    expect(cap(hi)).toBeGreaterThan(cap(lo));
    for (const slot of MODULE_SLOT_IDS) {
      const m = generateModule({ level: 10, seed: 3, slot, rarity: 'epic' });
      const fx = moduleEffects(m);
      for (const s of MODULE_TYPES[slot].stats) expect(fx.mods.some((x) => x.stat === s.stat)).toBe(true);
      const sum = summarizeModule(m);
      expect(sum.stats.length).toBe(MODULE_TYPES[slot].stats.length);
      for (const a of m.affixes) if (a.id) expect(moduleAffixText(a, m.itemLevel)).not.toMatch(/\{/);
    }
    const dash = mod('thruster', ['thruster.extraDash']);
    expect(moduleEffects(dash).mods).toContainEqual({ stat: 'dashCharges', add: 1 });
    expect(summarizeModule(dash).affixes.join('\n')).toContain('Dash 充能 +1');
  });

  it('序列化往返；不認得的詞綴保留；格式錯誤回傳 null', () => {
    const m = mod('grapple', ['grapple.yank']);
    const s = JSON.parse(JSON.stringify(serializeModule(m)));
    expect(s.format).toBe(MODULE_ITEM_FORMAT);
    expect(parseModule(s)).toEqual(m);
    s.affixes.push({ kind: 'normal', id: 'grapple.future', tier: 2, roll: 0.5 });
    const p = parseModule(s);
    expect(p?.affixes.at(-1)?.id).toBe('grapple.future');
    expect(moduleEffects(p!).mods.length).toBeGreaterThan(0);
    expect(parseModule({ ...s, slot: 'jetpack' })).toBeNull();
    expect(parseModule(null)).toBeNull();
  });

  it('地面模型：三種剪影都是非索引、含 position／normal／color 的幾何', () => {
    // M7-07：手雷與超載核心依種類各有外形，頂點數都不同。
    const shapes = new Set<number>();
    const kinds = MODULE_SLOT_IDS.flatMap((slot) => Object.keys(MODULE_TYPES[slot].variants ?? { '': 0 }).map((variant) => [slot, variant] as const));
    for (const [slot, variant] of kinds) {
      const g = buildModuleGeometry(slot, 'rare', variant);
      shapes.add(g.getAttribute('position').count);
      expect(g.index).toBeNull();
      for (const a of ['position', 'normal', 'color']) expect(g.getAttribute(a)).toBeTruthy();
      expect(g.getAttribute('uv')).toBeUndefined();
      expect(g.getAttribute('position').count).toBeLessThan(3072);
      g.dispose();
    }
    expect(shapes.size).toBe(kinds.length);
  });
});

describe('GearSystem', () => {
  it('裝備／換下模組：修正立即套用與移除，送出 gear:equip', () => {
    const { bus, stats, backpack, gear } = gearRig();
    const equips: string[] = [];
    bus.on('gear:equip', (e) => equips.push(`${e.slot}:${e.uid ?? '-'}`));
    const base = stats.get('dashCharges');
    const m = mod('thruster', ['thruster.extraDash']);
    backpack.setModule('thruster', m);
    gear.step(1 / 60);
    expect(stats.get('dashCharges')).toBe(base + 1);
    expect(gear.equippedUid('thruster')).toBe(m.uid);
    // 同一個模組不重複套用。
    const applied = gear.applied;
    gear.step(1 / 60);
    expect(gear.applied).toBe(applied);
    backpack.setModule('thruster', null);
    gear.step(1 / 60);
    expect(stats.get('dashCharges')).toBe(base);
    expect(equips).toEqual([`thruster:${m.uid}`, 'thruster:-']);
  });

  it('破盾震波：護盾被打破時觸發並有冷卻；被格擋或沒破盾時不觸發', () => {
    const { bus, backpack, host, gear } = gearRig();
    backpack.setModule('shield', mod('shield', ['shield.breakNova']));
    gear.step(1 / 60);
    const dmg = (shieldBroken: boolean, blocked = false) =>
      bus.emit('player:damaged', {
        amount: 10,
        shieldDamage: 10,
        healthDamage: 0,
        shieldBroken,
        blocked,
        source: 'test',
        weaponId: '',
        sourcePos: { x: 0, y: 0, z: 0 },
      } as GameEvents['player:damaged']);
    dmg(false);
    dmg(true, true);
    expect(host.shockwaves.length).toBe(0);
    dmg(true);
    expect(host.shockwaves.length).toBe(1);
    expect(gear.triggered).toContain('shield.breakNova');
    dmg(true);
    expect(host.shockwaves.length).toBe(1);
    for (let i = 0; i < 60 * 9; i++) gear.step(1 / 60);
    dmg(true);
    expect(host.shockwaves.length).toBe(2);
  });

  it('破盾加速：暫時效果寫入 buff 層，到期移除；死亡時清除', () => {
    const { bus, stats, backpack, gear } = gearRig();
    backpack.setModule('shield', mod('shield', ['shield.breakHaste']));
    gear.step(1 / 60);
    bus.emit('player:damaged', { amount: 1, shieldDamage: 1, healthDamage: 0, shieldBroken: true, blocked: false, source: '', weaponId: '', sourcePos: { x: 0, y: 0, z: 0 } } as GameEvents['player:damaged']);
    expect(stats.get('moveSpeed')).toBeGreaterThan(1);
    expect(gear.activeBuffs.length).toBe(1);
    for (let i = 0; i < 60 * 6; i++) gear.step(1 / 60);
    expect(stats.get('moveSpeed')).toBe(1);
    bus.emit('player:damaged', { amount: 1, shieldDamage: 1, healthDamage: 0, shieldBroken: true, blocked: false, source: '', weaponId: '', sourcePos: { x: 0, y: 0, z: 0 } } as GameEvents['player:damaged']);
    expect(stats.get('moveSpeed')).toBeGreaterThan(1);
    bus.emit('player:died', { source: '', weaponId: '', deaths: 1 });
    expect(stats.get('moveSpeed')).toBe(1);
  });

  it('滿盾增傷：護盾全滿時武器傷害倍率提高，不滿時取消；卸下時移除', () => {
    const { stats, backpack, host, gear } = gearRig();
    backpack.setModule('shield', mod('shield', ['shield.fullPower']));
    gear.step(1 / 60);
    expect(stats.get('weaponDamage')).toBeGreaterThan(1);
    host.shieldValue = 50;
    gear.step(1 / 60);
    expect(stats.get('weaponDamage')).toBe(1);
    host.shieldValue = 100;
    gear.step(1 / 60);
    expect(stats.get('weaponDamage')).toBeGreaterThan(1);
    backpack.setModule('shield', null);
    gear.step(1 / 60);
    expect(stats.get('weaponDamage')).toBe(1);
  });

  it('抓鉤：拉扯在發射時查詢目標；彈弓在脫鉤時往視線加速（落空不加速）並縮短冷卻', () => {
    const { bus, stats, backpack, host, gear } = gearRig();
    const cd = stats.get('grappleCooldown');
    backpack.setModule('grapple', mod('grapple', ['grapple.yank', 'grapple.legend.slingshot'], 11, 'legendary'));
    gear.step(1 / 60);
    expect(stats.get('grappleCooldown')).toBeLessThan(cd);
    bus.emit('player:grappleFire', { origin: { x: 0, y: 1, z: 0 }, dir: { x: 0, y: 0, z: -1 } });
    expect(host.yanks).toBe(1);
    expect(gear.triggered).toContain('grapple.yank');
    bus.emit('player:grappleRelease', { reason: 'close', duration: 1 });
    expect(host.impulses.length).toBe(1);
    expect(host.impulses[0]!.z).toBeLessThan(0);
    bus.emit('player:grappleRelease', { reason: 'mantle', duration: 1 });
    expect(host.impulses.length).toBe(1);
  });

  it('推進器 Dash 回盾、擊殺回盾、第二口氣', () => {
    const { bus, backpack, host, gear } = gearRig();
    backpack.setModule('thruster', mod('thruster', ['thruster.dashShield']));
    backpack.setModule('shield', mod('shield', ['shield.killRestore', 'shield.legend.secondWind'], 3, 'legendary'));
    gear.step(1 / 60);
    host.shieldValue = 10;
    bus.emit('player:dash', { charges: 1 } as unknown as GameEvents['player:dash']);
    expect(host.restored.length).toBe(1);
    bus.emit('target:killed', { kind: 'drone', point: { x: 0, y: 0, z: 0 } } as unknown as GameEvents['target:killed']);
    expect(host.restored.length).toBe(2);
    host.shieldValue = 0;
    bus.emit('player:damaged', { amount: 1, shieldDamage: 1, healthDamage: 0, shieldBroken: true, blocked: false, source: '', weaponId: '', sourcePos: { x: 0, y: 0, z: 0 } } as GameEvents['player:damaged']);
    expect(gear.triggered).toContain('shield.secondWind');
    expect(host.shieldValue).toBeGreaterThan(0);
  });

  it('預覽：換上模組後的最終數值（目前 → 之後）', () => {
    const { stats } = gearRig();
    const rows = previewModuleSwap(stats, 'thruster', mod('thruster', ['thruster.extraDash']));
    const dash = rows.find((r) => r.stat === 'dashCharges')!;
    expect(dash.next).toBe(dash.now + 1);
    const cells = previewCells(rows);
    expect(cells.find((c) => c.label.includes('Dash'))).toBeTruthy();
    expect(stats.get('dashCharges')).toBe(dash.now);
  });
});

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

describe('背包與 Inventory 的模組欄', () => {
  function rig(capacity = 60) {
    const weapons = new FakeWeapons();
    const backpack = new Backpack(weapons.slots.length, { capacity });
    const inv = new Inventory({ backpack, weapons, toDef: (it) => toWeaponDef(it), defaults: defaultLoadout });
    return { weapons, backpack, inv };
  }

  it('裝備模組到自己的欄位，原本的模組換回同一位置；卸下需要背包空間', () => {
    const { backpack, inv } = rig(2);
    const a = mod('shield', [], 1);
    const b = mod('shield', [], 2);
    backpack.add(a);
    backpack.add(b);
    expect(inv.equip(a.uid, 0).ok).toBe(true);
    expect(inv.moduleAt('shield')?.uid).toBe(a.uid);
    expect(inv.isEquipped(a.uid)).toBe(true);
    expect(inv.items.map((x) => x.uid)).toEqual([b.uid]);
    expect(inv.equipModule(b.uid).ok).toBe(true);
    expect(inv.moduleAt('shield')?.uid).toBe(b.uid);
    expect(inv.items.map((x) => x.uid)).toEqual([a.uid]);
    backpack.add(generate({ level: 5, seed: 99 }));
    const r = inv.unequipModule('shield');
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.reason).toBe('full');
  });

  it('裝備中的模組不能分解或標記垃圾；分解模組得到碎片；查詢支援模組分類與模組欄篩選', () => {
    const { backpack, inv } = rig();
    const a = mod('thruster', [], 1, 'legendary');
    const b = mod('grapple', [], 2, 'common');
    const w = generate({ level: 10, seed: 3 });
    backpack.add(a);
    backpack.add(b);
    backpack.add(w);
    inv.equipModule(a.uid);
    expect(inv.salvage(a.uid).ok).toBe(false);
    expect(inv.setJunk(a.uid, true).ok).toBe(false);
    expect(inv.salvageValue(b)).toBeGreaterThan(0);
    const q = { ...defaultQuery(), category: 'module' as const };
    expect(queryItems(inv.items, q).map((x) => x.uid)).toEqual([b.uid]);
    expect(queryItems(inv.items, { ...defaultQuery(), category: 'weapon' }).map((x) => x.uid)).toEqual([w.uid]);
    expect(queryItems(inv.items, { ...q, moduleSlot: 'thruster' })).toEqual([]);
    const shards = backpack.shards;
    expect(inv.salvage(b.uid).ok).toBe(true);
    expect(backpack.shards).toBeGreaterThan(shards);
  });

  it('模組比較列：同欄模組比較擲骰值；分數排序', () => {
    const a = mod('shield', [], 1, 'rare');
    const b = mod('shield', [], 2, 'rare');
    const cells = moduleStatCells(a, b);
    expect(cells.length).toBe(MODULE_TYPES.shield.stats.length);
    for (const c of cells) expect(c.otherBar).toBeGreaterThanOrEqual(0);
    expect(moduleScore(mod('shield', [], 1, 'legendary'))).toBeGreaterThan(moduleScore(mod('shield', [], 1, 'common')) - 1);
  });

  it('restore：放錯欄的模組放回背包', () => {
    const backpack = new Backpack(5);
    const t = mod('thruster');
    backpack.restore([], [], 0, 0, { shield: t, thruster: null, grapple: null });
    expect(backpack.modules.shield).toBeNull();
    expect(backpack.items.map((x) => x.uid)).toEqual([t.uid]);
  });
});

describe('存檔（格式 1，相容新增）', () => {
  it('背包與模組欄往返', () => {
    const d = createSaveData(1, 5);
    const inBag = mod('grapple', ['grapple.yank'], 4);
    d.inventory = [generate({ level: 3, seed: 1 }), inBag];
    d.equipped.modules.thruster = mod('thruster', ['thruster.extraDash'], 5);
    d.stats.modulesLooted = 3;
    const json = JSON.parse(JSON.stringify(serializeSave(d, { savedAt: 2, gameVersion: '0.1.0' })));
    expect(json.format).toBe(SAVE_FORMAT);
    expect(json.equipped.modules.shield).toBeNull();
    const r = parseSave(json);
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.warnings).toEqual([]);
    expect(r.data.inventory).toEqual(d.inventory);
    expect(r.data.equipped.modules).toEqual(d.equipped.modules);
    expect(r.data.stats.modulesLooted).toBe(3);
  });

  it('M2-05 的舊存檔（沒有模組欄）讀成空的模組欄，武器與進度不變', () => {
    const old = {
      format: 1,
      savedAt: 10,
      gameVersion: '0.1.0',
      profile: { createdAt: 1, playTime: 12 },
      inventory: [JSON.parse(JSON.stringify(serializeItem(generate({ level: 4, seed: 77 }))))],
      equipped: { weapons: [null, null, null, null, null], activeSlot: 0 },
      currencies: { credits: 50, shards: 7 },
      ammo: { normal: 10, special: 2, heavy: 1 },
      loot: { pity: 3 },
      stats: { weaponsLooted: 4 },
    };
    const r = parseSave(old);
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.data.equipped.modules).toEqual({ shield: null, thruster: null, grapple: null, grenade: null, overdrive: null });
    expect(r.data.inventory.length).toBe(1);
    expect(r.data.currencies.credits).toBe(50);
    expect(r.data.stats.weaponsLooted).toBe(4);
  });

  it('無法解讀的模組保留在背包末尾；不認得的模組欄原樣保留', () => {
    const d = createSaveData(1, 5);
    const json = JSON.parse(JSON.stringify(serializeSave(d, { savedAt: 2, gameVersion: '0.1.0' })));
    const broken = { kind: 'module', format: 1, slot: 'shield', uid: 'x' };
    json.inventory.push(broken);
    json.equipped.modules.shield = { ...broken, uid: 'y' };
    json.equipped.modules.reactor = { kind: 'module', future: true };
    const r = parseSave(json);
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.data.equipped.modules.shield).toBeNull();
    expect(r.data.preserved.items.length).toBe(2);
    expect(r.data.preserved.modules.reactor).toEqual({ kind: 'module', future: true });
    const again = JSON.parse(JSON.stringify(serializeSave(r.data, { savedAt: 3, gameVersion: '0.1.0' })));
    expect(again.equipped.modules.reactor).toEqual({ kind: 'module', future: true });
    expect(again.inventory.filter((x: { kind?: string }) => x.kind === 'module').length).toBe(2);
  });
});

describe('掉落表的模組', () => {
  it('Boss 一定掉模組；同亂數同結果；模組種子各不相同；不影響保底', () => {
    for (let seed = 1; seed < 20; seed++) {
      const pity = createPityState();
      const r = rollDrops('boss', { level: 10 }, new Rng(seed), pity);
      expect(r.modules.length).toBeGreaterThanOrEqual(1);
      const again = rollDrops('boss', { level: 10 }, new Rng(seed), createPityState());
      expect(again.modules).toEqual(r.modules);
      expect(new Set(r.modules.map((m) => m.seed)).size).toBe(r.modules.length);
    }
    let total = 0;
    const rng = new Rng(5);
    for (let i = 0; i < 400; i++) total += rollDrops('enemy', { level: 10 }, rng, createPityState()).modules.length;
    const p = DROP_CONFIG.sources.enemy.modules.chance;
    expect(total / 400).toBeGreaterThan(p * 0.4);
    expect(total / 400).toBeLessThan(p * 2);
  });

  it('掉落的模組由種子決定（生成器可重現）', () => {
    const r = rollDrops('chest', { level: 10 }, new Rng(3), createPityState());
    for (const m of r.modules) {
      const a = generateModule({ level: m.level, seed: m.seed, rarity: m.rarity });
      const b = generateModule({ level: m.level, seed: m.seed, rarity: m.rarity });
      expect(a).toEqual(b);
      expect(a.rarity).toBe(m.rarity === 'prototype' ? 'legendary' : m.rarity);
    }
    expect(MODULE_TABLES.types.shield).toBeTruthy();
  });
});
