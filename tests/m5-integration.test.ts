// 跨計畫整合（M5-04a 冷卻核心 × M5-06 音樂 × M5-07 手把與無障礙）：各計畫自己的規則在各自的測試檔，這裡只檢查接在一起時的行為。
import RAPIER from '@dimforge/rapier3d-compat';
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ENEMY_DIFFICULTY } from '@/ai/difficulty';
import { AI_CONFIG } from '@/ai/AiConfig';
import { EnemyManager } from '@/ai/EnemyManager';
import { FROST_MITE, FROST_SENTINEL } from '@/ai/enemies/frost';
import { FlyGraph } from '@/ai/nav/FlyGraph';
import { NavWorld } from '@/ai/nav/NavMesh';
import { TELEGRAPH_STYLE } from '@/ai/Telegraphs';
import { defaultMusicConfig, MUSIC_CONFIG } from '@/audio/music/MusicConfig';
import { trimTail } from '@/audio/music/instruments';
import { MusicSystem, type MusicEngine } from '@/audio/music/MusicSystem';
import { SOUND_DEFS } from '@/audio/SynthRecipes';
import { bossForBiome } from '@/boss/bosses';
import { BossSystem, type BossPlayerPort } from '@/boss/BossSystem';
import { BOSS_VISUAL_STYLE, BossVisuals } from '@/boss/BossVisuals';
import { FROST_VEIN } from '@/boss/frostVein';
import type { FrostBody } from '@/boss/visuals/frost/FrostBody';
import { GATEKEEPER } from '@/boss/gatekeeper';
import { createDamageInfo, type Damageable } from '@/combat/Damage';
import { PLAYER_HEALTH_CONFIG, PlayerHealth } from '@/combat/PlayerHealth';
import { ACCESSIBILITY_KEYS } from '@/core/accessibilitySettings';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { bossCompareMarkdown, bossCompareRows } from '@/endgame/balance';
import { ENDGAME_CONFIG } from '@/endgame/config';
import { delveBiomes, delveLayer } from '@/endgame/Delve';
import { weeklyChallenge } from '@/endgame/weekly';
import { MOVER_CONFIG, MoverSystem } from '@/hazards/MoverSystem';
import { VENT_CONFIG, VentSystem } from '@/hazards/VentSystem';
import { t, type StringKey } from '@/i18n';
import { AimAssist, type AssistTarget } from '@/input/AimAssist';
import { Bindings } from '@/input/Bindings';
import { PAD, PAD_LAYOUTS } from '@/input/GamepadConfig';
import type { PadSnapshot } from '@/input/Gamepad';
import { DEFAULT_SELECTION, MISSION_FLOW_CONFIG, type MissionSelection } from '@/missions/flow/config';
import type { DebriefData } from '@/missions/flow/MissionFlow';
import { computeReward, estimateReward } from '@/missions/flow/rewards';
import { generateMission } from '@/missions/generator';
import { MISSION_HASH_KEY } from '@/missions/generator/seed';
import { COLLISION_PRESETS } from '@/physics/groups';
import { Physics, type Vec3Like } from '@/physics/Physics';
import { ConfigOverrides, colorOverrides, flashOverrides } from '@/ui/a11y/AccessibilityVisuals';
import { UNRANKED_FLAGS } from '@/platform/ScoreReporter';
import { simulateCvd, type CvdKind } from '@/ui/a11y/colorBlind';
import { PadNavigator } from '@/ui/a11y/PadNavigator';
import { TerminalScreen } from '@/ui/hub/TerminalScreen';
import type { Menu } from '@/ui/menu/Menu';
import { HIDDEN_SETTINGS } from '@/ui/menu/settingsPages';
import { DebriefScreen } from '@/ui/mission/DebriefScreen';
import { Ballistics } from '@/weapons/Ballistics';
import { BOSS_ARENA } from '@/world/levels/BossArena';
import { COOLANT_LOOK } from '@/world/looks/coolantLook';
import { LEVEL_MATERIAL_TABLE } from '@/world/MaterialDefs';
import { BIOME_IDS } from '@/world/rooms/biomes';
import { ROOM_HASH_KEY } from '@/world/rooms/RoomPanel';
import { asContext, FakeMusicContext } from './helpers/fakeMusicAudio';
import { boxMinMax, MovementSim } from './helpers/movementSim';
import { addWall } from './helpers/weaponSim';

const DT = 1 / 120;
const v = (x = 0, y = 0, z = 0): Vec3Like => ({ x, y, z });
const CVD: readonly CvdKind[] = ['deutan', 'protan', 'tritan'];

beforeAll(async () => {
  await Physics.init();
  await NavWorld.init();
});

