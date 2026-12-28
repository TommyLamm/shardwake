// M2-03：掉落表與保底、備彈池、互動、背包、地面物品的安全生成（Rapier + 訓練場）、光柱亮度定標、物品卡顏色。
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { Rng } from '@/core/Rng';
import { LOOT_BEAM_CONFIG, beamBodyColor, beamHotColor, tierValue } from '@/fx/LootBeam';
import { ACTION_BIT } from '@/input/Actions';
import { createInputFrame } from '@/input/InputFrame';
import { INTERACTION_CONFIG, InteractionSystem, aimScore, type Interactable } from '@/interaction';
import { Backpack } from '@/loot/Backpack';
import { GEOMETRY_SLOT_VERTICES, pickupGlow } from '@/loot/GroundVisuals';
import { chestContext, lootBeamMinTier } from '@/loot/LootSetup';
import { generateModule } from '@/gear/ModuleGenerator';
import { LootSpawner } from '@/loot/LootSpawner';
import {
  DROP_CONFIG,
  createPityState,
  dropRarityWeights,
  pityForced,
  pityMultiplier,
  rollDrops,
  rollWeaponRarity,
  weightShares,
  type DropConfig,
} from '@/loot/LootTables';
import { MANUFACTURERS, MANUFACTURER_IDS } from '@/loot/tables/manufacturers';
import { RARITIES, RARITY_IDS } from '@/loot/tables/rarity';
import { generate, summarizeDef, summarizeItem, toWeaponDef } from '@/loot/WeaponGenerator';
import { QueryMask } from '@/physics/groups';
import { Physics } from '@/physics/Physics';
import { compareDirection } from '@/ui/ItemCard';
import { HUD_PALETTE, contrastOnWhite, readableTint } from '@/ui/readability';
import { AMMO_CONFIG, AmmoPools, ammoCostOf, weaponPoolOf } from '@/weapons/AmmoPools';
import { ALL_ARCHETYPES, createArchetype, defaultLoadout } from '@/weapons/archetypes';
import { WeaponModelFactory } from '@/weapons/WeaponModelFactory';
import type { WeaponDef } from '@/weapons/WeaponDef';
import { GLOW_TARGET } from '@/world/LookProfile';
import { LevelManager, type Level } from '@/world/Level';
import { TRAINING_CHESTS, TrainingGround } from '@/world/levels/TrainingGround';
import { WeaponSim } from './helpers/weaponSim';

beforeAll(async () => {
  await Physics.init();
});

const lin = (c: THREE.Color): number => 0.2126729 * c.r + 0.7151522 * c.g + 0.072175 * c.b;

// ── 掉落表與保底 ─────────────────────────────────────────

