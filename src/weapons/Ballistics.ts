// 彈道（M1-10）：hitscan、投射物、範圍傷害、近戰目標查詢與傷害結算。
//
// - Hitscan：從射擊起點（相機／眼睛）沿「視線＋散布」方向做穿透射線（Physics.raycastAll，世界＋敵人）。
//   依距離由近到遠：碰到世界就停（不穿牆）；碰到 Hitbox 造成傷害（同一目標只算一次），穿過 damage.penetration 個目標後停。
//   傷害 = combat/Damage.ts 的 computeDamage（base × 距離衰減 ×（弱點 critMult）× Hitbox 倍率）× perk 修正。
// - 投射物：物件池（滿了回收最舊的），每步以「這一步的位移線段」做 shape cast（球，半徑 radius；0 時為 raycast），
//   速度再快也不會穿過薄牆。碰撞時：直擊目標受 base 傷害；範圍內的目標依距離衰減受 splashDamage（視線被世界擋住時不生效）；
//   範圍內的玩家受到擊退（加到玩家速度，可以火箭跳），selfDamageMult > 0 時另受自傷。
// - 近戰：眼睛前方球形 overlap（敵人）→ 錐形與視線過濾 → 依距離與偏離角挑一個目標。
// 傷害經 EventBus 的 `combat:damage`（DamageInfo，物件重複使用）發出；hitscan 每顆彈丸另發 `weapon:hitscan`（曳光、彈孔），
// 爆炸發 `weapon:explosion`，投射物生成／命中／逾時發 `weapon:projectile`。M1-11 的投射物外觀讀 ballistics.projectiles。
// M2-02：
// - ShotContext 帶開火當下的詞綴持續修正（stats：傷害倍率、爆頭加成、穿透、必定弱點）與元素；投射物生成時複製一份。
// - 傷害：computeDamage 另乘詞綴倍率、目標易傷與凍結爆頭；目標套用防禦層與元素倍率後，實際傷害寫回 DamageInfo.amount／layer；
//   之後依序呼叫 perk 的 onHit、onCrit、onKill，再交給 onWeaponDamage（StatusEffects 觸發狀態）。
// - 追蹤投射物（projectile.homing）：生成時鎖定視線錐內最近準心的目標，飛行中限速轉向。
// - 詞綴動作：blast（範圍爆炸，不傷害自己）、ricochet（跳向附近目標，發 `weapon:ricochet`）、findTargetsNear（電弧連鎖）。
import RAPIER from '@dimforge/rapier3d-compat';
import {
  computeDamage,
  createDamageBreakdown,
  createDamageInfo,
  hitboxOf,
  splashMultiplier,
  type DamageBreakdown,
  type DamageCalcInput,
  type DamageInfo,
  type DamageKind,
  type Damageable,
  type Hitbox,
} from '@/combat/Damage';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { Pool } from '@/core/Pool';
import { CollisionGroup, QueryMask } from '@/physics/groups';
import type { Physics, Vec3Like } from '@/physics/Physics';
import type { SurfaceType } from '@/physics/SurfaceRegistry';
import { WEAPON_SYSTEM_CONFIG, type WeaponSystemConfig } from '@/weapons/WeaponConfig';
import type { WeaponDef } from '@/weapons/WeaponDef';
import { STATUS_CONFIG, type StatusConfig } from '@/combat/StatusEffects';
import { copyLiveStats, createLiveStats, type LiveStats, type PerkContext, type PerkImpact, type WeaponPerkHooks } from '@/weapons/perks';
import type { WeaponElementDef } from '@/weapons/WeaponDef';

/** 一次開火的共用資訊（同一發的所有彈丸共用）。 */
export interface ShotContext {
  shotId: number;
  weaponId: string;
  source: string;
  def: Readonly<WeaponDef>;
  perks: readonly WeaponPerkHooks[];
  perkCtx: PerkContext | null;
  /** 詞綴的持續修正（開火當下；null = 沒有修正）。 */
  stats?: Readonly<LiveStats> | null;
  /** 元素（null = 動能；預設取 def.element）。 */
  element?: Readonly<WeaponElementDef> | null;
}

/** hitscan 命中的一個目標。 */
export interface HitscanTargetHit {
  target: Damageable;
  zone: Hitbox['zone'];
  distance: number;
  amount: number;
  killed: boolean;
  readonly point: Vec3Like;
}

/** 一顆彈丸的 hitscan 結果（物件重複使用；下一次 hitscan 會覆寫）。 */
export interface HitscanResult {
  readonly origin: Vec3Like;
  readonly dir: Vec3Like;
  /** 彈道終點（打到牆、穿透上限的目標，或射程盡頭）。 */
  readonly end: Vec3Like;
  /** 終點打到世界（有彈孔）。 */
  hitWorld: boolean;
  readonly normal: Vec3Like;
  surface: SurfaceType | null;
  distance: number;
  /** 命中的目標（前 targetCount 筆有效）。 */
  readonly targets: HitscanTargetHit[];
  targetCount: number;
}

