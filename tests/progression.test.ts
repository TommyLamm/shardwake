// M5-01 等級與技能樹：經驗曲線與升級、任務經驗（去重、上限、結算差額）、技能樹資料驗證、每個節點都改變最終數值或行為、
// 即時生效、重置後與裝備加總完全一致、存檔（往返、M4-05 舊存檔換算、重複載入、損壞修復、未知欄位）、介面的純邏輯、平衡表。
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDamageInfo, type DamageInfo } from '@/combat/Damage';
import { PlayerHealth, defaultPlayerHealthConfig } from '@/combat/PlayerHealth';
import { StatusEffects } from '@/combat/StatusEffects';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { GameStorage } from '@/core/Storage';
import type { GearHost } from '@/gear/GearPerks';
import { GearSystem } from '@/gear/GearSystem';
import { generateModule } from '@/gear/ModuleGenerator';
import { hasKey, t } from '@/i18n';
import { Bindings, DEFAULT_BINDINGS, parseBindings } from '@/input/Bindings';
import { Backpack } from '@/loot/Backpack';
import { MISSION_FLOW_CONFIG } from '@/missions/flow/config';
import { computeReward, estimateReward } from '@/missions/flow/rewards';
import { Physics } from '@/physics/Physics';
import { defaultMovementConfig } from '@/player/MovementConfig';
import { BALANCE_MODEL, balanceMarkdown, balanceTable, buildRanks, evaluateBuild } from '@/progression/balance';
import { LEVEL_HARD_CAP, PROGRESSION_CONFIG, XP_HARD_CAP, respecCost, xpForLevel, xpToNext, type ProgressionConfig } from '@/progression/config';
import { MissionXpLedger } from '@/progression/MissionXp';
import { Progression, normalizeLevel, sanitizeRanks } from '@/progression/Progression';
import { parseProgression, progressionParticipant } from '@/progression/save';
import { SKILL_NODES, SKILL_TREE_IDS, nodeMods, nodePerkParams, nodesOfTree, skillNode, treeTotal, validateSkillTrees, type SkillNodeDef, type SkillTreeId } from '@/progression/skills';
import { SkillSystem, applySkillStats, previewSkill, weaponModsFrom } from '@/progression/SkillSystem';
import { SKILL_WEAPON_PERKS } from '@/progression/perks';
import { SaveSystem, createSaveData, parseSave, serializeSave } from '@/save';
import { PLAYER_STAT_IDS, createPlayerStats, type PlayerStatId, type PlayerStats } from '@/stats/PlayerStats';
import { SKILL_LAYOUT, SkillView, ZOOM_MAX, ZOOM_MIN, formatSkillStat, neighbourOf, nodePosition, worldSize } from '@/ui/skills/SkillScreen';
import { createArchetype, defaultLoadout } from '@/weapons/archetypes';
import { Ballistics } from '@/weapons/Ballistics';
import { createWeaponMods } from '@/weapons/Weapon';
import { cloneWeaponDef, type WeaponDef } from '@/weapons/WeaponDef';
import { createLiveStats, type PerkContext } from '@/weapons/perks';
import { MovementSim, boxMinMax, floorBox, type MovementSimOptions } from './helpers/movementSim';
import { TestTarget, WeaponSim, addTargetBall } from './helpers/weaponSim';

beforeAll(async () => {
  await Physics.init();
});

const cfg = (patch: Partial<ProgressionConfig> = {}): ProgressionConfig => ({ ...(JSON.parse(JSON.stringify(PROGRESSION_CONFIG)) as ProgressionConfig), ...patch });
const atLevel = (level: number, c = cfg()): Progression => {
  const p = new Progression(c);
  p.restore({ level, xp: 0, ranks: {}, unknown: {}, extra: {} });
  return p;
};
const buyAll = (p: Progression, tree: SkillTreeId): void => {
  for (let again = true; again; ) {
    again = false;
    for (const n of nodesOfTree(tree)) while (p.buy(n.id)) again = true;
  }
};

class Host implements GearHost {
  shieldValue = 100;
  max = 100;
  speedValue = 0;
  waves: [number, number, string | null | undefined][] = [];
  restored: number[] = [];
  refreshed = 0;
  shield() {
    return { alive: true, shield: this.shieldValue, maxShield: this.max };
  }
  restoreShield(a: number) {
    this.restored.push(a);
    return a;
  }
  shockwave(r: number, d: number, e?: string | null) {
    this.waves.push([r, d, e]);
    return true;
  }
  impulse() {}
  viewDir(out: { x: number; y: number; z: number }) {
    return out;
  }
  yank() {
    return false;
  }
  grappleRange() {
    return 30;
  }
  speed() {
    return this.speedValue;
  }
  refreshMobility() {
    this.refreshed++;
  }
}

/** 玩家數值 + 裝備 + 武器（真的 GearSystem 與 WeaponManager）+ 技能。 */
function rig(level = 30, weapon?: WeaponDef, ballistics = false) {
  const bus = new EventBus<GameEvents>();
  const health = defaultPlayerHealthConfig();
  const stats = createPlayerStats({ movement: defaultMovementConfig(), health });
  const host = new Host();
  const backpack = new Backpack(5);
  const gear = new GearSystem({ stats, bus, host, getModules: () => backpack.modules });
  const physics = ballistics ? new Physics() : null;
  const bal = physics ? new Ballistics({ physics, bus }) : null;
  const loadout = defaultLoadout();
  if (weapon) loadout[0] = weapon;
  const marks: number[] = [];
  const sim = new WeaponSim({
    loadout,
    bus,
    ballistics: bal,
    perkHost: {
      damageMult: () => stats.get('weaponDamage'),
      weaponMods: (def, out) => weaponModsFrom(stats, def?.archetype ?? null, out),
      mark: (_t, v) => void marks.push(v),
    },
  });
  const progression = atLevel(level);
  const skills = new SkillSystem(progression, { stats, gear, weapons: sim.manager });
  skills.apply();
  return { bus, stats, host, backpack, gear, sim, physics, progression, skills, marks };
}

