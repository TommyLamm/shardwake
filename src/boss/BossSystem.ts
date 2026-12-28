// Boss 戰系統（M3-04；M5-04 與 M4-05 的 Boss 房間沿用）：開始／放棄／失敗／勝利的流程、階段狀態機（開場 → 階段 → 轉換 → … → 死亡演出）、
// 攻擊排程（BossScheduler）與執行（雷射牆、追蹤飛彈、地面電弧、能量彈、召喚護衛）、對玩家的傷害（接觸、墜落），以及入口屏障。
// 外部世界以介面注入（玩家、敵人管理器、物理），可在 Node 測試裡完整跑一場戰鬥。
import RAPIER from '@dimforge/rapier3d-compat';
import { Boss, type BossArenaRef } from '@/boss/Boss';
import type { ArcZonesAttack, BossAttackDef, BossAttackKind, BossChannel, BossDef, LaserWallsAttack, MissilesAttack, SummonAttack, VolleyAttack } from '@/boss/BossDef';
import { BossScheduler } from '@/boss/BossScheduler';
import { ArcField, LaserWallField, MissileSwarm, blastDamage, type ArcFloor, type HazardPlayer, type WallClip, type WorldRay } from '@/boss/hazards';
import { IcefallField, RingWaveField } from '@/boss/frostHazards';
import { BurstField, HammerField, PourField } from '@/boss/castHazards';
import { SproutAttacks, type SproutPort } from '@/boss/sproutHazards';
import type { BossRecords } from '@/boss/records';
import { clampTierIndex, difficultyTier } from '@/ai/difficulty';
import type { DamageInfo, Damageable } from '@/combat/Damage';
import { createDamageInfo } from '@/combat/Damage';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import type { GameSystem } from '@/core/Game';
import { SystemOrder } from '@/core/Game';
import { Rng } from '@/core/Rng';
import type { Physics, Vec3Like } from '@/physics/Physics';
import { COLLISION_PRESETS, QueryMask } from '@/physics/groups';

export type BossFightState = 'idle' | 'active' | 'victory' | 'failed';
export type BossEndResult = 'victory' | 'failed' | 'stopped';

/** 競技場幾何（BOSS_ARENA 的子集）。 */
export interface BossArenaGeometry extends BossArenaRef {
  readonly floorMin: readonly [number, number];
  readonly floorMax: readonly [number, number];
  readonly wallMin: readonly [number, number];
  readonly wallMax: readonly [number, number];
  readonly wallHeight: number;
  readonly barrier: { readonly pos: readonly [number, number, number]; readonly size: readonly [number, number, number] };
  readonly spawn: { readonly pos: readonly [number, number, number]; readonly yaw: number };
}

/** 玩家（每步讀取）。 */
export interface BossPlayerPort {
  readonly feet: Readonly<Vec3Like>;
  readonly prevFeet: Readonly<Vec3Like>;
  readonly radius: number;
  readonly height: number;
  readonly grounded: boolean;
  readonly alive: boolean;
  /** 受傷目標（PlayerHealth）。 */
  readonly target: Damageable | null;
  /** 速度衝量（接觸推開）。 */
  impulse(dv: Readonly<Vec3Like>): void;
}

/** 生成的護衛（EnemyManager 的 Enemy）。 */
export interface BossGuard {
  readonly alive: boolean;
  killSelf(weaponId: string): void;
}

export interface BossWorldPort {
  /** 生成護衛（失敗時 null）。 */
  spawnGuard?(enemyId: string, at: Readonly<Vec3Like>, difficulty: number): BossGuard | null;
  /** 發射能量彈（HostileBolts）。 */
  fireBolt?(source: string, origin: Readonly<Vec3Like>, dir: Readonly<Vec3Like>, speed: number, damage: number, radius: number, weaponId: string): void;
}

export interface BossVictoryContext {
  def: BossDef;
  difficulty: number;
  levelBonus: number;
  time: number;
  position: Readonly<Vec3Like>;
  best: boolean;
}

export interface BossSystemConfig {
  /** 啟用（調參面板）。 */
  enabled: boolean;
  /** 難度階級（終端點按切換；開始時套用）。 */
  difficulty: number;
  /** 除錯：Boss 不會死（停在 1 點機體）。 */
  immortal: boolean;
  /** 除錯：不出招（只移動）。 */
  passive: boolean;
  /** 玩家離開競技場多久算放棄（s；傳送出去時）。 */
  leaveGrace: number;
}

export const BOSS_SYSTEM_CONFIG: BossSystemConfig = { enabled: true, difficulty: 0, immortal: false, passive: false, leaveGrace: 3 };

export interface BossSystemOptions {
  def: BossDef;
  arena: BossArenaGeometry;
  physics?: Physics | null;
  bus?: EventBus<GameEvents>;
  getPlayer: () => BossPlayerPort | null;
  world?: BossWorldPort;
  records?: BossRecords | null;
  /** 勝利（死亡演出結束）：掉落。 */
  onVictory?: (ctx: BossVictoryContext) => void;
  /** 紀錄改變（存檔）。 */
  onRecordChange?: (reason: string) => void;
  config?: BossSystemConfig;
  seed?: number;
  now?: () => number;
}

/** 投射物頻道的執行狀態（飛彈齊射、能量彈）。 */
export interface ProjectileRun {
  attack: MissilesAttack | VolleyAttack;
  time: number;
  fired: number;
  total: number;
  /** 預警結束（開始發射）。 */
  firing: boolean;
}

/** 召喚的執行狀態。 */
export interface SummonRun {
  attack: SummonAttack;
  time: number;
  points: Vec3Like[];
}

const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });

