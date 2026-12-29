// 進入點：建立核心執行框架（M1-02）、輸入系統（M1-03）、物理與灰盒訓練場（M1-04）、玩家控制器（M1-05；M1-06 跑牆與攀爬；
// M1-07 二段跳、噴射、Dash、抓鉤與繩索視覺）、鏡頭手感（M1-08：CameraRig、速度線）、
// 視覺風格與後處理（M1-09：材質庫、程序貼圖、燈光與陰影、天空與霧、全息看板、PostFX、畫質預設、著色器預熱；
// M2-00：明亮的未來風格、LookController 色調檔與亮度定標監看、畫面亮度設定）、
// 武器核心邏輯（M1-10：WeaponManager、Ballistics、5 把原型武器；開火震動與爆炸色差接到 CameraRig／PostFX）、
// 武器表現（M1-11：Viewmodel 場景與第二個 RenderPass、程序槍模、槍口閃光、曳光、命中火花、彈孔、電漿球與爆炸、準星、狙擊鏡遮罩）、
// 靶標與戰鬥回饋（M1-12：PlayerHealth、TargetManager（假人、移動靶、訓練無人機、DPS 計看板）、命中標記、傷害數字、受擊畫面回饋）、
// 程序合成音效（M1-13：AudioEngine（玩家第一次操作才建立 AudioContext）、AudioEventBinder（事件 → 音效）、載入時預渲染）、
// HUD、選單與設定（M1-14：ui/Hud 與 ui/hud/ 的元件、ui/menu/ 的標題／暫停／設定／按鍵配置／操作說明、i18n 字串表）、
// 調校工具（M1-15：tools/ 的預設組合、輸入錄製與確定性重播、鬼影、跑酷計時賽、#demo 示範，調參面板「工具」）、
// 本機存檔（M2-04：save/ 的 SaveSystem 與 setupSave，設定頁「存檔」）、
// 背包與物品介面（M2-05：inventory/ 的 Inventory 模型、ui/inventory/ 的背包畫面；Tab 開啟時以暫停原因 'inventory' 暫停）、
// 錨點站（M4-02：world/levels/Hub.ts、hub/ 的倉庫與軍需官、場景切換 SceneFlow 與載入畫面；預設從錨點站開始，#training 直接進訓練場）。
// renderer.setAnimationLoop 每畫面呼叫 Game.frame()：beginFrame（滑鼠視角）→ 固定步長模擬 → update → render（PostFX）。
// 滑鼠鎖定流程見 input/LockFlow.ts：選單的「開始／繼續」按鈕與點擊背景在點擊事件中請求鎖定。
// 鏡頭由 CameraRig 放在玩家插值後的眼睛位置並疊加鏡頭效果（M1-08）；自由飛行相機保留為除錯用的穿牆飛行。
import { setupTips } from '@/onboarding/setup';
import * as THREE from 'three';
import { AUDIO_CONFIG } from '@/audio/AudioConfig';
import { buildStressScenario, renderStress } from '@/audio/audioDiagnostics';
import { AudioEngine } from '@/audio/AudioEngine';
import { AudioEventBinder } from '@/audio/AudioEvents';
import { bindAudioPanel } from '@/audio/AudioPanel';
import { MUSIC_CONFIG } from '@/audio/music/MusicConfig';
import { renderMusic } from '@/audio/music/musicDiagnostics';
import { bindMusicPanel } from '@/audio/music/MusicPanel';
import { MusicSystem } from '@/audio/music/MusicSystem';
import { bindCameraPanel } from '@/camera/CameraPanel';
import { CameraRig } from '@/camera/CameraRig';
import { FREE_CAMERA_CONFIG, FreeCamera } from '@/camera/FreeCamera';
import { setupBenchmark, type BenchmarkHandles } from '@/benchmark/setup';
import { LOOP_CONFIG, VIEWPORT_CONFIG } from '@/core/config';
import { DynamicResolution, targetFrameMs } from '@/core/dynamicResolution';
import { EventBus } from '@/core/EventBus';
import type { GameEvents, GameMode } from '@/core/events';
import { Game, SystemOrder, type GameSystem } from '@/core/Game';
import { Lifecycle } from '@/core/Lifecycle';
import { QUALITY_SETTING_KEYS, SETTINGS_SCHEMA, SettingsStore, type QualityPreset, type Settings, type SettingsKey } from '@/core/Settings';
import { GameStorage, sessionBackend } from '@/core/Storage';
import { Viewport } from '@/core/Viewport';
import { DebugPanel, hasHashFlag, type ConfigSchema, type ParamSpec } from '@/debug/DebugPanel';
import { StatsOverlay } from '@/debug/Stats';
import { ACTION_BIT, actionsInMask } from '@/input/Actions';
import { Bindings } from '@/input/Bindings';
import { INPUT_CONFIG } from '@/input/config';
import { InputSystem } from '@/input/Input';
import { LockFlow } from '@/input/LockFlow';
import { cmPer360 } from '@/input/Mouse';
import { PointerLock } from '@/input/PointerLock';
import { liquidSheets, type LiquidSheet } from '@/fx/liquidSheets';
import { GrappleRope } from '@/fx/GrappleRope';
import { LookController } from '@/fx/Look';
import { PostFX } from '@/fx/PostFX';
import { SpeedLines } from '@/fx/SpeedLines';
import { bindVisualPanel } from '@/fx/VisualPanel';
import { bindDistortionSources } from '@/fx/distortionSources';
import { RenderFx } from '@/fx/RenderFx';
import { SLOW_LOOK } from '@/fx/slowLook';
import { TrainingLessons } from '@/tools/TrainingLessons';
import { VFX_RECIPES } from '@/fx/recipes';
import { DESCEND_HEIGHT } from '@/fx/recipes/wardens';
import { defaultJobs } from '@/world/Textures';
import { legacyLayers } from '@/fx/vfx/layers/legacy';
import { bindVfxPanel } from '@/fx/vfx/VfxPanel';
import { VfxPass } from '@/fx/vfx/VfxPass';
import { VfxSystem } from '@/fx/vfx/VfxSystem';
import { instancedMeshes, registerWarmup, revealForWarmup, runWarmup, type WarmupReport } from '@/fx/Warmup';
import { STONE_CHIP, WeaponFx } from '@/fx/WeaponFx';
import { roleHex } from '@/fx/language/VisualLanguage';
import { PHYSICS_CONFIG } from '@/physics/config';
import { Physics, PhysicsSystem } from '@/physics/Physics';
import { MovementDebug } from '@/player/MovementDebug';
import { bindMovementPanel } from '@/player/MovementPanel';
import { PlayerController } from '@/player/PlayerController';
import { bindCombatPanel } from '@/combat/CombatPanel';
import { makeHitbox, registerHitbox } from '@/combat/Damage';
import { HitConfirmSystem } from '@/combat/HitConfirm';
import { PLAYER_HEALTH_CONFIG, PlayerHealth } from '@/combat/PlayerHealth';
import { setupGear } from '@/gear/GearSetup';
import { setupSupport, type SupportHandles } from '@/overdrive/setup';
import { createPlayerStats } from '@/stats/PlayerStats';
import { MOVEMENT_CONFIG } from '@/player/MovementConfig';
import { TargetManager, type TargetPlayerInfo } from '@/combat/targets/TargetManager';
import { Ballistics } from '@/weapons/Ballistics';
import { StatusEffects } from '@/combat/StatusEffects';
import { CombatFx } from '@/fx/CombatFx';
import { MOVEMENT_FX_PANEL, MovementFx } from '@/fx/MovementFx';
import { AfflictionTint, BIOME_ACCRETION } from '@/weapons/afflictionTint';
import { bindElementPanel } from '@/combat/ElementPanel';
import { WeaponManager } from '@/weapons/WeaponManager';
import { AmmoPools } from '@/weapons/AmmoPools';
import { TRAINING_LOOT_CONFIG, setupLoot } from '@/loot/LootSetup';
import { RARITIES, type RarityId } from '@/loot/tables/rarity';
import { ruinTheme } from '@/world/ruins/themes';
import { LOOT_SPAWNER_CONFIG } from '@/loot/LootSpawner';
import { SaveSystem } from '@/save/SaveSystem';
import { saveNotice, setupSave } from '@/save/SaveBinding';
import { bindWeaponPanel } from '@/weapons/WeaponPanel';
import { ALL_ARCHETYPES } from '@/weapons/archetypes';
import { warmupWeaponModels } from '@/loot/warmup';
import { bindLootPanel } from '@/loot/LootPanel';
import { generate, toWeaponDef } from '@/loot/WeaponGenerator';
import { Viewmodel } from '@/weapons/Viewmodel';
import { bindPresentationPanel } from '@/weapons/ViewmodelPanel';
import { Crosshair, crosshairStyleFor, effectiveSpreadDeg, type CrosshairInput } from '@/ui/Crosshair';
import { DamageNumbers } from '@/ui/DamageNumbers';
import { DamageOverlay } from '@/ui/DamageOverlay';
import { ThreatIndicators } from '@/ui/ThreatIndicators';
import { warmupHudEffects } from '@/ui/hudWarmup';
import { FEEDBACK_CONFIG } from '@/ui/FeedbackConfig';
import { damageIndicatorAngle, hitTrauma } from '@/ui/feedbackMath';
import { HitMarker } from '@/ui/HitMarker';
import { ScopeOverlay } from '@/ui/ScopeOverlay';
import { FullscreenControl } from '@/ui/fullscreen';
import { Hud } from '@/ui/Hud';
import { HUD_ABILITY_PANEL, HUD_CONFIG, HUD_LAYOUT_PANEL, HUD_MESSAGE_PANEL, HUD_VITALS_PANEL, HUD_WEAPON_PANEL } from '@/ui/HudConfig';
import { menuScale } from '@/ui/hudMath';
import { AbilitiesWidget } from '@/ui/hud/AbilitiesWidget';
import { GrappleHintWidget, MessagesWidget, TextWidget, TimerWidget } from '@/ui/hud/InfoWidgets';
import { VitalsWidget } from '@/ui/hud/VitalsWidget';
import { WeaponWidget } from '@/ui/hud/WeaponWidget';
import { BenchmarkScreen, benchmarkRow, type BenchmarkView } from '@/ui/menu/BenchmarkScreen';
import { ControlsScreen } from '@/ui/menu/ControlsScreen';
import { Menu } from '@/ui/menu/Menu';
import { menuStatus, type MenuStatusState } from '@/ui/menu/menuStatus';
import { HelpScreen, PauseScreen, SCREEN, TitleScreen, type MenuActions } from '@/ui/menu/screens';
import { SettingsScreen } from '@/ui/menu/SettingsScreen';
import { SavePage } from '@/ui/menu/SavePage';
import { InventoryScreen } from '@/ui/inventory/InventoryScreen';
import { BACKPACK_CONFIG } from '@/loot/Backpack';
import { INVENTORY_CONFIG } from '@/inventory/InventoryConfig';
import { t, type StringKey } from '@/i18n';
import { setupTuningTools } from '@/tools/TuningTools';
import { COVER_CONFIG, COVER_PANEL, CoverMode, coverView } from '@/tools/cover';
import { classifyError, FatalError, FrameGuard, probeWebGL2, runStage } from '@/core/errors';
import { resolveQualityPreset } from '@/core/quality';
import { BootScreen, ErrorScreen } from '@/ui/ErrorScreen';
import demoClip from '@/debug/demo-clip.json';
import { version as GAME_VERSION } from '../package.json';
import { DataLevel, LevelManager } from '@/world/Level';
import { Atmosphere } from '@/world/Atmosphere';
import { SceneLighting } from '@/world/Lighting';
import { ENVIRONMENT_CONFIG, MaterialLibrary, setupEnvironment } from '@/world/Materials';
import { Sky } from '@/world/Sky';
import { LevelDebug } from '@/world/LevelDebug';
import { AI_TEST_AREA, ENCOUNTER_TERMINALS, TRAINING_ENCOUNTER_AREA, TRAINING_GROUND_ID, TrainingGround } from '@/world/levels/TrainingGround';
import { setupEncounters } from '@/encounters/setup';
import { setupBoss } from '@/boss/setup';
import { BOSS_ARENA } from '@/world/levels/BossArena';
import { ENCOUNTERS, encounterById } from '@/encounters/encounters';
import { applyWardenShader, setWardenTone } from '@/ai/warden/WardenShader';
import {
  AI_CONFIG,
  AiDebug,
  bindAiPanel,
  ENEMY_DETAIL,
  EnemyManager,
  EnemyVisuals,
  FlyGraph,
  NavWorld,
  ALL_ENEMY_DEFS,
  enemyDefById,
  BULWARK_SHIELD,
  ENEMY_ROSTER,
  ENEMY_SQUADS,
  spawnInArea,
  spawnSquad,
  squadDefs,
  STRESS_MIX,
  TEST_ENEMIES,
  validateEnemyDef,
  type AiSpawnArea,
} from '@/ai';
import { Rng } from '@/core/Rng';
import { HUB_ID, HUB_NAME, Hub } from '@/world/levels/Hub';
import { HUB_TARGET_LAYOUT, setupHub, type HubScreen } from '@/hub/setup';
import { SceneFlow, missionOfTarget, roomOfTarget, type TravelTarget } from '@/hub/SceneFlow';
import { MISSION_HASH_KEY, MISSION_GEN_CONFIG, formatSeed, generateMission, missionSeedOfLevel, parseSeed, seedKey } from '@/missions/generator';
import { MissionLevel } from '@/missions/MissionLevel';
import { MISSION_DEBUG, MissionPanel } from '@/missions/MissionPanel';
import { roomSpawnArea } from '@/world/rooms/RoomFormat';
import { RoomLevel } from '@/world/rooms/RoomLevel';
import { RUIN_QUALITY, setRuinQuality } from '@/world/ruins/RuinDecor';
import { BiomeSystem } from '@/world/rooms/BiomeSystem';
import { LandmarkLife } from '@/world/rooms/LandmarkLife';
import { bindVistaPanel } from '@/world/vista/VistaPanel';
import { PLAZA_CONFIG, PLAZA_LANDMARK } from '@/world/rooms/skyCity/plazaConfig';
import { SURFACE_SHARED } from '@/world/SurfaceShader';
import { biomeOf, isBiome } from '@/world/rooms/biomes';
import { ALL_ROOM_IDS, isBiomeRoom, roomParams } from '@/world/rooms/biomeRooms';
import { bindCoolantPanel } from '@/world/rooms/coolantCore/panel';
import { COOLANT_LOOK } from '@/world/looks/coolantLook';
import { COLD_AIR_PANEL, ColdAir } from '@/fx/ColdAir';
import { GARDEN_AIR_PANEL, GardenAir } from '@/fx/GardenAir';
import { HEAT_AIR_PANEL, HeatAir } from '@/fx/HeatAir';
import type { ForgeHazardSource } from '@/hazards/forgeMarkers';
import type { HazardSource } from '@/hazards/roomHazards';
import { setupHazards } from '@/hazards/setup';
import { setupForgeHazards } from '@/hazards/forgeSetup';
import { FORGE_LOOK } from '@/world/looks/forgeLook';
import { bindForgePanel } from '@/world/rooms/forgeWorks/panel';
import { setupGardenHazards } from '@/hazards/gardenSetup';
import { bindGardenPanel } from '@/world/rooms/domeGarden/panel';
import { GARDEN_LOOK } from '@/world/looks/gardenLook';
import { STATION_LOOKS, stationLook } from '@/world/looks/stationLook';
import { BIOME_LOOKS, EPIC_LOOKS, levelLook } from '@/world/looks/variants';
import { cullProps } from '@/world/PropBatch';
import { Vista } from '@/world/vista/Vista';
import { BIOME_BOSSES, bossForBiome } from '@/boss/bosses';
import { ROOM_HASH_KEY, ROOM_PREVIEW, RoomPanel, createRoomLevel, hashValue } from '@/world/rooms/RoomPanel';
import { SKY_CITY_PARAMS, SKY_CITY_ROOM_IDS } from '@/world/rooms/skyCity';
import { TRAINING_TARGET_LAYOUT } from '@/combat/targets/TargetConfig';
import { LoadingScreen } from '@/ui/hub/LoadingScreen';
import { TerminalScreen } from '@/ui/hub/TerminalScreen';
import { AbandonScreen, DebriefScreen } from '@/ui/mission/DebriefScreen';
import { setupMissionFlow, type MissionHandles } from '@/missions/flow/setup';
import { ENEMY_DIFFICULTY } from '@/ai/difficulty';
import { StashScreen } from '@/ui/stash/StashScreen';
import { VendorScreen } from '@/ui/vendor/VendorScreen';
import { setupProgression } from '@/progression/setup';
import { delveLayer } from '@/endgame/Delve';
import { setupEndgame, type Endgame } from '@/endgame/setup';
import { setupWorkshop } from '@/crafting/setup';
import { setupPlatform } from '@/platform/setup';
import { WorkshopScreen } from '@/ui/workshop/WorkshopScreen';
import { weaponModsFrom } from '@/progression/SkillSystem';
import { SkillScreen } from '@/ui/skills/SkillScreen';
import type { Damageable } from '@/combat/Damage';
import { InputDeviceTracker } from '@/input/Gamepad';
import { setupAccessibility } from '@/ui/a11y/setup';
import './style.css';
import './ui/hud.css';
import './ui/menu.css';
import './ui/menu/benchmark.css';
import './ui/inventory/inventory.css';
import './ui/skills/skills.css';
import './ui/hub/hub.css';
import './ui/a11y/a11y.css';
import './ui/workshop/workshop.css';
import './ui/platform/platform.css';

interface BootUi {
  app: HTMLElement;
  bootScreen: BootScreen;
  errorScreen: ErrorScreen;
}

/** 導航（M3-01，recast-navigation WASM）：失敗時不中止遊戲，只是不能生成地面敵人。 */
async function initNav(): Promise<void> {
  const t0 = performance.now();
  try {
    await NavWorld.init();
    console.info(`[shardwake] recast-navigation 已初始化（${(performance.now() - t0).toFixed(0)} ms，不需要 SharedArrayBuffer）`);
  } catch (err) {
    console.warn('[shardwake] 導航初始化失敗：地面敵人停用', err);
  }
}

async function initPhysics(): Promise<void> {
  await Physics.init();
  console.info(
    `[shardwake] Rapier ${Physics.version} 已初始化；crossOriginIsolated=${String(
      globalThis.crossOriginIsolated ?? false,
    )}；SharedArrayBuffer ${typeof SharedArrayBuffer === 'undefined' ? '不可用' : '可用'}（不需要）`,
  );
}

/** 把設定欄位規格轉成調參面板規格。 */
function settingsPanelSchema(): ConfigSchema<Settings> {
  const out: Partial<Record<SettingsKey, ParamSpec>> = {};
  for (const key of Object.keys(SETTINGS_SCHEMA) as SettingsKey[]) {
    const spec = SETTINGS_SCHEMA[key];
    if (spec.type === 'number') out[key] = { label: spec.label, min: spec.min, max: spec.max, step: spec.step };
    else if (spec.type === 'boolean') out[key] = { label: spec.label };
    else {
      const options: Record<string, string> = {};
      spec.options.forEach((value, i) => {
        options[spec.optionLabels[i] ?? value] = value;
      });
      out[key] = { label: spec.label, options };
    }
  }
  return out;
}

const SLOT_ACTIONS = ['weapon1', 'weapon2', 'weapon3', 'weapon4', 'weapon5'] as const;