const give = (r: ReturnType<typeof rig>, ranks: Record<string, number>): void => {
  // 直接指定級數（略過前置），只測節點自己的效果。
  (r.progression as unknown as { _ranks: Record<string, number> })._ranks = ranks;
  r.skills.apply();
};

describe('等級與經驗曲線', () => {
  it('每級需求為正整數、單調遞增；滿級 30、共 29 點；總量在合理範圍', () => {
    const c = cfg();
    for (let l = 1; l < 60; l++) {
      expect(Number.isInteger(xpToNext(l, c))).toBe(true);
      expect(xpToNext(l + 1, c)).toBeGreaterThan(xpToNext(l, c));
    }
    expect(xpForLevel(1, c)).toBe(0);
    expect(xpForLevel(2, c)).toBe(xpToNext(1, c));
    expect(atLevel(30).pointsTotal).toBe(29);
    // 標準難度一場約 1500 經驗：第一場至少升 1 級、不到 4 級；滿級 40–100 場。
    const perRun = computeReward({ biome: 'skyCity', difficulty: 0, objective: 'exterminate', modifiers: [] }, { result: 'success', kills: 35, respawnsUsed: 0, bossDefeated: true }).xp;
    const p = new Progression(c);
    p.addXp(perRun);
    expect(p.level).toBeGreaterThanOrEqual(2);
    expect(p.level).toBeLessThanOrEqual(4);
    const runs = xpForLevel(30, c) / perRun;
    expect(runs).toBeGreaterThan(40);
    expect(runs).toBeLessThan(100);
  });

  it('升級、一次跨多級、剛好到門檻；分次與一次加總的結果相同', () => {
    const p = new Progression(cfg());
    expect(p.addXp(xpToNext(1) - 1)).toMatchObject({ from: 1, to: 1 });
    expect(p.addXp(1)).toMatchObject({ amount: 1, from: 1, to: 2 });
    expect(p.xp).toBe(0);
    expect(p.pointsFree).toBe(1);
    const g = p.addXp(xpForLevel(10) - xpForLevel(2) + 7);
    expect(g).toMatchObject({ from: 2, to: 10 });
    expect(p.xp).toBe(7);
    const q = new Progression(cfg());
    for (let i = 0; i < 500; i++) q.addXp(37);
    const one = new Progression(cfg());
    one.addXp(500 * 37);
    expect([q.level, q.xp]).toEqual([one.level, one.xp]);
  });

  it('滿級：經驗繼續累積、進度顯示滿；提高上限後自動換成等級', () => {
    const c = cfg();
    const p = new Progression(c);
    p.addXp(xpForLevel(30) + 12345);
    expect([p.level, p.xp, p.atMax, p.need, p.fraction]).toEqual([30, 12345, true, 0, 1]);
    expect(p.addXp(10)).toMatchObject({ amount: 10, from: 30, to: 30 });
    const s = p.snapshot();
    const q = new Progression({ ...c, maxLevel: 40 });
    q.restore(s);
    expect(q.level).toBeGreaterThan(30);
  });

  it('無效輸入不動作：NaN、無限、負數、0；極大值夾住', () => {
    const p = new Progression(cfg());
    for (const v of [NaN, Infinity, -Infinity, -5, 0, 0.2]) expect(p.addXp(v).amount).toBe(0);
    expect([p.level, p.xp, p.version]).toEqual([1, 0, 0]);
    p.addXp(Number.MAX_VALUE);
    expect(p.xp).toBeLessThanOrEqual(XP_HARD_CAP);
    expect(p.level).toBe(30);
    expect(normalizeLevel(NaN, NaN)).toEqual({ level: 1, xp: 0, repaired: true });
    expect(normalizeLevel(1e9, 0).level).toBe(30);
    expect(LEVEL_HARD_CAP).toBeGreaterThan(30);
  });
});

describe('任務經驗（不重複計算、不能無限刷）', () => {
  const setup = () => {
    const got: [number, string][] = [];
    const ledger = new MissionXpLedger((n, s) => (got.push([n, s]), n), cfg());
    return { ledger, got, sum: () => got.reduce((a, [n]) => a + n, 0) };
  };
  const reward = (kills: number) => computeReward({ biome: 'skyCity', difficulty: 1, objective: 'exterminate', modifiers: [] }, { result: 'success', kills, respawnsUsed: 0, bossDefeated: true }).xp;

  it('擊毀與階段目標即時發放，完成補差額：總經驗等於任務獎勵', () => {
    const { ledger, got, sum } = setup();
    const run = {};
    for (let i = 0; i < 30; i++) ledger.kill(run, `e${i}`);
    expect(sum()).toBe(30 * MISSION_FLOW_CONFIG.rewards.xpPerKill);
    ledger.stage(run, 'primary');
    ledger.stage(run, 'boss');
    const xp = reward(30);
    ledger.settle(run, 'success', xp);
    expect(sum()).toBe(xp);
    expect(ledger.total).toBe(xp);
    expect(got.map((g) => g[1])).toContain('mission');
  });

  it('同一個敵人、同一個階段、同一場結算只算一次；結算後的擊毀不算', () => {
    const { ledger, sum } = setup();
    const run = {};
    ledger.kill(run, 'a');
    expect(ledger.kill(run, 'a')).toBe(0);
    ledger.stage(run, 'primary');
    expect(ledger.stage(run, 'primary')).toBe(0);
    ledger.settle(run, 'success', 1000);
    expect(ledger.settle(run, 'success', 1000)).toBe(0);
    expect(ledger.kill(run, 'b')).toBe(0);
    expect(sum()).toBe(1000);
    // 新的一場重新計算。
    expect(ledger.kill({}, 'a')).toBeGreaterThan(0);
  });

  it('失敗與放棄：保留已發放的，沒有完成獎勵；每場擊毀有上限', () => {
    for (const result of ['failed', 'abandoned'] as const) {
      const { ledger, sum } = setup();
      const run = {};
      for (let i = 0; i < 500; i++) ledger.kill(run, `e${i}`);
      expect(ledger.live).toBe(PROGRESSION_CONFIG.live.killCap * MISSION_FLOW_CONFIG.rewards.xpPerKill);
      const before = sum();
      expect(ledger.settle(run, result, 0)).toBe(0);
      expect(sum()).toBe(before);
    }
  });

  it('最低的完成獎勵也不低於已即時發放的經驗太多次：所有難度與重生次數，總經驗 = max(獎勵, 即時)', () => {
    for (const difficulty of [0, 1, 2, 3]) {
      for (const respawnsUsed of [0, 3]) {
        const { ledger, sum } = setup();
        const run = {};
        for (let i = 0; i < 40; i++) ledger.kill(run, `e${i}`);
        ledger.stage(run, 'primary');
        ledger.stage(run, 'boss');
        const xp = computeReward({ biome: 'skyCity', difficulty, objective: 'cores', modifiers: [] }, { result: 'success', kills: 40, respawnsUsed, bossDefeated: true }).xp;
        const live = ledger.live;
        ledger.settle(run, 'success', xp);
        expect(sum()).toBe(Math.max(xp, live));
        expect(xp).toBeGreaterThanOrEqual(live);
      }
    }
  });

  it('任務終端的預估 = 照預估擊毀數完成時實際得到的總經驗', () => {
    const { ledger, sum } = setup();
    const e = estimateReward({ biome: 'skyCity', difficulty: 2, objective: 'uplink', modifiers: [] }, 30);
    const run = {};
    for (let i = 0; i < 30; i++) ledger.kill(run, `e${i}`);
    ledger.stage(run, 'primary');
    ledger.settle(run, 'success', e.xp);
    expect(sum()).toBe(e.xp);
  });
});