export class BossSystem implements GameSystem {
  readonly name = 'boss';
  readonly order = SystemOrder.ai + 5;
  readonly boss: Boss;
  readonly scheduler: BossScheduler;
  readonly lasers = new LaserWallField();
  readonly missiles = new MissileSwarm(40);
  readonly arcs: ArcField;
  /** 霜環與落冰（M5-04a「霜脈」）。 */
  readonly rings = new RingWaveField();
  readonly icefall = new IcefallField();
  /** 交替澆注、鍛擊與爐心爆燃（M5-04b「鑄核巨像」）。 */
  readonly pour = new PourField(() => this.arcs.floor);
  readonly hammer = new HammerField();
  readonly burst = new BurstField();
  /** 根列與花區（M5-04c「萌芽主機」）。 */
  readonly sprout = new SproutAttacks();
  /** 換競技場的次數（BossVisuals 依此重新擺放屏障與電弧平面）。 */
  arenaVersion = 0;
  readonly config: BossSystemConfig;
  state: BossFightState = 'idle';
  /** 戰鬥時間（s，開場起算；死亡時停止）。 */
  time = 0;
  /** 系統時鐘（s）。 */
  now = 0;
  /** 本場難度。 */
  difficulty = 0;
  /** 上一場的結果（HUD、測試）。 */
  lastResult: BossEndResult | null = null;
  lastTime = 0;
  lastBest = false;
  /** 玩家在戰鬥中死亡：重生點（入口），重生後清除。 */
  respawnTarget: { pos: readonly [number, number, number]; yaw: number } | null = null;
  projectile: ProjectileRun | null = null;
  summon: SummonRun | null = null;
  readonly guards: BossGuard[] = [];
  /** 玩家身體中心（每步更新；外觀的鎖定線用）。 */
  readonly aim = v3();
  /** 監看。 */
  readonly stats = { attacks: 0, laserHits: 0, missileHits: 0, arcHits: 0, contactHits: 0, boltsFired: 0, guardsSpawned: 0, ringHits: 0, icefallHits: 0, pourHits: 0, hammerHits: 0, burstHits: 0, sproutHits: 0, falls: 0, victories: 0, fails: 0 };
  /** 目前的攻擊預警（HUD 顯示）：名稱、提示、剩餘時間。 */
  readonly warning = { active: false, name: '', hint: '', remaining: 0, color: 0xffffff };
  private readonly warnings = { field: { ...this.warning }, projectile: { ...this.warning } };
  private readonly rng: Rng;
  private readonly bus: EventBus<GameEvents> | undefined;
  private readonly physics: Physics | null;
  private barrierCollider: RAPIER.Collider | null = null;
  private barrierGen = -1;
  private contactCooldown = 0;
  private outsideTime = 0;
  private dyingTime = 0;
  private enrageSeen = false;
  private readonly offs: (() => void)[] = [];
  private readonly info: DamageInfo = createDamageInfo();
  private readonly hazardPlayer: { feet: Vec3Like; prevFeet: Vec3Like; radius: number; height: number; grounded: boolean } = {
    feet: v3(),
    prevFeet: v3(),
    radius: 0.35,
    height: 1.8,
    grounded: true,
  };
  private readonly center = v3();
  private readonly tmp = v3();
  private readonly tmpB = v3();
  private readonly dir = v3();
  private readonly evStart: GameEvents['boss:start'] = { id: '', name: '', difficulty: 0, attempt: 0 };
  private readonly evPhase: GameEvents['boss:phase'] = { id: '', phase: 0, name: '', stage: 'start', position: v3() };
  private readonly evAttack: GameEvents['boss:attack'] = { id: '', attack: '', kind: '', stage: 'warn', position: v3() };
  private readonly evCore: GameEvents['boss:core'] = { id: '', state: 'closed', position: v3() };
  private readonly evEnrage: GameEvents['boss:enrage'] = { id: '', position: v3() };
  private readonly evMissile: GameEvents['boss:missile'] = { id: '', stage: 'launch', position: v3(), radius: 0, hitPlayer: false };
  private readonly evDefeated: GameEvents['boss:defeated'] = { id: '', time: 0, position: v3() };
  private readonly evEnd: GameEvents['boss:end'] = { id: '', result: 'stopped', time: 0, difficulty: 0, phase: 0, best: false };
  private readonly evBroken: GameEvents['target:layerBroken'] = { id: '', layer: 'shield', point: v3() };
  private readonly clip: WallClip;
  private readonly ray: WorldRay;

  constructor(private readonly options: BossSystemOptions) {
    this.config = options.config ?? BOSS_SYSTEM_CONFIG;
    this.rng = new Rng(options.seed ?? 0xb055);
    this.bus = options.bus;
    this.physics = options.physics ?? null;
    const a = options.arena;
    const floor: ArcFloor = { center: { x: a.center[0], z: a.center[1] }, min: a.floorMin, max: a.floorMax, y: a.floorY };
    this.arcs = new ArcField(floor);
    this.boss = new Boss(options.def, a, {
      onPhaseCleared: () => this.onPhaseCleared(),
      onKilled: (_b, info) => this.onKilled(info),
      onLayerBroken: (b, layer) => {
        const ev = this.evBroken;
        ev.id = b.id;
        ev.layer = layer;
        b.getCenter(ev.point);
        this.bus?.emit('target:layerBroken', ev);
      },
    });
    this.scheduler = new BossScheduler(options.def, this.rng.fork());
    if (this.physics) this.boss.attach(this.physics);
    const ph = this.physics;
    this.clip = (origin, dx, dz, maxR) => {
      if (!ph) return maxR;
      const o = this.tmpB;
      o.x = origin.x;
      o.y = origin.y + 0.5;
      o.z = origin.z;
      const d = this.dir;
      d.x = dx;
      d.y = 0;
      d.z = dz;
      const hit = ph.raycast(o, d, maxR, QueryMask.world);
      return hit ? hit.distance : maxR;
    };
    this.ray = (from, dir, maxDist) => {
      if (!ph) return null;
      const hit = ph.raycast(from, dir, maxDist, QueryMask.world);
      return hit ? hit.distance : null;
    };
    const bus = this.bus;
    if (bus) {
      this.offs.push(
        bus.on('player:died', () => this.onPlayerDied()),
        bus.on('level:respawn', (e) => this.onLevelRespawn(e.checkpointId)),
        bus.on('level:unloaded', () => this.stop('stopped')),
        bus.on('level:loaded', () => {
          if (this.physics) this.boss.attach(this.physics);
        }),
      );
    }
  }

