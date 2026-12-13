// Boss 攻擊的場地與投射物邏輯（M3-04）：旋轉雷射牆、追蹤飛彈、地面電弧區域。純邏輯（不碰 three），世界查詢以函式注入，
// 可在 Node 測試裡逐步模擬「玩家怎麼閃」。傷害由呼叫端（BossSystem）套用到玩家（PlayerHealth 的 Dash 無敵照常生效）。
//
// 角度慣例：xz 平面上的角度 θ，方向 = (cos θ, sin θ)（0 = +X，往 +Z 為正）；只用於攻擊幾何，與玩家 yaw 無關。
import type { ArcPattern, ArcZoneShape, ArcZonesAttack, LaserWallsAttack, MissilesAttack } from '@/boss/BossDef';
import type { Vec3Like } from '@/physics/Physics';

const TAU = Math.PI * 2;
const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });

/** 把角度包到 (−π, π]。 */
export function wrapAngle(a: number): number {
  let x = a % TAU;
  if (x <= -Math.PI) x += TAU;
  else if (x > Math.PI) x -= TAU;
  return x;
}

/** 玩家在這一步的位置（腳底：上一步與這一步）與膠囊半徑。 */
export interface HazardPlayer {
  readonly feet: Readonly<Vec3Like>;
  readonly prevFeet: Readonly<Vec3Like>;
  readonly radius: number;
  /** 身高（m）：飛彈與爆炸以身體中心計算。 */
  readonly height: number;
  /** 站在地面上（電弧區域用；空中、跑牆、抓鉤時 false）。 */
  readonly grounded: boolean;
}

// ── 旋轉雷射牆 ─────────────────────────────────────────────

export type HazardStage = 'idle' | 'warn' | 'active' | 'fade';

export interface LaserWallHit {
  wall: number;
  point: Vec3Like;
  /** 牆的推進方向（切線，單位向量；受擊方向）。 */
  dir: Vec3Like;
}

/** 牆的外端被擋住（柱子、牆面）的距離：從 origin 沿 (dx, dz) 找第一個表面，沒有時回傳 maxR。 */
export type WallClip = (origin: Readonly<Vec3Like>, dx: number, dz: number, maxR: number) => number;

export class LaserWallField {
  stage: HazardStage = 'idle';
  /** 階段內經過時間（s）。 */
  time = 0;
  /** 原點（Boss 正下方的地面）。 */
  readonly origin = v3();
  angle = 0;
  prevAngle = 0;
  /** 角速度（rad/s，有正負）。 */
  omega = 0;
  walls = 0;
  height = 1;
  thickness = 0.3;
  innerRadius = 2;
  outerRadius = 30;
  damage = 0;
  hitCooldown = 0.5;
  warnTime = 1;
  duration = 8;
  /** 每道牆的實際外半徑（被擋住時較短；作用與預警都會更新）。 */
  readonly lengths: number[] = [];
  private readonly lastHit: number[] = [];
  private readonly hits: LaserWallHit[] = [];
  private readonly hitPool: LaserWallHit[] = [];
  /** 累計：碰到玩家次數（測試、監看）。 */
  hitCount = 0;

  get active(): boolean {
    return this.stage === 'active';
  }

  get busy(): boolean {
    return this.stage !== 'idle';
  }

  /** 預警進度 0..1。 */
  get warnProgress(): number {
    return this.stage === 'warn' ? Math.min(1, this.time / Math.max(1e-3, this.warnTime)) : this.stage === 'idle' ? 0 : 1;
  }

