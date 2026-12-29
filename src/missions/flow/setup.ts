// 任務流程的接線（M4-05）：MissionFlow（純邏輯）接到遭遇戰、敵人、Boss、玩家、HUD、存檔與場景切換。
//
// 流程：任務終端「出發」→ deploy(種子, 選擇) → SceneFlow 前往 'mission:<種子>'（難度 = 選擇的難度）→ level:loaded 時
// planMission + arrive（修飾詞套用、目標物件建立）→ 主要目標 → 閘門打開 → 競技場 Boss 戰（任務難度）→ 撤離 → 結算（暫停原因 'debrief'）
// → 返回錨點站或再挑戰。暫停選單：放棄任務（確認 → 結算）、重新開始任務（同一個種子重新載入）。
// - 直接用 #mission=<種子> 或調參面板「任務生成器」前往時沒有 deploy：以預設選擇（殲滅、生成器的難度）開始任務。
// - 獎勵：完成時發經驗（任務紀錄）與晶幣（背包）；完成與失敗都算一次任務返回（軍需官補貨），放棄不算。結果確定時立即存檔。
// - 任務進行中的狀態不存檔：重新整理 → 錨點站（SceneFlow 不寫網址），沒有完成獎勵，已拾取的物品早已存進背包。
import { GUIDE_PANEL, ObjectiveGuide } from '@/onboarding/ObjectiveGuide';
import type { EnemyManager } from '@/ai/EnemyManager';
import { difficultyLabel } from '@/ai/difficulty';
import { enemyDefById } from '@/ai/enemies/roster';
import type { Endgame } from '@/endgame/setup';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type Game, type GameSystem } from '@/core/Game';
import type { DebugPanel } from '@/debug/DebugPanel';
import type { EncounterDef } from '@/encounters/EncounterDef';
import type { EncounterSystem } from '@/encounters/EncounterSystem';
import type { SpawnArea } from '@/encounters/spawnPoints';
import { t, type StringKey } from '@/i18n';
import type { InteractionSystem } from '@/interaction';
import type { Physics, Vec3Like } from '@/physics/Physics';
import type { SaveSystem } from '@/save/SaveSystem';
import type { PlayerStats } from '@/stats/PlayerStats';
import type { Hud } from '@/ui/Hud';
import type { MessageOptions } from '@/ui/hudMath';
import type * as THREE from 'three';
import type { MissionArenaGeometry } from '@/world/levels/BossArena';
import type { Vec3Tuple } from '@/world/LevelData';
import { MissionLevel } from '@/missions/MissionLevel';
import { MISSION_DEBUG } from '@/missions/MissionPanel';
import { MISSION_GEN_CONFIG } from '@/missions/generator/config';
import { fillContent } from '@/missions/generator/content';
import { layoutMission } from '@/missions/generator/layout';
import { biomeLibrary } from '@/missions/generator/library';
import { seedKey } from '@/missions/generator/seed';
import { DEFAULT_BIOME } from '@/world/rooms/biomes';
import {
  ASSASSINATE_PANEL,
  CORES_PANEL,
  MISSION_FLOW_CONFIG,
  MISSION_FLOW_PANEL,
  OBJECTIVE_REWARD_PANEL,
  REWARD_PANEL,
  UPLINK_PANEL,
  cloneSelection,
  type MissionSelection,
  type ObjectiveKind,
} from '@/missions/flow/config';
import { MissionFlow, type CompassMarker, type DebriefData, type MissionRun, type MissionWorld } from '@/missions/flow/MissionFlow';
import { MissionPlanError, expectedKills, planMission } from '@/missions/flow/plan';
import { roomShape } from '@/missions/flow/variety';
import { MissionProgress, missionsParticipant, nextBiome } from '@/missions/flow/progress';
import { estimateReward } from '@/missions/flow/rewards';
import { MISSION_VISUAL_PANEL, MissionVisuals } from '@/missions/flow/MissionVisuals';
import type { LevelMaterialId } from '@/world/MaterialDefs';
import { MissionCompassWidget, MissionObjectiveWidget } from '@/ui/mission/MissionWidgets';
import { RoomTitleWidget } from '@/ui/mission/RoomTitleWidget';
import { ruinTheme } from '@/world/ruins/themes';