  get def(): BossDef {
    return this.options.def;
  }

  get arenaGeometry(): BossArenaGeometry {
    return this.options.arena;
  }

  /**
   * 換競技場（M4-05：訓練場東側的固定競技場 ↔ 任務地圖 Boss 大門外的競技場，位置與朝向依地圖而定）。
   * 戰鬥中先放棄；Boss 回到新競技場的待機位置，地面電弧的地板一併換掉（外觀由 BossVisuals.syncArena 跟上）。
   */
  setArena(arena: BossArenaGeometry): void {
    if (this.options.arena === arena) return;
    this.reset();
    this.options.arena = arena;
    this.boss.arena = arena;
    this.arcs.floor = { center: { x: arena.center[0], z: arena.center[1] }, min: arena.floorMin, max: arena.floorMax, y: arena.floorY };
    this.boss.placeIdle();
    this.arenaVersion++;
  }

  /** 換 Boss（M5-04a：依生態區）。戰鬥中先放棄；同一個定義時不動作。 */
  setDef(def: BossDef): void {
    if (this.options.def === def) return;
    this.reset();
    this.options.def = def;
    this.boss.setDef(def);
    this.scheduler.def = def;
    this.scheduler.reset();
    this.lastPattern = '';
  }

  get active(): boolean {
    return this.state === 'active';
  }

  /** 戰鬥中且 Boss 還在出招（不含死亡演出）。 */
  get fighting(): boolean {
    return this.state === 'active' && this.boss.alive;
  }

  get guardsAlive(): number {
    let n = 0;
    for (const g of this.guards) if (g.alive) n++;
    return n;
  }

  // ── 流程 ─────────────────────────────────────────────

  /** 開始挑戰（終端長按）：目前難度、開場演出、關閉入口。已在戰鬥中時不動作。 */
  /** scale：額外的血量與傷害倍率（M5-03 深潛的層數）。 */
  start(difficulty = this.config.difficulty, scale?: Readonly<{ health: number; damage: number }>): boolean {
    if (this.state === 'active' || !this.config.enabled) return false;
    this.clearAttacks();
    this.killGuards();
    this.difficulty = clampTierIndex(difficulty);
    const tier = difficultyTier(this.difficulty);
    this.boss.resetStats((tier?.health ?? 1) * (scale?.health ?? 1), (tier?.damage ?? 1) * (scale?.damage ?? 1));
    this.boss.startIntro();
    this.scheduler.reset();
    this.state = 'active';
    this.time = 0;
    this.dyingTime = 0;
    this.enrageSeen = false;
    this.outsideTime = 0;
    this.respawnTarget = null;
    this.lastResult = null;
    this.setBarrier(true);
    const attempt = this.options.records?.attempt(this.def.id) ?? 0;
    this.options.onRecordChange?.('boss:start');
    const ev = this.evStart;
    ev.id = this.def.id;
    ev.name = this.def.name;
    ev.difficulty = this.difficulty;
    ev.attempt = attempt;
    this.bus?.emit('boss:start', ev);
    return true;
  }

  /** 放棄、離開、重新開始（stopped）或玩家死亡（failed）：Boss 回到待機、清掉攻擊與護衛、打開入口。 */
  stop(result: 'stopped' | 'failed' = 'stopped'): void {
    if (this.state !== 'active') {
      if (this.state !== 'idle') {
        this.state = 'idle';
        this.setBarrier(false);
      }
      return;
    }
    this.finish(result, false);
  }

  /** 全部重設（標題畫面、重新開始訓練場）。 */
  reset(): void {
    this.stop('stopped');
    this.clearAttacks();
    this.killGuards();
    this.boss.placeIdle();
    this.state = 'idle';
    this.respawnTarget = null;
    this.setBarrier(false);
  }

  private finish(result: BossEndResult, best: boolean): void {
    const phase = this.boss.phaseIndex;
    this.clearAttacks();
    this.killGuards();
    if (result !== 'victory') this.boss.placeIdle();
    this.state = result === 'victory' ? 'victory' : result === 'failed' ? 'failed' : 'idle';
    this.setBarrier(false);
    this.lastResult = result;
    this.lastTime = this.time;
    this.lastBest = best;
    if (result === 'failed') this.stats.fails++;
    const ev = this.evEnd;
    ev.id = this.def.id;
    ev.result = result;
    ev.time = this.time;
    ev.difficulty = this.difficulty;
    ev.phase = phase;
    ev.best = best;
    this.bus?.emit('boss:end', ev);
  }

  // ── 每步 ─────────────────────────────────────────────

  /** 世界時間倍率（M5-02 時間緩流；1 = 正常）。只縮放這個系統，固定步長與玩家不變。 */
  timeScale = 1;

  fixedUpdate(realDt: number): void {
    // 戰鬥紀錄的時間與離場寬限用實際時間；Boss 的動作、攻擊與狂暴計時用緩流後的時間。
    const dt = realDt * this.timeScale;
    this.now += dt;
    const boss = this.boss;
    if (this.state !== 'active') {
      // 勝利後殘骸留在場上（死亡演出結束後隱藏）；其他狀態只推進動畫時鐘。
      if (boss.state !== 'idle' && boss.state !== 'dead') boss.step(dt);
      return;
    }
    this.time += boss.state === 'dying' ? 0 : realDt;
    const player = this.readPlayer();
    // 離開競技場（傳送出去）太久：放棄。
    if (player && !this.insideArena(player.feet)) {
      this.outsideTime += realDt;
      if (this.outsideTime >= this.config.leaveGrace) {
        this.stop('stopped');
        return;
      }
    } else this.outsideTime = 0;
    boss.step(dt);
    // 狂暴在受擊時（applyDamage，兩步之間）開始：和上一步比較，才不會漏發事件（音樂變奏、音效、訊息）。
    if (boss.enraged !== this.enrageSeen) {
      this.enrageSeen = boss.enraged;
      if (boss.enraged && boss.alive) this.emitEnrage();
    }
    switch (boss.state) {
      case 'intro':
        if (boss.stateTime >= this.def.intro.duration) this.beginPhase(0);
        break;
      case 'transition':
        if (boss.stateTime >= this.def.transition.duration) this.beginPhase(boss.phaseIndex + 1);
        break;
      case 'fight': {
        const cs = boss.stepCore(dt);
        if (cs) this.onCoreState(cs);
        if (!this.config.passive) this.schedule();
        break;
      }
      case 'dying':
        this.dyingTime += dt;
        if (this.dyingTime >= this.def.death.duration) this.victory();
        break;
    }
    this.stepAttacks(dt, player);
    this.stepContact(dt, player);
  }

