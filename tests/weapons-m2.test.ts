// M2-01 新原型的執行期：過熱式彈藥（散熱、過熱強制散熱、手動散熱可被開火取消）、射速爬升、光束、連發；都與步長無關。
import { beforeAll, describe, expect, it } from 'vitest';
import { Physics } from '@/physics/Physics';
import { generate, toWeaponDef } from '@/loot';
import { ALL_ARCHETYPES, BEAM_GUN, MACHINE_GUN, NEW_ARCHETYPES, SMG, createArchetype, defaultLoadout } from '@/weapons/archetypes';
import { cloneWeaponDef, magSize, validateWeaponDef, type HeatAmmoDef, type WeaponDef } from '@/weapons/WeaponDef';
import { WeaponSim } from './helpers/weaponSim';

beforeAll(async () => {
  await Physics.init();
});

const RATES = [60, 120, 240] as const;

function loadoutWith(first: WeaponDef): WeaponDef[] {
  const l = defaultLoadout();
  l[0] = first;
  return l;
}

const fireTimes = (sim: WeaponSim): number[] => sim.eventsNamed('weapon:fire').map((e) => e.payload.time as number);

describe('M2-01 新原型', () => {
  it('4 把新原型通過驗證；共 9 種原型；新原型的射擊模式與彈藥', () => {
    expect(NEW_ARCHETYPES).toHaveLength(4);
    expect(ALL_ARCHETYPES).toHaveLength(9);
    for (const d of ALL_ARCHETYPES) expect(validateWeaponDef(d), d.id).toEqual({ ok: true, errors: [] });
    expect(new Set(ALL_ARCHETYPES.map((d) => d.model.frame)).size).toBe(9);
    expect(SMG.fire.rpm).toBeGreaterThan(800);
    expect(BEAM_GUN.ammo.type).toBe('heat');
    expect(BEAM_GUN.fire.beam).toBe(true);
    expect(MACHINE_GUN.fire.spinUp).toBeDefined();
    expect(magSize(BEAM_GUN)).toBe(60);
    expect(createArchetype('burst_rifle')!.fire.mode).toBe('burst');
  });

  it('過熱式：按住開火到過熱 → 強制散熱 → 散完才能再射；與步長無關', () => {
    const results = RATES.map((hz) => {
      const sim = new WeaponSim({ hz, loadout: loadoutWith(createArchetype('beam_gun')!) });
      sim.input.down('fire');
      sim.run(8);
      const w = sim.manager.active!;
      return { times: fireTimes(sim), vents: sim.eventsNamed('weapon:reloadStart').map((e) => [e.payload.kind, e.payload.time]), heat: w.heatAt(sim.time) };
    });
    const base = results[0]!;
    const a = BEAM_GUN.ammo as HeatAmmoDef;
    const shots = magSize(BEAM_GUN);
    // 到過熱的發數 = 1 / heatPerShot（按住期間冷卻延遲沒過，不會散熱）。
    expect(base.vents.length).toBeGreaterThanOrEqual(1);
    expect(base.vents[0]![0]).toBe('vent');
    const overheatAt = base.vents[0]![1] as number;
    const before = base.times.filter((t) => t <= overheatAt + 1e-9).length;
    expect(before).toBe(shots);
    // 強制散熱期間不開火；散熱時間 = overheatTime × 熱量（滿 = 1）。
    const resumed = base.times.find((t) => t > overheatAt + 1e-9)!;
    expect(resumed - overheatAt).toBeGreaterThanOrEqual(a.overheatTime - 1e-6);
    for (const r of results.slice(1)) {
      expect(r.times.length).toBe(base.times.length);
      for (let i = 0; i < r.times.length; i++) expect(r.times[i]).toBeCloseTo(base.times[i]!, 9);
      expect(r.heat).toBeCloseTo(base.heat, 9);
    }
  });

  it('過熱式：停火後過了冷卻延遲才開始降溫（線性）；手動散熱可被開火取消並保留熱量', () => {
    const sim = new WeaponSim({ loadout: loadoutWith(createArchetype('beam_gun')!) });
    const a = BEAM_GUN.ammo as HeatAmmoDef;
    sim.input.down('fire');
    sim.run(2);
    sim.input.up('fire');
    const w = sim.manager.active!;
    const t0 = sim.time;
    const h0 = w.heatAt(t0);
    expect(h0).toBeGreaterThan(0.3);
    expect(w.heatAt(t0 + a.coolDelay * 0.5)).toBeCloseTo(h0, 9);
    const later = w.lastShotTime + a.coolDelay + 0.5;
    expect(w.heatAt(later)).toBeCloseTo(h0 - a.coolRate * 0.5, 6);
    // 手動散熱。
    sim.input.tap('reload');
    sim.step();
    expect(w.reloading).toBe(true);
    expect(w.reload.kind).toBe('vent');
    sim.run(0.2);
    const mid = w.heatAt(sim.time);
    expect(mid).toBeLessThan(h0);
    sim.input.down('fire');
    sim.step();
    expect(w.reloading).toBe(false);
    expect(w.heatAt(sim.time)).toBeGreaterThan(0);
  });

  it('射速爬升：開火初期較慢，按住約 spinUp.time 後到滿速；與步長無關', () => {
    const results = RATES.map((hz) => {
      const def = cloneWeaponDef(MACHINE_GUN);
      if (def.ammo.type === 'mag') def.ammo.mag = 100000;
      const sim = new WeaponSim({ hz, loadout: loadoutWith(def) });
      sim.input.down('fire');
      sim.run(4);
      return fireTimes(sim);
    });
    const base = results[0]!;
    const full = 60 / MACHINE_GUN.fire.rpm;
    const first = base[1]! - base[0]!;
    const last = base[base.length - 1]! - base[base.length - 2]!;
    // 第一發後的間隔接近起始倍率（這一發已經讓轉速往上爬了一點）。
    expect(first).toBeGreaterThan(full * 1.5);
    expect(first).toBeLessThanOrEqual(full / MACHINE_GUN.fire.spinUp!.startMult + 1e-9);
    expect(last).toBeCloseTo(full, 9);
    for (const r of results.slice(1)) {
      expect(r.length).toBe(base.length);
      for (let i = 0; i < r.length; i++) expect(r[i]).toBeCloseTo(base[i]!, 9);
    }
  });

  it('PULSE 生成的武器改用過熱式，執行期照常運作', () => {
    const def = toWeaponDef(generate({ level: 5, seed: 99, archetype: 'shotgun', manufacturer: 'pulse', rarity: 'rare' }));
    expect(def.ammo.type).toBe('heat');
    const sim = new WeaponSim({ loadout: loadoutWith(def) });
    // 泵動是半自動：每次重新按下。
    for (let i = 0; i < 60; i++) {
      sim.input.down('fire');
      sim.run(0.2);
      sim.input.up('fire');
      sim.run(0.2);
    }
    expect(sim.count('weapon:fire')).toBeGreaterThan(magSize(def));
    expect(sim.eventsNamed('weapon:reloadStart').every((e) => e.payload.kind === 'vent')).toBe(true);
  });

  it('生成的武器可以裝進武器系統開火（9 種原型 × 5 家廠商）', () => {
    for (const archetype of ['assaultRifle', 'shotgun', 'handCannon', 'railSniper', 'plasmaLauncher', 'smg', 'burstRifle', 'beamGun', 'machineGun'] as const)
      for (const manufacturer of ['cyros', 'anvilcore', 'pulse', 'scrapworks', 'umbra'] as const) {
        const def = toWeaponDef(generate({ level: 20, seed: 3, archetype, manufacturer }));
        const sim = new WeaponSim({ loadout: loadoutWith(def) });
        sim.input.down('fire');
        sim.run(1.5);
        expect(sim.count('weapon:fire'), `${archetype}/${manufacturer}`).toBeGreaterThan(0);
      }
  });
});