  /** 開始：預警 warn 秒後開始旋轉 duration 秒。speedMult、extraWalls：狂暴。 */
  start(a: Readonly<LaserWallsAttack>, origin: Readonly<Vec3Like>, startAngle: number, direction: 1 | -1, speedMult = 1, extraWalls = 0): void {
    copy(this.origin, origin);
    this.angle = startAngle;
    this.prevAngle = startAngle;
    this.omega = ((a.angularSpeed * Math.PI) / 180) * Math.max(0.05, speedMult) * direction;
    this.walls = Math.max(1, Math.floor(a.walls + extraWalls));
    this.height = a.height;
    this.thickness = a.thickness;
    this.innerRadius = a.innerRadius;
    this.outerRadius = a.outerRadius;
    this.damage = a.damage;
    this.hitCooldown = a.hitCooldown;
    this.warnTime = a.warn;
    this.duration = a.duration;
    this.lengths.length = this.walls;
    this.lastHit.length = this.walls;
    for (let i = 0; i < this.walls; i++) {
      this.lengths[i] = a.outerRadius;
      this.lastHit[i] = -1e9;
    }
    this.stage = 'warn';
    this.time = 0;
  }

  stop(): void {
    this.stage = 'idle';
    this.time = 0;
  }

  /** 第 i 道牆的角度。 */
  wallAngle(i: number, angle = this.angle): number {
    return angle + (i * TAU) / Math.max(1, this.walls);
  }

  /** 更新外端長度（被擋住時縮短）。 */
  updateLengths(clip: WallClip | null): void {
    for (let i = 0; i < this.walls; i++) {
      const a = this.wallAngle(i);
      this.lengths[i] = clip ? Math.max(this.innerRadius, Math.min(this.outerRadius, clip(this.origin, Math.cos(a), Math.sin(a), this.outerRadius))) : this.outerRadius;
    }
  }

  /**
   * 推進一步；回傳這一步碰到玩家的牆（物件重複使用）。player 為 null 時只推進時間。
   * 判定：牆在這一步掃過玩家所在的角度（或玩家這一步跨過牆），且玩家在牆的半徑範圍內、腳底低於牆頂。
   */
  step(dt: number, player: HazardPlayer | null, clip: WallClip | null, now: number): readonly LaserWallHit[] {
    this.releaseHits();
    if (this.stage === 'idle' || !(dt > 0)) return this.hits;
    this.time += dt;
    if (this.stage === 'warn') {
      this.updateLengths(clip);
      if (this.time >= this.warnTime) {
        this.stage = 'active';
        this.time -= this.warnTime;
      } else return this.hits;
    }
    if (this.stage === 'active') {
      this.prevAngle = this.angle;
      this.angle += this.omega * dt;
      this.updateLengths(clip);
      if (player) this.testPlayer(player, now);
      if (this.time >= this.duration) {
        this.stage = 'fade';
        this.time = 0;
      }
    } else if (this.stage === 'fade' && this.time >= 0.35) this.stop();
    return this.hits;
  }

  private testPlayer(p: HazardPlayer, now: number): void {
    const o = this.origin;
    // 腳底高於牆頂（跳過、站在高處）就不會碰到。
    const feetY = Math.min(p.feet.y, p.prevFeet.y) - o.y;
    if (feetY >= this.height) return;
    const dx0 = p.prevFeet.x - o.x;
    const dz0 = p.prevFeet.z - o.z;
    const dx1 = p.feet.x - o.x;
    const dz1 = p.feet.z - o.z;
    const r1 = Math.hypot(dx1, dz1);
    const r0 = Math.hypot(dx0, dz0);
    const phi0 = Math.atan2(dz0, dx0);
    const phi1 = Math.atan2(dz1, dx1);
    const reach = this.thickness / 2 + p.radius;
    for (let i = 0; i < this.walls; i++) {
      if (now - this.lastHit[i]! < this.hitCooldown) continue;
      const len = this.lengths[i]!;
      if (r1 + p.radius < this.innerRadius || r1 - p.radius > len) continue;
      const a0 = this.wallAngle(i, this.prevAngle);
      const a1 = this.wallAngle(i);
      const d0 = wrapAngle(phi0 - a0);
      const d1 = wrapAngle(phi1 - a1);
      // 1. 接觸：玩家與牆的垂直距離 < 半厚 + 半徑（只看牆的前方半平面）。
      const perp = Math.abs(Math.sin(d1)) * r1;
      const touching = Math.cos(d1) > 0 && perp <= reach;
      // 2. 掃過：牆與玩家的相對角度在這一步變號（都在前方 90° 內）。
      const crossed = Math.cos(d0) > 0 && Math.cos(d1) > 0 && Math.sign(d0) !== Math.sign(d1) && d0 !== 0 && Math.max(r0, r1) >= this.innerRadius;
      if (!touching && !crossed) continue;
      this.lastHit[i] = now;
      this.hitCount++;
      const h = this.hitPool.pop() ?? { wall: 0, point: v3(), dir: v3() };
      h.wall = i;
      h.point.x = p.feet.x;
      h.point.y = p.feet.y + Math.min(this.height, p.height) * 0.5;
      h.point.z = p.feet.z;
      const s = Math.sign(this.omega) || 1;
      // 切線方向（牆推進的方向）。
      h.dir.x = -Math.sin(a1) * s;
      h.dir.y = 0;
      h.dir.z = Math.cos(a1) * s;
      this.hits.push(h);
    }
  }