function makeBoss(bus: EventBus<GameEvents>, physics?: Physics): BossSystem {
  const health = new PlayerHealth({ bus, config: { ...PLAYER_HEALTH_CONFIG, invulnerable: true } });
  const feet = v(BOSS_ARENA.center[0] + 14, 0, BOSS_ARENA.center[1]);
  const port: BossPlayerPort = { feet, prevFeet: feet, radius: 0.35, height: 1.8, grounded: true, alive: true, target: health as unknown as Damageable, impulse: () => {} };
  return new BossSystem({
    def: GATEKEEPER,
    arena: BOSS_ARENA,
    bus,
    ...(physics ? { physics } : {}),
    getPlayer: () => port,
    world: { spawnGuard: () => null, fireBolt: () => {} },
    config: { enabled: true, difficulty: 0, immortal: false, passive: true, leaveGrace: 3 },
    seed: 42,
  });
}

describe('深潛與每週挑戰 × 四個生態區', () => {
  it('深潛：由下潛種子決定、相鄰兩層不同區、每四層各區一次；目標與種子不受影響', () => {
    const firsts = new Set<string>();
    for (let root = 0; root < 60; root++) {
      const order = delveBiomes(root);
      expect([...order].sort()).toEqual([...BIOME_IDS].sort());
      firsts.add(order[0]!);
      for (let n = 1; n < 14; n++) {
        const l = delveLayer(root, 2, n);
        expect(l.selection.biome).toBe(order[(n - 1) % BIOME_IDS.length]);
        expect(l.selection.biome).not.toBe(delveLayer(root, 2, n + 1).selection.biome);
        expect(delveLayer(root, 2, n)).toEqual(l);
      }
    }
    expect(firsts.size).toBe(BIOME_IDS.length);
  });

  it('每週挑戰：同一週固定，不同週會輪到所有生態區', () => {
    const WEEK = 7 * 86_400_000;
    const start = Date.UTC(2026, 11, 21);
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const w = weeklyChallenge(start + i * WEEK);
      expect(weeklyChallenge(start + i * WEEK + WEEK - 1)).toEqual(w);
      seen.add(w.selection.biome);
    }
    expect([...seen].sort()).toEqual([...BIOME_IDS].sort());
  });

  it('四個 Boss 的深潛血量倍率都收斂在 ×1.5；重新開始時狂暴狀態歸零、會再發一次事件', () => {
    const health = ENEMY_DIFFICULTY.tiers[9]!.health;
    for (const biome of BIOME_IDS) {
      const bus = new EventBus<GameEvents>();
      let enrages = 0;
      bus.on('boss:enrage', () => enrages++);
      const sys = makeBoss(bus);
      const def = bossForBiome(biome);
      sys.setDef(def);
      const deep = delveLayer(1, 9, 1e6);
      expect(deep.bossHealth).toBeLessThanOrEqual(1 + ENDGAME_CONFIG.delve.bossHealthGain);
      for (let round = 1; round <= 2; round++) {
        expect(sys.start(9, { health: deep.bossHealth, damage: deep.damage }), def.id).toBe(true);
        expect(sys.boss.enraged, def.id).toBe(false);
        expect(sys.boss.maxHull / (def.defense.hull * health), def.id).toBeCloseTo(1.5, 2);
        for (let t = 0; t < def.intro.duration + 0.5; t += DT) sys.fixedUpdate(DT);
        sys.boss.enraged = true;
        for (let i = 0; i < 5; i++) sys.fixedUpdate(DT);
        expect(enrages, def.id).toBe(round);
        sys.stop();
      }
    }
  });

  it('四個 Boss 在難度 10 的估算時間不超過 15 分鐘，表格與 M5-03 計畫檔一致', () => {
    const rows = bossCompareRows();
    expect(rows.map((r) => r.boss)).toEqual(['守門者', '霜脈', '鑄核巨像', '萌芽主機']);
    for (const r of rows) expect(Math.max(r.onLevel, r.under, r.delveMax), r.boss).toBeLessThan(15);
    expect(readFileSync('docs/plans/M5-03-difficulty-endgame.md', 'utf8').replace(/\r/g, '')).toContain(bossCompareMarkdown());
  });
});

