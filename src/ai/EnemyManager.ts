// 敵人管理（M3-01，GameSystem 'enemies'，order ai）：生成與移除、活躍上限、思考分頻（近 30 Hz／遠 10 Hz，錯開排程）、
// 每個固定步更新 Detour 群體與各敵人、敵方投射物（HostileBolts 物件池）、聽覺（槍聲與爆炸）、警報分享、事件與掉落。
// M3-02 的敵人與 M3-03 的導演沿用：spawn(def, position, opts) 回傳 Enemy（超過上限或沒有導航網格時回傳 null）。
// M3-02：拋射物（Ordnance：手雷、火箭與落點標記）、俯衝的接觸傷害、部署的砲台（主人被擊毀時停機）、織網者護盾的光束、
// 正面能量盾擋下的事件、死亡碎片（EnemyVisuals.shatter）、掉落機率（EnemyDef.lootChance；自爆與停機不掉落）。
// M3-03：精英（生成選項 elite；elite:spawned／elite:affix 事件、死亡爆炸（拋射物的地面標記 + 引信）、分裂、反射護盾的反射傷害、
// 傳送預警的外觀）、掉落帶難度與等級加成（精英固定用「精英」來源並可能多擲幾次）、id 查詢（get）、
// 額外的預警外觀掛鉤（telegraphHooks：遭遇戰的生成預警）。
import { deathCause, type DeathCause } from '@/ai/deathCause';
import { AI_CONFIG, type AiConfig } from '@/ai/AiConfig';
import { ATTACK_CONFIG, type AttackConfig, type AttackEnv } from '@/ai/attacks';
import { Enemy, type EnemyPlayerView, type EnemySpawnOptions, type EnemyWorld } from '@/ai/Enemy';
import type { AttackDef, EnemyDef } from '@/ai/EnemyDef';
import { Ordnance, type Shell } from '@/ai/Ordnance';
import type { EnemyVisuals } from '@/ai/EnemyVisuals';
import { FlyingLocomotion, GroundLocomotion, LOCOMOTION_CONFIG, type FlyingContext, type LocomotionConfig } from '@/ai/locomotion';
import type { FlyGraph } from '@/ai/nav/FlyGraph';
import type { NavWorld } from '@/ai/nav/NavMesh';
import { createDamageInfo, type DamageInfo, type Damageable, type DefenseLayer } from '@/combat/Damage';
import { sweepSphereCapsule } from '@/combat/sweep';
import { HostileBolts, type CapsuleLike, type HostileBolt } from '@/combat/HostileBolts';
import type { TargetPlayerInfo } from '@/combat/targets/TargetManager';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import type { EnemyStatMod } from '@/ai/EnemyStats';
import { SystemOrder, type FrameInfo, type GameSystem } from '@/core/Game';
import { Rng } from '@/core/Rng';
import type { DropSource } from '@/loot/LootTables';
import { difficultyTier } from '@/ai/difficulty';
import type { TelegraphVisuals } from '@/ai/Telegraphs';
import { ELITE_AFFIXES, ELITE_BEHAVIOR, eliteLootRolls } from '@/elites/EliteAffixes';
import { BOLT_CORE, BOLT_STYLE, HOSTILE_BOLT_LOOK } from '@/fx/PlasmaBolts';
import type { EliteEventKind, EliteEventPhase, EliteWorld } from '@/elites/EliteState';
import { roleHex } from '@/fx/language/VisualLanguage';
import { QueryMask } from '@/physics/groups';
import type { Physics, Vec3Like } from '@/physics/Physics';

export interface EnemyManagerOptions {
  physics?: Physics | null;
  bus?: EventBus<GameEvents> | undefined;
  nav: NavWorld;
  flyGraph?: FlyGraph | null;
  visuals?: EnemyVisuals | null;
  getPlayer?: () => TargetPlayerInfo | null;
  getPlayerVelocity?: () => Readonly<Vec3Like> | null;
  getPlayerYaw?: () => number;
  getPlayerTarget?: () => Damageable | null;
  /** 玩家閃避無敵中（Dash）：投射物穿過，onDodge 通知 PlayerHealth。 */
  isPlayerEvading?: () => boolean;
  onDodge?: (source: string, weaponId: string) => void;
  /** 擊毀時掉落（LootSpawner.drop）；ctx：難度階級與敵人等級加成（M3-03）。 */
  onLoot?: (source: DropSource, at: Readonly<Vec3Like>, ctx: Readonly<EnemyLootContext>) => void;
  clearStatus?: (target: Damageable) => void;
  /** 畫面插值用的相機位置（遠處簡化動畫）。 */
  getCameraPosition?: () => Readonly<Vec3Like>;
  config?: AiConfig;
  attackConfig?: AttackConfig;
  locoConfig?: LocomotionConfig;
  seed?: number;
}

const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });

/** 掉落的情境（M3-03）：敵人的難度階級與等級加成（難度表）。 */
export interface EnemyLootContext {
  difficulty: number;
  levelBonus: number;
  elite: boolean;
}

