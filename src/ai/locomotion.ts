// 移動（M3-01）：地面敵人用 Detour 群體（導航網格、路徑走廊、局部避讓、分離），飛行敵人用轉向 + 射線避障 + 3D 路點圖。
//
// - 共同介面 Locomotion：position（地面為腳底、飛行為中心）、velocity、moveTo(p, speed)、stop()、arrived、stuck。
// - GroundLocomotion：一個 Crowd agent。群體在 EnemyManager 每個固定步更新一次（crowd.update(dt)），之後各敵人讀回位置
//   （raw getter，不配置記憶體）。跳躍連結（off-mesh connection）由 Detour 以直線帶過，這裡另外加上拋物線高度（arcY）。
//   卡住偵測：有移動目標但速度長時間接近 0 → stuck（Brain 會換目標）。
// - FlyingLocomotion：運動學（不受重力），每步：路點 → 期望速度（抵達減速）+ 前方射線避障 + 高度維持 + 同類分離，
//   以加速度逼近，最後用球形掃掠移動並沿牆滑動（絕不穿牆）。直線被擋時以 FlyGraph（3D 路點圖）找路。
import RAPIER from '@dimforge/rapier3d-compat';
import type { CrowdAgent } from '@recast-navigation/core';
import type { FlyGraph } from '@/ai/nav/FlyGraph';
import type { NavWorld } from '@/ai/nav/NavMesh';
import { QueryMask } from '@/physics/groups';
import type { Physics, Vec3Like } from '@/physics/Physics';

const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });

/** 移動的共用設定（AI 面板「AI/移動」）。 */
export interface LocomotionConfig {
  /** 地面：抵達判定距離（m，加在半徑上）。 */
  arriveDistance: number;
  /** 卡住判定：有目標但水平速度低於 stuckSpeed（m/s）超過 stuckTime（s）。 */
  stuckSpeed: number;
  stuckTime: number;
  /** 跳躍連結的弧線高度（m，加在兩端較高者之上）。 */
  jumpArcHeight: number;
  /** 飛行：抵達減速距離（m）、路點到達半徑（m）。 */
  flyArriveRadius: number;
  flyWaypointRadius: number;
  /** 飛行：前方避障射線長度（s × 速度 + 半徑）與推力（× 速度）。 */
  flyLookAhead: number;
  flyAvoidStrength: number;
  /** 飛行：同類分離距離（m）與強度。 */
  flySeparation: number;
  flySeparationStrength: number;
  /** 飛行：浮動（上下擺動）幅度（m）與頻率（Hz）。 */
  flyBobAmplitude: number;
  flyBobHz: number;
}

export const LOCOMOTION_CONFIG: LocomotionConfig = {
  arriveDistance: 0.5,
  stuckSpeed: 0.25,
  stuckTime: 1.5,
  jumpArcHeight: 0.9,
  flyArriveRadius: 3,
  flyWaypointRadius: 2,
  flyLookAhead: 0.6,
  flyAvoidStrength: 1.4,
  flySeparation: 3,
  flySeparationStrength: 6,
  flyBobAmplitude: 0.18,
  flyBobHz: 0.7,
};

export abstract class Locomotion {
  /** 位置：地面為腳底、飛行為中心（世界座標）。 */
  readonly position = v3();
  /** 上一個固定步的位置（畫面插值）。 */
  readonly previous = v3();
  readonly velocity = v3();
  /** 目前的移動目標（hasTarget 時有效）。 */
  readonly target = v3();
  hasTarget = false;
  /** 要求的最高速度（m/s）與外部倍率（緩速、凍結、預警時停步）。 */
  speed = 0;
  speedMult = 1;
  /** 卡住偵測。 */
  stuck = false;
  stuckCount = 0;
  protected stillTime = 0;

  constructor(protected readonly config: LocomotionConfig) {}

  /** 水平速度（m/s）。 */
  get horizontalSpeed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  /** 已到達（或沒有目標、或卡住）。 */
  abstract get arrived(): boolean;
  abstract moveTo(p: Readonly<Vec3Like>, speed: number): boolean;
  abstract stop(): void;
  abstract teleport(p: Readonly<Vec3Like>): boolean;
  abstract dispose(): void;

