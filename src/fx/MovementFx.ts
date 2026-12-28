// 移動技的特效（M7-18）：把玩家的移動事件與狀態換成配方（recipes/movement.ts）。
//
// - 只讀玩家的狀態與事件，不影響模擬；沒有自己的亂數。每畫面不配置記憶體。
// - 全部放在腳下與身後：畫面中央 20° 不能有東西（artifacts/m7-18/center.mjs 量測）。
// - 不要求光源；沒有配方以外的繪製（重落地的裂紋用 WeaponFx 的貼花池）。
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type FrameInfo, type GameSystem } from '@/core/Game';
import type { ConfigSchema } from '@/debug/DebugPanel';
import { DECAL_STYLE } from '@/fx/impactLooks';
import type { VfxPlayOptions, VfxSystem } from '@/fx/vfx/VfxSystem';
import type { WeaponFx } from '@/fx/WeaponFx';
import type { Vec3Like } from '@/physics/Physics';
import type { PlayerController } from '@/player/PlayerController';

export interface MovementFxConfig {
  /** 衝刺時切開地塵：間距（m）、往前多遠、離中線多遠。 */
  wakeStep: number;
  wakeAhead: number;
  wakeSide: number;
  /** 噴射：兩股噴流的間隔（s）、離中線（m）、燃料低於多少比例開始斷續。 */
  jetInterval: number;
  jetSide: number;
  jetLow: number;
  /** 噴流離地多少公尺內會吹起塵。 */
  jetDustHeight: number;
  /** 跑牆：每幾公尺一格、剩餘時間最少時的亮度。 */
  wallStep: number;
  wallMin: number;
  /** 往前多少秒的路程（第一人稱看得到腳前的那一格）。 */
  wallLead: number;
  /** 滑鏟：每幾公尺一次、長度（m）= 基本 + 速度 × 倍率。 */
  slideStep: number;
  slideBase: number;
  slideBySpeed: number;
  /** 落地速度（m/s）：從多少開始、到多少是最重；環的半徑（m）與裂紋的直徑（m）。 */
  landFrom: number;
  landFull: number;
  landMin: number;
  landMax: number;
  landCrack: number;
  /** 連段：兩招之間最多幾秒、環的大小（m）與每層加多少。 */
  comboGap: number;
  comboScale: number;
  comboStep: number;
  /** 可抓鉤提示：大小（每公尺距離）與最短間隔（s）。 */
  aimScale: number;
  aimGap: number;
}

export const MOVEMENT_FX_CONFIG: MovementFxConfig = {
  wakeStep: 1.1,
  wakeAhead: 3.2,
  wakeSide: 1.25,
  jetInterval: 0.05,
  jetSide: 0.17,
  jetLow: 0.3,
  jetDustHeight: 3.5,
  wallStep: 0.75,
  wallMin: 0.18,
  wallLead: 0.24,
  slideStep: 0.55,
  slideBase: 0.35,
  slideBySpeed: 0.055,
  landFrom: 9,
  landFull: 24,
  landMin: 1.1,
  landMax: 3,
  landCrack: 1.5,
  comboGap: 1.4,
  comboScale: 0.8,
  comboStep: 0.42,
  aimScale: 0.022,
  aimGap: 0.7,
};

