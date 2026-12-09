// 元素與狀態特效（M2-02）：燃燒、腐蝕、寒氣／凍結、電弧連鎖、跳彈、打穿護盾／裝甲。
//
// - 沿用 M1-11 的 GPU 粒子（Sparks）與光束（Tracers）：自己一組實例（不和槍械特效搶槽位），著色器程式與 WeaponFx 相同，
//   不增加執行期編譯；建構時加入場景並登記預熱（registerWarmup）。
// - 明亮場景的可讀性（M2-00）：發光部分的亮度依 calibratedGlow 定標（≥ Bloom 閾值 × 2）；每種元素都有一組深色粒子
//   （燃燒的黑煙、腐蝕的墨綠滴液、冷凍的深藍霜屑），靠形狀與暗部在白牆、天空前分辨，不只靠加亮。一般混合（不是相加）。
// - 持續效果（燃燒、腐蝕、寒氣、凍結、標記）每畫面依狀態在目標中心附近發射粒子；發射率在 STATUS_FX_CONFIG，可在面板調整。
import * as THREE from 'three';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type FrameInfo, type GameSystem } from '@/core/Game';
import { Rng } from '@/core/Rng';
import type { ElementId } from '@/combat/Damage';
import { ELEMENTS } from '@/combat/DamagePipeline';
import type { StatusEffects, TargetStatus } from '@/combat/StatusEffects';
import type { ConfigSchema } from '@/debug/DebugPanel';
import { FractionalCounter } from '@/fx/ring';
import { Sparks, type SparkSpawn } from '@/fx/Sparks';
import { Tracers, type TracerSpawn } from '@/fx/Tracers';
import type { Vec3Like } from '@/physics/Physics';
import { calibratedGlow } from '@/world/LookProfile';

export interface StatusFxConfig {
  /** 每秒粒子數（每個目標；燃燒與腐蝕再乘層數的平方根）。 */
  burnRate: number;
  smokeRate: number;
  corrodeRate: number;
  chillRate: number;
  frozenRate: number;
  /** 電擊（電弧連鎖命中後）的火花 /s。 */
  shockRate: number;
  /** 持續效果粒子的大小倍率。 */
  sizeScale: number;
  /** 電弧：鋸齒段數、橫向抖動（m）、存在時間（s）、寬度（m）。 */
  arcSegments: number;
  arcJitter: number;
  arcLife: number;
  arcWidth: number;
  /** 打穿護盾／裝甲的碎片數。 */
  breakSparks: number;
  /** 低畫質的數量倍率。 */
  lowQualityMult: number;
}

export const STATUS_FX_CONFIG: StatusFxConfig = {
  burnRate: 22,
  smokeRate: 9,
  corrodeRate: 12,
  chillRate: 8,
  frozenRate: 14,
  shockRate: 36,
  sizeScale: 1,
  arcSegments: 7,
  arcJitter: 0.35,
  arcLife: 0.22,
  arcWidth: 0.06,
  breakSparks: 26,
  lowQualityMult: 0.5,
};

export const STATUS_FX_PANEL: ConfigSchema<StatusFxConfig> = {
  burnRate: { label: '燃燒火花 /s', min: 0, max: 80, step: 1 },
  smokeRate: { label: '黑煙 /s', min: 0, max: 40, step: 1 },
  corrodeRate: { label: '腐蝕滴液 /s', min: 0, max: 60, step: 1 },
  chillRate: { label: '寒氣霜屑 /s', min: 0, max: 60, step: 1 },
  frozenRate: { label: '凍結霜屑 /s', min: 0, max: 60, step: 1 },
  shockRate: { label: '電擊火花 /s', min: 0, max: 120, step: 1 },
  sizeScale: { label: '粒子大小倍率', min: 0.2, max: 4, step: 0.05 },
  arcSegments: { label: '電弧段數', min: 2, max: 16, step: 1 },
  arcJitter: { label: '電弧抖動 m', min: 0, max: 1.5, step: 0.01 },
  arcLife: { label: '電弧時間 s', min: 0.03, max: 0.6, step: 0.01 },
  arcWidth: { label: '電弧寬度 m', min: 0.005, max: 0.15, step: 0.005 },
  breakSparks: { label: '打穿碎片數', min: 0, max: 80, step: 1 },
  lowQualityMult: { label: '低畫質倍率', min: 0, max: 1, step: 0.05 },
};

