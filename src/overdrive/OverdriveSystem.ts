// 超載系統（M5-02）：充能、啟動（X）與三種核心。
//
// - 順序在武器之前（SystemOrder.weapons − 1）：按下的同一步武器就超頻。所有計時用玩家的固定步長（不受緩流影響）。
// - 時間緩流：只把「世界」系統的 timeScale 設為 slow.scale（setTimeScale；受影響的系統由 overdrive/setup.ts 列出），
//   不改固定步長，也不改玩家、武器、投射物與手雷的 dt。結束、死亡、換關卡、返回標題、結算、重新開始一律還原為 1。
// - 武器超頻：applyWeaponMods 寫入射速倍率與 freeAmmo（射擊不動彈匣、備彈與熱量），結束後彈藥就是啟動前的狀態，不需要還原。
// - 軌道打擊：標記瞄準的地面，預警後依序轟炸；落點在啟動時就決定（種子化亂數、逐點檢查牆與地面）。最後一發落下前算生效中。
// - 充能：見 OverdriveConfig。生效中不充能。
import type { DamageInfo, Damageable } from '@/combat/Damage';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type GameSystem } from '@/core/Game';
import { Rng } from '@/core/Rng';
import { GRENADE_WEAPON_PREFIX } from '@/grenades/GrenadeConfig';
import { wasPressed, type InputFrame } from '@/input/InputFrame';
import { levelScale } from '@/loot/tables/config';
import { OVERDRIVE_CONFIG, OVERDRIVE_WEAPON_PREFIX, overdriveType, type OverdriveConfig, type OverdriveTypeDef } from '@/overdrive/OverdriveConfig';
import { QueryMask } from '@/physics/groups';
import type { Physics, Vec3Like } from '@/physics/Physics';
import type { PlayerStats } from '@/stats/PlayerStats';
import type { Ballistics, ShotContext } from '@/weapons/Ballistics';
import type { WeaponMods } from '@/weapons/Weapon';
import type { WeaponDef } from '@/weapons/WeaponDef';

export interface OverdriveSystemOptions {
  physics: Physics;
  ballistics: Ballistics;
  stats: PlayerStats;
  getFrame: () => Readonly<InputFrame>;
  /** 存活且可操作的玩家眼睛位置；null 時不能啟動。 */
  getEye: () => Readonly<Vec3Like> | null;
  /** 裝備中的超載核心；null = 制式超頻（等級 1）。 */
  getItem: () => { readonly variant?: string | undefined; readonly itemLevel: number } | null;
  /** 目前武器與手雷模組的物品等級（充能的基準）。 */
  weaponLevel: () => number;
  grenadeLevel: () => number;
  /** 玩家自己的受擊目標（自傷不充能）。 */
  getSelf?: () => Damageable | null;
  /** 設定世界時間倍率（1 = 正常）。 */
  setTimeScale: (scale: number) => void;
  bus?: EventBus<GameEvents> | undefined;
  config?: OverdriveConfig;
}

export interface OrbitalShell {
  readonly position: Vec3Like;
  /** 落下的時間（啟動後幾秒）。 */
  at: number;
  done: boolean;
}

type Phase = GameEvents['player:overdrive']['phase'];
type Reason = GameEvents['player:overdrive']['reason'];

const MAX_SHELLS = 24;
const UP = { x: 0, y: 1, z: 0 };
const DOWN = { x: 0, y: -1, z: 0 };
const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });
const copy = (a: Vec3Like, b: Readonly<Vec3Like>): void => {
  a.x = b.x;
  a.y = b.y;
  a.z = b.z;
};

export class OverdriveSystem implements GameSystem {
  readonly name = 'overdrive';
  readonly order = SystemOrder.weapons - 1;
  readonly config: OverdriveConfig;
  /** 充能（0–1）。 */
  charge = 0;
  active = false;
  /** 生效中的類型（啟動時決定，途中換核心不影響）。 */
  current: OverdriveTypeDef;
  /** 生效的經過時間與總時間（s）。 */
  elapsed = 0;
  duration = 0;
  /** 目前的世界時間倍率。 */
  timeScale = 1;
  /** 軌道打擊：中心、危險半徑、預警時間與每發的威力。 */
  readonly strike = { center: v3(), radius: 0, delay: 0, blastRadius: 0, damage: 0, selfDamageMult: 0, minMult: 0.4 };
  /** 砲彈（前 shellCount 筆有效）。 */
  readonly shells: OrbitalShell[] = Array.from({ length: MAX_SHELLS }, () => ({ position: v3(), at: 0, done: true }));
  shellCount = 0;
  readonly stats = { activations: 0, shells: 0 };
  private rateMult = 1;
  private shotSeq = 0;
  private readonly rng = new Rng('shardwake:overdrive');
  private readonly rngStart = this.rng.getState();
  private readonly dir = v3();
  private readonly tmp = v3();
  private readonly tmpB = v3();
  private readonly shot: ShotContext = { shotId: 0, weaponId: '', source: 'player', def: null as unknown as WeaponDef, perks: [], perkCtx: null, stats: null, element: null };
  private readonly blast: NonNullable<WeaponDef['projectile']> = {
    speed: 1,
    gravity: 0,
    radius: 0,
    lifetime: 1,
    splashRadius: 0,
    splashDamage: 0,
    splashMinMult: 0.4,
    selfKnockback: 4,
    selfDamageMult: 0,
  };
  private readonly ev: GameEvents['player:overdrive'] = { phase: 'ready', type: '', natural: false, reason: '', position: v3() };
  private readonly offs: (() => void)[] = [];