describe('玩家移動 × 冰面、輸送帶、移動平台、彈射', () => {
  const floor = boxMinMax('floor', [-60, -0.5, -60], [60, 0, 60], 'floor');

  it('四種機關都接上但不在機關上：移動逐位元相同', () => {
    const run = (hooks: boolean): number[] => {
      const s = new MovementSim({ primitives: [floor, boxMinMax('ramp', [-4, 0, -14], [4, 1.2, -10], 'floor')], spawn: { pos: [0, 0.02, 0] } });
      if (hooks) {
        s.player.iceQuery = () => null;
        s.player.beltQuery = () => null;
        s.player.groundCarrier = () => null;
      }
      const out: number[] = [];
      s.input.down('moveForward');
      for (let i = 0; i < 480; i++) {
        if (i % 110 === 60) s.input.tap('jump');
        if (i === 200) s.input.tap('dash');
        if (i === 300) s.input.down('crouch');
        if (i === 380) s.input.up('crouch');
        s.step();
        out.push(...s.player.position.toArray(), ...s.player.velocity.toArray());
      }
      s.dispose();
      return out;
    };
    expect(run(true)).toEqual(run(false));
  });

  it('在移動中的平台上走路：相對平台的位移與站在靜止地面上相同', () => {
    const walk = (yaw: number, moving: boolean): [number, number] => {
      const s = new MovementSim({ primitives: [floor], spawn: { pos: [0, moving ? 2.02 : 0.02, 0] } });
      const movers = new MoverSystem(s.physics, { ...MOVER_CONFIG });
      if (moving) movers.setMovers([{ id: 'm', from: [0, 2, 0], to: [12, 2, 0], size: [16, 0.4, 16], travel: 4, dwell: 1, phase: 0 }]);
      s.player.groundCarrier = movers.carrier;
      const step = (n: number): void => {
        for (let i = 0; i < n; i++) {
          movers.fixedUpdate(s.dt);
          s.step();
        }
      };
      const at = (): [number, number] => [s.player.position.x - (movers.movers[0]?.current.x ?? 0), s.player.position.z];
      step(300);
      const a = at();
      s.input.setYaw(yaw).down('moveForward');
      step(80);
      const b = at();
      s.dispose();
      return [b[0] - a[0], b[1] - a[1]];
    };
    for (const yaw of [0, Math.PI / 2, -Math.PI / 2, 2.4]) {
      const still = walk(yaw, false);
      const ride = walk(yaw, true);
      expect(Math.hypot(...still)).toBeGreaterThan(4);
      expect(Math.hypot(ride[0] - still[0], ride[1] - still[1]), String(yaw)).toBeLessThan(0.02);
    }
  });

  it('輸送帶與移動平台同時作用：各加一次位移，不寫進速度；離開時只加回一次平台速度', () => {
    const s = new MovementSim({ primitives: [floor], spawn: { pos: [0, 2.02, 0] } });
    const movers = new MoverSystem(s.physics, { ...MOVER_CONFIG });
    movers.setMovers([{ id: 'm', from: [0, 2, 0], to: [12, 2, 0], size: [8, 0.4, 8], travel: 4, dwell: 1, phase: 0 }]);
    s.player.groundCarrier = movers.carrier;
    const step = (sec: number): void => {
      for (let i = 0; i < Math.round(sec / s.dt); i++) {
        movers.fixedUpdate(s.dt);
        s.step();
      }
    };
    step(2.5);
    const rel = (): number => s.player.position.x - movers.movers[0]!.current.x;
    const x0 = rel();
    s.player.beltQuery = () => ({ x: 1, z: 0 });
    step(1);
    expect(rel() - x0).toBeCloseTo(1, 1);
    expect(Math.abs(s.player.velocity.x)).toBeLessThan(0.01);
    const platform = s.player.carrier!.velocity.x;
    expect(platform).toBeGreaterThan(1);
    s.input.tap('jump');
    step(0.05);
    expect(s.player.grounded).toBe(false);
    expect(s.player.velocity.x).toBeCloseTo(platform, 0);
    s.dispose();
  });
});

describe('音樂 × 四個生態區', () => {
  it('每個生態區播放自己的樂曲，Boss 戰切到 Boss 樂曲，擊敗後切回', () => {
    for (const biome of BIOME_IDS) {
      const ctx = new FakeMusicContext();
      const bus = new EventBus<GameEvents>();
      const engine: MusicEngine = { context: asContext(ctx), running: true, bus: () => ctx.destination as unknown as GainNode, audible: () => true, onPlayed: null };
      const at = generateMission(11, { biome }).data.biome ?? null;
      const music = new MusicSystem({ bus, engine, getMode: () => 'playing', getScene: () => ({ hub: false, biome: at }), config: defaultMusicConfig() });
      music.bank.renderSync();
      const boss = makeBoss(bus);
      const def = bossForBiome(at);
      boss.setDef(def);
      const run = (seconds: number): void => {
        for (let t = 0; t < seconds; t += 1 / 30) {
          for (let i = 0; i < 4; i++) boss.fixedUpdate(DT);
          music.update(1 / 30, { realDt: 1 / 30 });
          ctx.currentTime += 1 / 30;
        }
      };
      run(2);
      expect(music.player.trackId).toBe(biome);
      boss.start();
      run(def.intro.duration + 2);
      expect(music.player.trackId, def.id).toBe('boss');
      for (let i = 0; i < 40 && boss.state === 'active'; i++) {
        boss.boss.applyDamage(Object.assign(createDamageInfo(), { amount: 1e9 }));
        run(def.transition.duration + 1);
      }
      run(def.death.duration + 5);
      expect(boss.state, def.id).toBe('victory');
      expect(music.player.trackId).toBe(biome);
      expect(music.failed).toBe(false);
      music.dispose();
    }
    for (const id of ['boss.frostWarn', 'boss.castWarn', 'boss.burstWarn', 'boss.sproutWarn']) expect(MUSIC_CONFIG.duck.sounds[id], id).toBe(MUSIC_CONFIG.duck.sounds['boss.arcWarn']);
  });
});

