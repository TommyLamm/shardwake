// Boss 戰的組裝（M3-04）：BossSystem、外觀（模型、特效、預警掛鉤）、HUD 血條、競技場入口的 Boss 終端、
// 勝利掉落（M2-03 的 boss 來源 + 傳說機率 + 專屬原型）、戰鬥紀錄存檔、訊息與調參面板「Boss」。main.ts 只呼叫 setupBoss。
import type * as THREE from 'three';
import { ENEMY_DIFFICULTY, clampTierIndex, difficultyLabel } from '@/ai/difficulty';
import { enemyDefById } from '@/ai/enemies/roster';
import type { EnemyManager } from '@/ai/EnemyManager';
import type { BossDef } from '@/boss/BossDef';
import { BossSystem, BOSS_SYSTEM_CONFIG, type BossArenaGeometry, type BossPlayerPort } from '@/boss/BossSystem';
import { BossVisuals, BOSS_VISUAL_PANEL, type BossVisualsOptions, type GlowScaleSource } from '@/boss/BossVisuals';
import { rollBossLoot } from '@/boss/balance';
import { HIGH_GROUND_TIP, HighGroundTip } from '@/boss/highGroundTip';
import { BossRecords } from '@/boss/records';
import { BIOME_BOSSES } from '@/boss/bosses';
import { CAST_COLOSSUS } from '@/boss/castColossus';
import { FROST_VEIN, FROST_VEIN_ID } from '@/boss/frostVein';
import { GATEKEEPER } from '@/boss/gatekeeper';
import { bindFrostVeinPanel } from '@/boss/frostPanel';
import { bindCastColossusPanel } from '@/boss/castPanel';
import { SPROUT_MIND_ID } from '@/boss/sproutMind';
import { bindSproutPanel } from '@/boss/sproutPanel';
import type { Damageable } from '@/combat/Damage';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type Game } from '@/core/Game';
import { Rng } from '@/core/Rng';
import type { DebugPanel } from '@/debug/DebugPanel';
import { EncounterTerminals } from '@/encounters/Terminals';
import { t } from '@/i18n';
import type { InteractionSystem } from '@/interaction';
import { generate } from '@/loot/WeaponGenerator';
import type { ItemInstance } from '@/loot/ItemInstance';
import type { Physics, Vec3Like } from '@/physics/Physics';
import type { SaveSystem } from '@/save/SaveSystem';
import type { Hud } from '@/ui/Hud';
import type { MessageOptions } from '@/ui/hudMath';
import { BossWidget, formatBossTime, type BossHudView } from '@/ui/hud/BossWidget';

