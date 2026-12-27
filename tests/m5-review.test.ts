// M5-08 錯誤審查：跨系統交界的回歸測試（每一項都先在修正前失敗過）。各系統自己的規則在各自的測試檔。
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bossForBiome } from '@/boss/bosses';
import { CAST_COLOSSUS } from '@/boss/castColossus';
import { SPROUT_MIND } from '@/boss/sproutMind';
import { BossSystem } from '@/boss/BossSystem';
import { BossVisuals } from '@/boss/BossVisuals';
import { FX_LOOK_UNIFORMS } from '@/fx/instanced';
import { shaderWarmup } from '@/fx/Warmup';
import { createDamageInfo } from '@/combat/Damage';
import { ConfigOverrides, flashOverrides } from '@/ui/a11y/AccessibilityVisuals';
import { BOSS_ARENA } from '@/world/levels/BossArena';
import { GameStorage, type StorageBackend } from '@/core/Storage';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { setupEndgame } from '@/endgame/setup';
import { MissionLevel } from '@/missions/MissionLevel';
import { setupMissionFlow } from '@/missions/flow/setup';
import { Physics } from '@/physics/Physics';
import { SaveSystem } from '@/save/SaveSystem';
import { createPlayerStats } from '@/stats/PlayerStats';
import { MOVEMENT_CONFIG } from '@/player/MovementConfig';

// HUD 元件要 DOM，這裡不測。
vi.mock('@/ui/mission/MissionWidgets', () => ({ MissionObjectiveWidget: class {}, MissionCompassWidget: class {} }));
vi.mock('@/ui/mission/RoomTitleWidget', () => ({ RoomTitleWidget: class { reset(): void {} } }));