export const MOVEMENT_FX_PANEL: ConfigSchema<MovementFxConfig> = {
  wakeStep: { label: '衝刺地塵間距 m', min: 0.3, max: 5, step: 0.05 },
  wakeAhead: { label: '衝刺地塵往前 m', min: 0, max: 8, step: 0.1 },
  wakeSide: { label: '衝刺地塵往旁 m', min: 0.2, max: 4, step: 0.05 },
  jetInterval: { label: '噴流間隔 s', min: 0.02, max: 0.3, step: 0.005 },
  jetSide: { label: '噴流離中線 m', min: 0, max: 0.6, step: 0.01 },
  jetLow: { label: '噴流斷續的燃料比例', min: 0, max: 1, step: 0.05 },
  jetDustHeight: { label: '噴流吹塵的高度 m', min: 0, max: 10, step: 0.1 },
  wallStep: { label: '跑牆晶紋間距 m', min: 0.3, max: 3, step: 0.05 },
  wallMin: { label: '跑牆晶紋最暗', min: 0, max: 1, step: 0.01 },
  wallLead: { label: '跑牆晶紋提前 s', min: 0, max: 0.6, step: 0.01 },
  slideStep: { label: '滑鏟間距 m', min: 0.2, max: 3, step: 0.05 },
  slideBase: { label: '滑鏟尾巴 m', min: 0, max: 3, step: 0.05 },
  slideBySpeed: { label: '滑鏟尾巴 × 速度', min: 0, max: 0.3, step: 0.005 },
  landFrom: { label: '重落地起點 m/s', min: 0, max: 30, step: 0.5 },
  landFull: { label: '重落地滿值 m/s', min: 1, max: 60, step: 0.5 },
  landMin: { label: '落地環最小 m', min: 0.2, max: 5, step: 0.1 },
  landMax: { label: '落地環最大 m', min: 0.5, max: 8, step: 0.1 },
  landCrack: { label: '落地裂紋直徑 m', min: 0, max: 5, step: 0.1 },
  comboGap: { label: '連段間隔 s', min: 0.2, max: 5, step: 0.05 },
  comboScale: { label: '連段環 m', min: 0.2, max: 4, step: 0.05 },
  comboStep: { label: '連段每層加 m', min: 0, max: 2, step: 0.02 },
  aimScale: { label: '抓鉤提示大小 × 距離', min: 0.005, max: 0.1, step: 0.001 },
  aimGap: { label: '抓鉤提示間隔 s', min: 0, max: 5, step: 0.05 },
};

/** 算進連段的移動技。 */
export type MoveKind = 'dash' | 'doubleJump' | 'jet' | 'wallRun' | 'wallJump' | 'slide' | 'grapple' | 'mantle';
export const COMBO_MAX = 3;

/** 完美連段（純邏輯）：接連使用不同的移動技，第三招開始腳下多一層環，最多三層。 */
export class ComboCounter {
  private last: MoveKind | null = null;
  private at = -Infinity;
  private chain = 0;

  /** 用了一招；回傳這一下要幾層環（0 = 還沒成立）。 */
  use(kind: MoveKind, time: number, gap: number): number {
    // 同一招重複不算新的一招，但也不打斷。
    if (time - this.at > gap) this.chain = 0;
    else if (kind === this.last) {
      this.at = time;
      return 0;
    }
    this.chain++;
    this.last = kind;
    this.at = time;
    return Math.max(0, Math.min(COMBO_MAX, this.chain - 2));
  }

  /** 還在做同一招（跑牆、滑鏟、噴射、抓鉤中）：時間從結束時起算。 */
  hold(time: number): void {
    if (this.chain > 0) this.at = time;
  }

  reset(): void {
    this.last = null;
    this.at = -Infinity;
    this.chain = 0;
  }
}

export interface MovementFxOptions {
  bus: EventBus<GameEvents>;
  vfx: Pick<VfxSystem, 'play'>;
  player: PlayerController;
  /** 抓鉤提示的位置：從鏡頭往前。 */
  getCamera: () => { position: Readonly<Vec3Like>; forward: (out: Vec3Like) => void };
  decals: Pick<WeaponFx, 'spawnDecal'>;
  /** 腳底往下多少公尺有地面（最多查 max；沒有 = Infinity）。省略 = 用角色控制器的探測（只有貼地時有值）。 */
  groundBelow?: (feet: Readonly<Vec3Like>, max: number) => number;
  config?: MovementFxConfig;
}

const UP = { x: 0, y: 1, z: 0 };
const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / Math.max(1e-6, b - a)));
  return t * t * (3 - 2 * t);
};