  /** 讀取玩家（寫入 hazardPlayer）。 */
  private readPlayer(): BossPlayerPort | null {
    const p = this.options.getPlayer();
    if (!p) return null;
    const h = this.hazardPlayer;
    copy(h.feet, p.feet);
    copy(h.prevFeet, p.prevFeet);
    h.radius = p.radius;
    h.height = p.height;
    h.grounded = p.grounded;
    this.playerCenter(this.aim);
    return p;
  }

  /** 位置在競技場（外牆內、含墜落區上方與地下）。 */
  insideArena(p: Readonly<Vec3Like>): boolean {
    const a = this.options.arena;
    return p.x >= a.wallMin[0] && p.x <= a.wallMax[0] && p.z >= a.wallMin[1] && p.z <= a.wallMax[1];
  }

  private beginPhase(index: number): void {
    const boss = this.boss;
    boss.enterPhase(index);
    boss.setState('fight');
    this.scheduler.setPhase(boss.phase, this.now);
    const p = boss.phase;
    const ev = this.evPhase;
    ev.id = this.def.id;
    ev.phase = boss.phaseIndex;
    ev.name = p.name;
    ev.stage = 'start';
    boss.getCenter(ev.position);
    this.bus?.emit('boss:phase', ev);
    if (p.guardsOnEnter > 0) {
      const summon = this.def.attacks.find((a): a is SummonAttack => a.kind === 'summon');
      if (summon) this.startSummon(summon, p.guardsOnEnter, false);
    }
  }

  private onPhaseCleared(): void {
    const boss = this.boss;
    if (this.state !== 'active') return;
    // 取消所有攻擊（飛彈原地無害引爆），轉換演出（無敵、鏡頭震動由事件處理）。
    this.clearAttacks(true);
    boss.setState('transition');
    const ev = this.evPhase;
    ev.id = this.def.id;
    ev.phase = boss.phaseIndex;
    ev.name = this.def.phases[boss.phaseIndex + 1]?.name ?? '';
    ev.stage = 'transition';
    boss.getCenter(ev.position);
    this.bus?.emit('boss:phase', ev);
  }

  private onKilled(_info: Readonly<DamageInfo>): void {
    if (this.config.immortal) {
      // 除錯：不會死（停在 1 點機體）。
      this.boss.hull = 1;
      this.boss.setState('fight');
      return;
    }
    this.clearAttacks(true);
    this.killGuards();
    this.dyingTime = 0;
    const ev = this.evDefeated;
    ev.id = this.def.id;
    ev.time = this.time;
    this.boss.getCenter(ev.position);
    this.bus?.emit('boss:defeated', ev);
  }

  private victory(): void {
    const boss = this.boss;
    boss.setState('dead');
    this.stats.victories++;
    const now = this.options.now?.() ?? Date.now();
    const best = this.options.records?.victory(this.def.id, this.time, this.difficulty, now) ?? false;
    this.options.onRecordChange?.('boss:victory');
    const at = boss.getCenter(this.tmp);
    at.y = this.options.arena.floorY + 0.5;
    const tier = difficultyTier(this.difficulty);
    this.options.onVictory?.({ def: this.def, difficulty: this.difficulty, levelBonus: tier?.levelBonus ?? 0, time: this.time, position: at, best });
    this.finish('victory', best);
  }

  private onPlayerDied(): void {
    if (this.state !== 'active') return;
    // Boss 已經擊倒、只剩死亡演出（玩家被飛行中的能量彈打死）：直接結算勝利，不要回滿血重打。
    if (this.boss.state === 'dying') {
      this.victory();
      return;
    }
    // 失敗：玩家在入口重生（main.ts 的重生流程讀 respawnTarget）。
    this.respawnTarget = { pos: this.options.arena.spawn.pos, yaw: this.options.arena.spawn.yaw };
    this.stop('failed');
  }

  /** 玩家重生後呼叫（清除重生點）。 */
  consumeRespawn(): { pos: readonly [number, number, number]; yaw: number } | null {
    const r = this.respawnTarget;
    this.respawnTarget = null;
    return r;
  }

  private onLevelRespawn(_checkpointId: string): void {
    // 戰鬥中掉進墜落區：回到入口（DataLevel 已傳送）並扣血。
    if (this.state !== 'active' || !this.boss.alive) return;
    const player = this.options.getPlayer();
    if (!player || !this.insideArena(player.feet)) return;
    this.stats.falls++;
    this.damagePlayer(this.def.fallDamage, player.feet, null, 'fall', 'status');
  }

  private onCoreState(state: 'closed' | 'opening' | 'open' | 'closing'): void {
    // 晶核開啟前已排入的攻擊也必須遵守暴露期規則。保留已發射的彈體。
    if (state === 'opening') {
      const field = this.scheduler.channels.field.current?.kind;
      if (field === 'hammerfall' || field === 'heatBurst') {
        this.hammer.stop();
        this.burst.stop();
        this.boss.setAnchor(null);
        this.finishChannel('field');
      }
      if (this.scheduler.channels.projectile.current && !this.boss.phase.coreCycle?.openChannels.includes('projectile')) {
        this.icefall.stop();
        this.projectile = null;
        this.finishChannel('projectile');
      }
    }
    const ev = this.evCore;
    ev.id = this.def.id;
    ev.state = state;
    this.boss.coreCenter(ev.position);
    this.bus?.emit('boss:core', ev);
  }

