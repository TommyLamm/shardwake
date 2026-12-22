// 移動平台（M5-04c）：固定路線與週期的平台，每步直接設定位置。剛體是 fixed 而不是 kinematic：Rapier 的角色控制器會對運動學剛體
// 自己套用一次平台速度（和 groundCarrier 重複，沿平台方向走不動、側向走會漂移）。位置只由系統時鐘決定（兩端平滑加減速，速度連續），不用亂數。
//
// 時序（每個固定步）：
//   1. fixedUpdate（在玩家之前）：上一步的物理步已把碰撞體移到 current；記下這一步的位移 delta，並排定下一步的位置 next。
//   2. 玩家（PlayerController.groundCarrier）：站在平台上的玩家先跟著移動 delta，再做自己的移動；離開平台時速度加上平台速度一次。
//   3. 物理步：碰撞體移到 next。
// 畫面以 previous → current 插值，和玩家的插值同步，所以站在上面不會抖動。平台不在導航網格裡（關卡資料的基本體之外）。
import RAPIER from '@dimforge/rapier3d-compat';
import { SystemOrder, type GameSystem } from '@/core/Game';
import type { ParamSpec } from '@/debug/DebugPanel';
import type { MoverMarker } from '@/hazards/gardenHazards';
import type { Physics, Vec3Like } from '@/physics/Physics';
import { COLLISION_PRESETS } from '@/physics/groups';
import type { MovingGround } from '@/player/PlayerController';

export interface MoverConfig {
  /** false = 停在目前位置。 */
  enabled: boolean;
  /** 速度倍率（所有平台）。 */
  speed: number;
}

export const MOVER_CONFIG: MoverConfig = { enabled: true, speed: 1 };

export const MOVER_PANEL: Partial<Record<keyof MoverConfig, ParamSpec>> = {
  enabled: { label: '移動' },
  speed: { label: '速度倍率', min: 0, max: 2, step: 0.05 },
};

/** 平台在時鐘 clock（s）的路線比例 0–1（from → to；純函式，兩端 smoothstep）。 */
export function moverFraction(m: Readonly<Pick<MoverMarker, 'travel' | 'dwell' | 'phase'>>, clock: number): number {
  const half = m.travel + m.dwell;
  const cycle = half * 2;
  let t = (clock + m.phase * cycle) % cycle;
  if (t < 0) t += cycle;
  const back = t >= half;
  if (back) t -= half;
  const x = Math.min(1, Math.max(0, (t - m.dwell) / m.travel));
  const s = x * x * (3 - 2 * x);
  return back ? 1 - s : s;
}

export interface Mover extends MovingGround {
  readonly marker: MoverMarker;
  /** 頂面中心：上一步、這一步（碰撞體目前的位置）。 */
  readonly previous: Vec3Like;
  readonly current: Vec3Like;
}

interface MoverRuntime extends Mover {
  readonly next: Vec3Like;
  body: RAPIER.RigidBody | null;
}

const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });

export class MoverSystem implements GameSystem {
  readonly name = 'movers';
  readonly order = SystemOrder.player - 5;
  readonly config: MoverConfig;
  timeScale = 1;
  clock = 0;
  private list: MoverRuntime[] = [];
  private readonly byHandle = new Map<number, MoverRuntime>();
  private generation = -1;

  constructor(
    private readonly physics: Physics,
    config: MoverConfig = MOVER_CONFIG,
  ) {
    this.config = config;
  }

  get movers(): readonly Mover[] {
    return this.list;
  }

  /** 玩家腳下的碰撞體 → 平台（不是平台時 null）。 */
  readonly carrier = (handle: number): MovingGround | null => this.byHandle.get(handle) ?? null;

  setMovers(markers: readonly MoverMarker[]): void {
    this.clear();
    this.clock = 0;
    this.generation = this.physics.generation;
    const world = this.physics.world;
    for (const marker of markers) {
      const m: MoverRuntime = { marker, previous: v3(), current: v3(), next: v3(), delta: v3(), velocity: v3(), body: null };
      this.place(m, 0, m.current);
      Object.assign(m.previous, m.current);
      Object.assign(m.next, m.current);
      const [w, h, d] = marker.size;
      m.body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(m.current.x, m.current.y - h / 2, m.current.z));
      const c = world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setCollisionGroups(COLLISION_PRESETS.world), m.body);
      this.physics.surfaces.register(c.handle, { surface: 'metal', wallRunnable: false, grappleable: false, owner: marker.id });
      this.byHandle.set(c.handle, m);
      this.list.push(m);
    }
    if (markers.length > 0) this.physics.markDirty();
  }

  clear(): void {
    if (!this.physics.isDisposed && this.generation === this.physics.generation) {
      for (const [handle, m] of this.byHandle) {
        this.physics.surfaces.remove(handle);
        if (m.body) this.physics.world.removeRigidBody(m.body);
      }
      if (this.list.length > 0) this.physics.markDirty();
    }
    this.list = [];
    this.byHandle.clear();
  }

  private place(m: MoverRuntime, clock: number, out: Vec3Like): void {
    const f = moverFraction(m.marker, clock);
    const { from, to } = m.marker;
    out.x = from[0] + (to[0] - from[0]) * f;
    out.y = from[1] + (to[1] - from[1]) * f;
    out.z = from[2] + (to[2] - from[2]) * f;
  }

  fixedUpdate(realDt: number): void {
    if (this.list.length === 0 || !(realDt > 0) || this.generation !== this.physics.generation) return;
    if (this.config.enabled) this.clock += realDt * this.timeScale * Math.max(0, this.config.speed);
    for (const m of this.list) {
      const { previous: p, current: c, next: n, delta: d, velocity: v } = m;
      p.x = c.x;
      p.y = c.y;
      p.z = c.z;
      c.x = n.x;
      c.y = n.y;
      c.z = n.z;
      d.x = c.x - p.x;
      d.y = c.y - p.y;
      d.z = c.z - p.z;
      v.x = d.x / realDt;
      v.y = d.y / realDt;
      v.z = d.z / realDt;
      this.place(m, this.clock, n);
      m.body?.setTranslation({ x: n.x, y: n.y - m.marker.size[1] / 2, z: n.z }, false);
    }
  }
}