async function boot(ui: BootUi): Promise<void> {
  const { app, bootScreen, errorScreen } = ui;
  // #cover：封面模式（M1-16）——固定取景、隱藏 HUD 與選單、800 × 500 渲染，不鎖定滑鼠、不寫入玩家設定。
  const coverMode = hasHashFlag(location.hash, 'cover');
  // #vfx：特效展示台（M7-01 開發工具；動態載入）——空場逐一播放特效，不讀寫存檔與雲端進度，設定只留在記憶體。
  const vfx = hasHashFlag(location.hash, 'vfx') || hashValue(location.hash, 'vfx') !== null ? await import('@/tools/vfxStage') : null;
  // room:ruin-gallery：遺跡構件樣品間（M7-04 開發工具；動態載入，只有 #debug 或直接指定時）。
  const ruinGallery = hasHashFlag(location.hash, 'debug') || hashValue(location.hash, 'room') === 'ruin-gallery' ? await import('@/tools/ruinGallery') : null;
  const bus = new EventBus<GameEvents>();
  const storage = new GameStorage({
    ...(vfx ? { backend: () => sessionBackend() } : {}),
    onStatusChange: (persistent, reason) => bus.emit('storage:status', { persistent, reason }),
  });
  const settings = new SettingsStore(storage, bus);
  const game = new Game({ bus, loop: LOOP_CONFIG });

  // 反鋸齒改用後處理的 SMAA（M1-09）；色調映射（AgX）在 PostFX，renderer 本身不做。
  // WebGL 2 不可用時直接顯示錯誤畫面（M1-16）；建立 renderer 本身丟例外也歸類為 WebGL 錯誤。
  const webgl = probeWebGL2(() => document.createElement('canvas'));
  if (!webgl.ok) throw new FatalError('webgl', webgl.reason ?? 'WebGL 2 不可用', { stage: '建立 3D 繪圖' });
  const renderer = await runStage(
    '建立 3D 繪圖',
    'webgl',
    () => new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false }),
  );
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  app.appendChild(renderer.domElement);

  // FOV 由 CameraRig 每畫面依設定的水平 FOV 與畫面比例設定（M1-08）。
  // 遠裁切 900 m：場地對角線約 226 m，遠景巨構剪影在 380–520 m（M1-09）。
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 900);

  // 封面一律用高畫質的解析度，不受玩家設定影響。
  const bootQuality = coverMode ? resolveQualityPreset('high') : settings.qualityPreset;
  const viewport = new Viewport({
    container: app,
    renderer,
    bus,
    config: VIEWPORT_CONFIG,
    pixelRatioCap: bootQuality.pixelRatioCap,
    renderScale: bootQuality.renderScale,
  });
  viewport.addCamera(camera);

  const stats = new StatsOverlay({ container: app, visible: settings.get('showFps') });
  // ` 鍵改由輸入系統的 debugPanel 動作切換（可重新綁定）。
  const panel = new DebugPanel({ container: app, bus, getRenderInfo: () => renderer.info, listenKey: false });

  // ── 輸入（M1-03）───────────────────────────────────────
  const bindings = new Bindings({ storage, bus });
  let flow: LockFlow | null = null;
  const pointerLock = new PointerLock({
    target: renderer.domElement,
    bus,
    onChange: (locked, intentional) => {
      document.documentElement.dataset.swLocked = String(locked);
      if (!locked) input.handleUnlock();
      flow?.lockChanged(locked, intentional);
    },
    onError: (message) => {
      console.warn(`[shardwake] 滑鼠鎖定失敗：${message}`);
    },
  });
  const input = new InputSystem({
    bindings,
    getSettings: () => settings.value,
    isLocked: () => pointerLock.locked,
    isRaw: () => pointerLock.rawInput,
  });
  // 網址 #nolock：不鎖定滑鼠（開發用，例如在開發者工具中逐步除錯、自動化測試）。
  // 目前的輸入裝置（M5-07）：使用手把時不需要滑鼠鎖定。
  const inputDevice = new InputDeviceTracker();
  flow = new LockFlow({
    game,
    lock: pointerLock,
    bypass: () => inputDevice.device === 'pad',
    useLock: !hasHashFlag(location.hash, 'nolock') && !coverMode && !vfx,
  });
  const lockFlow = flow;
  // 暫停鍵：遊玩中暫停並解除鎖定；選單中為「返回上一層」（Esc 由選單自己在 capture 階段處理，這裡只會收到改綁的暫停鍵）。
  let menuBack = (): boolean => false;
  input.onAction('pause', () => {
    if (game.mode === 'playing') lockFlow.pauseRequested();
    else menuBack();
  });
  input.onAction('debugPanel', () => panel.toggle());
  bus.on('debug:panel', ({ open }) => lockFlow.debugPanelChanged(open));

  settings.onChange((s, changed) => {
    if (changed.includes('showFps')) stats.setVisible(s.showFps);
  });

  // ── 物理與關卡（M1-04）─────────────────────────────────
  bootScreen.stage(t('boot.stage.physics'));
  await runStage('物理引擎初始化', 'physics', initPhysics);
  await initNav();
  const physics = new Physics({ bus });
  const scene = new THREE.Scene();
  // ── 視覺（M1-09）：後處理、環境反射、燈光、天空與霧、材質庫 ─────────
  // 畫質：畫質預設套用玩家的渲染比例／陰影／Bloom 覆寫（M1-14）。
  const qualityPreset = (): QualityPreset => settings.qualityPreset;
  const postfx = new PostFX({ renderer, scene, camera, quality: qualityPreset() });
  postfx.aberrationEnabled = settings.get('chromaticAberration');
  // 畫面亮度（M2-00）：曝光補償 EV，乘在色調檔的曝光上。
  postfx.setExposureEv(settings.get('brightness'));
  postfx.setSize(viewport.width, viewport.height);
  viewport.onResize((size) => postfx.setSize(size.width, size.height));
  setupEnvironment(renderer, scene, ENVIRONMENT_CONFIG);
  const lighting = new SceneLighting({ scene, camera, quality: qualityPreset() });
  const sky = new Sky({ scene, camera, getPixelRatio: () => viewport.pixelRatio, getRenderHeight: () => viewport.height * viewport.pixelRatio, sun: lighting.config });
  const library = new MaterialLibrary({ maxAnisotropy: renderer.capabilities.getMaxAnisotropy() });
  // M4-01：程序貼圖的解析度、anisotropy 與細節層跟著畫質（封面一律高畫質）；生成在 Worker（不可用時主執行緒分批）。
  library.applyQuality(coverMode ? resolveQualityPreset('high') : qualityPreset());
  setRuinQuality(coverMode ? resolveQualityPreset('high') : qualityPreset());
  const levels = new LevelManager({ physics, scene, visuals: library, bus });
  const currentDataLevel = (): DataLevel | null => (levels.current instanceof DataLevel ? levels.current : null);
  // 大氣與渲染升級（M7-03）：高度霧、遠距陰影、雲影、近距遮蔽、光束、反射、扭曲、特效光源池、環境貼圖。
  const atmosphere = new Atmosphere({ camera, sun: lighting.config, openness: (p) => library.openness(p) });
  // 遠景（M7-08）：神像、天際線、碎晶與裂紋；和天空共用漸層的 uniform。
  const vista = new Vista({
    ...{ scene, camera, sky, lighting, atmosphere, bus },
    getLevel: () => currentDataLevel()?.data ?? null,
    getBloomThreshold: () => postfx.config.bloomThreshold,
    reduceMotion: () => settings.get('reduceMotion'),
  });
  vista.applyQuality(coverMode ? 'high' : settings.get('quality'));
  const renderFx = new RenderFx({
    ...{ renderer, scene, camera, postfx, lighting, sky, atmosphere, bus },
    openness: (p) => library.openness(p),
    getLevel: () => {
      const l = currentDataLevel();
      return l?.built ? { data: l.data, root: l.built.root } : null;
    },
    getBackdropCaster: () => vista.main,
  });
  renderFx.applyQuality(coverMode ? resolveQualityPreset('high') : qualityPreset());
  const feet = new THREE.Vector3();
  // 武器系統在玩家之後建立；玩家的開鏡減速讀它（M1-10）。
  let weaponsRef: WeaponManager | null = null;
  // 影響模擬的設定：錄影重播期間改用錄影記下的值（M1-15；目前只有自動衝刺），其餘時間是玩家設定。
  let simSettingsOverride: Settings | null = null;
  const simSettings = (): Readonly<Settings> => simSettingsOverride ?? settings.value;
  // 玩家數值（M2-06）：基礎 = MovementConfig 與 PlayerHealthConfig（調參面板改基礎值會自動失效快取），
  // 再疊上裝備模組（gear）、之後的技能（skill）與暫時效果（buff）。能力、護盾、移動速度與武器傷害都讀最終值。
  const playerStats = createPlayerStats({ movement: MOVEMENT_CONFIG, health: PLAYER_HEALTH_CONFIG });
  const player = new PlayerController({
    stats: playerStats,
    physics,
    bus,
    getFrame: () => input.frame,
    getSettings: simSettings,
    setView: (yaw, pitch) => input.view.set(yaw, pitch),
    checkRespawn: (p) => currentDataLevel()?.checkRespawn(p, (q) => missionHandles?.fallRespawnPoint(q) ?? null) ?? null,
    // 抓鉤脫鉤／落空後關掉「切換模式」的狀態；準星輔助用每畫面的視角。
    setToggle: (action, on) => input.builder.setToggle(action, on),
    getAim: () => aimView,
    getMoveSpeedScale: () => (weaponsRef?.moveSpeedScale ?? 1) * playerStats.get('moveSpeed'),
    isSprintBlocked: () => weaponsRef?.blocksSprint ?? false,
  });
  const aimView = {
    get yaw(): number {
      return input.view.viewYaw;
    },
    get pitch(): number {
      return input.view.viewPitch;
    },
  };
  const freeCam = new FreeCamera({
    getFrame: () => input.frame,
    object: camera,
    setView: (yaw, pitch) => input.view.set(yaw, pitch),
    checkRespawn: (eye) => {
      const lvl = currentDataLevel();
      return lvl ? lvl.checkRespawn(feet.set(eye.x, eye.y - freeCam.config.eyeHeight, eye.z)) : null;
    },
  });
  // 自由相機預設關閉（除錯飛行：調參面板「自由相機/啟用」）。
  freeCam.enabled = false;
  player.enabled = true;
  // 區域追蹤的對象：玩家腳底（飛行除錯時為自由相機的腳底）。
  const focusFeet = new THREE.Vector3();
  const getFocus = (): THREE.Vector3 =>
    freeCam.enabled
      ? focusFeet.set(freeCam.position.x, freeCam.position.y - freeCam.config.eyeHeight, freeCam.position.z)
      : focusFeet.copy(player.position);
  levels.setFocus(getFocus);
  // M4-02：預設從錨點站開始（玩家的基地，M4-05 任務流程的起點與終點）；#training 直接進訓練場（開發與自動化檢查），
  // #demo（示範錄影）與 #cover（封面取景）固定在訓練場。
  const bootTraining = coverMode || hasHashFlag(location.hash, 'demo') || hasHashFlag(location.hash, 'training');
  // M4-03：#room=<模組 id>（例如 #room=city-plaza）直接進入房間模組的預覽（單獨載入一個模組遊玩，調參面板「房間模組」可切換）。
  const bootRoomId = hashValue(location.hash, ROOM_HASH_KEY);
  const bootGallery = !bootTraining && ruinGallery !== null && bootRoomId === ruinGallery.RUIN_GALLERY_ID;
  const bootRoom = !bootTraining && bootRoomId !== null && isBiomeRoom(bootRoomId) ? bootRoomId : null;
  if (bootRoomId !== null && !bootRoom && !bootGallery) console.warn(`[shardwake] 未知的房間模組「${bootRoomId}」（可用：${ALL_ROOM_IDS.join('、')}）`);
  if (bootRoom) ROOM_PREVIEW.room = bootRoom;
  // M4-04：#mission=<種子>（1–8 位十六進位，例如 #mission=1A2B-3C4D）直接進入生成的任務地圖。格式錯誤或生成失敗時改用錨點站。
  const bootMissionText = !bootTraining && !bootRoom && !bootGallery ? hashValue(location.hash, MISSION_HASH_KEY) : null;
  const bootMissionSeed = parseSeed(bootMissionText);
  if (bootMissionText !== null && bootMissionSeed === null) console.warn(`[shardwake] 任務種子格式錯誤「${bootMissionText}」（1–8 位十六進位，例如 1A2B-3C4D），改用錨點站`);
  // M5-04a：#mission=<種子>&biome=coolantCore 指定生態區（省略 = 晴空市區）。
  const bootBiome = hashValue(location.hash, 'biome');
  if (isBiome(bootBiome)) MISSION_DEBUG.biome = bootBiome;
  let bootMission: MissionLevel | null = null;
  if (bootMissionSeed !== null) {
    try {
      bootMission = MissionLevel.create(bootMissionSeed, { biome: MISSION_DEBUG.biome });
      MISSION_DEBUG.seed = bootMission.mission.seedText;
      console.info(`[shardwake] 任務地圖 ${bootMission.mission.seedText}：生成 ${bootMission.mission.ms.total.toFixed(1)} ms、${bootMission.mission.layout.rooms.length} 間房`);
    } catch (err) {
      console.warn('[shardwake] 任務地圖生成失敗，改用錨點站', err);
    }
  }
  bootScreen.stage(
    bootRoom ? t('boot.stage.room', { name: roomParams(bootRoom)!.name }) : bootMission ? t('boot.stage.mission', { seed: bootMission.mission.seedText }) : t(bootTraining ? 'boot.stage.level' : 'boot.stage.hub'),
  );
  // M4-01：不等程序貼圖（Worker 與後面的啟動工作同時進行；預熱前再等待）。
  const level = await runStage(bootRoom ? '建立模組預覽' : bootMission ? '建立任務地圖' : bootTraining ? '建立訓練場' : '建立錨點站', 'boot', () =>
    levels.load(vfx ? new vfx.VfxStageLevel('base') : bootGallery ? new ruinGallery!.RuinGalleryLevel() : bootRoom ? createRoomLevel(bootRoom) : bootMission ?? (bootTraining ? new TrainingGround() : new Hub()), { waitForVisuals: false }),
  );
  const spawn = level.getSpawn();
  player.teleport(spawn.pos, spawn.yaw);
  const teleportActive = (s: { pos: THREE.Vector3; yaw: number }): void => {
    if (freeCam.enabled) freeCam.teleport(s.pos, s.yaw);
    else player.teleport(s.pos, s.yaw);
  };
  /** 切換除錯飛行：從目前位置接續，不跳視角。 */
  const setFlying = (fly: boolean): void => {
    const yaw = input.view.yaw;
    const pitch = input.view.pitch;
    if (fly) {
      freeCam.teleport(player.position, yaw, pitch);
      freeCam.enabled = true;
      player.enabled = false;
    } else {
      feet.set(freeCam.position.x, freeCam.position.y - freeCam.config.eyeHeight, freeCam.position.z);
      player.teleport(feet, yaw, pitch);
      player.enabled = true;
      freeCam.enabled = false;
    }
  };
  const levelDebug = new LevelDebug({
    scene,
    levels,
    physics,
    panel,
    bus,
    getFocus,
    teleport: teleportActive,
  });

  // 註冊順序不影響執行順序（依 SystemOrder），這裡依順序列出方便閱讀。
  game.addSystem(input);
  game.addSystem(player);
  game.addSystem(freeCam);
  game.addSystem(new PhysicsSystem(physics));
  game.addSystem(levels);
  // 鏡頭（M1-08）：跟隨玩家並疊加效果；除錯飛行時只套用視角（位置由自由相機設定）。
  const cameraRig = new CameraRig({
    camera,
    view: input.view,
    bus,
    getSettings: () => settings.value,
    getPlayer: () => (player.enabled ? player.state : null),
  });
  game.addSystem(cameraRig);
  // 玩家生命與護盾（M1-12）：敵方能量球、自傷打在這裡；死亡淡出後在出生點（或最近檢查點）重生。
  let onPlayerRespawn = (): void => {};
  // 任務流程（M4-05；在錨點站與場景切換之後建立，重生與遭遇戰區域先以這個參考讀取）。
  let missionHandles: (MissionHandles & GameSystem) | null = null;
  // 手雷與超載（M5-02；在 Boss 與遭遇戰之後建立，武器與裝備先以這個參考讀取）。
  let support: SupportHandles | null = null;
  // 效能測試（M7-02）：進行中時不產生掉落與獎勵、不套用雲端存檔。
  let benchmark: BenchmarkHandles | null = null;
  const benchmarking = (): boolean => benchmark?.active ?? false;
  const health = new PlayerHealth({
    bus,
    stats: playerStats,
    getCenter: (out) => {
      if (!player.enabled) return null;
      out.x = player.position.x;
      out.y = player.position.y + player.height / 2;
      out.z = player.position.z;
      return out;
    },
    onRespawn: () => onPlayerRespawn(),
  });
  game.addSystem(health);
  // 狀態效果（M2-02）：燃燒、腐蝕、緩速／凍結、電弧連鎖、弱點標記；電弧找附近目標用 Ballistics 的重疊查詢。
  const statusEffects = new StatusEffects({
    bus,
    findNearby: (center, radius, out) => ballistics.findTargetsNear(center, radius, out, true),
    playerElement: { power: () => playerStats.get('elementPower'), chance: () => playerStats.get('elementChance') },
  });
  game.addSystem(statusEffects);
  bus.on('level:unloaded', () => statusEffects.clear());
  bus.on('boss:start', () => statusEffects.clearTarget(bossHandles.system.boss));
  // 武器（M1-10）：射擊起點是玩家這一步的眼睛，視線用 input.view（含後座偏移）；開鏡縮放寫入 CameraRig.fovZoom。
  const ballistics = new Ballistics({
    physics,
    bus,
    getPlayerCenter: (out) => {
      if (!player.enabled) return null;
      out.x = player.position.x;
      out.y = player.position.y + player.height / 2;
      out.z = player.position.z;
      return out;
    },
    applyPlayerImpulse: (dv) => player.addImpulse(dv),
    getSelfTarget: () => health,
    onWeaponDamage: (info, raw, element) => void statusEffects.onWeaponDamage(info, raw, element),
    statusConfig: statusEffects.config,
  });
  // 備彈池（M2-03）：普通／特殊／重型三種共用備彈；訓練場與錨點站的靶場預設無限（設定「訓練場無限備彈」）。
  const ammoPools = new AmmoPools({
    isInfinite: () => {
      const id = currentDataLevel()?.id ?? TRAINING_GROUND_ID;
      // M4-03：房間模組預覽與訓練場相同（開發與試玩用）。
      return settings.get('trainingInfiniteAmmo') && (id === TRAINING_GROUND_ID || id === HUB_ID || levels.current instanceof RoomLevel);
    },
  });
  const weapons = new WeaponManager({
    ammo: ammoPools,
    getFrame: () => input.frame,
    view: input.view,
    // 死亡淡出中不能射擊（M1-12）。
    getPlayer: () => (player.enabled && health.alive ? player : null),
    ballistics,
    bus,
    getSettings: simSettings,
    setToggle: (action, on) => input.builder.setToggle(action, on),
    mouse: input.mouse,
    camera: cameraRig,
    // 詞綴（M2-02）：回盾、回充 Dash、套用狀態、標記、落地震波的位置。
    perkHost: {
      vitals: () => ({ healthFraction: health.healthFraction, shieldFraction: health.shieldFraction }),
      restoreShield: (amount) => void health.restoreShield(amount),
      grantDash: (n) => void player.abilities.dash.grant(n),
      applyStatus: (target, element, raw, potency, weaponId) => void statusEffects.apply(target, element, raw, potency, 'player', weaponId),
      mark: (target, vulnerability, duration) => statusEffects.applyMark(target, vulnerability, duration),
      // 裝備模組（M2-06）與之後的技能、增益：武器傷害倍率。
      damageMult: () => playerStats.get('weaponDamage'),
      weaponMods: (def, out) => {
        weaponModsFrom(playerStats, def?.archetype ?? null, out);
        support?.overdrive.applyWeaponMods(out);
      },
      feet: (out) => {
        if (!player.enabled) return null;
        out.x = player.position.x;
        out.y = player.position.y;
        out.z = player.position.z;
        return out;
      },
    },
  });
  weaponsRef = weapons;
  game.addSystem(weapons);
  // 開鏡中滾輪調整倍率（M6-01）；沒有開鏡時交給按鍵綁定（預設沒有動作）。
  input.wheelHandler = (steps) => weapons.adjustZoom(steps);
  // 開火的鏡頭震動與 FOV 衝擊、爆炸震動與色差（viewmodel 後座與特效在下方的 Viewmodel／WeaponFx）。
  bus.on('weapon:fire', ({ weaponId }) => {
    const def = weapons.active?.def;
    if (!def || def.id !== weaponId) return;
    if (def.feel.trauma > 0) cameraRig.addTrauma(def.feel.trauma);
    if (def.feel.fovKick !== 0) cameraRig.addFovKick(def.feel.fovKick, 0.18, 0.02);
  });
  bus.on('weapon:explosion', ({ point, radius, selfKnockback }) => {
    cameraRig.addTraumaAt(point, 0.5, Math.max(1, radius) * 3);
    if (selfKnockback > 0) postfx.pulseAberration(0.35, 0.2);
  });
  // ── 武器表現（M1-11）──────────────────────────────────
  // Viewmodel：獨立場景與相機（固定 FOV），PostFX 在世界之後清深度再畫（不穿牆、仍有 Bloom）；整個場景加入預熱。
  const viewmodel = new Viewmodel({
    weapons,
    getPlayer: () => (player.enabled ? player : null),
    view: input.view,
    worldCamera: camera,
    bus,
    getStepDt: () => 1 / game.loop.config.hz,
    lights: lighting,
    envSource: scene,
    getQuality: () => settings.get('quality'),
    fxLights: renderFx.lights,
    // 傳說武器的晶紋全滿後的那一次擊殺（M7-18）。
    onRelicBurst: (d) => void vfxRef?.play('weapon.relic', { pos: d.point, scale: 1.5 }),
  });
  viewmodel.scene.environment = scene.environment;
  viewmodel.scene.environmentIntensity = scene.environmentIntensity;
  postfx.addViewmodelPass(viewmodel.scene, viewmodel.camera);
  // M2-01：9 種原型與各廠商、過熱鰭片、低細節（M2-03 地面物品）的槍模材質一併預熱。
  const warmModels = warmupWeaponModels();
  viewmodel.addWarmupModels(warmModels);
  // 同一幀可能掉落多把武器，先走過地面模型的建構路徑，不占用掉落槽位。
  for (const model of warmModels.slice(0, 3)) viewmodel.factory.groundGeometry(model).dispose();
  registerWarmup(viewmodel.scene);
  registerWarmup(viewmodel.factory.lowMaterial);
  // M4-01：槍模與地面槍模的近距離表面（拉絲、刮痕、刻字、滾花、依廠商的塗裝磨損）。
  viewmodel.factory.setSurfaceProvider(library);
  // 中了元素傷害時槍身結霜、發紅（M7-17）：只改共用材質的顏色。
  const affliction = new AfflictionTint(bus, viewmodel.factory.materials);
  game.addSystem(affliction);
  // 機槍的槍管隨開火累積的熱量轉紅；環境附著依生態區（M7-18）。
  game.addSystem({ name: 'gunSurface', order: SystemOrder.fx + 1, render: () => void (affliction.barrelHeat = viewmodel.gunFx.heat) });
  const syncAccretion = (): void => void (affliction.zone = BIOME_ACCRETION[currentDataLevel()?.data.biome ?? ''] ?? null);
  bus.on('level:loaded', syncAccretion);
  bus.on('level:unloaded', () => (affliction.zone = null));
  game.addSystem(viewmodel);
  // 特效池：曳光、命中火花、彈孔、電漿球、爆炸與固定的世界點光源（建構時加入世界場景，載入預熱一起編譯）。
  const archetypeOf = (weaponId: string): string | undefined => weapons.slots.find((w) => w?.id === weaponId)?.def.archetype;
  // 沒有碰撞的水面與熔岩面（M7-18）：換關卡時重算。
  let liquids: readonly LiquidSheet[] = [];
  bus.on('level:loaded', () => (liquids = liquidSheets(currentDataLevel()?.data.primitives ?? [])));
  const weaponFx = new WeaponFx({
    scene,
    bus,
    muzzle: viewmodel,
    ballistics,
    getArchetype: archetypeOf,
    getElement: (weaponId) => weapons.slots.find((w) => w?.id === weaponId)?.def.element?.type,
    getQuality: () => settings.get('quality'),
    getVfx: () => vfxRef,
    getGround: (out) => {
      if (!player.enabled || !player.grounded) return false;
      out.x = player.position.x;
      out.y = player.position.y + 0.02;
      out.z = player.position.z;
      return true;
    },
    lights: renderFx.lights,
    getLiquids: () => liquids,
    isCharged: () => viewmodel.relic.charged(weapons.active?.id ?? ''),
    isOverclocked: () => (support?.overdrive.active ?? false) && support!.overdrive.current.kind === 'rate',
  });
  let vfxRef: VfxSystem | null = null;
  registerWarmup(weaponFx.root);
  game.addSystem(weaponFx);
  bus.on('level:unloaded', () => weaponFx.clear());
  // 特效工具箱（M7-06）：依配方播放的特效；自己的場景（沒有燈光），在主場景之後、槍模之前畫。
  const vfxSystem = new VfxSystem({
    ...{ renderer, camera, textures: defaultJobs(), lights: renderFx.lights, distortion: renderFx.world.distortionField, sparks: weaponFx },
    sun: { light: lighting.sun, hemi: lighting.hemi, direction: () => lighting.direction },
    openness: (p) => library.openness(p),
    getBloomThreshold: () => postfx.config.bloomThreshold,
    getWorldScale: () => support?.overdrive.timeScale ?? 1,
  });
  vfxRef = vfxSystem;
  vfxSystem.register(VFX_RECIPES);
  const applyVfxContext = (): void => {
    const q = coverMode ? resolveQualityPreset('high') : qualityPreset();
    vfxSystem.setContext({ quality: coverMode ? 'high' : settings.get('quality'), particleScale: q.particleScale, reduceFlash: settings.get('reduceFlashes'), reduceMotion: settings.get('reduceMotion') });
  };
  applyVfxContext();
  postfx.setVfx(new VfxPass(vfxSystem), vfxSystem);
  registerWarmup(vfxSystem.scene);
  game.addSystem(vfxSystem);
  game.addSystem(bindVfxPanel(panel, vfxSystem, legacyLayers(weaponFx)));
  bus.on('level:unloaded', () => vfxSystem.clear());
  // ── HUD（M1-14）──────────────────────────────────────
  // 全畫面層與 7 個錨點區域；依 iframe 短邊縮放（尺寸改變、切換顯示模式時重新計算）。準星與命中標記掛在 hud.root。
  const hud = new Hud({ container: app, config: HUD_CONFIG });
  const applyUiLayout = (width: number, height: number): void => {
    hud.layout(width, height);
    app.style.setProperty('--sw-ui-scale', menuScale(width, height, HUD_CONFIG.layout).toFixed(4));
  };
  applyUiLayout(viewport.width, viewport.height);
  viewport.onResize((size) => applyUiLayout(size.width, size.height));
  // 準星與狙擊鏡遮罩。
  const crosshairInput: CrosshairInput = { visible: false, style: 'cross', spreadDeg: 0, vFovDeg: 70, ads: 0, scope: 0 };
  const crosshair = new Crosshair({
    container: hud.root,
    getHeight: () => viewport.height,
    getInput: () => {
      const w = weapons.active;
      const ci = crosshairInput;
      ci.visible = Boolean(w) && player.enabled && game.mode === 'playing';
      if (!w) return ci;
      ci.style = crosshairStyleFor(w.def.archetype);
      ci.spreadDeg = effectiveSpreadDeg(w.def, weapons.currentSpread());
      ci.vFovDeg = camera.fov;
      ci.ads = viewmodel.state.ads;
      ci.scope = viewmodel.state.scope;
      return ci;
    },
  });
  game.addSystem(crosshair);
  const scopeInfo = { scope: 0, ads: 0, zoom: 1 };
  const scopeOverlay = new ScopeOverlay({
    container: app,
    getInfo: () => {
      const on = player.enabled && game.mode !== 'title';
      scopeInfo.scope = on ? viewmodel.state.scope : 0;
      scopeInfo.ads = on ? viewmodel.state.ads : 0;
      scopeInfo.zoom = weapons.zoom;
      return scopeInfo;
    },
  });
  game.addSystem(scopeOverlay);
  // ── 靶標與戰鬥回饋（M1-12）────────────────────────────
  const targetPlayerInfo = {
    feet: player.position,
    center: { x: 0, y: 0, z: 0 },
    eye: { x: 0, y: 0, z: 0 },
    height: 0,
    radius: 0,
  };
  const getTargetPlayer = (): TargetPlayerInfo | null => {
    if (!player.enabled || !health.alive) return null;
    const t = targetPlayerInfo;
    t.height = player.height;
    t.radius = player.config.radius;
    t.center.x = player.position.x;
    t.center.y = player.position.y + player.height / 2;
    t.center.z = player.position.z;
    t.eye.x = player.position.x;
    t.eye.y = player.position.y + player.eyeHeight;
    t.eye.z = player.position.z;
    return t;
  };
  const weaponName = (id: string): string => weapons.slots.find((w) => w?.id === id)?.def.name ?? id;
  let coverDrones: boolean | null = null;
  // AI 測試時暫停訓練無人機（AI_CONFIG.pauseDronesWithEnemies）。
  let enemiesRef: EnemyManager | null = null;
  const targets = new TargetManager({
    physics,
    bus,
    scene,
    glow: library,
    holoUniforms: library.holoUniforms,
    getPlayer: getTargetPlayer,
    getPlayerTarget: () => health,
    getZoneId: () => currentDataLevel()?.zone?.id ?? null,
    // 封面模式用自己的開關，不改玩家設定。
    dronesEnabled: () =>
      (coverDrones ?? settings.get('trainingDrones')) && !(AI_CONFIG.pauseDronesWithEnemies && (enemiesRef?.count ?? 0) > 0),
    weaponName,
    clearStatus: (t) => statusEffects.clearTarget(t),
  });
  // 靶標依關卡擺放（M4-02）：訓練場（假人、移動靶、無人機）、錨點站的站內靶場（假人與移動靶，不掉落物品）。
  const buildTargets = (id: string): void => {
    const layout = id === TRAINING_GROUND_ID ? TRAINING_TARGET_LAYOUT : id === HUB_ID ? HUB_TARGET_LAYOUT : null;
    if (layout) targets.build(layout);
  };
  buildTargets(level.id);
  bus.on('level:loaded', ({ id }) => {
    buildTargets(id);
    health.reset();
  });
  game.addSystem(targets);
  // ── AI 框架與導航（M3-01）────────────────────────────
  // 關卡載入時生成導航網格（recast-navigation）與飛行路點圖；敵人由調參面板「AI/測試區」或之後的導演（M3-03）生成。
  // 敵人陣容（M3-02）：7 種正式敵人 + 織網者的砲台；M3-01 的測試敵人保留給 AI 框架的自動化檢查。
  for (const def of [...ALL_ENEMY_DEFS, ...TEST_ENEMIES]) {
    const errors = validateEnemyDef(def, AI_CONFIG);
    if (errors.length > 0) console.warn(`[shardwake] 敵人資料不合法（${def.id}）：${errors.join('；')}`);
  }
  const nav = new NavWorld();
  const flyGraph = new FlyGraph();
  const enemyVisuals = new EnemyVisuals(library, undefined, 64, AI_CONFIG.boltCapacity);
  enemyVisuals.setDetail(ENEMY_DETAIL[coverMode ? 'high' : settings.get('quality')]);
  for (const def of [...ALL_ENEMY_DEFS, ...TEST_ENEMIES]) enemyVisuals.register(def);
  // M4-01：敵人機體的表面（小鋼板、刮痕；物件座標投影，instanceColor 照常上色）。
  library.decorate(enemyVisuals.lit, 'enemyHull');
  applyWardenShader(enemyVisuals.lit);
  scene.add(enemyVisuals.root);
  const enemies = new EnemyManager({
    physics,
    bus,
    nav,
    flyGraph,
    visuals: enemyVisuals,
    getPlayer: getTargetPlayer,
    getPlayerVelocity: () => player.velocity,
    getPlayerYaw: () => input.view.viewYaw,
    getPlayerTarget: () => health,
    isPlayerEvading: () => health.evading,
    onDodge: (source, weaponId) => health.dodge(source, weaponId),
    // M3-03：掉落帶難度（稀有度權重）與難度的等級加成；精英固定用「精英」來源。
    onLoot: (source, at, ctx) => {
      if (benchmarking()) return;
      loot.spawner.drop(source, at, { difficulty: ctx.difficulty, level: TRAINING_LOOT_CONFIG.level + ctx.levelBonus }, LOOT_SPAWNER_CONFIG.revealDelay);
    },
    clearStatus: (t) => statusEffects.clearTarget(t),
    getCameraPosition: () => camera.position,
  });
  // 命中、元素、防禦層與擊殺的特效（M7-17）：全部是特效工具箱的配方，不另外佔 draw call、不需要自己的預熱。
  const combatFx = new CombatFx({ bus, vfx: vfxSystem, status: statusEffects, weaponFx, visuals: enemyVisuals, enemies, getCamera: () => camera.position, getSelf: () => health, getArchetype: archetypeOf });
  game.addSystem(combatFx);
  // M7-14：守陵者登場的特效（石像由 EnemyVisuals.rise 畫）；離開關卡時清掉倒塌中的殘骸與碎片。
  const riseAt = { x: 0, y: 0, z: 0 };
  bus.on('encounter:spawnWarn', (e) => {
    const def = enemyDefById(e.defId);
    if (!def) return;
    const flying = def.locomotion === 'flying';
    riseAt.x = e.position.x;
    riseAt.y = e.position.y + (flying ? DESCEND_HEIGHT : 0);
    riseAt.z = e.position.z;
    vfxSystem.play(flying ? 'warden.descend' : 'warden.rise', { pos: riseAt, scale: Math.max(0.9, def.movement.radius * 1.9), warn: e.duration });
  });
  bus.on('level:unloaded', () => enemyVisuals.clearDebris());
  enemiesRef = enemies;
  game.addSystem(enemies);
  const rebuildNav = (): void => {
    const data = currentDataLevel()?.data ?? null;
    if (!data) return;
    // M4-02：沒有地面敵人的關卡（錨點站）不建導航網格與飛行路點圖。
    if (data.navigation === false) {
      enemies.rebindNav();
      aiDebug.invalidate();
      return;
    }
    const r = nav.build(data);
    if (r.ok) {
      console.info(`[shardwake] 導航網格：${r.ms.toFixed(0)} ms、${r.navTriangles} 個三角形、${r.links} 條跳躍連結`);
    } else if (NavWorld.ready) console.warn(`[shardwake] 導航網格生成失敗：${r.error ?? ''}`);
    // 飛行路點圖：訓練場只鋪在 AI 測試區（其他區域沒有飛行敵人），其他關卡鋪滿關卡幾何範圍。
    const bounds = data.id === TRAINING_GROUND_ID ? { min: AI_TEST_AREA.min, max: AI_TEST_AREA.max } : { min: nav.boundsMin, max: nav.boundsMax };
    const f = flyGraph.build(physics, bounds.min, bounds.max, 0);
    console.info(`[shardwake] 飛行路點圖：${f.ms.toFixed(0)} ms、${f.nodes} 個路點、${f.edges} 條邊`);
    enemies.rebindNav();
    aiDebug.invalidate();
  };
  const aiDebug = new AiDebug({
    scene,
    manager: enemies,
    camera,
    container: app,
    getSize: () => viewport,
    bus,
  });
  game.addSystem(aiDebug);
  rebuildNav();
  bus.on('level:loaded', () => rebuildNav());
  bus.on('level:unloaded', () => {
    nav.dispose();
    flyGraph.dispose();
  });
  // Dash 無敵時間（MovementConfig.dashInvulnTime，調參面板「移動/Dash」）。
  bus.on('player:dash', () => health.startEvade(player.config.dashInvulnTime));
  const aiArea = (): AiSpawnArea | null =>
    currentDataLevel()?.data.id === TRAINING_GROUND_ID
      ? { ground: AI_TEST_AREA.groundSpawns, y: 0, flyHeight: AI_TEST_AREA.flyHeight }
      : null;
  // 自動化（效能探針、瀏覽器檢查）：在 AI 測試區生成 n 個混合測試敵人。
  const aiRng = new Rng(0x5eed_ab);
  const spawnMixed = (n: number): number => {
    const area = aiArea();
    return area ? spawnInArea(enemies, TEST_ENEMIES, n, area, aiRng) : 0;
  };
  // 敵人陣容（M3-02）：n 個混合（7 種依 STRESS_MIX 輪流）或一組預設戰鬥組合。
  const spawnRoster = (n: number): number => {
    const area = aiArea();
    if (!area) return 0;
    const defs = [];
    for (let i = 0; i < n; i++) defs.push(STRESS_MIX[i % STRESS_MIX.length]!);
    return spawnSquad(enemies, defs, area, aiRng, player.position);
  };
  const spawnSquadById = (id: string): number => {
    const area = aiArea();
    const q = ENEMY_SQUADS.find((s) => s.id === id);
    return area && q ? spawnSquad(enemies, squadDefs(q), area, aiRng, player.position) : 0;
  };
  const hitConfirm = new HitConfirmSystem({ bus, getSelf: () => health });
  game.addSystem(hitConfirm);
  const feedback = FEEDBACK_CONFIG;
  const hitMarker = new HitMarker({
    container: hud.root,
    bus,
    config: feedback.hitMarker,
    isEnabled: () => settings.get('hitMarkers'),
  });
  game.addSystem(hitMarker);
  const damageNumbers = new DamageNumbers({
    container: app,
    bus,
    camera,
    getSize: () => viewport,
    config: feedback.numbers,
    getSelf: () => health,
    isEnabled: () => settings.get('damageNumbers'),
    isMerge: () => settings.get('damageNumberMerge'),
  });
  game.addSystem(damageNumbers);
  const damageOverlay = new DamageOverlay({
    container: app,
    bus,
    health,
    getYaw: () => input.view.viewYaw,
    getPlayerPos: () => (player.enabled ? player.position : null),
    getSize: () => viewport,
    indicator: feedback.indicator,
    screen: feedback.screen,
  });
  game.addSystem(damageOverlay);
  const threatIndicators = new ThreatIndicators({
    container: app,
    getIndicators: () => enemyVisuals.telegraphs.indicators,
    getSize: () => viewport,
    isEnabled: () => settings.get('threatIndicators') && player.enabled && health.alive && game.mode === 'playing',
  });
  game.addSystem(threatIndicators);
  // 第一次遇到一種預警形狀時的一句話提示（M7-20）。
  const tips = setupTips({
    game,
    bus,
    hud,
    panel,
    storage,
    physics,
    camera,
    threats: enemyVisuals.telegraphs,
    active: () => settings.get('combatTips') && player.enabled && health.alive && game.mode === 'playing' && hud.visible,
  });
  // HUD 元件：只讀狀態（PlayerHealth、player.abilities、WeaponManager），值改變時才寫 DOM。
  hud.add(new VitalsWidget({ getHealth: () => health.state, config: HUD_CONFIG.vitals }));
  hud.add(
    new AbilitiesWidget({
      getAbilities: () => (player.enabled ? player.abilities.state : null),
      getGrappleKey: () => bindings.labelFor('grapple'),
      config: HUD_CONFIG.abilities,
    }),
  );
  hud.add(
    new WeaponWidget({
      getWeapon: () => (weapons.active ? weapons.state : null),
      getFireMode: () => weapons.active?.def.fire.mode ?? null,
      getArchetype: () => weapons.active?.def.archetype ?? null,
      getSlotFilled: (slot) => weapons.slots[slot] != null,
      getReloadKey: () => bindings.labelFor('reload'),
      getSlotKey: (i) => {
        const action = SLOT_ACTIONS[i];
        return action ? bindings.primaryLabel(action) : '';
      },
      config: HUD_CONFIG.weapon,
    }),
  );
  hud.add(
    new GrappleHintWidget({
      getAbilities: () => (player.enabled ? player.abilities.state : null),
      getGrappleKey: () => bindings.labelFor('grapple'),
    }),
  );
  const hudTimer = hud.add(new TimerWidget());
  const hudMessages = hud.add(new MessagesWidget(HUD_CONFIG));
  game.addSystem(hud);
  // ── 掉落、拾取與彈藥（M2-03）──────────────────────────
  const lootView = { yaw: 0, pitch: 0 };
  const loot = setupLoot({
    game,
    bus,
    physics,
    scene,
    hud,
    panel,
    weapons,
    ammo: ammoPools,
    factory: viewmodel.factory,
    bindings,
    player,
    health,
    getFrame: () => input.frame,
    getView: () => {
      lootView.yaw = input.view.viewYaw;
      lootView.pitch = input.view.viewPitch;
      return lootView;
    },
    getLevel: currentDataLevel,
    isActive: () => game.mode === 'playing' && player.enabled && health.alive,
    settings,
    message: (text, opts) => hudMessages.push(text, opts),
    previewModule: (slot, item) => gearHandles.preview(slot, item),
    levelChests: () => (levels.current instanceof MissionLevel ? levels.current.mission.content.chests : null),
    missionDifficulty: () => levels.current instanceof MissionLevel ? levels.current.mission.difficulty : null,
    statsRevision: () => playerStats.revision,
    warden: () => ruinTheme(currentDataLevel()?.data.biome).warden,
    threatNear: (p, r) => enemies.enemies.some((e) => e.alive && Math.hypot(e.position.x - p.x, e.position.z - p.z) <= r),
  });
  // 史詩以上落地揚起一圈塵（M7-20）。
  bus.on('loot:settle', (e) => {
    if (e.rarity && !e.respawned && RARITIES[e.rarity as RarityId].tier >= 3) vfxSystem.play('loot.land', { pos: e.position });
  });
  // ── 裝備模組（M2-06）─────────────────────────────────
  const gearHandles = setupGear({
    game,
    bus,
    panel,
    physics,
    stats: playerStats,
    modules: loot.backpack,
    health,
    weapons,
    player,
    getView: () => input.view,
    mark: (target, vulnerability, duration) => statusEffects.applyMark(target, vulnerability, duration),
    message: (text, opts) => hudMessages.push(text, opts),
    level: () => TRAINING_LOOT_CONFIG.level,
    support: () => support,
  });
  // ── 遭遇戰導演與精英（M3-03）───────────────────────────
  // 訓練場 AI 測試區的「遭遇戰測試」：南側入口兩旁的終端（或調參面板「遭遇戰」）選遭遇戰與難度後開始。
  const encounterViewer = { eye: { x: 0, y: 0, z: 0 }, feet: { x: 0, y: 0, z: 0 }, yaw: 0 };
  let roomAreaCache: { module: RoomLevel['module']; area: ReturnType<typeof roomSpawnArea> } | null = null;
  const encounterHandles = setupEncounters({
    game,
    bus,
    panel,
    manager: enemies,
    physics,
    scene,
    camera,
    getSize: () => viewport,
    hud,
    message: (text, opts) => hudMessages.push(text, opts),
    interaction: loot.interaction,
    stats: playerStats,
    getPlayer: () => {
      if (!player.enabled || !health.alive) return null;
      const v = encounterViewer;
      v.feet.x = player.position.x;
      v.feet.y = player.position.y;
      v.feet.z = player.position.z;
      v.eye.x = player.position.x;
      v.eye.y = player.position.y + player.eyeHeight;
      v.eye.z = player.position.z;
      v.yaw = input.view.viewYaw;
      return v;
    },
    // M4-03：房間模組預覽用模組自己的生成點（帶各自的地面高度）與飛行高度；遭遇戰從調參面板「遭遇戰」開始。
    getArea: () => {
      const lvl = levels.current;
      if (lvl instanceof RoomLevel) {
        if (roomAreaCache?.module !== lvl.module) roomAreaCache = { module: lvl.module, area: roomSpawnArea(lvl.module) };
        return roomAreaCache.area;
      }
      // M4-04：任務地圖用玩家所在房間的生成點（內容填入時已換成世界座標）；不在有遭遇戰的房間時沒有區域。
      if (lvl instanceof MissionLevel) {
        // M4-05：任務流程開始的遭遇戰（房間、上傳防守）用那個房間的生成點。
        const flowArea = missionHandles?.encounterArea();
        if (flowArea !== undefined) return flowArea;
        const room = lvl.roomAt(player.position);
        return room ? (lvl.encounterOf(room.index)?.area ?? null) : null;
      }
      return currentDataLevel()?.data.id === TRAINING_GROUND_ID ? TRAINING_ENCOUNTER_AREA : null;
    },
    terminals: () => (currentDataLevel()?.data.id === TRAINING_GROUND_ID ? ENCOUNTER_TERMINALS : null),
    onReward: (rewards, at, ctx) => {
      if (benchmarking()) return;
      for (let i = 0; i < rewards.rolls; i++) loot.spawner.drop(rewards.source, at, { difficulty: ctx.difficulty, level: TRAINING_LOOT_CONFIG.level + ctx.levelBonus });
    },
  });
  // ── 本機存檔（M2-04）──────────────────────────────────
  // 讀檔後把背包、武器欄、晶幣、備彈與保底套用到遊戲；之後拾取、裝備、暫停、離開頁面時自動寫入 shardwake:save:v1。
  // #demo（示範錄影使用預設武器）與 #cover（不寫入玩家資料）不讀寫存檔。
  const saveSystem = new SaveSystem({
    storage,
    gameVersion: GAME_VERSION,
    enabled: !coverMode && !vfx && !hasHashFlag(location.hash, 'demo'),
    weaponSlots: weapons.slots.length,
  });
  saveSystem.load();
  game.addSystem(
    setupSave({
      save: saveSystem,
      bus,
      panel,
      backpack: loot.backpack,
      weapons,
      ammo: ammoPools,
      pity: loot.spawner.pity,
      isPlaying: () => game.mode === 'playing',
      message: (text, opts) => hudMessages.push(text, opts),
    }),
  );
  window.addEventListener('pagehide', () => void saveSystem.flush('pagehide'));
  // ── 首個 Boss（M3-04）──────────────────────────────────
  // 訓練場東側的競技場：入口內側的 Boss 終端開始挑戰；勝利掉落走 M2-03 的 boss 來源；戰鬥紀錄存在存檔的 bosses 欄位。
  const bossSettings = { quality: settings.get('quality'), reduceMotion: false, reduceFlash: false };
  const bossHandles = setupBoss({
    getDef: () => bossForBiome(currentDataLevel()?.data.biome),
    keyLabel: (action) => bindings.labelFor(action),
    game,
    bus,
    panel,
    manager: enemies,
    physics,
    scene,
    hud,
    message: (text, opts) => hudMessages.push(text, opts),
    interaction: loot.interaction,
    glow: library,
    vista,
    bloomThreshold: () => postfx.config.bloomThreshold,
    share: enemyVisuals,
    overlay: (g) => vfxSystem.overlay(g),
    play: (id, pos, opts) => void vfxSystem.play(id, { pos, ...opts }),
    viewer: () => camera.position,
    absent: () => currentDataLevel()?.data.id === HUB_ID,
    decorate: (m) => library.decorate(m, 'bossHull'),
    dim: (k) => postfx.setDim(k),
    settings: () => {
      bossSettings.quality = coverMode ? 'high' : settings.get('quality');
      bossSettings.reduceMotion = settings.get('reduceMotion');
      bossSettings.reduceFlash = settings.get('reduceFlashes');
      return bossSettings;
    },
    save: saveSystem,
    arena: BOSS_ARENA,
    // M4-05：任務地圖的競技場（Boss 大門後方；沒有終端，由任務流程在玩家站上地板後開始）。
    getArena: () => (vfx ? vfx.STAGE_ARENA : currentDataLevel()?.data.id === TRAINING_GROUND_ID ? BOSS_ARENA : levels.current instanceof MissionLevel ? (levels.current.mission.arena?.geometry ?? null) : null),
    terminalEnabled: () => !vfx && !(levels.current instanceof MissionLevel),
    player: {
      get enabled() {
        return player.enabled;
      },
      position: player.position,
      previousPosition: player.state.previousPosition,
      get grounded() {
        return player.grounded;
      },
      get height() {
        return player.height;
      },
      config: player.config,
      addImpulse: (dv) => player.addImpulse(dv),
    },
    health,
    drop: (source, at, ctx) => void loot.spawner.drop(source, at, ctx),
    spawnWeapon: (item, at) => void loot.spawner.spawnWeapon(item, at, { source: 'boss' }),
    lootLevel: () => TRAINING_LOOT_CONFIG.level,
    explode: (point, radius) => weaponFx.spawnExplosion(point, { x: 0, y: 1, z: 0 }, radius, { scorch: false }),
    shake: (point, amount, radius) => (point ? cameraRig.addTraumaAt(point, amount, radius) : cameraRig.addTrauma(amount)),
  });
  // 牆外的神軀擋下打空的子彈（M7-15；只有外觀，見 Ballistics.backdrop）。
  ballistics.backdrop = (from, dir, max, normal) => bossHandles.visuals.backdrop(from, dir, max, normal);
  // 打中 Boss：弱點濺出琥珀色碎片，其他部位是灰白石屑。
  bus.on('combat:damage', (d) => {
    if (d.target === bossHandles.system.boss && d.kind === 'hitscan') weaponFx.tintNextHit(d.isCrit ? roleHex('weak') : STONE_CHIP, d.isCrit ? 1.6 : 0.7);
  });
  // ── 房間機關（M5-04a）：結冰地面與液氮噴口 ──
  const hazardHandles = setupHazards({
    game,
    bus,
    panel,
    scene,
    materials: library,
    vfx: vfxSystem,
    player,
    health,
    levelData: () => currentDataLevel()?.data,
    telegraphHooks: enemies.telegraphHooks,
    play: (id, at) => void audio.play(id, { position: at }),
  });
  // 冷卻核心的空氣（M7-10）：貼地冷霧、霜晶、站定時的白氣（P3，只是裝飾）。
  const breathAt = new THREE.Vector3();
  const coldAir = new ColdAir({
    play: (id, o) => vfxSystem.play(id, o),
    feet: () => (player.enabled ? player.position : null),
    mouth: () => {
      const v = player.velocity;
      if (!player.enabled || v.x * v.x + v.y * v.y + v.z * v.z > 1 || input.frame.held !== 0) return null; // 站定而且沒按任何鍵
      return breathAt.set(0, -0.3, -0.7).applyQuaternion(camera.quaternion).add(camera.position);
    },
  });
  const syncColdAir = (): void => {
    const d = currentDataLevel()?.data;
    coldAir.setLevel(d?.biome === 'coolantCore' ? ((d as HazardSource).iceZones ?? []) : null);
  };
  bus.on('level:loaded', syncColdAir);
  bus.on('level:unloaded', () => coldAir.setLevel(null));
  syncColdAir();
  game.addSystem(coldAir);
  panel.bindConfig('冷卻核心/空氣', coldAir.config, COLD_AIR_PANEL, { expanded: false });
  // 熔爐工區的空氣（M7-11）：熔融上方的餘燼與低矮的黑煙（P3，只是裝飾）。
  const heatAir = new HeatAir({ play: (id, o) => vfxSystem.play(id, o), feet: () => (player.enabled ? player.position : null) });
  const syncHeatAir = (): void => {
    const d = currentDataLevel()?.data;
    heatAir.setLevel(d?.biome === 'forgeWorks' ? ((d as ForgeHazardSource).moltenZones ?? []) : null);
  };
  bus.on('level:loaded', syncHeatAir);
  bus.on('level:unloaded', () => heatAir.setLevel(null));
  syncHeatAir();
  game.addSystem(heatAir);
  panel.bindConfig('熔爐工區/空氣', heatAir.config, HEAT_AIR_PANEL, { expanded: false });
  // 聖林的空氣（M7-12）：花粉、飛蟲與濕霧（P3，只是裝飾），以及玩家與爆炸撥動的葉子。
  const gardenAir = new GardenAir({ play: (id, o) => vfxSystem.play(id, o), feet: () => (player.enabled ? player.position : null) });
  const syncGardenAir = (): void => {
    const d = currentDataLevel()?.data;
    gardenAir.setLevel(d?.biome === 'domeGarden' ? (d.decor ?? []) : null);
  };
  bus.on('level:loaded', syncGardenAir);
  bus.on('level:unloaded', () => gardenAir.setLevel(null));
  bus.on('weapon:explosion', (e) => gardenAir.burst(e.point, e.radius));
  syncGardenAir();
  game.addSystem(gardenAir);
  panel.bindConfig('穹頂花園/空氣', gardenAir.config, GARDEN_AIR_PANEL, { expanded: false });
  // ── 熔爐工區的機關（M5-04b）：熔融地面、輸送帶與液壓機 ──
  const forgeHazards = setupForgeHazards({
    game,
    bus,
    panel,
    physics,
    scene,
    materials: library,
    player,
    health,
    levelData: () => currentDataLevel()?.data,
    telegraphHooks: enemies.telegraphHooks,
    play: (id, at) => void audio.play(id, { position: at }),
    slam: (at, size) => void vfxSystem.play('hazard.press.dust', { pos: at, scale: size / 2 }),
  });
  // 彈射藤蔓、孢子霧、移動平台（M5-04c）。
  const gardenHazards = setupGardenHazards({
    game,
    bus,
    panel,
    physics,
    scene,
    player,
    health,
    levelData: () => currentDataLevel()?.data,
    material: (id, owner) => library.material(id, owner),
    telegraphHooks: enemies.telegraphHooks,
    play: (id, at) => void audio.play(id, { position: at }),
    effect: (id, at, radius) => void vfxSystem.play(id, { pos: at, scale: radius }),
    uvTileMeters: library.uvTileMeters,
  });
  // ── 手雷與超載（M5-02）────────────────────────────────
  support = setupSupport({
    game,
    bus,
    panel,
    physics,
    scene,
    hud,
    stats: playerStats,
    ballistics,
    getFrame: () => input.frame,
    player,
    isActive: () => player.enabled && health.alive,
    modules: loot.backpack,
    weaponLevel: () => loot.backpack.equipped[weapons.activeSlot]?.itemLevel ?? 1,
    getSelf: () => health,
    world: [enemies, bossHandles.system, encounterHandles.encounters, statusEffects, targets, hazardHandles.vents, forgeHazards, gardenHazards.spores, gardenHazards.movers],
    vfx: vfxSystem,
    worldCamera: camera,
    muzzle: viewmodel,
    getBloomThreshold: () => postfx.config.bloomThreshold,
    camera: cameraRig,
    pulseAberration: (strength, duration) => postfx.pulseAberration(strength, duration),
    getQuality: () => settings.get('quality'),
    keyLabel: (action) => bindings.labelFor(action),
    message: (text, opts) => hudMessages.push(text, opts),
  });
  bus.on('level:respawn', () => hudMessages.push(t('hud.msg.checkpoint'), { key: 'respawn' }));
  bus.on('player:revived', () => hudMessages.push(t('hud.msg.revived'), { key: 'respawn' }));
  bus.on('storage:status', ({ persistent }) =>
    hudMessages.push(t(persistent ? 'hud.msg.storageBack' : 'hud.msg.storageLost'), { key: 'storage', tone: persistent ? 'good' : 'warn', duration: 5 }),
  );
  onPlayerRespawn = () => {
    const lvl = currentDataLevel();
    const cp = health.config.respawnAt === 'checkpoint' && lvl ? lvl.nearestCheckpoint(player.position) : null;
    // Boss 戰失敗：在競技場入口重生（M3-04）。
    const boss = bossHandles.system.consumeRespawn();
    // M4-05：任務中在最後到達的檢查點重生（剛走進來的門內側；競技場內是競技場入口）。
    const missionCp = missionHandles?.respawnPoint() ?? null;
    const target = boss
      ? { pos: new THREE.Vector3(boss.pos[0], boss.pos[1], boss.pos[2]), yaw: THREE.MathUtils.degToRad(boss.yaw) }
      : missionCp
        ? { pos: new THREE.Vector3(missionCp.pos[0], missionCp.pos[1], missionCp.pos[2]), yaw: THREE.MathUtils.degToRad(missionCp.yaw) }
        : cp && lvl
          ? lvl.checkpointSpawn(cp)
          : (levels.current?.getSpawn() ?? spawn);
    if (player.enabled) player.respawn(target);
    ballistics.clear();
    targets.clearBolts();
    enemies.onPlayerRespawn();
    damageOverlay.clear();
  };
  bus.on('level:unloaded', () => {
    damageNumbers.clear();
    damageOverlay.clear();
  });
  // 受擊鏡頭：震動、往遠離攻擊方向傾斜、色差（數值在 FEEDBACK_CONFIG.camera）。
  bus.on('player:damaged', (e) => {
    const c = feedback.camera;
    const trauma = hitTrauma(e.amount, e.shieldBroken, c);
    if (trauma > 0) cameraRig.addTrauma(trauma);
    const a = damageIndicatorAngle(input.view.viewYaw, player.position.x, player.position.z, e.sourcePos.x, e.sourcePos.z);
    if (c.rollDeg > 0) cameraRig.addRollImpulse(Math.sin(a) * c.rollDeg);
    if (e.blocked) return;
    if (e.shieldBroken) postfx.pulseAberration(c.shieldBreakAberration, c.shieldBreakAberrationTime);
    else if (e.healthDamage > 0) postfx.pulseAberration(Math.min(1, c.aberration + e.healthDamage * c.aberrationPerDamage), c.aberrationTime);
  });
  // 擊殺特效：無人機碎開、假人頭部火花。
  const up = { x: 0, y: 1, z: 0 };
  bus.on('target:killed', (e) => {
    if (e.kind === 'drone' || e.kind === 'enemy') {
      // 敵人的擊殺依死因（CombatFx；M7-17）；訓練場的無人機沒有殘骸，用一般的那一種。
      if (e.kind === 'drone') vfxSystem.play('kill.plain', { pos: e.point, scale: 1.1 });
      cameraRig.addTraumaAt(e.point, feedback.camera.droneKillTrauma, targets.config.drone.explosionRadius * 6);
    } else {
      weaponFx.spawnImpact(e.point, up, 'metal', { scale: 2.5, decal: false });
    }
  });
  // 敵人範圍重擊落地（M3-01）：地面衝擊（不留焦痕）與鏡頭震動。
  bus.on('enemy:slam', (e) => {
    weaponFx.spawnExplosion(e.position, up, e.radius * 0.35, { scorch: false, hostile: true });
    cameraRig.addTraumaAt(e.position, e.hitPlayer ? 0.55 : 0.35, e.radius * 3);
  });
  // 手雷與火箭爆炸（M3-02）：爆炸（不留焦痕；命中玩家時鏡頭震動較大）。
  bus.on('enemy:ordnance', (e) => {
    if (e.phase !== 'detonate') return;
    weaponFx.spawnExplosion(e.position, up, e.radius * 0.45, { scorch: false, hostile: true });
    cameraRig.addTraumaAt(e.position, e.hitPlayer ? 0.5 : 0.3, e.radius * 4);
  });
  // 堡壘的正面能量盾擋下子彈：藍色能量火花。
  bus.on('enemy:blocked', (e) => {
    weaponFx.spawnImpact(e.point, e.normal, 'energy', { color: BULWARK_SHIELD, decal: false, scale: 0.8 });
  });
  // 跳撲與俯衝落點：小塵土。
  bus.on('enemy:dive', (e) => {
    if (e.phase === 'hit') weaponFx.spawnImpact(e.position, up, 'metal', { scale: 1.2, decal: false });
  });
  // 敵方子彈的命中特效（威脅色的火花、不留彈孔）。
  bus.on('enemy:projectile', (e) => {
    if (e.phase === 'expire') return;
    weaponFx.spawnImpact(e.position, e.normal, 'energy', {
      color: roleHex('threat'),
      decal: false,
      scale: e.phase === 'hitPlayer' ? 0.6 : 1.2,
    });
  });
  game.addSystem(lighting);
  game.addSystem(sky);
  game.addSystem(vista);
  game.addSystem(atmosphere);
  game.addSystem(renderFx);
  // 扭曲（M7-03）：持續中的來源，以及不受扭曲影響的敵方預警。
  bindDistortionSources(renderFx.world.distortionField, { camera, molten: () => forgeHazards.moltenZones });
  // 預警的材質和特效工具箱共用深度、鏡頭與角色色（M7-19）；要在遮罩與第一次編譯之前接好。
  vfxSystem.share(enemyVisuals.telegraphs.gfx.material);
  renderFx.world.protect(enemyVisuals.telegraphs.mesh);
  // 敵方預警和特效畫在同一個場景：一定蓋在自己的煙與光上面（M7-06）。
  vfxSystem.adopt(enemyVisuals.telegraphs.mesh);
  enemyVisuals.telegraphs.camera = camera;
  enemyVisuals.telegraphs.getDetail = () => vfxSystem.quality !== 'low';
  game.addSystem({
    name: 'materials',
    order: SystemOrder.fx,
    render(_alpha, frame) {
      library.update(frame.realDt);
    },
  });
  // 整組在視野外的小物件（寶箱、任務物件、精英象徵物）不送去繪製。
  game.addSystem({ name: 'cullProps', order: SystemOrder.render - 1, render: () => cullProps(camera) });
  game.addSystem(postfx);
  game.addSystem(stats);
  game.addSystem(panel);
  game.addSystem(levelDebug);

  // ── 調參面板 ─────────────────────────────────────────
  panel.bindConfig('核心/主迴圈', game.loop, {
    timeScale: { label: '時間倍率', min: 0, max: 2, step: 0.05, description: '慢動作倍率（0 = 凍結模擬）' },
  });
  panel.bindConfig('核心/主迴圈', game.loop.config, {
    hz: { label: '模擬頻率 Hz', min: 30, max: 240, step: 1, description: '固定步長模擬頻率，預設 120' },
    maxFrameDt: { label: '單畫面 dt 上限', min: 0.02, max: 0.5, step: 0.01, description: '秒；切分頁回來不爆衝' },
    maxStepsPerFrame: { label: '每畫面步數上限', min: 1, max: 16, step: 1, description: '防死亡螺旋' },
  });
  panel.bindConfig('核心/主迴圈', game.loop, {
    stepCount: { label: '累計步數', readonly: true },
    droppedTime: { label: '捨棄時間 s', readonly: true },
  });
  panel.bindConfig(
    '核心/畫面',
    VIEWPORT_CONFIG,
    { maxPixelRatio: { label: '像素比硬上限', min: 0.5, max: 4, step: 0.25, description: '開發用；玩家的上限在「視覺/畫質預設」與設定頁的「解析度」' } },
    { onChange: () => viewport.refresh() },
  );
  const settingsCopy: Settings = { ...settings.value };
  const settingsBinding = panel.bindConfig('設定', settingsCopy, settingsPanelSchema(), {
    onChange: (key, value) => {
      // 面板跟著設定更新時，滑桿會把值對齊步進再送回來（0.2 → 0.19999999999999996）：同一個值不寫回。
      const now = settings.get(key);
      if (typeof value === 'number' && typeof now === 'number' && Math.abs(value - now) < 1e-9) return;
      settings.update({ [key]: value });
    },
  });
  settings.onChange((s) => {
    Object.assign(settingsCopy, s);
    settingsBinding.refresh();
  });
  // 物理、自由相機與灰盒外觀：可調數值。
  panel.bindConfig(
    '物理',
    PHYSICS_CONFIG,
    {
      worldGravityY: {
        label: '世界重力 y',
        min: -40,
        max: 0,
        step: 0.1,
        description: 'm/s²；只影響動態物件，玩家用自訂重力（M1-05）',
      },
      solverIterations: { label: '求解迭代', min: 1, max: 16, step: 1 },
    },
    { onChange: () => physics.applyConfig() },
  );
  panel.bindConfig('物理', physics, { stepCount: { label: '累計步數', readonly: true } });
  panel.bindConfig('自由相機', FREE_CAMERA_CONFIG, {
    speed: { label: '速度 m/s', min: 1, max: 60, step: 0.5 },
    boostMultiplier: { label: 'Shift 倍率', min: 1, max: 10, step: 0.1 },
    responsiveness: { label: '跟手程度', min: 1, max: 40, step: 0.5, description: '速度平滑的倒數時間常數（1/s）' },
    eyeHeight: { label: '眼高 m', min: 0.5, max: 3, step: 0.05 },
  });
  const flyState = { enabled: false };
  panel.bindConfig(
    '自由相機',
    flyState,
    { enabled: { label: '啟用（穿牆飛行）', description: '除錯用：停用玩家控制器，改用自由飛行相機' } },
    { onChange: (_k, v) => setFlying(Boolean(v)) },
  );
  // 移動（M1-05～M1-07）：所有 MovementConfig 參數（含能力開關）與監看；除錯顯示牆面／邊緣偵測射線。
  game.addSystem(bindMovementPanel(panel, player));
  const movementDebug = new MovementDebug({ scene, player, panel });
  game.addSystem(movementDebug);
  game.addSystem(
    bindAiPanel({
      panel,
      manager: enemies,
      defs: ENEMY_ROSTER,
      stressMix: STRESS_MIX,
      squads: ENEMY_SQUADS.map((q) => ({ name: q.name, spawn: (a: AiSpawnArea) => void spawnSquad(enemies, squadDefs(q), a, aiRng, player.position) })),
      getArea: aiArea,
      getPlayerFeet: () => (player.enabled ? player.position : null),
      rebuildNav,
      getDodges: () => health.dodges,
    }),
  );
  // 抓鉤繩索（M1-07）。
  const grappleRope = new GrappleRope({ scene, player, camera, panel, getBloomThreshold: () => postfx.config.bloomThreshold });
  game.addSystem(grappleRope);
  // 速度線與調參面板「鏡頭」（M1-08）。
  const speedLines = new SpeedLines({
    scene,
    camera,
    getSpeed: () => (player.enabled ? player.state.speed : null),
    isEnabled: () => settings.get('speedLines') && !settings.get('reduceMotion'),
  });
  game.addSystem(speedLines);
  // 移動技的特效（M7-18）：腳下與身後。
  const DOWN = { x: 0, y: -1, z: 0 };
  const moveCam = { position: camera.position, forward: (o: { x: number; y: number; z: number }): void => void ((o.x = -camera.matrixWorld.elements[8]!), (o.y = -camera.matrixWorld.elements[9]!), (o.z = -camera.matrixWorld.elements[10]!)) };
  const movementFx = new MovementFx({ bus, vfx: vfxSystem, player, getCamera: () => moveCam, decals: weaponFx, groundBelow: (p, max) => physics.raycast({ x: p.x, y: p.y + 0.1, z: p.z }, DOWN, max + 0.1)?.distance ?? Infinity });
  game.addSystem(movementFx);
  panel.bindConfig('移動/特效（視覺）', movementFx.config, MOVEMENT_FX_PANEL);
  game.addSystem(bindCameraPanel(panel, cameraRig, speedLines));
  // 武器（M1-10）：目前手持武器的所有欄位、系統參數、監看、匯出 JSON。
  const weaponPanel = bindWeaponPanel({ panel, weapons, bus });
  game.addSystem(weaponPanel);
  // 生成器（M2-01）：指定條件生成武器並裝備、批次看分佈、稀有度權重與等級曲線。
  const lootPanel = bindLootPanel({ panel, weapons });
  game.addSystem(lootPanel);
  // 武器表現（M1-11）：viewmodel 擺位與動畫、特效、準星、監看與測試。
  game.addSystem(bindPresentationPanel({ panel, viewmodel, fx: weaponFx, crosshair, camera }));
  // 戰鬥（M1-12）：靶標、無人機、玩家生命與無敵模式、命中回饋、DPS 計、測試按鈕。
  const combatPanel = bindCombatPanel({
    panel,
    bus,
    targets,
    health,
    feedback,
    getDronesEnabled: () => settings.get('trainingDrones'),
    setDronesEnabled: (on) => settings.set('trainingDrones', on),
    getPlayerCenter: () => health.getCenter({ x: 0, y: 0, z: 0 }),
    getYaw: () => input.view.viewYaw,
  });
  game.addSystem(combatPanel);
  // 元素、防禦層與狀態效果（M2-02）。
  game.addSystem(bindElementPanel({ panel, status: statusEffects, targets, fx: combatFx }));
  // ── 音效（M1-13）──────────────────────────────────────
  // AudioContext 在玩家第一次操作（點擊、按鍵）時才建立；Web Audio 不可用時以靜音進行。各系統只發事件，由 AudioEventBinder 轉成音效。
  const audio = new AudioEngine({ config: AUDIO_CONFIG });
  const applyVolumes = (s: Readonly<Settings>): void =>
    audio.setVolumes({ master: s.masterVolume, sfx: s.sfxVolume, ui: s.uiVolume, music: s.musicVolume });
  applyVolumes(settings.value);
  settings.onChange((s, changed) => {
    if (changed.some((k) => k === 'masterVolume' || k === 'sfxVolume' || k === 'uiVolume' || k === 'musicVolume')) applyVolumes(s);
  });
  audio.attachUnlock(window);
  const audioHealth = { healthFraction: 1, alive: true };
  const audioEvents = new AudioEventBinder({
    bus,
    sink: audio,
    config: AUDIO_CONFIG.events,
    getWeaponDef: (id) => weapons.slots.find((w) => w?.id === id)?.def,
    getPlayer: () => (player.enabled ? player.state : null),
    getHealth: () => {
      audioHealth.healthFraction = health.healthFraction;
      audioHealth.alive = health.alive;
      return audioHealth;
    },
    getMode: () => game.mode,
    getProjectilePosition: (id, out) => {
      let found = false;
      ballistics.projectiles.forEachActive((p) => {
        if (p.id !== id) return;
        out.x = p.position.x;
        out.y = p.position.y;
        out.z = p.position.z;
        found = true;
      });
      return found;
    },
    getReloadKeys: () => viewmodel.config,
    emitters: AUDIO_CONFIG.voices.emitters,
  });
  game.addSystem(audioEvents);
  // 聽者跟隨相機（CameraRig 在 camera 階段已放好位置與朝向）。
  game.addSystem({
    name: 'audioListener',
    order: SystemOrder.audio,
    render() {
      audio.setListener(camera.position, camera.quaternion);
    },
  });
  const weaponAudios = (): { fire: string; params: Record<string, number> }[] => weapons.slots.flatMap((w) => (w ? [w.def.audio] : []));
  game.addSystem(bindAudioPanel({ panel, engine: audio, weaponAudios }));
  // 音樂（M5-06）：依模式、場景、戰鬥強度與 Boss 階段演奏；時間緩流時悶住但不變速。
  const musicScene = { hub: false, biome: null as string | null };
  const music = new MusicSystem({
    bus,
    engine: audio,
    getMode: () => game.mode,
    getScene: () => {
      if (!levels.current) return null;
      musicScene.hub = levels.current.id === HUB_ID;
      musicScene.biome = currentDataLevel()?.data.biome ?? null;
      return musicScene;
    },
    getTimeScale: () => Math.min(game.loop.timeScale, support?.overdrive.timeScale ?? 1),
    getListener: () => camera.position,
    config: MUSIC_CONFIG,
  });
  game.addSystem(music);
  game.addSystem(bindMusicPanel({ panel, music }));
  // 音效在背景合成，與貼圖及 GPU 編譯重疊。載入完成前仍等候音訊工作結束。
  // 生成的武器沿用原型的開火音色，預渲染 9 種原型即可涵蓋所有掉落武器。
  const audioReady = audio.prerender([...weaponAudios(), ...ALL_ARCHETYPES.map((d) => d.audio)])
    .catch((err: unknown) => console.warn('[shardwake] 音效預渲染失敗，改為靜音', err));
  const musicReady = music.prerender().then((r) => {
    console.info(`[shardwake] 樂器預渲染：${r.samples} 個樣本、${r.seconds.toFixed(1)} s 音訊、${(r.bytes / 1048576).toFixed(1)} MiB、${r.ms.toFixed(0)} ms`);
  }).catch((err: unknown) => console.warn('[shardwake] 樂器預渲染失敗，改為靜音', err));
  // 視覺（M1-09）：畫質預設、後處理、燈光、天空與霧、全息看板、材質；畫質切換與著色器預熱。
  let warmupReport: WarmupReport | null = null;
  let warmupRunning: Promise<void> | null = null;
  // 光源數變了（M7-03）：下一次預熱先釋放舊光源數的程式。
  let releasePrograms = false;
  const warmup = (reason: string): Promise<void> => {
    const run = async (): Promise<void> => {
      // M4-01：立即編譯（畫質切換後的新著色器在下一個畫面之前開始平行編譯，不在 render 時同步卡住）；
      // 程序貼圖還在 Worker 生成時，等完成後再分批上傳一次（著色器已編譯，只剩上傳）。
      const opts = { renderer, scene, camera, renderTarget: postfx.inputBuffer, uploadSliceMs: 12 };
      // 編譯期間暫停畫面（保留上一個畫面），新著色器不會在 render 時同步編譯（切換畫質時的長任務）。
      postfx.holdFrames = true;
      // M7-15：目前 Boss 的外觀（換關卡可能換 Boss）全部顯示一次，登場時不用再編譯或上傳。
      if (!bossHandles.system.active) bossHandles.visuals.warmup(camera.position);
      let report: WarmupReport;
      // 預熱途中生成完的貼圖也要再上傳一次：低畫質的貼圖小，常在編譯完成前就全部生成好，只看 pendingCount 會漏掉（M7-08）。
      const generated = library.textures.generated;
      try {
        const release = releasePrograms;
        releasePrograms = false;
        report = await runWarmup({ ...opts, releasePrograms: release, textures: library.textures.textures() });
      } catch (err) {
        bossHandles.visuals.endWarmup();
        throw err;
      } finally {
        postfx.holdFrames = false;
      }
      if (library.textures.pendingCount > 0 || library.textures.generated !== generated) {
        await library.whenReady();
        const upload = await runWarmup({ ...opts, textures: library.textures.textures() });
        report.ms += upload.ms;
        report.uploadMs = (report.uploadMs ?? 0) + (upload.uploadMs ?? 0);
        report.maxUploadSliceMs = Math.max(report.maxUploadSliceMs ?? 0, upload.maxUploadSliceMs ?? 0);
      }
      // M7-03：著色器與貼圖都好了，拍遠距陰影與環境貼圖。
      renderFx.capture();
      // 陰影深度材質與後處理的全螢幕材質在第一次 render 時編譯：先畫一個畫面。
      // M7-18：特效的實例網格、繩索與原型的碎晶也畫一次，第一次開火、衝刺不用再建立緩衝與繪製狀態。
      const hide = revealForWarmup([
        ...instancedMeshes(weaponFx.root),
        ...instancedMeshes(vfxSystem.scene),
        ...instancedMeshes(viewmodel.scene),
        grappleRope.line,
        grappleRope.head,
        speedLines.mesh,
        // M7-20：光柱與光圈、反射護盾、任務目標的四邊形（第一次開箱、撿取、遇到精英時不用再建立）。
        ...instancedMeshes(loot.spawner.beams.root),
        ...loot.spawner.visuals.root.children,
        ...instancedMeshes(encounterHandles.visuals.root),
        ...(missionHandles ? instancedMeshes(missionHandles.visuals.root) : []),
      ]);
      postfx.draw(0);
      hide();
      if (!bossHandles.system.active) bossHandles.visuals.endWarmup();
      report.programs = renderer.info.programs?.length ?? report.programs;
      warmupReport = report;
      console.info(
        `[shardwake] 著色器預熱（${reason}）：${report.materials} 個材質、${report.textures} 張貼圖、` +
          `${report.programs} 個著色器程式、${report.ms.toFixed(0)} ms`,
      );
    };
    const p = (warmupRunning ?? Promise.resolve()).then(run, run);
    warmupRunning = p;
    return p;
  };
  // ── 解析度（M7-02）：畫質的像素比上限 × 渲染比例 × 動態解析度的倍率。──
  const dynamicResolution = new DynamicResolution();
  const applyResolution = (): void => {
    const q = qualityPreset();
    viewport.setResolution(q.pixelRatioCap, q.renderScale * dynamicResolution.scale);
  };
  const resolutionText = (): string => {
    const d = viewport.drawSize;
    const p = { width: d.width, height: d.height, screenWidth: d.screenWidth, screenHeight: d.screenHeight };
    const scale = dynamicResolution.scale;
    return scale < 1 ? t('settings.drawSizeScaled', { ...p, percent: Math.round(scale * 100) }) : t('settings.drawSize', p);
  };
  let targetMs = targetFrameMs(settings.get('targetFps'));
  postfx.gpuTimer.enabled = targetMs !== null;
  const onGpuTime = (ms: number, tag: number): void => {
    if (benchmark?.active) benchmark.runner.gpuSample(ms, tag);
    else if (game.mode === 'playing' && !sceneFlow.busy) dynamicResolution.sample('gpu', ms);
  };
  /** 每畫面開始時（繪製之前改尺寸，畫面不會閃）。 */
  const updateResolution = (dt: number): void => {
    postfx.gpuTimer.poll(onGpuTime);
    if (targetMs === null || benchmarking() || game.mode !== 'playing' || sceneFlow.busy || postfx.holdFrames) return;
    if (!postfx.gpuTimer.supported) dynamicResolution.sample('interval', dt * 1000);
    // 有預警中的攻擊時不調整：重新配置緩衝可能讓那個畫面慢一點。
    if (dynamicResolution.update(dt, targetMs, (enemies.visuals?.telegraphs.count ?? 0) > 0)) applyResolution();
  };
  // 低畫質省略掉落物的落地波紋與精英的殘影、電弧（M7-20）；形狀與顏色不變。
  const applyPropDetail = (): void => {
    const on = coverMode || settings.get('quality') !== 'low';
    loot.spawner.beams.setDetail(on);
    encounterHandles.visuals.detail = on;
    if (missionHandles) missionHandles.visuals.detail = on;
  };
  const applyQuality = (): void => {
    const q = qualityPreset();
    applyResolution();
    lighting.applyQuality(q);
    postfx.applyQuality(q);
    if (renderFx.applyQuality(q)) releasePrograms = true;
    // M4-01：貼圖解析度、anisotropy 與細節層；以新解析度在背景重新生成，完成後預熱（上傳）。
    library.applyQuality(q);
    // M7-04：遺跡構件的密度與細節改變時重建（預熱前）。
    if (setRuinQuality(q)) currentDataLevel()?.decor?.rebuild();
    vista.applyQuality(settings.get('quality'));
    enemyVisuals.setDetail(ENEMY_DETAIL[settings.get('quality')]);
    applyPropDetail();
    applyVfxContext();
    void warmup('切換畫質');
    void vfxSystem.textures.request(settings.get('quality'));
  };
  // 減少動態：關閉扭曲；減少閃光：關閉鏡頭光暈（M7-03）。
  const applyComfort = (): void => {
    renderFx.world.reduceMotion = settings.get('reduceMotion');
    sky.still = settings.get('reduceMotion');
    renderFx.reduceFlashes = settings.get('reduceFlashes');
    // 破旗與垂藤停住（M7-05）。
    SURFACE_SHARED.swWind.value.x = settings.get('reduceMotion') ? 0 : 1;
    applyVfxContext();
  };
  applyComfort();
  settings.onChange((s, changed) => {
    if (changed.includes('targetFps')) {
      targetMs = targetFrameMs(s.targetFps);
      postfx.gpuTimer.enabled = targetMs !== null;
    }
    if (changed.includes('targetFps') || changed.some((k) => (QUALITY_SETTING_KEYS as readonly string[]).includes(k))) dynamicResolution.reset();
    // 只改解析度時不需要重新生成貼圖與預熱。
    if (changed.some((k) => k !== 'resolution' && k !== 'renderScale' && (QUALITY_SETTING_KEYS as readonly string[]).includes(k))) applyQuality();
    else if (changed.some((k) => k === 'resolution' || k === 'renderScale' || k === 'targetFps')) applyResolution();
    if (changed.includes('brightness')) postfx.setExposureEv(s.brightness);
    applyComfort();
    if (changed.includes('chromaticAberration')) {
      postfx.aberrationEnabled = s.chromaticAberration;
      if (!s.chromaticAberration) postfx.aberration.clear();
    }
  });
  bus.on('player:dash', () => postfx.pulseAberration(postfx.config.dashAberration, postfx.config.dashAberrationTime));
  // 色調檔（M2-00）：預設「晴空」；調參面板「視覺/色調檔」可切換「夜間」對照，並有亮度定標監看。
  // 切換時只改 uniform、數值與貼圖內容（燈光數量、霧的種類、色調映射模式固定），不會觸發新的著色器編譯。
  const look = new LookController({
    scene,
    lighting,
    sky,
    postfx,
    library,
    environment: ENVIRONMENT_CONFIG,
    atmosphere,
    vista: () => vista.objects(),
    onApplied: () => {
      renderFx.invalidate();
      setWardenTone(look.profileId);
    },
    speedLines,
    rope: grappleRope,
    targets: targets.visuals,
    viewmodel,
    onTexturesChanged: () => void warmup('色調檔'),
  });
  // M4-02：錨點站用「錨點站」色調檔（氣態巨星在觀景窗正前方、柔和的頂光），其他關卡用晴空；調參面板手動切換的檔案在換關卡時重設。
  // M4-03：帶生態區的關卡（房間模組、之後的任務地圖）用生態區的色調檔（晴空市區）。
  const lookFor = (id: string | null): string => {
    // M7-13：錨點站的時段看上一次任務的結果（成功 = 日出、失敗或撤退 = 黃昏、還沒出過任務 = 正午）。
    if (id === HUB_ID) return stationLook(missionHandles?.debrief()?.result ?? null);
    // M6-04：任務地圖依種子帶自己的天候與時段（data.look）。
    const data = currentDataLevel()?.data;
    // M7-08：抽中史詩天候時用它的外觀。
    return levelLook(data) ?? biomeOf(data?.biome)?.look ?? 'daylight';
  };
  look.register(COOLANT_LOOK);
  look.register(FORGE_LOOK);
  look.register(GARDEN_LOOK);
  for (const list of Object.values(BIOME_LOOKS)) for (const p of list.slice(1)) look.register(p);
  for (const { look: p } of Object.values(EPIC_LOOKS)) look.register(p);
  for (const p of [STATION_LOOKS.dawn, STATION_LOOKS.dusk]) look.register(p);
  vista.attach();
  if (!look.setProfile(lookFor(level.id), vista.heading)) look.apply();
  bus.on('level:loaded', ({ id }) => {
    // 主角的方位：太陽、巨星、碎晶環與裂紋一起轉（M7-08）。
    look.setProfile(lookFor(id), vista.heading);
    atmosphere.resetIndoor();
  });
  game.addSystem(
    bindVisualPanel({
      look,
      panel,
      postfx,
      lighting,
      sky,
      library,
      scene,
      renderer,
      environment: ENVIRONMENT_CONFIG,
      getQualityLevel: () => settings.get('quality'),
      applyQuality,
      renderFx,
      atmosphere,
      warmup: () => void warmup('手動'),
      getWarmupReport: () => warmupReport,
      getResolutionText: resolutionText,
    }),
  );
  bindVistaPanel(panel, { vista, look, renderFx });

  // 輸入：可調數值與監看。
  panel.bindConfig('輸入/滑鼠', INPUT_CONFIG, {
    degreesPerCount: {
      label: '每 count 角度',
      min: 0.001,
      max: 0.1,
      step: 0.001,
      description: '度／count × 靈敏度；Source／Apex 尺度 0.022',
    },
    pitchLimitDeg: { label: 'pitch 上限°', min: 60, max: 89.9, step: 0.1 },
    preferRawInput: { label: '原始輸入', description: '鎖定時要求 unadjustedMovement（下次鎖定生效）' },
    spikeThreshold: {
      label: '跳動門檻',
      min: 0,
      max: 3000,
      step: 10,
      description: '一般鎖定時，單一事件超過此 count 且前一事件不大就丟棄；0 = 停用',
    },
    spikeNeighborRatio: { label: '連續甩動比例', min: 0, max: 1, step: 0.05 },
    spikeFilterRaw: { label: '原始輸入也過濾' },
  });
  panel.bindConfig('輸入/滾輪與鎖定', INPUT_CONFIG, {
    wheelNotchPx: { label: '滾輪一格 px', min: 1, max: 400, step: 1 },
    wheelLinePx: { label: '每行 px', min: 1, max: 100, step: 1 },
    wheelPagePx: { label: '每頁 px', min: 100, max: 2000, step: 10 },
    wheelResetMs: { label: '滾輪重設 ms', min: 0, max: 2000, step: 10 },
    relockCooldownMs: { label: '重新鎖定冷卻 ms', min: 0, max: 3000, step: 50, description: '只影響提示文字' },
  });
  const inputMonitor = { locked: false, raw: false, yaw: 0, pitch: 0, cm360: 0, move: '0, 0', held: '', spikes: 0 };
  panel.bindConfig('輸入/監看', inputMonitor, {
    locked: { label: '已鎖定', readonly: true },
    raw: { label: '原始輸入', readonly: true },
    yaw: { label: 'yaw°', readonly: true },
    pitch: { label: 'pitch°', readonly: true },
    cm360: { label: 'cm/360', readonly: true },
    move: { label: '移動', readonly: true },
    held: { label: '按住', readonly: true },
    spikes: { label: '丟棄跳動', readonly: true },
  });
  game.addSystem({
    name: 'inputMonitor',
    order: SystemOrder.debug,
    update() {
      if (!panel.isOpen) return;
      const f = input.frame;
      inputMonitor.locked = pointerLock.locked;
      inputMonitor.raw = pointerLock.rawInput;
      inputMonitor.yaw = THREE.MathUtils.radToDeg(input.view.viewYaw);
      inputMonitor.pitch = THREE.MathUtils.radToDeg(input.view.viewPitch);
      inputMonitor.cm360 = cmPer360(settings.get('sensitivity'), settings.get('mouseDpi'));
      inputMonitor.move = `${f.move.x.toFixed(2)}, ${f.move.y.toFixed(2)}`;
      inputMonitor.held = actionsInMask(f.held).join(' ');
      inputMonitor.spikes = input.mouse.spikeFilter.dropped;
    },
  });

  // ── 模式、選單與生命週期（M1-14）──────────────────────
  const lifecycle = new Lifecycle({ bus, onAutoPause: (reason) => game.pause(reason) });
  document.documentElement.dataset.swEmbedded = String(lifecycle.embedded);
  bus.on('lifecycle:visibility', ({ hidden }) => {
    // 回到分頁時重設時脈與 FPS 取樣，避免把離開的時間算進第一個畫面。
    if (!hidden) {
      game.resetClock();
      stats.sampler.reset();
    }
  });

  // 訓練場的重設：重新開始訓練、返回標題後再開始（新的一局）。
  const resetPlayerTo = (target: { pos: THREE.Vector3; yaw: number }): void => {
    if (freeCam.enabled) {
      flyState.enabled = false;
      setFlying(false);
    }
    player.respawn(target);
    ballistics.clear();
    targets.clearBolts();
    enemies.bolts.clear();
    damageOverlay.clear();
  };
  const restartTraining = (): void => {
    resetPlayerTo(levels.current?.getSpawn() ?? spawn);
    health.reset();
    encounterHandles.encounters.stop();
    encounterHandles.effects.clear();
    bossHandles.system.reset();
    enemies.clear();
    targets.resetAll();
    targets.dps.reset();
    for (const w of weapons.slots) w?.reset(weapons.time);
    if (weapons.activeSlot !== 0) weapons.selectSlot(0);
    weaponFx.clear();
    damageNumbers.clear();
    loot.reset();
    support?.reset();
    hud.reset();
    tools.trial.reset();
  };
  // ── 調校工具（M1-15）─────────────────────────────────
  const tools = setupTuningTools({
    game,
    bus,
    storage,
    panel,
    input,
    scene,
    container: app,
    player,
    weapons,
    weaponPanel,
    health,
    targets,
    ballistics,
    getLevel: currentDataLevel,
    isActive: () => game.mode === 'playing' && player.enabled,
    getSettings: () => settings.value,
    setSimSettings: (s) => {
      simSettingsOverride = s ? { ...settings.value, ...s } : null;
    },
    resetPlayerTo,
    teleport: teleportActive,
    clearEffects: () => {
      support?.reset();
      statusEffects.clear();
      damageNumbers.clear();
      damageOverlay.clear();
    },
    hud,
    timer: hudTimer.state,
    messages: hudMessages,
    keyLabel: (action) => bindings.labelFor(action),
    ...(hasHashFlag(location.hash, 'demo') ? { demoClip } : {}),
    gameVersion: GAME_VERSION,
    makeVector: (x, y, z) => new THREE.Vector3(x, y, z),
  });
  /** 回到最近的檢查點（卡住時用）。 */
  const resetPosition = (): void => {
    const lvl = currentDataLevel();
    const cp = lvl ? lvl.nearestCheckpoint(player.position) : null;
    resetPlayerTo(cp && lvl ? lvl.checkpointSpawn(cp) : (levels.current?.getSpawn() ?? spawn));
  };
  // 選單按鈕：開始與繼續都在點擊事件中同步請求滑鼠鎖定（瀏覽器要求使用者手勢）。
  // 場景切換中暫停選單可能開在載入畫面底下（Esc、失焦、手把 Start），鍵盤與手把仍操作得到：會換關卡或移動玩家的按鈕不動作，
  // 否則切換請求會被丟掉，已經出發的任務（深潛、每週挑戰）卻被清成預設的選擇。
  const travelling = (): boolean => {
    if (!sceneFlow.busy) return false;
    hudMessages.push(t('travel.busy'), { key: 'travel', duration: 1.5 });
    return true;
  };
  // 所有會結束本趟任務的暫停選項共用確認畫面。取消時清除原操作。
  let pendingExit: { label: string; act: () => void } | null = null;
  const requestExit = (label: string, act: () => void): void => {
    if (!missionHandles?.flow.inProgress) return act();
    pendingExit = { label, act };
    menu.open('abandon');
  };
  const menuActions: MenuActions = {
    start: () => void lockFlow.click(),
    resume: () => void lockFlow.click(),
    canResumeByKey: () => !lockFlow.useLock || pointerLock.relockWithoutGesture,
    resetPosition: () => {
      if (travelling()) return;
      resetPosition();
      hudMessages.push(t('hud.msg.positionReset'), { key: 'reset' });
      void lockFlow.click();
    },
    restartTraining: () => {
      if (travelling()) return;
      // M4-05：任務地圖 = 同一個種子與選擇重新載入（這一次算放棄）。
      if (levels.current instanceof MissionLevel && missionHandles) {
        requestExit(menuActions.context!().restart, () => {
          void lockFlow.click();
          missionHandles?.restart();
        });
        return;
      }
      if (currentDataLevel()?.id === HUB_ID) resetPlayerTo(levels.current?.getSpawn() ?? spawn);
      else restartTraining();
      const restartedKey =
        currentDataLevel()?.id === HUB_ID ? 'hud.msg.hubRestarted' : levels.current instanceof RoomLevel ? 'hud.msg.roomRestarted' : levels.current instanceof MissionLevel ? 'hud.msg.missionRestarted' : 'hud.msg.trainingRestarted';
      hudMessages.push(t(restartedKey), { key: 'reset', tone: 'good' });
      void lockFlow.click();
    },
    toTitle: () => {
      if (travelling()) return;
      // M4-05：任務中返回標題 = 放棄（不顯示結算），回到錨點站。
      const inMission = levels.current instanceof MissionLevel;
      requestExit(t('menu.toTitle'), () => {
        if (inMission) missionHandles?.abandonQuietly();
        game.setMode('title');
        if (inMission) travelTo('hub');
      });
    },
    abandon: () => requestExit(t('abandon.confirm'), () => missionHandles?.abandon()),
    startTimeTrial: () => {
      if (travelling()) return;
      tools.restartCourse();
      void lockFlow.click();
    },
    // M4-02：錨點站 ↔ 訓練室（暫停選單的按鈕；文字與計時賽按鈕依目前關卡）。
    travel: () => {
      if (travelling()) return;
      const here = sceneFlow.here;
      const to: TravelTarget = here === 'hub' ? 'training' : 'hub';
      // M4-05：任務中回到錨點站 = 放棄（不顯示結算）。
      requestExit(menuActions.context!().travel ?? t('menu.travelHub'), () => {
        if (missionOfTarget(here) !== null) missionHandles?.abandonQuietly();
        void lockFlow.click();
        travelTo(to, here === 'training' ? 'from-training' : undefined);
      });
    },
    context: () => {
      const here = sceneFlow.here;
      const room = roomOfTarget(here) !== null;
      const mission = missionOfTarget(here) !== null;
      // M5-03：深潛途中離開或重來會失去獎金池，按鈕上寫明。
      const dive = mission && endgame.delve.state === 'layer';
      return {
        travel: dive ? t('menu.travelHubDelve') : here === 'hub' ? t('menu.travelTraining') : here === 'training' || room || mission ? t('menu.travelHub') : null,
        restart: here === 'hub' ? t('menu.restartHub') : room ? t('menu.restartRoom') : dive ? t('menu.restartDelve') : mission ? t('menu.restartMission') : t('menu.restartTraining'),
        timeTrial: here !== 'hub' && !room && !mission,
        abandon: mission && Boolean(missionHandles?.flow.inProgress),
      };
    },
  };
  const fullscreen = new FullscreenControl({ embedded: lifecycle.embedded });
  const statusState: MenuStatusState = {
    mode: 'boot',
    needsRelock: false,
    lockError: null,
    lockCooldown: false,
    useLock: lockFlow.useLock,
    storagePersistent: true,
    embedded: lifecycle.embedded,
  };
  const menu = new Menu({
    container: app,
    playSound: (id) => void audio.play(id),
    getStatus: () => {
      const s = statusState;
      s.mode = game.mode;
      s.pauseReason = game.pauseReason;
      s.needsRelock = lockFlow.needsRelock && !panel.isOpen && !benchmarking();
      s.lockError = lockFlow.error;
      s.lockCooldown = pointerLock.inCooldown;
      s.storagePersistent = storage.isPersistent;
      s.saveNotice = saveNotice(saveSystem.status);
      s.audioUnavailable = audio.status === 'unavailable';
      return menuStatus(s);
    },
  });
  menu.register(new TitleScreen({ actions: menuActions, fullscreen, version: GAME_VERSION }));
  menu.register(new PauseScreen({ actions: menuActions, fullscreen, version: GAME_VERSION }));
  // ── 平台（M5-05）：選填的 Playroom SDK，排行榜（深潛最深層數）與雲端存檔。標題出現後才在背景連線（下方 platform.start()）。
  const platform = setupPlatform({
    bus,
    save: saveSystem,
    storage,
    panelOpen: panel.isOpen,
    canApply: () => !(levels.current instanceof MissionLevel) && !sceneFlow.busy && !benchmarking(),
    message: (text, opts) => hudMessages.push(text, opts),
  });
  platform.attachMenu(menu);
  game.addSystem(platform.system);
  const savePage = new SavePage({
    save: saveSystem,
    cloud: platform.section,
    summary: () => ({ count: loot.backpack.count, capacity: loot.backpack.config.capacity, credits: loot.backpack.credits }),
  });
  // ── 手把與無障礙（M5-07）────────────────────────────────
  // 手把輸入接到 InputSystem.source（與鍵鼠共用 InputFrame）；選單用焦點導覽操作。無障礙設定改寫各系統的設定資料，預設值下不改動。
  const accessibility = setupAccessibility({
    game,
    bus,
    panel,
    settings,
    storage,
    input,
    tracker: inputDevice,
    lockFlow,
    hudRoot: hud.root,
    menu,
    relayout: () => applyUiLayout(viewport.width, viewport.height),
    onRarityColors: () => {
      loot.spawner.refreshBeams();
      loot.itemCard.reset();
      loot.moduleCard.reset();
    },
    getEye: (out) => (player.enabled && health.alive ? player.eyePosition(1, out) : null),
    findTargets: (eye, range, out) => ballistics.findTargetsNear(eye, range, out as Damageable[], false),
    isVisible: (eye, point, distance) => ballistics.lineOfSight(eye, point, distance),
    toggles: {
      autoFire: () => weapons.active?.def.fire.mode === 'auto',
      jetting: () => player.abilities.jetThisStep,
      grounded: () => player.grounded,
      aimingGrenade: () => support?.grenades.aiming ?? false,
      holdingInteract: () => loot.interaction.state.holding,
      dualInteract: () => loot.interaction.state.focused?.kind === 'loot',
    },
    canInteract: () => loot.interaction.state.focused !== null && loot.interaction.state.inRange,
    audioLocked: () => audio.status === 'locked',
    message: (text, opts) => hudMessages.push(text, opts),
  });
  // 效能測試（M7-02）的結果與「開始」按鈕；流程在場景切換建立之後接上（下方 setupBenchmark）。
  const benchmarkView: BenchmarkView = {
    get result() {
      return benchmark?.view.result ?? null;
    },
    get notice() {
      return benchmark?.view.notice ?? '';
    },
    blocked: () => (benchmark ? benchmark.view.blocked() : t('bench.blocked.busy')),
    start: () => benchmark?.view.start(),
  };
  menu.register(new BenchmarkScreen(benchmarkView));
  const settingsScreen = menu.register(
    new SettingsScreen({ settings, isPersistent: () => storage.isPersistent, drawSizeText: resolutionText, pageExtras: [benchmarkRow(benchmarkView, () => void menu.open('benchmark')), tips.settingsRow], extraPages: [...accessibility.pages, { label: t('settings.tab.save'), page: savePage }] }),
  ) as SettingsScreen;
  const controlsScreen = menu.register(new ControlsScreen({ bindings })) as ControlsScreen;
  menu.register(new HelpScreen(bindings));
  // ── 背包（M2-05）──────────────────────────────────────
  // 開啟：遊玩中按背包鍵 → 以暫停原因 'inventory' 暫停（時間停止、解除滑鼠鎖定、立即存檔），選單根畫面換成背包。
  // 關閉：背包鍵或「關閉並繼續」在使用者操作中請求滑鼠鎖定，成功就繼續遊玩；瀏覽器拒絕（例如剛解除鎖定）時改顯示
  // 一般暫停選單（「點擊繼續」與鎖定失敗的提示），點擊即可繼續。Esc 也走同一條路（M6-01）：滑鼠是遊戲自己解鎖的，
  // 瀏覽器允許不經使用者手勢重新鎖定；不允許時同樣落到暫停選單。
  const openInventory = (): boolean => (game.mode === 'playing' ? game.pause('inventory') : false);
  // 關閉以自己的根畫面顯示的介面（背包 M2-05；錨點站的軍需官、倉庫、任務終端 M4-02）：同一套重新鎖定流程。
  const closeScreenFor = (reason: 'inventory' | HubScreen | 'debrief' | 'skills', relock: boolean): void => {
    if (game.mode !== 'paused' || game.pauseReason !== reason) return;
    if (!relock) {
      game.setPauseReason('user');
      return;
    }
    if (!lockFlow.useLock) {
      game.resume();
      return;
    }
    void lockFlow.click().then(() => {
      if (game.mode === 'paused' && game.pauseReason === reason) game.setPauseReason('pointerlock');
    });
  };
  const closeInventory = (relock: boolean): void => closeScreenFor('inventory', relock);
  const inventoryScreen = menu.register(
    new InventoryScreen({
      inventory: loot.inventory,
      bindings,
      stats: loot.itemStats,
      previewModule: (slot, item) => gearHandles.preview(slot, item),
      storage: coverMode ? null : storage,
      close: () => closeInventory(true),
      toPause: () => closeInventory(true),
      toSkills: () => openSkills(),
    }),
  ) as InventoryScreen;
  input.onAction('inventory', () => void openInventory());
  // ── 等級與技能樹（M5-01）────────────────────────────────
  // 經驗來自任務（擊毀、階段目標、結算差額）；技能寫入玩家數值的 skill 層與既有的 perk hook。技能樹以暫停原因 'skills' 顯示，
  // 開啟與關閉流程和背包相同（N 開關；從背包也能切過來）。
  const progressionHandles = setupProgression({
    game,
    bus,
    panel,
    hud,
    save: saveSystem,
    stats: playerStats,
    gear: gearHandles.gear,
    weapons,
    missionsXp: () => missionHandles?.progress.xp ?? saveSystem.data.missions?.xp ?? 0,
    credits: loot.backpack,
    message: (text, opts) => hudMessages.push(text, opts),
    keyLabel: () => bindings.labelFor('skills'),
  });
  const openSkills = (): boolean => {
    if (game.mode === 'playing') return game.pause('skills');
    if (game.mode === 'paused' && game.pauseReason === 'inventory') {
      game.setPauseReason('skills');
      return true;
    }
    return false;
  };
  const closeSkills = (relock: boolean): void => closeScreenFor('skills', relock);
  const skillScreen = menu.register(
    new SkillScreen({
      progression: progressionHandles.progression,
      stats: playerStats,
      bindings,
      credits: () => loot.backpack.credits,
      buy: (id) => progressionHandles.buy(id),
      respec: () => progressionHandles.respec(),
      close: () => closeSkills(true),
      toPause: () => closeSkills(true),
    }),
  ) as SkillScreen;
  input.onAction('skills', () => void openSkills());
  // ── 錨點站（M4-02）────────────────────────────────────
  // 倉庫與軍需官（存檔參與者）、站內終端與裝飾；軍需官、倉庫、任務終端以暫停原因 'vendor'／'stash'／'terminal' 暫停並顯示各自的畫面，
  // 關閉流程與背包相同。場景切換（錨點站 ↔ 訓練室）由 SceneFlow 負責：載入畫面、存檔、卸載與重建、出生點、預熱。
  const openHubScreen = (screen: HubScreen): boolean => (game.mode === 'playing' ? game.pause(screen) : false);
  const closeHubScreen = (screen: HubScreen, relock: boolean): void => closeScreenFor(screen, relock);
  // M5-03：難度解鎖、深潛、每週挑戰（endgame/）；軍需官的庫存等級與工坊的強化上限也讀解鎖進度，所以在錨點站之前建立。
  const endgame: Endgame = setupEndgame({
    panel,
    save: saveSystem,
    addShards: (n) => void loot.backpack.addShards(n),
    baseLevel: () => TRAINING_LOOT_CONFIG.level,
    message: (text, opts) => hudMessages.push(text, opts),
  });
  platform.attachEndgame(endgame);
  const workshop = setupWorkshop({
    inventory: loot.inventory,
    weapons,
    toDef: toWeaponDef,
    gear: gearHandles.gear,
    stats: loot.itemStats,
    save: saveSystem,
    unlocked: () => endgame.progress.unlocked,
    panel,
  });
  let travelTo = (_target: TravelTarget, _spawnId?: string, _opts?: { force?: boolean }): void => {};
  const hubHandles = setupHub({
    game,
    bus,
    panel,
    scene,
    physics,
    interaction: loot.interaction,
    save: saveSystem,
    levelId: () => currentDataLevel()?.id ?? null,
    openScreen: openHubScreen,
    travel: (target, spawnId) => travelTo(target, spawnId),
    keyLabel: (action) => bindings.labelFor(action),
    unlockedTiers: () => endgame.progress.unlocked,
    message: (text, opts) => hudMessages.push(text, opts),
    // 任務流程比錨點站晚建立：還沒有時用存檔的預設（晴空市區）。
    selectedBiome: () => missionHandles?.progress.selection.biome ?? 'skyCity',
    bossDefeated: (biome) => (bossHandles.records.peek(BIOME_BOSSES[biome]?.id ?? '')?.kills ?? 0) > 0,
  });
  // M7-13：訓練場的識別教學（三個石台）。
  const lessons = new TrainingLessons({
    vfx: vfxSystem,
    scene,
    active: () => currentDataLevel()?.data.id === TRAINING_GROUND_ID,
    player: () => player.position,
    message: (text) => hudMessages.push(text, { key: 'lesson', duration: 5 }),
  });
  enemies.telegraphHooks.push((tg) => lessons.telegraph(tg));
  game.addSystem({ name: 'lessons', order: SystemOrder.ui, update: (_dt, frame) => lessons.update(frame.realDt) });
  const vendorScreen = menu.register(
    new VendorScreen({
      vendor: hubHandles.vendor,
      backpack: loot.backpack,
      inventory: loot.inventory,
      stats: loot.itemStats,
      bindings,
      close: () => closeHubScreen('vendor', true),
      toPause: () => closeHubScreen('vendor', true),
    }),
  ) as VendorScreen;
  const stashScreen = menu.register(
    new StashScreen({
      stash: hubHandles.stash,
      backpack: loot.backpack,
      inventory: loot.inventory,
      stats: loot.itemStats,
      bindings,
      close: () => closeHubScreen('stash', true),
      toPause: () => closeHubScreen('stash', true),
    }),
  ) as StashScreen;
  const workshopScreen = menu.register(
    new WorkshopScreen({
      workshop,
      inventory: loot.inventory,
      stats: loot.itemStats,
      bindings,
      close: () => closeHubScreen('workshop', true),
      toPause: () => closeHubScreen('workshop', true),
      onCrafted: () => hubHandles.decor.spark(),
    }),
  ) as WorkshopScreen;
  const terminalScreen = menu.register(
    new TerminalScreen({
      bindings,
      missionReturns: () => hubHandles.missionReturns(),
      difficulties: () => ENEMY_DIFFICULTY.tiers.map((x) => x.name),
      config: () => missionHandles!.config,
      selection: () => missionHandles!.progress.selection,
      setSelection: (sel) => missionHandles!.progress.setSelection(sel),
      seed: () => missionHandles!.progress.currentSeed(),
      nextSeed: () => missionHandles!.progress.nextSeed(),
      setSeed: (seed) => missionHandles!.progress.setSeed(seed),
      estimate: (sel) => missionHandles!.estimate(sel),
      record: () => missionHandles!.progress,
      depart: (seed, sel) => {
        closeHubScreen('terminal', true);
        missionHandles!.depart(seed, endgame.progress.clampSelection(sel));
      },
      endgame: {
        unlocked: () => endgame.progress.unlocked,
        delveOpen: endgame.delveOpen,
        delveTiers: () => endgame.config.delve.unlockTiers,
        delveRecord: () => endgame.progress.delve,
        delveFirst: (seed, difficulty) => delveLayer(seed, difficulty, 1, endgame.config.delve).selection,
        rankNote: platform.rankNote,
        departDelve: (seed, difficulty) => {
          if (!endgame.delveOpen()) return;
          closeHubScreen('terminal', true);
          missionHandles!.departDelve(seed, difficulty);
        },
        weekly: endgame.weekly,
        weeklyRecord: () => endgame.progress.weekly,
        departWeekly: () => {
          if (!endgame.weeklyOpen()) return;
          closeHubScreen('terminal', true);
          missionHandles!.departWeekly();
        },
      },
      toTraining: () => {
        closeHubScreen('terminal', true);
        travelTo('training');
      },
      close: () => closeHubScreen('terminal', true),
      toPause: () => closeHubScreen('terminal', true),
    }),
  ) as TerminalScreen;
  const travelName = (target: TravelTarget): string => {
    const room = roomOfTarget(target);
    if (room !== null) return t('room.name', { name: roomParams(room)?.name ?? room });
    const mission = missionOfTarget(target);
    if (mission !== null) {
      const seed = parseSeed(mission) ?? 0;
      // 已在這張地圖上（抵達之後）用地圖自己的生態區；出發前用選擇的。
      const here = levels.current instanceof MissionLevel ? levels.current.mission : null;
      const biome = here?.seed === seed ? here.biome : (missionHandles?.biomeFor(seed) ?? MISSION_DEBUG.biome);
      return t('mission.name', { biome: t(`terminal.mission.biome.${biome}` as StringKey), seed: formatSeed(seed) });
    }
    return target === 'hub' ? HUB_NAME : t('hub.name.training');
  };
  const loadingScreen = new LoadingScreen(app);
  let timeScaleBeforeTravel = 1;
  const sceneFlow = new SceneFlow({
    levels,
    create: (target) => {
      const room = roomOfTarget(target);
      if (room !== null) {
        if (ruinGallery && room === ruinGallery.RUIN_GALLERY_ID) return new ruinGallery.RuinGalleryLevel();
        if (!isBiomeRoom(room)) throw new Error(`未知的房間模組「${room}」`);
        return createRoomLevel(room);
      }
      // M4-04：任務地圖在載入畫面中生成（相同種子完全重現）。
      const mission = missionOfTarget(target);
      if (mission !== null) {
        const seed = parseSeed(mission);
        if (seed === null) throw new Error(`任務種子格式錯誤「${mission}」`);
        // M4-05：任務終端出發時用選擇的難度（其他入口用調參面板「任務生成器」的難度）。
        const lvl = MissionLevel.create(seed, { difficulty: missionHandles?.difficultyFor(seed) ?? MISSION_DEBUG.difficulty, biome: missionHandles?.biomeFor(seed) ?? MISSION_DEBUG.biome });
        console.info(`[shardwake] 任務地圖 ${lvl.mission.seedText}：生成 ${lvl.mission.ms.total.toFixed(1)} ms、${lvl.mission.layout.rooms.length} 間房、${lvl.mission.data.primitives.length} 個基本體`);
        return lvl;
      }
      return target === 'hub' ? new Hub() : new TrainingGround();
    },
    nameOf: travelName,
    targetOf: (id) => {
      if (id === HUB_ID) return 'hub';
      if (id === TRAINING_GROUND_ID) return 'training';
      if (id !== null && (isBiomeRoom(id) || id === ruinGallery?.RUIN_GALLERY_ID)) return `room:${id}`;
      const seed = missionSeedOfLevel(id);
      return seed !== null ? `mission:${seedKey(seed)}` : null;
    },
    textures: () => ({ done: library.textures.size - library.textures.pendingCount, total: library.textures.size }),
    saveFlush: () => void saveSystem.flush('level'),
    beforeUnload: () => {
      if (encounterHandles.encounters.active) encounterHandles.encounters.stop();
      encounterHandles.effects.clear();
      bossHandles.system.reset();
      enemies.clear();
      ballistics.clear();
      targets.clearBolts();
      enemies.bolts.clear();
      damageOverlay.clear();
      damageNumbers.clear();
      tools.trial.reset();
    },
    place: (lvl, spawnId) => {
      resetPlayerTo(lvl.getSpawn(spawnId));
      health.reset();
    },
    warmup: () => warmup('關卡'),
    freeze: (on) => {
      if (on) {
        timeScaleBeforeTravel = game.loop.timeScale || 1;
        game.loop.timeScale = 0;
      } else game.loop.timeScale = timeScaleBeforeTravel;
    },
    loading: loadingScreen,
    stageText: (stage, p) =>
      stage === 'textures'
        ? t('travel.stage.textures', { done: p.done ?? 0, total: p.total ?? 0 })
        : t(`travel.stage.${stage}`, { name: p.name }),
    onDone: (r) => {
      console.info(
        `[shardwake] 場景切換 → ${r.to}：${r.ok ? '完成' : `失敗（${r.error ?? ''}）`} ${r.ms.toFixed(0)} ms` +
          `（存檔 ${r.stages.save.toFixed(0)}、載入 ${r.stages.load.toFixed(0)}、預熱 ${r.stages.warmup.toFixed(0)} ms）`,
      );
    },
  });
  travelTo = (target, spawnId, opts) => {
    if (sceneFlow.busy) {
      hudMessages.push(t('travel.busy'), { key: 'travel', duration: 1.5 });
      return;
    }
    sceneFlow
      .travel(target, spawnId, opts)
      .then((r) => {
        if (!r) return;
        if (r.ok) hudMessages.push(t('hud.msg.arrived', { name: sceneFlow.here ? travelName(sceneFlow.here) : '' }), { key: 'travel', tone: 'good', duration: 2.5 });
        else hudMessages.push(t('travel.failed', { error: r.error ?? '' }), { key: 'travel', tone: 'warn', duration: 5 });
      })
      .catch((err: unknown) => {
        document.documentElement.dataset.swBoot = 'error';
        errorScreen.show(classifyError(err));
      });
  };
  // ── 任務流程（M4-05）────────────────────────────────────
  // 任務終端出發 → 任務地圖 → 主要目標 → Boss 戰 → 撤離 → 結算 → 錨點站。結算以暫停原因 'debrief' 顯示（Esc 不關閉；
  // 遊戲因為任何原因回到遊玩中時重新顯示），按鈕：返回錨點站、再挑戰。
  const showDebrief = (): void => {
    // 結算：中斷生效中的超載與飛行中的手雷（M5-02）。
    support?.cancel();
    if (game.mode === 'playing') game.pause('debrief');
    else if (game.mode === 'paused') game.setPauseReason('debrief');
  };
  const leaveDebrief = (go: () => void): void => {
    if (sceneFlow.busy) return;
    if (game.mode === 'paused' && game.pauseReason === 'debrief') closeScreenFor('debrief', true);
    go();
  };
  missionHandles = setupMissionFlow({
    guideOn: () => settings.get('objectiveGuide'),
    endgame,
    game,
    bus,
    panel,
    scene,
    physics,
    interaction: loot.interaction,
    enemies,
    encounters: encounterHandles.encounters,
    stats: playerStats,
    player,
    alive: () => health.alive,
    viewYaw: () => input.view.viewYaw,
    hud,
    save: saveSystem,
    message: (text, opts) => hudMessages.push(text, opts),
    level: () => (levels.current instanceof MissionLevel ? levels.current : null),
    gateMaterial: (id) => library.material(id, levels.current?.id), // 屬於這張任務地圖：離開時一起釋放。
    uvTileMeters: library.uvTileMeters,
    boss: { start: (d, scale) => bossHandles.start(d, scale), stop: () => bossHandles.stop() },
    dropReward: (def, at, difficulty) => {
      const tier = ENEMY_DIFFICULTY.tiers[difficulty];
      for (let i = 0; i < def.rewards.rolls; i++) loot.spawner.drop(def.rewards.source, at, { difficulty, level: TRAINING_LOOT_CONFIG.level + (tier?.levelBonus ?? 0) });
    },
    unclaimedGear: () => loot.backpack.full && loot.spawner.solidCount > 0,
    addCredits: (n) => void loot.backpack.addCredits(n),
    completeMission: () => void hubHandles.completeMission(),
    xp: progressionHandles.xp,
    travel: (target, opts) => travelTo(target as TravelTarget, undefined, opts),
    showDebrief,
  });
  game.addSystem(missionHandles);
  const debriefScreen = menu.register(
    new DebriefScreen({
      data: () => missionHandles?.debrief() ?? null,
      difficultyName: (i) => missionHandles?.difficultyName(i) ?? String(i),
      progress: () => progressionHandles.debrief(),
      endgame: () => endgame.outcome(),
      continueDelve: () => leaveDebrief(() => missionHandles?.continueDelve()),
      toHub: () => leaveDebrief(() => missionHandles?.toHub()),
      retry: () => leaveDebrief(() => missionHandles?.restart()),
    }),
  ) as DebriefScreen;
  menu.register(
    new AbandonScreen({
      label: () => pendingExit?.label ?? t('abandon.confirm'),
      cancel: () => { pendingExit = null; },
      confirm: () => {
        const next = pendingExit;
        pendingExit = null;
        menu.back();
        next?.act();
      },
    }),
  );
  // 結算中遊戲回到遊玩（例如點擊背景重新鎖定）：重新顯示結算。
  game.addSystem({
    name: 'debriefGuard',
    order: SystemOrder.ui,
    update() {
      if (missionHandles?.flow.state !== 'debrief' || sceneFlow.busy) return;
      if (game.mode === 'playing') game.pause('debrief');
      else if (game.mode === 'paused' && game.pauseReason !== 'debrief') game.setPauseReason('debrief');
    },
  });
  // ── 房間模組與生態區（M4-03）──────────────────────────────
  // 生態區執行期：帶 biome 的關卡播放懸浮列車與環境音（風、列車、風鈴、月台廣播）。
  const biomeSystem = new BiomeSystem({
    scene,
    bus,
    getLevel: () => currentDataLevel()?.data ?? null,
    material: (id, owner) => library.material(id, owner),
    audio,
    getListener: () => camera.position,
    timeScale: () => (game.mode === 'playing' ? game.loop.timeScale : 0),
  });
  biomeSystem.attach();
  game.addSystem(biomeSystem);
  // 遠景神像的動態（M7-05）：環繞的機械鳥群與偶爾掉落的碎石；光束的浮塵在交戰中減半。
  const landmarkLife = new LandmarkLife({
    scene,
    bus,
    getLevel: () => currentDataLevel()?.data ?? null,
    material: (id, owner) => library.material(id, owner),
    audio,
    timeScale: () => (game.mode === 'playing' ? game.loop.timeScale : 0),
    reduceMotion: () => settings.get('reduceMotion'),
    visible: () => RUIN_QUALITY.detail > 0,
    onFrame: (step) => {
      if (step > 0) currentDataLevel()?.decor?.animate(step);
      renderFx.world.dust = music.director.state === 'explore' ? 1 : 0.5;
    },
  });
  landmarkLife.attach();
  game.addSystem(landmarkLife);
  // 調參面板「房間模組」：單獨預覽模組（SceneFlow 的 'room:<id>'）、連接點與標記的疊加顯示、驗證與導航網格監看、各項設定。
  const roomPanel = new RoomPanel({
    panel,
    scene,
    levels,
    bus,
    travel: (id) => travelTo(`room:${id}`),
    navReport: () => nav.report,
    onBiomeChange: () => biomeSystem.attach(),
    onLookChange: () => {
      if (look.profileId === 'skyCity') look.setProfile('skyCity');
    },
    onLandmarkDrop: () => landmarkLife.drop(),
  });
  game.addSystem(roomPanel);
  // 調參面板「遺跡/構件」（M7-04）：在樣品間即時調種子、破損與大小。
  ruinGallery?.bindRuinPanel({ panel, level: () => levels.current, travel: () => void travelTo(`room:${ruinGallery.RUIN_GALLERY_ID}`) });
  bindCoolantPanel(panel, {
    onBiomeChange: () => biomeSystem.attach(),
    onLookChange: () => {
      if (look.profileId === COOLANT_LOOK.id) look.setProfile(COOLANT_LOOK.id);
    },
  });
  bindForgePanel(panel, {
    onBiomeChange: () => biomeSystem.attach(),
    onLookChange: () => {
      if (look.profileId === FORGE_LOOK.id) look.setProfile(FORGE_LOOK.id);
    },
  });
  bindGardenPanel(panel, {
    onBiomeChange: () => biomeSystem.attach(),
    onLookChange: () => {
      if (look.profileId === GARDEN_LOOK.id) look.setProfile(GARDEN_LOOK.id);
    },
  });
  // 調參面板「任務生成器」（M4-04）：種子、產生並前往、批次驗證、生成設定、除錯俯瞰圖（面板開著時顯示）。
  const missionPanel = new MissionPanel({
    panel,
    levels,
    container: app,
    travel: (seed) => travelTo(`mission:${seedKey(seed)}`),
    player: () => (player.enabled ? { x: player.position.x, y: player.position.y, z: player.position.z, yaw: input.view.viewYaw } : null),
    startEncounter: (room) => startMissionEncounter(room),
    message: (text) => hudMessages.push(text, { key: 'mission', duration: 3 }),
  });
  game.addSystem(missionPanel);
  // 任務地圖：開始房間的遭遇戰（M4-05 的目標系統會在進入戰鬥區時自動開始；本計畫只提供除錯入口）。
  const startMissionEncounter = (room: number): boolean => {
    const lvl = levels.current;
    if (!(lvl instanceof MissionLevel)) return false;
    const enc = lvl.encounterOf(room);
    if (!enc) return false;
    if (encounterHandles.encounters.active) encounterHandles.encounters.stop();
    return encounterHandles.encounters.start(enc.def, lvl.mission.difficulty, enc.seed) !== null;
  };
  // HUD 角落顯示任務種子（方便分享）。
  hud.add(
    new TextWidget({
      id: 'missionSeed',
      anchor: 'topLeft',
      order: -5,
      className: 'sw-mission-seed',
      read: () => (levels.current instanceof MissionLevel ? t('hud.missionSeed', { seed: levels.current.mission.seedText }) : null),
    }),
  );
  if (bootMission) hudMessages.push(t('hud.msg.missionArrived', { seed: bootMission.mission.seedText }), { key: 'travel', duration: 5 });
  if (bootRoom) hudMessages.push(t('hud.msg.roomPreview', { name: roomParams(bootRoom)!.name }), { key: 'travel', duration: 5 });
  // 背包預熱：標題畫面閒置時先做一次樣式與版面計算（第一次開背包的樣式與字型排版成本先做掉）。
  let inventoryWarm = 0;
  const prewarmInventory = (): void => {
    const run = (): void => {
      if (game.mode === 'playing' && menu.isOpen) return;
      menu.prewarm('inventory');
      // M4-02：錨點站的軍需官與倉庫畫面（同樣的格子與詳細樣式）。
      menu.prewarm('vendor');
      menu.prewarm('stash');
      menu.prewarm('skills');
    };
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    if (ric) ric(run, { timeout: 3000 });
    else setTimeout(run, 500);
  };
  game.addSystem(menu);
  menuBack = () => menu.back();
  let firstStart = true;
  const syncMode = (mode: GameMode): void => {
    document.documentElement.dataset.swMode = mode;
    document.documentElement.dataset.swPause = mode === 'paused' ? (game.pauseReason ?? '') : '';
    menu.nav.syncMode(mode, game.pauseReason);
    hud.setHidden('mode', mode === 'title' || mode === 'boot');
  };
  bus.on('game:pauseReason', () => syncMode(game.mode));
  // 調參面板「背包」：容量、分解換算、擊殺時間的參考目標；測試用按鈕（填滿 60 件、清空）。
  panel.bindConfig('背包/容量與分解', BACKPACK_CONFIG, { capacity: { label: '背包容量', min: 1, max: 200, step: 1 } });
  panel.bindConfig('背包/容量與分解', INVENTORY_CONFIG.salvage, {
    perLevel: { label: '碎片每級加成', min: 0, max: 0.5, step: 0.01 },
    confirmFromTier: { label: '分解確認起始階級', min: 0, max: 6, step: 1, description: '0 普通 … 5 原型；6 = 都不用確認（垃圾不用確認）' },
  });
  panel.bindConfig('背包/分解碎片', INVENTORY_CONFIG.salvage.shards, {
    common: { label: '普通', min: 0, max: 500, step: 1 },
    uncommon: { label: '精良', min: 0, max: 500, step: 1 },
    rare: { label: '稀有', min: 0, max: 500, step: 1 },
    epic: { label: '史詩', min: 0, max: 500, step: 1 },
    legendary: { label: '傳說', min: 0, max: 500, step: 1 },
    prototype: { label: '原型', min: 0, max: 500, step: 1 },
  });
  panel.bindConfig('背包/擊殺時間', INVENTORY_CONFIG, {
    ttkCap: { label: '上限 s', min: 5, max: 600, step: 1 },
    confirmWindow: { label: '確認時間 s', min: 1, max: 10, step: 0.5 },
  });
  for (const target of INVENTORY_CONFIG.ttkTargets) {
    panel.bindConfig(`背包/擊殺時間/${target.name}`, target, {
      shield: { label: '護盾', min: 0, max: 20000, step: 50 },
      armor: { label: '裝甲', min: 0, max: 20000, step: 50 },
      hull: { label: '機體', min: 0, max: 20000, step: 50 },
    }, { onChange: () => loot.itemStats.clear() });
  }
  const inventoryMonitor = { openMs: 0 };
  panel.bindConfig('背包/監看', inventoryMonitor, { openMs: { label: '上次開啟 ms', readonly: true } });
  panel.bindButtons('背包/測試', [
    {
      title: '填滿背包（隨機武器）',
      onClick: () => {
        const bp = loot.backpack;
        let seed = (Date.now() >>> 0) % 100000;
        while (!bp.full) {
          const item = generate({ level: 1 + (seed % 30), seed: seed++ });
          item.acquiredAt = Date.now();
          bp.add(item);
        }
      },
    },
    {
      title: '清空背包（不含武器欄與模組欄）',
      onClick: () => loot.backpack.restore([], loot.backpack.equipped, loot.backpack.credits, loot.backpack.shards, loot.backpack.modules),
    },
  ]);
  game.addSystem({
    name: 'inventoryMonitor',
    order: SystemOrder.debug,
    update() {
      if (panel.isOpen) inventoryMonitor.openMs = Math.round(inventoryScreen.lastOpenMs * 100) / 100;
    },
  });
  bus.on('game:mode', ({ from, to }) => {
    lockFlow.modeChanged(to);
    syncMode(to);
    // 返回標題：下一次開始是新的一局。
    if (to === 'title' && (from === 'playing' || from === 'paused')) restartTraining();
    if (to === 'title' && inventoryWarm++ === 0) prewarmInventory();
    if (to === 'playing' && from === 'title' && firstStart && !benchmarking() && saveSystem.enabled &&
        currentDataLevel()?.id === HUB_ID && !saveSystem.data.missions && !storage.getString('hub-intro:v1')) {
      storage.setString('hub-intro:v1', '1');
      hudMessages.push(t('hub.msg.firstMission'), { key: 'hubIntro', duration: 7 });
    }
    if (to === 'playing' && from === 'title' && firstStart && !benchmarking() && HUD_CONFIG.messages.pauseHintDuration > 0) {
      firstStart = false;
      hudMessages.push(t('hud.msg.pauseHint', { key: bindings.labelFor('pause') }), { key: 'pauseHint', duration: HUD_CONFIG.messages.pauseHintDuration });
    }
  });
  // 調參面板「介面」：HUD 版面與元件數值（不存檔）。
  const relayout = (): void => applyUiLayout(viewport.width, viewport.height);
  panel.bindConfig('介面/HUD 版面', HUD_CONFIG.layout, HUD_LAYOUT_PANEL, { onChange: relayout });
  panel.bindConfig('介面/生命條', HUD_CONFIG.vitals, HUD_VITALS_PANEL);
  panel.bindConfig('介面/能力', HUD_CONFIG.abilities, HUD_ABILITY_PANEL, { onChange: relayout });
  panel.bindConfig('介面/武器', HUD_CONFIG.weapon, HUD_WEAPON_PANEL);
  panel.bindConfig('介面/提示訊息', HUD_CONFIG.messages, HUD_MESSAGE_PANEL);
  panel.bindConfig('介面/提示訊息', HUD_CONFIG, { grappleHintDistance: { label: '可勾取顯示距離' } });
  panel.bindConfig('介面/HUD 版面', HUD_CONFIG, { updateHz: { label: 'HUD 更新 Hz', min: 0, max: 240, step: 1, description: 'DOM 更新頻率；0 = 每畫面（M1-16）' } });

  // 遊玩中未鎖定（開過調參面板）時點擊畫面重新鎖定；選單與調參面板內的點擊不處理（選單按鈕自己處理開始／繼續）。
  app.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || game.mode !== 'playing' || benchmarking()) return;
    if ((e.target as Element | null)?.closest('.sw-debug, .sw-menu')) return;
    void lockFlow.click();
  });
  // ── 效能測試（M7-02）──────────────────────────────────
  benchmark = setupBenchmark({
    container: app,
    ...{ game, bus, renderer, postfx, viewport, settings, input, sceneFlow, weapons, health, audio, player },
    save: saveSystem,
    ammo: ammoPools,
    encounters: encounterHandles.encounters,
    boss: bossHandles,
    resetScene: restartTraining,
    resetResolution: () => {
      if (dynamicResolution.reset()) applyResolution();
    },
    panelOpen: () => panel.isOpen,
    unavailable: () => coverMode || vfx !== null || input.hasFrameSource,
    onDone: (outcome) => {
      postfx.gpuTimer.enabled = targetMs !== null;
      if (!menu.isOpen) return;
      menu.open('settings');
      settingsScreen.showPage('display');
      if (outcome.ok) menu.open('benchmark');
    },
    version: GAME_VERSION,
  });
  // ── 錯誤處理（M1-16）───────────────────────────────────
  // 遊戲迴圈的例外防護：偶發錯誤記錄後繼續，連續 3 個畫面出錯才停止並顯示錯誤畫面（不會凍結在最後一個畫面）。
  const frameGuard = new FrameGuard({
    maxConsecutive: 3,
    onFatal: (err) => {
      renderer.setAnimationLoop(null);
      document.documentElement.dataset.swBoot = 'error';
      errorScreen.show({ ...classifyError(err), kind: 'runtime' });
    },
  });
  // WebGL context lost：暫停、顯示錯誤畫面並等待瀏覽器恢復（three 已在 contextlost 時 preventDefault）；
  // 恢復後重建環境反射（PMREM 是 GPU 產生的貼圖，內容會遺失）並重新預熱，回到暫停選單。重試 = 重新載入。
  let contextLost = false;
  renderer.domElement.addEventListener('webglcontextlost', () => {
    contextLost = true;
    document.documentElement.dataset.swContext = 'lost';
    console.warn('[shardwake] WebGL context lost');
    if (game.mode === 'playing') game.pause('blur');
    errorScreen.show({ kind: 'contextLost', stage: null, detail: 'webglcontextlost' });
  });
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    document.documentElement.dataset.swContext = 'restored';
    console.info('[shardwake] WebGL context 已恢復');
    try {
      const oldEnv = scene.environment;
      setupEnvironment(renderer, scene, ENVIRONMENT_CONFIG);
      if (oldEnv !== renderFx.probes.texture) oldEnv?.dispose();
      viewmodel.scene.environment = scene.environment;
      renderFx.contextRestored(scene.environment);
      vfxSystem.contextRestored();
      contextLost = false;
      postfx.gpuTimer.restore();
      if (errorScreen.kind === 'contextLost') errorScreen.hide();
      hudMessages.push(t('hud.msg.contextRestored'), { key: 'context', tone: 'good' });
      warmup('恢復').catch((err: unknown) => console.warn('[shardwake] 恢復後預熱失敗', err));
    } catch (err) {
      errorScreen.show(classifyError(err, 'contextLost'));
    }
  });

  // #debug 時把核心物件掛到 window，方便主控台與自動化測試檢查。
  const exposeDebug = (): void => {
    if (hasHashFlag(location.hash, 'debug')) {
      const handles = {
        ...{ game, bus, settings, storage, viewport, panel, lifecycle, camera, renderer },
        ...{ input, bindings, pointerLock, lockFlow },
        ...{ physics, levels, freeCam, levelDebug, scene, player, movementDebug, grappleRope, cameraRig, speedLines, movementFx },
        /** 時間緩流的去飽和強度（0 = 沒有；高、極致與低、中兩種路徑取大的）。 */
        slowLook: () => Math.max(SLOW_LOOK.uSlow.value.x, SLOW_LOOK.uSlowFlat.value),
        ...{ postfx, lighting, sky, atmosphere, renderFx, library, look, vista, getWarmupReport: () => warmupReport, warmup },
        ...{ weapons, ballistics, weaponPanel, combat: { registerHitbox, makeHitbox } },
        ...{ loot: { panel: lootPanel, generate, toWeaponDef, ...loot }, ammoPools, actionBit: ACTION_BIT },
        ...{ viewmodel, weaponFx, vfx: vfxSystem, crosshair, scopeOverlay },
        ...{ health, targets, hitConfirm, hitMarker, damageNumbers, damageOverlay, combatPanel, feedback },
        support,
        accessibility,
        ...{ statusEffects, combatFx, affliction, playerStats, gear: gearHandles },
        ...{ audio, audioEvents, audioTools: { renderStress, buildStressScenario }, music, renderMusic },
        ...{ hud, hudTimer, hudMessages, menu, menuActions, settingsScreen, controlsScreen, fullscreen },
        ...{ tools, errorScreen, frameGuard, save: saveSystem, savePage },
        ...{ inventory: loot.inventory, inventoryScreen, openInventory, closeInventory },
        ...{
          hub: {
            ...hubHandles,
            flow: sceneFlow,
            travel: (target: TravelTarget, spawnId?: string) => sceneFlow.travel(target, spawnId),
            loading: loadingScreen,
            vendorScreen,
            stashScreen,
            terminalScreen,
            openScreen: openHubScreen,
            closeScreen: closeHubScreen,
            HUB_ID,
          },
        },
        ...{ encounters: { ...encounterHandles, ENCOUNTERS, encounterById, area: TRAINING_ENCOUNTER_AREA } },
        ...{ boss: Object.defineProperties({}, { ...Object.getOwnPropertyDescriptors(bossHandles), arena: { value: BOSS_ARENA, enumerable: true } }) }, // def 是 getter：不能用展開複製
        ...{
          missions: {
            config: MISSION_GEN_CONFIG,
            debug: MISSION_DEBUG,
            panel: missionPanel,
            generate: (seed: number, biome?: string) => generateMission(seed, biome ? { biome } : {}),
            travel: (seed: number) => sceneFlow.travel(`mission:${seedKey(seed)}`),
            current: () => (levels.current instanceof MissionLevel ? levels.current.mission : null),
            level: () => (levels.current instanceof MissionLevel ? levels.current : null),
            startEncounter: startMissionEncounter,
          },
        },
        ...{ benchmark, dynamicResolution },
        ...{ ruins: { gallery: ruinGallery?.GALLERY_ENTRIES ?? [], quality: RUIN_QUALITY } },
        ...{ endgame, workshop: { ...workshop, screen: workshopScreen }, platform },
        ...{ missionFlow: { ...missionHandles, debriefScreen, terminalScreen } },
        ...{ progression: { ...progressionHandles, screen: skillScreen, open: openSkills, close: closeSkills } },
        ...{ hazards: { ...hazardHandles, forge: forgeHazards, ...gardenHazards, allRoomIds: ALL_ROOM_IDS } },
        ...{ plaza: { config: PLAZA_CONFIG, landmark: PLAZA_LANDMARK } },
        ...{ rooms: { ids: SKY_CITY_ROOM_IDS, params: SKY_CITY_PARAMS, panel: roomPanel, biome: biomeSystem, preview: ROOM_PREVIEW, life: landmarkLife, travel: (id: string) => sceneFlow.travel(`room:${id}`), current: () => (levels.current instanceof RoomLevel ? levels.current.module : null) } },
        ...{ enemies, nav, flyGraph, enemyVisuals, aiDebug, ai: { TEST_ENEMIES, ENEMY_ROSTER, ALL_ENEMY_DEFS, ENEMY_SQUADS, AI_CONFIG, AI_TEST_AREA, spawnInArea, spawnMixed, spawnRoster, spawnSquad: spawnSquadById, area: aiArea, rebuildNav } },
      };
      (globalThis as Record<string, unknown>).__shardwake = handles;
    }
  };
  window.addEventListener('hashchange', exposeDebug);
  exposeDebug();

  // 著色器預熱（M1-09）：相機先放到出生點眼睛位置，編譯場景與預熱清單、上傳貼圖、畫一個畫面，完成後才顯示標題。
  camera.position.set(spawn.pos.x, spawn.pos.y + 1.6, spawn.pos.z);
  camera.rotation.set(0, spawn.yaw, 0, 'YXZ');
  // 預熱失敗也不阻止進入遊戲（著色器改在第一次畫到時編譯，可能短暫卡頓）。
  bootScreen.stage(t('boot.stage.shaders'));
  if (coverMode) {
    // 封面一律用高畫質（不寫入玩家設定）。
    const high = resolveQualityPreset('high');
    lighting.applyQuality(high);
    postfx.applyQuality(high);
    renderFx.applyQuality(high);
    library.applyQuality(high);
  }
  // 程序貼圖仍在 Worker 生成時即可編譯。warmup 會補傳編譯期間完成的貼圖。
  const texturesReady = (async () => {
    const total = library.textures.size;
    while (library.textures.pendingCount > 0) {
      bootScreen.stage(`${t('boot.stage.textures')}（${total - library.textures.pendingCount}／${total}）`);
      await new Promise((r) => setTimeout(r, 50));
    }
    await library.whenReady();
    bootScreen.stage(t('boot.stage.shaders'));
  })();
  // 敵人外觀（M3-01）：每種敵人的網格放一個實例在出生點前方，讓受光、發光與陰影深度的著色器在載入時編譯。
  enemyVisuals.warmupPose({ x: spawn.pos.x - Math.sin(spawn.yaw) * 6, y: spawn.pos.y, z: spawn.pos.z - Math.cos(spawn.yaw) * 6 });
  applyPropDetail();
  // 精英的象徵物與反射護盾（M7-20）：同一個位置畫一組，載入時編譯。
  encounterHandles.visuals.warmup({ x: spawn.pos.x - Math.sin(spawn.yaw) * 6, y: spawn.pos.y + 1.2, z: spawn.pos.z - Math.cos(spawn.yaw) * 6 });
  loot.chests.warmup({ x: spawn.pos.x - Math.sin(spawn.yaw) * 6, y: spawn.pos.y, z: spawn.pos.z - Math.cos(spawn.yaw) * 6 });
  missionHandles?.visuals.warmup({ x: spawn.pos.x - Math.sin(spawn.yaw) * 6, y: spawn.pos.y, z: spawn.pos.z - Math.cos(spawn.yaw) * 6 });
  // HUD 預熱只操作複製的節點，可與場景著色器、程序貼圖及聲音並行。
  const hudReady = async (): Promise<void> => {
    if (coverMode) return;
    damageOverlay.prepare();
    threatIndicators.prepare();
    const ms = await warmupHudEffects({ container: app, hud: hud.root, damage: damageOverlay.root, threats: threatIndicators.root });
    console.info(`[shardwake] HUD 特效預熱：${ms.toFixed(0)} ms`);
  };
  await Promise.all([
    texturesReady,
    warmup('載入').catch((err: unknown) => console.warn('[shardwake] 著色器預熱失敗，改為首次繪製時編譯', err)),
    hudReady(),
  ]);
  enemyVisuals.endWarmup();
  encounterHandles.visuals.endWarmup();
  loot.chests.endWarmup();
  missionHandles?.visuals.endWarmup();
  // 音訊已在背景合成，只有比畫面慢時才會看到這個階段。
  bootScreen.stage(t('boot.stage.audio'));
  await Promise.all([audioReady, musicReady]);
  game.setMode('title');
  syncMode(game.mode);
  // M4-01：之後切換關卡（錨點站、任務地圖）時，新關卡的材質與貼圖載入後重新預熱（著色器變體共用，通常只上傳貼圖）。
  // 場景切換（SceneFlow）自己等預熱完成才關閉載入畫面；其他載入（除錯）在這裡預熱。
  bus.on('level:loaded', () => {
    if (!sceneFlow.busy) void warmup('關卡');
  });
  let lastFrameAt = 0;
  renderer.setAnimationLoop((now: number) => {
    if (contextLost) return;
    frameGuard.run(() => {
      stats.beginFrame();
      panel.beginFrame();
      benchmark?.runner.beginFrame(now);
      updateResolution(lastFrameAt > 0 ? (now - lastFrameAt) / 1000 : 0);
      lastFrameAt = now;
      game.frame(now);
      benchmark?.runner.endFrame(now);
    });
  });

  // 特效的序列圖在開機之後才生成（背景，排在關卡貼圖後面），不影響開機時間。
  void vfxSystem.textures.request(coverMode ? 'high' : settings.get('quality'));
  bootScreen.done();
  document.documentElement.dataset.swBoot = 'ready';
  if (!vfx) platform.start();

  // #demo：載入後直接進入遊玩，用標準參數重播內建錄影（不需要滑鼠鎖定；自動化驗證與截圖用）。
  if (tools.demo) {
    document.documentElement.dataset.swDemo = 'pending';
    window.setTimeout(() => {
      if (game.mode === 'title') game.start();
      if (!tools.startDemo()) console.warn('[shardwake] 示範無法開始');
    }, tools.demo.config.startDelay * 1000);
  }

  // #vfx：特效展示台（M7-01）。
  if (vfx) {
    stats.setVisible(false);
    panel.close();
    game.start();
    await vfx.startVfxStage(
      {
        ...{ container: app, game, bus, renderer, scene, camera, physics, postfx, player, input, actionBit: ACTION_BIT, health, hud, viewmodel, levels, look, library, sky, vista, warmup },
        ...{ weapons, ballistics, weaponFx, combatFx, vfx: vfxSystem, settings, renderFx, statusEffects, support, enemies, ai: { AI_CONFIG }, boss: bossHandles, encounters: encounterHandles },
        hazards: { vents: hazardHandles.vents, forge: forgeHazards, movers: gardenHazards.movers },
        loot,
      },
      hashValue(location.hash, 'vfx'),
    );
  }

  // #cover：封面模式（M1-16）。隱藏 HUD、選單、FPS 與調參面板，固定取景後凍結；右下角「下載封面」。
  if (coverMode) {
    stats.setVisible(false);
    panel.close();
    hud.setHidden('cover', true);
    health.config.invulnerable = true;
    if (game.mode === 'title') game.start();
    const cover = new CoverMode({
      container: app,
      renderNow: () => {
        frameGuard.run(() => game.frame(performance.now()));
        return renderer.domElement;
      },
      place: (cfg) => {
        coverDrones = cfg.drones;
        const v = coverView(cfg);
        if (weapons.activeSlot !== cfg.weaponSlot) weapons.selectSlot(cfg.weaponSlot);
        viewmodel.enabled = cfg.showWeapon;
        player.teleport({ x: cfg.feet[0], y: cfg.feet[1], z: cfg.feet[2] }, v.yaw, v.pitch);
        input.view.set(v.yaw, v.pitch);
      },
      freeze: (frozen) => {
        game.loop.timeScale = frozen ? 0 : 1;
      },
      settle: (seconds) => {
        const hz = game.loop.config.hz;
        const steps = Math.round(seconds * hz);
        for (let i = 0; i < steps; i++) frameGuard.run(() => game.tick(1 / hz));
      },
      setRenderScale: (s) => viewport.setRenderScale(s),
      title: { main: t('game.title'), latin: t('game.titleLatin') },
      downloadLabel: t('cover.download'),
    });
    panel.bindConfig('工具/封面', COVER_CONFIG, COVER_PANEL);
    const feet = COVER_CONFIG.feet;
    const feetProxy = {
      get x(): number { return feet[0]; },
      set x(v: number) { feet[0] = v; },
      get y(): number { return feet[1]; },
      set y(v: number) { feet[1] = v; },
      get z(): number { return feet[2]; },
      set z(v: number) { feet[2] = v; },
    };
    panel.bindConfig('工具/封面', feetProxy, { x: { label: '腳底 x', step: 0.5 }, y: { label: '腳底 y', step: 0.5 }, z: { label: '腳底 z', step: 0.5 } });
    panel.bindButtons('工具/封面', [{ title: '重新取景', onClick: () => void cover.reframe() }, { title: '下載封面', onClick: () => void cover.download() }]);
    (globalThis as Record<string, unknown>).__shardwakeCover = cover;
    await cover.start();
  }
}

