// Boss 實體（M3-04；M5-04 沿用）：受擊（Damageable：防禦層、部位倍率、階段門檻）、階段狀態機的狀態、懸浮移動、
// 核心暴露循環與 Rapier 受擊範圍（跟著機體的位置、自轉、蓋瓣開合）。攻擊的排程與執行在 BossSystem。
//
// 機體（本地座標，原點 = 機體中心，y 向上）：
//   杯體      8 片環板（半徑 1.95 m，y −0.6..1.4），杯口朝上；底座（y −1.4..−0.5）與下方的龍骨球（y −1.9）。
//   晶核      球（半徑 1.05 m）在杯內；暴露時升高 0.4 m（頂端比杯口高 0.3 m，只有比杯口高的位置看得到）。
//   蓋瓣      4 片，關閉時蓋住杯口；暴露時以杯口外緣為軸往外翻 205°（垂在杯體外側，不擋住高處的射擊線）。
//   發射器    左右兩個（弱點，第一、二階段）；第三階段收回杯體內。
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { BossDef, BossPhaseDef } from '@/boss/BossDef';
import { phaseThreshold } from '@/boss/BossDef';
import type { DamageInfo, DamageOutcome, DamageStatusView, Damageable, DefenseLayer, HitZone } from '@/combat/Damage';
import { registerHitbox } from '@/combat/Damage';
import { DefensePools, LAYER_MULTIPLIERS, applyLayers, createLayerResult } from '@/combat/DamagePipeline';
import type { Physics, Vec3Like } from '@/physics/Physics';
import { COLLISION_PRESETS } from '@/physics/groups';

export type BossState = 'idle' | 'intro' | 'fight' | 'transition' | 'dying' | 'dead';
export type CoreState = 'closed' | 'opening' | 'open' | 'closing';
export type BossRegion = 'body' | 'weak' | 'core';

/** 競技場（懸浮與攻擊的參考）：中心（xz）與地面高度。 */
export interface BossArenaRef {
  readonly center: readonly [number, number];
  readonly floorY: number;
}

export interface BossHooks {
  /** 這個階段的門檻防禦層被打光（Boss 進入無敵，等系統開始轉換）。 */
  onPhaseCleared?(boss: Boss): void;
  /** 一層防禦被打破（護盾、裝甲）。 */
  onLayerBroken?(boss: Boss, layer: DefenseLayer): void;
  /** 擊毀。 */
  onKilled?(boss: Boss, info: Readonly<DamageInfo>): void;
  /** 受到傷害（region：機體／發射器／晶核；dealt 為實際扣除）。 */
  onDamaged?(boss: Boss, info: Readonly<DamageInfo>, dealt: number, region: BossRegion): void;
  /** 無敵時被打到（演出中、轉換中）。 */
  onImmune?(boss: Boss, info: Readonly<DamageInfo>): void;
}

/** 機體尺寸（本地座標，m）：受擊範圍與外觀共用。 */
export const BOSS_SHAPE = {
  ringRadius: 1.95,
  ringHalf: [0.25, 1, 0.8] as const,
  ringY: 0.4,
  rimY: 1.4,
  innerRadius: 1.7,
  baseHalf: [1.5, 0.45, 1.5] as const,
  baseY: -0.95,
  keelRadius: 0.8,
  keelY: -1.9,
  coreRadius: 1.05,
  coreY: 0.2,
  coreRise: 0.4,
  petalHalf: [0.95, 0.1, 1.25] as const,
  petalY: 1.5,
  hingeRadius: 1.9,
  petalOpenDeg: 205,
  emitterRadius: 0.5,
  emitterIn: 1.6,
  emitterOut: 2.9,
  emitterY: 0.1,
} as const;

type PartKind = 'ring' | 'base' | 'keel' | 'core' | 'petal' | 'emitter';

interface PartRec {
  kind: PartKind;
  index: number;
  collider: RAPIER.Collider;
  generation: number;
}