describe('音樂 × 冷卻核心', () => {
  it('冷卻核心的地圖播放 coolantCore；霜脈戰切到 Boss 樂曲，換階段與狂暴時變奏，擊敗後回到 coolantCore', () => {
    const biome = generateMission(7, { biome: 'coolantCore' }).data.biome ?? null;
    const ctx = new FakeMusicContext();
    const bus = new EventBus<GameEvents>();
    const engine: MusicEngine = { context: asContext(ctx), running: true, bus: () => ctx.destination as unknown as GainNode, audible: () => true, onPlayed: null };
    const music = new MusicSystem({ bus, engine, getMode: () => 'playing', getScene: () => ({ hub: false, biome }), config: defaultMusicConfig() });
    music.bank.renderSync();
    const boss = makeBoss(bus);
    boss.setDef(bossForBiome(biome));
    expect(boss.def).toBe(FROST_VEIN);
    const run = (seconds: number): void => {
      for (let t = 0; t < seconds; t += 1 / 30) {
        for (let i = 0; i < 4; i++) boss.fixedUpdate(DT);
        music.update(1 / 30, { realDt: 1 / 30 });
        ctx.currentTime += 1 / 30;
      }
    };
    const hit = (amount: number): void => void boss.boss.applyDamage(Object.assign(createDamageInfo(), { amount }));
    run(2);
    expect(music.player.trackId).toBe('coolantCore');
    expect(boss.start()).toBe(true);
    run(FROST_VEIN.intro.duration + 2);
    expect(music.player.trackId).toBe('boss');
    const names = [music.player.variantName];
    for (let i = 0; i < 2; i++) {
      hit(1e7);
      run(FROST_VEIN.transition.duration + 3);
      names.push(music.player.variantName);
    }
    for (let i = 0; i < 400 && !boss.boss.enraged; i++) {
      hit(FROST_VEIN.defense.hull * 0.2);
      run(1 / 30);
    }
    run(3);
    names.push(music.player.variantName);
    expect(names).toEqual(['迴廊', '追獵', '核心暴露', '狂暴']);
    hit(1e9);
    run(FROST_VEIN.death.duration + 5);
    expect(boss.state).toBe('victory');
    expect(music.player.trackId).toBe('coolantCore');
    expect(music.failed).toBe(false);
    // 霜脈的預警和守門者的預警一樣讓音樂避讓。
    engine.onPlayed!('boss.frostWarn', 'enemy', undefined);
    expect(music.player.duckLevel()).toBeCloseTo(MUSIC_CONFIG.duck.sounds['boss.arcWarn']!);
    music.dispose();
  });

  it('避讓清單的音效都存在；音樂音量顯示在設定頁，只有手把與無障礙的欄位在別的頁籤', () => {
    for (const id of Object.keys(MUSIC_CONFIG.duck.sounds)) expect(SOUND_DEFS[id], id).toBeDefined();
    expect([...HIDDEN_SETTINGS]).toEqual([...ACCESSIBILITY_KEYS]);
  });
});