  constructor(private readonly options: OverdriveSystemOptions) {
    this.config = options.config ?? OVERDRIVE_CONFIG;
    this.current = this.type;
    const bus = options.bus;
    if (bus) {
      this.offs.push(
        bus.on('combat:damage', (info) => this.onDamage(info)),
        bus.on('player:died', () => this.cancel()),
        bus.on('level:unloaded', () => this.reset()),
        bus.on('game:mode', ({ to }) => {
          if (to === 'title') this.reset();
        }),
      );
    }
  }

  /** 裝備中的類型。 */
  get type(): OverdriveTypeDef {
    return overdriveType(this.options.getItem()?.variant);
  }

  get ready(): boolean {
    return !this.active && this.charge >= 1;
  }

  get remaining(): number {
    return this.active ? Math.max(0, this.duration - this.elapsed) : 0;
  }

  /** 增加充能（生效中無效）。 */
  addCharge(fraction: number): void {
    if (this.active || !(fraction > 0) || this.charge >= 1) return;
    this.charge = Math.min(1, this.charge + fraction);
    if (this.charge >= 1 - 1e-9) {
      this.charge = 1;
      this.emit('ready', this.type.id, this.strike.center);
    }
  }

  /** 一筆傷害的充能量（不含「生效中不充能」的限制）。 */
  gainOf(info: Readonly<Pick<DamageInfo, 'amount' | 'source' | 'weaponId' | 'target'>>): number {
    if (info.source !== 'player' || !(info.amount > 0) || info.weaponId.startsWith(OVERDRIVE_WEAPON_PREFIX)) return 0;
    const self = this.options.getSelf?.() ?? null;
    if (self && info.target === self) return 0;
    const c = this.config;
    const grenade = info.weaponId.startsWith(GRENADE_WEAPON_PREFIX);
    const level = grenade ? this.options.grenadeLevel() : this.options.weaponLevel();
    const raw = info.amount / Math.max(1, c.chargeDamage * levelScale(level));
    return Math.min(c.maxGainPerHit, raw) * (grenade ? c.grenadeMult : 1) * this.options.stats.get('overdriveCharge');
  }

  private onDamage(info: Readonly<DamageInfo>): void {
    if (!this.active) this.addCharge(this.gainOf(info));
  }

  /** 武器修正（PerkHost.weaponMods 的最後一步）。 */
  applyWeaponMods(out: WeaponMods): void {
    if (!this.active || this.current.kind !== 'rate') return;
    out.rate *= this.rateMult;
    out.freeAmmo = true;
  }

  /** 啟動；充能不足、沒有玩家或沒有可標記的地面時回傳 false（不消耗充能）。 */
  activate(): boolean {
    const eye = this.options.getEye();
    if (!eye || this.active) return false;
    const type = this.type;
    if (this.charge < 1) {
      this.emit('denied', type.id, eye, false, 'charge');
      return false;
    }
    const power = this.options.stats.get('overdrivePower');
    const longer = this.options.stats.get('overdriveDuration');
    if (type.strike) {
      if (!this.aimStrike(type.strike, eye, power, longer)) {
        this.emit('denied', type.id, eye, false, 'target');
        return false;
      }
    } else this.duration = type.duration * longer;
    this.charge = 0;
    this.active = true;
    this.current = type;
    this.elapsed = 0;
    this.rateMult = 1 + (type.rate?.bonus ?? 0) * power;
    if (type.slow) this.setScale(Math.max(type.slow.minScale, type.slow.scale / power));
    this.stats.activations++;
    this.emit('start', type.id, type.strike ? this.strike.center : eye);
    return true;
  }

  /** 中斷（死亡、結算）：立刻還原，不算自然結束。 */
  cancel(): void {
    if (this.active) this.finish(false);
    else this.setScale(1);
  }

  /** 全部重設（換關卡、返回標題、重新開始）：還原時間、清除充能。 */
  reset(): void {
    this.cancel();
    this.charge = 0;
    this.rng.setState(this.rngStart);
  }

  private finish(natural: boolean): void {
    this.active = false;
    this.elapsed = 0;
    this.duration = 0;
    this.shellCount = 0;
    this.setScale(1);
    this.emit('end', this.current.id, this.strike.center, natural);
  }

  private setScale(scale: number): void {
    this.timeScale = scale;
    this.options.setTimeScale(scale);
  }

  // ── 系統 ─────────────────────────────────────────────

  fixedUpdate(dt: number): void {
    this.step(dt);
  }

