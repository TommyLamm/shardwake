// 熔爐工區機關的規則（M5-04b）：
//   熔融地面  站在上面（貼地且腳底在表面高度）持續受傷；空中、跑牆、抓鉤都安全。
//   輸送帶    站上去時位移加上固定的水平速度（PlayerController.beltQuery）；不改玩家的速度，離地後沒有帶速慣性。
//   液壓機    固定週期「抬起 → 預警 → 壓下 → 停住 → 上升」。壓板是會移動的碰撞體，但永遠停在底下玩家的頭頂之上（只造成一次傷害），
//             膠囊不會與壓板重疊，所以不會把人擠進牆或地板，隨時走得出去。
// 階段只由系統時鐘與 phase 決定，不用亂數；timeScale 讓時間緩流一起減慢。機關只傷害玩家。
import RAPIER from '@dimforge/rapier3d-compat';
import type { TelegraphVisuals } from '@/ai/Telegraphs';
import type { DamageInfo, Damageable } from '@/combat/Damage';
import { createDamageInfo } from '@/combat/Damage';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type GameSystem } from '@/core/Game';
import type { ParamSpec } from '@/debug/DebugPanel';
import { MAX_BELT_SPEED, type BeltZone, type ForgeHazardSource, type MoltenZone, type PressMarker } from '@/hazards/forgeMarkers';
import type { Physics, Vec3Like } from '@/physics/Physics';
import { COLLISION_PRESETS } from '@/physics/groups';

export interface MoltenConfig {
  enabled: boolean;
  /** 踩上去多久後開始受傷（s）、傷害間隔（s）與每次傷害。 */
  grace: number;
  tick: number;
  damage: number;
  /** 腳底在表面以下／以上多少公尺內算踩到。 */
  below: number;
  above: number;
}

export interface BeltConfig {
  enabled: boolean;
  /** 速度倍率（乘在每條輸送帶的 speed 上；結果不超過 MAX_BELT_SPEED）。 */
  speedMult: number;
  below: number;
  above: number;
}

export interface PressConfig {
  enabled: boolean;
  /** 一個週期的五段時間（s）。預警不得短於 PRESS_MIN_WARN。 */
  idle: number;
  warn: number;
  slam: number;
  hold: number;
  rise: number;
  damage: number;
  /** 壓板與底下玩家頭頂的最小間隙（m）。 */
  headGap: number;
  /** 畫面與音效：只處理這個距離內的液壓機（m）。 */
  range: number;
  color: number;
}

export const PRESS_MIN_WARN = 0.6;

export const MOLTEN_CONFIG: MoltenConfig = { enabled: true, grace: 0.15, tick: 0.4, damage: 9, below: 0.3, above: 0.3 };
export const BELT_CONFIG: BeltConfig = { enabled: true, speedMult: 1, below: 0.3, above: 0.3 };
export const PRESS_CONFIG: PressConfig = { enabled: true, idle: 2.4, warn: 1.1, slam: 0.16, hold: 0.7, rise: 1.1, damage: 38, headGap: 0.06, range: 45, color: 0xff3528 };

export const MOLTEN_PANEL: Partial<Record<keyof MoltenConfig, ParamSpec>> = {
  enabled: { label: '啟用' },
  grace: { label: '緩衝 s', min: 0, max: 1, step: 0.01 },
  tick: { label: '傷害間隔 s', min: 0.05, max: 2, step: 0.05 },
  damage: { label: '每次傷害', min: 0, max: 100, step: 1 },
  below: { label: '判定深度 m', min: 0, max: 1, step: 0.05 },
  above: { label: '判定高度 m', min: 0, max: 1, step: 0.05 },
};
export const BELT_PANEL: Partial<Record<keyof BeltConfig, ParamSpec>> = {
  enabled: { label: '啟用' },
  speedMult: { label: '速度倍率', min: 0, max: 2, step: 0.05 },
  below: { label: '判定深度 m', min: 0, max: 1, step: 0.05 },
  above: { label: '判定高度 m', min: 0, max: 1, step: 0.05 },
};
export const PRESS_PANEL: Partial<Record<keyof PressConfig, ParamSpec>> = {
  enabled: { label: '啟用' },
  idle: { label: '抬起 s', min: 0.5, max: 15, step: 0.1 },
  warn: { label: '預警 s（≥ 0.6）', min: PRESS_MIN_WARN, max: 5, step: 0.05 },
  slam: { label: '壓下 s', min: 0.05, max: 1, step: 0.01 },
  hold: { label: '停住 s', min: 0.1, max: 5, step: 0.1 },
  rise: { label: '上升 s', min: 0.2, max: 5, step: 0.1 },
  damage: { label: '傷害', min: 0, max: 200, step: 1 },
  headGap: { label: '頭頂間隙 m', min: 0.02, max: 0.5, step: 0.01 },
  range: { label: '顯示距離 m', min: 10, max: 150, step: 5 },
  color: { label: '預警顏色', params: { view: 'color' } },
};