describe('技能樹資料', () => {
  it('3 條樹、各 12–16 個節點、1 個終極節點；驗證通過；滿級點得滿一條樹但點不滿兩條', () => {
    expect(validateSkillTrees()).toEqual([]);
    for (const tree of SKILL_TREE_IDS) {
      const list = nodesOfTree(tree);
      expect(list.length).toBeGreaterThanOrEqual(12);
      expect(list.length).toBeLessThanOrEqual(16);
      expect(list.filter((n) => n.capstone)).toHaveLength(1);
      expect(treeTotal(tree)).toBeLessThanOrEqual(29);
      expect(treeTotal(tree)).toBeGreaterThan(29 / 2);
    }
    // 每個節點都有名稱與說明，說明的 {參數} 都代入得到數字。
    for (const n of SKILL_NODES) {
      expect(hasKey(`skill.${n.id}.name`), n.id).toBe(true);
      const key = `skill.${n.id}.desc`;
      expect(hasKey(key), n.id).toBe(true);
      for (let r = 1; r <= n.maxRank; r++) if (hasKey(key)) expect(t(key, nodePerkParams(n, r)), n.id).not.toMatch(/[{}]/);
    }
  });

  it('驗證抓得到錯誤：不存在的前置、成環、無法到達、沒有效果、未知效果、重複與重疊', () => {
    const patch = (id: string, p: Partial<SkillNodeDef>): string => validateSkillTrees(SKILL_NODES.map((n) => (n.id === id ? { ...n, ...p } : n))).join('\n');
    expect(patch('swift.slide', { requires: ['swift.nope'] })).toContain('不存在');
    expect(patch('swift.stride', { requires: ['swift.perpetual'] })).toContain('無法到達');
    expect(patch('swift.perpetual', { treePoints: 99 })).toContain('無法到達');
    expect(patch('swift.slide', { requires: ['guns.reload'] })).toContain('別的樹');
    expect(patch('tech.capacity', { mods: [] })).toContain('沒有效果');
    expect(patch('tech.capacity', { mods: [{ stat: 'maxShield', add: 0 }] })).toContain('沒有作用');
    expect(patch('tech.capacity', { mods: [{ stat: 'grenades' as PlayerStatId, add: 1 }] })).toContain('未知的數值');
    expect(patch('tech.nova', { perk: { kind: 'gear', id: 'skill.grenade', params: {} } })).toContain('未註冊');
    expect(patch('swift.wall', { pos: [0, 1] })).toContain('重疊');
    expect(patch('guns.bulletRain', { capstone: undefined as unknown as true })).toContain('剛好 1 個');
    expect(validateSkillTrees([...SKILL_NODES, SKILL_NODES[0]!]).join()).toContain('id 重複');
  });

  it('配點規則：前置、點數門檻、級數上限、點數不足', () => {
    const p = atLevel(1);
    expect(p.blockOf('swift.stride')).toBe('points');
    const q = atLevel(30);
    expect(q.blockOf('swift.slide')).toBe('requires');
    expect(q.blockOf('nope')).toBe('unknown');
    expect(q.buy('swift.slide')).toBe(false);
    for (let i = 0; i < 3; i++) expect(q.buy('swift.stride')).toBe(true);
    expect(q.blockOf('swift.stride')).toBe('maxed');
    for (const id of ['swift.wall', 'swift.wallJump', 'swift.dash']) expect(q.buy(id)).toBe(true);
    expect(q.blockOf('swift.perpetual')).toBe('treePoints');
    for (const id of ['swift.wall', 'swift.slide', 'swift.slide', 'swift.glide']) expect(q.buy(id)).toBe(true);
    expect(q.buy('swift.perpetual')).toBe(true);
    expect(q.pointsFree).toBe(29 - 11);
  });
});