  private releaseHits(): void {
    for (const h of this.hits) this.hitPool.push(h);
    this.hits.length = 0;
  }
}

// ── 追蹤飛彈 ───────────────────────────────────────────────

export interface Missile {
  id: number;
  alive: boolean;
  readonly position: Vec3Like;
  readonly previousPosition: Vec3Like;
  readonly velocity: Vec3Like;
  readonly origin: Vec3Like;
  age: number;
  /** 已經越過玩家（不再追蹤）。 */
  overshot: boolean;
  speed: number;
  maxSpeed: number;
  accel: number;
  turnRate: number;
  homingDelay: number;
  homingTime: number;
  proximity: number;
  radius: number;
  damage: number;
  edgeMult: number;
  lifetime: number;
  source: string;
}

export interface MissileBlast {
  readonly position: Vec3Like;
  missile: Missile;
  /** 近炸（碰到玩家附近）／撞到世界／壽命到。 */
  reason: 'proximity' | 'world' | 'expired';
}

/** 世界射線：from 沿 dir（單位向量）maxDist 內第一個表面的距離，沒有時 null。 */
export type WorldRay = (from: Readonly<Vec3Like>, dir: Readonly<Vec3Like>, maxDist: number) => number | null;

/** 飛彈在這個距離內「目標跑到後方」就算掠過（停止追蹤）。 */
export const OVERSHOOT_RANGE = 7;

export class MissileSwarm {
  readonly missiles: Missile[] = [];
  readonly stats = { launched: 0, proximity: 0, world: 0, expired: 0 };
  private nextId = 1;
  private readonly blasts: MissileBlast[] = [];
  private readonly blastPool: MissileBlast[] = [];
  private readonly dir = v3();
  private readonly want = v3();

  constructor(readonly capacity = 32) {}

  get activeCount(): number {
    let n = 0;
    for (const m of this.missiles) if (m.alive) n++;
    return n;
  }

  /** 發射一顆：從 from 以 launchSpeed 沿 dir 飛出，homingDelay 後開始轉向玩家。 */
  launch(a: Readonly<MissilesAttack>, from: Readonly<Vec3Like>, dir: Readonly<Vec3Like>, source: string, damageMult = 1, speedMult = 1): Missile | null {
    let m = this.missiles.find((x) => !x.alive) ?? null;
    if (!m) {
      if (this.missiles.length >= this.capacity) {
        // 滿了：回收最舊的。
        m = this.missiles.reduce((o, x) => (x.age > o.age ? x : o), this.missiles[0]!);
      } else {
        m = {
          id: 0,
          alive: false,
          position: v3(),
          previousPosition: v3(),
          velocity: v3(),
          origin: v3(),
          age: 0,
          overshot: false,
          speed: 0,
          maxSpeed: 0,
          accel: 0,
          turnRate: 0,
          homingDelay: 0,
          homingTime: 0,
          proximity: 0,
          radius: 0,
          damage: 0,
          edgeMult: 0,
          lifetime: 0,
          source: '',
        };
        this.missiles.push(m);
      }
    }
    const l = Math.hypot(dir.x, dir.y, dir.z) || 1;
    m.id = this.nextId++;
    m.alive = true;
    copy(m.position, from);
    copy(m.previousPosition, from);
    copy(m.origin, from);
    m.speed = a.launchSpeed;
    m.velocity.x = (dir.x / l) * m.speed;
    m.velocity.y = (dir.y / l) * m.speed;
    m.velocity.z = (dir.z / l) * m.speed;
    m.age = 0;
    m.overshot = false;
    m.maxSpeed = a.speed * Math.max(0.05, speedMult);
    m.accel = a.accel;
    m.turnRate = (a.turnRate * Math.PI) / 180;
    m.homingDelay = a.homingDelay;
    m.homingTime = a.homingTime;
    m.proximity = a.proximity;
    m.radius = a.radius;
    m.damage = a.damage * damageMult;
    m.edgeMult = a.edgeMult;
    m.lifetime = a.lifetime;
    m.source = source;
    this.stats.launched++;
    return m;
  }