  private emitEnrage(): void {
    const ev = this.evEnrage;
    ev.id = this.def.id;
    this.boss.getCenter(ev.position);
    this.bus?.emit('boss:enrage', ev);
  }

  // ── 攻擊 ─────────────────────────────────────────────

  private schedule(): void {
    const boss = this.boss;
    const phase = boss.phase;
    const core = phase.coreCycle;
    const exposed = core !== null && boss.core !== 'closed';
    const pick = this.scheduler.update(this.now, {
      enraged: boss.enraged,
      channelOpen: (ch) => !exposed || core.openChannels.includes(ch),
      canUse: (a) => {
        if (a.kind === 'summon') return this.guardsAlive < a.maxAlive && this.summon === null;
        if (!core || (a.kind !== 'heatBurst' && a.kind !== 'hammerfall')) return true;
        // 至少能完成首擊才開始，避免連續出現空預警。
        return !exposed && core.closed - boss.coreTime > a.warn + (a.kind === 'hammerfall' ? a.fallTime : 0);
      },
    });
    if (pick) this.startAttack(pick);
  }

  /** 開始一個攻擊（除錯：調參面板可直接呼叫）。 */
  startAttack(a: BossAttackDef): void {
    const boss = this.boss;
    this.stats.attacks++;
    this.scheduler.channels[a.channel].current = a;
    const speed = boss.enraged ? this.def.enrage.speedMult : 1;
    switch (a.kind) {
      case 'laserWalls': {
        const o = this.tmp;
        o.x = boss.position.x;
        o.y = this.options.arena.floorY;
        o.z = boss.position.z;
        boss.setAnchor(o.x, o.z);
        const dir = this.rng.chance(0.5) ? 1 : -1;
        this.lasers.start(a, o, this.rng.range(0, Math.PI * 2), dir, speed, boss.enraged ? this.def.enrage.extraWalls : 0);
        this.lasers.damage = a.damage * boss.damageMult;
        break;
      }
      case 'arcZones': {
        const pattern = this.pickPattern(a);
        this.arcs.start(a, pattern, boss.damageMult);
        break;
      }
      case 'missiles':
      case 'volley': {
        const extra = a.kind === 'missiles' && boss.enraged ? this.def.enrage.extraMissiles : 0;
        const total = a.kind === 'missiles' ? a.count + extra : a.bursts;
        this.projectile = { attack: a, time: 0, fired: 0, total, firing: false };
        break;
      }
      case 'ringWave': {
        const o = this.tmp;
        o.x = boss.position.x;
        o.y = this.options.arena.floorY;
        o.z = boss.position.z;
        boss.setAnchor(o.x, o.z);
        this.rings.start(a, o, boss.damageMult, speed, boss.enraged ? this.def.enrage.extraWalls : 0);
        break;
      }
      case 'icefall':
        this.icefall.start(a, boss.damageMult, boss.enraged ? this.def.enrage.extraMissiles : 0);
        break;
      case 'pourLanes':
        this.pour.start(a, this.rng.chance(0.5) ? 'x' : 'z', this.rng.chance(0.5) ? 1 : 0, boss.damageMult, boss.enraged ? this.def.enrage.extraWalls : 0);
        break;
      case 'hammerfall':
        this.hammer.start(a, boss.damageMult, boss.enraged ? this.def.enrage.extraMissiles : 0);
        break;
      case 'heatBurst':
        boss.setAnchor(boss.position.x, boss.position.z);
        this.burst.start(a, boss.getCenter(this.tmp), boss.damageMult);
        break;
      case 'rootLanes':
      case 'bloomField':
        this.sprout.start(a, this.arcs.floor, this.rng, boss.damageMult, boss.enraged ? this.def.enrage : null);
        break;
      case 'summon':
        this.startSummon(a, a.count, true);
        break;
    }
    this.setWarning(a);
    this.emitAttack(a, 'warn');
  }

  private lastPattern = '';

  private pickPattern(a: ArcZonesAttack) {
    const pool = a.patterns.filter((p) => p.id !== this.lastPattern || a.patterns.length === 1);
    let total = 0;
    for (const p of pool) total += Math.max(0, p.weight);
    let r = this.rng.float() * total;
    let pick = pool[pool.length - 1]!;
    for (const p of pool) {
      r -= Math.max(0, p.weight);
      if (r < 0) {
        pick = p;
        break;
      }
    }
    this.lastPattern = pick.id;
    return pick;
  }

  private startSummon(a: SummonAttack, count: number, scheduled: boolean): void {
    const arena = this.options.arena;
    const points: Vec3Like[] = [];
    const n = Math.max(1, Math.floor(count));
    const base = this.rng.range(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const ang = base + (i / n) * Math.PI * 2;
      points.push({ x: arena.center[0] + Math.cos(ang) * 12, y: arena.floorY + 8 + this.rng.range(0, 2), z: arena.center[1] + Math.sin(ang) * 12 });
    }
    this.summon = { attack: a, time: 0, points };
    if (!scheduled) {
      // 換階段的召喚不佔用排程頻道。
      this.emitAttack(a, 'warn');
    }
  }

  private setWarning(a: BossAttackDef): void {
    if (a.channel === 'summon') return;
    const w = this.warnings[a.channel];
    w.active = true;
    w.name = a.name;
    w.hint = a.hint;
    w.remaining = a.warn;
    w.color = a.color;
    this.refreshWarning(0);
  }

  /** HUD 持有固定物件。兩個倒數各自進行，場地站位優先。 */
  private refreshWarning(dt: number): void {
    const { field, projectile } = this.warnings;
    if (field.active && (field.remaining -= dt) <= 0) field.active = false;
    if (projectile.active && (projectile.remaining -= dt) <= 0) projectile.active = false;
    if (field.active || projectile.active) Object.assign(this.warning, field.active ? field : projectile);
    else this.warning.active = false;
  }