describe('瞄準輔助 × 冷卻核心的敵人', () => {
  /** 從 eye 看向目標旁邊 1.5°，回傳瞄準輔助選到的目標。 */
  function pick(ballistics: Ballistics, eye: Vec3Like, at: Vec3Like): AssistTarget | null {
    const d = Math.hypot(at.x - eye.x, at.y - eye.y, at.z - eye.z);
    const yaw = Math.atan2(-(at.x - eye.x), -(at.z - eye.z)) + (1.5 * Math.PI) / 180;
    const pitch = Math.asin((at.y - eye.y) / d);
    const assist = new AimAssist({
      view: { yaw, pitch, viewYaw: yaw, viewPitch: pitch } as never,
      getStrength: () => 1,
      getEye: (out) => Object.assign(out, eye),
      findTargets: (e, range, out) => ballistics.findTargetsNear(e, range, out as Damageable[], false),
      isVisible: (e, p, dist) => ballistics.lineOfSight(e, p, dist),
    });
    assist.integrate(0.5, 0, 1 / 60, 0.5);
    return assist.target;
  }

  it('霜雷與霜衛是有效目標；被牆擋住時不是', () => {
    const physics = new Physics();
    physics.createStaticCollider(RAPIER.ColliderDesc.cuboid(20, 0.25, 20).setTranslation(0, -0.25, 0).setCollisionGroups(COLLISION_PRESETS.world));
    physics.syncQueries();
    const nav = new NavWorld();
    nav.build({ id: 'flat', name: '', version: 1, primitives: [boxMinMax('floor', [-20, -0.5, -20], [20, 0, 20], 'floor')], spawnPoints: [{ id: 's', pos: [0, 0, 0], yaw: 0 }], checkpoints: [], killVolumes: [], zones: [], labels: [] } as never);
    const bus = new EventBus<GameEvents>();
    const flyGraph = new FlyGraph();
    flyGraph.build(physics, [-20, 0, -20] as never, [20, 10, 20] as never, 0);
    const manager = new EnemyManager({ physics, bus, nav, flyGraph, getPlayer: () => null, getPlayerTarget: () => null, config: { ...AI_CONFIG, enabled: false }, seed: 1 });
    const ballistics = new Ballistics({ physics, bus });
    const eye = v(0, 1.65, 0);
    for (const [def, at] of [[FROST_MITE, v(0, 0, -10)], [FROST_SENTINEL, v(12, 0, 0)]] as const) {
      const e = manager.spawn(def, at, { difficulty: 0 })!;
      manager.fixedUpdate(DT);
      physics.step(DT);
      physics.syncQueries();
      expect(pick(ballistics, eye, e.getCenter(v())), def.id).toBe(e);
    }
    addWall(physics, v(0, 2, -5), v(3, 2, 0.1));
    physics.syncQueries();
    expect(pick(ballistics, eye, v(0, 0.5, -10))).toBeNull();
    manager.dispose();
    nav.dispose();
    physics.dispose();
  });

  it('霜脈在戰鬥中是有效目標，開始前不是', () => {
    const physics = new Physics();
    const bus = new EventBus<GameEvents>();
    const boss = makeBoss(bus, physics);
    boss.setDef(FROST_VEIN);
    const ballistics = new Ballistics({ physics, bus });
    const eye = v(BOSS_ARENA.center[0] + 14, 1.65, BOSS_ARENA.center[1]);
    physics.syncQueries();
    expect(pick(ballistics, eye, boss.boss.getCenter(v()))).toBeNull();
    boss.start();
    for (let t = 0; t < FROST_VEIN.intro.duration + 0.5; t += DT) {
      boss.fixedUpdate(DT);
      physics.step(DT);
    }
    physics.syncQueries();
    expect(boss.boss.state).toBe('fight');
    expect(pick(ballistics, eye, boss.boss.getCenter(v()))).toBe(boss.boss);
    physics.dispose();
  });
});

