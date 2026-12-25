// 攻擊時序（M3-01，WeaponMount 組件）：選攻擊 → 預警（windup）→ 出手（投射物連發或範圍重擊）→ 收招（recover）→ 冷卻。
//
// - 以固定步推進（與思考頻率無關），預警時間與畫面更新率無關（60／120／240 Hz 測試）。
// - 預警（TelegraphDef）：charge（槍口蓄力光，持續追蹤）、ground（地面範圍標記，位置在開始時決定）、
//   laser（雷射瞄準線：追蹤到 duration − lockTime 後鎖定，出手打鎖定的位置，玩家看到線停住就該閃）。
//   死亡、凍結、AI 關閉或玩家死亡時中止預警（cancel，不出手、冷卻照算一半）。
// - 投射物用 HostileBolts（物件池），weaponId 為 `${defId}:${attackId}`（外觀顏色、傷害來源）。
// - 範圍重擊：中心 = 自己腳下（target: 'self'）或預警開始時玩家腳下（'target'）；玩家水平距離在半徑內、
//   腳底高於中心不到 jumpClear、且中心到玩家之間沒有牆時受到傷害（中心 damage，邊緣 × edgeMult）。
// M3-02：
// - leap（跳撲）：預警時落點 = 玩家腳下（host.prepareLeap 修正到網格上、檢查路線），出手後 host.beginMotion 跳過去，
//   落地時以落點為中心做一次範圍重擊（同 slam 的判定）。
// - lob（拋射）：連發每一發由 Ordnance 沿拋物線飛向玩家腳下（預判 lead × 速度 × 飛行時間，± scatter），落點有地面標記。
// - dive（俯衝）：出手時鎖定瞄準點，host.beginMotion 直線衝過去（碰撞與傷害由 Enemy 處理）。
// - ward／deploy（支援能力）：交戰中即可（不需要看得到玩家），host.canUse 判斷有沒有對象，出手時 host.performAbility。
// - 傷害 × host.damageScale、散布 × host.spreadScale（難度）；收招時間與移動倍率可由 AttackDef 覆寫。
import { roleHex } from '@/fx/language/VisualLanguage';
import { isAbility, type AttackDef, type EnemyDef, type TelegraphKind } from '@/ai/EnemyDef';
import type { Ordnance } from '@/ai/Ordnance';
import type { HostileBolts } from '@/combat/HostileBolts';
import { createDamageInfo, type Damageable, type DamageInfo } from '@/combat/Damage';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import type { Rng } from '@/core/Rng';
import type { ConfigSchema } from '@/debug/DebugPanel';
import { QueryMask } from '@/physics/groups';
import type { Physics, Vec3Like } from '@/physics/Physics';

export interface AttackConfig {
  /** 出手後的收招時間（s；期間不能開始下一個攻擊）。 */
  recoverTime: number;
  /** 面向誤差小於這個角度才開始攻擊（度）。 */
  aimToleranceDeg: number;
  /** 確認玩家後第一次攻擊前的延遲（s，隨機範圍；避免一群敵人同時開火）。 */
  firstDelayMin: number;
  firstDelayMax: number;
  /** 預警與連發期間的移動速度倍率（依預警種類；連發用 firing）。 */
  moveMultCharge: number;
  moveMultGround: number;
  moveMultLaser: number;
  moveMultFiring: number;
  /** 預警中止時，冷卻的比例。 */
  cancelCooldownFraction: number;
}

export const ATTACK_CONFIG: AttackConfig = {
  recoverTime: 0.35,
  aimToleranceDeg: 25,
  firstDelayMin: 0.3,
  firstDelayMax: 1.1,
  moveMultCharge: 0.4,
  moveMultGround: 0,
  moveMultLaser: 0,
  moveMultFiring: 0.6,
  cancelCooldownFraction: 0.5,
};

export const ATTACK_PANEL: ConfigSchema<AttackConfig> = {
  recoverTime: { label: '收招時間 s', min: 0, max: 2, step: 0.05 },
  aimToleranceDeg: { label: '開火面向容許°', min: 1, max: 180, step: 1 },
  firstDelayMin: { label: '首次攻擊延遲（最短）s', min: 0, max: 5, step: 0.05 },
  firstDelayMax: { label: '首次攻擊延遲（最長）s', min: 0, max: 5, step: 0.05 },
  moveMultCharge: { label: '蓄力時移動倍率', min: 0, max: 1, step: 0.05 },
  moveMultGround: { label: '地面預警時移動倍率', min: 0, max: 1, step: 0.05 },
  moveMultLaser: { label: '雷射預警時移動倍率', min: 0, max: 1, step: 0.05 },
  moveMultFiring: { label: '連發時移動倍率', min: 0, max: 1, step: 0.05 },
  cancelCooldownFraction: { label: '中止後冷卻比例', min: 0, max: 1, step: 0.05 },
};