// 啟動：錯誤畫面與載入畫面先建立（容器不存在時掛在 body），任何啟動階段失敗都顯示中文錯誤畫面與「重試」，不會白畫面。
const appRoot = document.getElementById('app') ?? document.body;
const bootUi: BootUi = { app: appRoot, bootScreen: new BootScreen(appRoot), errorScreen: new ErrorScreen({ container: appRoot }) };
document.documentElement.dataset.swBoot = 'loading';
bootUi.bootScreen.stage(t('boot.loading'));
const fail = (err: unknown): void => {
  document.documentElement.dataset.swBoot = 'error';
  console.error('[shardwake] 啟動失敗', err);
  bootUi.bootScreen.done();
  bootUi.errorScreen.show(classifyError(err));
};
if (hasHashFlag(location.hash, 'gallery') && hasHashFlag(location.hash, 'enemies')) {
  // #gallery&enemies：守陵者展示（M7-14 開發工具）。
  import('@/tools/enemyGallery')
    .then(({ startEnemyGallery }) => {
      bootUi.bootScreen.done();
      startEnemyGallery(appRoot);
      document.documentElement.dataset.swBoot = 'ready';
    })
    .catch(fail);
} else if (hasHashFlag(location.hash, 'gallery')) {
  // #gallery：槍模展示（M2-01 開發工具；動態載入，不啟動遊戲）。
  import('@/tools/gallery')
    .then(({ startGallery }) => {
      bootUi.bootScreen.done();
      startGallery(appRoot);
      document.documentElement.dataset.swBoot = 'ready';
    })
    .catch(fail);
} else boot(bootUi).catch(fail);