describe('每個節點都真的改變最終數值或行為', () => {
  it('數值節點：每一級的每個修正都改變最終數值（經過整數與上下限規則）', () => {
    for (const n of SKILL_NODES) {
      for (const m of n.mods ?? []) {
        const stats = createPlayerStats({ movement: defaultMovementConfig(), health: defaultPlayerHealthConfig() });
        let prev = stats.get(m.stat);
        for (let r = 1; r <= n.maxRank; r++) {
          applySkillStats(stats, [n], () => r);
          expect(stats.get(m.stat), `${n.id} ${m.stat} 第 ${r} 級`).not.toBe(prev);
          prev = stats.get(m.stat);
        }
      }
    }
  });

  it('技能用到的每個數值都有遊戲程式讀取（不是只存在表裡）', () => {
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith('.ts') && !/PlayerStats\.ts$|[\\/]progression[\\/](skills|balance|perks)\.ts$|MovementConfig\.ts$/.test(p)) files.push(readFileSync(p, 'utf8'));
      }
    };
    walk(join(process.cwd(), 'src'));
    const src = files.join('\n');
    const cls = new Set(['damageAutomatic', 'damagePrecision', 'damageHeavy']); // 經 WEAPON_CLASS_STAT 間接讀取，下面另外測。
    const used = new Set(SKILL_NODES.flatMap((n) => (n.mods ?? []).map((m) => m.stat)));
    for (const s of used) if (!cls.has(s)) expect(new RegExp(`(get|stat)\\(\\s*'${s}'`).test(src), s).toBe(true);
  });

  it('武器節點 → 武器修正：換彈、彈匣、弱點、後座、散布、開鏡、切槍與類型專精', () => {
    const mods = (id: string, arch: string) => {
      const stats = createPlayerStats({ movement: defaultMovementConfig(), health: null });
      applySkillStats(stats, [skillNode(id)!], () => 1);
      const out = createWeaponMods();
      weaponModsFrom(stats, arch, out);
      return out;
    };
    const base = createWeaponMods();
    expect(mods('guns.reload', 'smg').reloadTime).toBeCloseTo(1 / 1.1, 9);
    expect(mods('guns.mag', 'smg').mag).toBeCloseTo(1.12, 9);
    expect(mods('guns.crit', 'smg').crit).toBeCloseTo(1.08, 9);
    expect(mods('guns.steady', 'smg')).toMatchObject({ recoil: 0.85, spread: 0.9 });
    expect(mods('guns.ads', 'smg').adsTime).toBeCloseTo(1 / 1.3, 9);
    expect(mods('guns.swap', 'smg').swapTime).toBeCloseTo(1 / 1.2, 9);
    expect(mods('guns.auto', 'assaultRifle').damage).toBeCloseTo(1.06, 9);
    expect(mods('guns.auto', 'handCannon')).toEqual(base);
    expect(mods('guns.precision', 'handCannon').damage).toBeCloseTo(1.06, 9);
    expect(mods('guns.heavy', 'shotgun').damage).toBeCloseTo(1.06, 9);
  });

  it('武器節點在真的 WeaponManager 裡生效：彈匣變大、換彈變快、傷害與弱點倍率提高', () => {
    const shoot = (ranks: Record<string, number>, zone: 'body' | 'crit' = 'body') => {
      const d = cloneWeaponDef(createArchetype('assault_rifle')!);
      d.spread = { ...d.spread, hip: 0, ads: 0 };
      const r = rig(30, d, true);
      const target = new TestTarget('t', { x: 0, y: 1.65, z: -10 });
      addTargetBall(r.physics!, target, target.center, 0.5, zone);
      give(r, ranks);
      r.sim.step();
      r.sim.manager.slots[0]!.refill();
      r.sim.input.tap('fire');
      r.sim.step(2);
      const hit = target.hits[0]!.amount;
      const mag = r.sim.manager.slots[0]!.mag;
      r.sim.run(0.3);
      r.sim.input.tap('reload');
      r.sim.run(3);
      const start = r.sim.eventsNamed('weapon:reloadStart')[0]!;
      return { hit, mag, reload: start.payload.duration as number, ammo: r.sim.manager.slots[0]!.ammo };
    };
    const base = shoot({});
    expect(base).toMatchObject({ mag: 32, ammo: 32 });
    const up = shoot({ 'guns.reload': 2, 'guns.mag': 2, 'guns.auto': 2 });
    expect(up.mag).toBe(Math.ceil(32 * 1.24));
    expect(up.ammo).toBe(up.mag);
    expect(up.reload).toBeCloseTo(base.reload / 1.2, 6);
    expect(up.hit).toBeCloseTo(base.hit * 1.12, 6);
    const critBase = shoot({}, 'crit');
    expect(shoot({ 'guns.crit': 2 }, 'crit').hit).toBeCloseTo(critBase.hit * 1.16, 6);
  });

  it('武器事件節點：連鎖獵手補彈、熱膛射速、彈雨協定疊層與退彈、元素引爆、弱點標定', () => {
    const calls = { refund: 0, boom: [] as [number, number, string | null][] };
    const def = createArchetype('assault_rifle')!;
    const ctx = (time: number): PerkContext =>
      ({ def, time, actions: { explode: (_p: unknown, rad: number, dmg: number, el: string | null) => void calls.boom.push([rad, dmg, el]) }, weapon: { refund: (n: number) => void (calls.refund += n), refill: () => undefined }, random: () => 0 }) as unknown as PerkContext;
    const hit = (o: Partial<DamageInfo>): DamageInfo => ({ ...createDamageInfo(), amount: 100, kind: 'hitscan', ...o });
    const mult = (h: ReturnType<(typeof SKILL_WEAPON_PERKS)[string]>, time: number) => {
      const s = createLiveStats();
      h.modifyStats!(ctx(time), s);
      return s;
    };
    const fresh = SKILL_WEAPON_PERKS['skill.freshMag']!(nodePerkParams(skillNode('guns.fresh')!, 1));
    fresh.onReload!(ctx(10));
    expect(mult(fresh, 12.9).fireRateMult).toBeCloseTo(1.15, 9);
    expect(mult(fresh, 13.1).fireRateMult).toBe(1);

    const rain = SKILL_WEAPON_PERKS['skill.bulletRain']!(nodePerkParams(skillNode('guns.bulletRain')!, 1));
    for (let i = 1; i <= 9; i++) {
      rain.onCrit!(ctx(i * 0.1), hit({ isCrit: true, shotId: i }));
      rain.onCrit!(ctx(i * 0.1), hit({ isCrit: true, shotId: i })); // 同一發的另一顆彈丸
      rain.onHit!(ctx(i * 0.1), hit({ isCrit: false, shotId: i }));
    }
    expect(calls.refund).toBe(9);
    expect(mult(rain, 1).damageMult).toBeCloseTo(1.3, 9); // 上限 6 層
    expect(mult(rain, 5.1).damageMult).toBe(1);
    rain.onCrit!(ctx(6), hit({ isCrit: true, shotId: 20 }));
    rain.onHit!(ctx(6.1), hit({ isCrit: false, shotId: 21 }));
    expect(mult(rain, 6.1).damageMult).toBe(1);

    const burst = SKILL_WEAPON_PERKS['skill.elementBurst']!(nodePerkParams(skillNode('tech.burst')!, 1));
    burst.onKill!(ctx(0), hit({ isKill: true }));
    burst.onKill!(ctx(0.1), hit({ isKill: true })); // 冷卻中：不會自己連鎖
    expect(calls.boom).toEqual([[3, 50, 'arc']]);

    // 全域 perk 對每把武器生效（含之後換上的），命中與擊殺的 hook 都會走到。
    const d = cloneWeaponDef(def);
    d.spread = { ...d.spread, hip: 0, ads: 0 };
    const r = rig(30, d, true);
    const target = new TestTarget('t', { x: 0, y: 1.65, z: -10 }, 30);
    addTargetBall(r.physics!, target, target.center, 0.5);
    give(r, { 'guns.hunter': 1, 'tech.mark': 1 });
    r.sim.input.down('fire');
    r.sim.runUntil(() => !target.alive, 2);
    r.sim.input.up('fire');
    r.sim.run(0.05);
    expect(r.marks.length).toBeGreaterThan(0);
    expect(r.sim.manager.slots[0]!.ammo).toBe(32); // 打 2 發、擊殺補 15%（5 發，不超過彈匣）
  });

  it('裝備事件節點：動能護盾、永續動能、能量回收、反應脈衝、備援電容、滿載輸出、反應爐核心', () => {
    const kinetic = rig();
    give(kinetic, { 'swift.kinetic': 2 });
    const rate0 = kinetic.stats.get('shieldRegenRate');
    const delay0 = kinetic.stats.get('shieldRegenDelay');
    kinetic.host.speedValue = 18;
    kinetic.gear.step(1 / 60);
    expect(kinetic.stats.get('shieldRegenRate')).toBeCloseTo(rate0 * 2.2, 6);
    expect(kinetic.stats.get('shieldRegenDelay')).toBeCloseTo(delay0 * 0.6, 6);
    // 速度分段不變時不改數值（不每步重算）。
    const rev = kinetic.stats.revision;
    for (let i = 0; i < 30; i++) kinetic.gear.step(1 / 60);
    expect(kinetic.stats.revision).toBe(rev);
    kinetic.host.speedValue = 2;
    kinetic.gear.step(1 / 60);
    expect(kinetic.stats.get('shieldRegenRate')).toBe(rate0);

    const kill = (r: ReturnType<typeof rig>) => r.bus.emit('target:killed', { id: 'x' } as unknown as GameEvents['target:killed']);
    const broken = (r: ReturnType<typeof rig>) => r.bus.emit('player:damaged', { shieldBroken: true, blocked: false } as unknown as GameEvents['player:damaged']);
    const perpetual = rig();
    give(perpetual, { 'swift.perpetual': 1 });
    kill(perpetual);
    expect(perpetual.host.refreshed).toBe(1);
    perpetual.bus.emit('player:dash', {} as GameEvents['player:dash']);
    expect(perpetual.stats.get('weaponDamage')).toBeCloseTo(1.25, 9);
    for (let i = 0; i < 160; i++) perpetual.gear.step(1 / 60);
    expect(perpetual.stats.get('weaponDamage')).toBe(1);

    const siphon = rig();
    give(siphon, { 'tech.siphon': 2 });
    kill(siphon);
    expect(siphon.host.restored).toEqual([8]);

    const nova = rig();
    give(nova, { 'tech.nova': 1 });
    broken(nova);
    expect(nova.host.waves.map((w) => [w[0], w[1]])).toEqual([[6, 90]]);

    const wind = rig();
    give(wind, { 'tech.secondWind': 1 });
    broken(wind);
    expect(wind.host.restored).toEqual([35]);

    const full = rig();
    give(full, { 'tech.overload': 1 });
    full.gear.step(1 / 60);
    expect(full.stats.get('weaponDamage')).toBeCloseTo(1.1, 9);
    full.host.shieldValue = 50;
    full.gear.step(1 / 60);
    expect(full.stats.get('weaponDamage')).toBe(1);

    const reactor = rig();
    give(reactor, { 'tech.reactor': 1 });
    reactor.host.shieldValue = 100;
    kill(reactor);
    kill(reactor); // 冷卻中
    expect(reactor.host.waves).toEqual([[6, 80, 'arc']]);
    expect(reactor.host.restored).toEqual([8]);
  });

  it('元素節點：狀態機率與強度提高（只影響玩家造成的）', () => {
    const dot = (power: number) => {
      const bus = new EventBus<GameEvents>();
      const status = new StatusEffects({ bus, playerElement: { power: () => power, chance: () => 1 } });
      const target = new TestTarget('t', { x: 0, y: 0, z: 0 });
      const info = { ...createDamageInfo(), amount: 20, kind: 'hitscan' as const, source: 'player' as const, target, element: 'thermal' as const };
      status.onWeaponDamage(info, 20, { type: 'thermal', chance: 1, potency: 1 });
      for (let i = 0; i < 480; i++) status.step(1 / 120);
      return target.total;
    };
    expect(dot(1)).toBeGreaterThan(0);
    expect(dot(1.36)).toBeCloseTo(dot(1) * 1.36, 6);
  });

  it('科技樹的護盾節點在 PlayerHealth 裡生效', () => {
    const health = defaultPlayerHealthConfig();
    const stats = createPlayerStats({ movement: defaultMovementConfig(), health });
    applySkillStats(stats, SKILL_NODES, (id) => (id === 'tech.capacity' ? 3 : 0));
    const h = new PlayerHealth({ config: health, stats, bus: new EventBus<GameEvents>() } as unknown as ConstructorParameters<typeof PlayerHealth>[0]);
    expect(stats.get('maxShield')).toBe(health.maxShield + 30);
    h.step(1 / 60);
    expect(h.state.maxShield).toBe(health.maxShield + 30);
  });

  describe('疾行節點在真的移動模擬裡生效', () => {
    const sims: MovementSim[] = [];
    afterEach(() => {
      for (const s of sims.splice(0)) s.dispose();
    });
    const make = (ranks: Record<string, number>, o: MovementSimOptions): MovementSim => {
      const s = new MovementSim({
        ...o,
        stats: (movement) => {
          const st = createPlayerStats({ movement, health: null });
          applySkillStats(st, SKILL_NODES, (id) => ranks[id] ?? 0);
          return st;
        },
      });
      sims.push(s);
      return s;
    };
    const FLAT = [floorBox('floor', -100, 100, -100, 100)];

    it('滑鏟推進與低阻滑行', () => {
      const slide = (ranks: Record<string, number>) => {
        const s = make(ranks, { primitives: FLAT });
        s.settle();
        s.input.down('moveForward');
        s.run(0.6);
        s.input.down('crouch');
        s.step();
        const boost = s.speed;
        s.run(0.5);
        return { boost, later: s.speed };
      };
      const base = slide({});
      expect(slide({ 'swift.slide': 2 }).boost).toBeGreaterThan(base.boost + 0.5);
      expect(slide({ 'swift.glide': 1 }).later).toBeGreaterThan(base.later + 0.2);
    });

    it('跑牆時間與蹬牆跳', () => {
      const wall = boxMinMax('wall-r', [2, 0, -100], [3, 40, 10], 'wallrun');
      const run = (ranks: Record<string, number>) => {
        const s = make(ranks, { primitives: [floorBox('floor', -60, 60, -120, 30), wall] });
        s.player.teleport({ x: 1.6, y: 25, z: 0 }, 0);
        s.player.velocity.set(0, 0, -11);
        s.input.down('moveForward');
        s.step();
        expect(s.state).toBe('wallRun');
        return s;
      };
      const time = (ranks: Record<string, number>) => run(ranks).runUntil((x) => x.state !== 'wallRun', 5)!;
      expect(time({ 'swift.wall': 2 })).toBeCloseTo(time({}) + 1.2, 1);
      const jump = (ranks: Record<string, number>) => {
        const s = run(ranks);
        s.run(0.3);
        s.input.tap('jump');
        s.step();
        return { up: s.player.velocity.y, off: -s.player.velocity.x };
      };
      const a = jump({});
      const b = jump({ 'swift.wallJump': 1 });
      expect(b.up).toBeCloseTo(a.up + 1.2, 1);
      expect(b.off).toBeCloseTo(a.off + 1.5, 1);
    });

    it('額外充能：Dash 最多 3 格', () => {
      expect(make({ 'swift.dash': 1 }, { primitives: FLAT }).player.abilities.dash.max).toBe(make({}, { primitives: FLAT }).player.abilities.dash.max + 1);
    });
  });
});