export type AttackPhase = 'idle' | 'windup' | 'firing' | 'recover';

/** 攻擊需要的敵人資訊（Enemy 實作）。 */
export interface AttackHost {
  readonly id: string;
  readonly def: EnemyDef;
  readonly rng: Rng;
  /** 腳底（地面）或中心（飛行）。 */
  readonly position: Readonly<Vec3Like>;
  /** 可以開始攻擊（存活、Brain 允許、看得到玩家、沒有凍結）。 */
  readonly canStartAttack: boolean;
  /** 正在進行的攻擊必須中止（死亡、凍結、AI 關閉）。 */
  readonly mustCancel: boolean;
  /** 到目標的距離（m）。 */
  readonly targetDistance: number;
  /** 槍口世界座標（寫入 out）。 */
  muzzle(attack: AttackDef, out: Vec3Like): Vec3Like;
  /** 面向與「自己 → p」水平方向的夾角（度）。 */
  facingError(p: Readonly<Vec3Like>): number;
  /** 可以開始支援能力（ward／deploy：交戰中即可）；省略 = 同 canStartAttack。 */
  readonly canStartAbility?: boolean;
  /** 這個攻擊目前可用（ward：有需要護盾的同伴；deploy：數量未滿）；省略 = 可用。 */
  canUse?(a: AttackDef): boolean;
  /** 跳撲：把落點（進來時是玩家腳下）修正到網格上並檢查路線；不可行時回傳 false。 */
  prepareLeap?(a: AttackDef, landing: Vec3Like): boolean;
  /** 開始位移攻擊（跳撲：落點；俯衝：瞄準點）。 */
  beginMotion?(a: AttackDef, target: Readonly<Vec3Like>): boolean;
  /** 位移攻擊進行中（跳撲在空中、俯衝中）。 */
  readonly motionBusy?: boolean;
  /** 支援能力出手（ward：加護盾；deploy：生成砲台）。 */
  performAbility?(a: AttackDef): void;
  /** 自爆後毀滅。 */
  selfDestruct?(a: AttackDef): void;
  /** 實際的發射點（槍口在牆後時退回身體；省略 = muzzle）。 */
  firePoint?(a: AttackDef, out: Vec3Like): Vec3Like;
  /** 難度倍率：傷害與散布（省略 = 1）。 */
  readonly damageScale?: number;
  readonly spreadScale?: number;
  /** 攻擊冷卻倍率（M3-03：精英的迅捷、狂暴；省略 = 1）。 */
  readonly cooldownScale?: number;
}

/** 攻擊需要的玩家與世界資訊（EnemyManager 提供；player 為 null 表示沒有玩家或已死亡）。 */
export interface AttackEnv {
  readonly physics: Physics | null;
  readonly bolts: HostileBolts;
  readonly bus: EventBus<GameEvents> | undefined;
  readonly player: {
    readonly center: Readonly<Vec3Like>;
    readonly feet: Readonly<Vec3Like>;
    readonly velocity: Readonly<Vec3Like>;
    readonly target: Damageable | null;
  } | null;
  readonly config: AttackConfig;
  /** 拋射物（M3-02；null = 沒有拋射攻擊）。 */
  readonly ordnance?: Ordnance | null;
}

const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });
const SLAM_INFO: DamageInfo = createDamageInfo();
const EV_TELEGRAPH: GameEvents['enemy:telegraph'] = { id: '', attackId: '', kind: 'charge', phase: 'start', position: v3(), duration: 0, radius: 0, sound: '' };
const EV_SLAM: GameEvents['enemy:slam'] = { id: '', attackId: '', position: v3(), radius: 0, hitPlayer: false };