  protected updateStuck(dt: number, radius: number): void {
    if (!this.hasTarget || this.speed * this.speedMult < 0.05) {
      this.stillTime = 0;
      return;
    }
    const dx = this.target.x - this.position.x;
    const dz = this.target.z - this.position.z;
    if (Math.hypot(dx, dz) <= radius + this.config.arriveDistance) {
      this.stillTime = 0;
      return;
    }
    if (this.horizontalSpeed < this.config.stuckSpeed) this.stillTime += dt;
    else this.stillTime = 0;
    if (this.stillTime >= this.config.stuckTime && !this.stuck) {
      this.stuck = true;
      this.stuckCount++;
    }
  }
}

// ── 地面 ─────────────────────────────────────────────

export interface GroundAgentParams {
  radius: number;
  height: number;
  acceleration: number;
  separationWeight: number;
  avoidanceQuality: number;
}

export class GroundLocomotion extends Locomotion {
  agent: CrowdAgent | null = null;
  private generation = -1;
  /** 在跳躍連結上：額外的高度（m，拋物線）。 */
  arcY = 0;
  onLink = false;
  private linkFrom = v3();
  private linkTo = v3();
  private readonly snapped = v3();
  private readonly radius: number;

  constructor(
    private readonly nav: NavWorld,
    private readonly params: GroundAgentParams,
    config: LocomotionConfig,
  ) {
    super(config);
    this.radius = Math.min(params.radius, nav.config.maxAgentRadius);
  }

  /** agent 屬於目前的群體（導航網格重建後失效）。 */
  get valid(): boolean {
    return this.agent !== null && this.generation === this.nav.generation && this.nav.crowd !== null;
  }

  /** 在 p 附近的網格點加入群體；失敗（沒有網格、離網格太遠）回傳 false。 */
  spawn(p: Readonly<Vec3Like>): boolean {
    this.dispose();
    const crowd = this.nav.crowd;
    if (!crowd || !this.nav.closestPoint(p, this.snapped)) return false;
    const q = this.params;
    const agent = crowd.addAgent(
      { x: this.snapped.x, y: this.snapped.y, z: this.snapped.z },
      {
        radius: this.radius,
        height: q.height,
        maxAcceleration: q.acceleration,
        maxSpeed: 0,
        collisionQueryRange: Math.max(2.5, this.radius * 8),
        pathOptimizationRange: Math.max(10, this.radius * 30),
        separationWeight: q.separationWeight,
        // 轉角預判、障礙避讓、分離、可見性與拓撲最佳化。
        updateFlags: 1 | 2 | 4 | 8 | 16,
        obstacleAvoidanceType: Math.max(0, Math.min(3, Math.round(q.avoidanceQuality))),
        queryFilterType: 0,
      },
    );
    if (!agent || agent.agentIndex < 0) return false;
    this.agent = agent;
    this.generation = this.nav.generation;
    this.readBack();
    copy(this.previous, this.position);
    this.velocity.x = this.velocity.y = this.velocity.z = 0;
    this.hasTarget = false;
    return true;
  }

  get arrived(): boolean {
    if (!this.hasTarget || this.stuck) return true;
    const dx = this.target.x - this.position.x;
    const dz = this.target.z - this.position.z;
    return Math.hypot(dx, dz) <= this.radius + this.config.arriveDistance && !this.onLink;
  }

  moveTo(p: Readonly<Vec3Like>, speed: number): boolean {
    if (!this.valid) return false;
    if (!this.nav.closestPoint(p, this.snapped)) return false;
    const ok = this.agent!.requestMoveTarget({ x: this.snapped.x, y: this.snapped.y, z: this.snapped.z });
    if (!ok) return false;
    copy(this.target, this.snapped);
    this.hasTarget = true;
    this.speed = speed;
    this.stuck = false;
    this.stillTime = 0;
    return true;
  }

  stop(): void {
    if (this.valid) this.agent!.resetMoveTarget();
    this.hasTarget = false;
    this.stuck = false;
    this.stillTime = 0;
  }

  teleport(p: Readonly<Vec3Like>): boolean {
    if (!this.valid || !this.nav.closestPoint(p, this.snapped)) return false;
    this.agent!.teleport({ x: this.snapped.x, y: this.snapped.y, z: this.snapped.z });
    this.readBack();
    copy(this.previous, this.position);
    this.hasTarget = false;
    return true;
  }