const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });
const LAYER_RESULT = createLayerResult();
const Q = new THREE.Quaternion();
const Q2 = new THREE.Quaternion();
const QSPIN = new THREE.Quaternion();
const AXIS = new THREE.Vector3();
const V = new THREE.Vector3();
const V2 = new THREE.Vector3();
const Y_AXIS = new THREE.Vector3(0, 1, 0);

export class Boss implements Damageable {
  id: string;
  readonly defense = new DefensePools(0, 0);
  hull = 1;
  maxHull = 1;
  status: DamageStatusView | null = null;
  state: BossState = 'idle';
  /** 目前狀態經過的時間（s）。 */
  stateTime = 0;
  phaseIndex = 0;
  /** 這個階段的門檻已打光，等轉換（無敵）。 */
  phaseCleared = false;
  enraged = false;
  /** 機體中心（這一步）與上一步（畫面插值）。 */
  readonly position = v3();
  readonly prevPosition = v3();
  /** 自轉（rad）與上一步。 */
  spin = 0;
  prevSpin = 0;
  spinSpeed = 0.35;
  core: CoreState = 'closed';
  coreTime = 0;
  /** 蓋瓣開合 0..1 與上一步。 */
  open01 = 0;
  prevOpen01 = 0;
  /** 發射器伸出 0..1 與上一步。 */
  emitters01 = 1;
  prevEmitters01 = 1;
  /** 命中閃光 0..1、無敵時被打的護罩閃光 0..1。 */
  flash = 0;
  immuneFlash = 0;
  /** 懸浮漂移的角度（rad）與目標點。 */
  private orbit = 0;
  readonly target = v3();
  /** 鎖定懸停點（雷射牆期間停在原點正上方）；null = 自由漂移。 */
  anchor: Vec3Like | null = null;
  private readonly anchorPoint = v3();
  /** 難度倍率。 */
  healthMult = 1;
  damageMult = 1;
  readonly stats = { damageTaken: 0, coreDamage: 0, weakDamage: 0, hits: 0, immuneHits: 0 };
  private readonly parts: PartRec[] = [];
  private physics: Physics | null = null;
  private collidersOn = false;
  private readonly tmp = v3();

  constructor(
    public def: BossDef,
    /** 競技場（M4-05：任務地圖的競技場位置與朝向不同，BossSystem.setArena 換掉）。 */
    public arena: BossArenaRef,
    public hooks: BossHooks = {},
  ) {
    this.id = `boss:${def.id}`;
    this.resetStats();
    this.placeIdle();
  }

  get phase(): BossPhaseDef {
    return this.def.phases[Math.min(this.phaseIndex, this.def.phases.length - 1)]!;
  }

  get alive(): boolean {
    return this.state === 'intro' || this.state === 'fight' || this.state === 'transition';
  }

  /** 無敵：開場、轉換、門檻打光後到轉換開始前。 */
  get invulnerable(): boolean {
    return this.state !== 'fight' || this.phaseCleared;
  }

  get maxTotal(): number {
    return this.defense.maxShield + this.defense.maxArmor + this.maxHull;
  }

  get total(): number {
    return this.defense.shield + this.defense.armor + Math.max(0, this.hull);
  }

  /** 總血量比例 0..1。 */
  get fraction(): number {
    return this.maxTotal > 0 ? this.total / this.maxTotal : 0;
  }

  /** 弱點目前可以打（第一、二階段的發射器；第三階段晶核暴露時）。 */
  get weakExposed(): boolean {
    const p = this.phase;
    if (p.weak === 'emitters') return this.emitters01 > 0.5;
    return this.open01 > 0.6;
  }