/** 飛行中的投射物（M1-11 讀取 position／previousPosition 畫外觀）。 */
export interface Projectile {
  id: number;
  shotId: number;
  weaponId: string;
  def: WeaponDef;
  perks: readonly WeaponPerkHooks[];
  readonly position: Vec3Like;
  /** 上一步的位置（插值用）。 */
  readonly previousPosition: Vec3Like;
  readonly velocity: Vec3Like;
  readonly origin: Vec3Like;
  age: number;
  traveled: number;
  /** 開火當下的詞綴修正與元素（M2-02）。 */
  readonly stats: LiveStats;
  element: Readonly<WeaponElementDef> | null;
  /** 追蹤目標（M2-02；null = 直線）。 */
  homing: Damageable | null;
  /** 開火武器的 hook ctx（M2-02：投射物命中也觸發詞綴）。 */
  perkCtx: PerkContext | null;
  /** 已經打進牆外的背景（只提示一次；不影響飛行）。 */
  backdropHit: boolean;
}

export interface BallisticsOptions {
  physics: Physics;
  bus?: EventBus<GameEvents> | undefined;
  config?: WeaponSystemConfig;
  /** 玩家的中心點（擊退、自傷距離與視線用）；沒有玩家時回傳 null。 */
  getPlayerCenter?: (out: Vec3Like) => Vec3Like | null;
  /** 對玩家施加速度變化（自身擊退）。 */
  applyPlayerImpulse?: (dv: Readonly<Vec3Like>) => void;
  /** 玩家自身的受擊目標（selfDamageMult > 0 時使用；M1-12 提供）。 */
  getSelfTarget?: () => Damageable | null;
  /**
   * 每筆武器傷害之後（M2-02：StatusEffects 依元素觸發狀態）。raw 為防禦層之前的傷害量；element 為這一發的元素。
   */
  onWeaponDamage?: (info: Readonly<DamageInfo>, raw: number, element: Readonly<WeaponElementDef> | null) => void;
  /** 狀態數值（凍結爆頭倍率；預設 STATUS_CONFIG）。 */
  statusConfig?: StatusConfig;
}

const _ballShapes = new Map<number, RAPIER.Ball>();
function ballShape(radius: number): RAPIER.Ball {
  const key = Math.round(radius * 1000);
  let s = _ballShapes.get(key);
  if (!s) {
    s = new RAPIER.Ball(Math.max(0.001, key / 1000));
    _ballShapes.set(key, s);
  }
  return s;
}

const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });

/** 牆外的背景（M7-15：Boss 的神軀）：擋住射線的距離，並把表面法線寫進 normal；沒打到 = null。 */
export type BackdropCast = (from: Readonly<Vec3Like>, dir: Readonly<Vec3Like>, max: number, normal: Vec3Like) => number | null;

export class Ballistics {
  readonly config: WeaponSystemConfig;
  readonly projectiles: Pool<Projectile>;
  /** 已命中、已發出的傷害次數（除錯監看）。 */
  damageEvents = 0;
  /**
   * 背景（M7-15）：只問「這一步什麼都沒打到」的子彈，結果只用來畫（曳光終點、火花、「免疫」標記）。
   * HitscanResult、詞綴、投射物的飛行與傷害都不受影響；null = 沒有背景。
   */
  backdrop: BackdropCast | null = null;
  private readonly physics: Physics;
  private readonly bus: EventBus<GameEvents> | undefined;
  private readonly info: DamageInfo = createDamageInfo();
  private readonly breakdown = createDamageBreakdown();
  private readonly calc: DamageCalcInput = {
    base: 0,
    distance: 0,
    falloffStart: 0,
    falloffEnd: 0,
    minMult: 1,
    critMult: 1,
    zone: 'body',
    zoneMultiplier: 1,
    splash: null,
  };
  private readonly splashCalc = { radius: 0, minMult: 1 };
  private readonly hitscanResult: HitscanResult = {
    origin: v3(),
    dir: v3(),
    end: v3(),
    hitWorld: false,
    normal: { x: 0, y: 1, z: 0 },
    surface: null,
    distance: 0,
    targets: [],
    targetCount: 0,
  };
  private readonly hitTargets = new Set<Damageable>();
  private readonly splashTargets = new Map<Damageable, Hitbox>();
  private nextProjectileId = 1;
  private readonly tmpA = v3();
  private readonly tmpB = v3();
  private readonly tmpC = v3();
  private readonly tmpDir = v3();
  private readonly expCenter = v3();
  private readonly expNormal = v3();
  private readonly evHitscan: GameEvents['weapon:hitscan'];
  private readonly evBackdrop: GameEvents['weapon:backdrop'] = { weaponId: '', point: v3(), normal: { x: 0, y: 1, z: 0 } };
  private readonly evProjectile: GameEvents['weapon:projectile'];
  private readonly evExplosion: GameEvents['weapon:explosion'];
  private readonly releaseQueue: Projectile[] = [];

  constructor(private readonly options: BallisticsOptions) {
    this.physics = options.physics;
    this.bus = options.bus;
    this.config = options.config ?? WEAPON_SYSTEM_CONFIG;
    this.projectiles = new Pool<Projectile>({
      max: Math.max(1, Math.floor(this.config.projectilePoolSize)),
      create: () => ({
        id: 0,
        shotId: 0,
        weaponId: '',
        def: null as unknown as WeaponDef,
        perks: [],
        position: v3(),
        previousPosition: v3(),
        velocity: v3(),
        origin: v3(),
        age: 0,
        traveled: 0,
        stats: createLiveStats(),
        element: null,
        homing: null,
        perkCtx: null,
        backdropHit: false,
      }),
      onRelease: (p) => {
        p.def = null as unknown as WeaponDef;
        p.perks = [];
        p.element = null;
        p.homing = null;
        p.perkCtx = null;
      },
      whenExhausted: 'recycleOldest',
    });
    this.evHitscan = {
      shotId: 0,
      weaponId: '',
      pellet: 0,
      origin: v3(),
      end: v3(),
      normal: { x: 0, y: 1, z: 0 },
      hitWorld: false,
      surface: null,
      material: null,
      targets: 0,
    };
    this.evProjectile = { phase: 'spawn', id: 0, shotId: 0, weaponId: '', position: v3(), velocity: v3() };
    this.evExplosion = {
      shotId: 0,
      weaponId: '',
      point: v3(),
      normal: { x: 0, y: 1, z: 0 },
      radius: 0,
      targets: 0,
      selfKnockback: 0,
    };
  }