describe('即時生效與重置', () => {
  it('習得後立即反映在最終數值；重置後每個數值與「基礎＋裝備」完全相同，暫時效果與全域 perk 清空', () => {
    const r = rig();
    r.backpack.modules.shield = generateModule({ level: 10, seed: 3, rarity: 'epic', slot: 'shield', acquiredAt: 1 });
    r.backpack.modules.thruster = generateModule({ level: 10, seed: 4, rarity: 'epic', slot: 'thruster', acquiredAt: 2 });
    r.gear.sync();
    const all = (s: PlayerStats) => PLAYER_STAT_IDS.map((k) => s.get(k));
    const before = all(r.stats);
    for (const tree of SKILL_TREE_IDS) {
      expect(r.progression.buy(nodesOfTree(tree)[0]!.id)).toBe(true);
      r.skills.apply();
    }
    expect(r.stats.get('moveSpeed')).not.toBe(before[PLAYER_STAT_IDS.indexOf('moveSpeed')]);
    expect(r.stats.get('maxShield')).toBe(before[PLAYER_STAT_IDS.indexOf('maxShield')]! + 10);
    buyAll(r.progression, 'swift');
    r.skills.apply();
    r.host.speedValue = 20;
    r.gear.step(1 / 60);
    r.bus.emit('player:dash', {} as GameEvents['player:dash']);
    expect(r.gear.activeBuffs.length).toBeGreaterThan(0);
    expect(r.progression.respec()).toBe(true);
    r.skills.apply();
    r.host.speedValue = 0;
    r.gear.step(1 / 60);
    expect(all(r.stats)).toEqual(before);
    expect(r.gear.activeBuffs.filter((b) => b.startsWith('skill:'))).toEqual([]);
    expect(r.progression.pointsFree).toBe(29);
    expect(r.progression.respec()).toBe(false);
  });

  it('設定資料沒有被改動', () => {
    const before = JSON.stringify([defaultMovementConfig(), defaultPlayerHealthConfig(), defaultLoadout()]);
    const r = rig();
    for (const tree of SKILL_TREE_IDS) buyAll(r.progression, tree);
    r.skills.apply();
    r.sim.step(10);
    expect(JSON.stringify([defaultMovementConfig(), defaultPlayerHealthConfig(), defaultLoadout()])).toBe(before);
  });

  it('重置價格隨等級提高；晶幣不足時不扣款', () => {
    for (let l = 1; l < 30; l++) expect(respecCost(l + 1)).toBeGreaterThan(respecCost(l));
    const b = new Backpack(5);
    b.addCredits(respecCost(10) - 1);
    expect(b.spendCredits(respecCost(10))).toBe(false);
    expect(b.credits).toBe(respecCost(10) - 1);
  });

  it('預覽：目前值與下一級，和實際習得後相同；滿級時相同', () => {
    const r = rig();
    const def = skillNode('tech.capacity')!;
    const row = previewSkill(r.stats, def, 0)[0]!;
    expect([row.now, row.next]).toEqual([100, 110]);
    r.progression.buy(def.id);
    r.skills.apply();
    expect(r.stats.get('maxShield')).toBe(row.next);
    give(r, { 'tech.capacity': 3 });
    const top = previewSkill(r.stats, def, 3)[0]!;
    expect(top.next).toBe(top.now);
    expect(nodeMods(def, 0)).toEqual([]);
  });
});