  /** 依難度設定防禦層並補滿（開始戰鬥時呼叫）。 */
  resetStats(healthMult = this.healthMult, damageMult = this.damageMult): void {
    this.healthMult = Math.max(0.01, healthMult);
    this.damageMult = Math.max(0, damageMult);
    const d = this.def.defense;
    this.defense.setMax(d.shield * this.healthMult, d.armor * this.healthMult);
    this.defense.refill();
    this.maxHull = Math.max(1, d.hull * this.healthMult);
    this.hull = this.maxHull;
    this.phaseIndex = 0;
    this.phaseCleared = false;
    this.enraged = false;
    this.core = 'closed';
    this.coreTime = 0;
    this.open01 = this.prevOpen01 = 0;
    this.emitters01 = this.prevEmitters01 = 1;
    this.flash = 0;
    this.immuneFlash = 0;
    this.anchor = null;
    this.status = null;
    const s = this.stats;
    s.damageTaken = s.coreDamage = s.weakDamage = s.hits = s.immuneHits = 0;
  }

  /** 換成另一個 Boss（M5-04a；機體尺寸與受擊範圍共用 BOSS_SHAPE）。只在待機時呼叫。 */
  setDef(def: BossDef): void {
    this.def = def;
    this.id = `boss:${def.id}`;
    this.resetStats(1, 1);
    this.placeIdle();
  }

  /** 回到待機（不在場上：受擊範圍關閉）。 */
  placeIdle(): void {
    this.state = 'idle';
    this.stateTime = 0;
    const p = this.position;
    p.x = this.arena.center[0];
    p.y = this.arena.floorY + this.def.intro.fromHeight;
    p.z = this.arena.center[1];
    copy(this.prevPosition, p);
    copy(this.target, p);
    this.spin = this.prevSpin = 0;
    this.orbit = 0;
    this.setCollidersEnabled(false);
  }

  /** 開始開場演出：從高處降下（無敵）。 */
  startIntro(): void {
    this.placeIdle();
    this.state = 'intro';
    this.stateTime = 0;
    this.syncColliders();
    this.setCollidersEnabled(true);
  }

  setState(state: BossState): void {
    this.state = state;
    this.stateTime = 0;
    if (state === 'fight') this.phaseCleared = false;
    if (state === 'dying' || state === 'dead' || state === 'idle') this.setCollidersEnabled(false);
    else this.setCollidersEnabled(true);
  }

  /** 進入下一個階段（轉換演出結束時由系統呼叫）。 */
  enterPhase(index: number): void {
    this.phaseIndex = Math.max(0, Math.min(this.def.phases.length - 1, index));
    this.phaseCleared = false;
    this.core = 'closed';
    this.coreTime = 0;
  }

  /** 鎖定懸停在 (x, z) 上方（雷射牆）；null 解除。 */
  setAnchor(x: number | null, z = 0): void {
    if (x === null) {
      this.anchor = null;
      return;
    }
    this.anchorPoint.x = x;
    this.anchorPoint.z = z;
    this.anchor = this.anchorPoint;
  }

  // ── 每步更新 ─────────────────────────────────────────