/** 各元素的特效顏色：亮部（發光，定標）與暗部（受光的深色煙、霜、滴液）。 */
export const STATUS_FX_COLORS = {
  flame: 0xff8a3a,
  smoke: 0x16120f,
  acid: 0xa6e23a,
  acidDark: 0x1f2a08,
  frost: 0x8ff0ff,
  frostDark: 0x10283a,
  arc: 0xa58bff,
  arcCore: 0xf2eaff,
  shield: 0x4fa8ff,
  armor: 0xffc63a,
  debris: 0x1a1a1a,
} as const;

/** 發光粒子的強度：亮度至少為 Bloom 閾值 × 2（再留餘量）。 */
export const STATUS_FX_INTENSITY = {
  flame: calibratedGlow(STATUS_FX_COLORS.flame, 2.4),
  acid: calibratedGlow(STATUS_FX_COLORS.acid, 2),
  frost: calibratedGlow(STATUS_FX_COLORS.frost, 2),
  arc: calibratedGlow(STATUS_FX_COLORS.arc, 3),
  arcCore: calibratedGlow(STATUS_FX_COLORS.arcCore, 2),
  shield: calibratedGlow(STATUS_FX_COLORS.shield, 3),
  armor: calibratedGlow(STATUS_FX_COLORS.armor, 2.5),
} as const;

export interface StatusFxOptions {
  scene: THREE.Object3D;
  bus: EventBus<GameEvents>;
  status: StatusEffects;
  getQuality?: () => string;
  config?: StatusFxConfig;
  sparkCapacity?: number;
  tracerCapacity?: number;
}

interface Emitter {
  burn: FractionalCounter;
  smoke: FractionalCounter;
  corrode: FractionalCounter;
  frost: FractionalCounter;
}

const _up = { x: 0, y: 1, z: 0 };
const _down = { x: 0, y: -1, z: 0 };
const _center: Vec3Like = { x: 0, y: 0, z: 0 };
const _p: Vec3Like = { x: 0, y: 0, z: 0 };
const _a: Vec3Like = { x: 0, y: 0, z: 0 };
const _b: Vec3Like = { x: 0, y: 0, z: 0 };
const _spark: SparkSpawn = { count: 0, speed: 0, size: 0.02, life: 0.4, color: 0xffffff, intensity: 1 };
const _tracer: TracerSpawn = { color: 0xffffff, intensity: 1, width: 0.03, life: 0.15, speed: 0, length: 0 };

export class StatusFx implements GameSystem {
  readonly name = 'statusFx';
  readonly order = SystemOrder.fx + 20;
  readonly root = new THREE.Group();
  readonly sparks: Sparks;
  readonly tracers: Tracers;
  readonly config: StatusFxConfig;
  readonly stats = { arcs: 0, breaks: 0, particles: 0 };
  time = 0;
  private readonly rng = new Rng('shardwake:statusFx');
  private readonly emitters = new WeakMap<object, Emitter>();
  private readonly offs: (() => void)[] = [];
  private readonly shock = new WeakMap<object, FractionalCounter>();

  constructor(private readonly options: StatusFxOptions) {
    this.config = options.config ?? STATUS_FX_CONFIG;
    const rand = (): number => this.rng.float();
    this.sparks = new Sparks(options.sparkCapacity ?? 768, rand);
    this.sparks.mesh.name = 'fx:status-sparks';
    this.tracers = new Tracers(options.tracerCapacity ?? 96);
    this.tracers.mesh.name = 'fx:status-arcs';
    this.root.name = 'fx:status';
    this.root.add(this.sparks.mesh, this.tracers.mesh);
    options.scene.add(this.root);
    const bus = options.bus;
    this.offs.push(
      bus.on('status:arc', (e) => this.spawnArc(e.from, e.to, 'arc')),
      bus.on('weapon:ricochet', (e) => this.spawnArc(e.from, e.to, null)),
      bus.on('status:applied', (e) => this.onApplied(e.type, e.point, e.stacks)),
      bus.on('target:layerBroken', (e) => this.spawnBreak(e.layer, e.point)),
      bus.on('level:unloaded', () => this.clear()),
    );
  }

  private get qualityMult(): number {
    return this.options.getQuality?.() === 'low' ? this.config.lowQualityMult : 1;
  }