export interface BossSetupOptions {
  game: Game;
  bus: EventBus<GameEvents>;
  panel: DebugPanel;
  manager: EnemyManager;
  physics: Physics;
  scene: THREE.Scene;
  hud: Hud;
  message: (text: string, opts?: MessageOptions) => void;
  interaction: InteractionSystem;
  glow: GlowScaleSource;
  /** 遠景與 Bloom 閾值（神軀用；M7-15）。 */
  vista?: BossVisualsOptions['vista'];
  bloomThreshold?: () => number;
  /** 和敵人共用的受光材質與狀態貼圖、特效配方、鏡頭位置、畫質與無障礙設定（M7-15）。 */
  share?: BossVisualsOptions['share'];
  play?: BossVisualsOptions['play'];
  overlay?: BossVisualsOptions['overlay'];
  viewer?: BossVisualsOptions['viewer'];
  settings?: BossVisualsOptions['settings'];
  absent?: () => boolean;
  decorate?: BossVisualsOptions['decorate'];
  /** 演出時壓暗畫面（0–1；PostFX.setDim）。 */
  dim?: (k: number) => void;
  save: SaveSystem;
  /** 競技場（目前關卡沒有時 null：終端與開始都停用）。M4-05：任務地圖回傳 Boss 大門外的競技場（BossSystem.setArena 換過去）。 */
  getArena: () => BossArenaGeometry | null;
  /** 是否顯示競技場入口的 Boss 終端（M4-05：任務地圖的 Boss 戰由任務流程開始，沒有終端；省略 = 有競技場就顯示）。 */
  terminalEnabled?: () => boolean;
  /** 固定的競技場幾何（BOSS_ARENA）與終端位置。 */
  arena: BossArenaGeometry & { readonly terminal: { readonly pos: readonly [number, number, number]; readonly yaw: number } };
  /** 玩家（每步讀取；沒有時 null）。 */
  player: {
    readonly enabled: boolean;
    readonly position: Vec3Like;
    readonly previousPosition: Vec3Like;
    readonly grounded: boolean;
    readonly height: number;
    readonly config: { readonly radius: number };
    addImpulse(dv: Readonly<Vec3Like>): void;
  };
  health: Damageable;
  /** 掉落（M2-03 掉落表的來源）與直接生成一把武器。 */
  drop: (source: 'boss', at: Readonly<Vec3Like>, ctx: { difficulty: number; level: number }) => void;
  spawnWeapon: (item: ItemInstance, at: Readonly<Vec3Like>) => void;
  /** 掉落物品等級的基準（訓練場 = TRAINING_LOOT_CONFIG.level）。 */
  lootLevel: () => number;
  /** 特效：爆炸（死亡演出、飛彈）與鏡頭震動。 */
  explode: (point: Readonly<Vec3Like>, radius: number) => void;
  shake: (point: Readonly<Vec3Like> | null, amount: number, radius: number) => void;
  def?: BossDef;
  /** 目前關卡的 Boss（M5-04a：依生態區；省略 = def）。開始挑戰與載入關卡時換過去。 */
  getDef?: () => BossDef;
  /** 目前裝置的按鍵名稱（上高台的提示用）。 */
  keyLabel: (action: 'grapple' | 'jump') => string;
}

