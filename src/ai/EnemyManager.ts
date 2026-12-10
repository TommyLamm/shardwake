// 敵人管理（M3-01，GameSystem 'enemies'，order ai）：生成與移除、活躍上限、思考分頻（近 30 Hz／遠 10 Hz，錯開排程）、
// 每個固定步更新 Detour 群體與各敵人、敵方投射物（HostileBolts 物件池）、聽覺（槍聲與爆炸）、警報分享、事件與掉落。
// M3-02 的敵人與 M3-03 的導演沿用：spawn(def, position) 回傳 Enemy（超過上限或沒有導航網格時回傳 null）。
import { AI_CONFIG, type AiConfig } from '@/ai/AiConfig';
import { ATTACK_CONFIG, type AttackConfig, type AttackEnv } from '@/ai/attacks';
import { Enemy, type EnemyPlayerView, type EnemyWorld } from '@/ai/Enemy';
import type { EnemyDef } from '@/ai/EnemyDef';
import type { EnemyVisuals } from '@/ai/EnemyVisuals';
import { FlyingLocomotion, GroundLocomotion, LOCOMOTION_CONFIG, type FlyingContext, type LocomotionConfig } from '@/ai/locomotion';
import type { FlyGraph } from '@/ai/nav/FlyGraph';
import type { NavWorld } from '@/ai/nav/NavMesh';
import type { DamageInfo, Damageable, DefenseLayer } from '@/combat/Damage';
import { HostileBolts, type CapsuleLike, type HostileBolt } from '@/combat/HostileBolts';
import type { TargetPlayerInfo } from '@/combat/targets/TargetManager';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type FrameInfo, type GameSystem } from '@/core/Game';
import { Rng } from '@/core/Rng';
import type { DropSource } from '@/loot/LootTables';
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
  /** 擊毀時掉落（LootSpawner.drop）。 */
  onLoot?: (source: DropSource, at: Readonly<Vec3Like>) => void;
  clearStatus?: (target: Damageable) => void;
  /** 畫面插值用的相機位置（遠處簡化動畫）。 */
  getCameraPosition?: () => Readonly<Vec3Like>;
  config?: AiConfig;
  attackConfig?: AttackConfig;
  locoConfig?: LocomotionConfig;
  seed?: number;
}

const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });

export class EnemyManager implements GameSystem, EnemyWorld {
  readonly name = 'enemies';
  readonly order = SystemOrder.ai;
  readonly enemies: Enemy[] = [];
  readonly bolts: HostileBolts;
  readonly config: AiConfig;
  readonly attackConfig: AttackConfig;
  readonly locoConfig: LocomotionConfig;
  readonly nav: NavWorld;
  readonly attackEnv: AttackEnv & { player: AttackEnv['player'] };
  readonly flyingContext: FlyingContext & { flyers: FlyingLocomotion[]; time: number };
  player: EnemyPlayerView | null = null;
  time = 0;
  /** 監看：上一個固定步的 AI 更新時間（ms）、每秒思考次數、累計生成與擊毀。 */
  readonly stats = { stepMs: 0, stepMsAvg: 0, thinksPerSec: 0, spawned: 0, killed: 0, rejected: 0, alerts: 0 };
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
  private readonly boltStyle = new Map<string, { color: number; radius: number; trail: number }>();
  private readonly losDir = v3();
  private readonly tmp = v3();
  private readonly hearEye = v3();
  private readonly evSpawned: GameEvents['enemy:spawned'] = { id: '', defId: '', position: v3() };
  private readonly evKilled: GameEvents['enemy:killed'] = { id: '', defId: '', point: v3(), weaponId: '', isCrit: false, loot: null };
  private readonly evTargetKilled: GameEvents['target:killed'] = { id: '', kind: 'enemy', point: v3(), weaponId: '', isCrit: false };
  private readonly evRemoved: GameEvents['enemy:removed'] = { id: '', defId: '' };
  private readonly evState: GameEvents['enemy:state'] = { id: '', defId: '', from: '', to: '' };
  private readonly evAlert: GameEvents['enemy:alert'] = { id: '', defId: '', position: v3(), shared: false };
  private readonly evBroken: GameEvents['target:layerBroken'] = { id: '', layer: 'shield', point: v3() };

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
    this.attackEnv = { physics: options.physics ?? null, bolts: this.bolts, bus: options.bus, player: null, config: this.attackConfig };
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

  /** 生成一個敵人；超過上限、地面敵人沒有導航網格或不在網格附近時回傳 null。 */
  spawn(def: EnemyDef, at: Readonly<Vec3Like>): Enemy | null {
    if (this.enemies.length >= this.config.maxActive) {
      this.stats.rejected++;
      return null;
    }
    if (def.locomotion === 'ground' && !this.nav.available) {
      this.stats.rejected++;
      return null;
    }
    const id = `enemy-${this.nextId++}`;
    const e = new Enemy(id, def, this.rng.fork(), this);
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
    this.stats.spawned++;
    this.visuals?.register(def);
    this.registerBoltStyle(def);
    const ev = this.evSpawned;
    ev.id = id;
    ev.defId = def.id;
    copy(ev.position, e.position);
    this.options.bus?.emit('enemy:spawned', ev);
    return e;
  }

  private registerBoltStyle(def: EnemyDef): void {
    for (const a of def.attacks) {
      const key = `${def.id}:${a.id}`;
      if (this.boltStyle.has(key)) continue;
      this.boltStyle.set(key, { color: a.telegraph?.color ?? def.visual.glowColor, radius: Math.max(0.12, a.projectileRadius * 1.6), trail: 1.6 });
    }
  }

  /** 移除一個敵人（立即）。 */
  remove(e: Enemy): void {
    const i = this.enemies.indexOf(e);
    if (i < 0) return;
    this.enemies.splice(i, 1);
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
    const ev = this.evBroken;
    ev.id = e.id;
    ev.layer = layer;
    e.getCenter(ev.point);
    this.options.bus?.emit('target:layerBroken', ev);
  }

  onKilled(e: Enemy, info: Readonly<DamageInfo>): void {
    this.stats.killed++;
    const bus = this.options.bus;
    const point = e.getCenter(this.tmp);
    const tk = this.evTargetKilled;
    tk.id = e.id;
    tk.kind = 'enemy';
    copy(tk.point, point);
    tk.weaponId = info.weaponId;
    tk.isCrit = info.isCrit;
    bus?.emit('target:killed', tk);
    const ev = this.evKilled;
    ev.id = e.id;
    ev.defId = e.def.id;
    copy(ev.point, point);
    ev.weaponId = info.weaponId;
    ev.isCrit = info.isCrit;
    ev.loot = e.def.loot;
    bus?.emit('enemy:killed', ev);
    if (this.config.lootDrops && e.def.loot) this.options.onLoot?.(e.def.loot, point);
  }

  // ── 系統 ─────────────────────────────────────────────

  fixedUpdate(dt: number): void {
    const t0 = now();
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
    vis.bolts.end();
    this.renderTelegraphs(alpha);
  }

  private renderAlpha = 0;
  /** 投射物外觀（固定的函式，畫面迴圈不配置閉包）。 */
  private readonly addBolt = (b: HostileBolt): void => {
    const s = this.boltStyle.get(b.weaponId);
    this.options.visuals!.bolts.add(b, this.renderAlpha, s?.radius ?? 0.3, s?.trail ?? 1.6, s?.color ?? 0xff6a2a, 2.6);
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