  private emitAttack(a: BossAttackDef, stage: 'warn' | 'fire' | 'end'): void {
    const ev = this.evAttack;
    ev.id = this.def.id;
    ev.attack = a.id;
    ev.kind = a.kind;
    ev.stage = stage;
    if (a.kind === 'laserWalls') copy(ev.position, this.lasers.origin);
    else if (a.kind === 'ringWave') copy(ev.position, this.rings.origin);
    else this.boss.getCenter(ev.position);
    this.bus?.emit('boss:attack', ev);
  }

  private finishChannel(channel: BossChannel): void {
    if (channel !== 'summon') {
      this.warnings[channel].active = false;
      this.refreshWarning(0);
    }
    const a = this.scheduler.channels[channel].current;
    this.scheduler.finish(channel, this.now, this.boss.enraged);
    if (a) this.emitAttack(a, 'end');
  }

  private stepAttacks(dt: number, player: BossPlayerPort | null): void {
    const boss = this.boss;
    const hp = player && player.alive ? this.hazardPlayer : null;
    this.refreshWarning(dt);
    // 雷射牆。
    if (this.lasers.busy) {
      const was = this.lasers.stage;
      const hits = this.lasers.step(dt, hp, this.clip, this.now);
      if (was === 'warn' && this.lasers.stage === 'active') this.emitAttackByKind('laserWalls', 'fire');
      for (const h of hits) {
        this.stats.laserHits++;
        this.damagePlayer(this.lasers.damage, h.point, this.lasers.origin, 'laser', 'hitscan');
      }
      if (!this.lasers.busy) {
        boss.setAnchor(null);
        if (this.scheduler.channels.field.current?.kind === 'laserWalls') this.finishChannel('field');
      }
    }
    // 地面電弧。
    if (this.arcs.busy) {
      const was = this.arcs.stage;
      const tick = this.arcs.step(dt, hp as HazardPlayer | null);
      if (was === 'warn' && this.arcs.stage === 'active') this.emitAttackByKind('arcZones', 'fire');
      if (tick) {
        this.stats.arcHits++;
        this.damagePlayer(tick.damage, tick.point, null, 'arc', 'splash');
      }
      if (!this.arcs.busy && this.scheduler.channels.field.current?.kind === 'arcZones') this.finishChannel('field');
    }
    // 霜環（M5-04a）：每放出一道發一次 fire。
    if (this.rings.busy) {
      const h = this.rings.step(dt, hp);
      if (this.rings.launched > 0) this.emitAttackByKind('ringWave', 'fire');
      if (h) {
        this.stats.ringHits++;
        this.damagePlayer(h.damage, h.point, h.from, 'ring', 'splash');
      }
      if (!this.rings.busy) {
        boss.setAnchor(null);
        if (this.scheduler.channels.field.current?.kind === 'ringWave') this.finishChannel('field');
      }
    }
    // 落冰（M5-04a）：每根落地發一次 fire（位置 = 落點）。
    if (this.icefall.busy) {
      const h = this.icefall.step(dt, hp, this.options.arena.floorY, this.rng);
      for (const p of this.icefall.impacts) this.emitImpact(p);
      if (h) {
        this.stats.icefallHits++;
        this.damagePlayer(h.damage, h.point, h.from, 'icefall', 'splash');
      }
      if (!this.icefall.busy && this.scheduler.channels.projectile.current?.kind === 'icefall') this.finishChannel('projectile');
    }
    this.stepCast(dt, hp);
    // 根列與花區（M5-04c）。
    if (this.sprout.busy) this.sprout.step(dt, hp, this.rng, this.sproutPort);
    // 投射物（飛彈齊射、能量彈）。
    const pr = this.projectile;
    if (pr) {
      pr.time += dt;
      const a = pr.attack;
      if (!pr.firing && pr.time >= a.warn) {
        pr.firing = true;
        pr.time = 0;
        this.emitAttack(a, 'fire');
      }
      if (pr.firing) {
        const interval = a.interval;
        while (pr.fired < pr.total && pr.time >= pr.fired * interval) {
          if (a.kind === 'missiles') this.launchMissile(a, pr.fired, pr.total);
          else this.fireVolley(a, pr.fired);
          pr.fired++;
        }
        if (pr.fired >= pr.total) {
          this.projectile = null;
          if (this.scheduler.channels.projectile.current) this.finishChannel('projectile');
        }
      }
    }
    // 召喚。
    const sm = this.summon;
    if (sm) {
      sm.time += dt;
      if (sm.time >= sm.attack.warn) {
        this.summon = null;
        this.emitAttack(sm.attack, 'fire');
        for (const p of sm.points) {
          const g = this.options.world?.spawnGuard?.(sm.attack.enemy, p, this.difficulty) ?? null;
          if (g) {
            this.guards.push(g);
            this.stats.guardsSpawned++;
          }
        }
        for (let i = this.guards.length - 1; i >= 0; i--) if (!this.guards[i]!.alive) this.guards.splice(i, 1);
        if (this.scheduler.channels.summon.current) this.finishChannel('summon');
      }
    }
    // 飛彈飛行。
    if (this.missiles.activeCount > 0) {
      const target = hp ? this.playerCenter(this.center) : null;
      const blasts = this.missiles.step(dt, target, this.ray);
      for (const b of blasts) {
        let hit = false;
        if (hp && player) {
          const c = this.playerCenter(this.tmpB);
          const d = Math.hypot(c.x - b.position.x, c.y - b.position.y, c.z - b.position.z) - hp.radius;
          const dmg = blastDamage(Math.max(0, d), b.missile.radius, b.missile.damage, b.missile.edgeMult);
          if (dmg > 0) {
            hit = true;
            this.stats.missileHits++;
            this.damagePlayer(dmg, c, b.position, 'missile', 'splash');
          }
        }
        const ev = this.evMissile;
        ev.id = this.def.id;
        ev.stage = 'blast';
        copy(ev.position, b.position);
        ev.radius = b.missile.radius;
        ev.hitPlayer = hit;
        this.bus?.emit('boss:missile', ev);
      }
    }
  }