describe('色盲模式與減少閃光 × 冷卻核心', () => {
  const overrides = new ConfigOverrides();
  afterEach(() => overrides.restore());

  /** 噴口在預警中畫出的預警（每次呼叫的參數）。 */
  function ventTelegraph(): unknown[][] {
    const vents = new VentSystem({ getPlayer: () => ({ feet: v(1, 0, 0), radius: 0.35, height: 1.8, target: null }) });
    vents.setVents([{ id: 'v', pos: [0, 0, 0], dir: [0, 1, 0], length: 4, radius: 1.2, phase: 0 } as never]);
    for (let t = 0; t < VENT_CONFIG.idle + VENT_CONFIG.warn * 0.6; t += DT) vents.fixedUpdate(DT);
    const calls: unknown[][] = [];
    const log = (kind: string) => (...a: unknown[]) => void calls.push([kind, ...JSON.parse(JSON.stringify(a))]);
    vents.telegraph({ ground: log('ground'), laser: log('laser'), charge: log('charge') } as never, 1);
    return calls;
  }

  it('噴口預警的顏色、範圍與進度不受設定影響，只關掉最後的閃爍', () => {
    const base = ventTelegraph();
    expect(base.map((c) => c[0])).toEqual(['ground', 'charge']);
    const style = { ...TELEGRAPH_STYLE };
    for (const mode of CVD) {
      overrides.apply([...colorOverrides(mode), ...flashOverrides()]);
      expect(ventTelegraph(), mode).toEqual(base);
      expect({ ...TELEGRAPH_STYLE }, mode).toEqual({ ...style, flashFraction: 0 });
    }
    overrides.restore();
    expect({ ...TELEGRAPH_STYLE }).toEqual(style);
  });

  it('預警的深色外緣在冰面與結霜地面上靠明度分辨：三種色覺下對比都 ≥ 3', () => {
    expect(COOLANT_LOOK.fx.rim).toBeGreaterThan(0.5);
    const lum = (c: number, kind: CvdKind | null): number => {
      const [r, g, b] = simulateCvd(`#${c.toString(16).padStart(6, '0')}`, kind);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    for (const id of ['coolIce', 'coolFrost'] as const)
      for (const kind of [null, ...CVD]) {
        const floor = lum(LEVEL_MATERIAL_TABLE[id]!.color, kind);
        expect((floor + 0.05) / (lum(COOLANT_LOOK.fx.rimColor, kind) + 0.05), `${id} ${kind}`).toBeGreaterThan(3);
      }
  });

  it('霜脈戰中開關「減少閃光」立即生效，換色不受影響', () => {
    const boss = makeBoss(new EventBus<GameEvents>());
    const visuals = new BossVisuals(boss, { glowScale: 1 });
    boss.setDef(FROST_VEIN);
    visuals.render(1, 0, DT);
    const full = BOSS_VISUAL_STYLE.flashIntensity;
    expect(visuals.style.flashIntensity).toBe(full);
    const fill = ((visuals.current as unknown as FrostBody).light.floor.material as unknown as { uniforms: { uFill: { value: { r: number; b: number; getHex(): number } } } }).uniforms.uFill.value;
    const ice = fill.getHex();
    expect(fill.b).toBeGreaterThan(fill.r);
    overrides.apply(flashOverrides());
    expect(visuals.style.flashIntensity).toBeLessThan(full);
    // M7-16：冰的顏色來自戰鬥色票（cryo），不受減少閃光影響。
    expect(fill.getHex()).toBe(ice);
    overrides.restore();
    expect(visuals.style.flashIntensity).toBe(full);
    visuals.dispose();
  });
});

// ── 介面（最小的假 DOM：只有這兩個畫面與手把導覽用到的部分）──────────────

class El {
  readonly dataset: Record<string, string | undefined> = {};
  readonly attrs: Record<string, string> = {};
  readonly style = {};
  children: El[] = [];
  parentElement: El | null = null;
  id = '';
  title = '';
  value = '';
  type = '';
  disabled = false;
  isConnected = true;
  hidden = false;
  private text = '';
  private readonly on: Record<string, ((e: unknown) => void)[]> = {};
  private readonly cls = new Set<string>();
  readonly classList = {
    add: (c: string) => void this.cls.add(c),
    remove: (c: string) => void this.cls.delete(c),
    contains: (c: string) => this.cls.has(c),
    toggle: (c: string, on: boolean) => void (on ? this.cls.add(c) : this.cls.delete(c)),
  };
  readonly tagName: string;
  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }
  get className(): string {
    return [...this.cls].join(' ');
  }
  set className(s: string) {
    this.cls.clear();
    for (const c of s.split(/\s+/).filter(Boolean)) this.cls.add(c);
  }
  get textContent(): string {
    return this.text + this.children.map((c) => c.textContent).join('');
  }
  set textContent(s: string) {
    this.children = [];
    this.text = s;
  }
  append(...list: (El | string)[]): void {
    for (const c of list) {
      let el = c as El;
      if (typeof c === 'string') {
        el = new El('#text');
        el.text = c;
      }
      el.parentElement = this;
      this.children.push(el);
    }
  }
  replaceChildren(...list: (El | string)[]): void {
    this.children = [];
    this.append(...list);
  }
  setAttribute(k: string, val: string): void {
    this.attrs[k] = val;
  }
  getAttribute(k: string): string | null {
    return this.attrs[k] ?? null;
  }
  addEventListener(type: string, fn: (e: unknown) => void): void {
    (this.on[type] ??= []).push(fn);
  }
  dispatchEvent(e: Event): boolean {
    for (const fn of this.on[e.type] ?? []) fn(e);
    return !e.defaultPrevented;
  }
  click(): void {
    for (const fn of this.on.click ?? []) fn({});
  }
  focus(): void {}
  closest(): null {
    return null;
  }
  all(): El[] {
    return this.children.flatMap((c) => [c, ...c.all()]);
  }
  contains(o: El): boolean {
    return o === this || this.all().includes(o);
  }
  querySelectorAll(sel: string): El[] {
    if (sel === '[data-autofocus]') return this.all().filter((e) => e.dataset.autofocus !== undefined);
    if (sel.startsWith('[role=')) return [];
    return this.all().filter((e) => ['BUTTON', 'INPUT', 'SELECT'].includes(e.tagName));
  }
  querySelector(sel: string): El | null {
    return this.querySelectorAll(sel)[0] ?? null;
  }
  /** 版面：同一個容器裡的按鈕排成一列，容器依文件順序往下排。 */
  getBoundingClientRect(): { left: number; top: number; right: number; bottom: number } {
    let root: El = this;
    while (root.parentElement) root = root.parentElement;
    const rows = [...new Set(root.querySelectorAll('button').map((e) => e.parentElement!))];
    const row = this.parentElement!;
    const left = row.querySelectorAll('button').indexOf(this) * 110;
    const top = rows.indexOf(row) * 50;
    return { left, top, right: left + 100, bottom: top + 30 };
  }
  getClientRects(): unknown[] {
    return [this.getBoundingClientRect()];
  }
}