export class MovementFx implements GameSystem {
  readonly name = 'movementFx';
  /** 在特效系統（fx + 15）之前。 */
  readonly order = SystemOrder.fx + 13;
  readonly config: MovementFxConfig;
  readonly combo = new ComboCounter();
  readonly stats = { played: 0, combos: 0 };
  time = 0;
  /** 腳底（畫面插值後），也是跟隨用的目標。 */
  private readonly feet = { position: { x: 0, y: 0, z: 0 }, alive: true };
  private readonly prev = { x: 0, y: 0, z: 0 };
  private readonly q: { pos: Vec3Like; normal: Vec3Like; scale: number; gain: number } = { pos: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, scale: 1, gain: 1 };
  private readonly guard = { target: this.feet, scale: 1, duration: 0.1 };
  private readonly dir = { x: 0, y: 0, z: 0 };
  private readonly offs: (() => void)[];
  private walked = 0;
  private side = 1;
  private jet = false;
  private jetAt = 0;
  private jetDustAt = 0;
  private aimAt = -Infinity;
  private mode = '';

  constructor(private readonly o: MovementFxOptions) {
    this.config = o.config ?? MOVEMENT_FX_CONFIG;
    const bus = o.bus;
    this.offs = [
      bus.on('player:dash', (e) => this.onDash(e.dir)),
      bus.on('player:doubleJump', () => {
        this.track();
        this.at(0, 0.02, 0, UP, 1);
        this.play('move.doubleJump');
        this.move('doubleJump');
      }),
      bus.on('player:jetStart', () => {
        this.jet = true;
        this.jetAt = this.jetDustAt = this.time;
        this.move('jet');
      }),
      bus.on('player:jetStop', () => (this.jet = false)),
      bus.on('player:wallRunStart', () => this.move('wallRun')),
      bus.on('player:wallJump', (e) => {
        this.track();
        this.at(-e.normal.x * o.player.config.radius, 0.3, -e.normal.z * o.player.config.radius, e.normal, 1.5);
        this.play('move.wallStep');
        this.move('wallJump');
      }),
      bus.on('player:slideStart', () => this.move('slide')),
      bus.on('player:mantle', (e) => this.onMantle(e.height)),
      bus.on('player:land', (e) => this.onLand(e.impactSpeed)),
      bus.on('player:grappleAttach', (e) => {
        const q = this.q;
        set(q.pos, e.point.x, e.point.y, e.point.z);
        set(q.normal, e.normal.x, e.normal.y, e.normal.z);
        // 遠處放大一點，40 m 外也看得到勾住了。
        q.scale = 0.36 + e.distance * 0.011;
        this.play('move.grapple');
        this.move('grapple');
      }),
      bus.on('player:grappleAim', (e) => e.available && this.onAim(e.distance)),
      bus.on('player:respawn', () => this.clear()),
      bus.on('level:unloaded', () => this.clear()),
    ];
  }

  private play(id: string): void {
    this.o.vfx.play(id, this.q as VfxPlayOptions);
    this.q.gain = 1;
    this.stats.played++;
  }

  /** 播放位置 = 腳底 + 位移。 */
  private at(x: number, y: number, z: number, n: Readonly<Vec3Like>, scale: number): void {
    const f = this.feet.position;
    set(this.q.pos, f.x + x, f.y + y, f.z + z);
    set(this.q.normal, n.x, n.y, n.z);
    this.q.scale = scale;
  }

  /** 事件在固定步裡發出：腳底用目前的位置。 */
  private track(): void {
    const p = this.o.player.position;
    set(this.feet.position, p.x, p.y, p.z);
  }

  private move(kind: MoveKind): void {
    const layers = this.combo.use(kind, this.time, this.config.comboGap);
    if (layers === 0) return;
    this.track();
    this.stats.combos++;
    for (let i = 0; i < layers; i++) {
      this.at(0, 0.06 + i * 0.05, 0, UP, this.config.comboScale + i * this.config.comboStep);
      this.play('move.combo');
    }
  }