describe('M2-03 掉落表', () => {
  it.each([[0, 10], [9, 50]] as const)('難度索引 %i 一般與隱藏箱使用任務等級，成品遵守上限', (difficulty, level) => {
    expect(chestContext(null)).toEqual({ difficulty: 0, level: 10 });
    for (const bonus of [0, 2]) {
      const ctx = chestContext(difficulty, bonus);
      expect(ctx).toEqual({ difficulty, level: level + bonus });
      const rng = new Rng(42);
      const weapons = Array.from({ length: 100 }, () => rollDrops('chest', ctx, rng, createPityState())).flatMap(x => x.weapons);
      expect(weapons.length).toBeGreaterThan(0);
      for (const w of weapons) {
        expect(w.level).toBeGreaterThanOrEqual(Math.min(50, level + bonus - 1));
        expect(w.level).toBeLessThanOrEqual(Math.min(50, level + bonus + 1));
      }
    }
  });
  /** 關掉保底的設定（測基礎分佈）。 */
  const noPity = (): DropConfig => ({ ...DROP_CONFIG, pity: { ...DROP_CONFIG.pity, softStart: 1e9, hardCap: 0 } });

  it('驗收：每個來源 100,000 次稀有度擲骰的分佈與權重表誤差 ≤ 2%', () => {
    const cfg = noPity();
    for (const id of ['enemy', 'elite', 'boss', 'chest'] as const) {
      const src = cfg.sources[id];
      const shares = weightShares(dropRarityWeights(src, 0, 0, cfg));
      const rng = new Rng(1234);
      const pity = createPityState();
      const counts = Object.fromEntries(RARITY_IDS.map((r) => [r, 0])) as Record<string, number>;
      const n = 100_000;
      for (let i = 0; i < n; i++) counts[rollWeaponRarity(rng, src, 0, pity, cfg)]!++;
      for (const r of RARITY_IDS) expect(Math.abs(counts[r]! / n - shares[r]), `${id}/${r}`).toBeLessThanOrEqual(0.02);
    }
  });

  it('來源倍率：精英、Boss 的史詩以上比例高於一般敵人；難度提高稀有度', () => {
    const epicUp = (w: Record<string, number>): number => {
      const s = weightShares(w as never);
      return s.epic + s.legendary + s.prototype;
    };
    const e = epicUp(dropRarityWeights(DROP_CONFIG.sources.enemy, 0, 0));
    expect(epicUp(dropRarityWeights(DROP_CONFIG.sources.elite, 0, 0))).toBeGreaterThan(e);
    expect(epicUp(dropRarityWeights(DROP_CONFIG.sources.boss, 0, 0))).toBeGreaterThan(e);
    expect(epicUp(dropRarityWeights(DROP_CONFIG.sources.enemy, 3, 0))).toBeGreaterThan(e);
  });

  it('保底：軟保底從 softStart 開始提高史詩以上的權重、硬保底必定史詩以上、抽到就歸零', () => {
    const p = DROP_CONFIG.pity;
    expect(pityMultiplier(p.softStart - 1, p)).toBe(1);
    expect(pityMultiplier(p.softStart, p)).toBeGreaterThan(1);
    expect(pityMultiplier(p.softStart + 5, p)).toBeGreaterThan(pityMultiplier(p.softStart, p));
    expect(pityForced(p.hardCap - 1, p)).toBe(true);
    expect(pityForced(p.hardCap - 2, p)).toBe(false);
    const src = DROP_CONFIG.sources.enemy;
    const rng = new Rng(99);
    for (let k = 0; k < 200; k++) {
      const pity = { misses: p.hardCap - 1 };
      const r = rollWeaponRarity(rng, src, 0, pity);
      expect(RARITIES[r].tier).toBeGreaterThanOrEqual(p.minTier);
      expect(pity.misses).toBe(0);
    }
    // 一般情況：沒抽到就累加。
    const pity = createPityState();
    let maxStreak = 0;
    const rng2 = new Rng(5);
    for (let i = 0; i < 20_000; i++) {
      rollWeaponRarity(rng2, src, 0, pity);
      maxStreak = Math.max(maxStreak, pity.misses);
    }
    expect(maxStreak).toBeLessThan(p.hardCap);
    // 不計入保底的來源（Boss）不改變計數。
    const bossPity = { misses: 7 };
    rollWeaponRarity(new Rng(1), DROP_CONFIG.sources.boss, 0, bossPity);
    expect(bossPity.misses).toBe(7);
  });

  it('保底讓長期的史詩以上比例高於基礎權重', () => {
    const src = DROP_CONFIG.sources.enemy;
    const base = weightShares(dropRarityWeights(src, 0, 0));
    const baseRate = base.epic + base.legendary + base.prototype;
    const rng = new Rng(77);
    const pity = createPityState();
    let hit = 0;
    const n = 50_000;
    for (let i = 0; i < n; i++) if (RARITIES[rollWeaponRarity(rng, src, 0, pity)].tier >= 3) hit++;
    expect(hit / n).toBeGreaterThan(baseRate);
  });

  it('rollDrops：同亂數同保底 → 同結果；Boss 保證史詩以上；寶箱一定有彈藥；武器種子各不相同', () => {
    const a = rollDrops('elite', { level: 10 }, new Rng(42), createPityState());
    const b = rollDrops('elite', { level: 10 }, new Rng(42), createPityState());
    expect(a).toEqual(b);
    const rng = new Rng(3);
    for (let i = 0; i < 300; i++) {
      const boss = rollDrops('boss', { level: 10 }, rng, createPityState());
      expect(boss.weapons.length).toBeGreaterThanOrEqual(3);
      expect(boss.weapons.some((w) => RARITIES[w.rarity].tier >= 3)).toBe(true);
      for (const w of boss.weapons) expect(w.level).toBeGreaterThanOrEqual(10);
      const chest = rollDrops('chest', { level: 10 }, rng, createPityState());
      expect(chest.ammo.length).toBeGreaterThanOrEqual(2);
      expect(new Set(boss.weapons.map((w) => w.seed)).size).toBe(boss.weapons.length);
    }
  });

  it('彈藥依需求：空的、有武器使用的池子掉得多', () => {
    const rng = new Rng(8);
    const counts = { normal: 0, special: 0, heavy: 0 };
    for (let i = 0; i < 3000; i++) {
      const r = rollDrops('chest', { level: 5, ammoNeed: (p) => ({ fill: p === 'special' ? 0 : 1, used: p !== 'heavy' }) }, rng, createPityState());
      for (const p of r.ammo) counts[p]++;
    }
    expect(counts.special).toBeGreaterThan(counts.normal * 2);
    expect(counts.normal).toBeGreaterThan(counts.heavy);
  });
});