describe('介面 × 冷卻核心', () => {
  afterEach(() => vi.unstubAllGlobals());
  const stubDom = (): void => {
    vi.stubGlobal('document', { createElement: (tag: string) => new El(tag) });
    vi.stubGlobal('CustomEvent', class extends Event {});
  };

  it('任務終端：從預設焦點只用十字鍵走到「冷卻核心」並確定，選擇改變、文字換成霜脈', () => {
    stubDom();
    let sel: MissionSelection = { ...DEFAULT_SELECTION };
    const screen = new TerminalScreen({
      bindings: new Bindings(),
      missionReturns: () => 0,
      difficulties: () => ['標準', '困難', '極限', '噩夢'],
      config: () => MISSION_FLOW_CONFIG,
      selection: () => sel,
      setSelection: (s) => void (sel = s),
      seed: () => 1,
      nextSeed: () => 2,
      setSeed: () => {},
      estimate: (s) => estimateReward(s, 30),
      record: () => ({ completed: 0, failed: 0, abandoned: 0, xp: 0 }),
      endgame: {
        unlocked: () => 4,
        delveOpen: () => true,
        delveTiers: () => 4,
        delveRecord: () => ({ deepest: 0, deepestTier: 0, dives: 0, extracted: 0 }),
        delveFirst: (seed, d) => delveLayer(seed, d, 1).selection,
        departDelve: () => {},
        weekly: () => weeklyChallenge(Date.UTC(2026, 11, 22)),
        weeklyRecord: () => null,
        departWeekly: () => {},
      },
      depart: () => {},
      toTraining: () => {},
      close: () => {},
      toPause: () => {},
    });
    const root = screen.build({} as Menu) as unknown as El;
    screen.onShow();
    expect(root.textContent).toContain('守門者');
    // 深潛第 1 層與本週挑戰的生態區。
    const label = (biome: string): string => t(`terminal.mission.biome.${biome}` as StringKey);
    expect(root.textContent).toContain(`第 1 層：${label(delveLayer(1, 0, 1).selection.biome)}`);
    expect(root.textContent).toContain(`{label}・難度 3`.replace('{label}', label(weeklyChallenge(Date.UTC(2026, 11, 22)).selection.biome)));
    const nav = new PadNavigator(
      { layout: PAD_LAYOUTS[0]! },
      { screen: () => root as unknown as HTMLElement, back: () => {}, compare: () => {}, sound: () => {}, active: () => true },
      (fn) => fn(),
    );
    const down = Array.from({ length: 17 }, () => false);
    const tick = (): void => nav.update({ down, axes: [0, 0, 0, 0] } as unknown as PadSnapshot, 1 / 60);
    const press = (b: number): void => {
      down[b] = true;
      tick();
      down[b] = false;
      tick();
    };
    tick();
    expect(nav.current?.dataset.action).toBe('depart');
    for (let i = 0; i < 20 && nav.current?.dataset.biome === undefined; i++) press(PAD.UP);
    for (let i = 0; i < 5 && nav.current?.dataset.biome !== 'coolantCore'; i++) press(PAD.RIGHT);
    expect(nav.current?.dataset.biome).toBe('coolantCore');
    press(PAD.A);
    expect(sel.biome).toBe('coolantCore');
    expect(nav.current?.getAttribute('aria-pressed')).toBe('true');
    expect(root.textContent).toContain('霜脈');
    expect(root.textContent).not.toMatch(/守門者|\{boss\}/);
  });

  it('結算：依生態區顯示 Boss 名稱，拾取清單同時有稀有度形狀與名稱', () => {
    stubDom();
    const BOSS_NAMES: Record<string, string> = { skyCity: '守門者', coolantCore: '霜脈', forgeWorks: '鑄核巨像', domeGarden: '萌芽主機' };
    expect(BIOME_IDS).toEqual(Object.keys(BOSS_NAMES));
    for (const biome of BIOME_IDS) {
      const selection: MissionSelection = { ...DEFAULT_SELECTION, biome };
      const data: DebriefData = {
        result: 'success',
        reason: null,
        seedText: '0000-0001',
        selection,
        stats: { time: 600, kills: 30, hits: 100, crits: 20, deaths: 0, respawnsUsed: 0, credits: 50, pickups: [{ kind: 'weapon', name: '測試步槍', rarity: 'epic', amount: 1 }, { kind: 'ammo', name: '彈藥', rarity: null, amount: 1 }], bossDefeated: true, bossTime: 200 },
        reward: computeReward(selection, { result: 'success', kills: 30, respawnsUsed: 0, bossDefeated: true }),
        headshotRate: 0.2,
      };
      const screen = new DebriefScreen({ data: () => data, difficultyName: () => '標準', toHub: () => {}, retry: () => {} });
      const root = screen.build({} as Menu) as unknown as El;
      screen.onShow();
      expect(root.textContent).toContain(BOSS_NAMES[biome]);
      expect(root.textContent).not.toContain('{boss}');
      const items = root.all().filter((e) => e.classList.contains('sw-debrief-item'));
      expect(items.map((e) => e.textContent)).toEqual(['測試步槍', '彈藥']);
      expect(items.map((e) => e.all().filter((c) => c.classList.contains('sw-rmark')).map((c) => c.dataset.rarity))).toEqual([['epic'], []]);
    }
  });

  it('深潛結算：顯示下一層的生態區與該區的 Boss', () => {
    stubDom();
    for (let layer = 1; layer <= 4; layer++) {
      const next = delveLayer(3, 1, layer + 1);
      const selection: MissionSelection = { ...DEFAULT_SELECTION, biome: delveLayer(3, 1, layer).selection.biome };
      const data = {
        result: 'success',
        reason: null,
        seedText: '0000-0001',
        selection,
        stats: { time: 600, kills: 30, hits: 100, crits: 20, deaths: 0, respawnsUsed: 0, credits: 0, pickups: [], bossDefeated: true, bossTime: 200 },
        reward: computeReward(selection, { result: 'success', kills: 30, respawnsUsed: 0, bossDefeated: true }),
        headshotRate: 0,
      } as DebriefData;
      const bank = { credits: 10, shards: 5 };
      const screen = new DebriefScreen({
        data: () => data,
        difficultyName: () => '困難',
        toHub: () => {},
        retry: () => {},
        endgame: () => ({ unlocked: null, weekly: null, delve: { layer, gained: bank, bank, lost: { credits: 0, shards: 0 }, best: true, deepest: layer, next } }),
      });
      const root = screen.build({} as Menu) as unknown as El;
      screen.onShow();
      const line = root.all().find((e) => e.classList.contains('sw-debrief-eg') && e.textContent.startsWith('下一層'))!.textContent;
      expect(line).toContain(t(`terminal.mission.biome.${next.selection.biome}` as StringKey));
      expect(line).toContain(`${t(`mission.boss.${next.selection.biome}` as StringKey)} ×${next.bossHealth.toFixed(2)}`);
      expect(line).not.toMatch(/[{}]/);
    }
  });
});