  /** 推進一步：追蹤（轉向速度有限）、近炸、撞牆、壽命。回傳這一步爆炸的飛彈（物件重複使用）。target：玩家身體中心（null = 沒有目標，直線飛行）。 */
  step(dt: number, target: Readonly<Vec3Like> | null, ray: WorldRay | null): readonly MissileBlast[] {
    for (const b of this.blasts) this.blastPool.push(b);
    this.blasts.length = 0;
    if (!(dt > 0)) return this.blasts;
    for (const m of this.missiles) {
      if (!m.alive) continue;
      m.age += dt;
      copy(m.previousPosition, m.position);
      // 速度：加速到巡航速度。
      m.speed = Math.min(m.maxSpeed, m.speed + m.accel * dt);
      const v = m.velocity;
      const vl = Math.hypot(v.x, v.y, v.z) || 1;
      const d = this.dir;
      d.x = v.x / vl;
      d.y = v.y / vl;
      d.z = v.z / vl;
      if (target && !m.overshot && m.age >= m.homingDelay && m.age <= m.homingDelay + m.homingTime) {
        const w = this.want;
        w.x = target.x - m.position.x;
        w.y = target.y - m.position.y;
        w.z = target.z - m.position.z;
        const wl = Math.hypot(w.x, w.y, w.z);
        if (wl > 1e-6) {
          w.x /= wl;
          w.y /= wl;
          w.z /= wl;
          const dot = d.x * w.x + d.y * w.y + d.z * w.z;
          // 從玩家身邊掠過（近距離且目標已在後方）就停止追蹤，直線飛走：最後一刻側閃就追不回來。
          if (dot < 0 && wl < OVERSHOOT_RANGE) m.overshot = true;
          else rotateToward(d, w, m.turnRate * dt);
        }
      }
      v.x = d.x * m.speed;
      v.y = d.y * m.speed;
      v.z = d.z * m.speed;
      const stepLen = m.speed * dt;
      // 撞到世界（這一步的線段）。
      if (ray && stepLen > 0) {
        const hit = ray(m.position, d, stepLen);
        if (hit !== null) {
          m.position.x += d.x * hit;
          m.position.y += d.y * hit;
          m.position.z += d.z * hit;
          this.explode(m, 'world');
          continue;
        }
      }
      m.position.x += d.x * stepLen;
      m.position.y += d.y * stepLen;
      m.position.z += d.z * stepLen;
      // 近炸：這一步的線段離目標最近的距離 ≤ proximity。
      if (target && m.age >= m.homingDelay * 0.5) {
        const t = closestT(m.previousPosition, m.position, target);
        const cx = m.previousPosition.x + (m.position.x - m.previousPosition.x) * t;
        const cy = m.previousPosition.y + (m.position.y - m.previousPosition.y) * t;
        const cz = m.previousPosition.z + (m.position.z - m.previousPosition.z) * t;
        if (Math.hypot(cx - target.x, cy - target.y, cz - target.z) <= m.proximity) {
          m.position.x = cx;
          m.position.y = cy;
          m.position.z = cz;
          this.explode(m, 'proximity');
          continue;
        }
      }
      if (m.age >= m.lifetime) this.explode(m, 'expired');
    }
    return this.blasts;
  }