  /** 推進移動、自轉、蓋瓣與發射器動畫、核心循環（核心循環的時間由系統控制是否推進）。 */
  step(dt: number): void {
    copy(this.prevPosition, this.position);
    this.prevSpin = this.spin;
    this.prevOpen01 = this.open01;
    this.prevEmitters01 = this.emitters01;
    if (this.state === 'idle' || this.state === 'dead') return;
    this.stateTime += dt;
    this.flash = Math.max(0, this.flash - dt * 6);
    this.immuneFlash = Math.max(0, this.immuneFlash - dt * 3);
    const def = this.def;
    const phase = this.phase;
    const cx = this.arena.center[0];
    const cz = this.arena.center[1];
    const fy = this.arena.floorY;
    const t = this.target;
    let maxSpeed = 6;
    // 自轉：轉換時加快，狂暴時稍快。
    const spinTarget = this.state === 'transition' ? 2.4 : this.state === 'dying' ? 0.8 : this.enraged ? 0.6 : 0.35;
    this.spinSpeed += (spinTarget - this.spinSpeed) * Math.min(1, dt * 2);
    this.spin += this.spinSpeed * dt;
    if (this.state === 'intro') {
      const k = Math.min(1, this.stateTime / Math.max(0.1, def.intro.duration));
      const e = 1 - (1 - k) * (1 - k) * (1 - k);
      t.x = cx;
      t.z = cz;
      t.y = fy + def.intro.fromHeight + (phase.hover.height - def.intro.fromHeight) * e;
      maxSpeed = 40;
    } else if (this.state === 'transition') {
      t.y = fy + phase.hover.height + def.transition.rise * Math.sin(Math.min(1, this.stateTime / Math.max(0.1, def.transition.duration)) * Math.PI);
      maxSpeed = 4;
    } else if (this.state === 'dying') {
      t.y = fy + phase.hover.height - 3 * Math.min(1, this.stateTime / Math.max(0.1, def.death.duration));
      maxSpeed = 3;
    } else {
      const h = phase.hover;
      const exposed = phase.coreCycle && this.core !== 'closed';
      if (this.anchor) {
        t.x = this.anchor.x;
        t.z = this.anchor.z;
        t.y = fy + h.height;
      } else if (exposed) {
        // 暴露：慢慢移到中心上方的暴露高度。
        t.x = cx;
        t.z = cz;
        t.y = fy + phase.coreCycle!.exposedHeight;
        maxSpeed = 3;
      } else {
        const r = Math.max(0.1, h.radius);
        this.orbit += (h.speed / r) * dt * (this.enraged ? 1.3 : 1);
        t.x = cx + Math.cos(this.orbit) * h.radius;
        t.z = cz + Math.sin(this.orbit) * h.radius;
        t.y = fy + h.height + Math.sin(this.stateTime * 1.3) * 0.25;
      }
    }
    // 往目標移動（速度上限，平滑）。
    const p = this.position;
    const dx = t.x - p.x;
    const dy = t.y - p.y;
    const dz = t.z - p.z;
    const d = Math.hypot(dx, dy, dz);
    if (d > 1e-5) {
      const step = Math.min(d, d * Math.min(1, dt * 3), maxSpeed * dt);
      p.x += (dx / d) * step;
      p.y += (dy / d) * step;
      p.z += (dz / d) * step;
    }
    // 蓋瓣：暴露時打開；發射器：弱點是發射器的階段伸出。
    const wantOpen = this.core === 'opening' || this.core === 'open' ? 1 : 0;
    const openSpeed = this.core === 'opening' ? 1 / Math.max(0.2, phase.coreCycle?.opening ?? 1) : 1 / Math.max(0.2, phase.coreCycle?.closing ?? 0.8);
    this.open01 = approach(this.open01, this.state === 'fight' ? wantOpen : 0, openSpeed * dt);
    const wantEmit = phase.weak === 'emitters' && this.state !== 'dying' ? 1 : 0;
    this.emitters01 = approach(this.emitters01, wantEmit, dt * 0.8);
    this.syncColliders();
  }

  /** 核心循環推進一步（第三階段、戰鬥中）；回傳是否切換狀態。 */
  stepCore(dt: number): CoreState | null {
    const c = this.phase.coreCycle;
    if (!c || this.state !== 'fight') return null;
    this.coreTime += dt;
    const dur = this.core === 'closed' ? c.closed : this.core === 'opening' ? c.opening : this.core === 'open' ? c.open : c.closing;
    if (this.coreTime < dur) return null;
    this.coreTime -= dur;
    this.core = this.core === 'closed' ? 'opening' : this.core === 'opening' ? 'open' : this.core === 'open' ? 'closing' : 'closed';
    return this.core;
  }

  // ── Damageable ──────────────────────────────────────

  getCenter(out: Vec3Like): Vec3Like {
    out.x = this.position.x;
    out.y = this.position.y + 0.2;
    out.z = this.position.z;
    return out;
  }

  /** 晶核中心（世界座標）。 */
  coreCenter(out: Vec3Like): Vec3Like {
    out.x = this.position.x;
    out.y = this.position.y + BOSS_SHAPE.coreY + BOSS_SHAPE.coreRise * this.open01;
    out.z = this.position.z;
    return out;
  }

