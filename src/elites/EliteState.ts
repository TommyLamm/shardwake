// 精英的行為型詞綴（M3-03）：每個精英一個 EliteState（Enemy.elite），在 Enemy 的固定步與受傷時呼叫。
//
//   再生     停止受傷 regen.delay 秒後每秒回復 regen.rate × 最大機體。
//   反射護盾 off（offTime）→ warn（warnTime，色環閃爍、警示音）→ on（onTime，受到的傷害 × damageMult，
//            並把 fraction × 原始傷害反射給玩家，每秒最多 maxPerSecond）→ off。只在交戰中循環。
//   狂暴     機體 ≤ threshold 時（一次）寫入敵人數值的 buff 來源 'elite:berserk'：傷害、速度、冷卻倍率；發事件（吼聲、閃光）。
//   傳送     交戰中每 intervalMin–intervalMax 秒、或 burstWindow 內受到 ≥ burstFraction × 最大機體的傷害時：
//            在玩家周圍 distMin–distMax、離玩家 ≥ minPlayerDistance、看得到玩家的導航網格點選落點 →
//            warn（warnTime，起點蓄力光 + 落點地面標記，期間不攻擊、不移動）→ 傳送。
//   死亡爆炸、分裂：在 EnemyManager.onKilled（需要拋射物與生成）。電磁脈衝：elites/EliteEffects（玩家數值）。
import type { Enemy } from '@/ai/Enemy';
import { GroundLocomotion } from '@/ai/locomotion';
import type { Vec3Like } from '@/physics/Physics';
import type { DamageInfo } from '@/combat/Damage';
import { ELITE_BEHAVIOR, type EliteAffixId, type EliteBehaviorConfig } from '@/elites/EliteAffixes';

export type ReflectPhase = 'off' | 'warn' | 'on';
export type BlinkPhase = 'idle' | 'warn';
export type EliteEventKind = 'reflect' | 'berserk' | 'blink' | 'volatile' | 'split' | 'emp';
export type EliteEventPhase = 'warn' | 'start' | 'end';

/** EliteState 需要的世界（EnemyManager 實作，經由 Enemy.world）。 */
export interface EliteWorld {
  /** 反射護盾把傷害反射給玩家。 */
  reflectToPlayer(e: Enemy, amount: number): void;
  /** 事件（特效、音效、HUD）。 */
  onEliteEvent(e: Enemy, kind: EliteEventKind, phase: EliteEventPhase, at?: Readonly<Vec3Like>): void;
}

const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });

export class EliteState {
  readonly affixes: readonly EliteAffixId[];
  private readonly set: ReadonlySet<EliteAffixId>;
  reflect: ReflectPhase = 'off';
  reflectTimer = 0;
  /** 反射的額度（每秒回復 maxPerSecond，上限 maxPerSecond）。 */
  private reflectBudget = 0;
  berserk = false;
  blink: BlinkPhase = 'idle';
  blinkTimer = 0;
  readonly blinkTarget = v3();
  private nextBlink = 0;
  /** 最近受到的傷害（指數衰減，時間常數 burstWindow）。 */
  private burst = 0;
  /** 累計（測試、監看）。 */
  readonly stats = { regen: 0, reflected: 0, blinks: 0, reflectCycles: 0 };
  private readonly tmp = v3();
  private readonly cand = v3();

  constructor(
    private readonly host: Enemy,
    affixes: readonly EliteAffixId[],
    readonly config: EliteBehaviorConfig = ELITE_BEHAVIOR,
  ) {
    this.affixes = [...affixes];
    this.set = new Set(this.affixes);
    const r = config.reflect;
    this.reflectTimer = r.offTime * host.rng.range(0.4, 1);
    this.reflectBudget = r.maxPerSecond;
    this.nextBlink = host.rng.range(config.blink.intervalMin, Math.max(config.blink.intervalMin, config.blink.intervalMax));
  }

  has(id: EliteAffixId): boolean {
    return this.set.has(id);
  }

  /** 傳送預警中（不攻擊、不移動）。 */
  get busy(): boolean {
    return this.blink === 'warn';
  }

  private get world(): EliteWorld {
    return this.host.world as unknown as EliteWorld;
  }

  /** 固定步（存活時）。 */
  step(dt: number): void {
    const e = this.host;
    const c = this.config;
    const combat = e.perception.detected;
    if (this.has('regen') && e.sinceDamage >= c.regen.delay && e.hull < e.maxHull) {
      const add = Math.min(e.maxHull - e.hull, e.maxHull * Math.max(0, c.regen.rate) * dt);
      e.hull += add;
      this.stats.regen += add;
    }
    if (this.has('reflect')) this.stepReflect(dt, combat);
    if (this.has('blink')) this.stepBlink(dt, combat);
    if (this.burst > 0) this.burst *= Math.exp(-dt / Math.max(0.05, c.blink.burstWindow));
  }

