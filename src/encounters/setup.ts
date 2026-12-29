// 遭遇戰與精英的組裝（M3-03）：EncounterSystem、精英效果（電磁脈衝）、精英外觀（色環、反射護盾、名牌）、HUD、
// 訓練場的「遭遇戰測試」終端、調參面板「遭遇戰」與訊息。main.ts 只呼叫 setupEncounters。
import * as THREE from 'three';
import { ENEMY_DIFFICULTY, difficultyLabel, clampTierIndex } from '@/ai/difficulty';
import { enemyDefById } from '@/ai/enemies/roster';
import type { EnemyManager } from '@/ai/EnemyManager';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type Game } from '@/core/Game';
import type { DebugPanel } from '@/debug/DebugPanel';
import { t } from '@/i18n';
import type { InteractionSystem } from '@/interaction';
import type { Physics, Vec3Like } from '@/physics/Physics';
import type { PlayerStats } from '@/stats/PlayerStats';
import type { Hud } from '@/ui/Hud';
import type { MessageOptions } from '@/ui/hudMath';
import { EncounterWidget } from '@/ui/hud/EncounterWidget';
import { ELITE_AFFIXES, ELITE_AFFIX_IDS, ELITE_BEHAVIOR, ELITE_CONFIG, ELITE_CONFIG_PANEL, rollEliteAffixes, type EliteAffixId } from '@/elites/EliteAffixes';
import { EliteEffects } from '@/elites/EliteEffects';
import { EliteNameplates, NAMEPLATE_PANEL } from '@/elites/EliteNameplates';
import { EliteVisuals, ELITE_VISUAL_PANEL, fallbackSlots } from '@/elites/EliteVisuals';
import { ENCOUNTERS, DIRECTOR_CONFIG, DIRECTOR_PROFILES, SPAWN_RULES } from '@/encounters/encounters';
import type { EncounterDef, EncounterRewards } from '@/encounters/EncounterDef';
import { EncounterSystem, type EncounterRewardContext } from '@/encounters/EncounterSystem';
import { EncounterTerminals } from '@/encounters/Terminals';
import { waveShares } from '@/encounters/budget';
import { spawnPointY, type SpawnArea, type SpawnViewer } from '@/encounters/spawnPoints';
import { Rng } from '@/core/Rng';
import { QueryMask } from '@/physics/groups';

export interface EncounterSetupOptions {
  game: Game;
  bus: EventBus<GameEvents>;
  panel: DebugPanel;
  manager: EnemyManager;
  physics: Physics;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  getSize: () => { width: number; height: number };
  hud: Hud;
  message: (text: string, opts?: MessageOptions) => void;
  interaction: InteractionSystem;
  stats: PlayerStats;
  getPlayer: () => SpawnViewer | null;
  /** 目前關卡的遭遇戰區域與終端（null = 這個關卡沒有）。 */
  getArea: () => SpawnArea | null;
  terminals: () => { encounter: { pos: readonly [number, number, number]; yaw: number }; difficulty: { pos: readonly [number, number, number]; yaw: number } } | null;
  onReward: (rewards: Readonly<EncounterRewards>, at: Readonly<Vec3Like>, ctx: Readonly<EncounterRewardContext>) => void;
}

const INTENSITY_NAME = { low: '低強度', mid: '中強度', high: '高強度' } as const;