/** 額外的預警外觀（每畫面在敵人的預警之後呼叫；遭遇戰的生成預警）。 */
export type TelegraphHook = (tg: TelegraphVisuals, time: number, alpha: number) => void;

export class EnemyManager implements GameSystem, EnemyWorld, EliteWorld {
  readonly name = 'enemies';
  readonly order = SystemOrder.ai;
  readonly enemies: Enemy[] = [];
  /** M4-05：套用到每個新生成敵人的數值修正（任務修飾詞「護盾強化」；任務結束時清空）。 */
  globalMods: EnemyStatMod[] = [];
  readonly bolts: HostileBolts;
  readonly ordnance: Ordnance;
  readonly config: AiConfig;
  readonly attackConfig: AttackConfig;
  readonly locoConfig: LocomotionConfig;
  readonly nav: NavWorld;
  readonly attackEnv: AttackEnv & { player: AttackEnv['player'] };
  readonly flyingContext: FlyingContext & { flyers: FlyingLocomotion[]; time: number };
  player: EnemyPlayerView | null = null;
  time = 0;
  /** 監看：上一個固定步的 AI 更新時間（ms）、每秒思考次數、累計生成與擊毀。 */
  readonly stats = {
    stepMs: 0,
    stepMsAvg: 0,
    thinksPerSec: 0,
    spawned: 0,
    killed: 0,
    rejected: 0,
    alerts: 0,
    blocked: 0,
    wards: 0,
    deployed: 0,
    leaps: 0,
    dives: 0,
    diveHits: 0,
    // M3-03：精英。
    elites: 0,
    eliteKills: 0,
    splits: 0,
    volatiles: 0,
    reflected: 0,
    blinks: 0,
    berserks: 0,
  };
  /** 額外的預警外觀（M3-03：遭遇戰的生成預警）。 */
  readonly telegraphHooks: TelegraphHook[] = [];
  /** 世界時間倍率（M5-02 時間緩流；1 = 正常）。只縮放這個系統，固定步長與玩家不變。 */
  timeScale = 1;
  private readonly byId = new Map<string, Enemy>();
  private readonly lootCtx: EnemyLootContext = { difficulty: 0, levelBonus: 0, elite: false };
  private readonly evElite: GameEvents['elite:spawned'] = { id: '', defId: '', affixes: [], position: v3() };
  private readonly evAffix: GameEvents['elite:affix'] = { id: '', defId: '', kind: 'reflect', phase: 'start', position: v3() };
  private readonly reflectInfo: DamageInfo = createDamageInfo();
  private thinkCount = 0;
  private thinkWindow = 0;
  private readonly rng: Rng;
  private nextId = 1;
  private readonly offs: (() => void)[] = [];
  private readonly playerView: {
    feet: Vec3Like;
    center: Vec3Like;
    eye: Vec3Like;
    velocity: Vec3Like;
    yaw: number;
    radius: number;
    target: Damageable | null;
  } = { feet: v3(), center: v3(), eye: v3(), velocity: v3(), yaw: 0, radius: 0.4, target: null };
  private readonly capsule: CapsuleLike = { a: v3(), b: v3(), radius: 0.4 };
  private readonly boltStyle = new Map<string, { radius: number; trail: number }>();
  private readonly losDir = v3();
  private readonly tmp = v3();
  private readonly cause: DeathCause = { style: 'plain', over: false, dx: 0, dy: 0, dz: 0 };
  private readonly hearEye = v3();
  private readonly evSpawned: GameEvents['enemy:spawned'] = { id: '', defId: '', position: v3() };
  private readonly evKilled: GameEvents['enemy:killed'] = { id: '', defId: '', point: v3(), weaponId: '', isCrit: false, loot: null, byPlayer: true };
  private readonly evTargetKilled: GameEvents['target:killed'] = { id: '', kind: 'enemy', point: v3(), weaponId: '', isCrit: false };
  private readonly evRemoved: GameEvents['enemy:removed'] = { id: '', defId: '' };
  private readonly evState: GameEvents['enemy:state'] = { id: '', defId: '', from: '', to: '' };
  private readonly evAlert: GameEvents['enemy:alert'] = { id: '', defId: '', position: v3(), shared: false };
  private readonly evBroken: GameEvents['target:layerBroken'] = { id: '', layer: 'shield', point: v3() };
  private readonly evBlocked: GameEvents['enemy:blocked'] = { id: '', point: v3(), normal: v3() };
  private readonly evLeap: GameEvents['enemy:leap'] = { id: '', defId: '', position: v3(), target: v3() };
  private readonly evDive: GameEvents['enemy:dive'] = { id: '', defId: '', phase: 'start', position: v3() };
  private readonly evAbility: GameEvents['enemy:ability'] = { id: '', defId: '', kind: 'ward', position: v3(), count: 0 };
  private readonly meleeInfo: DamageInfo = createDamageInfo();
  private readonly seg = v3();
  private readonly ordPlayer: { center: Vec3Like; radius: number; target: Damageable | null } = { center: v3(), radius: 0.4, target: null };