  // ── hitscan ───────────────────────────────────────────

  /** 一顆彈丸的 hitscan（origin 為射擊起點，dir 為單位方向）。 */
  hitscan(origin: Readonly<Vec3Like>, dir: Readonly<Vec3Like>, shot: Readonly<ShotContext>, pellet = 0): HitscanResult {
    const res = this.hitscanResult;
    const def = shot.def;
    const range = this.config.hitscanRange;
    copy(res.origin, origin);
    copy(res.dir, dir);
    res.hitWorld = false;
    res.surface = null;
    this.evHitscan.material = null;
    res.targetCount = 0;
    res.normal.x = 0;
    res.normal.y = 1;
    res.normal.z = 0;
    res.distance = range;
    const n = this.physics.raycastAll(origin, dir, range, QueryMask.hitscan);
    const hits = this.physics.rayAllResults;
    const stats = shot.stats ?? null;
    const maxTargets = 1 + Math.max(0, Math.floor(def.damage.penetration + (stats?.penetrationAdd ?? 0)));
    const forceCrit = stats?.forceCrit === true;
    this.hitTargets.clear();
    let stopped = false;
    for (let i = 0; i < n && !stopped; i++) {
      const h = hits[i]!;
      const hitbox = hitboxOf(this.physics, h.collider.handle);
      if (!hitbox) {
        // 敵人群組但沒有登記成受擊範圍的碰撞體（例如移動用膠囊）：穿過，不擋子彈。
        const membership = h.collider.collisionGroups() >>> 16;
        if ((membership & CollisionGroup.ENEMY) !== 0 && (membership & CollisionGroup.WORLD) === 0) continue;
        // 世界：停下，留彈孔。
        res.hitWorld = true;
        copy(res.normal, h.normal);
        res.surface = h.surface?.surface ?? 'metal';
        this.evHitscan.material = h.surface?.material ?? null;
        res.distance = h.distance;
        stopped = true;
        break;
      }
      const target = hitbox.target;
      if (!target.alive || this.hitTargets.has(target)) continue;
      this.hitTargets.add(target);
      const hb = forceCrit ? this.critHitbox(hitbox) : hitbox;
      const amount = this.directDamage(def, hb, h.distance, stats);
      const info = this.deal(hb, amount, 'hitscan', h.point, h.normal, dir, h.distance, shot);
      const rec = this.targetSlot(res, res.targetCount++);
      rec.target = target;
      rec.zone = hitbox.zone;
      rec.distance = h.distance;
      rec.amount = info.amount;
      rec.killed = info.isKill;
      copy(rec.point, h.point);
      if (res.targetCount >= maxTargets) {
        res.distance = h.distance;
        copy(res.normal, h.normal);
        stopped = true;
      }
    }
    res.end.x = origin.x + dir.x * res.distance;
    res.end.y = origin.y + dir.y * res.distance;
    res.end.z = origin.z + dir.z * res.distance;
    const ev = this.evHitscan;
    ev.shotId = shot.shotId;
    ev.weaponId = shot.weaponId;
    ev.pellet = pellet;
    copy(ev.origin, origin);
    copy(ev.end, res.end);
    copy(ev.normal, res.normal);
    ev.hitWorld = res.hitWorld;
    ev.surface = res.surface;
    ev.targets = res.targetCount;
    const wall = !res.hitWorld && res.targetCount === 0 ? this.castBackdrop(origin, dir, range, shot.weaponId) : null;
    if (wall) copy(ev.end, wall);
    this.bus?.emit('weapon:hitscan', ev);
    this.impactHooks(shot, res.end, res.normal, res.hitWorld, res.targetCount);
    return res;
  }

  /** 沒打到東西的子彈有沒有打在背景上：有就發出 weapon:backdrop，回傳打中的點。 */
  private castBackdrop(from: Readonly<Vec3Like>, dir: Readonly<Vec3Like>, max: number, weaponId: string): Readonly<Vec3Like> | null {
    const ev = this.evBackdrop;
    const d = this.backdrop?.(from, dir, max, ev.normal) ?? null;
    if (d === null) return null;
    ev.weaponId = weaponId;
    ev.point.x = from.x + dir.x * d;
    ev.point.y = from.y + dir.y * d;
    ev.point.z = from.z + dir.z * d;
    this.bus?.emit('weapon:backdrop', ev);
    return ev.point;
  }

  /** perk 的 onImpact（每顆彈丸的終點、投射物命中點）。 */
  private impactHooks(shot: Readonly<ShotContext>, point: Readonly<Vec3Like>, normal: Readonly<Vec3Like>, hitWorld: boolean, targets: number): void {
    const ctx = shot.perkCtx;
    if (!ctx || shot.perks.length === 0) return;
    const im = this.impactInfo;
    copy(im.point as Vec3Like, point);
    copy(im.normal as Vec3Like, normal);
    im.hitWorld = hitWorld;
    im.targets = targets;
    for (const h of shot.perks) h.onImpact?.(ctx, im);
  }