  /** 電弧（或跳彈）：鋸齒狀的幾段光束 + 白色細芯，終點一小撮火花。element 為 null 時是跳彈（白色直線）。 */
  spawnArc(from: Readonly<Vec3Like>, to: Readonly<Vec3Like>, element: ElementId | null): void {
    const c = this.config;
    const isArc = element === 'arc';
    const segs = isArc ? Math.max(2, Math.floor(c.arcSegments)) : 1;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const len = Math.hypot(dx, dy, dz);
    if (!(len > 1e-3)) return;
    const jitter = isArc ? Math.min(c.arcJitter, len * 0.15) : 0;
    Object.assign(_a, from);
    for (let i = 1; i <= segs; i++) {
      const t = i / segs;
      const j = i === segs ? 0 : jitter;
      _b.x = from.x + dx * t + (this.rng.float() * 2 - 1) * j;
      _b.y = from.y + dy * t + (this.rng.float() * 2 - 1) * j;
      _b.z = from.z + dz * t + (this.rng.float() * 2 - 1) * j;
      _tracer.color = isArc ? STATUS_FX_COLORS.arc : element ? ELEMENTS[element].color : STATUS_FX_COLORS.arcCore;
      _tracer.intensity = isArc ? STATUS_FX_INTENSITY.arc : STATUS_FX_INTENSITY.arcCore;
      _tracer.width = isArc ? c.arcWidth : c.arcWidth * 0.6;
      _tracer.life = c.arcLife;
      _tracer.speed = isArc ? 0 : 160;
      _tracer.length = isArc ? 0 : 2.5;
      this.tracers.spawn(this.time, _a, _b, _tracer);
      if (isArc) {
        _tracer.color = STATUS_FX_COLORS.arcCore;
        _tracer.intensity = STATUS_FX_INTENSITY.arcCore;
        _tracer.width = c.arcWidth * 0.35;
        this.tracers.spawn(this.time, _a, _b, _tracer);
      }
      Object.assign(_a, _b);
    }
    if (isArc) {
      this.burst(to, _up, 10, 5, 0.04, 0.25, STATUS_FX_COLORS.arc, STATUS_FX_INTENSITY.arc, 0.4, 1);
      this.burst(to, _up, 4, 2, 0.072, 0.4, STATUS_FX_COLORS.debris, 1, 0.2, 1);
    }
    this.stats.arcs++;
  }

  /** 打穿護盾（藍色碎片向外飛散）或裝甲（黃色火花 + 深色碎屑）。 */
  spawnBreak(layer: 'shield' | 'armor' | 'hull', point: Readonly<Vec3Like>): void {
    const n = this.config.breakSparks;
    if (layer === 'shield') {
      this.burst(point, _up, n, 7, 0.063, 0.55, STATUS_FX_COLORS.shield, STATUS_FX_INTENSITY.shield, 1, 0.8);
      this.burst(point, _up, n * 0.4, 4, 0.09, 0.5, STATUS_FX_COLORS.frostDark, 1, 1, 1);
    } else if (layer === 'armor') {
      this.burst(point, _up, n, 6, 0.05, 0.45, STATUS_FX_COLORS.armor, STATUS_FX_INTENSITY.armor, 0.9, 1.2);
      this.burst(point, _up, n * 0.6, 4, 0.108, 0.7, STATUS_FX_COLORS.debris, 1, 0.9, 1.5);
    }
    this.stats.breaks++;
  }

  clear(): void {
    this.sparks.clear();
    this.tracers.clear();
  }

  render(_alpha: number, frame: Readonly<FrameInfo>): void {
    const dt = Math.min(0.1, Math.max(0, frame.dt));
    this.time += dt;
    if (dt > 0) this.options.status.forEachActive((st) => this.emit(st, dt));
    this.sparks.update(this.time, 1, 0.01);
    this.tracers.update(this.time);
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.root.removeFromParent();
    this.sparks.dispose();
    this.tracers.dispose();
  }

  // ── 內部 ─────────────────────────────────────────────

  private onApplied(type: string, point: Readonly<Vec3Like>, stacks: number): void {
    if (type === 'freeze') {
      this.burst(point, _up, 30, 3.5, 0.054, 0.6, STATUS_FX_COLORS.frost, STATUS_FX_INTENSITY.frost, 1, 0.4);
      this.burst(point, _up, 16, 2, 0.09, 0.8, STATUS_FX_COLORS.frostDark, 1, 1, 0.5);
    } else if (type === 'burn' && stacks === 1) {
      this.burst(point, _up, 10, 3, 0.054, 0.4, STATUS_FX_COLORS.flame, STATUS_FX_INTENSITY.flame, 0.6, -0.4);
    } else if (type === 'corrode' && stacks === 1) {
      this.burst(point, _up, 10, 2.5, 0.054, 0.5, STATUS_FX_COLORS.acid, STATUS_FX_INTENSITY.acid, 0.7, 1);
    }
  }

  private emitterOf(st: TargetStatus): Emitter {
    let e = this.emitters.get(st);
    if (!e) {
      e = { burn: new FractionalCounter(), smoke: new FractionalCounter(), corrode: new FractionalCounter(), frost: new FractionalCounter() };
      this.emitters.set(st, e);
    }
    return e;
  }