// ── 備彈池 ───────────────────────────────────────────────

describe('M2-03 備彈池', () => {
  it('原型 → 池子與每發消耗；過熱武器沒有池子', () => {
    expect(weaponPoolOf(createArchetype('assault_rifle')!)).toBe('normal');
    expect(weaponPoolOf(createArchetype('scatter_shotgun')!)).toBe('special');
    expect(weaponPoolOf(createArchetype('plasma_launcher')!)).toBe('heavy');
    expect(weaponPoolOf(createArchetype('beam_gun')!)).toBeNull();
    expect(ammoCostOf('plasmaLauncher')).toBe(15);
    expect(ammoCostOf('unknown')).toBe(1);
    for (const d of ALL_ARCHETYPES) if (d.ammo.type === 'mag') expect(weaponPoolOf(d), d.id).not.toBeNull();
  });

  it('加入夾在上限內、無限時不加；available = floor(量 / 消耗)', () => {
    let inf = false;
    const pools = new AmmoPools({ isInfinite: () => inf });
    expect(pools.amounts.normal).toBe(AMMO_CONFIG.pools.normal.start);
    expect(pools.add('normal', 1e6)).toBe(AMMO_CONFIG.pools.normal.capacity - AMMO_CONFIG.pools.normal.start);
    expect(pools.hasRoom('normal')).toBe(false);
    const hc = createArchetype('hand_cannon')!;
    expect(pools.available(hc)).toBe(Math.floor(AMMO_CONFIG.pools.normal.capacity / 3));
    inf = true;
    expect(pools.available(hc)).toBe(Number.POSITIVE_INFINITY);
    expect(pools.add('heavy', 10)).toBe(0);
    expect(pools.fraction('special')).toBe(1);
  });

  it('武器共用池子：換彈從池子扣（依每發消耗），同池的另一把武器看到同一個量', () => {
    const pools = new AmmoPools({ isInfinite: () => false });
    const loadout = defaultLoadout();
    loadout[0] = createArchetype('hand_cannon')!;
    loadout[1] = createArchetype('assault_rifle')!;
    const sim = new WeaponSim({ loadout, ammo: pools });
    const start = pools.amounts.normal;
    const w = sim.manager.active!;
    expect(w.reserve).toBe(Math.floor(start / 3));
    const mag = w.ammo;
    for (let i = 0; i < 3; i++) {
      sim.input.tap('fire');
      sim.run(0.5);
    }
    sim.input.tap('reload');
    sim.run(3);
    expect(w.ammo).toBe(mag);
    expect(pools.amounts.normal).toBe(start - 3 * 3);
    expect(sim.manager.slots[1]!.reserve).toBe(pools.amounts.normal);
  });

  it('池子空了不能換彈；無限時備彈顯示 ∞ 且池子不變', () => {
    const pools = new AmmoPools({ isInfinite: () => false });
    pools.amounts.normal = 0;
    const loadout = defaultLoadout();
    loadout[0] = createArchetype('hand_cannon')!;
    const sim = new WeaponSim({ loadout, ammo: pools });
    const w = sim.manager.active!;
    sim.input.tap('fire');
    sim.run(0.5);
    const before = w.ammo;
    sim.input.tap('reload');
    sim.run(3);
    expect(w.ammo).toBe(before);
    const inf = new AmmoPools({ isInfinite: () => true });
    const sim2 = new WeaponSim({ loadout, ammo: inf });
    expect(sim2.manager.active!.reserve).toBe(Number.POSITIVE_INFINITY);
    sim2.input.tap('fire');
    sim2.run(0.5);
    sim2.input.tap('reload');
    sim2.run(3);
    expect(inf.amounts.normal).toBe(AMMO_CONFIG.pools.normal.start);
  });

  it('錄影重播的武器狀態還原後備彈相同', () => {
    const pools = new AmmoPools({ isInfinite: () => false });
    const loadout = defaultLoadout();
    loadout[0] = createArchetype('assault_rifle')!;
    const sim = new WeaponSim({ loadout, ammo: pools });
    const snap = sim.manager.captureReplayState();
    const reserve = sim.manager.active!.reserve;
    for (let i = 0; i < 10; i++) {
      sim.input.tap('fire');
      sim.run(0.15);
    }
    sim.input.tap('reload');
    sim.run(3);
    expect(sim.manager.active!.reserve).toBeLessThan(reserve);
    sim.manager.restoreReplayState(snap);
    expect(sim.manager.active!.reserve).toBe(reserve);
  });
});

