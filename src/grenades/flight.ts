// 手雷的飛行（M5-02）：預覽與實際投擲共用同一個逐步函式，所以「看到的拋物線」就是「投出去的結果」。
//
// - 固定步長的半隱式積分；每一步沿位移方向 raycast（長度 = 位移 + 彈體半徑），一步最多移動約 0.2 m，不會穿牆。
// - 同時查世界與敵人（QueryMask.hitscan）：碰到存活的敵人為 target 接觸，其餘為 world 接觸。
// - 反彈：法線方向 × restitution、切線方向 × friction；夠慢且在地面上時停住（rest）。
import { hitboxOf, type Damageable } from '@/combat/Damage';
import type { GrenadeConfig, GrenadeTypeDef } from '@/grenades/GrenadeConfig';
import { QueryMask } from '@/physics/groups';
import type { Physics, Vec3Like } from '@/physics/Physics';

const DEG2RAD = Math.PI / 180;

export interface FlightState {
  readonly position: Vec3Like;
  readonly velocity: Vec3Like;
  /** 最後一次接觸的表面法線（還沒接觸時朝上）。 */
  readonly normal: Vec3Like;
  age: number;
  rest: boolean;
  /** 接觸到的敵人（world 接觸時 null）。 */
  target: Damageable | null;
}

export type FlightEvent = 'none' | 'bounce' | 'contact' | 'fuse';

export function createFlightState(): FlightState {
  return { position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, age: 0, rest: false, target: null };
}

export interface ThrowInput {
  eye: Readonly<Vec3Like>;
  /** 視角（弧度）。 */
  yaw: number;
  pitch: number;
  /** 玩家速度。 */
  velocity: Readonly<Vec3Like>;
}

const _dir = { x: 0, y: 0, z: 0 };
const _hand = { x: 0, y: 0, z: 0 };

/** 設定出手的位置與速度（手的位置在視線右下方；中間有牆時從眼睛出手）。 */
export function launch(physics: Physics, cfg: Readonly<GrenadeConfig>, t: Readonly<ThrowInput>, out: FlightState): FlightState {
  const pitch = Math.max(-1.5, Math.min(1.5, t.pitch + cfg.pitchBias * DEG2RAD * Math.cos(t.pitch)));
  const cp = Math.cos(pitch);
  const p = out.position;
  p.x = t.eye.x;
  p.y = t.eye.y;
  p.z = t.eye.z;
  _hand.x = Math.cos(t.yaw) * 0.16 - Math.sin(t.yaw) * 0.12;
  _hand.y = -0.1;
  _hand.z = -Math.sin(t.yaw) * 0.16 - Math.cos(t.yaw) * 0.12;
  const reach = Math.hypot(_hand.x, _hand.y, _hand.z);
  if (!physics.raycast(t.eye, _hand, reach + cfg.radius, QueryMask.hitscan)) {
    p.x += _hand.x;
    p.y += _hand.y;
    p.z += _hand.z;
  }
  const v = out.velocity;
  const k = cfg.inheritVelocity;
  v.x = -Math.sin(t.yaw) * cp * cfg.throwSpeed + t.velocity.x * k;
  v.y = Math.sin(pitch) * cfg.throwSpeed + t.velocity.y * k;
  v.z = -Math.cos(t.yaw) * cp * cfg.throwSpeed + t.velocity.z * k;
  out.normal.x = 0;
  out.normal.y = 1;
  out.normal.z = 0;
  out.age = 0;
  out.rest = false;
  out.target = null;
  return out;
}

