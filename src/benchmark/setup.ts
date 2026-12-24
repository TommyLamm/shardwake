// 效能測試的接線（M7-02）：把 BenchmarkRunner 接到場景切換、存檔、武器、遭遇戰、Boss 與選單。
//
// 不影響玩家資料的作法：
// - 測試期間 SaveSystem.suspend()：任何變更都不寫入，結束時 resume() 把背包、裝備、備彈、紀錄等整份還原；
// - 掉落與獎勵在來源關閉（main.ts 以 benchmark.active 判斷），雲端存檔不能在測試中套用；
// - 測試場景是房間與訓練室，不會開始任務或深潛，所以沒有經驗結算與排行榜成績。
import { BenchmarkRunner, type BenchmarkHost, type BenchmarkInfo, type BenchmarkOutcome } from '@/benchmark/BenchmarkRunner';
import { BENCHMARK_CONFIG, BENCHMARK_SCENES, type BenchmarkConfig, type BenchmarkScene } from '@/benchmark/config';
import { BenchmarkOverlay } from '@/benchmark/overlay';
import type { BenchmarkResult } from '@/benchmark/report';
import type { BossHandles } from '@/boss/setup';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import type { Game } from '@/core/Game';
import type { SettingsStore } from '@/core/Settings';
import type { Viewport } from '@/core/Viewport';
import { encounterById } from '@/encounters/encounters';
import type { EncounterSystem } from '@/encounters/EncounterSystem';
import type { PostFX } from '@/fx/PostFX';
import type { SceneFlow } from '@/hub/SceneFlow';
import { t } from '@/i18n';
import { ACTION_BIT } from '@/input/Actions';
import type { InputSystem } from '@/input/Input';
import type { SaveSystem } from '@/save/SaveSystem';
import { AMMO_POOL_IDS, type AmmoPools } from '@/weapons/AmmoPools';
import { defaultLoadout } from '@/weapons/archetypes';
import type { WeaponManager } from '@/weapons/WeaponManager';
import type * as THREE from 'three';

export interface BenchmarkSetupOptions {
  container: HTMLElement;
  game: Game;
  bus: EventBus<GameEvents>;
  renderer: THREE.WebGLRenderer;
  postfx: PostFX;
  viewport: Viewport;
  settings: SettingsStore;
  input: InputSystem;
  save: SaveSystem;
  sceneFlow: SceneFlow;
  weapons: WeaponManager;
  ammo: AmmoPools;
  encounters: EncounterSystem;
  boss: BossHandles;
  health: { readonly config: { invulnerable: boolean }; reset(): void };
  audio: { muted: boolean };
  player: {
    readonly position: Readonly<{ x: number; y: number; z: number }>;
    readonly config: { readonly runSpeed: number };
    readonly eyeHeight: number;
    teleport(feet: Readonly<{ x: number; y: number; z: number }>, yaw?: number, pitch?: number): void;
  };
  /** 清除敵人、特效、技能與武器狀態，玩家回到關卡出生點（與「重新開始訓練」相同）。 */
  resetScene: () => void;
  /** 關掉動態解析度的倍率。 */
  resetResolution: () => void;
  panelOpen: () => boolean;
  /** 開發模式（#cover、#vfx、#demo、重播）不能開始。 */
  unavailable: () => boolean;
  /** 測試結束，回到原本的畫面之後（開啟結果卡）。 */
  onDone: (outcome: BenchmarkOutcome) => void;
  version: string;
}