export type PressStage = 'idle' | 'warn' | 'slam' | 'hold' | 'rise';

export interface PressState {
  stage: PressStage;
  /** 這一段的進度 0–1。 */
  progress: number;
  /** 壓板離地的比例（1 = 抬起、0 = 壓到底）。 */
  lift: number;
}

/** 液壓機在時鐘 clock（s）的階段（純函式）。 */
export function pressState(clock: number, phase: number, cfg: Readonly<PressConfig>, out: PressState = { stage: 'idle', progress: 0, lift: 1 }): PressState {
  const warn = Math.max(PRESS_MIN_WARN, cfg.warn);
  const cycle = cfg.idle + warn + cfg.slam + cfg.hold + cfg.rise;
  let t = (clock + phase * cycle) % cycle;
  if (t < 0) t += cycle;
  const seg = (stage: PressStage, len: number): boolean => {
    if (t >= len) {
      t -= len;
      return false;
    }
    out.stage = stage;
    out.progress = t / Math.max(1e-6, len);
    return true;
  };
  if (seg('idle', cfg.idle) || seg('warn', warn)) out.lift = 1;
  else if (seg('slam', cfg.slam)) out.lift = 1 - out.progress * out.progress;
  else if (seg('hold', cfg.hold)) out.lift = 0;
  else {
    seg('rise', Number.POSITIVE_INFINITY);
    out.progress = Math.min(1, t / Math.max(1e-6, cfg.rise));
    out.lift = out.progress;
  }
  return out;
}

/** 壓到底時壓板與地面的間隙（m）。 */
export const PRESS_FLOOR_GAP = 0.04;
/** 壓板比行程多出的厚度（m）：壓到底時頂面仍在機座裡，沒有可以站上去的平台。 */
export const PRESS_PLATE_EXTRA = 0.6;

export interface HazardFeet {
  readonly feet: Readonly<Vec3Like>;
  readonly radius: number;
  readonly height: number;
  readonly grounded: boolean;
  readonly target: Damageable | null;
}

export interface PressRuntime {
  readonly marker: PressMarker;
  readonly state: PressState;
  /** 壓板底面的高度（世界 y）；prev = 上一步（渲染插值）。 */
  bottom: number;
  prevBottom: number;
  /** 這個週期已經打過玩家。 */
  hit: boolean;
  /** 壓板被玩家擋住（停在頭頂上方）。 */
  blocked: boolean;
  collider: RAPIER.Collider | null;
}

export interface ForgeHazardOptions {
  bus?: EventBus<GameEvents>;
  physics?: Physics | null;
  getPlayer: () => HazardFeet | null;
  /** 音效：預警、壓到底、上升、踩到熔融（附近的才觸發）。 */
  onCue?: (cue: 'pressWarn' | 'pressSlam' | 'molten', at: Readonly<Vec3Like>) => void;
  molten?: MoltenConfig;
  belt?: BeltConfig;
  press?: PressConfig;
}

const inRect = (z: MoltenZone | BeltZone, x: number, y: number, zz: number, below: number, above: number): boolean => {
  const dy = y - z.pos[1];
  return dy >= -below && dy <= above && Math.abs(x - z.pos[0]) <= z.size[0] / 2 && Math.abs(zz - z.pos[2]) <= z.size[2] / 2;
};

export class ForgeHazards implements GameSystem {
  readonly name = 'forgeHazards';
  readonly order = SystemOrder.ai + 7;
  readonly molten: MoltenConfig;
  readonly belt: BeltConfig;
  readonly press: PressConfig;
  /** 世界時間倍率（M5-02 時間緩流）。 */
  timeScale = 1;
  clock = 0;
  /** 換關卡的次數（外觀依此重建）。 */
  version = 0;
  moltenZones: readonly MoltenZone[] = [];
  belts: readonly BeltZone[] = [];
  presses: PressRuntime[] = [];
  /** 站在熔融上的時間（s；0 = 沒踩到）。 */
  contact = 0;
  readonly stats = { moltenHits: 0, pressHits: 0 };
  private tickTimer = 0;
  private generation = -1;
  private readonly beltOut = { x: 0, z: 0 };
  private readonly info: DamageInfo = createDamageInfo();
  private readonly p: Vec3Like = { x: 0, y: 0, z: 0 };