export class AttackRunner {
  phase: AttackPhase = 'idle';
  current: AttackDef | null = null;
  /** 目前階段經過的時間（s）。 */
  phaseTime = 0;
  /** 雷射已鎖定。 */
  locked = false;
  /** 瞄準點（世界）與預警中心（槍口或地面中心）。 */
  readonly aim = v3();
  readonly origin = v3();
  /** 各攻擊的冷卻剩餘（s）與首次攻擊延遲。 */
  readonly cooldowns: number[];
  delay = 0;
  private shotsLeft = 0;
  private burstTimer = 0;
  /** 累計（測試、監看）。 */
  readonly stats = { started: 0, released: 0, cancelled: 0, shots: 0, slamHits: 0 };
  /** 最近一次出手的模擬時間（測試用：預警開始 → 出手的時間）。 */
  lastWindup = 0;
  private readonly muzzle = v3();
  private readonly dir = v3();
  private readonly weights: number[] = [];

  constructor(readonly def: EnemyDef) {
    this.cooldowns = def.attacks.map(() => 0);
  }

  get windupProgress(): number {
    const t = this.current?.telegraph;
    return this.phase === 'windup' && t ? Math.min(1, this.phaseTime / Math.max(1e-3, t.duration)) : 0;
  }

  get telegraphKind(): TelegraphKind | null {
    return this.phase === 'windup' ? (this.current?.telegraph?.kind ?? null) : null;
  }

  /** 這一步的移動倍率（預警、連發時放慢；AttackDef.moveMult ≥ 0 時覆寫）。 */
  moveMult(c: AttackConfig): number {
    if (this.phase !== 'firing' && this.phase !== 'windup') return 1;
    const own = this.current?.moveMult ?? -1;
    if (own >= 0) return own;
    if (this.phase === 'firing') return c.moveMultFiring;
    switch (this.current?.telegraph?.kind) {
      case 'charge':
        return c.moveMultCharge;
      case 'ground':
        return c.moveMultGround;
      case 'laser':
        return c.moveMultLaser;
      default:
        return 1;
    }
  }

  reset(): void {
    this.phase = 'idle';
    this.current = null;
    this.phaseTime = 0;
    this.locked = false;
    this.delay = 0;
    this.shotsLeft = 0;
    for (let i = 0; i < this.cooldowns.length; i++) this.cooldowns[i] = 0;
  }

  /** 首次攻擊延遲（確認玩家時呼叫）。 */
  armDelay(rng: Rng, c: AttackConfig): void {
    this.delay = Math.max(this.delay, rng.range(c.firstDelayMin, Math.max(c.firstDelayMin, c.firstDelayMax)));
  }

  step(dt: number, host: AttackHost, env: AttackEnv): void {
    for (let i = 0; i < this.cooldowns.length; i++) if (this.cooldowns[i]! > 0) this.cooldowns[i] = Math.max(0, this.cooldowns[i]! - dt);
    if (this.delay > 0) this.delay = Math.max(0, this.delay - dt);
    this.phaseTime += dt;
    const player = env.player;
    if (this.phase !== 'idle' && this.phase !== 'recover' && (host.mustCancel || !player)) {
      this.cancel(host, env);
      return;
    }
    switch (this.phase) {
      case 'idle':
        if (player && this.delay <= 0 && (host.canStartAttack || (host.canStartAbility ?? false))) this.tryStart(host, env);
        break;
      case 'windup': {
        const a = this.current!;
        const t = a.telegraph!;
        if (t.kind === 'laser') {
          if (!this.locked && this.phaseTime >= t.duration - t.lockTime) {
            this.locked = true;
            this.emitTelegraph(host, env, a, 'lock');
          }
          if (!this.locked) this.track(host, a, player!);
          host.muzzle(a, this.origin);
        } else if (t.kind === 'charge') {
          this.track(host, a, player!);
          host.muzzle(a, this.origin);
        }
        if (this.phaseTime >= t.duration) this.release(host, env);
        break;
      }
      case 'firing': {
        const a = this.current!;
        if (a.kind === 'leap' || a.kind === 'dive') {
          // 位移攻擊：等跳撲落地或俯衝結束（上限：預定時間 + 1 s，避免卡住）。
          const limit = (a.kind === 'leap' ? a.leapTime : a.diveTime) + 1;
          if (!(host.motionBusy ?? false) || this.phaseTime > limit) {
            if (a.kind === 'leap') {
              copyV(this.origin, host.position);
              this.slam(host, env, a);
            }
            this.enter('recover');
          }
          break;
        }
        this.burstTimer -= dt;
        while (this.shotsLeft > 0 && this.burstTimer <= 0) {
          if (!a.telegraph || a.telegraph.kind === 'charge') this.track(host, a, player!);
          this.fireOne(host, env, a);
          this.burstTimer += a.burstInterval;
        }
        if (this.shotsLeft <= 0) this.enter('recover');
        break;
      }
      case 'recover':
        if (this.phaseTime >= recoverOf(this.current, env.config)) {
          this.current = null;
          this.enter('idle');
        }
        break;
    }
  }