  private onDash(d: Readonly<Vec3Like>): void {
    this.track();
    this.at(0, 0.04, 0, UP, 1);
    // 往後衝刺時起點會留在視野裡：淡很多，不佔畫面中央。
    const f = this.o.player.forward;
    const back = Math.max(0, -(d.x * f.x + d.z * f.z));
    this.q.gain = 1 - 0.75 * Math.min(1, back * 1.4);
    this.play('move.dash');
    const invuln = this.o.player.config.dashInvulnTime;
    if (invuln > 0) {
      this.guard.duration = invuln;
      this.o.vfx.play('move.guard', this.guard);
      this.stats.played++;
    }
    set(this.dir, d.x, d.y, d.z);
    this.walked = this.config.wakeStep;
    this.move('dash');
  }

  private onMantle(height: number): void {
    this.track();
    const p = this.o.player;
    const r = p.config.radius;
    const f = p.forward;
    set(this.q.normal, -f.x * 0.6, 0.8, -f.z * 0.6);
    // 左右手各一處，離畫面中央夠遠。
    for (let s = -1; s <= 1; s += 2) {
      const e = this.feet.position;
      set(this.q.pos, e.x + f.x * (r + 0.06) - f.z * s * 0.45, e.y + height + 0.03, e.z + f.z * (r + 0.06) + f.x * s * 0.45);
      this.q.scale = 0.24;
      this.play('move.mantle');
    }
    this.move('mantle');
  }

  private onLand(speed: number): void {
    const c = this.config;
    if (speed < c.landFrom) return;
    this.track();
    const k = smooth(c.landFrom, c.landFull, speed);
    this.at(0, 0.03, 0, this.o.player.groundNormal, c.landMin + (c.landMax - c.landMin) * k);
    this.q.gain = 0.55 + 0.45 * k;
    this.play('move.land');
    if (c.landCrack > 0) this.o.decals.spawnDecal(this.feet.position, this.o.player.groundNormal, c.landCrack * (0.55 + 0.65 * k), 1, DECAL_STYLE.landing);
  }

  private onAim(distance: number): void {
    const c = this.config;
    if (this.time - this.aimAt < c.aimGap || !this.o.player.enabled) return;
    this.aimAt = this.time;
    const cam = this.o.getCamera();
    cam.forward(this.dir2);
    const d = Math.max(1, distance - 0.15);
    set(this.q.pos, cam.position.x + this.dir2.x * d, cam.position.y + this.dir2.y * d, cam.position.z + this.dir2.z * d);
    set(this.q.normal, 0, 1, 0);
    this.q.scale = Math.max(0.12, distance * c.aimScale);
    this.play('move.aim');
  }
  private readonly dir2 = { x: 0, y: 0, z: 0 };

  render(alpha: number, frame: Readonly<FrameInfo>): void {
    this.time += frame.dt;
    const p = this.o.player;
    const f = this.feet.position;
    const s = p.state;
    const a = s.previousPosition;
    const b = p.position;
    set(f, a.x + (b.x - a.x) * alpha, a.y + (b.y - a.y) * alpha, a.z + (b.z - a.z) * alpha);
    const step = Math.hypot(f.x - this.prev.x, f.z - this.prev.z);
    set(this.prev, f.x, f.y, f.z);
    if (!p.enabled || frame.dt <= 0 || step > 4) return;
    const state = s.state;
    if (state !== this.mode) {
      this.mode = state;
      if (state === 'wallRun' || state === 'slide') this.walked = Infinity;
    }
    this.walked += step;
    if (state === 'wallRun' || state === 'slide' || state === 'grapple' || this.jet) this.combo.hold(this.time);
    if (state === 'dash') this.wake();
    else if (state === 'wallRun') this.wall();
    else if (state === 'slide') this.slide(s.speed);
    if (this.jet) this.jets();
  }

  /** 衝刺：兩旁的地塵被切開（在前面一點的兩側，視線下緣看得到）。 */
  private wake(): void {
    const c = this.config;
    if (this.walked < c.wakeStep) return;
    this.walked = 0;
    const below = this.below(1.6);
    if (below > 1.6) return;
    const d = this.dir;
    for (let s = -1; s <= 1; s += 2) {
      set(this.q.normal, -d.z * s, 0.35, d.x * s);
      const f = this.feet.position;
      set(this.q.pos, f.x + d.x * c.wakeAhead - d.z * s * c.wakeSide, f.y - below + 0.05, f.z + d.z * c.wakeAhead + d.x * s * c.wakeSide);
      this.q.scale = 1;
      this.play('move.wake');
    }
  }