  /** 鑄核巨像的攻擊（M5-04b）：每一拍、每一擊、放出熱浪各發一次 fire。 */
  private stepCast(dt: number, hp: HazardPlayer | null): void {
    if (this.pour.busy) {
      const h = this.pour.step(dt, hp);
      if (this.pour.started >= 0) this.emitAttackByKind('pourLanes', 'fire');
      if (h) {
        this.stats.pourHits++;
        this.damagePlayer(h.damage, h.point, h.from, 'pour', 'splash');
      }
      if (!this.pour.busy && this.scheduler.channels.field.current?.kind === 'pourLanes') this.finishChannel('field');
    }
    if (this.hammer.busy) {
      const h = this.hammer.step(dt, hp, this.options.arena.floorY);
      // 每組鍛擊先砸圓心再震外圈，落地後圓心立刻安全。
      const a = this.hammer.attack;
      if (a && this.hammer.stage === 'active') {
        const t = this.hammer.setTime;
        const falling = t < a.fallTime;
        const w = this.warnings.field;
        w.remaining = Math.max(0, a.fallTime + (falling ? 0 : a.ringDelay) - t);
        w.active = w.remaining > 0;
        w.hint = falling ? '跑出紅圈，避開落錘' : '回到白圈內，或跳過外圈震波';
        this.refreshWarning(0);
      }
      if (this.hammer.impact) this.emitImpact(this.hammer.pos, 'hammerfall');
      if (h) {
        this.stats.hammerHits++;
        this.damagePlayer(h.damage, h.point, h.from, 'hammer', 'splash');
      }
      if (!this.hammer.busy && this.scheduler.channels.field.current?.kind === 'hammerfall') this.finishChannel('field');
    }
    if (this.burst.busy) {
      const h = this.burst.step(dt, hp, this.boss.getCenter(this.tmp), this.ray);
      if (this.burst.released) this.emitAttackByKind('heatBurst', 'fire');
      if (h) {
        this.stats.burstHits++;
        this.damagePlayer(h.damage, h.point, h.from, 'burst', 'splash');
      }
      if (!this.burst.busy) {
        this.boss.setAnchor(null);
        if (this.scheduler.channels.field.current?.kind === 'heatBurst') this.finishChannel('field');
      }
    }
  }

  /** 根列與花區的回呼（M5-04c）。 */
  private readonly sproutPort: SproutPort = {
    hit: (kind, h) => {
      this.stats.sproutHits++;
      this.damagePlayer(h.damage, h.point, h.from, kind, 'splash');
    },
    impact: (kind, at) => this.emitImpact(at, kind),
    done: (kind) => {
      if (this.scheduler.channels.field.current?.kind === kind) this.finishChannel('field');
    },
  };

  private emitImpact(at: Readonly<Vec3Like>, kind: BossAttackKind = 'icefall'): void {
    const a = this.def.attacks.find((x) => x.kind === kind);
    if (!a) return;
    const ev = this.evAttack;
    ev.id = this.def.id;
    ev.attack = a.id;
    ev.kind = a.kind;
    ev.stage = 'fire';
    copy(ev.position, at);
    this.bus?.emit('boss:attack', ev);
  }

  private emitAttackByKind(kind: BossAttackKind, stage: 'warn' | 'fire' | 'end'): void {
    const a = this.def.attacks.find((x) => x.kind === kind);
    if (a) this.emitAttack(a, stage);
  }

  private launchMissile(a: MissilesAttack, i: number, total: number): void {
    const boss = this.boss;
    const ang = boss.spin + (i / Math.max(1, total)) * Math.PI * 2;
    const from = this.tmp;
    from.x = boss.position.x + Math.cos(ang) * 1.6;
    from.y = boss.position.y + 1.6;
    from.z = boss.position.z - Math.sin(ang) * 1.6;
    const d = this.dir;
    d.x = Math.cos(ang) * 0.55;
    d.y = 1;
    d.z = -Math.sin(ang) * 0.55;
    const speed = boss.enraged ? this.def.enrage.speedMult : 1;
    const m = this.missiles.launch(a, from, d, boss.id, boss.damageMult, speed);
    if (!m) return;
    const ev = this.evMissile;
    ev.id = this.def.id;
    ev.stage = 'launch';
    copy(ev.position, from);
    ev.radius = a.radius;
    ev.hitPlayer = false;
    this.bus?.emit('boss:missile', ev);
  }