  /** 中止目前的攻擊（預警或連發）。 */
  cancel(host: AttackHost, env: AttackEnv): void {
    const a = this.current;
    if (!a || this.phase === 'idle') return;
    if (this.phase === 'windup' && a.telegraph) {
      this.stats.cancelled++;
      this.emitTelegraph(host, env, a, 'cancel');
    }
    const i = this.def.attacks.indexOf(a);
    if (i >= 0) this.cooldowns[i] = Math.max(this.cooldowns[i]!, a.cooldown * env.config.cancelCooldownFraction);
    this.current = null;
    this.shotsLeft = 0;
    this.enter('idle');
  }

  private enter(phase: AttackPhase): void {
    this.phase = phase;
    this.phaseTime = 0;
  }

  /** 選一個在距離內、冷卻好了的攻擊（權重隨機）。 */
  private tryStart(host: AttackHost, env: AttackEnv): void {
    const d = host.targetDistance;
    const attacks = this.def.attacks;
    const w = this.weights;
    w.length = 0;
    let total = 0;
    const canAttack = host.canStartAttack;
    const canAbility = host.canStartAbility ?? canAttack;
    for (let i = 0; i < attacks.length; i++) {
      const a = attacks[i]!;
      let ok = this.cooldowns[i]! <= 0 && d >= a.rangeMin && d <= a.rangeMax && (isAbility(a.kind) ? canAbility : canAttack);
      if (ok && host.canUse && !host.canUse(a)) ok = false;
      const wi = ok ? Math.max(0, a.weight) : 0;
      w.push(wi);
      total += wi;
    }
    if (!(total > 0)) return;
    let r = host.rng.range(0, total);
    let pick = 0;
    for (; pick < w.length - 1; pick++) {
      r -= w[pick]!;
      if (r < 0 && w[pick]! > 0) break;
    }
    if (!(w[pick]! > 0)) return;
    const a = attacks[pick]!;
    const player = env.player!;
    // 投射物、拋射、跳撲、俯衝要先轉向玩家；重擊與支援能力不用。
    const aimed = a.kind === 'projectile' || a.kind === 'lob' || a.kind === 'leap' || a.kind === 'dive';
    if (aimed && host.facingError(player.center) > env.config.aimToleranceDeg) return;
    if (a.kind === 'leap') {
      copyV(this.origin, player.feet);
      if (!host.prepareLeap || !host.prepareLeap(a, this.origin)) {
        // 落點不可行（牆、網格外）：稍後再試。
        this.cooldowns[pick] = Math.max(this.cooldowns[pick]!, 0.4);
        return;
      }
    }
    this.current = a;
    this.locked = false;
    this.stats.started++;
    this.track(host, a, player);
    if (a.kind === 'slam') {
      const c = a.target === 'target' ? player.feet : host.position;
      this.origin.x = c.x;
      this.origin.y = a.target === 'target' ? c.y : host.position.y;
      this.origin.z = c.z;
    } else if (a.kind !== 'leap') host.muzzle(a, this.origin);
    if (a.telegraph) {
      this.enter('windup');
      this.emitTelegraph(host, env, a, 'start');
    } else this.release(host, env);
  }

  /** 瞄準玩家（投射物依 lead 預判）。 */
  private track(host: AttackHost, a: AttackDef, player: NonNullable<AttackEnv['player']>): void {
    const c = player.center;
    let t = 0;
    if (a.kind === 'projectile' && a.lead > 0) {
      host.muzzle(a, this.muzzle);
      t = (Math.hypot(c.x - this.muzzle.x, c.y - this.muzzle.y, c.z - this.muzzle.z) / Math.max(1, a.projectileSpeed)) * a.lead;
    }
    this.aim.x = c.x + player.velocity.x * t;
    this.aim.y = c.y + player.velocity.y * t * 0.5;
    this.aim.z = c.z + player.velocity.z * t;
  }