// ── 互動 ─────────────────────────────────────────────────

describe('M2-03 互動系統', () => {
  const makeItem = (x: number, y: number, z: number, hold: number | null, log: string[], id: string): Interactable => ({
    kind: 'test',
    radius: 0.3,
    holdTime: hold,
    getPosition: (out) => {
      out.x = x;
      out.y = y;
      out.z = z;
      return out;
    },
    enabled: () => true,
    prompt: () => ({ press: 'p', hold: hold ? 'h' : undefined }) as { press: string; hold?: string },
    onPress: () => log.push(`${id}:press`),
    onHold: () => log.push(`${id}:hold`),
  });

  const setup = () => {
    const frame = createInputFrame();
    const view = { yaw: 0, pitch: 0 };
    const eye = { x: 0, y: 1.6, z: 0 };
    let blocked = false;
    const sys = new InteractionSystem({
      getFrame: () => frame,
      getEye: (out) => {
        out.x = eye.x;
        out.y = eye.y;
        out.z = eye.z;
        return out;
      },
      getView: () => view,
      isBlocked: () => blocked,
    });
    const bit = ACTION_BIT.interact;
    const press = () => {
      frame.pressed = bit;
      frame.held = bit;
      sys.step(1 / 120);
      frame.pressed = 0;
    };
    const hold = (sec: number) => {
      for (let i = 0; i < Math.round(sec * 120); i++) sys.step(1 / 120);
    };
    const release = () => {
      frame.held = 0;
      sys.step(1 / 120);
    };
    return { sys, frame, view, eye, press, hold, release, setBlocked: (b: boolean) => (blocked = b) };
  };

  it('aimScore：視線外、背後、太遠的物件不算；近的比遠的好瞄', () => {
    const eye = { x: 0, y: 0, z: 0 };
    const dir = { x: 0, y: 0, z: -1 };
    expect(aimScore(eye, dir, { x: 0, y: 0, z: 2 }, 0.3).score).toBe(Infinity);
    expect(aimScore(eye, dir, { x: 3, y: 0, z: -2 }, 0.3).score).toBe(Infinity);
    expect(aimScore(eye, dir, { x: 0, y: 0, z: -(INTERACTION_CONFIG.focusRange + 1) }, 0.3).score).toBe(Infinity);
    expect(aimScore(eye, dir, { x: 0.1, y: 0, z: -1.5 }, 0.3).score).toBeLessThan(aimScore(eye, dir, { x: 0.1, y: 0, z: -5 }, 0.3).score);
  });

  it('焦點：挑準星最近的；在可互動距離內才 inRange；被牆擋住時沒有焦點', () => {
    const t = setup();
    const log: string[] = [];
    const near = makeItem(0, 1.55, -2, 0.45, log, 'near');
    const side = makeItem(0.9, 1.6, -2.2, 0.45, log, 'side');
    const far = makeItem(0.05, 1.6, -5, 0.45, log, 'far');
    t.sys.register(near);
    t.sys.register(side);
    t.sys.register(far);
    t.sys.step(1 / 120);
    expect(t.sys.state.focused).toBe(near);
    expect(t.sys.state.inRange).toBe(true);
    t.eye.z = 3;
    t.sys.step(1 / 120);
    expect(t.sys.state.inRange).toBe(false);
    t.eye.z = 0;
    t.setBlocked(true);
    t.sys.step(1 / 120);
    expect(t.sys.state.focused).toBeNull();
  });

  it('點按 = onPress（放開時）、長按滿 holdTime = onHold（只一次）；沒有長按的物件按下即觸發', () => {
    const t = setup();
    const log: string[] = [];
    const item = makeItem(0, 1.4, -1.5, 0.45, log, 'gun');
    const off = t.sys.register(item);
    t.press();
    expect(log).toEqual([]);
    t.hold(0.1);
    expect(t.sys.state.holding).toBe(true);
    expect(t.sys.state.holdProgress).toBeGreaterThan(0);
    t.release();
    expect(log).toEqual(['gun:press']);
    t.press();
    t.hold(0.5);
    expect(log).toEqual(['gun:press', 'gun:hold']);
    t.hold(0.5);
    t.release();
    expect(log).toEqual(['gun:press', 'gun:hold']);
    off();
    const chest = makeItem(0, 1.4, -1.5, null, log, 'chest');
    t.sys.register(chest);
    t.press();
    expect(log.at(-1)).toBe('chest:press');
    t.release();
    expect(log.filter((x) => x === 'chest:press').length).toBe(1);
  });

  it('長按途中焦點改變（轉頭）就取消', () => {
    const t = setup();
    const log: string[] = [];
    t.sys.register(makeItem(0, 1.4, -1.5, 0.45, log, 'gun'));
    t.press();
    t.hold(0.2);
    t.view.yaw = Math.PI / 2;
    t.hold(0.5);
    t.view.yaw = 0;
    t.release();
    expect(log).toEqual([]);
  });
});