export function setupBenchmark(o: BenchmarkSetupOptions) {
  const { game, input, player, boss } = o;
  const gl = o.renderer.getContext() as WebGL2RenderingContext;
  const pixel = new Uint8Array(4);
  let result: BenchmarkResult | null = null;
  let notice = '';
  let leaving = false;
  /** 開始前的狀態。 */
  let before = { mode: game.mode, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, invulnerable: false, immortal: false };
  let entered = false;

  // Boss：這個階段會用的攻擊，場地與飛彈各一組輪流施放。
  let fieldAttacks: string[] = [];
  let shotAttacks: string[] = [];
  let fieldNext = 0;
  let shotNext = 0;
  let clearedPhase = -1;

  const gpuName = (): string => {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  };

  const info = (): BenchmarkInfo => {
    const s = o.settings;
    const d = o.viewport.drawSize;
    const onOff = (v: string): string => t(v === 'on' ? 'option.on' : 'option.off');
    const overrides: string[] = [];
    if (s.get('renderScale') !== 'auto') overrides.push(t('bench.override.scale', { percent: Math.round(Number(s.get('renderScale')) * 100) }));
    if (s.get('shadows') !== 'auto') overrides.push(t('bench.override.shadows', { state: onOff(s.get('shadows')) }));
    if (s.get('bloom') !== 'auto') overrides.push(t('bench.override.bloom', { state: onOff(s.get('bloom')) }));
    return {
      version: o.version,
      quality: s.get('quality'),
      overrides,
      width: d.width,
      height: d.height,
      devicePixelRatio: d.devicePixelRatio,
      gpuName: gpuName(),
    };
  };

  const stopContent = (): void => {
    if (o.encounters.active) o.encounters.stop();
    boss.stop();
  };

  const host: BenchmarkHost = {
    enter() {
      const p = player.position;
      before = { mode: game.mode, x: p.x, y: p.y, z: p.z, yaw: input.view.yaw, pitch: input.view.pitch, invulnerable: o.health.config.invulnerable, immortal: boss.system.config.immortal };
      entered = true;
      o.save.suspend();
      o.resetResolution();
      o.health.config.invulnerable = true;
      boss.system.config.immortal = true;
      // 每個人用同一把武器，結果才能比較。
      o.weapons.equip(0, defaultLoadout()[0] ?? null);
      o.weapons.selectSlot(0);
      if (game.mode === 'title') game.start();
      else game.resume();
    },
    async leave() {
      o.audio.muted = false;
      if (!entered) return;
      entered = false;
      leaving = true;
      try {
        stopContent();
        const home = await o.sceneFlow.travel('hub');
        if (home && !home.ok) throw new Error(home.error);
      } finally {
        o.health.config.invulnerable = before.invulnerable;
        boss.system.config.immortal = before.immortal;
        if (before.mode === 'title') game.setMode('title');
        else {
          o.resetScene();
          player.teleport(before, before.yaw, before.pitch);
          input.view.set(before.yaw, before.pitch);
          game.pause('user');
        }
        // 模式切換之後才恢復：切換時的自動存檔不會寫進測試中的狀態。
        o.save.resume();
        leaving = false;
      }
    },
    async load(scene) {
      if (o.sceneFlow.here === scene.target) return;
      const r = await o.sceneFlow.travel(scene.target);
      if (!r?.ok) throw new Error(r?.error ?? scene.name);
    },
    setup(scene) {
      o.health.reset();
      for (const id of AMMO_POOL_IDS) o.ammo.amounts[id] = o.ammo.capacity(id);
      const e = scene.encounter;
      if (e) {
        const def = encounterById(e.id);
        if (!def || !o.encounters.start(def, e.difficulty, e.seed)) throw new Error(`${scene.name}：遭遇戰沒有開始`);
      }
      if (scene.boss) {
        clearedPhase = -1;
        fieldNext = shotNext = 0;
        if (!boss.start(scene.boss.difficulty)) throw new Error(`${scene.name}：Boss 戰沒有開始`);
      }
    },
    ready(scene, elapsed) {
      if (scene.encounter) return elapsed >= scene.encounter.seconds;
      if (!scene.boss) return true;
      const sys = boss.system;
      const b = sys.boss;
      const last = sys.def.phases.length - 1;
      if (b.state !== 'fight') return false;
      if (b.phaseIndex < last) {
        if (clearedPhase !== b.phaseIndex) {
          clearedPhase = b.phaseIndex;
          b.forcePhaseClear();
        }
        return false;
      }
      b.hull = b.maxHull * sys.def.enrage.hullFraction * 0.9;
      b.enraged = true;
      const used = new Set<string>(sys.def.phases[last]!.attacks.map((a) => a.id));
      const of = (channel: string): string[] => sys.def.attacks.filter((a) => a.channel === channel && used.has(a.id)).map((a) => a.id);
      fieldAttacks = of('field');
      shotAttacks = of('projectile');
      return true;
    },
    tick(scene) {
      if (!scene.boss) return;
      const sys = boss.system;
      if (sys.state !== 'active' || sys.boss.state !== 'fight') return;
      const ch = sys.scheduler.channels;
      if (!ch.field.current && fieldAttacks.length > 0) boss.castAttack(fieldAttacks[fieldNext++ % fieldAttacks.length]!);
      if (!ch.projectile.current && shotAttacks.length > 0) boss.castAttack(shotAttacks[shotNext++ % shotAttacks.length]!);
    },
    teardown: stopContent,
    advance(dt) {
      game.tick(dt);
    },
    simTime: () => game.loop.simTime,
    hold(on) {
      o.postfx.holdFrames = on;
      o.audio.muted = on;
    },
    get gpuSupported() {
      return o.postfx.gpuTimer.supported;
    },
    gpuTag(tag) {
      o.postfx.gpuTimer.tag = tag;
      o.postfx.gpuTimer.enabled = tag !== 0;
    },
    finishGpu() {
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    },
    drawInfo: () => o.renderer.info.render,
    info,
    player: () => player.position,
    teleport(pose) {
      player.teleport(pose, pose.yaw, pose.pitch);
      input.view.set(pose.yaw, pose.pitch);
    },
    eyeHeight: () => player.eyeHeight,
    walkSpeed: () => player.config.runSpeed,
    setInput: (source) => input.setFrameSource(source),
    fireBit: ACTION_BIT.fire,
    now: () => performance.now(),
    progress: (p) => overlay.progress(p),
  };

  const runner = new BenchmarkRunner(host, () => 1 / game.loop.config.hz);
  const overlay = new BenchmarkOverlay(o.container, () => runner.cancel());

  // 失焦、切換分頁、WebGL 環境遺失都會暫停遊戲：量到的數字不可信，直接取消。
  o.bus.on('game:mode', ({ from }) => {
    if (runner.active && !leaving && entered && from === 'playing') runner.cancel();
  });

  const blocked = (): string | null => {
    if (runner.active) return t('bench.blocked.running');
    if (o.sceneFlow.busy) return t('bench.blocked.busy');
    if (o.unavailable() || o.sceneFlow.here !== 'hub') return t('bench.blocked.place');
    if (o.panelOpen()) return t('bench.blocked.panel');
    return null;
  };

  const run = async (cfg: Partial<BenchmarkConfig> = {}, scenes: readonly BenchmarkScene[] = BENCHMARK_SCENES): Promise<BenchmarkOutcome> => {
    const why = blocked();
    if (why !== null) return { ok: false, cancelled: false, error: why };
    notice = '';
    overlay.show(true);
    let outcome: BenchmarkOutcome;
    try {
      outcome = await runner.run({ ...BENCHMARK_CONFIG, ...cfg }, scenes);
    } finally {
      overlay.show(false);
    }
    if (outcome.ok) {
      result = outcome.result;
      console.info('[shardwake] 效能測試完成', JSON.stringify(outcome.result));
    } else {
      notice = outcome.cancelled ? t('bench.cancelled') : t('bench.failed', { error: outcome.error });
      if (!outcome.cancelled) console.warn(`[shardwake] 效能測試中斷：${outcome.error}`);
    }
    o.onDone(outcome);
    return outcome;
  };

  return {
    runner,
    scenes: BENCHMARK_SCENES,
    config: BENCHMARK_CONFIG,
    run,
    get active(): boolean {
      return runner.active;
    },
    view: {
      get result() {
        return result;
      },
      get notice() {
        return notice;
      },
      blocked,
      start: () => void run(),
    },
  };
}

export type BenchmarkHandles = ReturnType<typeof setupBenchmark>;
