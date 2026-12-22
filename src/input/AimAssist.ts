// 瞄準輔助（M5-07，只在使用手把時由 GamepadInput 呼叫；鍵鼠的視角完全不經過這裡）：
//   減速  準星靠近目標時降低轉動速度，越近越慢。
//   吸附  玩家正在推搖桿（視角或移動）時，視角以有上限的角速度朝目標靠近；進到目標身上就停，沒有推搖桿時完全不動——不會鎖定。
// 目標必須在射程與錐形內、而且從眼睛看得到（視線被世界幾何擋住就不作用，不穿牆）。
// 目標清單以固定時間間隔更新；減速與吸附以 1/240 秒的小步積分，30 FPS 與 144 FPS 的結果相同。
import type { ConfigSchema } from '@/debug/DebugPanel';
import { wrapAngle, type ViewAngles } from '@/input/Mouse';
import type { Vec3Like } from '@/physics/Physics';

export interface AimAssistConfig {
  /** 作用距離（m）。 */
  range: number;
  /** 目標的有效半徑（m）：角半徑 = atan(半徑 / 距離)。 */
  targetRadius: number;
  /** 作用範圍 = 目標角半徑 × zoneScale + zoneDeg（度；開鏡時 zoneDeg 跟著縮小）。 */
  zoneScale: number;
  zoneDeg: number;
  /** 強度 1 時，準星在目標上的減速比例。 */
  slowdown: number;
  /** 強度 1 時的吸附角速度（度/s）；進到目標角半徑 × settle 以內停止。 */
  pullSpeed: number;
  settle: number;
  /** 搖桿推動超過這個幅度才吸附。 */
  minInput: number;
  /** 目標清單更新間隔（s）。 */
  refresh: number;
}

export const AIM_ASSIST_CONFIG: AimAssistConfig = {
  range: 55,
  targetRadius: 0.55,
  zoneScale: 1.6,
  zoneDeg: 2.2,
  slowdown: 0.6,
  pullSpeed: 26,
  settle: 0.55,
  minInput: 0.08,
  refresh: 0.05,
};

export const AIM_ASSIST_PANEL: ConfigSchema<AimAssistConfig> = {
  range: { label: '距離 m', min: 0, max: 200, step: 1 },
  targetRadius: { label: '目標半徑 m', min: 0.1, max: 2, step: 0.05 },
  zoneScale: { label: '範圍 × 角半徑', min: 1, max: 5, step: 0.1 },
  zoneDeg: { label: '範圍加值 °', min: 0, max: 15, step: 0.1 },
  slowdown: { label: '減速比例', min: 0, max: 0.95, step: 0.01 },
  pullSpeed: { label: '吸附速度 °/s', min: 0, max: 120, step: 1 },
  settle: { label: '停止範圍', min: 0, max: 1, step: 0.05 },
  minInput: { label: '吸附最小推動', min: 0, max: 0.5, step: 0.01 },
};

export interface AssistTarget {
  readonly alive: boolean;
  getCenter(out: Vec3Like): Vec3Like;
}

export interface AimAssistOptions {
  view: ViewAngles;
  /** 強度 0–1（關閉時 0）。 */
  getStrength: () => number;
  /** 眼睛位置；不能瞄準時（死亡、飛行除錯）回傳 null。 */
  getEye: (out: Vec3Like) => Vec3Like | null;
  /** eye 周圍 range 內存活的目標（不檢查視線）。 */
  findTargets: (eye: Readonly<Vec3Like>, range: number, out: AssistTarget[]) => number;
  /** eye 到 point 沒有被世界幾何擋住。 */
  isVisible: (eye: Readonly<Vec3Like>, point: Readonly<Vec3Like>, distance: number) => boolean;
  /** 開鏡縮放（MouseLook.scale，1 = 腰射）。 */
  getZoom?: () => number;
  config?: AimAssistConfig;
}

const RAD = Math.PI / 180;
const STEP = 1 / 240;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / Math.max(1e-6, b - a)));
  return t * t * (3 - 2 * t);
};

export class AimAssist {
  readonly config: AimAssistConfig;
  target: AssistTarget | null = null;
  private readonly found: AssistTarget[] = [];
  private readonly eye: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly c: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly out = { yaw: 0, pitch: 0 };
  private readonly dir = { yaw: 0, pitch: 0, radius: 0 };
  private wait = 0;