  /** 群體更新前：寫入這一步的最高速度（raw 參數，不配置記憶體）。 */
  preStep(): void {
    if (!this.valid) return;
    const s = this.speed * Math.max(0, this.speedMult);
    const agent = this.agent!;
    if (agent.maxSpeed !== s) agent.maxSpeed = s;
  }

  /** 群體更新後：讀回位置與速度、處理跳躍弧線、卡住偵測。 */
  postStep(dt: number): void {
    copy(this.previous, this.position);
    if (!this.valid) {
      this.velocity.x = this.velocity.y = this.velocity.z = 0;
      return;
    }
    this.readBack();
    const raw = this.agent!.raw;
    const offmesh = raw.state === 2;
    if (offmesh && !this.onLink) this.beginLink();
    this.onLink = offmesh;
    this.arcY = offmesh ? this.linkArc() : 0;
    this.position.y += this.arcY;
    if (this.onLink) {
      this.stillTime = 0;
      return;
    }
    this.updateStuck(dt, this.radius);
  }

  /** 讀回位置：導航網格的高度在體素頂端（地面 + cellHeight），減回地面高度（腳底）。 */
  private readBack(): void {
    const raw = this.agent!.raw;
    this.position.x = raw.get_npos(0);
    this.position.y = raw.get_npos(1) - this.nav.config.cellHeight;
    this.position.z = raw.get_npos(2);
    this.velocity.x = raw.get_vel(0);
    this.velocity.y = raw.get_vel(1);
    this.velocity.z = raw.get_vel(2);
  }

  /** 進入跳躍連結：找最接近目前位置的連結端點，記下起點與終點。 */
  private beginLink(): void {
    let best = Infinity;
    const p = this.position;
    for (const l of this.nav.links) {
      const ds = dist2(l.start, p);
      const de = dist2(l.end, p);
      if (ds < best) {
        best = ds;
        copy(this.linkFrom, l.start);
        copy(this.linkTo, l.end);
      }
      if (l.bidirectional && de < best) {
        best = de;
        copy(this.linkFrom, l.end);
        copy(this.linkTo, l.start);
      }
    }
  }

  /** 拋物線高度：依水平進度 t，sin(πt) × (兩端高差的一半 + jumpArcHeight)，再補上直線內插的高度差。 */
  private linkArc(): number {
    const a = this.linkFrom;
    const b = this.linkTo;
    const total = Math.hypot(b.x - a.x, b.z - a.z);
    if (total < 1e-3) return 0;
    const done = Math.hypot(this.position.x - a.x, this.position.z - a.z);
    const t = Math.min(1, Math.max(0, done / total));
    return Math.sin(Math.PI * t) * (this.config.jumpArcHeight + Math.abs(b.y - a.y) * 0.5);
  }

  /** 除錯：目前路徑走廊的轉角點（配置記憶體，只在除錯顯示時呼叫）。 */
  debugCorners(): Vec3Like[] {
    return this.valid ? this.agent!.corners() : [];
  }

  dispose(): void {
    if (this.agent && this.valid) this.nav.crowd!.removeAgent(this.agent);
    this.agent = null;
    this.generation = -1;
    this.hasTarget = false;
  }
}

// ── 飛行 ─────────────────────────────────────────────

export interface FlyingParams {
  radius: number;
  acceleration: number;
  flyHeightMin: number;
  flyHeightMax: number;
}

/** 飛行移動需要的外部環境（EnemyManager 提供）。 */
export interface FlyingContext {
  readonly physics: Physics;
  readonly graph: FlyGraph | null;
  /** 其他飛行敵人（分離）。 */
  readonly flyers: readonly FlyingLocomotion[];
  readonly time: number;
}

export class FlyingLocomotion extends Locomotion {
  /** 路點（不含目前位置，最後一個是目標）。 */
  readonly path: Vec3Like[] = [];
  pathCount = 0;
  pathIndex = 0;
  /** 下方地面高度（思考時以射線更新）。 */
  floorY = 0;
  private readonly ball: RAPIER.Ball;
  private readonly desired = v3();
  private readonly dir = v3();
  private readonly tmp = v3();
  readonly bobPhase: number;
  /** 累計：掃掠擋下的次數（測試：從沒穿牆）。 */
  blocked = 0;