  /** 第 i 個發射器的中心（世界座標）。 */
  emitterCenter(i: number, out: Vec3Like, spin = this.spin, base: Readonly<Vec3Like> = this.position, ext = this.emitters01): Vec3Like {
    const s = BOSS_SHAPE;
    const r = (s.emitterIn + (s.emitterOut - s.emitterIn) * ext) * (i === 0 ? 1 : -1);
    // 本地 +X 依自轉旋轉（three 的 Y 旋轉：x → (cos, 0, −sin)）。
    out.x = base.x + Math.cos(spin) * r;
    out.y = base.y + s.emitterY;
    out.z = base.z - Math.sin(spin) * r;
    return out;
  }

  /** 命中部位：晶核（暴露且命中點靠近晶核）、發射器（弱點）或機體。 */
  regionOf(info: Readonly<DamageInfo>): BossRegion {
    if (info.zone !== 'crit' || info.kind === 'status' || info.kind === 'splash') return 'body';
    const c = this.coreCenter(this.tmp);
    const dc = Math.hypot(info.point.x - c.x, info.point.y - c.y, info.point.z - c.z);
    if (dc <= BOSS_SHAPE.coreRadius + 0.35) return this.phase.weak === 'core' ? 'core' : 'body';
    return this.phase.weak === 'emitters' ? 'weak' : 'body';
  }

  applyDamage(info: Readonly<DamageInfo>): DamageOutcome {
    if (!this.alive) return { dealt: 0, killed: false };
    if (this.invulnerable) {
      this.immuneFlash = 1;
      this.stats.immuneHits++;
      this.hooks.onImmune?.(this, info);
      return { dealt: 0, killed: false, amount: 0, layer: this.defense.outer };
    }
    const phase = this.phase;
    const region = this.regionOf(info);
    const mult = region === 'body' ? phase.bodyMult : phase.weakMult;
    const raw = info.amount * mult;
    // 階段門檻：這個階段的門檻層打光後，溢出的傷害不往下一層流（避免一口氣跳過階段）。
    const pools = this.defense;
    const armorBefore = pools.armor;
    const hullBefore = this.hull;
    const r = applyLayers(pools, raw, info.element ?? 'kinetic', this.status?.armorShred ?? 0, LAYER_MULTIPLIERS, LAYER_RESULT);
    let hullDealt = Math.min(this.hull, r.hull);
    let amount = r.amount;
    const until = phase.until;
    if (until === 'shield' && pools.shield <= 0) {
      amount -= armorBefore - pools.armor + hullDealt;
      pools.armor = armorBefore;
      hullDealt = 0;
    } else if (until === 'armor' && pools.armor <= 0 && r.hull > 0) {
      amount -= hullDealt;
      hullDealt = 0;
    }
    this.hull = hullBefore - hullDealt;
    const dealt = Math.max(0, amount - r.hull + hullDealt);
    this.flash = 1;
    this.stats.hits++;
    this.stats.damageTaken += dealt;
    if (region === 'core') this.stats.coreDamage += dealt;
    else if (region === 'weak') this.stats.weakDamage += dealt;
    if (r.broke) this.hooks.onLayerBroken?.(this, r.broke);
    this.hooks.onDamaged?.(this, info, dealt, region);
    // 狂暴（最後一個階段）。
    const last = this.phaseIndex === this.def.phases.length - 1;
    if (last && !this.enraged && this.hull <= this.maxHull * this.def.enrage.hullFraction) this.enraged = true;
    const killed = this.hull <= 1e-6;
    if (killed) {
      this.hull = 0;
      this.setState('dying');
      this.hooks.onKilled?.(this, info);
      return { dealt, killed: true, amount, layer: r.layer };
    }
    // 門檻：門檻層打光，或總血量比例 ≤ 數值。
    if (!last) {
      const cleared = until === 'shield' ? pools.shield <= 0 : until === 'armor' ? pools.armor <= 0 : this.fraction <= phaseThreshold(this.def, this.phaseIndex);
      if (cleared && !this.phaseCleared) {
        this.phaseCleared = true;
        this.hooks.onPhaseCleared?.(this);
      }
    }
    return { dealt, killed: false, amount, layer: r.layer };
  }