  constructor(private readonly o: ForgeHazardOptions) {
    this.molten = o.molten ?? MOLTEN_CONFIG;
    this.belt = o.belt ?? BELT_CONFIG;
    this.press = o.press ?? PRESS_CONFIG;
  }

  get count(): number {
    return this.moltenZones.length + this.belts.length + this.presses.length;
  }

  /** 換關卡：換掉全部機關，時鐘歸零（同一張地圖每次都從同一個相位開始）。 */
  setSource(d: ForgeHazardSource): void {
    this.dropColliders();
    this.clock = 0;
    this.contact = 0;
    this.tickTimer = 0;
    this.version++;
    this.moltenZones = d.moltenZones ?? [];
    this.belts = d.belts ?? [];
    this.presses = (d.presses ?? []).map((marker) => {
      const bottom = marker.pos[1] + marker.size[1];
      return { marker, state: pressState(0, marker.phase, this.press), bottom, prevBottom: bottom, hit: false, blocked: false, collider: null };
    });
    for (const r of this.presses) {
      r.bottom = r.prevBottom = this.cycleBottom(r);
      this.attach(r);
    }
  }

  // ── 查詢（PlayerController、測試）────────────────────────

  moltenAt(x: number, y: number, z: number): MoltenZone | null {
    if (!this.molten.enabled) return null;
    for (const m of this.moltenZones) if (inRect(m, x, y, z, this.molten.below, this.molten.above)) return m;
    return null;
  }

  /** 腳底位置的輸送帶速度（m/s，世界水平；不在帶上 null）。回傳的物件會重複使用。 */
  beltAt(x: number, y: number, z: number): { x: number; z: number } | null {
    if (!this.belt.enabled || this.belts.length === 0) return null;
    for (const b of this.belts) {
      if (!inRect(b, x, y, z, this.belt.below, this.belt.above)) continue;
      const v = Math.min(MAX_BELT_SPEED, b.speed * this.belt.speedMult) * this.timeScale;
      this.beltOut.x = b.dir[0] * v;
      this.beltOut.z = b.dir[2] * v;
      return this.beltOut;
    }
    return null;
  }

  // ── 每步 ─────────────────────────────────────────────

  fixedUpdate(realDt: number): void {
    if (this.count === 0) return;
    const dt = realDt * this.timeScale;
    if (!(dt > 0)) {
      for (const r of this.presses) r.prevBottom = r.bottom;
      return;
    }
    this.clock += dt;
    const player = this.o.getPlayer();
    this.stepMolten(dt, player);
    for (const r of this.presses) this.stepPress(r, player);
  }

  private stepMolten(dt: number, player: HazardFeet | null): void {
    const on = player && player.grounded && player.target?.alive ? this.moltenAt(player.feet.x, player.feet.y, player.feet.z) : null;
    if (!on || !player) {
      this.contact = 0;
      this.tickTimer = 0;
      return;
    }
    if (this.contact === 0) this.o.onCue?.('molten', player.feet);
    this.contact += dt;
    if (this.contact < this.molten.grace) return;
    this.tickTimer -= dt;
    if (this.tickTimer > 0) return;
    this.tickTimer = this.molten.tick;
    if (this.hit(player, this.molten.damage, 'molten', 1)) this.stats.moltenHits++;
  }

  private cycleBottom(r: PressRuntime): number {
    const m = r.marker;
    if (!this.press.enabled) return m.pos[1] + m.size[1];
    return m.pos[1] + PRESS_FLOOR_GAP + (m.size[1] - PRESS_FLOOR_GAP) * r.state.lift;
  }

  /** 玩家的膠囊（水平外框）在壓板範圍內，而且腳底在這一層的行程內。 */
  private under(r: PressRuntime, p: HazardFeet): boolean {
    const m = r.marker;
    const pad = p.radius + 0.03;
    return Math.abs(p.feet.x - m.pos[0]) < m.size[0] / 2 + pad && Math.abs(p.feet.z - m.pos[2]) < m.size[2] / 2 + pad && p.feet.y > m.pos[1] - 0.5 && p.feet.y < m.pos[1] + m.size[1];
  }