export function setupEncounters(o: EncounterSetupOptions) {
  const { bus, panel, manager } = o;
  const encounters = new EncounterSystem({
    manager,
    bus,
    physics: o.physics,
    getPlayer: o.getPlayer,
    getArea: o.getArea,
    onReward: o.onReward,
  });
  o.game.addSystem(encounters);

  const effects = new EliteEffects({ bus, manager, stats: o.stats });
  o.game.addSystem(effects);

  // ── 外觀：象徵物與反射護盾、名牌（DOM，跟著 HUD 隱藏）──
  const visuals = new EliteVisuals();
  o.scene.add(visuals.root);
  visuals.slotsOf = (def) => manager.visuals?.affixSlots(def) ?? fallbackSlots(def);
  bus.on('elite:affix', (ev) => {
    const e = ev.kind === 'blink' && ev.phase === 'start' ? manager.get(ev.id) : undefined;
    if (e) visuals.blinked(e, ev.position);
  });
  // 反射護盾（合攏與展開中）：給新手提示「停火」。
  manager.telegraphHooks.push((tg) => {
    for (const e of manager.enemies) if (e.alive && e.elite && e.elite.reflect !== 'off') tg.saw('hold', e.position);
  });
  const plates = new EliteNameplates({
    container: o.hud.root,
    camera: o.camera,
    getSize: o.getSize,
    isOccluded: (from, to) => {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dz = to.z - from.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < 1e-3) return false;
      dir.x = dx / d;
      dir.y = dy / d;
      dir.z = dz / d;
      return o.physics.raycast(from, dir, Math.max(0, d - 0.8), QueryMask.world) !== null;
    },
  });
  const dir: Vec3Like = { x: 0, y: 0, z: 1 };
  if (plates.root) o.hud.root.insertBefore(plates.root, o.hud.root.firstChild);
  o.game.addSystem({
    name: 'eliteVisuals',
    order: SystemOrder.fx,
    render(alpha, frame) {
      visuals.render(manager.enemies, alpha, frame.simTime, o.camera.position, o.camera.quaternion);
      if (o.hud.visible) plates.render(manager.enemies, alpha, frame.realDt);
      terminals.refresh();
    },
    dispose() {
      visuals.dispose();
      plates.dispose();
      terminals.dispose();
    },
  });

  // ── HUD ──
  o.hud.add(new EncounterWidget(() => encounters.hud));

  // ── 選擇（終端與調參面板共用）──
  const sel = { encounter: ENCOUNTERS[1]?.id ?? ENCOUNTERS[0]!.id, difficulty: 0, seed: 0 };
  const selected = (): EncounterDef => ENCOUNTERS.find((e) => e.id === sel.encounter) ?? ENCOUNTERS[0]!;
  const tierName = (i: number): string => difficultyLabel(i);
  const start = (def: EncounterDef = selected(), difficulty = sel.difficulty, seed?: number): boolean => {
    const s = seed ?? (sel.seed > 0 ? sel.seed : undefined);
    const plan = encounters.start(def, difficulty, s);
    if (!plan) {
      o.message(t('encounter.msg.noArea'), { key: 'encounter', tone: 'warn' });
      return false;
    }
    return true;
  };
  const stop = (): void => {
    if (encounters.active) encounters.stop();
  };

  // ── 訊息 ──
  bus.on('encounter:start', (e) => o.message(t('encounter.msg.start', { name: e.name, difficulty: tierName(e.difficulty) }), { key: 'encounter', duration: 3 }));
  bus.on('encounter:wave', (e) => {
    if (e.index > 0) o.message(t('encounter.msg.wave', { wave: e.index + 1 }), { key: 'encounter', tone: 'warn', duration: 2.5 });
  });
  bus.on('encounter:end', (e) => {
    if (e.result === 'cleared') {
      const name = ENCOUNTERS.find((x) => x.id === e.id)?.name ?? e.id;
      o.message(t('encounter.msg.cleared', { name, time: e.time.toFixed(0), kills: e.kills }), { key: 'encounter', tone: 'good', duration: 5 });
    } else o.message(t('encounter.msg.stopped'), { key: 'encounter', duration: 2 });
  });
  bus.on('player:emp', () => o.message(t('elite.msg.emp'), { key: 'emp', tone: 'warn', duration: ELITE_BEHAVIOR.emp.duration }));

  // ── 終端 ──
  const terminals = new EncounterTerminals(o.interaction, o.physics);
  o.scene.add(terminals.root);
  const cycleEncounter = (): void => {
    const i = ENCOUNTERS.findIndex((e) => e.id === sel.encounter);
    const next = ENCOUNTERS[(i + 1) % ENCOUNTERS.length]!;
    sel.encounter = next.id;
    o.message(t('encounter.msg.select', { name: next.name, intensity: INTENSITY_NAME[next.intensity] }), { key: 'encounterSel', duration: 2.5 });
  };
  const cycleDifficulty = (): void => {
    sel.difficulty = clampTierIndex(sel.difficulty + 1 >= ENEMY_DIFFICULTY.tiers.length ? 0 : sel.difficulty + 1, ENEMY_DIFFICULTY.tiers.length);
    o.message(t('encounter.msg.difficulty', { difficulty: tierName(sel.difficulty) }), { key: 'encounterSel', duration: 2.5 });
  };
  const applyTerminals = (): void => {
    const spec = o.terminals();
    if (!spec) {
      terminals.set([]);
      return;
    }
    terminals.set([
      {
        pos: spec.encounter.pos,
        yaw: spec.encounter.yaw,
        holdTime: 0.6,
        prompt: () => ({
          press: t('encounter.terminal.select', { name: selected().name }),
          hold: encounters.active ? t('encounter.terminal.stop') : t('encounter.terminal.start', { difficulty: tierName(sel.difficulty) }),
        }),
        onPress: cycleEncounter,
        onHold: () => (encounters.active ? stop() : void start()),
        active: () => encounters.active,
      },
      {
        pos: spec.difficulty.pos,
        yaw: spec.difficulty.yaw,
        holdTime: null,
        prompt: () => ({ press: t('encounter.terminal.difficulty', { difficulty: tierName(sel.difficulty) }) }),
        onPress: cycleDifficulty,
        active: () => encounters.active,
      },
    ]);
  };
  applyTerminals();
  bus.on('level:loaded', () => applyTerminals());
  bus.on('level:unloaded', () => {
    terminals.set([]);
    plates.clear();
  });

  // ── 調參面板「遭遇戰」──
  const encounterOptions: Record<string, string> = {};
  for (const e of ENCOUNTERS) encounterOptions[`${e.name}（${INTENSITY_NAME[e.intensity]}）`] = e.id;
  const difficultyOptions: Record<string, number> = {};
  ENEMY_DIFFICULTY.tiers.forEach((tier, i) => (difficultyOptions[tier.name] = i));
  panel.bindConfig('遭遇戰', sel, {
    encounter: { label: '遭遇戰', options: encounterOptions },
    difficulty: { label: '難度', options: difficultyOptions },
    seed: { label: '種子（0 = 隨機）', min: 0, max: 999999, step: 1 },
  }, { expanded: true });
  panel.bindButtons('遭遇戰', [
    { title: '開始遭遇戰', onClick: () => void start() },
    { title: '停止遭遇戰', onClick: stop },
  ], { expanded: true });
  for (const k of ['low', 'mid', 'high'] as const) {
    panel.bindConfig(`遭遇戰/導演節奏/${DIRECTOR_PROFILES[k].name}`, DIRECTOR_PROFILES[k], {
      pressureCap: { label: '壓力上限', min: 1, max: 60, step: 0.5 },
      peakIntensity: { label: '進入高峰的強度', min: 0.1, max: 1, step: 0.01 },
      peakHold: { label: '高峰維持 s', min: 0, max: 60, step: 0.5 },
      relaxIntensity: { label: '結束喘息的強度', min: 0, max: 1, step: 0.01 },
      minRest: { label: '喘息最短 s', min: 0, max: 60, step: 0.5 },
      maxRest: { label: '喘息最長 s', min: 0, max: 120, step: 0.5 },
      waveRest: { label: '清空一波後的喘息 s', min: 0, max: 60, step: 0.5 },
      spawnInterval: { label: '生成間隔 s', min: 0.05, max: 10, step: 0.05 },
    });
  }
  panel.bindConfig('遭遇戰/強度', DIRECTOR_CONFIG, {
    pressureWeight: { label: '壓力權重', min: 0, max: 1, step: 0.01 },
    damageWeight: { label: '受傷權重', min: 0, max: 1, step: 0.01 },
    killWeight: { label: '擊毀權重', min: 0, max: 1, step: 0.01 },
    damageRef: { label: '受傷速率參考（/s）', min: 1, max: 200, step: 1 },
    killRef: { label: '擊毀速率參考（/s）', min: 0.05, max: 5, step: 0.05 },
    memory: { label: '記憶時間常數 s', min: 0.2, max: 20, step: 0.1 },
    riseTime: { label: '上升時間常數 s', min: 0.05, max: 10, step: 0.05 },
    fallTime: { label: '下降時間常數 s', min: 0.05, max: 20, step: 0.05 },
    intensityHz: { label: '強度事件 Hz', min: 0.5, max: 30, step: 0.5 },
    retryDelay: { label: '生成被拒後再試 s', min: 0.05, max: 5, step: 0.05 },
    splitThreatMult: { label: '分裂子體威脅倍率', min: 0, max: 2, step: 0.05 },
  });
  panel.bindConfig('遭遇戰/生成規則', SPAWN_RULES, {
    warnTime: { label: '預警時間 s', min: 0.2, max: 5, step: 0.05 },
    minPlayerDistance: { label: '離玩家最短 m', min: 0, max: 30, step: 0.5 },
    viewFovDeg: { label: '玩家視角 °（視線外才生成）', min: 30, max: 180, step: 1 },
    jitter: { label: '生成點散布 m', min: 0, max: 8, step: 0.1 },
    minSeparation: { label: '預警之間最短 m', min: 0, max: 10, step: 0.1 },
    tries: { label: '每次嘗試數', min: 1, max: 60, step: 1 },
    maxWarnings: { label: '同時預警上限', min: 1, max: 20, step: 1 },
    visibleFallbackTime: { label: '允許可見生成前等待 s', min: 0, max: 30, step: 0.5 },
    visibleMinDistance: { label: '可見生成的最短距離 m', min: 3, max: 80, step: 1 },
    podHeight: { label: '空投艙光束高度 m', min: 5, max: 80, step: 1 },
    warpColumnHeight: { label: '傳送光柱高度 m', min: 1, max: 30, step: 0.5 },
    beamWidth: { label: '光柱寬度 m', min: 0.05, max: 1, step: 0.05 },
    markerRadius: { label: '地面圈半徑 m', min: 0.3, max: 5, step: 0.05 },
  });
  for (const e of ENCOUNTERS) {
    panel.bindConfig(`遭遇戰/遭遇戰資料/${e.name}`, e, {
      budget: { label: '預算（威脅值）', min: 1, max: 200, step: 1 },
    });
    // 沒有寫的欄位補上目前的實際值，面板才能綁定（share = 平分後的比例；elites = 0），分配結果不變。
    const shares = waveShares(e.waves);
    e.waves.forEach((w, i) => {
      w.share ??= shares[i]!;
      w.elites ??= 0;
      const kill = w.trigger === 'killPercent';
      panel.bindConfig(`遭遇戰/遭遇戰資料/${e.name}/第 ${i + 1} 波`, w, {
        value: { label: kill ? '觸發：之前各波擊毀比例' : '觸發：秒數', min: 0, max: kill ? 1 : 120, step: kill ? 0.05 : 0.5 },
        share: { label: '預算比例', min: 0, max: 1, step: 0.05 },
        elites: { label: '保證精英數', min: 0, max: 5, step: 1 },
      });
    });
  }
  panel.bindConfig('遭遇戰/精英', ELITE_CONFIG, ELITE_CONFIG_PANEL);
  const b = ELITE_BEHAVIOR;
  panel.bindConfig('遭遇戰/精英/詞綴參數/再生', b.regen, {
    delay: { label: '受擊後延遲 s', min: 0, max: 10, step: 0.1 },
    rate: { label: '每秒回復（最大值比例）', min: 0, max: 0.5, step: 0.005 },
  });
  panel.bindConfig('遭遇戰/精英/詞綴參數/反射護盾', b.reflect, {
    onTime: { label: '展開 s', min: 0.2, max: 10, step: 0.1 },
    offTime: { label: '收起 s', min: 0.5, max: 20, step: 0.1 },
    warnTime: { label: '展開前預警 s', min: 0.1, max: 3, step: 0.05 },
    damageMult: { label: '展開時受到的傷害倍率', min: 0, max: 1, step: 0.05 },
    fraction: { label: '反射比例', min: 0, max: 2, step: 0.05 },
    maxPerSecond: { label: '每秒反射上限', min: 0, max: 100, step: 1 },
  });
  panel.bindConfig('遭遇戰/精英/詞綴參數/死亡爆炸', b.volatile, {
    fuse: { label: '引信 s', min: 0.45, max: 5, step: 0.05 },
    radius: { label: '半徑 m', min: 1, max: 12, step: 0.1 },
    damage: { label: '傷害', min: 0, max: 200, step: 1 },
    edgeMult: { label: '邊緣傷害倍率', min: 0, max: 1, step: 0.05 },
  });
  panel.bindConfig('遭遇戰/精英/詞綴參數/電磁脈衝', b.emp, { duration: { label: 'Dash 停止回充 s', min: 0, max: 10, step: 0.1 } });
  panel.bindConfig('遭遇戰/精英/詞綴參數/分裂', b.splitter, {
    count: { label: '子體數', min: 1, max: 6, step: 1 },
    healthMult: { label: '子體血量倍率', min: 0.05, max: 1, step: 0.05 },
    sizeScale: { label: '子體大小倍率', min: 0.3, max: 1, step: 0.01 },
    spread: { label: '散開距離 m', min: 0, max: 5, step: 0.1 },
  });
  panel.bindConfig('遭遇戰/精英/詞綴參數/狂暴', b.berserk, {
    threshold: { label: '觸發血量比例', min: 0.05, max: 1, step: 0.05 },
    damageMult: { label: '傷害倍率', min: 1, max: 3, step: 0.05 },
    speedMult: { label: '速度倍率', min: 1, max: 3, step: 0.05 },
    cooldownMult: { label: '冷卻倍率', min: 0.2, max: 1, step: 0.05 },
  });
  panel.bindConfig('遭遇戰/精英/詞綴參數/傳送', b.blink, {
    intervalMin: { label: '間隔最短 s', min: 1, max: 30, step: 0.5 },
    intervalMax: { label: '間隔最長 s', min: 1, max: 60, step: 0.5 },
    warnTime: { label: '預警 s', min: 0.1, max: 3, step: 0.05 },
    distMin: { label: '距離最短 m', min: 2, max: 30, step: 0.5 },
    distMax: { label: '距離最長 m', min: 2, max: 40, step: 0.5 },
    minPlayerDistance: { label: '離玩家最短 m', min: 1, max: 20, step: 0.5 },
    burstFraction: { label: '受傷觸發（短時間內最大值比例）', min: 0.05, max: 1, step: 0.05 },
    burstWindow: { label: '受傷觸發時窗 s', min: 0.2, max: 5, step: 0.1 },
  });
  for (const id of ELITE_AFFIX_IDS) {
    panel.bindConfig(`遭遇戰/精英/詞綴表/${ELITE_AFFIXES[id].name}`, ELITE_AFFIXES[id], { weight: { label: '抽到的權重', min: 0, max: 5, step: 0.05 } });
  }
  panel.bindConfig('遭遇戰/精英/外觀', visuals.style, ELITE_VISUAL_PANEL);
  panel.bindConfig('遭遇戰/精英/名牌', plates.style, NAMEPLATE_PANEL);

  // 精英生成測試：在 AI 測試區生成指定詞綴的精英（或隨機 1–3 個詞綴）。
  const testRng = new Rng(0xe11e);
  const spawnElite = (defId: string, affixes?: readonly EliteAffixId[], count = 1): number => {
    const def = enemyDefById(defId);
    const area = o.getArea();
    if (!def || !area) return 0;
    let n = 0;
    const pts = Object.values(area.groups).flat();
    for (let i = 0; i < count; i++) {
      const p = pts[testRng.int(0, pts.length - 1)]!;
      const flying = def.locomotion === 'flying';
      const baseY = spawnPointY(area, p);
      const y = flying ? baseY + testRng.range(area.flyHeight[0], area.flyHeight[1]) : baseY;
      const aff = affixes ?? rollEliteAffixes(testRng, def, testRng.int(1, 3));
      if (manager.spawn(def, { x: p[0] + testRng.range(-1, 1), y, z: p[1] + testRng.range(-1, 1) }, { difficulty: sel.difficulty, elite: aff })) n++;
    }
    return n;
  };
  const eliteButtons = [
    { title: '生成隨機精英（哨衛）', onClick: () => void spawnElite('sentinel') },
    { title: '生成隨機精英（獵犬）', onClick: () => void spawnElite('hound') },
    { title: '生成隨機精英（刺針）', onClick: () => void spawnElite('stinger') },
    { title: '生成隨機精英（長眼）', onClick: () => void spawnElite('longsight') },
  ];
  for (const id of ELITE_AFFIX_IDS) eliteButtons.push({ title: `生成精英哨衛：${ELITE_AFFIXES[id].name}`, onClick: () => void spawnElite(id === 'blink' ? 'hound' : 'sentinel', [id]) });
  panel.bindButtons('遭遇戰/精英/生成測試', eliteButtons);

  // 監看。
  const m = { state: '', wave: '', alive: 0, remaining: 0, pressure: 0, cap: 0, intensity: 0, phase: '', peaks: 0, rests: 0, hidden: 0, visible: 0, rejected: 0, elites: 0, emp: 0, plates: 0, last: '' };
  panel.bindConfig('遭遇戰/監看', m, {
    state: { label: '狀態', readonly: true },
    wave: { label: '波次', readonly: true },
    alive: { label: '場上', readonly: true },
    remaining: { label: '剩餘', readonly: true },
    pressure: { label: '壓力', readonly: true },
    cap: { label: '壓力上限', readonly: true },
    intensity: { label: '強度', readonly: true, params: { view: 'graph', min: 0, max: 1 } },
    phase: { label: '節奏', readonly: true },
    peaks: { label: '高峰次數', readonly: true },
    rests: { label: '喘息次數', readonly: true },
    hidden: { label: '視線外生成', readonly: true },
    visible: { label: '可見備案生成', readonly: true },
    rejected: { label: '生成被拒', readonly: true },
    elites: { label: '精英擊毀', readonly: true },
    emp: { label: '電磁脈衝命中', readonly: true },
    plates: { label: '名牌', readonly: true },
    last: { label: '上一場', readonly: true },
  });
  o.game.addSystem({
    name: 'encounterMonitor',
    order: SystemOrder.debug,
    update() {
      if (!panel.isOpen) return;
      const d = encounters.director;
      m.state = d ? `${encounters.plan?.def.name ?? ''}・${tierName(encounters.plan?.difficulty ?? 0)}` : '—';
      m.wave = d ? `${d.wavesStarted}/${d.waveCount}` : '—';
      m.alive = d?.aliveCount ?? 0;
      m.remaining = d?.remaining ?? 0;
      m.pressure = Math.round((d?.pressure ?? 0) * 10) / 10;
      m.cap = Math.round((d?.cap ?? 0) * 10) / 10;
      m.intensity = Math.round((d?.intensity ?? 0) * 100) / 100;
      m.phase = d?.phase ?? 'idle';
      m.peaks = d?.stats.peaks ?? 0;
      m.rests = d?.stats.rests ?? 0;
      m.hidden = encounters.stats.hiddenSpawns;
      m.visible = encounters.stats.visibleSpawns;
      m.rejected = encounters.stats.rejected;
      m.elites = manager.stats.eliteKills;
      m.emp = effects.empHits;
      m.plates = plates.visible;
      const l = encounters.last;
      m.last = l ? `${l.id} ${l.result} ${l.time.toFixed(0)}s 擊毀 ${l.kills}` : '—';
    },
  });

  return { encounters, effects, visuals, plates, terminals, select: sel, start, stop, spawnElite, cycleEncounter, cycleDifficulty };
}

export type EncounterHandles = ReturnType<typeof setupEncounters>;