class MemoryBackend implements StorageBackend {
  data = new Map<string, string>();
  get length() {
    return this.data.size;
  }
  key(i: number) {
    return [...this.data.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

/** 真正的任務流程 + 終局 + 存檔，關卡切換由測試一步一步推進（travel 只記錄，arrive() 才載入）。 */
async function missionWorld() {
  await Physics.init();
  const bus = new EventBus<GameEvents>();
  const physics = new Physics({ bus });
  const panel = { bindConfig: () => undefined, bindButtons: () => undefined } as never;
  let clock = 1000;
  const save = new SaveSystem({ storage: new GameStorage({ backend: () => new MemoryBackend() }), now: () => (clock += 5000), gameVersion: '0.1.0', weaponSlots: 5 });
  save.load();
  const wallet = { credits: 0, shards: 0 };
  const endgame = setupEndgame({ panel, save, addShards: (n) => void (wallet.shards += n), baseLevel: () => 10, message: () => undefined, now: () => 1_800_000_000_000 });
  endgame.progress.unlock(99);
  let level: MissionLevel | null = null;
  let busy = false;
  const trips: string[] = [];
  const handles = setupMissionFlow({
    game: { mode: 'playing' } as never,
    bus,
    panel,
    scene: new THREE.Scene(),
    physics,
    interaction: { add: () => () => undefined, register: () => () => undefined } as never,
    enemies: { globalMods: [], get: () => undefined, spawn: () => null, remove: () => undefined } as never,
    encounters: { active: false, start: () => null, stop: () => undefined } as never,
    stats: createPlayerStats({ movement: MOVEMENT_CONFIG }),
    player: { enabled: true, position: { x: 0, y: 0, z: 0 }, gravityScale: 1 },
    alive: () => true,
    viewYaw: () => 0,
    hud: { add: (w: unknown) => w } as never,
    save,
    message: () => undefined,
    level: () => level,
    gateMaterial: () => new THREE.MeshBasicMaterial(),
    boss: { start: () => true, stop: () => undefined },
    endgame,
    dropReward: () => undefined,
    addCredits: (n) => void (wallet.credits += n),
    completeMission: () => undefined,
    // SceneFlow：切換中的請求會被丟掉。
    travel: (target) => {
      if (busy) return;
      busy = true;
      trips.push(target);
    },
    showDebrief: () => undefined,
  });
  /** 載入完成（卸載舊關卡 → 生成 → level:loaded）。 */
  const arrive = (target = trips[trips.length - 1]!): void => {
    bus.emit('level:unloaded', { id: level?.data.id ?? 'hub' });
    if (target === 'hub') level = null;
    else {
      const seed = parseInt(target.slice('mission:'.length), 16);
      level = MissionLevel.create(seed, { difficulty: handles.difficultyFor(seed), biome: handles.biomeFor(seed) });
    }
    bus.emit('level:loaded', { id: level?.data.id ?? 'hub', name: '' });
    busy = false;
  };
  return { bus, handles, endgame, wallet, trips, arrive, level: () => level };
}

let logs: { mockRestore(): void }[] = [];
beforeEach(() => {
  logs = [vi.spyOn(console, 'info').mockImplementation(() => {}), vi.spyOn(console, 'warn').mockImplementation(() => {})];
});
afterEach(() => logs.forEach((l) => l.mockRestore()));

describe('出發後到載入完成之間的重複操作', () => {
  it('每週挑戰結算連按兩次「再挑戰」：仍是每週挑戰的難度、目標與修飾詞', async () => {
    const w = await missionWorld();
    expect(w.handles.departWeekly()).toBe(true);
    w.arrive();
    const want = w.endgame.weekly().selection;
    expect(w.handles.flow.run!.selection).toMatchObject(want);
    w.handles.debugExtract();
    w.handles.flow.step(10);
    expect(w.handles.flow.state).toBe('debrief');
    w.handles.restart();
    w.handles.restart();
    w.arrive();
    expect(w.handles.flow.run!.selection).toMatchObject(want);
  });

  it('深潛按下「繼續」後，載入中的「返回錨點站」「返回標題」不得把這一層改成預設的選擇，獎金池也還在', async () => {
    const w = await missionWorld();
    expect(w.handles.departDelve(77, 4)).toBe(true);
    w.arrive();
    w.handles.debugExtract();
    w.handles.flow.step(10);
    const bank = { ...w.endgame.delve.bank };
    expect(bank.credits).toBeGreaterThan(0);
    expect(w.handles.continueDelve()).toBe(true);
    const want = w.endgame.delve.current!;
    w.handles.toHub();
    w.handles.abandonQuietly();
    w.arrive();
    const run = w.handles.flow.run!;
    expect(run.mission.seed).toBe(want.seed);
    expect(run.selection).toMatchObject(want.selection);
    expect(run.mission.difficulty).toBe(want.selection.difficulty);
    expect(w.endgame.delve.bank).toEqual(bank);
    expect(w.endgame.layerOf(run)?.layer).toBe(2);
  });
});

describe('下一層載入失敗', () => {
  it('SceneFlow 退回上一層：已完成的層的獎金池照撤離發放，不會消失', async () => {
    const w = await missionWorld();
    w.handles.departDelve(77, 4);
    const first = w.trips[0]!;
    w.arrive();
    w.handles.debugExtract();
    w.handles.flow.step(10);
    const bank = { ...w.endgame.delve.bank };
    expect(bank.shards).toBeGreaterThan(0);
    const before = { ...w.wallet };
    w.handles.continueDelve();
    w.arrive(first);
    expect(w.wallet.credits - before.credits).toBe(bank.credits);
    expect(w.wallet.shards - before.shards).toBe(bank.shards);
    expect(w.endgame.delve.state).toBe('none');
    // 只發一次。
    w.handles.toHub();
    w.arrive();
    expect(w.wallet.credits - before.credits).toBe(bank.credits);
  });

  it('任務物件的材質不會每場任務多登記一份預熱', async () => {
    const w = await missionWorld();
    w.handles.depart(77, w.handles.progress.selection);
    w.arrive();
    const n = shaderWarmup.size;
    w.handles.restart();
    w.arrive();
    w.handles.restart();
    w.arrive();
    expect(shaderWarmup.size).toBe(n);
  });
});

const DT = 1 / 120;

function bossRig(def = bossForBiome('skyCity')) {
  const bus = new EventBus<GameEvents>();
  const player = { feet: { x: BOSS_ARENA.center[0], y: BOSS_ARENA.floorY, z: BOSS_ARENA.center[1] + 14 }, alive: true };
  const ends: string[] = [];
  bus.on('boss:end', (e) => ends.push(e.result));
  const boss = new BossSystem({
    def,
    arena: BOSS_ARENA,
    bus,
    getPlayer: () => ({ feet: player.feet, prevFeet: player.feet, radius: 0.35, height: 1.8, grounded: true, alive: player.alive, target: null, impulse: () => undefined }),
    config: { enabled: true, difficulty: 0, immortal: false, passive: true, leaveGrace: 3 },
    seed: 7,
    now: () => 1_700_000_000_000,
  });
  const run = (s: number): void => {
    for (let t = 0; t < s; t += DT) boss.fixedUpdate(DT);
  };
  const hit = (amount: number): void => void boss.boss.applyDamage({ ...createDamageInfo(), amount, zone: 'body', kind: 'hitscan' });
  return { bus, boss, run, hit, ends, player };
}

describe('減少閃光涵蓋 Boss 的高頻閃爍', () => {
  const overrides = new ConfigOverrides();
  afterEach(() => overrides.restore());

  /** 0.5 秒內某個亮度的最大值 − 最小值。 */
  const swing = (sample: (time: number) => number): number => {
    const v = Array.from({ length: 60 }, (_, i) => sample(10 + i / 120));
    return Math.max(...v) - Math.min(...v);
  };

  it('換階段與死亡時機體不再閃爍；關閉設定後還原', () => {
    // 舊外觀的 Boss（M7-16 第 3 段重做）；其他三個在 tests/boss-visuals.test.ts、tests/boss-frost-visuals.test.ts、tests/boss-cast-visuals.test.ts。
    const r = bossRig(SPROUT_MIND);
    const vis = new BossVisuals(r.boss, { glowScale: 1 });
    const glow = (vis as unknown as { body: { matGlow: THREE.MeshBasicMaterial } }).body.matGlow;
    r.boss.start();
    r.run(r.boss.def.intro.duration + 0.1);
    const sample = (time: number): number => {
      vis.render(1, time, 0);
      return glow.color.r;
    };
    for (const state of ['transition', 'dying'] as const) {
      r.boss.boss.setState(state);
      expect(swing(sample), state).toBeGreaterThan(0.1);
      overrides.apply(flashOverrides());
      expect(swing(sample), state).toBeLessThan(1e-6);
      overrides.restore();
    }
    expect(FX_LOOK_UNIFORMS.uFlicker.value).toBe(1);
    vis.dispose();
  });

  it('澆道預警最後不變亮（熔流仍隨進度漲滿）', () => {
    const lanes = (reduceFlash: boolean): { bright: number; fill: number } => {
      const r = bossRig(CAST_COLOSSUS);
      const vis = new BossVisuals(r.boss, { glowScale: 1 }, { settings: () => ({ quality: 'high', reduceMotion: false, reduceFlash }) });
      r.boss.start();
      r.run(r.boss.def.intro.duration + 0.1);
      const a = CAST_COLOSSUS.attacks.find((x) => x.kind === 'pourLanes')!;
      r.boss.startAttack(a);
      const v: number[] = [];
      const fill: number[] = [];
      for (let i = 0; i < 18; i++) {
        r.run(a.warn / 20);
        vis.render(1, i, DT);
        const u = (vis.root.getObjectByName('boss:light:forge') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material.uniforms;
        const p = u.uParam!.value as THREE.Vector4;
        const lane = (u.uItem!.value as THREE.Vector4[])[1]!;
        v.push(Math.max(p.x, p.y));
        fill.push(Math.max(lane.y, lane.w));
      }
      vis.dispose();
      return { bright: Math.max(...v) - Math.min(...v), fill: Math.max(...fill) - Math.min(...fill) };
    };
    expect(lanes(false).bright).toBeGreaterThan(0.1);
    expect(lanes(true).bright).toBeLessThan(1e-6);
    expect(lanes(true).fill).toBeGreaterThan(0.6);
  });
});

describe('減少閃光涵蓋爐心爆燃', () => {
  it('放出的瞬間地面的閃光降低；柱影安全區不受影響', () => {
    const blaze = (reduceFlash: boolean): { flash: number; shade: number[] } => {
      const r = bossRig(CAST_COLOSSUS);
      const vis = new BossVisuals(r.boss, { glowScale: 1 }, { settings: () => ({ quality: 'high', reduceMotion: false, reduceFlash }) });
      r.boss.start();
      r.run(r.boss.def.intro.duration + 0.1);
      const a = CAST_COLOSSUS.attacks.find((x) => x.kind === 'heatBurst')!;
      r.boss.startAttack(a);
      r.run(a.warn + 0.05);
      vis.render(1, 10, DT);
      expect(r.boss.burst.stage).toBe('active');
      const u = (vis.root.getObjectByName('boss:light:forge') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material.uniforms;
      const out = { flash: (u.uParam!.value as THREE.Vector4).y, shade: (u.uItem!.value as THREE.Vector4[]).slice(0, 4).flatMap((x) => x.toArray()) };
      vis.dispose();
      return out;
    };
    const [full, calm] = [blaze(false), blaze(true)];
    // 平常看得出放出的瞬間（CAST_STAGE.blazeFlash，放出後 0.05 秒）。
    expect(full.flash).toBeGreaterThan(0.25);
    expect(calm.flash).toBeLessThan(full.flash * 0.5);
    expect(calm.flash).toBeGreaterThan(0.05);
    expect(calm.shade).toEqual(full.shade);
  });
});

describe('Boss 死亡演出', () => {
  it('Boss 已被擊倒、演出還沒播完時玩家死亡（飛行中的能量彈）：仍算擊敗，不用重打', () => {
    const r = bossRig();
    r.boss.start();
    r.run(r.boss.def.intro.duration + 0.1);
    for (let i = 0; i < r.boss.def.phases.length; i++) {
      r.hit(1e9);
      if (r.boss.boss.state === 'transition') r.run(r.boss.def.transition.duration + 0.1);
    }
    expect(r.boss.boss.state).toBe('dying');
    r.player.alive = false;
    r.bus.emit('player:died', { weaponId: '', source: '' } as never);
    expect(r.ends).toEqual(['victory']);
    expect(r.boss.state).toBe('victory');
    r.run(r.boss.def.death.duration + 1);
    expect(r.ends).toEqual(['victory']);
  });
});