  private fireVolley(a: VolleyAttack, burst: number): void {
    const fire = this.options.world?.fireBolt;
    if (!fire) return;
    const boss = this.boss;
    const c = this.playerCenter(this.center);
    const o = boss.getCenter(this.tmpB);
    let dx = c.x - o.x;
    let dy = c.y - o.y;
    let dz = c.z - o.z;
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l;
    dy /= l;
    dz /= l;
    const yaw0 = Math.atan2(dz, dx);
    const h = Math.hypot(dx, dz);
    const n = Math.max(1, a.perBurst);
    const spread = (a.spreadDeg * Math.PI) / 180;
    // 每輪交錯半格，避免同一個空隙一直安全。
    const offset = burst % 2 === 1 ? 0.5 : 0;
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0 : (i + offset) / (n - 1 + (offset ? 1 : 0)) - 0.5;
      const yaw = yaw0 + t * spread;
      const d = this.dir;
      d.x = Math.cos(yaw) * h;
      d.y = dy;
      d.z = Math.sin(yaw) * h;
      const from = this.tmp;
      from.x = o.x + d.x * 2.6;
      from.y = o.y + d.y * 2.6;
      from.z = o.z + d.z * 2.6;
      fire(boss.id, from, d, a.speed, a.damage * boss.damageMult, a.radius, `${this.def.id}:${a.id}`);
      this.stats.boltsFired++;
    }
  }

  private playerCenter(out: Vec3Like): Vec3Like {
    const h = this.hazardPlayer;
    out.x = h.feet.x;
    out.y = h.feet.y + h.height * 0.5;
    out.z = h.feet.z;
    return out;
  }

  // ── 接觸與傷害 ───────────────────────────────────────

  private stepContact(dt: number, player: BossPlayerPort | null): void {
    this.contactCooldown = Math.max(0, this.contactCooldown - dt);
    const boss = this.boss;
    if (!player || !player.alive || !boss.alive || this.contactCooldown > 0) return;
    const c = this.playerCenter(this.center);
    // 膠囊軸上的三個點（腳底 + 半徑、中心、頭頂 − 半徑）到機體的距離。
    const h = this.hazardPlayer;
    const q = this.tmpB;
    copy(q, h.feet);
    q.y += h.radius;
    let d = boss.contactDistance(q);
    d = Math.min(d, boss.contactDistance(c));
    q.y = h.feet.y + h.height - h.radius;
    d = Math.min(d, boss.contactDistance(q));
    if (d > h.radius + 0.05) return;
    this.contactCooldown = this.def.contact.cooldown;
    this.stats.contactHits++;
    // 推開（水平往外 + 往上），站不上機體。
    const p = boss.position;
    let dx = c.x - p.x;
    let dz = c.z - p.z;
    const l = Math.hypot(dx, dz);
    if (l < 1e-3) {
      dx = 1;
      dz = 0;
    } else {
      dx /= l;
      dz /= l;
    }
    const k = this.def.contact.knockback;
    const dv = this.dir;
    dv.x = dx * k;
    dv.y = c.y > p.y ? 4 : -2;
    dv.z = dz * k;
    player.impulse(dv);
    this.damagePlayer(this.def.contact.damage * boss.damageMult, c, boss.getCenter(this.tmpB), 'contact', 'melee');
  }

  /** 對玩家造成傷害（Dash 無敵照常生效，墜落除外）。from：傷害來源位置（受擊方向指示）；null = 從正上方。 */
  private damagePlayer(amount: number, point: Readonly<Vec3Like>, from: Readonly<Vec3Like> | null, kind: string, damageKind: DamageInfo['kind']): void {
    const player = this.options.getPlayer();
    const target = player?.target ?? null;
    if (!target || !target.alive || !(amount > 0)) return;
    const info = this.info;
    info.amount = amount;
    info.isCrit = false;
    copy(info.point, point);
    let dx = 0;
    let dy = -1;
    let dz = 0;
    let dist = 1;
    if (from) {
      dx = point.x - from.x;
      dy = point.y - from.y;
      dz = point.z - from.z;
      dist = Math.hypot(dx, dy, dz);
      if (dist < 1e-4) {
        dx = 0;
        dy = -1;
        dz = 0;
        dist = 1;
      } else {
        dx /= dist;
        dy /= dist;
        dz /= dist;
      }
    }
    info.dir.x = dx;
    info.dir.y = dy;
    info.dir.z = dz;
    info.normal.x = -dx;
    info.normal.y = -dy;
    info.normal.z = -dz;
    info.source = this.boss.id;
    info.weaponId = `${this.def.id}:${kind}`;
    info.isKill = false;
    info.target = target;
    info.zone = 'body';
    info.kind = damageKind;
    info.shotId = 0;
    info.distance = dist;
    info.element = kind === 'arc' || kind === 'ring' || kind === 'icefall' || kind === 'pour' || kind === 'hammer' || kind === 'burst' || kind === 'bloom' ? (this.def.element ?? 'arc') : null;
    info.layer = null;
    const out = target.applyDamage(info);
    info.isKill = out.killed;
    this.bus?.emit('combat:damage', info);
  }

  // ── 清除 ─────────────────────────────────────────────

  /** 取消所有進行中的攻擊（harmless：飛彈原地無害引爆，發出爆炸事件給特效）。 */
  private clearAttacks(harmless = false): void {
    this.lasers.stop();
    this.arcs.stop();
    this.rings.stop();
    this.icefall.stop();
    this.pour.stop();
    this.hammer.stop();
    this.burst.stop();
    this.sprout.stop();
    this.boss.setAnchor(null);
    this.projectile = null;
    this.summon = null;
    this.warnings.field.active = this.warnings.projectile.active = this.warning.active = false;
    if (harmless) {
      for (const b of this.missiles.detonateAll()) {
        const ev = this.evMissile;
        ev.id = this.def.id;
        ev.stage = 'blast';
        copy(ev.position, b.position);
        ev.radius = b.missile.radius;
        ev.hitPlayer = false;
        this.bus?.emit('boss:missile', ev);
      }
    } else this.missiles.clear();
    for (const ch of ['field', 'projectile', 'summon'] as const) this.scheduler.cancel(ch, this.now);
  }

  private killGuards(): void {
    for (const g of this.guards) if (g.alive) g.killSelf(`${this.def.id}:shutdown`);
    this.guards.length = 0;
  }

  // ── 入口屏障 ─────────────────────────────────────────

  get barrierClosed(): boolean {
    return this.barrierCollider !== null;
  }

  private setBarrier(closed: boolean): void {
    const ph = this.physics;
    if (closed === this.barrierClosed) return;
    if (closed) {
      if (ph) {
        const b = this.options.arena.barrier;
        const desc = RAPIER.ColliderDesc.cuboid(b.size[0] / 2, b.size[1] / 2, b.size[2] / 2).setTranslation(b.pos[0], b.pos[1], b.pos[2]);
        desc.setCollisionGroups(COLLISION_PRESETS.world);
        this.barrierCollider = ph.createStaticCollider(desc);
        this.barrierGen = ph.generation;
        ph.markDirty();
      } else this.barrierCollider = {} as RAPIER.Collider;
    } else {
      if (ph && this.barrierCollider && this.barrierGen === ph.generation) ph.removeCollider(this.barrierCollider, this.barrierGen);
      this.barrierCollider = null;
      ph?.markDirty();
    }
    this.bus?.emit('boss:barrier', { closed });
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.reset();
    this.boss.dispose();
  }
}

function copy(dst: Vec3Like, src: Readonly<Vec3Like>): void {
  dst.x = src.x;
  dst.y = src.y;
  dst.z = src.z;
}