  constructor(
    readonly params: FlyingParams,
    config: LocomotionConfig,
    bobPhase = 0,
  ) {
    super(config);
    this.ball = new RAPIER.Ball(Math.max(0.05, params.radius));
    this.bobPhase = bobPhase;
  }

  spawn(p: Readonly<Vec3Like>): boolean {
    copy(this.position, p);
    copy(this.previous, p);
    this.velocity.x = this.velocity.y = this.velocity.z = 0;
    this.hasTarget = false;
    this.pathCount = 0;
    return true;
  }

  get arrived(): boolean {
    if (!this.hasTarget || this.stuck) return true;
    return dist(this.target, this.position) <= this.params.radius + this.config.flyWaypointRadius * 0.6;
  }

  /** 移動到 p（physics 用來判斷直線是否通行；不通時走路點圖）。 */
  moveToWith(ctx: Pick<FlyingContext, 'physics' | 'graph'>, p: Readonly<Vec3Like>, speed: number): boolean {
    copy(this.target, p);
    this.hasTarget = true;
    this.speed = speed;
    this.stuck = false;
    this.stillTime = 0;
    this.pathIndex = 0;
    this.pathCount = 0;
    if (this.clear(ctx.physics, this.position, p)) {
      this.setDirect(p);
      return true;
    }
    const n = ctx.graph?.findPath(ctx.physics, this.position, p, this.path) ?? 0;
    if (n > 0) {
      this.pathCount = n;
      return true;
    }
    // 路點圖找不到：直接朝目標飛（掃掠會擋住，卡住偵測會讓 Brain 換目標）。
    this.setDirect(p);
    return true;
  }

  private setDirect(p: Readonly<Vec3Like>): void {
    const o = this.path[0] ?? (this.path[0] = v3());
    copy(o, p);
    this.pathCount = 1;
  }

  /** 介面版本（沒有物理時直接飛向目標）；EnemyManager 用 moveToWith。 */
  moveTo(p: Readonly<Vec3Like>, speed: number): boolean {
    copy(this.target, p);
    this.hasTarget = true;
    this.speed = speed;
    this.stuck = false;
    this.setDirect(p);
    this.pathIndex = 0;
    return true;
  }

  stop(): void {
    this.hasTarget = false;
    this.pathCount = 0;
    this.stuck = false;
    this.stillTime = 0;
  }

  teleport(p: Readonly<Vec3Like>): boolean {
    copy(this.position, p);
    copy(this.previous, p);
    this.velocity.x = this.velocity.y = this.velocity.z = 0;
    return true;
  }

  /** from → to 的球形掃掠是否沒有阻擋。 */
  clear(physics: Physics, from: Readonly<Vec3Like>, to: Readonly<Vec3Like>): boolean {
    const d = this.dir;
    d.x = to.x - from.x;
    d.y = to.y - from.y;
    d.z = to.z - from.z;
    const len = Math.hypot(d.x, d.y, d.z);
    if (len < 1e-4) return true;
    return physics.shapeCast(this.ball, from, d, len, QueryMask.world) === null;
  }

  /** 思考時：更新地面高度、能直達下一個路點時跳過目前的路點。 */
  refine(physics: Physics): void {
    const p = this.position;
    const hit = physics.raycast(p, DOWN, 60, QueryMask.world);
    this.floorY = hit ? p.y - hit.distance : p.y - this.params.flyHeightMin;
    if (this.pathCount - this.pathIndex >= 2 && this.clear(physics, p, this.path[this.pathIndex + 1]!)) this.pathIndex++;
  }

