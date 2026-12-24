// 液氮噴口（M5-04a）：固定週期「靜止 → 預警 → 噴發」。預警時地面（或噴流路徑）出現冰藍色標記，時間足夠用走的離開；噴發時只傷害玩家
// （每 tick 一次，Dash 的無敵照常生效）。每個噴口的階段只由系統時鐘與 phase 決定，不用亂數；timeScale 讓時間緩流一起減慢。
import type { DamageInfo, Damageable } from '@/combat/Damage';
import { createDamageInfo } from '@/combat/Damage';
import type { TelegraphVisuals } from '@/ai/Telegraphs';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type GameSystem } from '@/core/Game';
import type { ParamSpec } from '@/debug/DebugPanel';
import { ventDistance, type VentMarker } from '@/hazards/roomHazards';
import type { Vec3Like } from '@/physics/Physics';

export interface VentConfig {
  enabled: boolean;
  /** 一個週期的三段時間（s）。預警不得短於 VENT_MIN_WARN。 */
  idle: number;
  warn: number;
  active: number;
  /** 噴發中的傷害間隔（s）與每次傷害。 */
  tick: number;
  damage: number;
  /** 畫面與音效：只處理這個距離內的噴口（m）。 */
  range: number;
  color: number;
}

/** 最短預警（s；與 Boss 攻擊相同的標準）。 */
export const VENT_MIN_WARN = 0.6;

export const VENT_CONFIG: VentConfig = { enabled: true, idle: 3, warn: 1.1, active: 1.4, tick: 0.35, damage: 8, range: 45, color: 0x8fe4ff };

export const VENT_PANEL: Partial<Record<keyof VentConfig, ParamSpec>> = {
  enabled: { label: '啟用' },
  idle: { label: '靜止 s', min: 0.5, max: 15, step: 0.1 },
  warn: { label: '預警 s（≥ 0.6）', min: VENT_MIN_WARN, max: 5, step: 0.05 },
  active: { label: '噴發 s', min: 0.2, max: 10, step: 0.1 },
  tick: { label: '傷害間隔 s', min: 0.05, max: 2, step: 0.05 },
  damage: { label: '每次傷害', min: 0, max: 100, step: 1 },
  range: { label: '顯示距離 m', min: 10, max: 150, step: 5 },
  color: { label: '顏色', params: { view: 'color' } },
};

export type VentStage = 'idle' | 'warn' | 'active';

export interface VentState {
  stage: VentStage;
  /** 這一段的進度 0–1。 */
  progress: number;
}

/** 噴口在時鐘 clock（s）的階段（純函式）。 */
export function ventState(clock: number, phase: number, cfg: Readonly<VentConfig>, out: VentState = { stage: 'idle', progress: 0 }): VentState {
  const warn = Math.max(VENT_MIN_WARN, cfg.warn);
  const cycle = cfg.idle + warn + cfg.active;
  let t = (clock + phase * cycle) % cycle;
  if (t < 0) t += cycle;
  if (t < cfg.idle) {
    out.stage = 'idle';
    out.progress = t / Math.max(1e-6, cfg.idle);
  } else if (t < cfg.idle + warn) {
    out.stage = 'warn';
    out.progress = (t - cfg.idle) / warn;
  } else {
    out.stage = 'active';
    out.progress = (t - cfg.idle - warn) / Math.max(1e-6, cfg.active);
  }
  return out;
}

export interface VentPlayer {
  readonly feet: Readonly<Vec3Like>;
  readonly radius: number;
  readonly height: number;
  readonly target: Damageable | null;
}

/** 玩家膠囊（腳底 feet、半徑、身高）碰到噴流。 */
export function ventHits(v: Readonly<VentMarker>, p: Pick<VentPlayer, 'feet' | 'radius' | 'height'>): boolean {
  const lo = p.radius;
  const hi = Math.max(lo, p.height - p.radius);
  const n = 4;
  for (let i = 0; i <= n; i++) {
    if (ventDistance(v, p.feet.x, p.feet.y + lo + ((hi - lo) * i) / n, p.feet.z) <= v.radius + p.radius) return true;
  }
  return false;
}

interface VentRuntime {
  readonly marker: VentMarker;
  readonly state: VentState;
  tickTimer: number;
}

export interface VentSystemOptions {
  bus?: EventBus<GameEvents>;
  getPlayer: () => VentPlayer | null;
  /** 預警、噴發開始（附近的噴口）：音效。 */
  onStage?: (stage: 'warn' | 'active', at: Readonly<Vec3Like>) => void;
  config?: VentConfig;
}

export class VentSystem implements GameSystem {
  readonly name = 'vents';
  readonly order = SystemOrder.ai + 6;
  readonly config: VentConfig;
  /** 世界時間倍率（M5-02 時間緩流）。 */
  timeScale = 1;
  clock = 0;
  /** 換關卡時加一（外觀據此重建）。 */
  version = 0;
  readonly stats = { hits: 0 };
  private vents: VentRuntime[] = [];
  private readonly info: DamageInfo = createDamageInfo();
  private readonly a: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly b: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly feet: Vec3Like = { x: 0, y: 0, z: 0 };