describe('存檔', () => {
  const json = (d: ReturnType<typeof createSaveData>, v = '0.1.0') => JSON.parse(JSON.stringify(serializeSave(d, { savedAt: 1, gameVersion: v }))) as Record<string, unknown>;
  const missions = (xp: number) => ({ completed: 3, failed: 0, abandoned: 0, xp, credits: 0, bestTime: 0 }) as unknown as NonNullable<ReturnType<typeof createSaveData>['missions']>;

  it('往返：等級、經驗、技能、未知節點與欄位', () => {
    const p = new Progression(cfg());
    p.addXp(20000);
    buyAll(p, 'tech');
    const part = progressionParticipant(p, () => 20000);
    const d = createSaveData(1);
    d.progression = { futureField: { a: 1 }, level: 12, xp: 5, missionXp: 0, skills: { 'swift.grenade': 2, 'swift.stride': 1 } };
    const q = new Progression(cfg());
    const qp = progressionParticipant(q, () => 0);
    qp.read(d, 'load');
    const out = createSaveData(1);
    qp.write(out);
    expect(out.progression).toEqual({ futureField: { a: 1 }, level: 12, xp: 5, missionXp: 0, skills: { 'swift.grenade': 2, 'swift.stride': 1 } });

    const s = createSaveData(1);
    part.write(s);
    const parsed = parseSave(json(s));
    if (parsed.kind !== 'ok') throw new Error('讀不回來');
    const back = new Progression(cfg());
    progressionParticipant(back, () => 0).read(parsed.data, 'load');
    expect(back.snapshot()).toEqual(p.snapshot());
    expect(parsed.format).toBe(1);
  });

  it('M4-05 的存檔（沒有等級）：由 missions.xp 換算一次；重複載入與存讀多次不會再加', () => {
    const d = createSaveData(1);
    d.missions = missions(5000);
    let p = new Progression(cfg());
    progressionParticipant(p, () => 5000).read(d, 'load');
    const want = new Progression(cfg());
    want.addXp(5000);
    expect([p.level, p.xp]).toEqual([want.level, want.xp]);
    for (let i = 0; i < 3; i++) {
      progressionParticipant(p, () => 5000).write(d);
      p = new Progression(cfg());
      progressionParticipant(p, () => 5000).read(d, 'load');
      expect([p.level, p.xp]).toEqual([want.level, want.xp]);
    }
    // 沒有 missions 欄位的更舊存檔：1 級、0 經驗。
    const old = new Progression(cfg());
    progressionParticipant(old, () => 0).read(createSaveData(1), 'load');
    expect([old.level, old.xp, old.pointsTotal]).toEqual([1, 0, 0]);
  });

  it('用舊版本玩過再回來：只補上 missions.xp 增加的部分', () => {
    const r = parseProgression({ level: 5, xp: 10, missionXp: 2000, skills: {} }, 2600);
    expect(r.credited).toBe(600);
    expect(r.state.xp).toBe(610);
    expect(parseProgression({ level: 5, xp: 10, missionXp: 2000 }, 1500).credited).toBe(0);
    expect(parseProgression({ level: 5, xp: 10 }, 9999).credited).toBe(0);
  });

  it('損壞的值修復，不丟例外：等級、經驗、級數超標、前置不成立、點數超支', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bad: unknown[] = [null, 5, 'x', [], { level: 'a' }, { level: -3, xp: -1 }, { level: 1e308, xp: 1e308 }, { level: 3, xp: NaN, skills: 7 }, { level: 8, skills: { 'swift.stride': 'x', 'swift.dash': 9, __proto__: null } }];
    for (const raw of bad) {
      const d = createSaveData(1);
      (d as { progression: unknown }).progression = raw;
      const p = new Progression(cfg());
      progressionParticipant(p, () => 0).read(d, 'load');
      expect(p.level).toBeGreaterThanOrEqual(1);
      expect(p.level).toBeLessThanOrEqual(30);
      expect(Number.isFinite(p.xp)).toBe(true);
      expect(p.pointsSpent).toBeLessThanOrEqual(p.pointsTotal);
      for (const n of SKILL_NODES) expect(p.rankOf(n.id)).toBeLessThanOrEqual(n.maxRank);
    }
    warn.mockRestore();
    const full = Object.fromEntries(SKILL_NODES.map((n) => [n.id, 99]));
    const s = sanitizeRanks(full, 5);
    expect(Object.values(s.ranks).reduce((a, b) => a + b, 0)).toBe(5);
    expect(s.repaired).toBe(true);
    expect(sanitizeRanks({ 'swift.dash': 1 }, 29).ranks).toEqual({});
    const ok = { 'swift.stride': 2, 'swift.wall': 1 };
    expect(sanitizeRanks(ok, 10)).toEqual({ ranks: ok, repaired: false });
  });

  it('SaveSystem 整合：重新啟動後保留；儲存不可用時照常可用；刪除存檔回到 1 級', () => {
    const map = new Map<string, string>();
    const backend = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k), key: (i: number) => [...map.keys()][i] ?? null, get length() { return map.size; }, clear: () => map.clear() };
    const boot = (ls: typeof backend | null) => {
      const save = new SaveSystem({ storage: new GameStorage({ backend: () => ls as never }), now: () => 1000, gameVersion: '0.1.0', weaponSlots: 5 });
      save.load();
      const p = new Progression(cfg());
      save.register(progressionParticipant(p, () => 0));
      return { save, p };
    };
    const a = boot(backend);
    a.p.addXp(3000);
    a.p.buy('tech.capacity');
    a.save.save('test');
    const b = boot(backend);
    expect(b.p.snapshot()).toEqual(a.p.snapshot());
    b.save.deleteSave();
    expect([b.p.level, b.p.xp, b.p.pointsSpent]).toEqual([1, 0, 0]);
    const c = boot(null);
    c.p.addXp(3000);
    expect(c.p.buy('guns.reload')).toBe(true);
    expect(() => c.save.save('test')).not.toThrow();
  });
});