export interface MissionPlayerPort {
  readonly enabled: boolean;
  readonly position: Readonly<Vec3Like>;
  gravityScale: number;
}

export interface MissionSetupOptions {
  game: Game;
  bus: EventBus<GameEvents>;
  panel: DebugPanel;
  scene: THREE.Scene;
  physics: Physics;
  interaction: InteractionSystem;
  enemies: EnemyManager;
  encounters: EncounterSystem;
  stats: PlayerStats;
  player: MissionPlayerPort;
  alive(): boolean;
  viewYaw(): number;
  hud: Hud;
  save: SaveSystem;
  message(text: string, opts?: MessageOptions): void;
  /** 目標導引開著嗎（省略 = 關）。 */
  guideOn?(): boolean;
  /** 目前的任務地圖（不是任務地圖時 null）。 */
  level(): MissionLevel | null;
  gateMaterial(id: LevelMaterialId): THREE.Material;
  /** 遺跡材質一張貼圖代表幾公尺（省略 = 1）。 */
  uvTileMeters?: number;
  boss: { start(difficulty: number, scale?: Readonly<{ health: number; damage: number }>): boolean; stop(): void };
  /** 難度解鎖、深潛與每週挑戰（M5-03）。 */
  endgame: Endgame;
  /** 遭遇戰獎勵的掉落（上傳完成時；沿用遭遇戰的 onReward）。 */
  dropReward(def: EncounterDef, at: Readonly<Vec3Like>, difficulty: number): void;
  unclaimedGear(): boolean;
  addCredits(n: number): void;
  /** 任務返回（軍需官補貨）。 */
  completeMission(): void;
  /** 場景切換（force = 已經在同一個任務也重新載入）。 */
  travel(target: string, opts?: { force?: boolean }): void;
  /** 經驗（M5-01）：任務中的擊毀與階段目標即時發放，結算補差額（progression/MissionXp.ts）。 */
  xp?: {
    kill(run: object, enemyId: string): void;
    stage(run: object, stage: 'primary' | 'boss'): void;
    settle(run: object, data: Readonly<DebriefData>): void;
  };
  /** 顯示結算（暫停原因 'debrief'）。 */
  showDebrief(): void;
}

export interface MissionHandles {
  flow: MissionFlow;
  progress: MissionProgress;
  visuals: MissionVisuals;
  guide: ObjectiveGuide;
  config: typeof MISSION_FLOW_CONFIG;
  /** 任務終端出發。 */
  depart(seed: number, sel: MissionSelection): void;
  /** 開始深潛（第 1 層）、繼續下一層、每週挑戰（M5-03）；條件不符時回傳 false。 */
  departDelve(seed: number, difficulty: number): boolean;
  continueDelve(): boolean;
  departWeekly(): boolean;
  /** 重新開始目前的任務（同一個種子與選擇；深潛從第 1 層重新開始）。 */
  restart(): boolean;
  /** 結算 → 錨點站。 */
  toHub(): void;
  /** 放棄（暫停選單確認）。 */
  abandon(): boolean;
  /** 返回標題：進行中的任務算放棄（不顯示結算），回到錨點站。 */
  abandonQuietly(): boolean;
  /** SceneFlow 生成任務地圖時的難度。 */
  difficultyFor(seed: number): number;
  /** SceneFlow 生成任務地圖時的生態區（M5-04a；任務終端出發時用選擇的，其他入口用調參面板）。 */
  biomeFor(seed: number): string;
  /** 遭遇戰的生成區域（任務地圖；null = 交給預設）。 */
  encounterArea(): SpawnArea | null | undefined;
  /** 重生點（任務中最後到達的檢查點；null = 預設）。 */
  respawnPoint(): { pos: Vec3Tuple; yaw: number } | null;
  /** 掉進墜落區時的重生點（目前的房間或競技場入口；null = 預設）。 */
  fallRespawnPoint: MissionFlow['fallRespawnPoint'];
  /** Boss 競技場（任務地圖的；不是任務地圖時 null）。 */
  arena(): MissionArenaGeometry | null;
  estimate(sel: MissionSelection): ReturnType<typeof estimateReward>;
  /** 除錯：完成主要目標、直接撤離。 */
  debugCompletePrimary(): boolean;
  debugExtract(): boolean;
  difficultyName(i: number): string;
  /** 目前的結算資料。 */
  debrief(): DebriefData | null;
}

