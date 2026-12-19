// 手雷系統（M5-02）：充能、按住瞄準（拋物線預覽）、放開投擲、飛行與引爆。
//
// - 順序在武器之後（SystemOrder.weapons + 1），只讀 InputFrame：按住 G 瞄準、放開投出；瞄準中按開鏡或切換武器取消。
//   按下與放開在同一步（快速點按）也會投出。暫停或失焦時按鍵被強制放開：恢復後視為取消，不會自己投出。
// - 傷害走 Ballistics.explode（視線檢查、距離衰減、自身擊退與自傷），source 'player'、武器 id `grenade:<類型>`、不帶武器詞綴，
//   所以擊殺算玩家擊殺（經驗、掉落、任務、onKill 各一次），不會觸發武器的命中詞綴而連鎖。
// - 手雷與玩家同一條時間軸：時間緩流不影響飛行、引信與奇點。
// - 物件池（POOL）；每步不配置記憶體。
import type { Damageable } from '@/combat/Damage';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type GameSystem } from '@/core/Game';
import { Pool } from '@/core/Pool';
import { GRENADE_CONFIG, GRENADE_WEAPON_PREFIX, grenadeType, type GrenadeConfig, type GrenadeTypeDef } from '@/grenades/GrenadeConfig';
import { createFlightState, createPreview, launch, previewTrajectory, stepFlight, type FlightState, type ThrowInput, type TrajectoryPreview } from '@/grenades/flight';
import type { Action } from '@/input/Actions';
import { isHeld, wasPressed, wasReleased, type InputFrame } from '@/input/InputFrame';
import { levelScale } from '@/loot/tables/config';
import type { Physics, Vec3Like } from '@/physics/Physics';
import type { PlayerStats } from '@/stats/PlayerStats';
import type { Ballistics, ShotContext } from '@/weapons/Ballistics';
import type { WeaponDef, WeaponElementDef } from '@/weapons/WeaponDef';

export interface GrenadePlayer {
  readonly eye: Readonly<Vec3Like>;
  readonly velocity: Readonly<Vec3Like>;
}

export interface GrenadeSystemOptions {
  physics: Physics;
  ballistics: Ballistics;
  stats: PlayerStats;
  getFrame: () => Readonly<InputFrame>;
  /** 存活且可操作的玩家；null 時取消瞄準。 */
  getPlayer: () => GrenadePlayer | null;
  /** 裝備中的手雷模組；null = 制式手雷（等級 1）。 */
  getItem: () => { readonly variant?: string | undefined; readonly itemLevel: number } | null;
  bus?: EventBus<GameEvents> | undefined;
  config?: GrenadeConfig;
}

export type GrenadeState = 'fly' | 'stuck' | 'field';

export interface Grenade extends FlightState {
  id: number;
  type: GrenadeTypeDef;
  state: GrenadeState;
  /** stuck／field 的剩餘時間（s）。 */
  timer: number;
  damage: number;
  radius: number;
  fieldRadius: number;
  extra: boolean;
  readonly previousPosition: Vec3Like;
  /** 黏住敵人時：相對目標中心的位移。 */
  readonly offset: Vec3Like;
  /** 奇點：下一次重新找目標的步數。 */
  scan: number;
  readonly pulled: Damageable[];
}

const CANCEL_ACTIONS: readonly Action[] = ['ads', 'weapon1', 'weapon2', 'weapon3', 'weapon4', 'weapon5', 'weaponNext', 'weaponPrev', 'weaponLast'];
const POOL = 16;
/** 奇點每幾步重新找一次範圍內的目標。 */
const SCAN_STEPS = 6;
const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });
const copy = (a: Vec3Like, b: Readonly<Vec3Like>): void => {
  a.x = b.x;
  a.y = b.y;
  a.z = b.z;
};

