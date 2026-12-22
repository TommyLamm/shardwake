// 跨計畫整合（M5-04a 冷卻核心 × M5-06 音樂 × M5-07 手把與無障礙）：各計畫自己的規則在各自的測試檔，這裡只檢查接在一起時的行為。
import RAPIER from '@dimforge/rapier3d-compat';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AI_CONFIG } from '@/ai/AiConfig';
import { EnemyManager } from '@/ai/EnemyManager';
import { FROST_MITE, FROST_SENTINEL } from '@/ai/enemies/frost';
import { FlyGraph } from '@/ai/nav/FlyGraph';
import { NavWorld } from '@/ai/nav/NavMesh';
import { TELEGRAPH_STYLE } from '@/ai/Telegraphs';
import { defaultMusicConfig, MUSIC_CONFIG } from '@/audio/music/MusicConfig';
import { MusicSystem, type MusicEngine } from '@/audio/music/MusicSystem';
import { SOUND_DEFS } from '@/audio/SynthRecipes';
import { bossForBiome } from '@/boss/bosses';
import { BossSystem, type BossPlayerPort } from '@/boss/BossSystem';
import { BOSS_VISUAL_STYLE, BossVisuals } from '@/boss/BossVisuals';
import { FROST_VEIN } from '@/boss/frostVein';
import { GATEKEEPER } from '@/boss/gatekeeper';
import { BOSS_SKINS } from '@/boss/skins';
import { createDamageInfo, type Damageable } from '@/combat/Damage';
import { PLAYER_HEALTH_CONFIG, PlayerHealth } from '@/combat/PlayerHealth';
import { ACCESSIBILITY_KEYS } from '@/core/accessibilitySettings';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { weeklyChallenge } from '@/endgame/weekly';
import { VENT_CONFIG, VentSystem } from '@/hazards/VentSystem';
import { AimAssist, type AssistTarget } from '@/input/AimAssist';
import { Bindings } from '@/input/Bindings';
import { PAD, PAD_LAYOUTS } from '@/input/GamepadConfig';
import type { PadSnapshot } from '@/input/Gamepad';
import { DEFAULT_SELECTION, MISSION_FLOW_CONFIG, type MissionSelection } from '@/missions/flow/config';
import type { DebriefData } from '@/missions/flow/MissionFlow';
import { computeReward, estimateReward } from '@/missions/flow/rewards';
import { generateMission } from '@/missions/generator';
import { COLLISION_PRESETS } from '@/physics/groups';
import { Physics, type Vec3Like } from '@/physics/Physics';
import { ConfigOverrides, colorOverrides, flashOverrides } from '@/ui/a11y/AccessibilityVisuals';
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
import { asContext, FakeMusicContext } from './helpers/fakeMusicAudio';
import { boxMinMax } from './helpers/movementSim';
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
    overrides.apply(flashOverrides());
    expect(visuals.style.flashIntensity).toBeLessThan(full);
    expect(visuals.style.glowColor).toBe(BOSS_SKINS[FROST_VEIN.id]!.style.glowColor);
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
});
