import { describe, expect, it } from 'vitest';
import { AMMO_SUPPLY_CONFIG, AmmoSupply, outOfAmmo, type SupplyWeapon } from '@/loot/AmmoSupply';
import { GATEKEEPER } from '@/boss/gatekeeper';
import { AMMO_CONFIG, ammoCostOf, weaponPoolOf, type AmmoPoolId } from '@/weapons/AmmoPools';
import { defaultLoadout } from '@/weapons/archetypes';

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