/** 推進一步。contact：衝擊、黏性、奇點碰到東西，或反彈型直接碰到敵人；fuse：引信（或最長飛行時間）到了。 */
export function stepFlight(physics: Physics, cfg: Readonly<GrenadeConfig>, type: Readonly<GrenadeTypeDef>, s: FlightState, dt: number): FlightEvent {
  s.age += dt;
  const limit = type.behavior === 'bounce' ? type.fuse : cfg.maxFlight;
  if (s.rest) return s.age >= limit - 1e-9 ? 'fuse' : 'none';
  const v = s.velocity;
  const p = s.position;
  v.y -= cfg.gravity * dt;
  const speed = Math.hypot(v.x, v.y, v.z);
  let event: FlightEvent = 'none';
  if (speed > 1e-6) {
    const move = speed * dt;
    _dir.x = v.x / speed;
    _dir.y = v.y / speed;
    _dir.z = v.z / speed;
    const hit = physics.raycast(p, _dir, move + cfg.radius, QueryMask.hitscan);
    if (!hit) {
      p.x += v.x * dt;
      p.y += v.y * dt;
      p.z += v.z * dt;
    } else {
      const hb = hitboxOf(physics, hit.collider.handle);
      const target = hb && hb.target.alive ? hb.target : null;
      const n = s.normal;
      n.x = hit.normal.x;
      n.y = hit.normal.y;
      n.z = hit.normal.z;
      // 停在接觸點前一個半徑（沿來向退回，所以一定在牆的同一側）。
      const back = Math.max(0, hit.distance - cfg.radius);
      p.x += _dir.x * back;
      p.y += _dir.y * back;
      p.z += _dir.z * back;
      if (target || type.behavior !== 'bounce') {
        s.target = target;
        return 'contact';
      }
      const vn = v.x * n.x + v.y * n.y + v.z * n.z;
      const e = type.restitution ?? 0.4;
      const f = type.friction ?? 0.7;
      if (vn < 0) {
        v.x = (v.x - vn * n.x) * f - vn * n.x * e;
        v.y = (v.y - vn * n.y) * f - vn * n.y * e;
        v.z = (v.z - vn * n.z) * f - vn * n.z * e;
      }
      if (n.y > 0.5 && Math.hypot(v.x, v.y, v.z) < cfg.restSpeed) {
        s.rest = true;
        v.x = v.y = v.z = 0;
      }
      event = 'bounce';
    }
  }
  return s.age >= limit - 1e-9 ? 'fuse' : event;
}

/** 預覽結果（物件重複使用）。 */
export interface TrajectoryPreview {
  /** 路徑取樣點（xyz 連續存放；前 count 點有效）。 */
  readonly points: Float32Array;
  count: number;
  /** 引爆（或接觸）的位置、法線與飛行時間。 */
  readonly end: Vec3Like;
  readonly normal: Vec3Like;
  time: number;
  /** 終點是敵人。 */
  onTarget: boolean;
}

export const PREVIEW_POINTS = 96;

export function createPreview(): TrajectoryPreview {
  return { points: new Float32Array(PREVIEW_POINTS * 3), count: 0, end: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, time: 0, onTarget: false };
}

const _preview = createFlightState();

/** 以同樣的逐步函式算出整條路徑（dt 必須與固定步長相同）。 */
export function previewTrajectory(
  physics: Physics,
  cfg: Readonly<GrenadeConfig>,
  type: Readonly<GrenadeTypeDef>,
  t: Readonly<ThrowInput>,
  dt: number,
  out: TrajectoryPreview,
  sampleEvery = 5,
): TrajectoryPreview {
  const s = launch(physics, cfg, t, _preview);
  out.count = 0;
  const max = Math.ceil((type.behavior === 'bounce' ? type.fuse : cfg.maxFlight) / dt) + 2;
  for (let i = 0; i < max; i++) {
    const e = stepFlight(physics, cfg, type, s, dt);
    const done = e === 'contact' || e === 'fuse';
    if ((i % sampleEvery === sampleEvery - 1 || e === 'bounce') && !s.rest && out.count < PREVIEW_POINTS) {
      const o = out.count++ * 3;
      out.points[o] = s.position.x;
      out.points[o + 1] = s.position.y;
      out.points[o + 2] = s.position.z;
    }
    if (done) break;
  }
  out.end.x = s.position.x;
  out.end.y = s.position.y;
  out.end.z = s.position.z;
  out.normal.x = s.normal.x;
  out.normal.y = s.normal.y;
  out.normal.z = s.normal.z;
  out.time = s.age;
  out.onTarget = s.target !== null;
  s.target = null;
  return out;
}