  /** 全部清除（不爆炸）。 */
  clear(): void {
    for (const m of this.missiles) m.alive = false;
  }

  /** 全部原地引爆（回傳爆炸清單；轉換階段時用「無害」引爆，由呼叫端決定是否套用傷害）。 */
  detonateAll(): readonly MissileBlast[] {
    for (const b of this.blasts) this.blastPool.push(b);
    this.blasts.length = 0;
    for (const m of this.missiles) if (m.alive) this.explode(m, 'expired');
    return this.blasts;
  }

  private explode(m: Missile, reason: MissileBlast['reason']): void {
    m.alive = false;
    this.stats[reason]++;
    const b = this.blastPool.pop() ?? { position: v3(), missile: m, reason };
    copy(b.position, m.position);
    b.missile = m;
    b.reason = reason;
    this.blasts.push(b);
  }
}

/** 單位向量 d 往 w 轉最多 maxAngle（rad），結果寫回 d。 */
export function rotateToward(d: Vec3Like, w: Readonly<Vec3Like>, maxAngle: number): void {
  const dot = Math.min(1, Math.max(-1, d.x * w.x + d.y * w.y + d.z * w.z));
  const ang = Math.acos(dot);
  if (ang <= maxAngle || ang < 1e-6) {
    d.x = w.x;
    d.y = w.y;
    d.z = w.z;
    return;
  }
  // 在 d、w 平面內旋轉 maxAngle：d' = d cos + u sin，u = (w − d·dot) 正規化。
  let ux = w.x - d.x * dot;
  let uy = w.y - d.y * dot;
  let uz = w.z - d.z * dot;
  const ul = Math.hypot(ux, uy, uz);
  if (ul < 1e-9) return;
  ux /= ul;
  uy /= ul;
  uz /= ul;
  const c = Math.cos(maxAngle);
  const s = Math.sin(maxAngle);
  d.x = d.x * c + ux * s;
  d.y = d.y * c + uy * s;
  d.z = d.z * c + uz * s;
  const l = Math.hypot(d.x, d.y, d.z) || 1;
  d.x /= l;
  d.y /= l;
  d.z /= l;
}

/** 線段 a → b 上離 p 最近的參數 t（0..1）。 */
function closestT(a: Readonly<Vec3Like>, b: Readonly<Vec3Like>, p: Readonly<Vec3Like>): number {
  const sx = b.x - a.x;
  const sy = b.y - a.y;
  const sz = b.z - a.z;
  const l2 = sx * sx + sy * sy + sz * sz;
  if (l2 < 1e-12) return 0;
  return Math.min(1, Math.max(0, ((p.x - a.x) * sx + (p.y - a.y) * sy + (p.z - a.z) * sz) / l2));
}

/** 爆炸對玩家的傷害（中心 1、半徑處 edgeMult、半徑外 0）。 */
export function blastDamage(distance: number, radius: number, damage: number, edgeMult: number): number {
  if (!(distance <= radius) || !(radius > 0)) return 0;
  const t = Math.max(0, distance) / radius;
  return damage * (1 + (edgeMult - 1) * t);
}

// ── 地面電弧區域 ───────────────────────────────────────────

/** 點 (x, z) 是否在區域內（相對 center 的極座標）。 */
export function inArcZone(z: Readonly<ArcZoneShape>, center: Readonly<{ x: number; z: number }>, x: number, zz: number): boolean {
  const dx = x - center.x;
  const dz = zz - center.z;
  const r = Math.hypot(dx, dz);
  if (r < z.r0 || r > z.r1) return false;
  if (z.a1 - z.a0 >= 360) return true;
  let a = (Math.atan2(dz, dx) * 180) / Math.PI;
  // 角度換到 [a0, a0 + 360)。
  while (a < z.a0) a += 360;
  while (a >= z.a0 + 360) a -= 360;
  return a <= z.a1;
}

export interface ArcTick {
  point: Vec3Like;
  damage: number;
}