  private release(host: AttackHost, env: AttackEnv): void {
    const a = this.current!;
    this.stats.released++;
    this.lastWindup = this.phase === 'windup' ? this.phaseTime : 0;
    if (a.telegraph) this.emitTelegraph(host, env, a, 'release');
    const i = this.def.attacks.indexOf(a);
    if (i >= 0) this.cooldowns[i] = a.cooldown * (host.cooldownScale ?? 1);
    if (a.kind === 'slam') {
      this.slam(host, env, a);
      this.enter('recover');
      if (a.selfDestruct) host.selfDestruct?.(a);
      return;
    }
    if (a.kind === 'ward' || a.kind === 'deploy') {
      host.performAbility?.(a);
      this.enter('recover');
      return;
    }
    if (a.kind === 'leap' || a.kind === 'dive') {
      const target = a.kind === 'leap' ? this.origin : this.aim;
      const ok = host.beginMotion ? host.beginMotion(a, target) : false;
      this.enter(ok ? 'firing' : 'recover');
      return;
    }
    this.shotsLeft = Math.max(1, Math.floor(a.burst));
    this.burstTimer = 0;
    this.enter('firing');
    // 第一發立刻射出（同一步）。
    this.fireOne(host, env, a);
    this.burstTimer = a.burstInterval;
    if (this.shotsLeft <= 0) this.enter('recover');
  }

  private fireOne(host: AttackHost, env: AttackEnv, a: AttackDef): void {
    this.shotsLeft--;
    this.stats.shots++;
    const m = host.firePoint ? host.firePoint(a, this.muzzle) : host.muzzle(a, this.muzzle);
    if (a.kind === 'lob') {
      this.launchShell(host, env, a, m);
      return;
    }
    const d = this.dir;
    d.x = this.aim.x - m.x;
    d.y = this.aim.y - m.y;
    d.z = this.aim.z - m.z;
    const l = Math.hypot(d.x, d.y, d.z);
    if (l < 1e-6) return;
    d.x /= l;
    d.y /= l;
    d.z /= l;
    applySpread(d, a.spreadDeg * (host.spreadScale ?? 1), host.rng);
    env.bolts.spawn(host.id, m, d, a.projectileSpeed, a.damage * (host.damageScale ?? 1), a.projectileRadius, a.projectileLifetime, weaponIdOf(this.def, a), a.fireSound);
  }

  /** 拋射一發：落點 = 玩家腳下 + 預判 + 散布（散布 × 難度的散布倍率）。 */
  private launchShell(host: AttackHost, env: AttackEnv, a: AttackDef, from: Readonly<Vec3Like>): void {
    const ord = env.ordnance;
    const player = env.player;
    if (!ord || !player) return;
    const to = this.dir;
    const lead = Math.max(0, a.lead) * a.lobTime;
    to.x = player.feet.x + player.velocity.x * lead;
    to.y = player.feet.y;
    to.z = player.feet.z + player.velocity.z * lead;
    const sc = a.scatter * (host.spreadScale ?? 1);
    if (sc > 0) {
      const ang = host.rng.range(0, Math.PI * 2);
      const r = sc * Math.sqrt(host.rng.float());
      to.x += Math.cos(ang) * r;
      to.z += Math.sin(ang) * r;
    }
    ord.launch({
      source: host.id,
      weaponId: weaponIdOf(this.def, a),
      from,
      to,
      flightTime: a.lobTime,
      fuse: a.fuse,
      damage: a.damage * (host.damageScale ?? 1),
      radius: a.radius,
      edgeMult: a.edgeMult,
      color: a.telegraph?.color ?? this.def.visual.boltColor ?? roleHex('threat'),
      size: Math.max(0.12, a.projectileRadius),
      trail: a.trail,
    });
  }