  private readonly impactInfo: PerkImpact = { point: v3(), normal: { x: 0, y: 1, z: 0 }, hitWorld: false, targets: 0 };
  private readonly forcedCrit: { kind: 'hitbox'; target: Damageable; zone: 'crit'; multiplier: number } = {
    kind: 'hitbox',
    target: null as unknown as Damageable,
    zone: 'crit',
    multiplier: 1,
  };

  /** 「必定命中弱點」：把命中換成目標的弱點（部位倍率沿用原本的 hitbox）。 */
  private critHitbox(hb: Hitbox): Hitbox {
    if (hb.zone === 'crit') return hb;
    const c = this.forcedCrit;
    c.target = hb.target;
    c.multiplier = hb.multiplier ?? 1;
    return c;
  }

  private targetSlot(res: HitscanResult, i: number): HitscanTargetHit {
    let rec = res.targets[i];
    if (!rec) {
      rec = { target: null as unknown as Damageable, zone: 'body', distance: 0, amount: 0, killed: false, point: v3() };
      res.targets.push(rec);
    }
    return rec;
  }

  // ── 投射物 ─────────────────────────────────────────────

  /** 生成投射物；advance 為生成後這一步剩下的時間（s，同一步內就往前飛，與步長無關）。 */
  spawnProjectile(
    origin: Readonly<Vec3Like>,
    dir: Readonly<Vec3Like>,
    shot: Readonly<ShotContext>,
    advance: number,
  ): Projectile | null {
    const pd = shot.def.projectile;
    if (!pd) return null;
    const p = this.projectiles.acquire();
    if (!p) return null;
    p.id = this.nextProjectileId++;
    p.shotId = shot.shotId;
    p.weaponId = shot.weaponId;
    p.def = shot.def as WeaponDef;
    p.perks = shot.perks;
    copy(p.position, origin);
    copy(p.previousPosition, origin);
    copy(p.origin, origin);
    p.velocity.x = dir.x * pd.speed;
    p.velocity.y = dir.y * pd.speed;
    p.velocity.z = dir.z * pd.speed;
    p.age = 0;
    p.traveled = 0;
    if (shot.stats) copyLiveStats(shot.stats, p.stats);
    else copyLiveStats(NEUTRAL_STATS, p.stats);
    p.element = shot.element !== undefined ? shot.element : (shot.def.element ?? null);
    p.homing = pd.homing ? this.findHomingTarget(origin, dir, pd.homing) : null;
    p.perkCtx = shot.perkCtx;
    p.backdropHit = false;
    this.emitProjectile('spawn', p);
    if (advance > 0) {
      if (this.advance(p, advance)) this.projectiles.release(p);
    }
    return p;
  }

  /** 推進所有投射物一步。 */
  step(dt: number): void {
    if (this.projectiles.activeCount === 0) return;
    const queue = this.releaseQueue;
    queue.length = 0;
    this.projectiles.forEachActive((p) => {
      copy(p.previousPosition, p.position);
      if (this.advance(p, dt)) queue.push(p);
    });
    for (const p of queue) this.projectiles.release(p);
    queue.length = 0;
  }

  /** 推進一個投射物 dt；回傳 true 表示已結束（命中或逾時），呼叫端負責歸還。 */
  private advance(p: Projectile, dt: number): boolean {
    const pd = p.def.projectile!;
    let t = dt;
    let expire = false;
    if (p.age + t >= pd.lifetime) {
      t = Math.max(0, pd.lifetime - p.age);
      expire = true;
    }
    if (p.homing && pd.homing) this.steer(p, pd.homing.turnRate, t);
    const g = pd.gravity;
    const seg = this.tmpA;
    seg.x = p.velocity.x * t;
    seg.y = p.velocity.y * t - 0.5 * g * t * t;
    seg.z = p.velocity.z * t;
    const len = Math.hypot(seg.x, seg.y, seg.z);
    if (len > 1e-9) {
      const hit =
        pd.radius > 0
          ? this.physics.shapeCast(ballShape(pd.radius), p.position, seg, len, QueryMask.hitscan)
          : this.physics.raycast(p.position, seg, len, QueryMask.hitscan);
      if (hit) {
        const f = hit.distance / len;
        // 碰撞時投射物中心的位置（shape cast 的 TOI）；raycast 時就是命中點。
        const center = this.tmpB;
        center.x = p.position.x + seg.x * f;
        center.y = p.position.y + seg.y * f;
        center.z = p.position.z + seg.z * f;
        p.traveled += hit.distance;
        p.age += t * f;
        p.position.x = center.x;
        p.position.y = center.y;
        p.position.z = center.z;
        const handle = hit.collider.handle;
        const normal = this.tmpC;
        copy(normal, hit.normal);
        // shape cast 的 normal 在被命中的碰撞體上（朝外）；保險起見保證朝向投射物來的方向。
        if (normal.x * seg.x + normal.y * seg.y + normal.z * seg.z > 0) {
          normal.x = -normal.x;
          normal.y = -normal.y;
          normal.z = -normal.z;
        }
        this.impact(p, center, normal, handle);
        return true;
      }
      // 沒打到東西：飛進牆外的神軀時提示一次，照樣往前飛（外觀自然沒入神軀裡）。
      if (this.backdrop && !p.backdropHit) {
        const dir = this.tmpDir;
        dir.x = seg.x / len;
        dir.y = seg.y / len;
        dir.z = seg.z / len;
        if (this.castBackdrop(p.position, dir, len, p.weaponId)) p.backdropHit = true;
      }
    }
    p.position.x += seg.x;
    p.position.y += seg.y;
    p.position.z += seg.z;
    p.velocity.y -= g * t;
    p.age += t;
    p.traveled += len;
    if (expire) {
      this.emitProjectile('expire', p);
      return true;
    }
    return false;
  }