describe('按鍵與介面邏輯', () => {
  it('技能樹預設 N；舊的按鍵設定補上預設值，N 已被綁走時不搶走', () => {
    expect(DEFAULT_BINDINGS.skills).toEqual(['KeyN']);
    expect(new Bindings().actionsFor('KeyN')).toEqual(['skills']);
    const old = Object.fromEntries(Object.entries(DEFAULT_BINDINGS).filter(([k]) => k !== 'skills'));
    expect(parseBindings({ version: 1, values: old }).map.skills).toEqual(['KeyN']);
    const taken = parseBindings({ version: 1, values: { ...old, melee: ['KeyN'] } });
    expect(taken.map.melee).toEqual(['KeyN']);
    expect(taken.map.skills).toEqual([]);
  });

  it('版面：節點不重疊、都在畫布內；方向鍵能從任何節點走到所有節點', () => {
    const size = worldSize(SKILL_NODES);
    for (const n of SKILL_NODES) {
      const p = nodePosition(n);
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x + SKILL_LAYOUT.nodeW).toBeLessThanOrEqual(size.w);
      expect(p.y + SKILL_LAYOUT.nodeH).toBeLessThanOrEqual(size.h);
    }
    const seen = new Set([SKILL_NODES[0]!.id]);
    const queue = [...seen];
    while (queue.length) {
      const id = queue.pop()!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const n = neighbourOf(SKILL_NODES, id, dx, dy);
        if (!seen.has(n)) {
          seen.add(n);
          queue.push(n);
        }
      }
    }
    expect(seen.size).toBe(SKILL_NODES.length);
    expect(neighbourOf(SKILL_NODES, 'swift.stride', 0, -1)).toBe('swift.stride');
  });

  it('檢視：剛好放進、以游標為中心縮放、夾住範圍、拖曳不會拖丟、改變尺寸保持中心', () => {
    const v = new SkillView(1200, 500);
    expect(v.resize(0, 0)).toBe(false);
    expect(v.resize(600, 500)).toBe(true);
    expect(v.scale).toBeCloseTo(0.5, 9);
    expect(v.y).toBeCloseTo(125, 6);
    const at = (px: number, py: number) => [(px - v.x) / v.scale, (py - v.y) / v.scale];
    const before = at(200, 200);
    v.zoomAt(1.5, 200, 200);
    expect(at(200, 200)[0]).toBeCloseTo(before[0]!, 6);
    expect(at(200, 200)[1]).toBeCloseTo(before[1]!, 6);
    const c = at(300, 250);
    v.resize(900, 700);
    expect((450 - v.x) / v.scale).toBeCloseTo(c[0]!, 6);
    v.pan(1e6, -1e6);
    expect(v.x).toBeLessThanOrEqual(450);
    expect(v.y + 500 * v.scale).toBeGreaterThanOrEqual(350 - 1e-6);
    for (let i = 0; i < 50; i++) v.zoomAt(2);
    expect(v.zoom).toBe(ZOOM_MAX);
    for (let i = 0; i < 50; i++) v.zoomAt(0.5);
    expect(v.zoom).toBe(ZOOM_MIN);
    expect([formatSkillStat(1.0609, '×'), formatSkillStat(110, ''), formatSkillStat(2.64, 's')]).toEqual(['×1.06', '110', '2.64 s']);
  });
});