  private stepReflect(dt: number, combat: boolean): void {
    const r = this.config.reflect;
    this.reflectBudget = Math.min(r.maxPerSecond, this.reflectBudget + r.maxPerSecond * dt);
    this.reflectTimer -= dt;
    if (this.reflect === 'off') {
      if (this.reflectTimer <= 0 && combat) {
        this.reflect = 'warn';
        this.reflectTimer = Math.max(0.05, r.warnTime);
        this.world.onEliteEvent(this.host, 'reflect', 'warn');
      }
    } else if (this.reflect === 'warn') {
      if (this.reflectTimer <= 0) {
        this.reflect = 'on';
        this.reflectTimer = Math.max(0.1, r.onTime);
        this.stats.reflectCycles++;
        this.world.onEliteEvent(this.host, 'reflect', 'start');
      }
    } else if (this.reflectTimer <= 0) {
      this.reflect = 'off';
      this.reflectTimer = Math.max(0.1, r.offTime);
      this.world.onEliteEvent(this.host, 'reflect', 'end');
    }
  }

  private stepBlink(dt: number, combat: boolean): void {
    const e = this.host;
    const b = this.config.blink;
    if (this.blink === 'warn') {
      this.blinkTimer -= dt;
      e.stop();
      if (this.blinkTimer <= 0) {
        this.blink = 'idle';
        if (e.loco.teleport(this.blinkTarget)) {
          this.stats.blinks++;
          // 重新進入交戰（重選位置）；不重設撤退旗標。
          if (e.perception.detected) e.brain.machine.go('combat.engage', true);
          this.world.onEliteEvent(e, 'blink', 'start', this.blinkTarget);
        }
        this.nextBlink = e.rng.range(b.intervalMin, Math.max(b.intervalMin, b.intervalMax));
        this.burst = 0;
      }
      return;
    }
    if (!combat) return;
    this.nextBlink -= dt;
    const burst = this.burst >= b.burstFraction * e.maxHull;
    if ((this.nextBlink > 0 && !burst) || e.motionBusy || e.attacks.phase === 'windup' || e.attacks.phase === 'firing') return;
    if (this.pickBlinkTarget(this.blinkTarget)) {
      this.blink = 'warn';
      this.blinkTimer = Math.max(0.1, b.warnTime);
      e.attacks.cancel(e, e.world.attackEnv);
      e.stop();
      this.world.onEliteEvent(e, 'blink', 'warn', this.blinkTarget);
    } else this.nextBlink = 1; // 找不到落點：1 秒後再試。
  }

  /** 傳送落點：玩家周圍、看得到玩家、在導航網格上、離玩家與自己夠遠。 */
  pickBlinkTarget(out: Vec3Like): boolean {
    const e = this.host;
    const pl = e.world.player;
    if (!pl || !(e.loco instanceof GroundLocomotion)) return false;
    const b = this.config.blink;
    const nav = e.world.nav;
    const p = e.position;
    const base = Math.atan2(p.z - pl.feet.z, p.x - pl.feet.x);
    const c = this.cand;
    const snap = this.tmp;
    for (let i = 0; i < 10; i++) {
      const ang = base + e.rng.sign() * e.rng.range(0.9, 2.4);
      const d = e.rng.range(b.distMin, Math.max(b.distMin, b.distMax));
      c.x = pl.feet.x + Math.cos(ang) * d;
      c.y = pl.feet.y;
      c.z = pl.feet.z + Math.sin(ang) * d;
      if (!nav.closestPoint(c, snap)) continue;
      if (Math.hypot(snap.x - c.x, snap.z - c.z) > 1.5) continue;
      const footY = snap.y - nav.config.cellHeight;
      if (Math.abs(footY - pl.feet.y) > 3) continue;
      if (Math.hypot(snap.x - pl.feet.x, snap.z - pl.feet.z) < b.minPlayerDistance) continue;
      if (Math.hypot(snap.x - p.x, snap.z - p.z) < 4) continue;
      c.x = snap.x;
      c.y = footY + e.def.perception.eyeHeight * e.sizeScale;
      c.z = snap.z;
      if (!e.world.lineOfSight(c, pl.eye)) continue;
      out.x = snap.x;
      out.y = footY;
      out.z = snap.z;
      return true;
    }
    return false;
  }

  /** 受到傷害前（反射護盾）：回傳修正後的傷害。 */
  incoming(info: Readonly<DamageInfo>, raw: number): number {
    if (this.reflect !== 'on' || !this.has('reflect')) return raw;
    const r = this.config.reflect;
    if (info.source === 'player' && info.kind !== 'status' && raw > 0) {
      const amount = Math.min(this.reflectBudget, raw * Math.max(0, r.fraction));
      if (amount > 0.01) {
        this.reflectBudget -= amount;
        this.stats.reflected += amount;
        this.world.reflectToPlayer(this.host, amount);
      }
    }
    return raw * Math.max(0, r.damageMult);
  }

  /** 受到傷害後（沒有死亡時）：狂暴、傳送的重創判定。 */
  afterDamage(amount: number): void {
    const e = this.host;
    if (amount > 0) this.burst += amount;
    if (this.has('berserk') && !this.berserk && e.healthFraction <= this.config.berserk.threshold) {
      this.berserk = true;
      const k = this.config.berserk;
      e.stats.setSource('elite:berserk', 'buff', [
        { stat: 'damage', mul: k.damageMult },
        { stat: 'speed', mul: k.speedMult },
        { stat: 'cooldown', mul: k.cooldownMult },
      ]);
      this.world.onEliteEvent(e, 'berserk', 'start');
    }
  }
}