  constructor(private readonly o: AimAssistOptions) {
    this.config = o.config ?? AIM_ASSIST_CONFIG;
  }

  reset(): void {
    this.target = null;
    this.wait = 0;
  }

  /** 這段時間 dt 的轉動量（弧度）：輸入為角速度（弧度/s），input 為搖桿推動幅度 0–1。 */
  integrate(yawRate: number, pitchRate: number, dt: number, input: number): Readonly<{ yaw: number; pitch: number }> {
    const out = this.out;
    out.yaw = yawRate * dt;
    out.pitch = pitchRate * dt;
    const strength = Math.min(1, Math.max(0, this.o.getStrength()));
    if (!(strength > 0) || !(input > 0) || !(dt > 0)) {
      this.wait = 0;
      return out;
    }
    if (!this.o.getEye(this.eye)) {
      this.reset();
      return out;
    }
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = this.config.refresh;
      this.pick();
    }
    const t = this.target;
    if (!t || !t.alive || !this.direction(t)) return out;

    const cfg = this.config;
    const zoom = Math.min(1, Math.max(0.05, this.o.getZoom?.() ?? 1));
    const rho = this.dir.radius;
    const zone = rho * cfg.zoneScale + cfg.zoneDeg * RAD * zoom;
    const cosP = Math.max(0.2, Math.cos(this.o.view.viewPitch));
    let ey = wrapAngle(this.dir.yaw - this.o.view.viewYaw) * cosP;
    let ep = this.dir.pitch - this.o.view.viewPitch;
    const pull = input > cfg.minInput ? cfg.pullSpeed * RAD * strength * zoom * Math.min(1, input) : 0;
    const n = Math.max(1, Math.ceil(dt / STEP - 1e-9));
    const h = dt / n;
    let yaw = 0;
    let pitch = 0;
    for (let i = 0; i < n; i++) {
      const e = Math.hypot(ey, ep);
      const near = 1 - smooth(rho * 0.5, zone, e);
      const k = 1 - strength * cfg.slowdown * near;
      let dy = yawRate * k * h;
      let dp = pitchRate * k * h;
      const gap = e - rho * cfg.settle;
      if (pull > 0 && near > 0 && gap > 0) {
        const m = Math.min(gap, pull * near * h) / e;
        dy += (ey * m) / cosP;
        dp += ep * m;
      }
      yaw += dy;
      pitch += dp;
      ey -= dy * cosP;
      ep -= dp;
    }
    out.yaw = yaw;
    out.pitch = pitch;
    return out;
  }

  /** 目標的方向與角半徑；距離太近或太遠時回傳 false。 */
  private direction(t: AssistTarget): boolean {
    const c = t.getCenter(this.c);
    const dx = c.x - this.eye.x;
    const dy = c.y - this.eye.y;
    const dz = c.z - this.eye.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < 0.5 || d > this.config.range) return false;
    this.dir.yaw = Math.atan2(-dx, -dz);
    this.dir.pitch = Math.asin(Math.min(1, Math.max(-1, dy / d)));
    this.dir.radius = Math.atan(this.config.targetRadius / d);
    return true;
  }

  /** 挑準星相對偏離最小、看得到的目標。 */
  private pick(): void {
    this.target = null;
    const list = this.found;
    this.o.findTargets(this.eye, this.config.range, list);
    const cosP = Math.max(0.2, Math.cos(this.o.view.viewPitch));
    const zoom = Math.min(1, Math.max(0.05, this.o.getZoom?.() ?? 1));
    const scored: { t: AssistTarget; s: number }[] = [];
    for (const t of list) {
      if (!t.alive || !this.direction(t)) continue;
      const e = Math.hypot(wrapAngle(this.dir.yaw - this.o.view.viewYaw) * cosP, this.dir.pitch - this.o.view.viewPitch);
      // 比作用範圍寬一點：更新間隔內轉進範圍的目標也算。
      const zone = this.dir.radius * this.config.zoneScale + this.config.zoneDeg * RAD * zoom + 6 * RAD;
      if (e < zone) scored.push({ t, s: e / zone });
    }
    list.length = 0;
    scored.sort((a, b) => a.s - b.s);
    for (const { t } of scored.slice(0, 3)) {
      const c = t.getCenter(this.c);
      const d = Math.hypot(c.x - this.eye.x, c.y - this.eye.y, c.z - this.eye.z);
      if (this.o.isVisible(this.eye, c, d)) {
        this.target = t;
        return;
      }
    }
  }
}