/** 平均威脅值換算的預估擊毀數（任務終端顯示用；沒有地圖時的估計）。 */
const DEFAULT_EXPECTED_KILLS = 30;

export function setupMissionFlow(o: MissionSetupOptions): MissionHandles & GameSystem {
  const cfg = MISSION_FLOW_CONFIG;
  const progress = new MissionProgress();
  // M6-04：挑下一個種子時避開最近幾場用過的房型（只排版面，不填內容；一次約 1 ms）。
  progress.roomsOf = (biome, seed) => {
    try {
      return layoutMission(seed, biomeLibrary(biome), MISSION_GEN_CONFIG).rooms.map((r) => roomShape(r.moduleId));
    } catch {
      return [];
    }
  };
  o.save.register(missionsParticipant(progress));
  let lastProgressVersion = progress.version;
  const tierName = (i: number): string => difficultyLabel(i);

  // ── 遭遇戰（房間、上傳防守）──
  let encounterRoom: number | null = null;
  let targetSpawnedId: string | null = null;
  const lastDebrief: { data: DebriefData | null } = { data: null };
  let quiet = false;
  let retrying = false;
  // 僅提示同一分頁重新整理造成的中斷，不寫入任務紀錄或雲端進度。
  const marker = 'shardwake:mission-active:v1';
  const markActive = (active: boolean): void => {
    if (!o.save.enabled) return;
    try {
      if (active) sessionStorage.setItem(marker, '1');
      else sessionStorage.removeItem(marker);
    } catch { /* 禁止儲存的 iframe 仍可進行任務 */ }
  };
  o.bus.on('game:mode', ({ from, to }) => {
    if (!o.save.enabled || from !== 'title' || to !== 'playing' || flow.inProgress) return;
    try {
      if (sessionStorage.getItem(marker) !== '1') return;
      sessionStorage.removeItem(marker);
    } catch { return; }
    o.message(t('mission.msg.interrupted'), { key: 'interrupted', tone: 'warn', duration: 6 });
  });

  const surge = (def: EncounterDef, sel: MissionSelection): EncounterDef => {
    if (!sel.modifiers.includes('eliteSurge')) return def;
    const m = cfg.modifiers.eliteSurge;
    return {
      ...def,
      waves: def.waves.map((w, i) => ({ ...w, elites: (w.elites ?? 0) + (i === def.waves.length - 1 ? m.lastWaveElites : m.otherWaveElites) })),
    };
  };

  const uplinkDef = (base: EncounterDef): EncounterDef => {
    const u = cfg.uplink;
    const n = Math.max(1, Math.round(u.waves));
    const interval = u.duration / n;
    const pool: [string, number][] = [];
    for (const w of base.waves) {
      for (const [id, wt] of w.composition.pool ?? []) pool.push([id, wt]);
      for (const [id, c] of w.composition.members ?? []) pool.push([id, c]);
    }
    if (pool.length === 0) pool.push(['stinger', 3], ['sentinel', 2], ['hound', 1]);
    return {
      ...base,
      id: `${base.id}-uplink`,
      name: `${base.name}・上傳防守`,
      budget: Math.max(4, Math.round(base.budget * u.budgetMult)),
      waves: Array.from({ length: n }, (_, i) => ({
        composition: { pool: pool.map((p) => [...p] as [string, number]) },
        trigger: i === 0 ? ('start' as const) : ('timer' as const),
        value: i === 0 ? u.firstDelay : interval,
        spawnPoints: [],
        method: i % 2 === 0 ? ('warp' as const) : ('pod' as const),
        share: 1 / n,
        elites: i === n - 1 ? Math.round(u.lastWaveElites) : 0,
      })),
    };
  };

  const world: MissionWorld = {
    player: () => (o.player.enabled ? { pos: o.player.position, alive: o.alive() } : null),
    startEncounter: (room, kind) => {
      const lvl = o.level();
      const run = flow.run;
      const enc = lvl?.encounterOf(room);
      if (!lvl || !run || !enc) return false;
      // 房間遭遇戰不打斷其他來源的遭遇戰（調參面板「任務生成器」開始的）；上傳防守會取代它。
      if (o.encounters.active) {
        if (kind === 'room') return false;
        o.encounters.stop();
      }
      const def = surge(kind === 'uplink' ? uplinkDef(enc.def) : enc.def, run.selection);
      encounterRoom = room;
      const ok = o.encounters.start(def, run.selection.difficulty, (enc.seed ^ (kind === 'uplink' ? 0x0f1f2f3f : 0)) >>> 0) !== null;
      if (!ok) encounterRoom = null;
      return ok;
    },
    stopEncounter: () => {
      if (o.encounters.active) o.encounters.stop();
      encounterRoom = null;
    },
    spawnTarget: (pos) => {
      const run = flow.run;
      const a = cfg.assassinate;
      const def = enemyDefById(a.enemy) ?? enemyDefById('bulwark');
      if (!run || !def) return null;
      const e = o.enemies.spawn(def, { x: pos[0], y: pos[1], z: pos[2] }, { difficulty: run.selection.difficulty, elite: [...a.affixes], healthMult: a.healthMult, sizeScale: a.sizeScale, tag: 'mission:target' });
      targetSpawnedId = e?.id ?? null;
      return targetSpawnedId;
    },
    removeEnemy: (id) => {
      const e = o.enemies.get(id);
      if (e) o.enemies.remove(e);
    },
    setCarry: (n) => {
      const c = cfg.cores;
      if (n <= 0) o.stats.removeSource('mission:cores');
      else
        o.stats.setSource('mission:cores', 'buff', [
          { stat: 'moveSpeed', mul: Math.max(c.minSpeed, Math.pow(c.speedPerCore, n)) },
          { stat: 'jetThrust', mul: Math.pow(c.jetPerCore, n) },
        ]);
    },
    setGate: () => undefined,
    startBoss: (difficulty) => {
      const layer = flow.run ? o.endgame.layerOf(flow.run) : null;
      const frenzy = flow.run?.selection.modifiers.includes('frenzy') ? cfg.modifiers.frenzy.damageMult : 1;
      const ok = o.boss.start(difficulty, { health: layer?.bossHealth ?? 1, damage: (layer?.damage ?? 1) * frenzy });
      if (ok) o.message(t('mission.msg.bossWake', { boss: t(`mission.boss.${o.level()?.mission.biome ?? DEFAULT_BIOME}` as StringKey) }), { key: 'mission', tone: 'warn', duration: 2.5 });
      return ok;
    },
    stopBoss: () => o.boss.stop(),
    onArenaFloor: (p) => {
      const g = arenaGeometry();
      if (!g) return false;
      return p.x >= g.floorMin[0] && p.x <= g.floorMax[0] && p.z >= g.floorMin[1] && p.z <= g.floorMax[1] && Math.abs(p.y - g.floorY) < 1.5;
    },
    uplinkReward: (room) => {
      const lvl = o.level();
      const enc = lvl?.encounterOf(room);
      const up = flow.run?.plan.uplink;
      if (enc && up && flow.run) o.dropReward(enc.def, { x: up.pos[0], y: up.pos[1] + 1, z: up.pos[2] }, flow.run.selection.difficulty);
    },
    message: (key, params, tone) => {
      const warn = key === 'mission.msg.extract' && o.unclaimedGear();
      o.message(t(key, params) + (warn ? t('mission.msg.unclaimedGear') : ''), { key: 'mission', tone, duration: warn ? 6 : 3.5 });
    },
  };

  const flow = new MissionFlow({
    world,
    config: cfg,
    onKill: (run, id) => o.xp?.kill(run, id),
    onStage: (run, stage) => o.xp?.stage(run, stage),
    rewardScale: (run) => o.endgame.layerOf(run)?.reward ?? 1,
    onResult: (run, data) => {
      markActive(false);
      lastDebrief.data = data;
      // M5-03：解鎖下一級難度；深潛的晶幣先放進獎金池（撤離才發放），一次下潛只算一次任務返回。
      const dive = o.endgame.settle(run, data);
      if (data.result === 'success' && !dive) {
        if (data.reward.credits > 0) o.addCredits(data.reward.credits);
      }
      progress.record(dive ? { ...data, reward: { ...data.reward, credits: 0 } } : data, retrying && !dive);
      o.xp?.settle(run, data);
      if (data.result === 'failed' || (data.result === 'success' && !dive)) o.completeMission();
      if (dive && data.result !== 'success') progress.finishSeed(o.endgame.delve.rootSeed);
      // 先標記再寫入：深潛的一層沒有其他存檔觸發，最深層數與解鎖也要當下存檔。
      o.save.request('mission');
      void o.save.flush('mission');
      console.info(`[shardwake] 任務 ${run.mission.seedText} ${data.result}：${data.stats.time.toFixed(1)} s、擊毀 ${data.stats.kills}、經驗 ${data.reward.xp}、晶幣 ${data.reward.credits}`);
    },
    onDebrief: () => {
      if (!quiet) o.showDebrief();
    },
  });

  const arenaGeometry = (): MissionArenaGeometry | null => o.level()?.mission.arena?.geometry ?? null;

  const visuals = new MissionVisuals({
    scene: o.scene,
    physics: o.physics,
    interaction: o.interaction,
    gateMaterial: o.gateMaterial,
    ...(o.uvTileMeters ? { uvTileMeters: o.uvTileMeters } : {}),
    targetTop: (out) => {
      const id = flow.run?.targetId;
      const e = id ? o.enemies.get(id) : undefined;
      if (!e) return false;
      out.x = e.position.x;
      out.y = e.position.y + e.def.movement.height * e.sizeScale + 0.9;
      out.z = e.position.z;
      return true;
    },
    flow,
    config: cfg,
    prompts: {
      uplink: () => t('mission.prompt.uplink'),
      uplinkRunning: () => t('mission.prompt.uplinkRunning'),
      core: () => t('mission.prompt.core'),
    },
  });

  // ── 修飾詞 ──
  const applyModifiers = (run: MissionRun | null): void => {
    const mods = run?.selection.modifiers ?? [];
    const m = cfg.modifiers;
    o.player.gravityScale = mods.includes('lowGravity') ? m.lowGravity.gravityScale : 1;
    o.enemies.globalMods = mods.includes('shieldBoost')
      ? [
          { stat: 'shield', mul: m.shieldBoost.shieldMult },
          { stat: 'armor', mul: m.shieldBoost.armorMult },
        ]
      : [];
    if (!run) return;
    // M5-03：深潛的層數倍率與深潛修飾詞。
    const layer = o.endgame.layerOf(run);
    if (layer) o.enemies.globalMods.push({ stat: 'health', mul: layer.health }, { stat: 'damage', mul: layer.damage });
    if (mods.includes('frenzy')) o.enemies.globalMods.push({ stat: 'damage', mul: m.frenzy.damageMult }, { stat: 'speed', mul: m.frenzy.speedMult });
    if (mods.includes('attrition')) run.respawnsLeft = Math.max(Math.min(1, run.respawnsLeft), run.respawnsLeft - Math.round(m.attrition.respawns));
  };

  // ── 關卡載入與卸載 ──
  const onLevelLoaded = (): void => {
    const lvl = o.level();
    // 深潛的下一層載入失敗、SceneFlow 退回原本的關卡：這一層沒有開始，已完成的層照撤離發放。
    if (flow.state === 'deploy' && flow.pending && flow.pending.seed !== lvl?.mission.seed && o.endgame.delve.isLayer(flow.pending.seed) && o.endgame.delve.revert()) extractDelve();
    o.endgame.levelLoaded(lvl?.mission.seed ?? null);
    if (!lvl) {
      if (flow.state === 'deploy') flow.cancelDeploy();
      return;
    }
    const pending = flow.pending;
    const sel: MissionSelection =
      pending && pending.seed === lvl.mission.seed
        ? cloneSelection(pending.selection)
        : { ...cloneSelection(progress.selection), biome: lvl.mission.biome, difficulty: lvl.mission.difficulty };
    try {
      const plan = planMission(lvl.mission, sel.objective, cfg);
      const run = flow.arrive(lvl.mission, plan, sel);
      applyModifiers(run);
      visuals.build(lvl.mission.layout.bossDoor.world);
    } catch (err) {
      // 這個種子放不下所選的目標：改用殲滅（每張圖都有戰鬥區），仍不行就只打 Boss。
      console.warn('[shardwake] 任務目標擺放失敗，改用備用目標', err);
      const fallback: ObjectiveKind = err instanceof MissionPlanError && sel.objective !== 'exterminate' ? 'exterminate' : 'boss';
      const run = flow.arrive(lvl.mission, planMission(lvl.mission, fallback, cfg), { ...sel, objective: fallback });
      applyModifiers(run);
      visuals.build(lvl.mission.layout.bossDoor.world);
    }
    markActive(true);
  };
  o.bus.on('level:loaded', onLevelLoaded);
  o.bus.on('level:unloaded', () => {
    visuals.clear();
    encounterRoom = null;
    targetSpawnedId = null;
    if (flow.state !== 'deploy') flow.end();
    applyModifiers(null);
  });

  // ── 事件 ──
  o.bus.on('encounter:end', (e) => {
    if (encounterRoom === null) return;
    encounterRoom = null;
    flow.encounterEnded(e.result);
  });
  o.bus.on('enemy:killed', (e) => flow.enemyKilled(e.id, e.byPlayer));
  o.bus.on('enemy:removed', (e) => {
    if (e.id === targetSpawnedId) targetSpawnedId = null;
    flow.enemyRemoved(e.id);
  });
  o.bus.on('boss:end', (e) => flow.bossEnded(e.result, e.time));
  o.bus.on('player:died', () => flow.playerDied());
  o.bus.on('combat:hit', (e) => flow.hit(e.hits, e.crits));
  o.bus.on('loot:pickup', (e) => flow.pickup({ kind: e.kind, name: e.name, rarity: e.rarity, amount: e.amount }));

  // ── HUD ──
  const hudOpts = {
    flow,
    difficultyName: tierName,
    runLabel: () => (flow.run ? o.endgame.runLabel(flow.run) : ''),
    view: () => (o.player.enabled ? { x: o.player.position.x, y: o.player.position.y, z: o.player.position.z, yaw: o.viewYaw() } : null),
  };
  o.hud.add(new MissionObjectiveWidget(hudOpts));
  o.hud.add(new MissionCompassWidget(hudOpts));
  // 進入房間的提示（M7-09）：房名與守序者的字形。
  const roomTitle = o.hud.add(new RoomTitleWidget({
    room: () => (flow.inProgress && o.player.enabled ? (o.level()?.roomAt(o.player.position)?.index ?? null) : null),
    title: (index) => {
      const { biome, layout } = o.level()!.mission;
      const { moduleId } = layout.rooms[index]!;
      return { moduleId, name: biomeLibrary(biome).byId.get(moduleId)?.module.name ?? '', warden: ruinTheme(biome).warden };
    },
  }));
  o.bus.on('level:loaded', () => roomTitle.reset());

  // ── 目標導引：沒往目標前進時，地上一條淡線（只有外觀）──
  const markers: CompassMarker[] = [];
  const goal: Vec3Like = { x: 0, y: 0, z: 0 };
  const guide = new ObjectiveGuide({
    goal: (from) => {
      let near = Infinity;
      for (const mk of flow.markers(markers)) {
        const d = Math.hypot(mk.pos[0] - from.x, mk.pos[1] - from.y, mk.pos[2] - from.z);
        if (d >= near) continue;
        near = d;
        goal.x = mk.pos[0];
        goal.y = mk.pos[1];
        goal.z = mk.pos[2];
      }
      return near < Infinity ? goal : null;
    },
    findPath: (a, b, out) => o.enemies.nav.findPath(a, b, out),
    enemyNear: (at, range) => o.enemies.enemies.some((e) => e.alive && Math.hypot(e.position.x - at.x, e.position.z - at.z) < range),
    show: (points, n) => visuals.showGuide(points, n),
  });
  o.panel.bindConfig('任務流程/目標導引', guide.config, GUIDE_PANEL, { expanded: false });

  // ── 調參面板「任務流程」──
  o.panel.bindConfig('任務流程', cfg, MISSION_FLOW_PANEL, { expanded: false });
  o.panel.bindConfig('任務流程/上傳防守', cfg.uplink, UPLINK_PANEL, { expanded: false });
  o.panel.bindConfig('任務流程/外觀', visuals.visual, MISSION_VISUAL_PANEL, { expanded: false });
  o.panel.bindConfig('任務流程/回收晶核', cfg.cores, CORES_PANEL, { expanded: false });
  o.panel.bindConfig('任務流程/刺殺精英', cfg.assassinate, ASSASSINATE_PANEL, { expanded: false });
  const m = cfg.modifiers;
  o.panel.bindConfig('任務流程/修飾詞/低重力', m.lowGravity, { rewardBonus: { label: '獎勵加成', min: 0, max: 2, step: 0.05 }, gravityScale: { label: '重力倍率', min: 0.2, max: 1, step: 0.05 } }, { expanded: false });
  o.panel.bindConfig('任務流程/修飾詞/精英潮', m.eliteSurge, { rewardBonus: { label: '獎勵加成', min: 0, max: 2, step: 0.05 }, lastWaveElites: { label: '最後一波精英', min: 0, max: 5, step: 1 }, otherWaveElites: { label: '其他波精英', min: 0, max: 5, step: 1 } }, { expanded: false });
  o.panel.bindConfig('任務流程/修飾詞/護盾強化', m.shieldBoost, { rewardBonus: { label: '獎勵加成', min: 0, max: 2, step: 0.05 }, shieldMult: { label: '護盾倍率', min: 1, max: 5, step: 0.05 }, armorMult: { label: '裝甲倍率', min: 1, max: 5, step: 0.05 } }, { expanded: false });
  o.panel.bindConfig('任務流程/修飾詞/限時', m.timeLimit, { rewardBonus: { label: '獎勵加成', min: 0, max: 2, step: 0.05 }, seconds: { label: '時間 s', min: 60, max: 3600, step: 30 } }, { expanded: false });
  o.panel.bindConfig('任務流程/獎勵', cfg.rewards, REWARD_PANEL, { expanded: false });
  o.panel.bindConfig('任務流程/獎勵/目標倍率', cfg.rewards.objective, OBJECTIVE_REWARD_PANEL, { expanded: false });
  o.panel.bindButtons('任務流程', [
    { title: '完成主要目標', onClick: () => void handles.debugCompletePrimary() },
    { title: '直接撤離（完成任務）', onClick: () => void handles.debugExtract() },
    { title: '放棄任務', onClick: () => void handles.abandon() },
  ]);

  /** 出發：記下選擇、存檔、前往任務地圖。 */
  const launch = (seed: number, sel: MissionSelection): void => {
    flow.deploy(seed, sel);
    biomeLibrary(nextBiome(sel.biome)); // 先建好下一區的模組庫（60–170 ms，只有第一次），結算時挑種子才不會頓一下
    void o.save.flush('mission');
    o.travel(`mission:${seedKey(seed)}`, { force: true });
  };
  /** 深潛撤離（只在完成一層之後）：發放獎金池，算一次任務返回。 */
  const extractDelve = (): boolean => {
    const root = o.endgame.delve.rootSeed;
    const bank = o.endgame.extractDelve();
    if (!bank) return false;
    progress.finishSeed(root);
    o.addCredits(bank.credits);
    progress.addCredits(bank.credits);
    o.completeMission();
    o.save.request('delve');
    void o.save.flush('delve');
    return true;
  };

  const handles: MissionHandles & GameSystem = {
    name: 'missionFlow',
    order: SystemOrder.world + 5,
    flow,
    progress,
    visuals,
    guide,
    config: cfg,
    fixedUpdate: (dt) => {
      flow.step(dt);
    },
    update: (dt) => {
      const playing = o.game.mode === 'playing';
      visuals.update(playing ? dt : 0);
      if (playing) guide.update(dt, o.player.position, flow.inProgress && o.player.enabled && o.alive() && (o.guideOn?.() ?? false));
      if (progress.version !== lastProgressVersion) {
        lastProgressVersion = progress.version;
        o.save.request('missions');
      }
      o.endgame.update();
    },
    depart: (seed, sel) => {
      progress.setSeed(seed);
      progress.setSelection(sel);
      o.endgame.reset();
      launch(seed, sel);
    },
    departDelve: (seed, difficulty) => {
      const layer = o.endgame.startDelve(seed, difficulty);
      if (!layer) return false;
      progress.setSeed(seed);
      launch(layer.seed, layer.selection);
      return true;
    },
    continueDelve: () => {
      const layer = o.endgame.delve.next();
      if (!layer) return false;
      launch(layer.seed, layer.selection);
      return true;
    },
    departWeekly: () => {
      const w = o.endgame.startWeekly();
      if (!w) return false;
      launch(w.seed, w.selection);
      return true;
    },
    restart: () => {
      // 已經出發、正在載入：再按一次（連點、載入畫面底下的選單）不得改掉這一趟的種子與選擇。
      if (flow.state === 'deploy') return false;
      const run = flow.run;
      const lvl = o.level();
      if (!lvl) return false;
      const sel = run ? cloneSelection(run.selection) : cloneSelection(progress.selection);
      extractDelve();
      if (run && flow.inProgress) {
        // 重新開始 = 放棄這一次（不顯示結算）。
        quiet = retrying = true;
        try {
          flow.abandon();
        } finally {
          quiet = retrying = false;
        }
      }
      const again = o.endgame.restartDelve();
      if (again) {
        launch(again.seed, again.selection);
        return true;
      }
      flow.deploy(lvl.mission.seed, sel);
      o.travel(`mission:${seedKey(lvl.mission.seed)}`, { force: true });
      return true;
    },
    toHub: () => {
      if (flow.state === 'deploy') return;
      extractDelve();
      flow.end();
      o.travel('hub');
    },
    abandon: () => flow.abandon(),
    abandonQuietly: () => {
      if (flow.state === 'deploy') return false;
      if (!flow.inProgress) {
        extractDelve();
        flow.end();
        return false;
      }
      quiet = true;
      flow.abandon();
      quiet = false;
      flow.end();
      return true;
    },
    difficultyFor: (seed) => {
      const p = flow.pending;
      return p && p.seed === seed >>> 0 ? p.selection.difficulty : MISSION_DEBUG.difficulty;
    },
    biomeFor: (seed) => {
      const p = flow.pending;
      return p && p.seed === seed >>> 0 ? p.selection.biome : MISSION_DEBUG.biome;
    },
    encounterArea: () => {
      const lvl = o.level();
      if (!lvl) return undefined;
      if (encounterRoom === null) return undefined;
      return lvl.encounterOf(encounterRoom)?.area ?? null;
    },
    respawnPoint: () => {
      const cp = flow.respawnPoint();
      return cp ? { pos: cp.pos, yaw: cp.yaw } : null;
    },
    fallRespawnPoint: (p) => flow.fallRespawnPoint(p),
    arena: arenaGeometry,
    estimate: (sel) => {
      // 只排版面和內容，與實際出發使用同一種子，不建立渲染、物理或推進種子序列。
      let kills = DEFAULT_EXPECTED_KILLS;
      try {
        const lib = biomeLibrary(sel.biome);
        const layout = layoutMission(progress.seed, lib, MISSION_GEN_CONFIG);
        kills = expectedKills(fillContent(layout, lib, MISSION_GEN_CONFIG).totalBudget);
      } catch { /* 無法預覽的種子沿用一般任務估計 */ }
      return estimateReward(sel, kills, cfg);
    },
    debugCompletePrimary: () => {
      const run = flow.run;
      if (!run || !flow.inProgress || run.stageKind !== 'primary') return false;
      for (const r of run.plan.combatRooms) run.cleared.add(r);
      run.uplinkState = 'done';
      run.uplinkProgress = cfg.uplink.duration;
      for (const c of run.cores) c.state = 'deposited';
      run.targetKilled = true;
      world.setCarry(0);
      return true;
    },
    debugExtract: () => {
      const run = flow.run;
      if (!run || !flow.inProgress) return false;
      if (run.stageKind === 'primary') handles.debugCompletePrimary();
      // 下一步 flow.step 會推進到 Boss；直接標成擊敗並推進到撤離。
      flow.step(0);
      if (run.stageKind === 'boss') {
        if (run.bossActive) o.boss.stop();
        run.stats.bossDefeated = true;
        flow.bossEnded('victory', 0);
      }
      run.extractProgress = cfg.extractHold;
      flow.step(0);
      return true;
    },
    difficultyName: tierName,
    debrief: () => lastDebrief.data,
  };
  // 啟動時已經在任務地圖（#mission=<種子>）：直接開始任務。
  if (o.level()) onLevelLoaded();
  return handles;
}