describe('瀏覽器檢查找到的問題', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it('手把選單：預設的延後執行不把 queueMicrotask 當成物件的方法呼叫（瀏覽器會丟 Illegal invocation）', async () => {
    const real = queueMicrotask;
    vi.stubGlobal('queueMicrotask', function (this: unknown, fn: () => void) {
      if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
      real(fn);
    });
    const back = vi.fn();
    const screen = { querySelectorAll: () => [], querySelector: () => null } as unknown as HTMLElement;
    const nav = new PadNavigator({ layout: PAD_LAYOUTS[0]! }, { screen: () => screen, back, compare: () => {}, sound: () => {}, active: () => true });
    const down = Array.from({ length: 17 }, (_, i) => i === PAD.B);
    nav.update({ id: '', index: 0, standard: true, down, axes: [0, 0, 0, 0] } as PadSnapshot, 1 / 60);
    await Promise.resolve();
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('樂器切掉聽不到的尾音：切掉的部分低於峰值 -54 dB，結尾淡出到 0', () => {
    const sr = 16000;
    const d = Float32Array.from({ length: sr }, (_, i) => Math.sin(i * 0.3) * Math.exp((-i / sr) * 12));
    const cut = trimTail(d, sr);
    expect(cut.length).toBeLessThan(sr * 0.6);
    expect(cut.length).toBeGreaterThan(sr * 0.4);
    expect(cut[cut.length - 1]).toBeCloseTo(0, 10);
    expect(Math.max(...d.slice(cut.length).map(Math.abs))).toBeLessThan(0.002);
    expect(cut.slice(0, sr * 0.4)).toEqual(d.slice(0, sr * 0.4));
    // 沒有尾音可切時原樣回傳
    const flat = new Float32Array(1000).fill(0.5);
    expect(trimTail(flat, sr)).toBe(flat);
  });
});

describe('排行榜 × 除錯路由', () => {
  it('程式讀取的每個網址旗標都不列入排行榜', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    const used = new Set([...main.matchAll(/hash(?:Flag|Value)\(location\.hash, '(\w+)'\)/gi)].map((m) => m[1]!));
    used.add(MISSION_HASH_KEY).add(ROOM_HASH_KEY);
    expect(used.size).toBeGreaterThan(6);
    expect([...used].filter((f) => !(UNRANKED_FLAGS as readonly string[]).includes(f))).toEqual([]);
  });
});