export function setupBoss(o: BossSetupOptions) {
  const { bus, panel } = o;
  const def = o.def ?? GATEKEEPER;
  const records = new BossRecords();
  const port = {
    feet: { x: 0, y: 0, z: 0 },
    prevFeet: { x: 0, y: 0, z: 0 },
    radius: 0.35,
    height: 1.8,
    grounded: true,
    alive: true,
    target: o.health as Damageable | null,
    impulse: (dv: Readonly<Vec3Like>) => o.player.addImpulse(dv),
  };
  const getPlayer = (): BossPlayerPort | null => {
    const p = o.player;
    if (!p.enabled) return null;
    copy(port.feet, p.position);
    copy(port.prevFeet, p.previousPosition);
    port.radius = p.config.radius;
    port.height = p.height;
    port.grounded = p.grounded;
    port.alive = o.health.alive;
    return port;
  };
  const lootRng = new Rng((Math.random() * 0x100000000) >>> 0);
  const system = new BossSystem({
    def,
    arena: o.arena,
    physics: o.physics,
    bus,
    getPlayer,
    records,
    world: {
      spawnGuard: (enemyId, at, difficulty) => {
        const d = enemyDefById(enemyId);
        if (!d) return null;
        return o.manager.spawn(d, at, { difficulty, tag: 'boss', loot: false });
      },
      fireBolt: (source, origin, dir, speed, damage, radius, weaponId) => {
        o.manager.bolts.spawn(source, origin, dir, speed, damage, radius, 4, weaponId, 'boss.volley');
      },
    },
    onVictory: (ctx) => {
      // M2-03 的 boss 來源：3–5 把武器、保證史詩、等級 +2；另外擲傳說與專屬原型。
      const def = ctx.def;
      const level = o.lootLevel() + ctx.levelBonus;
      for (let i = 0; i < def.loot.rolls; i++) o.drop('boss', ctx.position, { difficulty: ctx.difficulty, level });
      const roll = rollBossLoot(def, lootRng);
      if (roll.legendary) {
        o.spawnWeapon(generate({ level: level + 2, seed: lootRng.int(1, 0x7fffffff), rarity: 'legendary' }), ctx.position);
        o.message(t('boss.msg.legendary'), { key: 'bossLoot', tone: 'good', duration: 4 });
      }
      if (roll.unique) {
        const item = generate({ level: level + 2, seed: lootRng.int(1, 0x7fffffff), uniqueId: def.loot.uniqueId });
        o.spawnWeapon(item, ctx.position);
        o.message(t('boss.msg.unique', { name: item.name }), { key: 'bossUnique', tone: 'good', duration: 6 });
      }
      lastLoot.legendary = roll.legendary;
      lastLoot.unique = roll.unique;
    },
    onRecordChange: (reason) => o.save.request(reason),
  });
  const lastLoot = { legendary: false, unique: false };
  o.game.addSystem(system);

  // ── 存檔（Boss 戰紀錄）──
  o.save.register({
    id: 'bosses',
    write: (data) => {
      data.bosses = records.save();
    },
    read: (data) => {
      records.load(data.bosses);
    },
  });

  // ── 外觀 ──
  // 散射的彈體（M7-16）：黑芯紅緣，最寬處 = 判定的直徑。
  // 萌芽主機的是圓的花粉球（慢，所以殘影短），其餘是尖刺。
  for (const d of Object.values(BIOME_BOSSES)) for (const a of d.attacks) if (a.kind === 'volley') o.manager.registerDart(`${d.id}:${a.id}`, a.radius, d.id === SPROUT_MIND_ID);
  const visuals = new BossVisuals(system, o.glow, {
    ...(o.vista ? { vista: o.vista } : {}),
    ...(o.bloomThreshold ? { bloomThreshold: o.bloomThreshold } : {}),
    ...(o.share ? { share: o.share } : {}),
    ...(o.overlay ? { overlay: o.overlay } : {}),
    ...(o.play ? { play: o.play } : {}),
    ...(o.viewer ? { viewer: o.viewer } : {}),
    ...(o.settings ? { settings: o.settings } : {}),
    ...(o.absent ? { absent: o.absent } : {}),
    ...(o.decorate ? { decorate: o.decorate } : {}),
    shake: (point, amount, radius) => o.shake(point, amount, radius),
    onExplosion: (point, radius, big) => {
      o.explode(point, radius);
      o.shake(point, big ? 0.9 : 0.35, big ? 60 : 25);
    },
  });
  o.scene.add(visuals.root);
  o.manager.telegraphHooks.push((tg) => visuals.telegraph(tg));
  o.game.addSystem({
    name: 'bossVisuals',
    order: SystemOrder.fx,
    render(alpha, frame) {
      visuals.render(alpha, frame.simTime, frame.realDt);
      o.dim?.(visuals.dim);
      terminals.refresh();
    },
    dispose() {
      visuals.dispose();
      terminals.dispose();
    },
  });

  // ── HUD ──
  const view = {
    active: false,
    name: def.name,
    latin: def.latin,
    tagline: '',
    stageTime: 0,
    difficulty: '',
    phase: 0,
    phases: def.phases.length,
    phaseName: '',
    stage: 'idle' as BossHudView['stage'],
    shield: 0,
    maxShield: 0,
    armor: 0,
    maxArmor: 0,
    hull: 0,
    maxHull: 0,
    enraged: false,
    core: null as BossHudView['core'],
    coreRemaining: 0,
    weakEmitters: false,
    time: 0,
    warning: system.warning,
  };
  const hudView = (): BossHudView => {
    const b = system.boss;
    view.active = system.state === 'active';
    if (!view.active) return view;
    view.name = system.def.name;
    view.latin = system.def.latin;
    view.tagline = system.def.id === GATEKEEPER.id ? t('boss.tagline.gatekeeper') : system.def.id === FROST_VEIN_ID ? t('boss.tagline.frostVein') : system.def.id === CAST_COLOSSUS.id ? t('boss.tagline.castColossus') : system.def.id === SPROUT_MIND_ID ? t('boss.tagline.sproutMind') : '';
    view.stageTime = b.stateTime;
    view.phases = system.def.phases.length;
    view.difficulty = tierName(system.difficulty);
    view.phase = b.phaseIndex;
    view.phaseName = b.phase.name;
    view.stage = b.state;
    view.shield = b.defense.shield;
    view.maxShield = b.defense.maxShield;
    view.armor = b.defense.armor;
    view.maxArmor = b.defense.maxArmor;
    view.hull = b.hull;
    view.maxHull = b.maxHull;
    view.enraged = b.enraged;
    const c = b.phase.coreCycle;
    view.core = c && b.state === 'fight' ? b.core : null;
    if (c) {
      const dur = b.core === 'closed' ? c.closed : b.core === 'opening' ? c.opening : b.core === 'open' ? c.open : c.closing;
      view.coreRemaining = dur - b.coreTime;
    }
    view.weakEmitters = b.phase.weak === 'emitters';
    view.time = system.time;
    return view;
  };
  o.hud.add(new BossWidget(hudView));

  // ── 選擇與流程 ──
  const sel = { difficulty: 0 };
  const tierName = (i: number): string => difficultyLabel(i);
  const syncDef = (): void => system.setDef(o.getDef?.() ?? def);
  const start = (difficulty = sel.difficulty, scale?: Readonly<{ health: number; damage: number }>): boolean => {
    const arena = o.getArena();
    if (!arena) return false;
    system.setArena(arena);
    syncDef();
    BOSS_SYSTEM_CONFIG.difficulty = difficulty;
    return system.start(difficulty, scale);
  };
  const stop = (): void => {
    if (system.active) system.stop('stopped');
  };
  const cycleDifficulty = (): void => {
    sel.difficulty = clampTierIndex(sel.difficulty + 1 >= ENEMY_DIFFICULTY.tiers.length ? 0 : sel.difficulty + 1, ENEMY_DIFFICULTY.tiers.length);
    o.message(t('boss.msg.difficulty', { difficulty: tierName(sel.difficulty) }), { key: 'bossSel', duration: 2.5 });
  };

  // ── 訊息與鏡頭 ──
  bus.on('boss:start', (e) => {
    o.message(t('boss.msg.start', { name: e.name, difficulty: tierName(e.difficulty), attempt: e.attempt }), { key: 'boss', tone: 'warn', duration: 3.5 });
  });
  const highGroundTip = new HighGroundTip(records, o.keyLabel);
  bus.on('boss:phase', (e) => {
    if (e.stage === 'transition') {
      o.shake(e.position, system.def.transition.trauma, 80);
      o.explode(e.position, 3.5);
    } else if (e.phase > 0) {
      o.message(t('boss.msg.phase', { name: e.name }), { key: 'boss', tone: 'warn', duration: 3 });
      const tip = highGroundTip.phaseStarted(system.def, e.phase);
      if (tip) o.message(tip, { key: 'bossTip', duration: HIGH_GROUND_TIP.duration });
    }
  });
  bus.on('boss:enrage', () => o.message(t('boss.msg.enrage', { name: system.def.name }), { key: 'boss', tone: 'warn', duration: 3 }));
  bus.on('boss:defeated', (e) => o.shake(e.position, 0.5, 80));
  bus.on('boss:missile', (e) => {
    if (e.stage !== 'blast') return;
    o.explode(e.position, e.radius * 0.5);
    o.shake(e.position, e.hitPlayer ? 0.45 : 0.22, e.radius * 5);
  });
  bus.on('boss:attack', (e) => {
    if (e.kind === 'icefall' && e.stage === 'fire') o.shake(e.position, 0.18, 14);
    if (e.kind === 'hammerfall' && e.stage === 'fire') o.shake(e.position, 0.32, 22);
    if (e.kind === 'heatBurst' && e.stage === 'fire') o.shake(e.position, 0.45, 80);
  });
  bus.on('boss:end', (e) => {
    if (e.result === 'victory') {
      o.message(t(e.best ? 'boss.msg.best' : 'boss.msg.victory', { name: system.def.name, time: formatBossTime(e.time) }), { key: 'boss', tone: 'good', duration: 6 });
    } else if (e.result === 'failed') {
      o.message(t(o.terminalEnabled?.() === false ? 'boss.msg.retryArena' : 'boss.msg.failed', { phase: system.def.phases[e.phase]?.name ?? '' }), { key: 'boss', tone: 'warn', duration: 5 });
    } else o.message(t('boss.msg.stopped'), { key: 'boss', duration: 2 });
  });

  // ── 終端（競技場入口內側）──
  const terminals = new EncounterTerminals(o.interaction, o.physics);
  o.scene.add(terminals.root);
  const applyTerminals = (): void => {
    const arena = o.getArena();
    if (arena) {
      system.setArena(arena);
      syncDef();
    }
    if (!arena || !(o.terminalEnabled?.() ?? true)) {
      terminals.set([]);
      return;
    }
    const spec = o.arena.terminal;
    terminals.set([
      {
        pos: spec.pos,
        yaw: spec.yaw,
        holdTime: 0.6,
        prompt: () => {
          const r = records.peek(system.def.id);
          const rec = r && r.kills > 0 ? `  ${t('boss.terminal.record', { kills: r.kills, best: formatBossTime(r.bestTime) })}` : '';
          return {
            press: `${t('boss.terminal.difficulty', { difficulty: tierName(sel.difficulty) })}${rec}`,
            hold: system.active ? t('boss.terminal.stop') : t('boss.terminal.start', { name: system.def.name, difficulty: tierName(sel.difficulty) }),
          };
        },
        onPress: () => {
          if (!system.active) cycleDifficulty();
        },
        onHold: () => (system.active ? stop() : void start()),
        active: () => system.active,
      },
    ]);
  };
  applyTerminals();
  bus.on('level:loaded', () => applyTerminals());
  bus.on('level:unloaded', () => terminals.set([]));

  // ── 調參面板「Boss」──
  const difficultyOptions: Record<string, number> = {};
  ENEMY_DIFFICULTY.tiers.forEach((tier, i) => (difficultyOptions[tier.name] = i));
  panel.bindConfig('Boss', sel, { difficulty: { label: '難度', options: difficultyOptions } }, { expanded: false });
  panel.bindConfig('Boss', system.config, {
    enabled: { label: '啟用' },
    immortal: { label: '不會死（除錯）' },
    passive: { label: '不出招（除錯）' },
    leaveGrace: { label: '離開競技場判定 s', min: 0.5, max: 30, step: 0.5 },
  });
  panel.bindButtons('Boss', [
    { title: '開始挑戰', onClick: () => void start() },
    { title: '放棄挑戰', onClick: stop },
    { title: '跳到下一階段', onClick: () => system.boss.forcePhaseClear() },
    { title: '晶核循環：立即開啟', onClick: () => forceCore() },
    { title: '擊毀 Boss', onClick: () => killBoss() },
    ...def.attacks.map((a) => ({ title: `施放：${a.name}`, onClick: () => castAttack(a.id) })),
  ]);
  panel.bindConfig('Boss/防禦層（標準難度）', def.defense, {
    shield: { label: '護盾', min: 0, max: 200000, step: 100 },
    armor: { label: '裝甲', min: 0, max: 200000, step: 100 },
    hull: { label: '機體', min: 100, max: 200000, step: 100 },
  });
  def.phases.forEach((p, i) => {
    panel.bindConfig(`Boss/階段/${i + 1}. ${p.name}`, p, {
      gapMin: { label: '出招空檔（最短）s', min: 0, max: 10, step: 0.1 },
      gapMax: { label: '出招空檔（最長）s', min: 0, max: 10, step: 0.1 },
      bodyMult: { label: '機體傷害倍率', min: 0, max: 2, step: 0.01 },
      weakMult: { label: '弱點傷害倍率', min: 0, max: 5, step: 0.05 },
      guardsOnEnter: { label: '進入時召喚護衛', min: 0, max: 6, step: 1 },
    });
    panel.bindConfig(`Boss/階段/${i + 1}. ${p.name}/懸浮`, p.hover, {
      height: { label: '高度 m', min: 2, max: 20, step: 0.1 },
      radius: { label: '漂移半徑 m', min: 0, max: 20, step: 0.1 },
      speed: { label: '漂移速度 m/s', min: 0, max: 10, step: 0.1 },
    });
    if (p.coreCycle) {
      panel.bindConfig(`Boss/階段/${i + 1}. ${p.name}/晶核循環`, p.coreCycle, {
        closed: { label: '關閉 s', min: 0.5, max: 30, step: 0.1 },
        opening: { label: '開啟預警 s', min: 0.6, max: 5, step: 0.05 },
        open: { label: '暴露 s', min: 0.5, max: 30, step: 0.1 },
        closing: { label: '關閉中 s', min: 0, max: 5, step: 0.05 },
        exposedHeight: { label: '暴露高度 m', min: 2, max: 20, step: 0.1 },
      });
    }
    p.attacks.forEach((a) => panel.bindConfig(`Boss/階段/${i + 1}. ${p.name}/攻擊權重`, a, { weight: { label: a.id, min: 0, max: 10, step: 0.1 } }));
  });
  for (const a of def.attacks) {
    const common = {
      warn: { label: '預警 s（≥ 0.6）', min: 0.6, max: 5, step: 0.05 },
      recover: { label: '收招 s', min: 0, max: 10, step: 0.1 },
      cooldown: { label: '冷卻 s', min: 0, max: 60, step: 0.5 },
    };
    const path = `Boss/攻擊/${a.name}`;
    switch (a.kind) {
      case 'laserWalls':
        panel.bindConfig(path, a, {
          ...common,
          walls: { label: '牆數', min: 1, max: 6, step: 1 },
          angularSpeed: { label: '角速度 °/s', min: 5, max: 180, step: 1 },
          duration: { label: '作用 s', min: 1, max: 30, step: 0.5 },
          height: { label: '牆高 m（< 跳躍高度）', min: 0.3, max: 3, step: 0.05 },
          thickness: { label: '厚度 m', min: 0.05, max: 2, step: 0.05 },
          innerRadius: { label: '內半徑 m', min: 0, max: 10, step: 0.1 },
          outerRadius: { label: '外半徑 m', min: 5, max: 80, step: 1 },
          damage: { label: '傷害', min: 0, max: 200, step: 1 },
          hitCooldown: { label: '同一道牆的傷害間隔 s', min: 0.05, max: 3, step: 0.05 },
        });
        break;
      case 'missiles':
        panel.bindConfig(path, a, {
          ...common,
          count: { label: '飛彈數', min: 1, max: 20, step: 1 },
          interval: { label: '發射間隔 s', min: 0.02, max: 2, step: 0.01 },
          launchSpeed: { label: '發射初速 m/s', min: 1, max: 40, step: 0.5 },
          speed: { label: '巡航速度 m/s', min: 2, max: 80, step: 0.5 },
          accel: { label: '加速度 m/s²', min: 0, max: 200, step: 1 },
          turnRate: { label: '轉向 °/s', min: 5, max: 720, step: 1 },
          homingDelay: { label: '開始追蹤 s', min: 0, max: 3, step: 0.05 },
          homingTime: { label: '追蹤時間 s', min: 0.1, max: 10, step: 0.1 },
          proximity: { label: '近炸距離 m', min: 0.2, max: 5, step: 0.05 },
          radius: { label: '爆炸半徑 m', min: 0.2, max: 10, step: 0.1 },
          damage: { label: '傷害', min: 0, max: 200, step: 1 },
          edgeMult: { label: '邊緣傷害倍率', min: 0, max: 1, step: 0.05 },
          lifetime: { label: '壽命 s', min: 0.5, max: 20, step: 0.5 },
        });
        break;
      case 'arcZones':
        panel.bindConfig(path, a, {
          ...common,
          active: { label: '通電 s', min: 0.5, max: 20, step: 0.1 },
          tick: { label: '傷害間隔 s', min: 0.05, max: 2, step: 0.05 },
          damage: { label: '每次傷害', min: 0, max: 100, step: 1 },
          groundHeight: { label: '算「站在地面」的高度 m', min: 0.05, max: 1.2, step: 0.05 },
        });
        for (const p of a.patterns) panel.bindConfig(`${path}/圖樣權重`, p, { weight: { label: p.name, min: 0, max: 10, step: 0.1 } });
        break;
      case 'volley':
        panel.bindConfig(path, a, {
          ...common,
          bursts: { label: '輪數', min: 1, max: 10, step: 1 },
          perBurst: { label: '每輪發數', min: 1, max: 20, step: 1 },
          spreadDeg: { label: '扇形角度 °', min: 0, max: 180, step: 1 },
          interval: { label: '每輪間隔 s', min: 0.05, max: 3, step: 0.05 },
          speed: { label: '彈速 m/s', min: 5, max: 120, step: 1 },
          damage: { label: '傷害', min: 0, max: 100, step: 1 },
          radius: { label: '彈體半徑 m', min: 0.05, max: 1, step: 0.01 },
        });
        break;
      case 'summon':
        panel.bindConfig(path, a, {
          ...common,
          count: { label: '召喚數', min: 1, max: 8, step: 1 },
          maxAlive: { label: '場上上限', min: 1, max: 12, step: 1 },
        });
        break;
    }
  }
  panel.bindConfig('Boss/狂暴', def.enrage, {
    hullFraction: { label: '進入狂暴的機體比例', min: 0, max: 1, step: 0.01 },
    cooldownMult: { label: '空檔與冷卻倍率', min: 0.2, max: 1, step: 0.01 },
    speedMult: { label: '雷射牆與飛彈速度倍率', min: 1, max: 3, step: 0.05 },
    extraMissiles: { label: '額外飛彈', min: 0, max: 10, step: 1 },
    extraWalls: { label: '額外雷射牆', min: 0, max: 3, step: 1 },
  });
  panel.bindConfig('Boss/演出', def.intro, { duration: { label: '開場 s', min: 0.5, max: 15, step: 0.1 }, fromHeight: { label: '開場起始高度 m', min: 5, max: 60, step: 1 } });
  panel.bindConfig('Boss/演出', def.transition, {
    duration: { label: '轉換 s（無敵）', min: 0.5, max: 15, step: 0.1 },
    rise: { label: '轉換上升 m', min: 0, max: 10, step: 0.1 },
    trauma: { label: '轉換鏡頭震動', min: 0, max: 1, step: 0.05 },
  });
  panel.bindConfig('Boss/演出', def.death, { duration: { label: '死亡演出 s', min: 0.5, max: 15, step: 0.1 } });
  panel.bindConfig('Boss/接觸與墜落', def.contact, {
    radius: { label: '接觸半徑 m', min: 0.5, max: 8, step: 0.1 },
    damage: { label: '接觸傷害', min: 0, max: 100, step: 1 },
    knockback: { label: '推開速度 m/s', min: 0, max: 40, step: 0.5 },
    cooldown: { label: '接觸間隔 s', min: 0.1, max: 5, step: 0.05 },
  });
  panel.bindConfig('Boss/接觸與墜落', def as { fallDamage: number }, { fallDamage: { label: '墜落傷害', min: 0, max: 100, step: 1 } });
  panel.bindConfig('Boss/掉落', def.loot, {
    rolls: { label: 'boss 來源擲幾次', min: 1, max: 5, step: 1 },
    legendaryChance: { label: '額外傳說機率', min: 0, max: 1, step: 0.01 },
    uniqueChance: { label: '專屬原型機率', min: 0, max: 1, step: 0.01 },
  });
  panel.bindConfig('Boss/外觀', visuals.style, BOSS_VISUAL_PANEL);

  bindFrostVeinPanel(panel, (id) => castAttack(id));
  bindCastColossusPanel(panel, (id) => castAttack(id));
  bindSproutPanel(panel, (id) => castAttack(id));

  // 監看。
  const m = { state: '', phase: '', core: '', hp: '', attacks: 0, laserHits: 0, missileHits: 0, arcHits: 0, contact: 0, falls: 0, guards: 0, record: '' };
  panel.bindConfig('Boss/監看', m, {
    state: { label: '狀態', readonly: true },
    phase: { label: '階段', readonly: true },
    core: { label: '晶核', readonly: true },
    hp: { label: '血量（盾／甲／體）', readonly: true },
    attacks: { label: '出招次數', readonly: true },
    laserHits: { label: '雷射牆命中', readonly: true },
    missileHits: { label: '飛彈命中', readonly: true },
    arcHits: { label: '電弧命中', readonly: true },
    contact: { label: '接觸', readonly: true },
    falls: { label: '墜落', readonly: true },
    guards: { label: '護衛（場上）', readonly: true },
    record: { label: '紀錄', readonly: true },
  });
  o.game.addSystem({
    name: 'bossMonitor',
    order: SystemOrder.debug,
    update() {
      if (!panel.isOpen) return;
      const b = system.boss;
      m.state = `${system.state}／${b.state}`;
      m.phase = `${b.phaseIndex + 1}. ${b.phase.name}${b.enraged ? '（狂暴）' : ''}`;
      m.core = b.phase.coreCycle ? b.core : '—';
      m.hp = `${Math.round(b.defense.shield)}／${Math.round(b.defense.armor)}／${Math.round(b.hull)}`;
      const s = system.stats;
      m.attacks = s.attacks;
      m.laserHits = s.laserHits;
      m.missileHits = s.missileHits;
      m.arcHits = s.arcHits;
      m.contact = s.contactHits;
      m.falls = s.falls;
      m.guards = system.guardsAlive;
      const r = records.peek(system.def.id);
      m.record = r ? `挑戰 ${r.attempts}・擊敗 ${r.kills}・最快 ${r.bestTime > 0 ? formatBossTime(r.bestTime) : '—'}` : '—';
    },
  });

  // ── 除錯動作 ──
  const forceCore = (): void => {
    const b = system.boss;
    const c = b.phase.coreCycle;
    if (!c || b.state !== 'fight') return;
    b.core = 'closed';
    b.coreTime = c.closed;
  };
  const killBoss = (): void => {
    const b = system.boss;
    if (b.state !== 'fight') return;
    b.defense.shield = 0;
    b.defense.armor = 0;
    b.enterPhase(system.def.phases.length - 1);
    b.hull = 0.5;
    b.applyDamage(killInfo());
  };
  const castAttack = (id: string): void => {
    const a = system.def.attacks.find((x) => x.id === id);
    if (!a || system.boss.state !== 'fight') return;
    const ch = system.scheduler.channels[a.channel];
    if (ch.current) return;
    system.startAttack(a);
  };

  return { system, visuals, records, terminals, select: sel, start, stop, cycleDifficulty, forceCore, killBoss, castAttack, lastLoot, get def() { return system.def; } };
}

function killInfo() {
  // 除錯擊毀：最後一個階段打一大筆機體傷害（不算弱點）。
  return {
    amount: 1e9,
    isCrit: false,
    point: { x: 0, y: 0, z: 0 },
    normal: { x: 0, y: 1, z: 0 },
    dir: { x: 0, y: -1, z: 0 },
    source: 'debug',
    weaponId: 'debug',
    isKill: false,
    target: null,
    zone: 'body' as const,
    kind: 'hitscan' as const,
    shotId: 0,
    distance: 0,
    element: null,
    layer: null,
  };
}

function copy(dst: Vec3Like, src: Readonly<Vec3Like>): void {
  dst.x = src.x;
  dst.y = src.y;
  dst.z = src.z;
}

export type BossHandles = ReturnType<typeof setupBoss>;