  private slam(host: AttackHost, env: AttackEnv, a: AttackDef): void {
    const player = env.player;
    const c = this.origin;
    let hit = false;
    if (player && player.target && player.target.alive) {
      const f = player.feet;
      const dh = Math.hypot(f.x - c.x, f.z - c.z);
      const above = f.y - c.y;
      if (dh <= a.radius && above < a.jumpClear && above > -2) {
        // 牆後不受傷：中心上方 0.6 m → 玩家中心。
        const from = this.muzzle;
        from.x = c.x;
        from.y = c.y + 0.6;
        from.z = c.z;
        const pc = player.center;
        const dir = this.dir;
        dir.x = pc.x - from.x;
        dir.y = pc.y - from.y;
        dir.z = pc.z - from.z;
        const dl = Math.hypot(dir.x, dir.y, dir.z);
        const blocked = env.physics && dl > 1e-3 ? env.physics.raycast(from, dir, dl, QueryMask.world) !== null : false;
        if (!blocked) {
          hit = true;
          this.stats.slamHits++;
          const info = SLAM_INFO;
          info.amount = a.damage * (host.damageScale ?? 1) * slamFalloff(dh, a.radius, a.edgeMult);
          info.isCrit = false;
          copyV(info.point, pc);
          const nl = dl > 1e-6 ? dl : 1;
          info.dir.x = dir.x / nl;
          info.dir.y = dir.y / nl;
          info.dir.z = dir.z / nl;
          info.normal.x = -info.dir.x;
          info.normal.y = -info.dir.y;
          info.normal.z = -info.dir.z;
          info.source = host.id;
          info.weaponId = weaponIdOf(this.def, a);
          info.isKill = false;
          info.target = player.target;
          info.zone = 'body';
          info.kind = a.kind === 'leap' ? 'melee' : 'splash';
          info.shotId = 0;
          info.distance = dl;
          info.element = null;
          info.layer = null;
          const out = player.target.applyDamage(info);
          info.isKill = out.killed;
          env.bus?.emit('combat:damage', info);
        }
      }
    }
    const ev = EV_SLAM;
    ev.id = host.id;
    ev.attackId = a.id;
    copyV(ev.position, c);
    ev.radius = a.radius;
    ev.hitPlayer = hit;
    env.bus?.emit('enemy:slam', ev);
  }

  private emitTelegraph(host: AttackHost, env: AttackEnv, a: AttackDef, phase: GameEvents['enemy:telegraph']['phase']): void {
    const bus = env.bus;
    if (!bus || !a.telegraph) return;
    const ev = EV_TELEGRAPH;
    ev.id = host.id;
    ev.attackId = a.id;
    ev.kind = a.telegraph.kind;
    ev.phase = phase;
    copyV(ev.position, this.origin);
    ev.duration = a.telegraph.duration;
    ev.radius = a.kind === 'slam' || a.kind === 'leap' ? a.radius : 0;
    ev.sound = a.telegraph.sound ?? '';
    bus.emit('enemy:telegraph', ev);
  }
}

/** 收招時間：AttackDef.recover ≥ 0 時用自己的，否則用全域設定。 */
export function recoverOf(a: Readonly<AttackDef> | null, c: Readonly<AttackConfig>): number {
  return a && a.recover >= 0 ? a.recover : c.recoverTime;
}

/** 範圍重擊的傷害倍率：中心 1，邊緣 edgeMult，中間線性。 */
export function slamFalloff(d: number, radius: number, edgeMult: number): number {
  if (!(radius > 0)) return 1;
  const t = Math.min(1, Math.max(0, d / radius));
  return 1 + (edgeMult - 1) * t;
}

export function weaponIdOf(def: EnemyDef, a: AttackDef): string {
  return `${def.id}:${a.id}`;
}

/** 在 d（單位向量）周圍 spreadDeg 半角的圓錐內隨機偏移（原地修改）。 */
export function applySpread(d: Vec3Like, spreadDeg: number, rng: Rng): void {
  if (!(spreadDeg > 0)) return;
  const max = (spreadDeg * Math.PI) / 180;
  const ang = max * Math.sqrt(rng.float());
  const rot = rng.range(0, Math.PI * 2);
  // 正交基底。
  let ux = 0;
  let uy = 1;
  let uz = 0;
  if (Math.abs(d.y) > 0.9) {
    ux = 1;
    uy = 0;
  }
  // a = normalize(u × d)，b = d × a。
  let ax = uy * d.z - uz * d.y;
  let ay = uz * d.x - ux * d.z;
  let az = ux * d.y - uy * d.x;
  const al = Math.hypot(ax, ay, az) || 1;
  ax /= al;
  ay /= al;
  az /= al;
  const bx = d.y * az - d.z * ay;
  const by = d.z * ax - d.x * az;
  const bz = d.x * ay - d.y * ax;
  const s = Math.sin(ang);
  const c = Math.cos(ang);
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  const x = d.x * c + (ax * cr + bx * sr) * s;
  const y = d.y * c + (ay * cr + by * sr) * s;
  const z = d.z * c + (az * cr + bz * sr) * s;
  const l = Math.hypot(x, y, z) || 1;
  d.x = x / l;
  d.y = y / l;
  d.z = z / l;
}

function copyV(dst: Vec3Like, src: Readonly<Vec3Like>): void {
  dst.x = src.x;
  dst.y = src.y;
  dst.z = src.z;
}
