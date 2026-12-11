// 感知（M3-01）：視野錐 + 視線 raycast、聽覺（槍聲、爆炸半徑）、記住最後已知位置。
//
// - 視覺：玩家在視野距離內、在水平視野角與垂直視野內（或在近距離感知範圍內），且眼睛 → 玩家眼睛（或身體中心）的世界射線沒有被擋，
//   就算「看得到」。看得到時警覺值依反應時間上升：近距離 reactionTime 秒、視野邊緣 reactionTime × farReactionMult 秒到 1（確認），
//   確認後一直維持「交戰中」，直到失去視線超過 memoryTime 秒。看不到時警覺值以 decayRate 下降（確認後不下降）。
// - 聽覺：槍聲與爆炸在聽覺半徑內 → 記下聲音位置（可疑），警覺值至少 hearAwareness；已確認時直接更新最後已知位置。
// - 受到玩家傷害：立即確認並以傷害方向倒推攻擊位置。同伴警報：在分享半徑內的同伴發現玩家時也確認（最後已知位置相同）。
// - 以思考頻率（近處 30 Hz、遠處 10 Hz）更新，dt 是距離上次更新的時間；結果與更新頻率無關（只差在偵測時間點的取樣誤差）。
import { DEG2RAD } from '@/core/math';
import type { PerceptionDef } from '@/ai/EnemyDef';
import type { Vec3Like } from '@/physics/Physics';

/** 看不到時警覺值每秒下降量（未確認時）。 */
export const AWARENESS_DECAY = 0.35;
/** 聽到聲音時警覺值至少到這個值（可疑，前往查看）。 */
export const HEAR_AWARENESS = 0.6;

/**
 * 目標是否在視野錐內（不含視線檢查）。yaw：0 = 面向 -Z，正值向左。
 * 回傳 0 = 不在、1 = 在視野角內、2 = 在近距離感知範圍內。
 */
export function inViewCone(
  eye: Readonly<Vec3Like>,
  yaw: number,
  target: Readonly<Vec3Like>,
  def: Pick<PerceptionDef, 'sightRange' | 'fovDeg' | 'fovVerticalDeg' | 'closeRange'>,
): 0 | 1 | 2 {
  const dx = target.x - eye.x;
  const dy = target.y - eye.y;
  const dz = target.z - eye.z;
  const h = Math.hypot(dx, dz);
  const d = Math.hypot(h, dy);
  if (d > def.sightRange) return 0;
  if (d <= def.closeRange) return 2;
  if (h < 1e-6) return Math.abs(dy) <= def.closeRange ? 2 : 0;
  // 水平夾角：前方 (-sin yaw, -cos yaw)。
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const cos = (dx * fx + dz * fz) / h;
  if (cos < Math.cos((def.fovDeg / 2) * DEG2RAD)) return 0;
  const pitch = Math.atan2(Math.abs(dy), h);
  if (pitch > (def.fovVerticalDeg / 2) * DEG2RAD) return 0;
  return 1;
}

/** 在距離 d 看到時，確認需要的時間（s）：近距離 reactionTime，視野邊緣 reactionTime × farReactionMult，中間線性。 */
export function reactionTimeAt(d: number, def: Pick<PerceptionDef, 'sightRange' | 'closeRange' | 'reactionTime' | 'farReactionMult'>): number {
  const span = Math.max(1e-3, def.sightRange - def.closeRange);
  const t = Math.min(1, Math.max(0, (d - def.closeRange) / span));
  return def.reactionTime * (1 + (def.farReactionMult - 1) * t);
}

/** 聽覺：距離 d 的聲音在半徑 radius（已含倍率）內就聽得到。 */
export function canHear(d: number, radius: number): boolean {
  return radius > 0 && d <= radius;
}

export interface PerceptionSenses {
  /** 敵人眼睛位置與面向（yaw）。 */
  readonly eye: Readonly<Vec3Like>;
  readonly yaw: number;
  /** 玩家（null = 沒有玩家或已死亡）：眼睛與身體中心。 */
  readonly playerEye: Readonly<Vec3Like> | null;
  readonly playerCenter: Readonly<Vec3Like> | null;
  /** 視線檢查（from → to 之間沒有世界幾何時回傳 true）。 */
  lineOfSight(from: Readonly<Vec3Like>, to: Readonly<Vec3Like>): boolean;
}

const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });

export class Perception {
  /** 警覺值 0..1（1 = 確認玩家）。 */
  awareness = 0;
  /** 已確認玩家（交戰中）。 */
  detected = false;
  /** 這次更新看得到玩家。 */
  canSee = false;
  /** 看得到的是近距離感知（不受視野角限制）。 */
  closeSense = false;
  /** 最後已知位置（玩家身體中心）與距今時間（s）。 */
  readonly lastKnown = v3();
  hasLastKnown = false;
  sinceSeen = 1e6;
  /** 可疑位置（聽到的聲音或瞥見但未確認的玩家）與距今時間（s）。 */
  readonly heardPos = v3();
  hasHeard = false;
  sinceHeard = 1e6;
  /** 這次更新新確認（brain 與警報分享讀取後清掉）。 */
  justDetected = false;
  /** 到玩家的距離（最後一次看到或聽到時；m）。 */
  targetDistance = Infinity;
  /** 反應時間倍率（M3-02 難度；< 1 = 更快確認）。 */
  reactionMult = 1;

  constructor(readonly def: PerceptionDef) {}

  reset(): void {
    this.awareness = 0;
    this.detected = false;
    this.canSee = false;
    this.closeSense = false;
    this.hasLastKnown = false;
    this.sinceSeen = 1e6;
    this.hasHeard = false;
    this.sinceHeard = 1e6;
    this.justDetected = false;
    this.targetDistance = Infinity;
  }

  /** 以思考頻率更新視覺與記憶（dt = 距離上次更新的時間）。 */
  update(dt: number, s: PerceptionSenses): void {
    const def = this.def;
    this.sinceSeen += dt;
    this.sinceHeard += dt;
    this.canSee = false;
    this.closeSense = false;
    const pe = s.playerEye;
    const pc = s.playerCenter;
    if (pe && pc) {
      const cone = Math.max(inViewCone(s.eye, s.yaw, pe, def), inViewCone(s.eye, s.yaw, pc, def));
      if (cone > 0 && (s.lineOfSight(s.eye, pe) || s.lineOfSight(s.eye, pc))) {
        this.canSee = true;
        this.closeSense = cone === 2;
      }
    }
    if (this.canSee && pc) {
      const d = Math.hypot(pc.x - s.eye.x, pc.y - s.eye.y, pc.z - s.eye.z);
      this.targetDistance = d;
      if (!this.detected) {
        this.awareness = Math.min(1, this.awareness + dt / Math.max(1e-3, reactionTimeAt(d, def) * this.reactionMult));
        if (this.awareness >= 1) this.confirm(pc);
        else {
          // 瞥見但還沒確認：當成可疑位置（和聲音一樣，Brain 會轉頭、走過去查看）。
          copy(this.heardPos, pc);
          this.hasHeard = true;
          this.sinceHeard = 0;
        }
      }
      if (this.detected) {
        copy(this.lastKnown, pc);
        this.hasLastKnown = true;
        this.sinceSeen = 0;
      }
    } else if (this.detected) {
      if (this.sinceSeen > def.memoryTime) {
        // 記憶到期：回到可疑狀態（brain 前往最後已知位置搜尋）。
        this.detected = false;
        this.awareness = HEAR_AWARENESS;
      }
    } else {
      this.awareness = Math.max(0, this.awareness - AWARENESS_DECAY * dt);
    }
  }

  /** 聽到聲音（位置 p，聽覺半徑 radius 已含倍率；from 為敵人位置）。回傳是否聽到。 */
  hear(p: Readonly<Vec3Like>, radius: number, from: Readonly<Vec3Like>): boolean {
    const d = Math.hypot(p.x - from.x, p.y - from.y, p.z - from.z);
    if (!canHear(d, radius * this.def.hearingMult)) return false;
    copy(this.heardPos, p);
    this.hasHeard = true;
    this.sinceHeard = 0;
    if (this.detected) {
      // 已交戰：聽得到就知道玩家大概在哪（看不到時更新最後已知位置，但不重設記憶時間）。
      if (!this.canSee) {
        copy(this.lastKnown, p);
        this.hasLastKnown = true;
      }
    } else this.awareness = Math.max(this.awareness, HEAR_AWARENESS);
    return true;
  }

  /** 被玩家打到：立即確認，最後已知位置 = 攻擊位置。 */
  onDamaged(sourcePos: Readonly<Vec3Like>): void {
    this.confirm(sourcePos);
    this.sinceSeen = Math.min(this.sinceSeen, 0);
  }

  /** 同伴警報：確認並共用最後已知位置。 */
  shareAlert(pos: Readonly<Vec3Like>): void {
    if (this.detected) return;
    this.confirm(pos);
  }

  private confirm(p: Readonly<Vec3Like>): void {
    if (!this.detected) this.justDetected = true;
    this.detected = true;
    this.awareness = 1;
    copy(this.lastKnown, p);
    this.hasLastKnown = true;
    this.sinceSeen = 0;
  }
}

function copy(dst: Vec3Like, src: Readonly<Vec3Like>): void {
  dst.x = src.x;
  dst.y = src.y;
  dst.z = src.z;
}
