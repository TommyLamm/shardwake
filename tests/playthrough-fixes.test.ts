import { beforeAll, describe, expect, it } from 'vitest';
import { AMMO_SUPPLY_CONFIG, AmmoSupply, outOfAmmo, type SupplyWeapon } from '@/loot/AmmoSupply';
import { bossForBiome } from '@/boss/bosses';
import { GATEKEEPER } from '@/boss/gatekeeper';
import { HighGroundTip } from '@/boss/highGroundTip';
import { BossRecords } from '@/boss/records';
import { Bindings } from '@/input/Bindings';
import { GamepadBindings } from '@/input/GamepadBindings';
import { AMMO_CONFIG, ammoCostOf, weaponPoolOf, type AmmoPoolId } from '@/weapons/AmmoPools';
import { defaultLoadout } from '@/weapons/archetypes';
import { Physics } from '@/physics/Physics';
import { BOSS_ARENA, bossArenaPrimitives } from '@/world/levels/BossArena';
import { MovementSim } from './helpers/movementSim';

const DT = 1 / 120;
const gun = (ammo: number, reserve: number, heatDef: unknown = null): SupplyWeapon => ({ ammo, reserve, heatDef });

function make(weapons: (SupplyWeapon | null)[], pools: (AmmoPoolId | null)[], active = { on: true }) {
  const spawned: AmmoPoolId[] = [];
  const supply = new AmmoSupply({ weapons: () => weapons, poolOf: (i) => pools[i] ?? null, active: () => active.on, spawn: (p) => spawned.push(p) });
  const run = (s: number): void => {
    for (let i = 0; i < Math.round(s / DT); i++) supply.step(DT);
  };
  return { supply, spawned, run, active };
}

describe('M5-08 緊急補給（自動試玩：Boss 戰彈藥耗盡無法繼續）', () => {
  it('起始裝備的滿彈藥、全部打中機體，也打不完守門者（所以競技場一定要有彈藥來源）', () => {
    const best: Record<AmmoPoolId, number> = { normal: 0, special: 0, heavy: 0 };
    for (const d of defaultLoadout()) {
      const pool = weaponPoolOf(d);
      if (!pool) continue;
      const perShot = d.damage.base * d.fire.pellets + (d.projectile?.splashDamage ?? 0);
      const mag = d.ammo.type === 'mag' ? d.ammo.mag * perShot : 0;
      best[pool] = Math.max(best[pool], Math.floor(AMMO_CONFIG.pools[pool].capacity / ammoCostOf(d.archetype)) * perShot + mag);
    }
    const total = best.normal + best.special + best.heavy;
    const boss = GATEKEEPER.defense.shield + GATEKEEPER.defense.armor + GATEKEEPER.defense.hull;
    expect(total).toBeLessThan(boss * 0.75);
  });

  it('全部武器打空 delay 秒後，每種用得到的彈藥池各一盒；冷卻後還是空的才再給', () => {
    const w = [gun(0, 0), gun(0, 0), null, gun(0, 0)];
    const t = make(w, ['normal', 'special', null, 'normal']);
    t.run(AMMO_SUPPLY_CONFIG.delay - 0.1);
    expect(t.spawned).toEqual([]);
    t.run(0.2);
    expect(t.spawned).toEqual(['normal', 'special']);
    t.run(AMMO_SUPPLY_CONFIG.cooldown - 1);
    expect(t.supply.stats.supplies).toBe(1);
    t.run(2);
    expect(t.supply.stats.supplies).toBe(2);
  });

  it('只用一種彈藥池時補到 minBoxes 盒', () => {
    const t = make([gun(0, 0)], ['heavy']);
    t.run(2);
    expect(t.spawned).toEqual(['heavy', 'heavy']);
  });

  it('還有子彈、有過熱式武器、沒有武器、死亡或無限備彈時不補給', () => {
    expect(outOfAmmo([gun(0, 0), gun(1, 0)])).toBe(false);
    expect(outOfAmmo([gun(0, 0), gun(0, 5)])).toBe(false);
    expect(outOfAmmo([gun(0, 0), gun(0, 0, {})])).toBe(false);
    expect(outOfAmmo([null, null])).toBe(false);
    const t = make([gun(0, 0)], ['normal'], { on: false });
    t.run(5);
    expect(t.spawned).toEqual([]);
    // 恢復後要重新計時。
    t.active.on = true;
    t.run(1);
    expect(t.spawned).toEqual([]);
    t.run(1);
    expect(t.spawned.length).toBe(2);
  });
});