  constructor(private readonly options: EnemyManagerOptions) {
    this.nav = options.nav;
    this.config = options.config ?? AI_CONFIG;
    this.attackConfig = options.attackConfig ?? ATTACK_CONFIG;
    this.locoConfig = options.locoConfig ?? LOCOMOTION_CONFIG;
    this.rng = new Rng(options.seed ?? 0x5eed_a1);
    this.bolts = new HostileBolts({
      physics: options.physics ?? null,
      bus: options.bus,
      capacity: this.config.boltCapacity,
      getPlayerCapsule: () => this.playerCapsule(),
      getPlayerTarget: () => this.options.getPlayerTarget?.() ?? null,
      isPlayerEvading: options.isPlayerEvading,
      onDodge: (b) => this.options.onDodge?.(b.source, b.weaponId),
    });
    this.ordnance = new Ordnance({
      physics: options.physics ?? null,
      bus: options.bus,
      capacity: this.config.ordnanceCapacity,
      getPlayer: () => {
        const pl = this.player;
        if (!pl) return null;
        const o = this.ordPlayer;
        copy(o.center, pl.center);
        o.radius = pl.radius;
        o.target = pl.target;
        return o;
      },
    });
    this.attackEnv = { physics: options.physics ?? null, bolts: this.bolts, bus: options.bus, player: null, config: this.attackConfig, ordnance: this.ordnance };
    this.flyingContext = { physics: options.physics!, graph: options.flyGraph ?? null, flyers: [], time: 0 };
    const bus = options.bus;
    if (bus) {
      this.offs.push(
        bus.on('weapon:fire', (e) => this.hear(e.origin, this.config.gunshotHearing)),
        bus.on('weapon:explosion', (e) => this.hear(e.point, e.radius * this.config.explosionHearingMult)),
        bus.on('level:unloaded', () => this.clear()),
      );
    }
  }

  get physics(): Physics | null {
    return this.options.physics ?? null;
  }

  get flyGraph(): FlyGraph | null {
    return this.options.flyGraph ?? null;
  }

  get visuals(): EnemyVisuals | null {
    return this.options.visuals ?? null;
  }

  /** 存活中的敵人數。 */
  get aliveCount(): number {
    let n = 0;
    for (const e of this.enemies) if (e.alive) n++;
    return n;
  }

  get count(): number {
    return this.enemies.length;
  }

  /** 生成一個敵人；超過上限、地面敵人沒有導航網格或不在網格附近時回傳 null。opts：難度、主人（M3-02）。 */
  spawn(def: EnemyDef, at: Readonly<Vec3Like>, opts: EnemySpawnOptions = {}): Enemy | null {
    if (this.enemies.length >= this.config.maxActive) {
      this.stats.rejected++;
      return null;
    }
    if (def.locomotion === 'ground' && !this.nav.available) {
      this.stats.rejected++;
      return null;
    }
    const id = `enemy-${this.nextId++}`;
    const e = new Enemy(id, def, this.rng.fork(), this, opts);
    if (!e.spawn(at, this.physics)) {
      this.stats.rejected++;
      e.dispose();
      return null;
    }
    if (e.loco instanceof FlyingLocomotion) {
      if (this.physics) e.loco.refine(this.physics);
      this.flyingContext.flyers.push(e.loco);
    }
    const interval = 1 / Math.max(1, this.config.nearHz);
    e.thinkTimer = this.rng.range(0, interval);
    e.brain.machine.onChange = (from, to) => this.emitState(e, from, to);
    this.enemies.push(e);
    this.byId.set(id, e);
    this.stats.spawned++;
    this.visuals?.register(def);
    this.registerBoltStyle(def);
    const ev = this.evSpawned;
    ev.id = id;
    ev.defId = def.id;
    copy(ev.position, e.position);
    this.options.bus?.emit('enemy:spawned', ev);
    if (e.elite) {
      this.stats.elites++;
      const ee = this.evElite;
      ee.id = id;
      ee.defId = def.id;
      ee.affixes = e.elite.affixes;
      copy(ee.position, e.position);
      this.options.bus?.emit('elite:spawned', ee);
    }
    return e;
  }

  /** 依 id 找敵人（存在中的，含死亡動畫中）。 */
  get(id: string): Enemy | null {
    return this.byId.get(id) ?? null;
  }

  /** Boss 的散射（weaponId = `${Boss id}:${攻擊 id}`）：四個 Boss 都是黑芯紅緣，最寬處 = 判定的直徑；pollen = 圓的花粉球（殘影短），否則是尖刺。radius = 判定半徑（m）。 */
  registerDart(weaponId: string, radius: number, pollen = false): void {
    this.darts.set(weaponId, { radius: radius / BOLT_CORE, trail: pollen ? 0.7 : 2.6, style: pollen ? BOLT_STYLE.pollen : BOLT_STYLE.dart });
  }
  private readonly darts = new Map<string, { readonly radius: number; readonly trail: number; readonly style: number }>();