  /** 除錯：直接把目前階段打到門檻（調參面板「跳到下一階段」）。 */
  forcePhaseClear(): void {
    if (this.state !== 'fight' || this.phaseCleared) return;
    const p = this.phase;
    if (p.until === 'shield') this.defense.shield = 0;
    else if (p.until === 'armor') {
      this.defense.shield = 0;
      this.defense.armor = 0;
    } else if (p.until === 'hull') return;
    this.phaseCleared = true;
    this.hooks.onPhaseCleared?.(this);
  }

  // ── 受擊範圍 ─────────────────────────────────────────

  attach(physics: Physics): void {
    this.detach();
    this.physics = physics;
    const s = BOSS_SHAPE;
    const add = (kind: PartKind, index: number, desc: RAPIER.ColliderDesc, zone: HitZone): void => {
      desc.setCollisionGroups(COLLISION_PRESETS.enemy);
      desc.setTranslation(this.position.x, this.position.y, this.position.z);
      const collider = physics.createStaticCollider(desc);
      registerHitbox(physics, collider, this, zone, { surface: 'metal' });
      collider.setEnabled(false);
      this.parts.push({ kind, index, collider, generation: physics.generation });
    };
    for (let i = 0; i < 8; i++) add('ring', i, RAPIER.ColliderDesc.cuboid(s.ringHalf[0], s.ringHalf[1], s.ringHalf[2]), 'body');
    add('base', 0, RAPIER.ColliderDesc.cuboid(s.baseHalf[0], s.baseHalf[1], s.baseHalf[2]), 'body');
    add('keel', 0, RAPIER.ColliderDesc.ball(s.keelRadius), 'body');
    add('core', 0, RAPIER.ColliderDesc.ball(s.coreRadius), 'crit');
    for (let i = 0; i < 4; i++) add('petal', i, RAPIER.ColliderDesc.cuboid(s.petalHalf[0], s.petalHalf[1], s.petalHalf[2]), 'body');
    for (let i = 0; i < 2; i++) add('emitter', i, RAPIER.ColliderDesc.ball(s.emitterRadius), 'crit');
    this.collidersOn = false;
    physics.markDirty();
    if (this.state !== 'idle' && this.state !== 'dead' && this.state !== 'dying') this.setCollidersEnabled(true);
    this.syncColliders();
  }

  detach(): void {
    const p = this.physics;
    if (p) for (const c of this.parts) p.removeCollider(c.collider, c.generation);
    this.parts.length = 0;
    this.physics = null;
    this.collidersOn = false;
  }

  get colliderCount(): number {
    return this.parts.length;
  }

  /** 啟用中的受擊範圍數（測試、監看）。 */
  get enabledColliders(): number {
    const p = this.physics;
    if (!p) return 0;
    let n = 0;
    for (const c of this.parts) if (c.generation === p.generation && c.collider.isEnabled()) n++;
    return n;
  }

  private setCollidersEnabled(on: boolean): void {
    this.collidersOn = on;
    this.syncColliders();
  }