  constructor(private readonly o: VentSystemOptions) {
    this.config = o.config ?? VENT_CONFIG;
  }

  get count(): number {
    return this.vents.length;
  }

  /** 換關卡：換掉全部噴口，時鐘歸零（同一張地圖每次都從同一個相位開始）。 */
  setVents(list: readonly VentMarker[]): void {
    this.clock = 0;
    this.version++;
    this.vents = list.map((marker) => ({ marker, state: ventState(0, marker.phase, this.config), tickTimer: 0 }));
  }

  states(): readonly { marker: VentMarker; state: Readonly<VentState> }[] {
    return this.vents;
  }

  fixedUpdate(realDt: number): void {
    if (this.vents.length === 0 || !this.config.enabled) return;
    const dt = realDt * this.timeScale;
    if (!(dt > 0)) return;
    this.clock += dt;
    const p = this.o.getPlayer();
    if (p) {
      this.feet.x = p.feet.x;
      this.feet.y = p.feet.y;
      this.feet.z = p.feet.z;
    }
    for (const v of this.vents) {
      const was = v.state.stage;
      ventState(this.clock, v.marker.phase, this.config, v.state);
      const now = v.state.stage;
      if (now !== was) {
        v.tickTimer = 0;
        if (now !== 'idle' && p && this.near(v.marker)) this.o.onStage?.(now, this.mouth(v.marker, this.a));
      }
      if (now !== 'active' || !p) continue;
      v.tickTimer -= dt;
      if (v.tickTimer > 0 || !p.target?.alive || !ventHits(v.marker, p)) continue;
      v.tickTimer = this.config.tick;
      this.hit(v.marker, p);
    }
  }

  /** 在顯示距離內（從玩家算）。 */
  near(v: VentMarker): boolean {
    return Math.hypot(v.pos[0] - this.feet.x, v.pos[1] - this.feet.y, v.pos[2] - this.feet.z) <= this.config.range;
  }

  private mouth(v: VentMarker, out: Vec3Like): Vec3Like {
    out.x = v.pos[0];
    out.y = v.pos[1];
    out.z = v.pos[2];
    return out;
  }

  private hit(v: VentMarker, p: VentPlayer): void {
    const target = p.target;
    if (!target || !(this.config.damage > 0)) return;
    const i = this.info;
    i.amount = this.config.damage;
    i.isCrit = false;
    i.point.x = p.feet.x;
    i.point.y = p.feet.y + p.height * 0.5;
    i.point.z = p.feet.z;
    i.dir.x = v.dir[0];
    i.dir.y = v.dir[1];
    i.dir.z = v.dir[2];
    i.normal.x = -v.dir[0];
    i.normal.y = -v.dir[1];
    i.normal.z = -v.dir[2];
    i.source = 'vent';
    i.weaponId = 'hazard:vent';
    i.isKill = false;
    i.target = target;
    i.zone = 'body';
    i.kind = 'splash';
    i.shotId = 0;
    i.distance = 1;
    i.element = 'cryo';
    i.layer = null;
    const out = target.applyDamage(i);
    i.isKill = out.killed;
    if (out.dealt > 0) this.stats.hits++;
    this.o.bus?.emit('combat:damage', i);
  }

  /** 畫預警與噴流（EnemyManager.telegraphHooks；共用敵人預警的 InstancedMesh）。 */
  telegraph(tg: Pick<TelegraphVisuals, 'ground' | 'laser' | 'charge'>, time: number): void {
    if (!this.config.enabled) return;
    const color = this.config.color;
    for (const v of this.vents) {
      const s = v.state;
      if (s.stage === 'idle' || !this.near(v.marker)) continue;
      const m = v.marker;
      const a = this.mouth(m, this.a);
      const b = this.b;
      b.x = a.x + m.dir[0] * m.length;
      b.y = a.y + m.dir[1] * m.length;
      b.z = a.z + m.dir[2] * m.length;
      if (s.stage === 'warn') {
        // 往上的噴口：地面圈；水平的噴口：噴嘴蓄力光 + 路徑線。
        if (m.dir[1] > 0.5) tg.ground(a, m.radius, s.progress, color, time);
        else tg.laser(a, b, s.progress, false, color, time, 1);
        tg.charge(a, s.progress, color, time, 1);
      } else {
        // 噴流本體是特效工具箱的錐形冰霧（VentVisuals）；這裡只留一條貫穿全長的亮芯，低畫質或特效滿載時也看得到範圍。
        tg.laser(a, b, 1, true, color, time, 0.6);
        if (m.dir[1] > 0.5) tg.ground(a, m.radius, 1, color, time);
      }
    }
  }
}