export class GrenadeSystem implements GameSystem {
  readonly name = 'grenades';
  readonly order = SystemOrder.weapons + 1;
  readonly config: GrenadeConfig;
  readonly pool: Pool<Grenade>;
  /** 目前數量與下一枚的充能進度（0–1）。 */
  charges: number;
  progress = 0;
  aiming = false;
  /** 數量不足時按下的時間（HUD 提示；模擬時間）。 */
  deniedAt = Number.NEGATIVE_INFINITY;
  time = 0;
  readonly preview: TrajectoryPreview = createPreview();
  readonly stats = { thrown: 0, detonated: 0, cancelled: 0 };
  private readyAt = 0;
  private nextId = 1;
  private stepDt = 1 / 120;
  private readonly throwInput = { eye: v3(), yaw: 0, pitch: 0, velocity: v3() };
  private readonly offs: (() => void)[] = [];
  private readonly center = v3();
  private readonly detonateAt = v3();
  private readonly detonateNormal = v3();
  private readonly near: Damageable[] = [];
  private readonly shot: ShotContext;
  private readonly element: WeaponElementDef = { type: 'arc', chance: 1, potency: 1 };
  private readonly blast: NonNullable<WeaponDef['projectile']>;
  private readonly ev: GameEvents['player:grenade'] = { phase: 'throw', type: '', extra: false, position: v3(), radius: 0 };
  private readonly evReady: GameEvents['player:grenadeReady'] = { charges: 0, max: 0 };

  constructor(private readonly options: GrenadeSystemOptions) {
    this.config = options.config ?? GRENADE_CONFIG;
    this.charges = this.maxCharges;
    this.pool = new Pool<Grenade>({
      max: POOL,
      whenExhausted: 'recycleOldest',
      create: () => ({
        ...createFlightState(),
        id: 0,
        type: grenadeType(null),
        state: 'fly',
        timer: 0,
        damage: 0,
        radius: 0,
        fieldRadius: 0,
        extra: false,
        previousPosition: v3(),
        offset: v3(),
        scan: 0,
        pulled: [],
      }),
      onRelease: (g) => {
        g.target = null;
        g.pulled.length = 0;
      },
    });
    this.shot = { shotId: 0, weaponId: '', source: 'player', def: null as unknown as WeaponDef, perks: [], perkCtx: null, stats: null, element: null };
    this.blast = { speed: 1, gravity: 0, radius: 0, lifetime: 1, splashRadius: 0, splashDamage: 0, splashMinMult: 0.5, selfKnockback: 0, selfDamageMult: 0 };
    const bus = options.bus;
    if (bus) {
      this.offs.push(
        bus.on('player:died', () => this.cancelAim()),
        bus.on('level:unloaded', () => this.clear()),
        bus.on('level:loaded', () => this.refill()),
      );
    }
  }

  get maxCharges(): number {
    return Math.max(1, this.options.stats.get('grenadeCharges'));
  }

  get rechargeTime(): number {
    return this.options.stats.get('grenadeRechargeTime');
  }

  /** 目前使用的手雷類型。 */
  get type(): GrenadeTypeDef {
    return grenadeType(this.options.getItem()?.variant);
  }

  /** 目前類型的傷害與範圍（含等級與玩家數值）。 */
  damageOf(type: Readonly<GrenadeTypeDef> = this.type): number {
    return type.damage * levelScale(this.options.getItem()?.itemLevel ?? 1) * this.options.stats.get('grenadeDamage');
  }

  radiusOf(type: Readonly<GrenadeTypeDef> = this.type): number {
    return type.radius * this.options.stats.get('grenadeRadius');
  }

  /** 預覽的範圍圈：奇點為拉扯範圍，其餘為爆炸範圍。 */
  get previewRadius(): number {
    const type = this.type;
    return type.field ? type.field.radius * this.options.stats.get('grenadeRadius') : this.radiusOf(type);
  }

  /** 充滿（換關卡、重新開始）。 */
  refill(): void {
    this.charges = this.maxCharges;
    this.progress = 0;
  }

  /** 增加充能（可小於一枚）。 */
  addCharge(n: number): void {
    const max = this.maxCharges;
    if (!(n > 0) || this.charges >= max) return;
    this.progress += n;
    while (this.progress >= 1 - 1e-9 && this.charges < max) {
      this.progress = Math.max(0, this.progress - 1);
      this.charges++;
      this.evReady.charges = this.charges;
      this.evReady.max = max;
      this.options.bus?.emit('player:grenadeReady', this.evReady);
    }
    if (this.charges >= max) this.progress = 0;
  }