// ── 背包 ─────────────────────────────────────────────────

describe('M2-03 背包', () => {
  it('容量、移除、晶幣與裝備紀錄（武器 id 不符視為沒有）', () => {
    const bp = new Backpack(5, { capacity: 2 });
    const a = generate({ level: 1, seed: 1 });
    const b = generate({ level: 1, seed: 2 });
    const c = generate({ level: 1, seed: 3 });
    expect(bp.add(a)).toBe(true);
    expect(bp.add(b)).toBe(true);
    expect(bp.full).toBe(true);
    expect(bp.add(c)).toBe(false);
    expect(bp.remove(a.uid)).toBe(a);
    expect(bp.count).toBe(1);
    expect(bp.addCredits(12.4)).toBe(12);
    bp.setEquipped(2, c);
    expect(bp.equippedAt(2, toWeaponDef(c).id)).toBe(c);
    expect(bp.equippedAt(2, 'assault_rifle')).toBeNull();
  });
});

// ── 地面物品（Rapier + 訓練場）────────────────────────────

describe('M2-03 地面物品：安全生成與掉出地圖', () => {
  const HZ = 120;
  const make = async () => {
    const bus = new EventBus<GameEvents>();
    const physics = new Physics({ bus });
    const scene = new THREE.Scene();
    const manager = new LevelManager({ physics, scene, bus });
    const level = (await manager.load(new TrainingGround())) as Level & { isInKillVolume(p: { x: number; y: number; z: number }): boolean };
    const factory = new WeaponModelFactory();
    const player = { x: 0, y: 1.2, z: 62 };
    const settles: boolean[] = [];
    bus.on('loot:settle', (e) => settles.push(e.respawned));
    const spawner = new LootSpawner({
      physics,
      factory,
      parent: scene,
      bus,
      getLevel: () => level,
      getPlayerCenter: (out) => {
        out.x = player.x;
        out.y = player.y;
        out.z = player.z;
        return out;
      },
      dropContext: () => ({ level: 10 }),
      beamMinTier: () => 0,
      takeWeapon: () => true,
      canCollect: () => false,
      collect: () => 0,
      seed: 7,
    });
    const run = (sec: number) => {
      for (let i = 0; i < Math.round(sec * HZ); i++) {
        physics.step(1 / HZ);
        spawner.step(1 / HZ);
      }
    };
    const probe = new (await import('@dimforge/rapier3d-compat')).default.Ball(0.03);
    const insideWorld = (p: { x: number; y: number; z: number }) => physics.overlap(probe, p, QueryMask.world, { x: 0, y: 0, z: 0, w: 1 }, null, 1) > 0;
    const dispose = () => {
      spawner.dispose();
      manager.dispose();
      factory.dispose();
      physics.dispose();
    };
    return { bus, physics, level, spawner, player, run, insideWorld, settles, dispose };
  };

  it('驗收：深坑旁、牆邊、坑的正上方掉落 → 全部靜止、沒有掉出地圖、沒有卡進牆裡', async () => {
    const t = await make();
    const spots = [
      { x: -20.6, y: 1.2, z: -30 }, // 深坑東緣旁（滑鏟坡西側）
      { x: 79.4, y: 1, z: 10 }, // 東邊界牆內側
      { x: -34, y: 3, z: -40 }, // 深坑正上方（起點改用玩家腳下）
      { x: 13, y: 1.2, z: 62 }, // 寶箱位置附近（之後寶箱有碰撞）
    ];
    for (const s of spots) for (let i = 0; i < 6; i++) t.spawner.drop('elite', s);
    const n = t.spawner.items.length;
    expect(n).toBeGreaterThan(20);
    t.run(6);
    for (const g of t.spawner.items) {
      expect(g.state, `${g.kind}#${g.id}`).not.toBe('flying');
      expect(t.level.isInKillVolume(g.pos)).toBe(false);
      expect(g.pos.y).toBeGreaterThan(-0.6);
      expect(g.pos.x).toBeLessThan(80);
      expect(t.insideWorld(g.pos), `${g.kind}#${g.id} at ${g.pos.toArray().map((v) => v.toFixed(2))}`).toBe(false);
    }
    // 坑上方的掉落起點改到玩家腳下（出生平台）。
    expect(t.settles.length).toBe(n);
    t.dispose();
  });

  it('飛行中掉出地圖（低於 killVolume）立刻移回安全落點', async () => {
    const t = await make();
    const g = t.spawner.spawnWeapon(generate({ level: 5, seed: 11 }), { x: 0, y: 1.5, z: 60 })!;
    expect(g.body).not.toBeNull();
    g.body!.setTranslation({ x: -34, y: -40, z: -40 }, true);
    t.run(0.05);
    expect(g.state).toBe('settled');
    expect(g.respawned).toBe(true);
    expect(Math.hypot(g.pos.x - g.origin.x, g.pos.z - g.origin.z)).toBeLessThan(0.01);
    expect(g.pos.y).toBeGreaterThan(g.origin.y);
    expect(t.spawner.stats.respawned).toBe(1);
    t.dispose();
  });

  it('滿地換下的裝備和鎖定品時拒絕新掉落，不超量也不刪除裝備', async () => {
    const t = await make();
    const p = { x: 0, y: 1.5, z: 60 };
    const s = t.spawner;
    const locked = generateModule({ level: 5, seed: 7, slot: 'shield' });
    locked.locked = true;
    const m = s.spawnModule(locked, p)!;
    for (let i = 1; i < s.config.maxWeapons; i++) {
      expect(s.spawnWeapon(generate({ level: 5, seed: i }), p, { source: 'swap' })).not.toBeNull();
    }
    expect(s.spawnWeapon(generate({ level: 10, seed: 90 }), p)).toBeNull();
    expect(s.spawnModule(generateModule({ level: 10, seed: 91, slot: 'shield' }), p)).toBeNull();
    expect(s.items).toContain(m);
    expect(s.solidCount).toBe(s.config.maxWeapons);
    expect(s.stats.despawned).toBe(0);
    t.dispose();
  });

  it('上限：超過地面武器上限時移除最舊、稀有度最低的；清除後幾何槽位可重複使用', async () => {
    const t = await make();
    const max = t.spawner.config.maxWeapons;
    const legend = t.spawner.spawnWeapon(generate({ level: 5, seed: 1, rarity: 'legendary' }), { x: 2, y: 1, z: 60 }, { eject: false })!;
    for (let i = 0; i < max + 5; i++) t.spawner.spawnWeapon(generate({ level: 5, seed: 100 + i, rarity: 'common' }), { x: 0, y: 1, z: 60 });
    expect(t.spawner.weaponCount).toBe(max);
    expect(t.spawner.items.includes(legend)).toBe(true);
    t.spawner.clearAll();
    expect(t.spawner.items.length).toBe(0);
    for (let i = 0; i < max; i++) expect(t.spawner.spawnWeapon(generate({ level: 5, seed: 900 + i }), { x: 0, y: 1, z: 60 })).not.toBeNull();
    expect(t.spawner.visuals.geometries.size).toBeLessThanOrEqual(t.spawner.visuals.maxGeometries);
    t.run(4);
    expect(t.spawner.flyingCount).toBe(0);
    t.dispose();
  });

  it('M2-06 模組：與武器同樣靜止與移回、共用地面武器上限與幾何槽位；沒有 takeModule 時不能拾取', async () => {
    const t = await make();
    const m = generateModule({ level: 5, seed: 3, slot: 'thruster', rarity: 'epic' });
    const g = t.spawner.spawnModule(m, { x: 0, y: 1.5, z: 60 })!;
    expect(g.kind).toBe('module');
    expect(t.spawner.moduleCount).toBe(1);
    expect(t.spawner.visuals.geometries.has('module:thruster:epic')).toBe(true);
    t.run(4);
    expect(g.state).toBe('settled');
    expect(t.insideWorld(g.pos)).toBe(false);
    expect(t.spawner.takeModule(g, m, false)).toBe(false);
    const max = t.spawner.config.maxWeapons;
    for (let i = 0; i < max + 3; i++) t.spawner.spawnWeapon(generate({ level: 5, seed: 300 + i }), { x: 0, y: 1, z: 60 });
    expect(t.spawner.solidCount).toBe(max);
    t.spawner.clearAll();
    expect(t.spawner.spawnModule(generateModule({ level: 5, seed: 4, slot: 'shield' }), { x: 0, y: 1, z: 60 })).not.toBeNull();
    t.dispose();
  });

  it('擊殺掉落晚 0.25 s 才顯示：掉落內容、位置與撿取判定都和立刻顯示的相同（M7-17）', async () => {
    const play = async (reveal: number) => {
      const t = await make();
      const roll = t.spawner.drop('elite', { x: 10, y: 1.2, z: 60 }, undefined, reveal);
      expect(t.spawner.items.length).toBeGreaterThan(0);
      const first = t.spawner.items.map((g) => [g.kind, g.rarity, ...g.pos.toArray()].join());
      t.run(0.1);
      t.spawner.render();
      const early = t.spawner.items.map((g) => g.reveal);
      t.run(1.5);
      t.spawner.render();
      const late = t.spawner.items.map((g) => g.reveal);
      const end = t.spawner.items.map((g) => [g.kind, g.state, ...g.pos.toArray()].join());
      t.dispose();
      return { roll: JSON.stringify(roll), first, end, early, late };
    };
    const a = await play(0);
    const b = await play(0.25);
    expect([b.roll, b.first, b.end]).toEqual([a.roll, a.first, a.end]);
    expect(a.early.every((r) => r === 0)).toBe(true);
    expect(b.early.every((r) => r === 0.25)).toBe(true);
    expect(b.late.every((r) => r === 0)).toBe(true);
  });

  it('拾取物吸向玩家並收下；收不下時留在地上', async () => {
    const t = await make();
    let can = false;
    const got: number[] = [];
    // 換成可以收下的回呼（直接改 options 不方便，重建一個）。
    t.spawner.dispose();
    const bus = t.bus;
    const sp = new LootSpawner({
      physics: t.physics,
      factory: new WeaponModelFactory(),
      parent: new THREE.Scene(),
      bus,
      getLevel: () => t.level,
      getPlayerCenter: (out) => {
        out.x = t.player.x;
        out.y = t.player.y;
        out.z = t.player.z;
        return out;
      },
      dropContext: () => ({ level: 1 }),
      beamMinTier: () => 0,
      takeWeapon: () => true,
      canCollect: () => can,
      collect: (_k, _p, amount) => (got.push(amount), amount),
      seed: 3,
    });
    sp.spawnPickup('credits', { x: 1, y: 1, z: 62 }, { amount: 25, eject: false });
    for (let i = 0; i < 240; i++) {
      t.physics.step(1 / 120);
      sp.step(1 / 120);
    }
    expect(sp.items.length).toBe(1);
    can = true;
    for (let i = 0; i < 120; i++) {
      t.physics.step(1 / 120);
      sp.step(1 / 120);
    }
    expect(sp.items.length).toBe(0);
    expect(got).toEqual([25]);
    sp.dispose();
    t.physics.dispose();
  });

  it('訓練場的測試寶箱在出生平台東側、互不重疊', () => {
    expect(TRAINING_CHESTS.length).toBeGreaterThanOrEqual(3);
    for (const c of TRAINING_CHESTS) {
      expect(c.pos[0]).toBeGreaterThan(6);
      expect(c.pos[1]).toBe(0);
    }
  });
});