describe('M5-08 自動試玩：Boss 第三階段的高台', () => {
  beforeAll(() => Physics.init());

  it('起始移動能力從地面上得了四座高台：勾跑牆柱頂的抓鉤柱，柱頂附近按跳脫鉤後甩過去', () => {
    const prim = bossArenaPrimitives();
    BOSS_ARENA.platforms.forEach(([px, pz], i) => {
      const [cx, cz] = BOSS_ARENA.pylons[i]!;
      const a = (20 * Math.PI) / 180;
      const x0 = cx + Math.sign(BOSS_ARENA.center[0] - px) * Math.cos(a) * 9;
      const z0 = cz + Math.sign(BOSS_ARENA.center[1] - pz) * Math.sin(a) * 9;
      const yaw = Math.atan2(-(cx - x0), -(cz - z0));
      const sim = new MovementSim({ primitives: prim, spawn: { pos: [x0, 0, z0], yaw } });
      sim.step(20);
      const p = sim.player.position;
      const v = sim.player.velocity;
      sim.input.setYaw(yaw).setPitch(Math.atan2(11.6 - p.y - 1.65, Math.hypot(cx - p.x, cz - p.z)));
      sim.step(2);
      sim.input.down('grapple');
      expect(sim.runUntil(() => p.y > 8, 2), `高台 ${i}：抓鉤沒有拉上去`).not.toBeNull();
      sim.input.tap('jump').up('grapple');
      let doubled = false;
      const landed = sim.runUntil((s) => {
        const dx = px - (p.x + v.x * 0.3);
        const dz = pz - (p.z + v.z * 0.3);
        const l = Math.hypot(dx, dz) || 1;
        const under = p.y < BOSS_ARENA.platformTop - 0.1 && Math.abs(p.x - px) < 3.4 && Math.abs(p.z - pz) < 3.4;
        const wx = under ? 0 : dx / l;
        const wz = under ? 0 : dz / l;
        s.input.setMove(wx * Math.cos(yaw) - wz * Math.sin(yaw), -wx * Math.sin(yaw) - wz * Math.cos(yaw));
        if (!s.player.grounded && v.y < 0 && (p.y < BOSS_ARENA.platformTop + 0.3 || Math.hypot(p.x - px, p.z - pz) > 3)) {
          if (!doubled) s.input.tap('jump');
          else s.input.down('jump');
          doubled = true;
        } else s.input.up('jump');
        // 落在柱頂（10 m）：再跳一次過去。
        if (s.player.grounded && p.y > 9.5 && p.y < BOSS_ARENA.platformTop - 0.5) {
          doubled = false;
          s.input.tap('jump');
          return false;
        }
        return s.player.grounded;
      }, 6);
      expect(landed, `高台 ${i}`).not.toBeNull();
      expect(p.y, `高台 ${i} 落在 ${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}`).toBeGreaterThan(BOSS_ARENA.platformTop - 0.5);
      // 台面半寬 3 m，加上玩家半徑（可以站在邊緣）。
      expect(Math.max(Math.abs(p.x - px), Math.abs(p.z - pz))).toBeLessThan(3.5);
      sim.dispose();
    });
  });
});

describe('M5-08 第三階段上高台的提示', () => {
  const setup = () => {
    const records = new BossRecords();
    const bindings = new Bindings();
    return { records, bindings, tip: new HighGroundTip(records, (a) => bindings.labelFor(a)) };
  };

  it('四個 Boss 都在晶核階段提示一次；前兩個階段與之後再進入都不提示', () => {
    for (const biome of ['skyCity', 'coolantCore', 'forgeWorks', 'domeGarden']) {
      const { tip, bindings } = setup();
      const def = bossForBiome(biome);
      const core = def.phases.findIndex((p) => p.weak === 'core');
      expect(core, biome).toBeGreaterThan(0);
      for (let i = 0; i < core; i++) expect(tip.phaseStarted(def, i)).toBeNull();
      const text = tip.phaseStarted(def, core);
      expect(text).toContain(bindings.labelFor('grapple'));
      expect(text).toContain(bindings.labelFor('jump'));
      expect(tip.phaseStarted(def, core)).toBeNull();
    }
  });

  it('按鍵名稱跟著目前的裝置（手把）', () => {
    const { tip, bindings } = setup();
    const pad = new GamepadBindings();
    bindings.labelOverride = (a) => pad.labelFor(a, 'xbox');
    const text = tip.phaseStarted(GATEKEEPER, 2);
    expect(text).toContain(pad.labelFor('grapple', 'xbox'));
    expect(text).toContain(pad.labelFor('jump', 'xbox'));
    expect(text).not.toContain('Space');
  });

  it('擊敗過 Boss 的玩家不提示；只挑戰過、沒有擊敗的照常提示', () => {
    const a = setup();
    a.records.attempt('gatekeeper');
    a.records.victory('gatekeeper', 300, 0, 1);
    expect(a.tip.phaseStarted(GATEKEEPER, 2)).toBeNull();
    const b = setup();
    b.records.attempt('gatekeeper');
    expect(b.tip.phaseStarted(GATEKEEPER, 2)).not.toBeNull();
  });
});