  /** 持續效果：在目標中心附近（身體範圍內）隨機發射。 */
  private emit(st: TargetStatus, dt: number): void {
    const c = this.config;
    const q = this.qualityMult;
    const e = this.emitterOf(st);
    st.target.getCenter(_center);
    const z = Math.max(0.05, c.sizeScale);
    if (st.burnCount > 0) {
      const k = Math.sqrt(st.burnCount);
      this.scatter(e.burn.scale(c.burnRate * k * dt, q), 0.42, 0.55, STATUS_FX_COLORS.flame, STATUS_FX_INTENSITY.flame, 2, 0.07 * z, 0.6, -0.5);
      this.scatter(e.smoke.scale(c.smokeRate * k * dt, q), 0.4, 0.5, STATUS_FX_COLORS.smoke, 1, 1.2, 0.16 * z, 1.4, -0.3);
    }
    if (st.corrodeCount > 0) {
      const k = Math.sqrt(st.corrodeCount);
      const n = e.corrode.scale(c.corrodeRate * k * dt, q);
      this.scatter(Math.ceil(n / 2), 0.4, 0.5, STATUS_FX_COLORS.acid, STATUS_FX_INTENSITY.acid, 0.6, 0.05 * z, 0.8, 0.9, _down);
      this.scatter(Math.floor(n / 2), 0.4, 0.5, STATUS_FX_COLORS.acidDark, 1, 0.8, 0.11 * z, 1.1, -0.15);
    }
    if (st.frozenTime > 0 || st.chill > 0) {
      const rate = st.frozenTime > 0 ? c.frozenRate : c.chillRate * st.chill;
      const n = e.frost.scale(rate * dt, q);
      this.scatter(Math.ceil(n / 2), 0.45, 0.7, STATUS_FX_COLORS.frost, STATUS_FX_INTENSITY.frost, 0.5, 0.05 * z, 0.9, 0.15);
      this.scatter(Math.floor(n / 2), 0.45, 0.7, STATUS_FX_COLORS.frostDark, 1, 0.3, 0.09 * z, 1.2, 0.25);
    }
    if (st.shockTime > 0) {
      let sc = this.shock.get(st);
      if (!sc) {
        sc = new FractionalCounter();
        this.shock.set(st, sc);
      }
      this.scatter(sc.scale(c.shockRate * dt, q), 0.4, 0.6, STATUS_FX_COLORS.arc, STATUS_FX_INTENSITY.arc, 3, 0.04 * z, 0.2, 0);
    }
  }

  /** 在中心周圍一圈的隨機位置發射 n 顆粒子（外殼半徑 rx、高度範圍 ±ry）。 */
  private scatter(
    n: number,
    rx: number,
    ry: number,
    color: number,
    intensity: number,
    speed: number,
    size: number,
    life: number,
    gravity: number,
    dir: Readonly<Vec3Like> = _up,
  ): void {
    for (let i = 0; i < n; i++) {
      const a = this.rng.float() * Math.PI * 2;
      // 在身體外側的一圈（rx 為外殼半徑）：粒子不會藏在目標身體裡被深度擋住。
      const r = rx * (0.8 + 0.2 * this.rng.float());
      _p.x = _center.x + Math.cos(a) * r;
      _p.y = _center.y + (this.rng.float() * 2 - 1) * ry;
      _p.z = _center.z + Math.sin(a) * r;
      _spark.count = 1;
      _spark.speed = speed;
      _spark.speedJitter = 0.5;
      _spark.spread = 0.35;
      _spark.size = size;
      _spark.life = life;
      _spark.color = color;
      _spark.intensity = intensity;
      _spark.gravity = gravity;
      this.stats.particles += this.sparks.spawn(this.time, _p, dir, _spark);
    }
  }

  private burst(
    point: Readonly<Vec3Like>,
    normal: Readonly<Vec3Like>,
    count: number,
    speed: number,
    size: number,
    life: number,
    color: number,
    intensity: number,
    spread: number,
    gravity: number,
  ): void {
    const n = Math.round(count * this.qualityMult);
    if (n <= 0) return;
    _spark.count = n;
    _spark.speed = speed;
    _spark.speedJitter = 0.6;
    _spark.spread = spread;
    _spark.size = size;
    _spark.life = life;
    _spark.color = color;
    _spark.intensity = intensity;
    _spark.gravity = gravity;
    this.stats.particles += this.sparks.spawn(this.time, point, normal, _spark);
  }
}