/** 競技場地面的矩形範圍（電弧只出現在主地板上）。 */
export interface ArcFloor {
  readonly center: Readonly<{ x: number; z: number }>;
  readonly min: readonly [number, number];
  readonly max: readonly [number, number];
  readonly y: number;
}

export class ArcField {
  stage: HazardStage = 'idle';
  time = 0;
  pattern: ArcPattern | null = null;
  warnTime = 1.5;
  activeTime = 3;
  tickTime = 0.25;
  damage = 0;
  groundHeight = 0.35;
  private tickTimer = 0;
  private readonly tick: ArcTick = { point: v3(), damage: 0 };
  /** 累計：造成傷害次數。 */
  tickCount = 0;

  /** 地板（M4-05：換競技場時由 BossSystem.setArena 換掉）。 */
  constructor(public floor: ArcFloor) {}

  get busy(): boolean {
    return this.stage !== 'idle';
  }

  get warnProgress(): number {
    return this.stage === 'warn' ? Math.min(1, this.time / Math.max(1e-3, this.warnTime)) : this.stage === 'idle' ? 0 : 1;
  }

  /** 淡出進度 0..1（fade 階段）。 */
  get fadeProgress(): number {
    return this.stage === 'fade' ? Math.min(1, this.time / 0.4) : 0;
  }

  start(a: Readonly<ArcZonesAttack>, pattern: ArcPattern, damageMult = 1): void {
    this.pattern = pattern;
    this.warnTime = a.warn;
    this.activeTime = a.active;
    this.tickTime = Math.max(0.05, a.tick);
    this.damage = a.damage * damageMult;
    this.groundHeight = a.groundHeight;
    this.stage = 'warn';
    this.time = 0;
    this.tickTimer = 0;
  }

  stop(): void {
    this.stage = 'idle';
    this.time = 0;
    this.pattern = null;
  }

  /** (x, z) 在目前圖樣的任一個區域內，且在主地板上。 */
  contains(x: number, z: number): boolean {
    const p = this.pattern;
    if (!p) return false;
    const f = this.floor;
    if (x < f.min[0] || x > f.max[0] || z < f.min[1] || z > f.max[1]) return false;
    for (const zone of p.zones) if (inArcZone(zone, f.center, x, z)) return true;
    return false;
  }

  /** 玩家會被電到：通電中、站在地面上、腳底接近地板、在區域內。 */
  hurts(p: Pick<HazardPlayer, 'feet' | 'grounded'>): boolean {
    if (this.stage !== 'active' || !p.grounded) return false;
    if (p.feet.y - this.floor.y > this.groundHeight) return false;
    return this.contains(p.feet.x, p.feet.z);
  }

  /** 推進一步；回傳這一步的傷害（沒有時 null）。 */
  step(dt: number, player: HazardPlayer | null): ArcTick | null {
    if (this.stage === 'idle' || !(dt > 0)) return null;
    this.time += dt;
    if (this.stage === 'warn') {
      if (this.time < this.warnTime) return null;
      this.stage = 'active';
      this.time -= this.warnTime;
      this.tickTimer = 0;
    }
    if (this.stage === 'active') {
      let out: ArcTick | null = null;
      if (player && this.hurts(player)) {
        this.tickTimer -= dt;
        if (this.tickTimer <= 0) {
          this.tickTimer += this.tickTime;
          if (this.tickTimer < 0) this.tickTimer = this.tickTime;
          this.tickCount++;
          copy(this.tick.point, player.feet);
          this.tick.point.y += 0.3;
          this.tick.damage = this.damage;
          out = this.tick;
        }
      } else this.tickTimer = 0;
      if (this.time >= this.activeTime) {
        this.stage = 'fade';
        this.time = 0;
      }
      return out;
    }
    if (this.stage === 'fade' && this.time >= 0.4) this.stop();
    return null;
  }
}

function copy(dst: Vec3Like, src: Readonly<Vec3Like>): void {
  dst.x = src.x;
  dst.y = src.y;
  dst.z = src.z;
}