  private stepPress(r: PressRuntime, player: HazardFeet | null): void {
    const was = r.state.stage;
    pressState(this.clock, r.marker.phase, this.press, r.state);
    const now = r.state.stage;
    if (now !== was) {
      if (now === 'warn') r.hit = false;
      const cue = now === 'warn' ? 'pressWarn' : now === 'hold' ? 'pressSlam' : null;
      if (cue && this.press.enabled && player && this.near(r.marker, player.feet)) this.o.onCue?.(cue, this.at(r.marker));
    }
    r.prevBottom = r.bottom;
    let bottom = this.cycleBottom(r);
    r.blocked = false;
    if (player && this.under(r, player)) {
      const limit = player.feet.y + player.height + this.press.headGap;
      if (bottom < limit) {
        // 碰到頭：停在頭頂上方；壓下與停住期間造成一次傷害（Dash 的無敵照常生效）。
        bottom = Math.min(limit, r.marker.pos[1] + r.marker.size[1]);
        r.blocked = true;
        if (!r.hit && (now === 'slam' || now === 'hold')) {
          r.hit = true;
          if (this.hit(player, this.press.damage, 'press', 0)) this.stats.pressHits++;
        }
      }
    }
    r.bottom = bottom;
    this.place(r);
  }

  private near(m: PressMarker, feet: Readonly<Vec3Like>): boolean {
    return Math.hypot(m.pos[0] - feet.x, m.pos[1] - feet.y, m.pos[2] - feet.z) <= this.press.range;
  }

  private at(m: PressMarker): Vec3Like {
    this.p.x = m.pos[0];
    this.p.y = m.pos[1];
    this.p.z = m.pos[2];
    return this.p;
  }

  private hit(p: HazardFeet, amount: number, kind: 'molten' | 'press', up: number): boolean {
    const target = p.target;
    if (!target || !target.alive || !(amount > 0)) return false;
    const i = this.info;
    i.amount = amount;
    i.isCrit = false;
    i.point.x = p.feet.x;
    i.point.y = p.feet.y + (up > 0 ? 0.1 : p.height);
    i.point.z = p.feet.z;
    i.dir.x = 0;
    i.dir.y = up > 0 ? 1 : -1;
    i.dir.z = 0;
    i.normal.x = 0;
    i.normal.y = -i.dir.y;
    i.normal.z = 0;
    i.source = kind;
    i.weaponId = `hazard:${kind}`;
    i.isKill = false;
    i.target = target;
    i.zone = 'body';
    i.kind = kind === 'molten' ? 'splash' : 'melee';
    i.shotId = 0;
    i.distance = 1;
    i.element = kind === 'molten' ? 'thermal' : null;
    i.layer = null;
    const out = target.applyDamage(i);
    i.isKill = out.killed;
    this.o.bus?.emit('combat:damage', i);
    return out.dealt > 0;
  }

  // ── 壓板碰撞體 ───────────────────────────────────────

  private plateHeight(m: PressMarker): number {
    return m.size[1] + PRESS_PLATE_EXTRA;
  }

  private attach(r: PressRuntime): void {
    const ph = this.o.physics;
    if (!ph) return;
    const m = r.marker;
    const h = this.plateHeight(m);
    const desc = RAPIER.ColliderDesc.cuboid(m.size[0] / 2, h / 2, m.size[2] / 2).setTranslation(m.pos[0], r.bottom + h / 2, m.pos[2]);
    desc.setCollisionGroups(COLLISION_PRESETS.world);
    r.collider = ph.createStaticCollider(desc, { surface: 'metal' });
    this.generation = ph.generation;
  }

  private place(r: PressRuntime): void {
    const ph = this.o.physics;
    if (!ph || !r.collider || this.generation !== ph.generation || r.bottom === r.prevBottom) return;
    const m = r.marker;
    this.p.x = m.pos[0];
    this.p.y = r.bottom + this.plateHeight(m) / 2;
    this.p.z = m.pos[2];
    r.collider.setTranslation(this.p);
    ph.markDirty();
  }

  private dropColliders(): void {
    const ph = this.o.physics;
    for (const r of this.presses) {
      if (ph && r.collider) ph.removeCollider(r.collider, this.generation);
      r.collider = null;
    }
  }

  /** 畫液壓機的預警（EnemyManager.telegraphHooks）：地面範圍圈（蓋住整個壓板）與壓板底的蓄力光。 */
  telegraph(tg: Pick<TelegraphVisuals, 'ground' | 'charge'>, time: number): void {
    if (!this.press.enabled || this.presses.length === 0) return;
    const p = this.o.getPlayer();
    for (const r of this.presses) {
      if (r.state.stage !== 'warn' && r.state.stage !== 'slam') continue;
      const m = r.marker;
      if (p && !this.near(m, p.feet)) continue;
      const k = r.state.stage === 'warn' ? r.state.progress : 1;
      const a = this.at(m);
      tg.ground(a, Math.hypot(m.size[0], m.size[2]) / 2, k, this.press.color, time);
      a.y = r.bottom - 0.15;
      tg.charge(a, k, this.press.color, time, 1);
    }
  }

  dispose(): void {
    this.dropColliders();
    this.presses = [];
  }
}