  private registerBoltStyle(def: EnemyDef): void {
    for (const a of def.attacks) {
      const key = `${def.id}:${a.id}`;
      if (this.boltStyle.has(key)) continue;
      // 一般敵人的彈也是黑芯紅緣（M7-18）：最寬處 = 判定的直徑，太小的放大到看得見。
      this.boltStyle.set(key, { radius: Math.max(0.16, a.projectileRadius / BOLT_CORE), trail: Math.max(1.2, a.trail) });
    }
    for (const a of def.attacks) if (a.deployDef) this.registerBoltStyle(a.deployDef);
  }

  /** 移除一個敵人（立即）。 */
  remove(e: Enemy): void {
    const i = this.enemies.indexOf(e);
    if (i < 0) return;
    this.enemies.splice(i, 1);
    this.byId.delete(e.id);
    if (e.loco instanceof FlyingLocomotion) {
      const j = this.flyingContext.flyers.indexOf(e.loco);
      if (j >= 0) this.flyingContext.flyers.splice(j, 1);
    }
    e.brain.machine.onChange = null;
    this.options.clearStatus?.(e);
    e.dispose();
    const ev = this.evRemoved;
    ev.id = e.id;
    ev.defId = e.def.id;
    this.options.bus?.emit('enemy:removed', ev);
  }