describe('平衡表', () => {
  const levels = Array.from({ length: 30 }, (_, i) => i + 1);

  it('每條樹：等級越高擊殺時間不增加、存活時間不減少；配點不超過可用點數', () => {
    const rows = balanceTable(levels, [0, 1, 2, 3]);
    for (const tree of SKILL_TREE_IDS) {
      for (let i = 1; i < rows.length; i++) {
        const [a, b] = [rows[i - 1]!, rows[i]!];
        if (a.difficulty !== b.difficulty) continue;
        const at = `${tree} 難度 ${b.difficulty} 等級 ${b.level}`;
        expect(b[tree].ttk, at).toBeLessThanOrEqual(a[tree].ttk + 1e-9);
        expect(b[tree].chainTtk, at).toBeLessThanOrEqual(a[tree].chainTtk + 1e-9);
        expect(b[tree].survival, at).toBeGreaterThanOrEqual(a[tree].survival - 1e-9);
      }
      for (const l of levels) expect(Object.values(buildRanks(tree, l)).reduce((a, b) => a + b, 0)).toBe(l - 1);
    }
  });

  it('範圍：滿級技能讓擊殺時間縮短 15–40%；槍械輸出最高、科技最耐打、疾行移動最快；等級本身不改變數值', () => {
    for (const difficulty of [0, 3]) {
      const none = evaluateBuild({}, difficulty);
      const max = Object.fromEntries(SKILL_TREE_IDS.map((tr) => [tr, evaluateBuild(buildRanks(tr, 30), difficulty)])) as Record<SkillTreeId, ReturnType<typeof evaluateBuild>>;
      for (const tr of SKILL_TREE_IDS) {
        expect(max[tr].ttk / none.ttk).toBeGreaterThan(0.6);
        expect(max[tr].ttk / none.ttk).toBeLessThan(0.85);
      }
      expect(max.guns.ttk).toBeLessThan(Math.min(max.swift.ttk, max.tech.ttk));
      expect(max.tech.survival).toBeGreaterThan(Math.max(max.swift.survival, max.guns.survival));
      expect(max.swift.moveSpeed).toBeGreaterThan(none.moveSpeed * 1.05);
      expect(evaluateBuild(buildRanks(null, 30), difficulty)).toEqual(none);
    }
    expect(BALANCE_MODEL.accuracy).toBeLessThanOrEqual(1);
  });

  it('計畫文件裡的表與程式算出的一致', () => {
    const doc = readFileSync(join(process.cwd(), 'docs/plans/M5-01-progression-skills.md'), 'utf8').replace(/\r\n/g, '\n');
    expect(doc).toContain(balanceMarkdown());
  });
});