  cancelAim(): void {
    if (this.aiming) this.stats.cancelled++;
    this.aiming = false;
  }

  /** 清掉飛行中的手雷與瞄準（換關卡、重新開始）。 */
  clear(): void {
    this.cancelAim();
    this.pool.releaseAll();
    this.preview.count = 0;
  }

  /** 額外投出一枚（詞綴；不消耗數量、不觸發投擲 hook）：方向略偏，避免與第一枚重疊。 */
  throwExtra(damageMult: number): boolean {
    const t = this.readThrow();
    if (!t || !(damageMult > 0)) return false;
    t.yaw += 0.09;
    this.spawn(t, damageMult, true);
    return true;
  }

  // ── 系統 ─────────────────────────────────────────────

  fixedUpdate(dt: number): void {
    this.step(dt);
  }

  step(dt: number): void {
    if (!(dt > 0)) return;
    this.time += dt;
    this.stepDt = dt;
    const max = this.maxCharges;
    if (this.charges > max) this.charges = max;
    if (this.charges < max) this.addCharge(dt / Math.max(0.1, this.rechargeTime));
    this.readInput();
    this.pool.forEachActive(this.stepOne);
  }

  private readonly stepOne = (g: Grenade): void => this.advance(g, this.stepDt);

  private readInput(): void {
    if (!this.options.getPlayer()) {
      this.cancelAim();
      return;
    }
    const f = this.options.getFrame();
    const held = isHeld(f, 'grenade');
    if (wasPressed(f, 'grenade') && !this.aiming) {
      if (this.charges >= 1 && this.time >= this.readyAt) this.aiming = true;
      else this.deniedAt = this.time;
    }
    if (!this.aiming) return;
    for (const a of CANCEL_ACTIONS) if (wasPressed(f, a)) return this.cancelAim();
    if (held) return;
    if (wasReleased(f, 'grenade')) {
      this.aiming = false;
      this.throwNow();
    } else this.cancelAim();
  }

  private readThrow(): { eye: Vec3Like; yaw: number; pitch: number; velocity: Vec3Like } | null {
    const p = this.options.getPlayer();
    if (!p) return null;
    const f = this.options.getFrame();
    const t = this.throwInput;
    copy(t.eye, p.eye);
    copy(t.velocity, p.velocity);
    t.yaw = f.yaw;
    t.pitch = f.pitch;
    return t;
  }

  /** 投出一枚（消耗數量）；數量不足、間隔未到或沒有玩家時回傳 false。 */
  throwNow(): boolean {
    if (this.charges < 1 || this.time < this.readyAt) return false;
    const t = this.readThrow();
    if (!t) return false;
    this.charges--;
    this.readyAt = this.time + this.config.interval;
    this.spawn(t, 1, false);
    return true;
  }

  private spawn(t: Readonly<ThrowInput>, damageMult: number, extra: boolean): void {
    const g = this.pool.acquire();
    if (!g) return;
    const type = this.type;
    launch(this.options.physics, this.config, t, g);
    copy(g.previousPosition, g.position);
    g.id = this.nextId++;
    g.type = type;
    g.state = 'fly';
    g.timer = 0;
    g.damage = this.damageOf(type) * damageMult;
    g.radius = this.radiusOf(type);
    g.fieldRadius = (type.field?.radius ?? 0) * this.options.stats.get('grenadeRadius');
    g.extra = extra;
    g.scan = 0;
    g.pulled.length = 0;
    this.stats.thrown++;
    this.emit('throw', g);
  }

