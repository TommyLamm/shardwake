// Boss 外觀的「讀取端」（M7-15）：把 BossSystem 的玩法狀態整理成每畫面要用的數字（插值後的位置、開合、階段、目前的攻擊），
// 並由前後兩個畫面的差異找出事件（換階段、開始攻擊、晶核打開…）。只讀，不改任何玩法狀態、不訂閱事件，所以測試不需要事件匯流排。
import * as THREE from 'three';
import type { BossState, CoreState } from '@/boss/Boss';
import type { BossAttackKind } from '@/boss/BossDef';
import type { BossSystem } from '@/boss/BossSystem';

export type AttackStage = 'warn' | 'active';

/** 外觀的事件（BossBody 實作；沒寫的不處理）。 */
export interface BossRigEvents {
  onState?(state: BossState, prev: BossState): void;
  /** 進入新階段（轉換演出結束）。 */
  onPhase?(index: number): void;
  onAttack?(kind: BossAttackKind, stage: AttackStage): void;
  onCore?(state: CoreState): void;
  onEnrage?(): void;
  /** 每掉 25% 血（1–3）。 */
  onWound?(step: number): void;
}

const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;

export class BossRig {
  readonly pos = new THREE.Vector3();
  spin = 0;
  open = 0;
  emitters = 1;
  state: BossState = 'idle';
  stateTime = 0;
  phase = 0;
  core: CoreState = 'closed';
  enraged = false;
  /** 掉了幾個 25%。 */
  wounds = 0;
  /** 目前的攻擊（場地型優先）、階段與預警進度。 */
  attack: BossAttackKind | null = null;
  attackStage: AttackStage = 'warn';
  attackProgress = 0;
  private seenFrame = false;

  constructor(
    readonly sys: BossSystem,
    private readonly events: BossRigEvents = {},
  ) {}

  get inPlay(): boolean {
    return this.state !== 'idle' && this.state !== 'dead';
  }

  update(alpha: number): void {
    const b = this.sys.boss;
    const [p, q] = [b.prevPosition, b.position];
    this.pos.set(lerp(p.x, q.x, alpha), lerp(p.y, q.y, alpha), lerp(p.z, q.z, alpha));
    this.spin = lerp(b.prevSpin, b.spin, alpha);
    this.open = lerp(b.prevOpen01, b.open01, alpha);
    this.emitters = lerp(b.prevEmitters01, b.emitters01, alpha);
    this.stateTime = b.stateTime;
    const ev = this.events;
    const prev = this.state;
    this.state = b.state;
    if (this.seenFrame && prev !== b.state) ev.onState?.(b.state, prev);
    const wounds = b.state === 'idle' ? 0 : Math.min(3, Math.floor((1 - b.fraction) * 4 + 1e-6));
    if (wounds > this.wounds) ev.onWound?.(wounds);
    this.wounds = wounds;
    if (b.phaseIndex !== this.phase) {
      this.phase = b.phaseIndex;
      if (b.state !== 'idle') ev.onPhase?.(this.phase);
    }
    if (b.core !== this.core) {
      this.core = b.core;
      ev.onCore?.(this.core);
    }
    if (b.enraged && !this.enraged) ev.onEnrage?.();
    this.enraged = b.enraged;
    this.readAttack();
    this.seenFrame = true;
  }

  private readAttack(): void {
    const s = this.sys;
    let kind: BossAttackKind | null = null;
    let stage: AttackStage = 'warn';
    let k = 0;
    if (s.lasers.stage === 'warn' || s.lasers.stage === 'active') {
      kind = 'laserWalls';
      stage = s.lasers.stage;
      k = s.lasers.warnProgress;
    } else if (s.arcs.stage === 'warn' || s.arcs.stage === 'active') {
      kind = 'arcZones';
      stage = s.arcs.stage;
      k = s.arcs.warnProgress;
    } else if (s.rings.stage !== 'idle') {
      kind = 'ringWave';
      stage = s.rings.stage;
      k = s.rings.warnProgress;
    } else if (s.sprout.roots.busy) {
      kind = 'rootLanes';
      stage = s.sprout.roots.stage === 'warn' ? 'warn' : 'active';
      k = s.sprout.roots.warnProgress;
    } else if (s.sprout.bloom.busy) {
      kind = 'bloomField';
      stage = s.sprout.bloom.stage === 'warn' ? 'warn' : 'active';
      k = s.sprout.bloom.warnProgress;
    } else if (s.summon) {
      kind = 'summon';
      k = Math.min(1, s.summon.time / Math.max(0.05, s.summon.attack.warn));
    } else if (s.projectile) {
      kind = s.projectile.attack.kind;
      stage = s.projectile.firing ? 'active' : 'warn';
      k = s.projectile.firing ? 1 : Math.min(1, s.projectile.time / Math.max(0.05, s.projectile.attack.warn));
    } else if (s.icefall.stage !== 'idle') {
      kind = 'icefall';
      stage = s.icefall.stage;
      k = s.icefall.warnProgress;
    } else if (s.pour.busy) {
      kind = 'pourLanes';
      stage = s.pour.stage === 'warn' ? 'warn' : 'active';
      k = stage === 'warn' ? Math.min(1, s.pour.time / Math.max(0.05, s.pour.attack!.warn)) : 1;
    } else if (s.hammer.busy) {
      kind = 'hammerfall';
      stage = s.hammer.stage === 'warn' ? 'warn' : 'active';
      k = s.hammer.warnProgress;
    } else if (s.burst.busy) {
      kind = 'heatBurst';
      stage = s.burst.stage === 'warn' ? 'warn' : 'active';
      k = s.burst.warnProgress;
    }
    const fresh = kind !== null && (kind !== this.attack || (stage !== this.attackStage) || k < this.attackProgress - 0.5);
    this.attack = kind;
    this.attackStage = stage;
    this.attackProgress = k;
    if (fresh) this.events.onAttack?.(kind!, stage);
  }
}