  private impact(p: Projectile, center: Readonly<Vec3Like>, normal: Readonly<Vec3Like>, handle: number): void {
    const def = p.def;
    const pd = def.projectile!;
    const shot = this.shotFromProjectile(p);
    const dir = this.tmpDir;
    const speed = Math.hypot(p.velocity.x, p.velocity.y, p.velocity.z) || 1;
    dir.x = p.velocity.x / speed;
    dir.y = p.velocity.y / speed;
    dir.z = p.velocity.z / speed;
    this.emitProjectile('impact', p);
    const hitbox = hitboxOf(this.physics, handle);
    let hitTarget = 0;
    if (hitbox && hitbox.target.alive) {
      const amount = this.directDamage(def, hitbox, p.traveled, p.stats);
      this.deal(hitbox, amount, 'projectile', center, normal, dir, p.traveled, shot);
      hitTarget = 1;
    }
    this.explode(center, normal, pd.splashRadius, pd, shot);
    this.impactHooks(shot, center, normal, !hitbox, hitTarget);
  }

  // ── 追蹤（M2-02）─────────────────────────────────────

  /** 鎖定：origin 周圍 range 內、與 dir 夾角 ≤ coneDeg、有視線的目標中，夾角最小的一個。 */
  findHomingTarget(origin: Readonly<Vec3Like>, dir: Readonly<Vec3Like>, h: Readonly<{ coneDeg: number; range: number }>): Damageable | null {
    const n = this.findTargetsNear(origin, h.range, this.nearTmp, false);
    const cosCone = Math.cos((Math.min(180, Math.max(0, h.coneDeg)) * Math.PI) / 180);
    let best: Damageable | null = null;
    let bestCos = cosCone;
    const c = this.tmpB;
    for (let i = 0; i < n; i++) {
      const t = this.nearTmp[i]!;
      t.getCenter(c);
      const dx = c.x - origin.x;
      const dy = c.y - origin.y;
      const dz = c.z - origin.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < 1e-4) continue;
      const cos = (dx * dir.x + dy * dir.y + dz * dir.z) / d;
      if (cos < bestCos) continue;
      if (!this.lineOfSight(origin, c, d)) continue;
      bestCos = cos;
      best = t;
    }
    this.nearTmp.length = 0;
    return best;
  }

  /** 把投射物的速度方向朝追蹤目標轉，每秒最多 turnRate 度（速率不變）。 */
  private steer(p: Projectile, turnRate: number, dt: number): void {
    const t = p.homing;
    if (!t || !t.alive) {
      p.homing = null;
      return;
    }
    const c = t.getCenter(this.tmpC);
    const v = p.velocity;
    const speed = Math.hypot(v.x, v.y, v.z);
    if (speed < 1e-6) return;
    let dx = c.x - p.position.x;
    let dy = c.y - p.position.y;
    let dz = c.z - p.position.z;
    const dl = Math.hypot(dx, dy, dz);
    if (dl < 1e-4) return;
    dx /= dl;
    dy /= dl;
    dz /= dl;
    const vx = v.x / speed;
    const vy = v.y / speed;
    const vz = v.z / speed;
    const cos = Math.min(1, Math.max(-1, vx * dx + vy * dy + vz * dz));
    const angle = Math.acos(cos);
    const max = (turnRate * Math.PI * dt) / 180;
    if (angle <= max || angle < 1e-6) {
      v.x = dx * speed;
      v.y = dy * speed;
      v.z = dz * speed;
      return;
    }
    // 在 v 與 d 的平面上轉 max 弧度（球面線性內插）。
    const k = max / angle;
    const s = Math.sin(angle);
    const a = Math.sin((1 - k) * angle) / s;
    const b = Math.sin(k * angle) / s;
    v.x = (vx * a + dx * b) * speed;
    v.y = (vy * a + dy * b) * speed;
    v.z = (vz * a + dz * b) * speed;
  }

  // ── 詞綴動作（M2-02）───────────────────────────────────

  /**
   * center 周圍 radius 內存活的目標（每個目標一次），寫入 out；los = true 時需要 center 到目標中心的視線。回傳數量。
   * out 會被清空。
   */
  findTargetsNear(center: Readonly<Vec3Like>, radius: number, out: Damageable[], los = true): number {
    out.length = 0;
    if (!(radius > 0)) return 0;
    const n = this.physics.overlap(ballShape(radius), center, CollisionGroup.ENEMY, undefined, null, Infinity, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
    const c = this.tmpA;
    for (let i = 0; i < n; i++) {
      const hb = hitboxOf(this.physics, this.physics.overlapResults[i]!.handle);
      if (!hb || !hb.target.alive || out.includes(hb.target)) continue;
      if (los) {
        hb.target.getCenter(c);
        const d = Math.hypot(c.x - center.x, c.y - center.y, c.z - center.z);
        if (!this.lineOfSight(center, c, d)) continue;
      }
      out.push(hb.target);
    }
    return out.length;
  }

  /** 範圍爆炸（詞綴：爆裂彈、落地震波、過熱放電）：不擊退、不傷害自己；邊緣傷害為 minMult。發 `weapon:explosion`。 */
  blast(center: Readonly<Vec3Like>, normal: Readonly<Vec3Like>, radius: number, damage: number, shot: Readonly<ShotContext>, minMult = 0.5): void {
    const pd = this.blastDef;
    pd.splashRadius = radius;
    pd.splashDamage = damage;
    pd.splashMinMult = minMult;
    this.explode(center, normal, radius, pd, shot);
  }

  private readonly blastDef: NonNullable<WeaponDef['projectile']> = {
    speed: 1,
    gravity: 0,
    radius: 0,
    lifetime: 1,
    splashRadius: 0,
    splashDamage: 0,
    splashMinMult: 0.5,
    selfKnockback: 0,
    selfDamageMult: 0,
  };

  /**
   * 跳彈：從 point 跳向 range 內最近（有視線、不是 exclude）的目標，造成 damage（身體）。發 `weapon:ricochet`（特效）。
   * 回傳是否命中。
   */
  ricochet(point: Readonly<Vec3Like>, range: number, damage: number, shot: Readonly<ShotContext>, exclude: Damageable | null = null): boolean {
    const n = this.findTargetsNear(point, range, this.nearTmp, true);
    let best: Damageable | null = null;
    let bestD = Infinity;
    const c = this.tmpB;
    for (let i = 0; i < n; i++) {
      const t = this.nearTmp[i]!;
      if (t === exclude) continue;
      t.getCenter(c);
      const d = Math.hypot(c.x - point.x, c.y - point.y, c.z - point.z);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    this.nearTmp.length = 0;
    if (!best) return false;
    const to = best.getCenter(this.ricoTo);
    const from = this.ricoFrom;
    copy(from, point);
    const dir = this.tmpDir;
    const l = Math.max(1e-6, bestD);
    dir.x = (to.x - from.x) / l;
    dir.y = (to.y - from.y) / l;
    dir.z = (to.z - from.z) / l;
    const neg = this.tmpC;
    neg.x = -dir.x;
    neg.y = -dir.y;
    neg.z = -dir.z;
    const ev = this.evRicochet;
    ev.weaponId = shot.weaponId;
    copy(ev.from, from);
    copy(ev.to, to);
    this.bus?.emit('weapon:ricochet', ev);
    const hb = this.bodyHitbox;
    hb.target = best;
    this.deal(hb, damage * (best.status?.vulnerability ?? 1), 'hitscan', to, neg, dir, bestD, shot);
    return true;
  }

  private readonly nearTmp: Damageable[] = [];
  private readonly ricoFrom = v3();
  private readonly ricoTo = v3();
  private readonly evRicochet: GameEvents['weapon:ricochet'] = { weaponId: '', from: v3(), to: v3() };
  private readonly bodyHitbox: { kind: 'hitbox'; target: Damageable; zone: 'body'; multiplier: number } = {
    kind: 'hitbox',
    target: null as unknown as Damageable,
    zone: 'body',
    multiplier: 1,
  };

  /**
   * 爆炸（範圍傷害與自身擊退）：center 為爆炸點，normal 為命中表面法線（爆炸點沿法線抬起 explosionLift 再做視線檢查）。
   * 範圍內每個目標依「爆炸點 → 目標中心」距離衰減（1 → splashMinMult），視線被世界擋住時不生效。
   */
  explode(
    center: Readonly<Vec3Like>,
    normal: Readonly<Vec3Like>,
    radius: number,
    pd: NonNullable<WeaponDef['projectile']>,
    shot: Readonly<ShotContext>,
  ): void {
    // 呼叫端可能傳入暫存向量：先複製。
    const ec = this.expCenter;
    const en = this.expNormal;
    copy(ec, center);
    copy(en, normal);
    center = ec;
    normal = en;
    const c = this.tmpA;
    const lift = this.config.explosionLift;
    c.x = center.x + normal.x * lift;
    c.y = center.y + normal.y * lift;
    c.z = center.z + normal.z * lift;
    let count = 0;
    let knock = 0;
    if (radius > 0) {
      const targets = this.splashTargets;
      targets.clear();
      const n = this.physics.overlap(ballShape(radius), c, CollisionGroup.ENEMY, undefined, null, Infinity, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
      for (let i = 0; i < n; i++) {
        const col = this.physics.overlapResults[i]!;
        const hb = hitboxOf(this.physics, col.handle);
        if (!hb || !hb.target.alive) continue;
        // 同一個目標有多個 hitbox 時取身體（範圍傷害不算弱點）。
        if (!targets.has(hb.target) || hb.zone === 'body') targets.set(hb.target, hb);
      }
      const tc = this.tmpB;
      const dir = this.tmpDir;
      for (const [target, hb] of targets) {
        target.getCenter(tc);
        const d = Math.hypot(tc.x - c.x, tc.y - c.y, tc.z - c.z);
        if (!this.lineOfSight(c, tc, d)) continue;
        if (d > 1e-6) {
          dir.x = (tc.x - c.x) / d;
          dir.y = (tc.y - c.y) / d;
          dir.z = (tc.z - c.z) / d;
        } else copy(dir, normal);
        const negDir = this.tmpC;
        negDir.x = -dir.x;
        negDir.y = -dir.y;
        negDir.z = -dir.z;
        this.deal(hb, this.splashDamage(pd, hb, d, radius, shot.stats ?? null), 'splash', tc, negDir, dir, d, shot);
        count++;
      }
      targets.clear();
      // 自身：擊退與自傷。
      const pc = this.options.getPlayerCenter?.(this.tmpB) ?? null;
      if (pc) {
        const d = Math.hypot(pc.x - c.x, pc.y - c.y, pc.z - c.z);
        if (d <= radius && this.lineOfSight(c, pc, d)) {
          const mult = splashMultiplier(d, radius, pd.splashMinMult);
          if (pd.selfKnockback > 0) {
            const dv = this.tmpDir;
            if (d > 1e-6) {
              dv.x = (pc.x - c.x) / d;
              dv.y = (pc.y - c.y) / d;
              dv.z = (pc.z - c.z) / d;
            } else copy(dv, normal);
            knock = pd.selfKnockback * mult;
            dv.x *= knock;
            dv.y *= knock;
            dv.z *= knock;
            this.options.applyPlayerImpulse?.(dv);
          }
          const self = pd.selfDamageMult > 0 ? (this.options.getSelfTarget?.() ?? null) : null;
          if (self && self.alive) {
            const hb: Hitbox = { kind: 'hitbox', target: self, zone: 'body', multiplier: 1 };
            const dir = this.tmpDir;
            dir.x = pc.x - c.x;
            dir.y = pc.y - c.y;
            dir.z = pc.z - c.z;
            const l = Math.hypot(dir.x, dir.y, dir.z) || 1;
            dir.x /= l;
            dir.y /= l;
            dir.z /= l;
            this.deal(hb, pd.splashDamage * mult * pd.selfDamageMult, 'splash', pc, normal, dir, d, shot);
          }
        }
      }
    }
    const ev = this.evExplosion;
    ev.shotId = shot.shotId;
    ev.weaponId = shot.weaponId;
    copy(ev.point, center);
    copy(ev.normal, normal);
    ev.radius = radius;
    ev.targets = count;
    ev.selfKnockback = knock;
    this.bus?.emit('weapon:explosion', ev);
  }

  /** from → to（距離 dist）之間沒有世界幾何擋住。 */
  lineOfSight(from: Readonly<Vec3Like>, to: Readonly<Vec3Like>, dist: number): boolean {
    if (dist < 1e-4) return true;
    const dir = this.tmpC;
    dir.x = to.x - from.x;
    dir.y = to.y - from.y;
    dir.z = to.z - from.z;
    const hit = this.physics.raycast(from, dir, dist, QueryMask.world);
    return !hit || hit.distance >= dist - 1e-3;
  }

  // ── 近戰 ───────────────────────────────────────────────

  /**
   * 近戰目標：eye 周圍 range 內（目標中心距離 ≤ range + tolerance）、與 forward 的夾角 ≤ coneDeg、視線沒被擋住的目標中，
   * 挑分數最低的（距離 ×（1 + 夾角／錐形半角））。回傳 null 表示沒有目標。out 為目標中心。
   */
  findMeleeTarget(
    eye: Readonly<Vec3Like>,
    forward: Readonly<Vec3Like>,
    range: number,
    coneDeg: number,
    tolerance: number,
    out: Vec3Like,
  ): { hitbox: Hitbox; distance: number } | null {
    const n = this.physics.overlap(ballShape(range), eye, CollisionGroup.ENEMY, undefined, null, Infinity, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
    let best: Hitbox | null = null;
    let bestScore = Infinity;
    let bestDist = 0;
    const c = this.tmpB;
    const cosCone = Math.cos((coneDeg * Math.PI) / 180);
    for (let i = 0; i < n; i++) {
      const hb = hitboxOf(this.physics, this.physics.overlapResults[i]!.handle);
      if (!hb || !hb.target.alive) continue;
      hb.target.getCenter(c);
      const dx = c.x - eye.x;
      const dy = c.y - eye.y;
      const dz = c.z - eye.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > range + tolerance) continue;
      const cos = d > 1e-6 ? (dx * forward.x + dy * forward.y + dz * forward.z) / d : 1;
      if (cos < cosCone) continue;
      if (!this.lineOfSight(eye, c, d)) continue;
      const angle = Math.acos(Math.min(1, cos)) * (180 / Math.PI);
      const score = d * (1 + angle / Math.max(1, coneDeg));
      if (score < bestScore) {
        bestScore = score;
        best = hb.zone === 'body' ? hb : { kind: 'hitbox', target: hb.target, zone: 'body', multiplier: 1 };
        bestDist = d;
        copy(out, c);
      }
    }
    return best ? { hitbox: best, distance: bestDist } : null;
  }

  // ── 傷害 ───────────────────────────────────────────────

  /**
   * 直擊（hitscan／投射物）的傷害：computeDamage（基礎 → 距離衰減 → 弱點 ×（1 + 詞綴爆頭加成）× 凍結爆頭 → 部位倍率
   * → 詞綴傷害倍率 × 目標易傷）。
   */
  private directDamage(def: Readonly<WeaponDef>, hitbox: Hitbox, distance: number, stats: Readonly<LiveStats> | null = null): number {
    const c = this.calc;
    const d = def.damage;
    c.base = d.base;
    c.distance = distance;
    c.falloffStart = d.falloffStart;
    c.falloffEnd = d.falloffEnd;
    c.minMult = d.minMult;
    c.critMult = d.critMult;
    c.zone = hitbox.zone;
    c.zoneMultiplier = hitbox.multiplier ?? 1;
    c.splash = null;
    this.applyModifiers(hitbox.target, stats);
    return computeDamage(c, this.breakdown).amount;
  }

  /** 範圍傷害：computeDamage 的範圍模式（半徑衰減、不算弱點；詞綴倍率與易傷照算）。 */
  private splashDamage(
    pd: NonNullable<WeaponDef['projectile']>,
    hitbox: Hitbox,
    distance: number,
    radius: number,
    stats: Readonly<LiveStats> | null = null,
  ): number {
    const c = this.calc;
    const sp = this.splashCalc;
    sp.radius = radius;
    sp.minMult = pd.splashMinMult;
    c.base = pd.splashDamage;
    c.distance = distance;
    c.critMult = 1;
    c.zone = hitbox.zone;
    c.zoneMultiplier = hitbox.multiplier ?? 1;
    c.splash = sp;
    this.applyModifiers(hitbox.target, stats);
    return computeDamage(c, this.breakdown).amount;
  }

  /** M2-02 的修正：詞綴（傷害倍率、爆頭加成）與目標狀態（易傷、凍結爆頭）。 */
  private applyModifiers(target: Damageable, stats: Readonly<LiveStats> | null): void {
    const c = this.calc;
    c.damageMult = stats?.damageMult ?? 1;
    c.critBonus = stats?.critBonus ?? 0;
    const st = target.status;
    c.vulnerability = st?.vulnerability ?? 1;
    c.frozenCritMult = st?.frozen ? (this.options.statusConfig ?? STATUS_CONFIG).cryo.frozenCritMult : 1;
  }

  /** 最後一次傷害計算的各階段（除錯面板、測試）。 */
  get lastBreakdown(): Readonly<DamageBreakdown> {
    return this.breakdown;
  }

  /** 結算一筆傷害：perk 修正 → target.applyDamage → perk onHit → `combat:damage`。回傳重複使用的 DamageInfo。 */
  deal(
    hitbox: Hitbox,
    amount: number,
    kind: DamageKind,
    point: Readonly<Vec3Like>,
    normal: Readonly<Vec3Like>,
    dir: Readonly<Vec3Like>,
    distance: number,
    shot: Readonly<ShotContext>,
  ): DamageInfo {
    const info = this.info;
    info.amount = amount;
    info.isCrit = hitbox.zone === 'crit' && kind !== 'splash';
    copy(info.point, point);
    copy(info.normal, normal);
    copy(info.dir, dir);
    info.source = shot.source;
    info.weaponId = shot.weaponId;
    info.isKill = false;
    info.target = hitbox.target;
    info.zone = hitbox.zone;
    info.kind = kind;
    info.shotId = shot.shotId;
    info.distance = distance;
    const element = shot.element !== undefined ? shot.element : (shot.def?.element ?? null);
    info.element = element?.type ?? null;
    info.layer = null;
    const ctx = shot.perkCtx;
    if (ctx) for (const h of shot.perks) if (h.modifyDamage) info.amount = Math.max(0, h.modifyDamage(ctx, info));
    // 連帶效果（詞綴爆炸、點燃、元素狀態）的換算基準：防禦層與易傷之前。它們造成傷害時會再乘一次，這裡先除掉易傷（近戰沒有乘過）。
    const raw = info.amount / (kind === 'melee' ? 1 : Math.max(1, hitbox.target.status?.vulnerability ?? 1));
    info.raw = raw;
    const outcome = hitbox.target.applyDamage(info);
    info.isKill = outcome.killed;
    if (outcome.amount !== undefined) info.amount = outcome.amount;
    info.layer = outcome.layer ?? null;
    if (ctx) {
      for (const h of shot.perks) h.onHit?.(ctx, info);
      if (info.isCrit) for (const h of shot.perks) h.onCrit?.(ctx, info);
      if (info.isKill) for (const h of shot.perks) h.onKill?.(ctx, info);
    }
    if (element && hitbox.target !== this.options.getSelfTarget?.()) this.options.onWeaponDamage?.(info, raw, element);
    this.damageEvents++;
    this.bus?.emit('combat:damage', info);
    return info;
  }

  /** 清掉所有投射物（換關卡、重生）。 */
  clear(): void {
    this.projectiles.releaseAll();
  }

  private readonly projShot: ShotContext = {
    shotId: 0,
    weaponId: '',
    source: 'player',
    def: null as unknown as WeaponDef,
    perks: [],
    perkCtx: null,
  };

  private shotFromProjectile(p: Projectile): ShotContext {
    const s = this.projShot;
    s.shotId = p.shotId;
    s.weaponId = p.weaponId;
    s.def = p.def;
    s.perks = p.perks;
    s.perkCtx = p.perkCtx;
    s.stats = p.stats;
    s.element = p.element;
    return s;
  }

  private emitProjectile(phase: 'spawn' | 'impact' | 'expire', p: Projectile): void {
    if (!this.bus) return;
    const ev = this.evProjectile;
    ev.phase = phase;
    ev.id = p.id;
    ev.shotId = p.shotId;
    ev.weaponId = p.weaponId;
    copy(ev.position, p.position);
    copy(ev.velocity, p.velocity);
    this.bus.emit('weapon:projectile', ev);
  }
}

const NEUTRAL_STATS: Readonly<LiveStats> = createLiveStats();

function copy(dst: Vec3Like, src: Readonly<Vec3Like>): void {
  dst.x = src.x;
  dst.y = src.y;
  dst.z = src.z;
}