  step(dt: number, ctx: FlyingContext): void {
    copy(this.previous, this.position);
    const c = this.config;
    const p = this.position;
    const v = this.velocity;
    const maxSpeed = Math.max(0, this.speed * this.speedMult);
    const des = this.desired;
    des.x = des.y = des.z = 0;
    if (this.hasTarget && this.pathCount > 0 && maxSpeed > 0) {
      let wp = this.path[Math.min(this.pathIndex, this.pathCount - 1)]!;
      const last = this.pathIndex >= this.pathCount - 1;
      if (!last && dist(wp, p) <= c.flyWaypointRadius) {
        this.pathIndex++;
        wp = this.path[this.pathIndex]!;
      }
      const dx = wp.x - p.x;
      const dy = wp.y - p.y;
      const dz = wp.z - p.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > 1e-3) {
        const isLast = this.pathIndex >= this.pathCount - 1;
        const s = isLast ? maxSpeed * Math.min(1, d / Math.max(0.1, c.flyArriveRadius)) : maxSpeed;
        des.x = (dx / d) * s;
        des.y = (dy / d) * s;
        des.z = (dz / d) * s;
      }
    }
    // 高度維持：低於地面 + 最低飛行高度時往上推。
    const minY = this.floorY + this.params.flyHeightMin;
    if (p.y < minY) des.y += Math.min(6, (minY - p.y) * 3);
    // 同類分離。
    const sep = c.flySeparation;
    if (sep > 0) {
      for (const o of ctx.flyers) {
        if (o === this) continue;
        const ox = p.x - o.position.x;
        const oy = p.y - o.position.y;
        const oz = p.z - o.position.z;
        const dd = ox * ox + oy * oy + oz * oz;
        if (dd >= sep * sep || dd < 1e-8) continue;
        const l = Math.sqrt(dd);
        const k = ((sep - l) / sep) * c.flySeparationStrength;
        des.x += (ox / l) * k;
        des.y += (oy / l) * k * 0.5;
        des.z += (oz / l) * k;
      }
    }
    // 前方避障：沿目前速度方向一條射線，碰到時沿法線推開。
    const sp = Math.hypot(v.x, v.y, v.z);
    if (sp > 0.5) {
      const look = sp * c.flyLookAhead + this.params.radius;
      const hit = ctx.physics.raycast(p, v, look, QueryMask.world);
      if (hit) {
        const k = (1 - hit.distance / look) * c.flyAvoidStrength * Math.max(sp, 2);
        des.x += hit.normal.x * k;
        des.y += hit.normal.y * k;
        des.z += hit.normal.z * k;
      }
    }
    // 以加速度逼近期望速度。
    const ax = des.x - v.x;
    const ay = des.y - v.y;
    const az = des.z - v.z;
    const al = Math.hypot(ax, ay, az);
    const maxA = this.params.acceleration * dt;
    const f = al > maxA ? maxA / al : 1;
    v.x += ax * f;
    v.y += ay * f;
    v.z += az * f;
    this.sweep(ctx.physics, dt);
    this.updateStuck(dt, this.params.radius);
  }

  /** 球形掃掠移動，碰到時停在表面前並沿表面滑動（最多兩次）。 */
  private sweep(physics: Physics, dt: number): void {
    const p = this.position;
    const v = this.velocity;
    const m = this.tmp;
    m.x = v.x * dt;
    m.y = v.y * dt;
    m.z = v.z * dt;
    const skin = 0.02;
    for (let iter = 0; iter < 2; iter++) {
      const len = Math.hypot(m.x, m.y, m.z);
      if (len < 1e-6) return;
      const hit = physics.shapeCast(this.ball, p, m, len, QueryMask.world, undefined, null, true);
      if (!hit) {
        p.x += m.x;
        p.y += m.y;
        p.z += m.z;
        return;
      }
      this.blocked++;
      const move = Math.max(0, hit.distance - skin);
      p.x += (m.x / len) * move;
      p.y += (m.y / len) * move;
      p.z += (m.z / len) * move;
      // 剩下的位移去掉法線分量；速度也去掉法線分量（沿牆滑動）。
      const n = hit.normal;
      const rest = (len - move) / len;
      m.x *= rest;
      m.y *= rest;
      m.z *= rest;
      const dn = m.x * n.x + m.y * n.y + m.z * n.z;
      if (dn < 0) {
        m.x -= n.x * dn;
        m.y -= n.y * dn;
        m.z -= n.z * dn;
      }
      const vn = v.x * n.x + v.y * n.y + v.z * n.z;
      if (vn < 0) {
        v.x -= n.x * vn;
        v.y -= n.y * vn;
        v.z -= n.z * vn;
      }
    }
  }

  dispose(): void {
    this.hasTarget = false;
  }
}

const DOWN: Vec3Like = { x: 0, y: -1, z: 0 };

function copy(dst: Vec3Like, src: Readonly<Vec3Like>): void {
  dst.x = src.x;
  dst.y = src.y;
  dst.z = src.z;
}

function dist(a: Readonly<Vec3Like>, b: Readonly<Vec3Like>): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function dist2(a: Readonly<Vec3Like>, b: Readonly<Vec3Like>): number {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
}