  /** 移除全部敵人與投射物。 */
  clear(): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) this.remove(this.enemies[i]!);
    this.bolts.clear();
    this.ordnance.clear();
  }

  /** 導航網格重建後：地面敵人重新加入群體（失敗的移除）。 */
  rebindNav(): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i]!;
      if (!e.rebindNav()) this.remove(e);
    }
  }

  /** 玩家重生：清掉投射物、敵人忘記玩家。 */
  onPlayerRespawn(): void {
    this.bolts.clear();
    this.ordnance.clear();
    for (const e of this.enemies) {
      if (!e.alive) continue;
      e.attacks.cancel(e, this.attackEnv);
      e.perception.reset();
      e.brain.start();
    }
  }

  // ── EnemyWorld ──────────────────────────────────────

  nearestAlly(self: Enemy, p: Readonly<Vec3Like>): number {
    let best = 99;
    for (const e of this.enemies) {
      if (e === self || !e.alive) continue;
      const q = e.position;
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d < best) best = d;
      if (e.brain.hasGoal) {
        const g = e.brain.goal;
        const dg = Math.hypot(g.x - p.x, g.z - p.z);
        if (dg < best) best = dg;
      }
    }
    return best;
  }

  readonly lineOfSight = (from: Readonly<Vec3Like>, to: Readonly<Vec3Like>): boolean => {
    const ph = this.options.physics;
    if (!ph) return true;
    const d = this.losDir;
    d.x = to.x - from.x;
    d.y = to.y - from.y;
    d.z = to.z - from.z;
    const len = Math.hypot(d.x, d.y, d.z);
    if (len < 1e-4) return true;
    return ph.raycast(from, d, len, QueryMask.world) === null;
  };

  onLayerBroken(e: Enemy, layer: DefenseLayer): void {
    this.options.visuals?.breakLayer(e, layer);
    const ev = this.evBroken;
    ev.id = e.id;
    ev.layer = layer;
    e.getCenter(ev.point);
    this.options.bus?.emit('target:layerBroken', ev);
  }

  /** 受擊的外觀（掉甲片；M7-14）。 */
  onHurt(e: Enemy, info: Readonly<DamageInfo>, hullDamage: number): void {
    this.options.visuals?.hurt(e, info.point, hullDamage);
  }

  onKilled(e: Enemy, info: Readonly<DamageInfo>): void {
    const byPlayer = info.source === 'player';
    if (byPlayer) this.stats.killed++;
    const bus = this.options.bus;
    const point = e.getCenter(this.tmp);
    // 死因的外觀（M7-17）：元素、弱點、近戰與過度傷害。
    this.options.visuals?.shatter(e, deathCause(info, e.lastHullHit, e.maxHull, e.frozen, this.cause));
    // 擊毀的同時：施放者的護盾消失、部署的砲台停機（先處理，事件順序：主人 → 砲台）。
    if (byPlayer) {
      const tk = this.evTargetKilled;
      tk.id = e.id;
      tk.kind = 'enemy';
      copy(tk.point, point);
      tk.weaponId = info.weaponId;
      tk.isCrit = info.isCrit;
      bus?.emit('target:killed', tk);
    }
    const ev = this.evKilled;
    ev.id = e.id;
    ev.defId = e.def.id;
    copy(ev.point, point);
    ev.weaponId = info.weaponId;
    ev.isCrit = info.isCrit;
    const lootOn = byPlayer && e.lootEnabled && e.def.loot !== null;
    ev.loot = lootOn ? (e.elite ? 'elite' : e.def.loot) : null;
    ev.byPlayer = byPlayer;
    bus?.emit('enemy:killed', ev);
    if (lootOn && this.config.lootDrops) {
      const ctx = this.lootCtx;
      ctx.difficulty = e.difficulty;
      ctx.levelBonus = difficultyTier(e.difficulty)?.levelBonus ?? 0;
      ctx.elite = e.elite !== null;
      if (e.elite) {
        // 精英：固定用「精英」來源（必掉），每多一個詞綴有機率多擲一次。
        const n = eliteLootRolls(this.rng, e.elite.affixes.length);
        for (let k = 0; k < n; k++) this.options.onLoot?.('elite', point, ctx);
      } else {
        const chance = e.def.lootChance ?? 1;
        if (chance >= 1 || this.rng.float() < chance) this.options.onLoot?.(e.def.loot!, point, ctx);
      }
    }
    if (e.elite) {
      if (byPlayer) this.stats.eliteKills++;
      this.eliteDeath(e, point);
    }
    for (const o of this.enemies) {
      if (o === e || !o.alive) continue;
      if (o.wardSource === e.id) o.endWard();
    }
    for (const o of this.enemies) if (o.owner === e && o.alive) o.killSelf(`${o.def.id}:shutdown`);
  }

  onBlocked(e: Enemy, info: Readonly<DamageInfo>): void {
    this.stats.blocked++;
    const ev = this.evBlocked;
    ev.id = e.id;
    copy(ev.point, info.point);
    ev.normal.x = -info.dir.x;
    ev.normal.y = -info.dir.y;
    ev.normal.z = -info.dir.z;
    this.options.bus?.emit('enemy:blocked', ev);
  }

  contactPlayer(from: Readonly<Vec3Like>, to: Readonly<Vec3Like>, r: number): boolean {
    if (!this.player) return false;
    const cap = this.playerCapsule();
    if (!cap) return false;
    const seg = this.seg;
    seg.x = to.x - from.x;
    seg.y = to.y - from.y;
    seg.z = to.z - from.z;
    if (Math.hypot(seg.x, seg.y, seg.z) < 1e-6) {
      // 沒有移動：直接看距離。
      seg.y = 1e-4;
    }
    return sweepSphereCapsule(from, seg, r, cap.a, cap.b, cap.radius) !== null;
  }

  meleeHit(e: Enemy, a: AttackDef, damage: number, point: Readonly<Vec3Like>): void {
    this.stats.diveHits++;
    const pl = this.player;
    const target = pl?.target ?? null;
    if (!pl || !target || !target.alive) return;
    const info = this.meleeInfo;
    info.amount = damage;
    info.isCrit = false;
    copy(info.point, pl.center);
    const dx = pl.center.x - point.x;
    const dy = pl.center.y - point.y;
    const dz = pl.center.z - point.z;
    const d = Math.hypot(dx, dy, dz) || 1;
    info.dir.x = dx / d;
    info.dir.y = dy / d;
    info.dir.z = dz / d;
    info.normal.x = -info.dir.x;
    info.normal.y = -info.dir.y;
    info.normal.z = -info.dir.z;
    info.source = e.id;
    info.weaponId = `${e.def.id}:${a.id}`;
    info.isKill = false;
    info.target = target;
    info.zone = 'body';
    info.kind = 'melee';
    info.shotId = 0;
    info.distance = d;
    info.element = null;
    info.layer = null;
    const out = target.applyDamage(info);
    info.isKill = out.killed;
    this.options.bus?.emit('combat:damage', info);
  }

  deploy(owner: Enemy, a: AttackDef, at: Readonly<Vec3Like>): boolean {
    const def = a.deployDef;
    if (!def) return false;
    const p = this.tmp;
    if (!this.nav.randomPointNear(at, Math.max(0.5, a.deployDistance), owner.rng, p, 8, 4)) return false;
    p.y -= this.nav.config.cellHeight;
    const e = this.spawn(def, p, { owner, difficulty: this.config.difficulty });
    if (!e) return false;
    // 砲台一出來就知道玩家在哪（主人在交戰中）。
    if (owner.perception.hasLastKnown) e.perception.shareAlert(owner.perception.lastKnown);
    e.perception.justDetected = false;
    e.attacks.armDelay(e.rng, this.attackConfig);
    this.stats.deployed++;
    return true;
  }

  ownedCount(owner: Enemy): number {
    let n = 0;
    for (const e of this.enemies) if (e.owner === owner && e.alive) n++;
    return n;
  }

  onLeap(e: Enemy, target: Readonly<Vec3Like>): void {
    this.stats.leaps++;
    const ev = this.evLeap;
    ev.id = e.id;
    ev.defId = e.def.id;
    copy(ev.position, e.position);
    copy(ev.target, target);
    this.options.bus?.emit('enemy:leap', ev);
  }

  onDive(e: Enemy, phase: 'start' | 'hit'): void {
    if (phase === 'start') this.stats.dives++;
    const ev = this.evDive;
    ev.id = e.id;
    ev.defId = e.def.id;
    ev.phase = phase;
    copy(ev.position, e.position);
    this.options.bus?.emit('enemy:dive', ev);
  }

  onAbility(e: Enemy, kind: 'ward' | 'deploy', count: number): void {
    if (kind === 'ward') this.stats.wards += count;
    const ev = this.evAbility;
    ev.id = e.id;
    ev.defId = e.def.id;
    ev.kind = kind;
    copy(ev.position, e.position);
    ev.count = count;
    this.options.bus?.emit('enemy:ability', ev);
  }

  // ── 精英（M3-03）─────────────────────────────────────

  /** 精英被擊毀：死亡爆炸（地面標記 + 引信）、分裂。 */
  private eliteDeath(e: Enemy, center: Readonly<Vec3Like>): void {
    const el = e.elite!;
    const b = ELITE_BEHAVIOR;
    if (el.has('volatile')) {
      const floor = e.loco instanceof FlyingLocomotion ? e.loco.floorY : e.position.y;
      const to = this.seg;
      to.x = center.x;
      to.y = floor;
      to.z = center.z;
      const v = b.volatile;
      const s = this.ordnance.launch({
        source: e.id,
        weaponId: `${e.def.id}:volatile`,
        from: center,
        to,
        flightTime: 0.12,
        fuse: Math.max(0.45, v.fuse),
        damage: v.damage * e.scale.damage,
        radius: v.radius,
        edgeMult: v.edgeMult,
        color: ELITE_AFFIXES.volatile.color,
        size: 0.18,
        trail: 0.5,
      });
      if (s) {
        this.stats.volatiles++;
        this.onEliteEvent(e, 'volatile', 'warn', s.landing);
      }
    }
    if (el.has('splitter') && !e.splitChild) {
      const sp = b.splitter;
      const n = Math.max(0, Math.floor(sp.count));
      const p = this.tmp;
      let made = 0;
      for (let i = 0; i < n; i++) {
        if (e.loco instanceof FlyingLocomotion) {
          const ang = this.rng.range(0, Math.PI * 2);
          e.loco.splitPosition(this.physics, ang, sp.spread, p);
        } else {
          if (!this.nav.randomPointNear(e.position, Math.max(0.5, sp.spread), this.rng, p, 8, 2)) continue;
          p.y -= this.nav.config.cellHeight;
        }
        const child = this.spawn(e.def, p, {
          difficulty: e.difficulty,
          healthMult: sp.healthMult,
          sizeScale: sp.sizeScale,
          loot: false,
          splitChild: true,
          tag: e.tag,
        });
        if (!child) continue;
        made++;
        if (e.perception.hasLastKnown) child.perception.shareAlert(e.perception.lastKnown);
        child.perception.justDetected = false;
        child.attacks.armDelay(child.rng, this.attackConfig);
      }
      if (made > 0) {
        this.stats.splits += made;
        this.onEliteEvent(e, 'split', 'start', center);
      }
    }
  }

  reflectToPlayer(e: Enemy, amount: number): void {
    this.stats.reflected += amount;
    const pl = this.player;
    const target = pl?.target ?? null;
    if (!pl || !target || !target.alive || !(amount > 0)) return;
    const info = this.reflectInfo;
    const c = e.getCenter(this.seg);
    info.amount = amount;
    info.isCrit = false;
    copy(info.point, pl.center);
    const dx = pl.center.x - c.x;
    const dy = pl.center.y - c.y;
    const dz = pl.center.z - c.z;
    const d = Math.hypot(dx, dy, dz) || 1;
    info.dir.x = dx / d;
    info.dir.y = dy / d;
    info.dir.z = dz / d;
    info.normal.x = -info.dir.x;
    info.normal.y = -info.dir.y;
    info.normal.z = -info.dir.z;
    info.source = e.id;
    info.weaponId = `${e.def.id}:reflect`;
    info.isKill = false;
    info.target = target;
    info.zone = 'body';
    // 反射是狀態類傷害（Dash 無敵不躲、不觸發電磁脈衝以外的效果）。
    info.kind = 'status';
    info.shotId = 0;
    info.distance = d;
    info.element = null;
    info.layer = null;
    const out = target.applyDamage(info);
    info.isKill = out.killed;
    this.options.bus?.emit('combat:damage', info);
  }

  onEliteEvent(e: Enemy, kind: EliteEventKind, phase: EliteEventPhase, at?: Readonly<Vec3Like>): void {
    if (kind === 'blink' && phase === 'start') this.stats.blinks++;
    if (kind === 'berserk') this.stats.berserks++;
    const ev = this.evAffix;
    ev.id = e.id;
    ev.defId = e.def.id;
    ev.kind = kind;
    ev.phase = phase;
    if (at) copy(ev.position, at);
    else e.getCenter(ev.position);
    this.options.bus?.emit('elite:affix', ev);
  }

  // ── 系統 ─────────────────────────────────────────────

  fixedUpdate(dt: number): void {
    const t0 = now();
    dt *= this.timeScale;
    this.time += dt;
    this.flyingContext.time = this.time;
    this.updatePlayer();
    const enemies = this.enemies;
    if (enemies.length > 0) {
      const crowd = this.nav.crowd;
      for (const e of enemies) e.preStep();
      if (crowd && this.hasGround()) crowd.update(dt);
      const cfg = this.config;
      for (const e of enemies) {
        e.step(dt);
        if (!e.alive) continue;
        e.near = e.playerDistance <= cfg.nearDistance;
        e.sinceThink += dt;
        e.thinkTimer -= dt;
        if (e.thinkTimer <= 0) {
          e.think(e.sinceThink);
          e.sinceThink = 0;
          const interval = 1 / Math.max(1, e.near ? cfg.nearHz : cfg.farHz);
          e.thinkTimer = Math.max(e.thinkTimer + interval, interval * 0.25);
          this.thinkCount++;
          if (e.perception.justDetected) this.alert(e);
        }
      }
      for (let i = enemies.length - 1; i >= 0; i--) {
        const e = enemies[i]!;
        if (e.life === 'dying' && e.deadTime >= cfg.corpseTime) this.remove(e);
      }
    }
    this.bolts.step(dt);
    this.ordnance.step(dt);
    this.thinkWindow += dt;
    if (this.thinkWindow >= 1) {
      this.stats.thinksPerSec = this.thinkCount / this.thinkWindow;
      this.thinkCount = 0;
      this.thinkWindow = 0;
    }
    const ms = now() - t0;
    this.stats.stepMs = ms;
    this.stats.stepMsAvg += (ms - this.stats.stepMsAvg) * 0.02;
  }

  private hasGround(): boolean {
    for (const e of this.enemies) if (e.loco instanceof GroundLocomotion) return true;
    return false;
  }

  render(alpha: number, frame: FrameInfo): void {
    const vis = this.options.visuals;
    if (!vis) return;
    void frame;
    const cam = this.options.getCameraPosition?.() ?? this.playerView.eye;
    vis.render(this.enemies, alpha, this.time, cam, this.config.animLodDistance, this.config.corpseTime);
    vis.bolts.begin();
    this.renderAlpha = alpha;
    this.bolts.pool.forEachActive(this.addBolt);
    this.ordnance.pool.forEachActive(this.addShell);
    vis.bolts.end();
    this.renderTelegraphs(alpha);
  }

  /** 拋射物：彈體（PlasmaBolts）。 */
  private readonly addShell = (s: Shell): void => {
    this.options.visuals!.bolts.add(s, this.renderAlpha, s.size * 1.6, s.trail * HOSTILE_BOLT_LOOK.trail, roleHex('threat'), 2.4, null, 0, BOLT_STYLE.pollen);
  };
  /** 拋射物：落點標記（地面預警）。 */
  private readonly addShellMarker = (s: Shell): void => {
    this.options.visuals!.telegraphs.ground(s.landing, s.radius, this.ordnance.progress(s), s.color, this.time);
  };

  private renderAlpha = 0;
  /** 投射物外觀（固定的函式，畫面迴圈不配置閉包）。 */
  private readonly addBolt = (b: HostileBolt): void => {
    const dart = this.darts.get(b.weaponId);
    if (dart !== undefined) {
      this.options.visuals!.bolts.add(b, this.renderAlpha, dart.radius, dart.trail * HOSTILE_BOLT_LOOK.trail, roleHex('threat'), 2.4, null, 0, dart.style);
      return;
    }
    const s = this.boltStyle.get(b.weaponId);
    this.options.visuals!.bolts.add(b, this.renderAlpha, s?.radius ?? 0.3, (s?.trail ?? 1.6) * HOSTILE_BOLT_LOOK.trail, roleHex('threat'), 2.4, null, 0, BOLT_STYLE.dart);
  };
  private readonly tA = v3();
  private readonly tB = v3();

  private renderTelegraphs(alpha: number): void {
    const vis = this.options.visuals!;
    const tg = vis.telegraphs;
    tg.begin();
    for (const e of this.enemies) {
      const r = e.attacks;
      if (r.phase !== 'windup' || !r.current?.telegraph || !e.alive) continue;
      const t = r.current.telegraph;
      const prog = r.windupProgress;
      if (t.kind === 'ground') tg.ground(r.origin, r.current.radius, prog, t.color, this.time);
      else {
        // 槍口跟著插值後的位置。
        const lp = e.loco.previous;
        const p = e.loco.position;
        const base = this.tB;
        base.x = lp.x + (p.x - lp.x) * alpha;
        base.y = lp.y + (p.y - lp.y) * alpha;
        base.z = lp.z + (p.z - lp.z) * alpha;
        const m = e.localToWorld(r.current.muzzle, this.tA, e.yaw, base);
        if (t.kind === 'charge') tg.charge(m, prog, t.color, this.time, Math.max(0.6, r.current.projectileRadius * 3));
        else {
          // 雷射：槍口 → 瞄準點延伸到第一個世界表面。
          const end = this.tmp;
          const d = this.losDir;
          d.x = r.aim.x - m.x;
          d.y = r.aim.y - m.y;
          d.z = r.aim.z - m.z;
          const l = Math.hypot(d.x, d.y, d.z) || 1;
          const range = vis.telegraphs.style.laserRange;
          const hit = this.physics?.raycast(m, d, range, QueryMask.world) ?? null;
          const dist = hit ? hit.distance : range;
          end.x = m.x + (d.x / l) * dist;
          end.y = m.y + (d.y / l) * dist;
          end.z = m.z + (d.z / l) * dist;
          tg.laser(m, end, prog, r.locked, t.color, this.time);
        }
      }
    }
    this.ordnance.pool.forEachActive(this.addShellMarker);
    // 精英的傳送預警（M3-03）：起點蓄力光 + 落點地面標記。
    for (const e of this.enemies) {
      const el = e.elite;
      if (!el || !e.alive || el.blink !== 'warn') continue;
      const prog = 1 - Math.max(0, el.blinkTimer) / Math.max(0.1, el.config.blink.warnTime);
      const color = ELITE_AFFIXES.blink.color;
      tg.charge(e.getCenter(this.tA), prog, color, this.time, 1.6 * e.sizeScale);
      tg.ground(el.blinkTarget, Math.max(0.9, e.def.movement.radius * 1.6), prog, color, this.time);
    }
    for (const hook of this.telegraphHooks) hook(tg, this.time, alpha);
    // 織網者的護盾光束：預警中（進度）與施放後短暫（鎖定樣式）。
    for (const e of this.enemies) {
      if (!e.alive || e.wardList.length === 0) continue;
      const r = e.attacks;
      const casting = r.phase === 'windup' && r.current?.kind === 'ward';
      if (!casting && !(e.wardFlash > 0)) continue;
      const a = casting ? r.current! : null;
      const color = a?.telegraph?.color ?? e.def.visual.boltColor ?? roleHex('threat');
      const m = e.getCenter(this.tA);
      for (const o of e.wardList) {
        if (!o.alive) continue;
        const c = o.getCenter(this.tB);
        tg.laser(m, c, casting ? r.windupProgress : 1, !casting, color, this.time);
      }
    }
    tg.end();
  }

  dispose(): void {
    this.clear();
    for (const off of this.offs) off();
    this.offs.length = 0;
  }

  // ── 內部 ─────────────────────────────────────────────

  private updatePlayer(): void {
    const p = this.options.getPlayer?.() ?? null;
    const target = this.options.getPlayerTarget?.() ?? null;
    if (!p || (target && !target.alive)) {
      this.player = null;
      this.attackEnv.player = null;
      return;
    }
    const v = this.playerView;
    copy(v.feet, p.feet);
    copy(v.center, p.center);
    copy(v.eye, p.eye);
    const vel = this.options.getPlayerVelocity?.() ?? null;
    if (vel) copy(v.velocity, vel);
    else v.velocity.x = v.velocity.y = v.velocity.z = 0;
    v.yaw = this.options.getPlayerYaw?.() ?? 0;
    v.radius = p.radius;
    v.target = target;
    this.player = v;
    this.attackEnv.player = v;
  }

  private playerCapsule(): CapsuleLike | null {
    const p = this.options.getPlayer?.() ?? null;
    if (!p) return null;
    const c = this.capsule;
    const r = Math.max(0.05, p.radius);
    c.radius = r;
    c.a.x = p.feet.x;
    c.a.y = p.feet.y + r;
    c.a.z = p.feet.z;
    c.b.x = p.feet.x;
    c.b.y = p.feet.y + Math.max(r, p.height - r);
    c.b.z = p.feet.z;
    return c;
  }

  /** 聽到聲音（槍聲、爆炸）：半徑內的敵人記下位置。 */
  hear(p: Readonly<Vec3Like>, radius: number): void {
    if (!(radius > 0)) return;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      e.perception.hear(p, radius, e.eye(this.hearEye));
    }
  }

  /** 新確認玩家：發警報，分享給附近的同伴。 */
  private alert(e: Enemy): void {
    e.perception.justDetected = false;
    this.stats.alerts++;
    this.emitAlert(e, false);
    const r = this.config.alertShareRadius;
    if (!(r > 0)) return;
    const p = e.position;
    for (const o of this.enemies) {
      if (o === e || !o.alive || o.perception.detected) continue;
      const q = o.position;
      if (Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) > r) continue;
      o.perception.shareAlert(e.perception.lastKnown);
      o.perception.justDetected = false;
      o.attacks.armDelay(o.rng, this.attackConfig);
      this.emitAlert(o, true);
    }
  }

  private emitAlert(e: Enemy, shared: boolean): void {
    const ev = this.evAlert;
    ev.id = e.id;
    ev.defId = e.def.id;
    copy(ev.position, e.position);
    ev.shared = shared;
    this.options.bus?.emit('enemy:alert', ev);
  }

  private emitState(e: Enemy, from: string | null, to: string): void {
    const ev = this.evState;
    ev.id = e.id;
    ev.defId = e.def.id;
    ev.from = from ?? '';
    ev.to = to;
    this.options.bus?.emit('enemy:state', ev);
  }
}

function copy(dst: Vec3Like, src: Readonly<Vec3Like>): void {
  dst.x = src.x;
  dst.y = src.y;
  dst.z = src.z;
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