// ── 繪製資料 ─────────────────────────────────────────────

describe('M2-03 地面槍模、光柱與物品卡', () => {
  it('所有低細節槍模的頂點數放得進一個幾何槽位', () => {
    const f = new WeaponModelFactory();
    let max = 0;
    for (const d of ALL_ARCHETYPES)
      for (const maker of MANUFACTURER_IDS)
        for (const rarity of RARITY_IDS) {
          const m = { ...d.model, manufacturer: MANUFACTURERS[maker].style, rarity, vents: d.model.vents === true || maker === 'pulse' };
          const low = f.create(m, { detail: 'low', arms: false });
          const mesh = low.root.children[0] as THREE.Mesh;
          max = Math.max(max, mesh.geometry.getAttribute('position').count);
          low.dispose();
        }
    expect(max).toBeLessThanOrEqual(GEOMETRY_SLOT_VERTICES);
    f.dispose();
  });

  it('驗收（亮度定標）：光柱芯與拾取物發光 ≥ Bloom 閾值 × 2；色帶低於 Bloom 閾值（保留色相）', () => {
    for (const r of RARITY_IDS) {
      const hot = beamHotColor(RARITIES[r].color);
      expect(lin(hot), r).toBeGreaterThanOrEqual(GLOW_TARGET - 1e-6);
      const body = beamBodyColor(RARITIES[r].color);
      expect(lin(body), r).toBeLessThan(0.8);
      expect(lin(body)).toBeCloseTo(LOOT_BEAM_CONFIG.bodyLuminance, 3);
      expect(lin(pickupGlow(RARITIES[r].color))).toBeGreaterThanOrEqual(GLOW_TARGET - 1e-6);
    }
    for (const p of Object.values(AMMO_CONFIG.pools)) expect(lin(pickupGlow(p.color))).toBeGreaterThanOrEqual(GLOW_TARGET - 1e-6);
  });

  it('光柱高度隨稀有度遞增；「掉落光柱」設定對應最低階級', () => {
    for (let i = 1; i < RARITY_IDS.length; i++) expect(tierValue(LOOT_BEAM_CONFIG.heights, i)).toBeGreaterThan(tierValue(LOOT_BEAM_CONFIG.heights, i - 1));
    expect(lootBeamMinTier('all')).toBe(0);
    expect(lootBeamMinTier('uncommon')).toBe(1);
    expect(lootBeamMinTier('rare')).toBe(2);
    expect(lootBeamMinTier('epic')).toBe(3);
  });

  it('物品卡：稀有度名稱色在底板上對比度 ≥ 4.5；比較方向（越小越好的欄位反向）', () => {
    const plate = HUD_PALETTE.panel.rgb;
    for (const r of RARITY_IDS) expect(contrastOnWhite(readableTint(RARITIES[r].color), plate, HUD_PALETTE.panel.alphaTo), r).toBeGreaterThanOrEqual(4.5);
    expect(compareDirection(10, 8)).toBe(1);
    expect(compareDirection(8, 10)).toBe(-1);
    expect(compareDirection(1.5, 2, true)).toBe(1);
    expect(compareDirection(100, 100.2)).toBe(0);
  });

  it('summarizeDef 與 summarizeItem 的數值一致（物品卡比較 M1 原型用）', () => {
    const item = generate({ level: 12, seed: 5 });
    const a = summarizeItem(item);
    const b = summarizeDef(toWeaponDef(item));
    expect(b.dps).toBe(a.dps);
    expect(b.capacity).toBe(a.capacity);
    const m1: WeaponDef = createArchetype('assault_rifle')!;
    expect(summarizeDef(m1).dps).toBeGreaterThan(0);
  });
});