  private advance(g: Grenade, dt: number): void {
    copy(g.previousPosition, g.position);
    if (g.state === 'fly') {
      const e = stepFlight(this.options.physics, this.config, g.type, g, dt);
      if (e === 'none') return;
      if (e === 'bounce') {
        if (!g.rest) this.emit('bounce', g);
        return;
      }
      if (e === 'contact' && g.type.behavior === 'stick') {
        g.state = 'stuck';
        g.timer = g.type.fuse;
        if (g.target) {
          g.target.getCenter(this.center);
          g.offset.x = g.position.x - this.center.x;
          g.offset.y = g.position.y - this.center.y;
          g.offset.z = g.position.z - this.center.z;
        }
        this.emit('stick', g);
        return;
      }
      if (g.type.field) {
        g.state = 'field';
        g.timer = g.type.field.duration;
        g.target = null;
        this.emit('field', g);
        return;
      }
      this.detonate(g);
      return;
    }
    g.timer -= dt;
    if (g.state === 'stuck' && g.target) {
      if (g.target.alive) {
        g.target.getCenter(this.center);
        g.position.x = this.center.x + g.offset.x;
        g.position.y = this.center.y + g.offset.y;
        g.position.z = this.center.z + g.offset.z;
      } else g.target = null;
    } else if (g.state === 'field') this.drag(g, dt);
    if (g.timer <= 1e-9) this.detonate(g);
  }

  /** 奇點：把範圍內（有視線）的敵人拉向中心。抗性、邊界與牆由各目標的 drag 處理。 */
  private drag(g: Grenade, dt: number): void {
    const c = this.center;
    const lift = 0.3;
    c.x = g.position.x + g.normal.x * lift;
    c.y = g.position.y + g.normal.y * lift;
    c.z = g.position.z + g.normal.z * lift;
    if (g.scan-- <= 0) {
      g.scan = SCAN_STEPS - 1;
      this.options.ballistics.findTargetsNear(c, g.fieldRadius, this.near, true);
      g.pulled.length = 0;
      for (const t of this.near) if (t.drag) g.pulled.push(t);
    }
    const speed = g.type.field?.speed ?? 0;
    for (const t of g.pulled) if (t.alive) t.drag!(c, speed, dt);
  }

  private detonate(g: Grenade): void {
    const type = g.type;
    const pd = this.blast;
    const cfg = this.config;
    const damage = g.damage * (g.target && g.state === 'stuck' ? (type.stuckMult ?? 1) : 1);
    pd.splashRadius = g.radius;
    pd.splashDamage = damage;
    pd.splashMinMult = type.minMult;
    pd.selfKnockback = cfg.selfKnockback;
    // 自傷以未加成的基礎傷害計算：Ballistics 會乘 splashDamage，所以先除掉加成。
    pd.selfDamageMult = damage > 0 ? (cfg.selfDamageMult * type.damage) / damage : 0;
    const shot = this.shot;
    shot.shotId = -1_000_000 - g.id;
    shot.weaponId = GRENADE_WEAPON_PREFIX + type.id;
    if (type.element) {
      this.element.type = type.element.type;
      this.element.potency = type.element.potency;
      shot.element = this.element;
    } else shot.element = null;
    const radius = g.radius;
    this.stats.detonated++;
    this.emit('detonate', g);
    // 先放回池子再結算：爆炸的事件處理可能再投出手雷。
    copy(this.detonateAt, g.position);
    copy(this.detonateNormal, g.normal);
    this.pool.release(g);
    this.options.ballistics.explode(this.detonateAt, this.detonateNormal, radius, pd, shot);
  }

  private emit(phase: GameEvents['player:grenade']['phase'], g: Readonly<Grenade>): void {
    const bus = this.options.bus;
    if (!bus) return;
    const e = this.ev;
    e.phase = phase;
    e.type = g.type.id;
    e.extra = g.extra;
    copy(e.position, g.position);
    e.radius = phase === 'field' ? g.fieldRadius : g.radius;
    bus.emit('player:grenade', e);
  }

  /** 每畫面更新預覽（瞄準中；與實際投擲同一個函式、同一個步長）。 */
  updatePreview(): TrajectoryPreview | null {
    const t = this.aiming ? this.readThrow() : null;
    if (!t) {
      this.preview.count = 0;
      return null;
    }
    return previewTrajectory(this.options.physics, this.config, this.type, t, this.stepDt, this.preview);
  }

  dispose(): void {
    for (const off of this.offs.splice(0)) off();
    this.clear();
  }
}