  /** 受擊範圍跟隨位置、自轉與蓋瓣；晶核只在暴露時、發射器只在伸出時啟用。 */
  syncColliders(): void {
    const ph = this.physics;
    if (!ph || this.parts.length === 0) return;
    const s = BOSS_SHAPE;
    const p = this.position;
    QSPIN.setFromAxisAngle(Y_AXIS, this.spin);
    const coreOn = this.collidersOn && this.phase.weak === 'core' && this.open01 > 0.6;
    const emitOn = this.collidersOn && this.emitters01 > 0.5;
    for (const r of this.parts) {
      if (r.generation !== ph.generation) continue;
      const c = r.collider;
      let on = this.collidersOn;
      switch (r.kind) {
        case 'ring': {
          const a = (r.index / 8) * Math.PI * 2;
          V.set(Math.cos(a) * s.ringRadius, s.ringY, Math.sin(a) * s.ringRadius).applyQuaternion(QSPIN);
          Q.setFromAxisAngle(Y_AXIS, -a).premultiply(QSPIN);
          break;
        }
        case 'base':
          V.set(0, s.baseY, 0);
          Q.copy(QSPIN);
          break;
        case 'keel':
          V.set(0, s.keelY, 0);
          Q.identity();
          break;
        case 'core':
          V.set(0, s.coreY + s.coreRise * this.open01, 0);
          Q.identity();
          on = coreOn;
          break;
        case 'petal':
          petalTransform(r.index, this.open01, V, Q);
          V.applyQuaternion(QSPIN);
          Q.premultiply(QSPIN);
          break;
        case 'emitter': {
          const e = this.emitterCenter(r.index, this.tmp, this.spin, ZERO, this.emitters01);
          V.set(e.x, e.y, e.z);
          Q.identity();
          on = emitOn;
          break;
        }
      }
      c.setTranslation({ x: p.x + V.x, y: p.y + V.y, z: p.z + V.z });
      c.setRotation({ x: Q.x, y: Q.y, z: Q.z, w: Q.w });
      if (c.isEnabled() !== on) c.setEnabled(on);
    }
    ph.markDirty();
  }

  /** 到機體的距離（接觸傷害）：以杯體的圓柱近似（半徑 ringRadius + 0.3、高度 keel..rim）。 */
  contactDistance(point: Readonly<Vec3Like>): number {
    const s = BOSS_SHAPE;
    const p = this.position;
    const dx = point.x - p.x;
    const dz = point.z - p.z;
    const r = Math.max(0, Math.hypot(dx, dz) - (s.ringRadius + 0.3));
    const top = p.y + s.rimY + 0.3;
    const bottom = p.y + s.keelY - s.keelRadius;
    const dy = point.y > top ? point.y - top : point.y < bottom ? bottom - point.y : 0;
    return Math.hypot(r, dy);
  }

  dispose(): void {
    this.detach();
  }
}

const ZERO: Vec3Like = { x: 0, y: 0, z: 0 };

/**
 * 第 i 片蓋瓣的本地變換（不含自轉）：關閉時平躺在杯口（往中心延伸），打開時以外緣（半徑 hingeRadius）為軸往外翻 open01 × 205°。
 * 寫入 pos（中心）與 rot。
 */
export function petalTransform(i: number, open01: number, pos: THREE.Vector3, rot: THREE.Quaternion): void {
  const s = BOSS_SHAPE;
  const phi = Math.PI / 4 + (i * Math.PI) / 2;
  const rx = Math.cos(phi);
  const rz = Math.sin(phi);
  // 本地 +X 對齊徑向（three：Y 旋轉 θ 把 x 轉到 (cos θ, 0, −sin θ)，所以 θ = −phi）。
  rot.setFromAxisAngle(Y_AXIS, -phi);
  // 錯開高度避免重疊閃爍。
  const y = s.petalY + (i % 2) * 0.03;
  const hx = rx * s.hingeRadius;
  const hz = rz * s.hingeRadius;
  // 關閉時中心在鉸鏈往內 petalHalf[0]。
  V2.set(-rx * s.petalHalf[0], 0, -rz * s.petalHalf[0]);
  const ang = open01 * ((s.petalOpenDeg * Math.PI) / 180);
  if (ang > 0) {
    // 旋轉軸：切線 t = (−rz, 0, rx)；t × (−徑向) = −Y，所以負角度讓內緣往上翻（Rodrigues）。
    AXIS.set(-rz, 0, rx);
    Q2.setFromAxisAngle(AXIS, -ang);
    V2.applyQuaternion(Q2);
    rot.premultiply(Q2);
  }
  pos.set(hx + V2.x, y + V2.y, hz + V2.z);
}

function approach(x: number, target: number, maxDelta: number): number {
  if (x < target) return Math.min(target, x + maxDelta);
  if (x > target) return Math.max(target, x - maxDelta);
  return x;
}

function copy(dst: Vec3Like, src: Readonly<Vec3Like>): void {
  dst.x = src.x;
  dst.y = src.y;
  dst.z = src.z;
}