  private wall(): void {
    const c = this.config;
    if (this.walked < c.wallStep) return;
    this.walked = 0;
    const p = this.o.player;
    const n = p.wallNormal;
    const max = Math.max(0.1, p.abilities.stat('wallRunMaxTime'));
    this.side = -this.side;
    const v = p.velocity;
    this.at(v.x * c.wallLead - n.x * p.config.radius, 0.28 + this.side * 0.12, v.z * c.wallLead - n.z * p.config.radius, n, 1);
    this.q.gain = c.wallMin + (1 - c.wallMin) * Math.max(0, 1 - p.wallRunTime / max);
    this.play('move.wallStep');
  }

  private slide(speed: number): void {
    const c = this.config;
    if (this.walked < c.slideStep) return;
    this.walked = 0;
    const p = this.o.player;
    const v = p.velocity;
    const l = Math.hypot(v.x, v.z);
    if (l < 0.5) return;
    const bx = -v.x / l;
    const bz = -v.z / l;
    this.side = -this.side;
    const f = this.feet.position;
    // 兩腳輪流：從腳前往兩旁與後面甩出去，第一人稱在視線下緣看得到，中央保持乾淨。
    const sx = -bz * this.side;
    const sz = bx * this.side;
    set(this.q.normal, bx * 0.75 + sx * 0.65, 0.3, bz * 0.75 + sz * 0.65);
    set(this.q.pos, f.x + sx * 0.75 - bx * 2.1, f.y + 0.05, f.z + sz * 0.75 - bz * 2.1);
    this.q.scale = c.slideBase + speed * c.slideBySpeed;
    if (!p.ice) return this.play('move.slide');
    this.play('move.slideIce');
    this.at(sx * 0.2, 0.02, sz * 0.2, UP, 0.22);
    this.play('move.scrape');
  }

  private jets(): void {
    const c = this.config;
    const p = this.o.player;
    if (this.time < this.jetAt) return;
    const fuel = p.abilities.jet.fraction;
    // 燃料不足：越少，兩次之間隔越久（固定的拍子，不用亂數）。
    const low = fuel < c.jetLow ? 1 + (1 - fuel / Math.max(0.01, c.jetLow)) * 3 : 1;
    this.jetAt = this.time + c.jetInterval * low;
    const fw = p.forward;
    const v = p.velocity;
    for (let s = -1; s <= 1; s += 2) {
      const n = this.q.normal;
      set(n, -v.x * 0.02 - fw.x * 0.18, -1, -v.z * 0.02 - fw.z * 0.18);
      const f = this.feet.position;
      set(this.q.pos, f.x - fw.z * s * c.jetSide - fw.x * 0.12, f.y + 0.12, f.z + fw.x * s * c.jetSide - fw.z * 0.12);
      this.q.scale = 1;
      this.play('move.jet');
    }
    if (this.time < this.jetDustAt) return;
    this.jetDustAt = this.time + 0.16;
    const below = this.below(c.jetDustHeight);
    if (below >= c.jetDustHeight) return;
    this.at(0, -below + 0.04, 0, UP, 1.7);
    this.q.gain = 1 - 0.7 * (below / c.jetDustHeight);
    this.play('move.jetDust');
  }

  private below(max: number): number {
    const p = this.o.player;
    if (p.grounded) return 0;
    return Math.max(0, this.o.groundBelow?.(this.feet.position, max) ?? p.groundDistance);
  }

  clear(): void {
    this.jet = false;
    this.mode = '';
    this.combo.reset();
  }

  dispose(): void {
    for (const off of this.offs) off();
  }
}

function set(o: Vec3Like, x: number, y: number, z: number): Vec3Like {
  o.x = x;
  o.y = y;
  o.z = z;
  return o;
}