  step(dt: number): void {
    if (!(dt > 0)) return;
    if (this.active) {
      this.elapsed += dt;
      if (this.current.strike) this.stepStrike();
      if (this.active && this.elapsed >= this.duration - 1e-9) this.finish(true);
    }
    if (wasPressed(this.options.getFrame(), 'overdrive')) this.activate();
  }

  // ── 軌道打擊 ───────────────────────────────────────────

  /** 找標記點並排定砲彈；找不到地面回傳 false。 */
  private aimStrike(s: Readonly<NonNullable<OverdriveTypeDef['strike']>>, eye: Readonly<Vec3Like>, power: number, longer: number): boolean {
    const ph = this.options.physics;
    const f = this.options.getFrame();
    const d = this.dir;
    const cp = Math.cos(f.pitch);
    d.x = -Math.sin(f.yaw) * cp;
    d.y = Math.sin(f.pitch);
    d.z = -Math.cos(f.yaw) * cp;
    const hit = ph.raycast(eye, d, s.range, QueryMask.world);
    const p = this.tmp;
    if (hit) {
      p.x = hit.point.x + hit.normal.x * 0.4;
      p.y = hit.point.y + hit.normal.y * 0.4;
      p.z = hit.point.z + hit.normal.z * 0.4;
    } else {
      p.x = eye.x + d.x * s.range;
      p.y = eye.y + d.y * s.range;
      p.z = eye.z + d.z * s.range;
    }
    const ground = ph.raycast(p, DOWN, 60, QueryMask.world);
    if (!ground || ground.normal.y < 0.4) return false;
    const k = this.strike;
    copy(k.center, ground.point);
    k.radius = s.spread + s.blastRadius;
    k.delay = s.delay;
    k.blastRadius = s.blastRadius;
    k.minMult = s.minMult;
    k.damage = s.damage * power * levelScale(this.options.getItem()?.itemLevel ?? 1);
    k.selfDamageMult = k.damage > 0 ? (s.selfDamageMult * s.damage) / k.damage : 0;
    const count = Math.max(1, Math.min(MAX_SHELLS, Math.round(s.shells * longer)));
    this.shellCount = count;
    for (let i = 0; i < count; i++) {
      const shell = this.shells[i]!;
      const a = this.rng.float() * Math.PI * 2;
      const r = s.spread * Math.sqrt(this.rng.float());
      // 第一發落在標記中心。
      this.placeShell(k.center, i === 0 ? 0 : Math.cos(a) * r, i === 0 ? 0 : Math.sin(a) * r, shell.position);
      shell.at = s.delay + i * s.interval;
      shell.done = false;
    }
    this.duration = s.delay + (count - 1) * s.interval + 0.05;
    return true;
  }

  /** 從中心水平走到落點（被牆擋住就停在牆前），再往下找地面；外側沒有地面時改落在中心。 */
  private placeShell(center: Readonly<Vec3Like>, dx: number, dz: number, out: Vec3Like): void {
    copy(out, center);
    let dist = Math.hypot(dx, dz);
    if (dist < 1e-3) return;
    const ph = this.options.physics;
    const from = this.tmpB;
    from.x = center.x;
    from.y = center.y + 1.2;
    from.z = center.z;
    const d = this.dir;
    d.x = dx / dist;
    d.y = 0;
    d.z = dz / dist;
    const wall = ph.raycast(from, d, dist + 0.3, QueryMask.world);
    if (wall) dist = Math.max(0, wall.distance - 0.3);
    from.x += d.x * dist;
    from.z += d.z * dist;
    const ground = ph.raycast(from, DOWN, 5, QueryMask.world);
    if (ground && ground.normal.y > 0.3) copy(out, ground.point);
  }

  private stepStrike(): void {
    for (let i = 0; i < this.shellCount; i++) {
      const shell = this.shells[i]!;
      if (shell.done || this.elapsed < shell.at - 1e-9) continue;
      shell.done = true;
      const k = this.strike;
      const pd = this.blast;
      pd.splashRadius = k.blastRadius;
      pd.splashDamage = k.damage;
      pd.splashMinMult = k.minMult;
      pd.selfDamageMult = k.selfDamageMult;
      this.shot.shotId = -2_000_000 - ++this.shotSeq;
      this.shot.weaponId = OVERDRIVE_WEAPON_PREFIX + this.current.id;
      this.stats.shells++;
      this.emit('shell', this.current.id, shell.position);
      this.options.ballistics.explode(shell.position, UP, k.blastRadius, pd, this.shot);
      // 自傷致死會中斷（shellCount 歸零）。
      if (!this.active) return;
    }
  }

  private emit(phase: Phase, type: string, at: Readonly<Vec3Like>, natural = false, reason: Reason = ''): void {
    const bus = this.options.bus;
    if (!bus) return;
    const e = this.ev;
    e.phase = phase;
    e.type = type;
    e.natural = natural;
    e.reason = reason;
    copy(e.position, at);
    bus.emit('player:overdrive', e);
  }

  dispose(): void {
    for (const off of this.offs.splice(0)) off();
    this.cancel();
  }
}
