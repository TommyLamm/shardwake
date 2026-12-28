// 敵人實體（M3-01）：把組件接在一起——Health（DefensePools + 機體）、Perception、Locomotion、WeaponMount（AttackRunner）、Brain。
// 實作 Damageable（受擊範圍在 ENEMY 群組，以 registerHitbox 標記部位；玩家的 hitscan、投射物、範圍傷害、狀態效果都直接適用）。
//
// 更新分兩種頻率：
//   step(dt)   每個固定步（120 Hz）：移動結果、轉向、攻擊時序、受擊範圍跟隨、護盾回復、死亡計時。
//   think(dt)  思考頻率（近處 30 Hz、遠處 10 Hz，EnemyManager 錯開排程）：感知與決策（Brain）。
//
// M3-02：難度倍率（scale：血量、傷害、速度、反應、散布）、正面能量盾（frontShield，從正面打來的傷害打折、發 enemy:blocked）、
// 織網者的護盾（ward：暫時提高護盾上限並補上，施放者被擊毀時移除）、跳撲與俯衝（beginMotion）、支援能力（performAbility）、
// 自爆與停機（killSelf：不掉落、不算玩家擊殺）、壽命（lifetime）、固定式（stationary）。
// M3-03：敵人數值（stats：StatAggregator，難度倍率為基礎值、精英效果寫在 buff 層；scale 由它整理）、精英（elite：EliteState，
// 行為型詞綴）、大小倍率（sizeScale：外觀、受擊範圍、槍口、中心與眼睛高度）、分裂的子體（不掉落、不再分裂）。
import RAPIER from '@dimforge/rapier3d-compat';
import { Brain, type BrainHost } from '@/ai/brain/Brain';
import { createWeights, flankAngleDeg, scorePosition, utilityWeights, type PositionFeatures, type PositionMode } from '@/ai/brain/utility';
import type { AiConfig } from '@/ai/AiConfig';
import { AttackRunner, type AttackConfig, type AttackEnv, type AttackHost } from '@/ai/attacks';
import { clampTierIndex, difficultyScale, unitScale, type EnemyScale } from '@/ai/difficulty';
import { createEnemyStats, enemyDefensePools, type EnemyStatMod, type EnemyStats } from '@/ai/EnemyStats';
import { eliteStatSources, type EliteAffixId } from '@/elites/EliteAffixes';
import { EliteState } from '@/elites/EliteState';
import type { AttackDef, EnemyDef, HitboxDef } from '@/ai/EnemyDef';
import { FlyingLocomotion, GroundLocomotion, type FlyingContext, type Locomotion, type LocomotionConfig } from '@/ai/locomotion';
import type { FlyGraph } from '@/ai/nav/FlyGraph';
import type { NavWorld } from '@/ai/nav/NavMesh';
import { Perception } from '@/ai/perception';
import {
  createDamageInfo,
  damageSourcePosition,
  registerHitbox,
  type DamageInfo,
  type DamageOutcome,
  type DamageStatusView,
  type Damageable,
  type DefenseLayer,
} from '@/combat/Damage';
import { applyLayers, createLayerResult, DefensePools, LAYER_MULTIPLIERS } from '@/combat/DamagePipeline';
import type { Rng } from '@/core/Rng';
import { COLLISION_PRESETS, QueryMask } from '@/physics/groups';
import type { Physics, Vec3Like } from '@/physics/Physics';

const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });
const LAYER_RESULT = createLayerResult();
const COLLIDER_POS: Vec3Like = { x: 0, y: 0, z: 0 };
const COLLIDER_ROT = { x: 0, y: 0, z: 0, w: 1 };
const SELF_INFO: DamageInfo = createDamageInfo();

/** 敵人需要的玩家資訊（EnemyManager 每步更新；null = 沒有玩家或已死亡）。 */
export interface EnemyPlayerView {
  readonly feet: Readonly<Vec3Like>;
  readonly center: Readonly<Vec3Like>;
  readonly eye: Readonly<Vec3Like>;
  readonly velocity: Readonly<Vec3Like>;
  /** 玩家面向（yaw，0 = -Z）。 */
  readonly yaw: number;
  readonly radius: number;
  readonly target: Damageable | null;
}

/** 敵人需要的世界（EnemyManager 實作）。 */
export interface EnemyWorld {
  readonly physics: Physics | null;
  readonly nav: NavWorld;
  readonly flyGraph: FlyGraph | null;
  readonly player: EnemyPlayerView | null;
  readonly config: AiConfig;
  readonly attackConfig: AttackConfig;
  readonly locoConfig: LocomotionConfig;
  readonly attackEnv: AttackEnv;
  readonly flyingContext: FlyingContext;
  /** 到最近同伴（位置或目標位置，不含自己）的距離。 */
  nearestAlly(self: Enemy, p: Readonly<Vec3Like>): number;
  /** from → to 之間沒有世界幾何。 */
  lineOfSight(from: Readonly<Vec3Like>, to: Readonly<Vec3Like>): boolean;
  /** 被打穿防禦層、擊毀（EnemyManager 發事件）。 */
  onLayerBroken(e: Enemy, layer: DefenseLayer): void;
  onKilled(e: Enemy, info: Readonly<DamageInfo>): void;
  // ── M3-02 ──
  /** 所有敵人（同伴查詢：護盾、部署數量）。 */
  readonly enemies: readonly Enemy[];
  /** 目前的敵人數（部署上限）。 */
  readonly count: number;
  /** 機體受傷但沒有擊毀（外觀用：掉甲片；M7-14）。 */
  onHurt?(e: Enemy, info: Readonly<DamageInfo>, hullDamage: number): void;
  /** 正面能量盾擋下傷害。 */
  onBlocked(e: Enemy, info: Readonly<DamageInfo>): void;
  /** 俯衝的這一步位移（from → to，碰撞半徑 r）碰到玩家。 */
  contactPlayer(from: Readonly<Vec3Like>, to: Readonly<Vec3Like>, r: number): boolean;
  /** M4-05：套用到每個新生成敵人的數值修正（任務修飾詞；空陣列 = 沒有）。 */
  readonly globalMods?: readonly EnemyStatMod[];
  /** 近戰命中玩家（俯衝）：傷害、命中點。 */
  meleeHit(e: Enemy, a: AttackDef, damage: number, point: Readonly<Vec3Like>): void;
  /** 部署砲台（生成 a.deployDef，主人為 owner）；成功回傳 true。 */
  deploy(owner: Enemy, a: AttackDef, at: Readonly<Vec3Like>): boolean;
  /** owner 部署的、存活中的敵人數。 */
  ownedCount(owner: Enemy): number;
  /** 事件：跳撲起跳、俯衝、支援能力。 */
  onLeap(e: Enemy, target: Readonly<Vec3Like>): void;
  onDive(e: Enemy, phase: 'start' | 'hit'): void;
  onAbility(e: Enemy, kind: 'ward' | 'deploy', count: number): void;
}

/** 生成選項（M3-02）。 */
export interface EnemySpawnOptions {
  /** 難度階級（省略 = AiConfig.difficulty）。 */
  difficulty?: number;
  /** 主人（部署的砲台；主人被擊毀時停機）。 */
  owner?: Enemy | null;
  // ── M3-03 ──
  /** 精英詞綴（省略或空陣列 = 一般敵人）。 */
  elite?: readonly EliteAffixId[] | null;
  /** 額外的血量與大小倍率（分裂的子體；寫在敵人數值的 gear 層）。 */
  healthMult?: number;
  sizeScale?: number;
  /** false = 擊毀時不掉落（分裂的子體）。 */
  loot?: boolean;
  /** 分裂的子體（不會再分裂）。 */
  splitChild?: boolean;
  /** 標籤（遭遇戰 id；分裂的子體沿用主體的標籤）。 */
  tag?: string;
}

interface ColliderRec {
  collider: RAPIER.Collider;
  generation: number;
  readonly def: HitboxDef;
}

export type EnemyLifeState = 'alive' | 'dying' | 'dead';

/** 精英受奇點拉扯的倍率（M5-02）。 */
export const ELITE_DRAG_MULT = 0.5;

export class Enemy implements Damageable, BrainHost, AttackHost {
  readonly perception: Perception;
  readonly brain: Brain;
  readonly attacks: AttackRunner;
  readonly loco: Locomotion;
  readonly defense: DefensePools;
  hull: number;
  maxHull: number;
  /** 狀態效果（StatusEffects 寫入）。 */
  status: DamageStatusView | null = null;
  life: EnemyLifeState = 'alive';
  /** 死亡後經過的時間（s）。 */
  deadTime = 0;
  /** 面向（yaw，0 = -Z，正值向左）與上一步的面向（畫面插值）。 */
  yaw = 0;
  prevYaw = 0;
  /** 命中閃光 0..1。 */
  flash = 0;
  /** 正面能量盾擋下傷害的閃亮 0..1（M3-02）。 */
  shieldFlash = 0;
  /** 最後一擊打在機體上的傷害（含溢出；只給擊殺外觀判斷過度傷害，M7-17）。 */
  lastHullHit = 0;
  /** 距離上次受傷（s；護盾回復）。 */
  sinceDamage = 1e6;
  /** 護盾這段時間內被打破過（Brain 讀取後清除）。 */
  private shieldBrokenFlag = false;
  /** 思考排程。 */
  thinkTimer = 0;
  sinceThink = 0;
  near = true;
  thinks = 0;
  /** 到玩家的水平距離（每步更新）。 */
  playerDistance = Infinity;
  /** 生成點（巡邏中心）。 */
  readonly home = v3();
  /** 注視點。 */
  private readonly focus = v3();
  private hasFocus = false;
  private readonly colliders: ColliderRec[] = [];
  private physics: Physics | null = null;
  private readonly tmp = v3();
  private readonly tmpB = v3();
  private readonly tmpC = v3();
  private readonly tmpD = v3();
  private readonly cand = v3();
  private readonly best = v3();
  private readonly feat: PositionFeatures = { distToTarget: 0, hasLos: false, covered: false, flankDeg: 0, travel: 0, nearestAlly: 99 };
  private readonly weights = createWeights();
  private lastColliderX = NaN;
  private lastColliderY = NaN;
  private lastColliderZ = NaN;
  private lastColliderYaw = NaN;
  private readonly senses: {
    eye: Vec3Like;
    yaw: number;
    playerEye: Readonly<Vec3Like> | null;
    playerCenter: Readonly<Vec3Like> | null;
    lineOfSight: (from: Readonly<Vec3Like>, to: Readonly<Vec3Like>) => boolean;
  } = { eye: v3(), yaw: 0, playerEye: null, playerCenter: null, lineOfSight: () => true };
  /** 動畫相位（走路週期，m 累計）。 */
  stride = 0;
  readonly animPhase: number;
  /** 倍率（M3-03 起由 stats 整理：難度 × 精英效果；修正改變時立即更新）。 */
  readonly scale: EnemyScale = unitScale();
  /** 敵人數值（M3-03；StatAggregator：基礎 = 難度倍率，gear = 生成修正，buff = 精英效果）。 */
  readonly stats: EnemyStats;
  /** 難度階級（生成時決定；掉落的難度與等級加成）。 */
  readonly difficulty: number;
  /** 精英（M3-03；null = 一般敵人）。 */
  readonly elite: EliteState | null;
  /** 擊毀時掉落（分裂的子體 false）。 */
  readonly lootEnabled: boolean;
  /** 分裂的子體（不會再分裂）。 */
  readonly splitChild: boolean;
  /** 標籤（遭遇戰 id；'' = 沒有）。 */
  readonly tag: string;
  /** 攻擊冷卻、轉向、大小倍率（stats 整理）。 */
  cooldownScale = 1;
  turnScale = 1;
  sizeScale = 1;
  /** 主人（部署的砲台）。 */
  readonly owner: Enemy | null;
  /** 存在時間（s；壽命）。 */
  age = 0;
  /** 繞飛方向（+1／−1）。 */
  readonly orbitDir: number;
  /** 織網者的護盾：剩餘時間（s）、提高的護盾上限、施放者。 */
  ward = 0;
  wardBonus = 0;
  wardSource = '';
  /** 這一輪的護盾對象（ward 預警時選好；畫護盾光束）與施放後光束的剩餘時間。 */
  readonly wardList: Enemy[] = [];
  wardFlash = 0;
  /** 俯衝：進行中的攻擊、這次俯衝已經撞到玩家。 */
  private diveAttack: AttackDef | null = null;
  private diveHit = false;
  private releasedSeen = 0;
  private readonly prevPos = v3();

  constructor(
    readonly id: string,
    readonly def: EnemyDef,
    readonly rng: Rng,
    readonly world: EnemyWorld,
    opts: EnemySpawnOptions = {},
  ) {
    this.difficulty = clampTierIndex(opts.difficulty ?? world.config.difficulty);
    this.stats = createEnemyStats(difficultyScale(this.difficulty));
    const fixed: EnemyStatMod[] = [];
    if (opts.healthMult !== undefined && opts.healthMult !== 1 && opts.healthMult > 0) fixed.push({ stat: 'health', mul: opts.healthMult });
    if (opts.sizeScale !== undefined && opts.sizeScale !== 1 && opts.sizeScale > 0) fixed.push({ stat: 'size', mul: opts.sizeScale });
    if (fixed.length > 0) this.stats.setSource('spawn', 'gear', fixed);
    const affixes = opts.elite && opts.elite.length > 0 ? [...opts.elite] : null;
    if (affixes) for (const src of eliteStatSources(affixes)) this.stats.setSource(src.source, 'buff', src.mods);
    // M4-05：任務修飾詞（例如護盾強化）——EnemyManager.globalMods 套用到之後生成的每個敵人。
    const gm = world.globalMods;
    if (gm && gm.length > 0) this.stats.setSource('mission', 'buff', gm);
    this.lootEnabled = opts.loot ?? true;
    this.splitChild = opts.splitChild ?? false;
    this.tag = opts.tag ?? '';
    this.owner = opts.owner ?? null;
    this.perception = new Perception(def.perception);
    this.refreshScale();
    this.stats.subscribe(() => this.refreshScale());
    this.brain = new Brain(this);
    this.attacks = new AttackRunner(def);
    const pools = enemyDefensePools(def.defense, this.stats);
    this.defense = new DefensePools(pools.shield, pools.armor);
    this.hull = pools.hull;
    this.maxHull = this.hull;
    this.animPhase = rng.range(0, Math.PI * 2);
    this.orbitDir = rng.float() < 0.5 ? -1 : 1;
    const m = def.movement;
    const cfg = world.config;
    this.loco =
      def.locomotion === 'flying'
        ? new FlyingLocomotion({ radius: m.radius, acceleration: m.acceleration, flyHeightMin: m.flyHeightMin, flyHeightMax: m.flyHeightMax }, world.locoConfig, this.animPhase)
        : new GroundLocomotion(
            world.nav,
            { radius: m.radius, height: m.height, acceleration: m.acceleration, separationWeight: cfg.separationWeight, avoidanceQuality: cfg.avoidanceQuality },
            world.locoConfig,
          );
    this.elite = affixes ? new EliteState(this, affixes) : null;
  }

  /** 精英。 */
  get isElite(): boolean {
    return this.elite !== null;
  }

  /** 敵人數值改變：整理倍率（傷害、速度、反應、散布、冷卻、轉向、大小立即生效；防禦層只在生成時決定）。 */
  private refreshScale(): void {
    const st = this.stats;
    const sc = this.scale;
    sc.health = st.get('health');
    sc.damage = st.get('damage');
    sc.speed = st.get('speed');
    sc.reaction = st.get('reaction');
    sc.spread = st.get('spread');
    this.cooldownScale = st.get('cooldown');
    this.turnScale = st.get('turnRate');
    this.sizeScale = st.get('size');
    if (this.perception) this.perception.reactionMult = sc.reaction;
    // 移動中的速度：下一次 moveTo 生效（Brain 會定期重新下目標）。
  }

  get flying(): boolean {
    return this.def.locomotion === 'flying';
  }

  get alive(): boolean {
    return this.life === 'alive';
  }

  get position(): Readonly<Vec3Like> {
    return this.loco.position;
  }

  get healthFraction(): number {
    return this.maxHull > 0 ? Math.max(0, this.hull / this.maxHull) : 0;
  }

  get frozen(): boolean {
    return this.status?.frozen ?? false;
  }

  get speedMult(): number {
    const m = this.status?.speedMult ?? 1;
    return m >= 0 && m <= 1 ? m : 1;
  }

  /** 生成在 p（地面：最近的網格點；飛行：原地）。失敗時回傳 false。 */
  spawn(p: Readonly<Vec3Like>, physics: Physics | null): boolean {
    const ok = this.loco instanceof GroundLocomotion ? this.loco.spawn(p) : (this.loco as FlyingLocomotion).spawn(p);
    if (!ok) return false;
    copy(this.home, this.loco.position);
    this.yaw = this.rng.range(-Math.PI, Math.PI);
    this.prevYaw = this.yaw;
    if (physics) this.attach(physics);
    this.brain.start();
    return true;
  }

  /** 中心（範圍傷害、瞄準點）。 */
  getCenter(out: Vec3Like): Vec3Like {
    const p = this.loco.position;
    out.x = p.x;
    out.y = p.y + this.def.movement.centerY * this.sizeScale;
    out.z = p.z;
    return out;
  }

  /** 眼睛位置。 */
  eye(out: Vec3Like): Vec3Like {
    const p = this.loco.position;
    out.x = p.x;
    out.y = p.y + this.def.perception.eyeHeight * this.sizeScale;
    out.z = p.z;
    return out;
  }

  // ── Damageable ──────────────────────────────────────

  /** 正面能量盾目前有效（有盾、沒有在放下盾的攻擊中）。 */
  get shieldUp(): boolean {
    const fs = this.def.frontShield;
    if (!fs || !this.alive) return false;
    const a = this.attacks.current;
    return !(a && a.dropsShield && this.attacks.phase !== 'idle');
  }

  /** 傷害從正面能量盾的角度內打來（方向 = 攻擊者 → 自己）。 */
  blockedByShield(info: Readonly<DamageInfo>): boolean {
    const fs = this.def.frontShield;
    if (!fs || info.kind === 'status' || !this.shieldUp) return false;
    // 攻擊來向（自己 → 攻擊者）= −dir；前方 = (−sin yaw, −cos yaw)。
    const dx = -info.dir.x;
    const dz = -info.dir.z;
    const l = Math.hypot(dx, dz);
    if (l < 1e-6) return false;
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    return (dx * fx + dz * fz) / l >= Math.cos(((fs.arcDeg / 2) * Math.PI) / 180);
  }

  applyDamage(info: Readonly<DamageInfo>): DamageOutcome {
    if (!this.alive) return { dealt: 0, killed: false };
    let raw = info.amount;
    if (this.blockedByShield(info)) {
      raw *= this.def.frontShield!.damageMult;
      this.shieldFlash = 1;
      this.world.onBlocked(this, info);
    }
    if (this.elite) raw = this.elite.incoming(info, raw);
    const r = applyLayers(this.defense, raw, info.element ?? 'kinetic', this.status?.armorShred ?? 0, LAYER_MULTIPLIERS, LAYER_RESULT);
    const hullDealt = Math.min(this.hull, r.hull);
    this.lastHullHit = r.hull;
    this.hull -= hullDealt;
    this.sinceDamage = 0;
    this.flash = 1;
    const broke = r.broke;
    if (broke === 'shield') this.shieldBrokenFlag = true;
    if (broke) this.world.onLayerBroken(this, broke);
    // 被玩家打到：立刻確認，最後已知位置 = 攻擊者位置。
    if (info.source === 'player' && info.kind !== 'status') {
      const src = damageSourcePosition(info, this.tmpB);
      if (!this.perception.detected) this.attacks.armDelay(this.rng, this.world.attackConfig);
      this.perception.onDamaged(src);
    }
    const killed = this.hull <= 1e-6;
    const dealt = r.amount - r.hull + hullDealt;
    if (killed) {
      this.hull = 0;
      this.die(info);
    } else {
      if (this.elite) this.elite.afterDamage(dealt);
      if (hullDealt > 0 && info.kind !== 'status') this.world.onHurt?.(this, info, hullDealt);
    }
    return { dealt, killed, amount: r.amount, layer: r.layer };
  }

  /** 被抓鉤拉（M2-06 詞綴）：地面敵人用 teleport 小步拉近，飛行敵人改速度。 */
  pull(toward: Readonly<Vec3Like>, speed: number): void {
    if (!this.alive || !(speed > 0)) return;
    const p = this.loco.position;
    const dx = toward.x - p.x;
    const dy = toward.y - p.y;
    const dz = toward.z - p.z;
    const d = Math.hypot(dx, dy, dz);
    if (d <= 2.5) return;
    if (this.loco instanceof FlyingLocomotion) {
      const v = this.loco.velocity;
      v.x = (dx / d) * speed;
      v.y = (dy / d) * speed * 0.5;
      v.z = (dz / d) * speed;
    } else {
      // 地面：往玩家方向移動一段（拉力 × 0.25 s），停在網格上。
      const step = Math.min(d - 2.5, speed * 0.25);
      const t = this.tmp;
      t.x = p.x + (dx / d) * step;
      t.y = p.y;
      t.z = p.z + (dz / d) * step;
      this.loco.teleport(t);
    }
  }

  /** 奇點手雷的持續拉扯（M5-02）：地面敵人沿導航網格小步移動（不離開網格），飛行敵人改速度（移動邏輯自己掃掠世界碰撞）。 */
  drag(toward: Readonly<Vec3Like>, speed: number, dt: number): boolean {
    if (!this.alive || this.def.stationary) return false;
    const s = speed * Math.max(0, this.def.dragMult ?? 1) * (this.elite ? ELITE_DRAG_MULT : 1);
    if (!(s > 0) || !(dt > 0)) return false;
    const p = this.loco.position;
    const dx = toward.x - p.x;
    const dz = toward.z - p.z;
    if (this.loco instanceof FlyingLocomotion) {
      const dy = toward.y + 0.6 - p.y;
      const d = Math.hypot(dx, dy, dz);
      const v = this.loco.velocity;
      // 靠近中心時放慢，停在中心附近（速度在 0.15 s 內歸零）。
      const k = d > 1e-6 ? Math.min(s, d / 0.15) / d : 0;
      v.x = dx * k;
      v.y = dy * k;
      v.z = dz * k;
      return true;
    }
    if (!(this.loco instanceof GroundLocomotion)) return false;
    const d = Math.hypot(dx, dz);
    if (d <= 0.4) return false;
    const step = Math.min(d - 0.4, s * dt);
    return this.loco.nudge((dx / d) * step, (dz / d) * step);
  }

  private die(info: Readonly<DamageInfo>): void {
    this.life = 'dying';
    this.deadTime = 0;
    this.attacks.cancel(this, this.world.attackEnv);
    this.loco.stop();
    if (this.loco instanceof FlyingLocomotion) this.loco.endDash();
    this.setCollidersEnabled(false);
    this.world.onKilled(this, info);
  }

  /** 自爆、停機（壽命到、主人被擊毀）：不算玩家擊殺、不掉落。 */
  killSelf(weaponId: string): void {
    if (!this.alive) return;
    const info = SELF_INFO;
    info.amount = this.hull;
    info.isCrit = false;
    this.getCenter(info.point);
    info.normal.x = 0;
    info.normal.y = 1;
    info.normal.z = 0;
    info.dir.x = 0;
    info.dir.y = -1;
    info.dir.z = 0;
    info.source = this.id;
    info.weaponId = weaponId;
    info.isKill = true;
    info.target = this;
    info.zone = 'body';
    info.kind = 'status';
    info.shotId = 0;
    info.distance = 0;
    info.element = null;
    info.layer = null;
    this.hull = 0;
    this.lastHullHit = 0;
    this.die(info);
  }

  // ── 織網者的護盾（M3-02）──────────────────────────────

  /** 加上護盾：上限暫時提高 amount（不疊加，取較大者）並補上，持續 duration 秒。 */
  grantWard(amount: number, duration: number, source: string): void {
    if (!this.alive || !(amount > 0)) return;
    const pool = this.defense;
    const add = Math.max(0, amount - this.wardBonus);
    this.wardBonus += add;
    pool.maxShield += add;
    pool.shield = Math.min(pool.maxShield, pool.shield + amount);
    this.ward = Math.max(this.ward, duration);
    this.wardSource = source;
  }

  /** 移除護盾（時間到、施放者被擊毀）：上限恢復，超過的護盾去掉。 */
  endWard(): void {
    if (this.wardBonus <= 0 && this.ward <= 0) return;
    const pool = this.defense;
    pool.maxShield = Math.max(0, pool.maxShield - this.wardBonus);
    pool.shield = Math.min(pool.shield, pool.maxShield);
    this.wardBonus = 0;
    this.ward = 0;
    this.wardSource = '';
  }

  /** 有護盾泡泡（被織網者保護中，且護盾還沒被打掉）。 */
  get warded(): boolean {
    return this.ward > 0 && this.defense.shield > 0.5;
  }

  // ── 受擊範圍 ─────────────────────────────────────────

  attach(physics: Physics): void {
    this.detach();
    this.physics = physics;
    const k = this.sizeScale;
    for (const h of this.def.hitboxes) {
      let desc: RAPIER.ColliderDesc;
      if (h.shape === 'ball') desc = RAPIER.ColliderDesc.ball(h.size[0] * k);
      else if (h.shape === 'capsule') desc = RAPIER.ColliderDesc.capsule(h.size[1] * k, h.size[0] * k);
      else desc = RAPIER.ColliderDesc.cuboid(h.size[0] * k, h.size[1] * k, h.size[2] * k);
      desc.setCollisionGroups(COLLISION_PRESETS.enemy);
      const p = this.loco.position;
      desc.setTranslation(p.x, p.y, p.z);
      const collider = physics.createStaticCollider(desc);
      registerHitbox(physics, collider, this, h.zone, { multiplier: h.multiplier, surface: 'metal' });
      this.colliders.push({ collider, generation: physics.generation, def: h });
    }
    this.lastColliderX = NaN;
    this.syncColliders();
  }

  detach(): void {
    const p = this.physics;
    if (p) for (const c of this.colliders) p.removeCollider(c.collider, c.generation);
    this.colliders.length = 0;
    this.physics = null;
  }

  private setCollidersEnabled(on: boolean): void {
    const p = this.physics;
    if (!p) return;
    let changed = false;
    for (const c of this.colliders) {
      if (c.generation !== p.generation) continue;
      if (c.collider.isEnabled() !== on) {
        c.collider.setEnabled(on);
        changed = true;
      }
    }
    if (changed) p.markDirty();
  }

  /** 受擊範圍跟隨位置與面向（有移動時才寫入）。 */
  private syncColliders(): void {
    const ph = this.physics;
    if (!ph || this.colliders.length === 0) return;
    const p = this.loco.position;
    if (p.x === this.lastColliderX && p.y === this.lastColliderY && p.z === this.lastColliderZ && this.yaw === this.lastColliderYaw) return;
    this.lastColliderX = p.x;
    this.lastColliderY = p.y;
    this.lastColliderZ = p.z;
    this.lastColliderYaw = this.yaw;
    const k = this.sizeScale;
    const s = Math.sin(this.yaw) * k;
    const c = Math.cos(this.yaw) * k;
    COLLIDER_ROT.y = Math.sin(this.yaw / 2);
    COLLIDER_ROT.w = Math.cos(this.yaw / 2);
    for (const r of this.colliders) {
      if (r.generation !== ph.generation) continue;
      const o = r.def.offset;
      COLLIDER_POS.x = p.x + o[0] * c + o[2] * s;
      COLLIDER_POS.y = p.y + o[1] * k;
      COLLIDER_POS.z = p.z - o[0] * s + o[2] * c;
      r.collider.setTranslation(COLLIDER_POS);
      if (r.def.shape === 'box') r.collider.setRotation(COLLIDER_ROT);
    }
  }

  /** 本地座標 → 世界（依面向旋轉）。 */
  localToWorld(local: readonly [number, number, number], out: Vec3Like, yaw = this.yaw, base: Readonly<Vec3Like> = this.loco.position): Vec3Like {
    const k = this.sizeScale;
    const s = Math.sin(yaw) * k;
    const c = Math.cos(yaw) * k;
    out.x = base.x + local[0] * c + local[2] * s;
    out.y = base.y + local[1] * k;
    out.z = base.z - local[0] * s + local[2] * c;
    return out;
  }

  // ── AttackHost ──────────────────────────────────────

  get canStartAttack(): boolean {
    return this.alive && this.world.config.enabled && this.brain.allowAttacks && this.perception.canSee && !this.frozen && !(this.elite?.busy ?? false);
  }

  get mustCancel(): boolean {
    return !this.alive || !this.world.config.enabled || this.frozen;
  }

  get canStartAbility(): boolean {
    return this.alive && this.world.config.enabled && this.brain.allowAttacks && this.perception.detected && !this.frozen && !(this.elite?.busy ?? false);
  }

  get damageScale(): number {
    return this.scale.damage;
  }

  get spreadScale(): number {
    return this.scale.spread;
  }

  get motionBusy(): boolean {
    if (this.loco instanceof GroundLocomotion) return this.loco.leaping;
    return (this.loco as FlyingLocomotion).dashing;
  }

  canUse(a: AttackDef): boolean {
    if (a.kind === 'ward') return this.pickWardTargets(a) > 0;
    if (a.kind === 'deploy') return a.deployDef !== null && this.world.ownedCount(this) < a.deployMax && this.world.count < this.world.config.maxActive;
    if (a.kind === 'leap') return this.loco instanceof GroundLocomotion && !this.loco.onLink;
    if (a.kind === 'dive') return this.loco instanceof FlyingLocomotion;
    return true;
  }

  /** 選 radius 內、看得到、沒有被保護中（或快到期）的同伴，最近的優先（寫入 wardList）。 */
  private pickWardTargets(a: AttackDef): number {
    const list = this.wardList;
    list.length = 0;
    const p = this.getCenter(this.tmp);
    for (const o of this.world.enemies) {
      if (o === this || !o.alive || o.ward > a.wardTime * 0.25) continue;
      const q = o.getCenter(this.tmpB);
      const d = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
      if (d > a.radius) continue;
      if (!this.world.lineOfSight(p, q)) continue;
      list.push(o);
    }
    if (list.length > 1) {
      const px = p.x;
      const pz = p.z;
      list.sort((x, y) => Math.hypot(x.position.x - px, x.position.z - pz) - Math.hypot(y.position.x - px, y.position.z - pz));
    }
    if (list.length > a.wardTargets) list.length = Math.max(0, Math.floor(a.wardTargets));
    return list.length;
  }

  performAbility(a: AttackDef): void {
    if (!this.alive) return;
    if (a.kind === 'ward') {
      let n = 0;
      for (const o of this.wardList) {
        if (!o.alive) continue;
        o.grantWard(a.wardShield * this.scale.health, a.wardTime, this.id);
        n++;
      }
      this.wardFlash = 0.35;
      this.world.onAbility(this, 'ward', n);
    } else if (a.kind === 'deploy') {
      // 落點：自己腳下（飛行為下方地面）附近 deployDistance。
      const at = this.tmp;
      const p = this.loco.position;
      at.x = p.x;
      at.y = this.loco instanceof FlyingLocomotion ? this.loco.floorY : p.y;
      at.z = p.z;
      const ok = this.world.deploy(this, a, at);
      if (ok) this.world.onAbility(this, 'deploy', 1);
    }
  }

  selfDestruct(a: AttackDef): void {
    this.killSelf(`${this.def.id}:${a.id}`);
  }

  /** 槍口在牆後（貼牆時）就從身體中心發射：不會隔牆射擊。 */
  firePoint(a: AttackDef, out: Vec3Like): Vec3Like {
    this.muzzle(a, out);
    const c = this.getCenter(this.tmpC);
    if (!this.world.lineOfSight(c, out)) copy(out, c);
    return out;
  }

  /**
   * 跳撲的落點：玩家腳下往回退（自己半徑 + 0.6 m，不落在玩家身上），最遠 rangeMax + 1 m；修正到導航網格上，
   * 高度差 ≤ 1.2 m，且弧線上（離地 0.4 m 與弧頂高度兩條線）沒有牆。
   */
  prepareLeap(a: AttackDef, landing: Vec3Like): boolean {
    if (!(this.loco instanceof GroundLocomotion) || this.loco.onLink) return false;
    const p = this.loco.position;
    let dx = landing.x - p.x;
    let dz = landing.z - p.z;
    let d = Math.hypot(dx, dz);
    if (d < 0.5) return false;
    dx /= d;
    dz /= d;
    d = Math.min(a.rangeMax + 1, Math.max(0, d - (this.def.movement.radius + 0.6)));
    const t = this.tmp;
    t.x = p.x + dx * d;
    t.y = landing.y;
    t.z = p.z + dz * d;
    const nav = this.world.nav;
    const snap = this.tmpB;
    if (!nav.closestPoint(t, snap)) return false;
    if (Math.hypot(snap.x - t.x, snap.z - t.z) > 1) return false;
    const footY = snap.y - nav.config.cellHeight;
    if (Math.abs(footY - p.y) > 1.2) return false;
    const from = this.tmpC;
    const to = this.tmpD;
    for (const h of [0.4, Math.max(0.6, a.leapHeight)]) {
      from.x = p.x;
      from.y = p.y + h;
      from.z = p.z;
      to.x = snap.x;
      to.y = footY + h;
      to.z = snap.z;
      if (!this.world.lineOfSight(from, to)) return false;
    }
    landing.x = snap.x;
    landing.y = footY;
    landing.z = snap.z;
    return true;
  }

  beginMotion(a: AttackDef, target: Readonly<Vec3Like>): boolean {
    if (!this.alive) return false;
    if (a.kind === 'leap' && this.loco instanceof GroundLocomotion) {
      const ok = this.loco.startLeap(target, a.leapTime, a.leapHeight);
      if (ok) this.world.onLeap(this, target);
      return ok;
    }
    if (a.kind === 'dive' && this.loco instanceof FlyingLocomotion) {
      const p = this.loco.position;
      const dir = this.tmp;
      dir.x = target.x - p.x;
      dir.y = target.y - p.y;
      dir.z = target.z - p.z;
      const d = Math.hypot(dir.x, dir.y, dir.z);
      // 衝過目標一段（穿過玩家），時間上限 diveTime。
      const time = Math.min(a.diveTime, (d + 4) / Math.max(1, a.diveSpeed));
      const ok = this.loco.dash(dir, a.diveSpeed * this.scale.speed, time);
      if (ok) {
        this.diveAttack = a;
        this.diveHit = false;
        this.world.onDive(this, 'start');
      }
      return ok;
    }
    return false;
  }

  get targetDistance(): number {
    const pl = this.world.player;
    if (!pl) return Infinity;
    const p = this.loco.position;
    return Math.hypot(pl.center.x - p.x, pl.center.y - (p.y + this.def.movement.centerY * this.sizeScale), pl.center.z - p.z);
  }

  muzzle(attack: AttackDef, out: Vec3Like): Vec3Like {
    return this.localToWorld(attack.muzzle, out);
  }

  facingError(p: Readonly<Vec3Like>): number {
    const q = this.loco.position;
    const dx = p.x - q.x;
    const dz = p.z - q.z;
    if (Math.hypot(dx, dz) < 1e-3) return 0;
    return Math.abs(wrapAngle(Math.atan2(-dx, -dz) - this.yaw)) * (180 / Math.PI);
  }

  // ── BrainHost ───────────────────────────────────────

  moveTo(p: Readonly<Vec3Like>, combat: boolean): boolean {
    if (this.def.stationary || (this.elite?.busy ?? false)) return false;
    const m = this.def.movement;
    const speed = (combat ? m.combatSpeed : m.speed) * this.scale.speed;
    if (this.loco instanceof FlyingLocomotion) return this.loco.moveToWith(this.world.flyingContext, p, speed);
    return this.loco.moveTo(p, speed);
  }

  stop(): void {
    this.loco.stop();
  }

  get arrived(): boolean {
    return this.loco.arrived;
  }

  setFocus(p: Readonly<Vec3Like> | null): void {
    if (p) {
      copy(this.focus, p);
      this.hasFocus = true;
    } else this.hasFocus = false;
  }

  consumeShieldBroken(): boolean {
    const b = this.shieldBrokenFlag;
    this.shieldBrokenFlag = false;
    return b;
  }

  consumeAttackReleased(): boolean {
    const n = this.attacks.stats.released;
    const changed = n !== this.releasedSeen;
    this.releasedSeen = n;
    return changed;
  }

  pickChasePoint(out: Vec3Like): boolean {
    const pl = this.world.player;
    if (pl && this.perception.canSee) {
      copy(out, pl.feet);
      return true;
    }
    if (!this.perception.hasLastKnown) return false;
    copy(out, this.perception.lastKnown);
    return true;
  }

  pickPatrolPoint(out: Vec3Like): boolean {
    if (this.def.stationary) return false;
    const r = this.def.brain.patrolRadius;
    if (this.loco instanceof FlyingLocomotion) {
      const ph = this.world.physics;
      for (let i = 0; i < 6; i++) {
        const a = this.rng.range(0, Math.PI * 2);
        const d = r * Math.sqrt(this.rng.float());
        out.x = this.home.x + Math.cos(a) * d;
        out.z = this.home.z + Math.sin(a) * d;
        out.y = this.loco.floorY + this.rng.range(this.def.movement.flyHeightMin, this.def.movement.flyHeightMax);
        if (!ph || this.loco.clear(ph, this.loco.position, out)) return true;
      }
      return false;
    }
    return this.world.nav.randomPointNear(this.home, r, this.rng, out);
  }

  /**
   * 交戰位置：在候選位置中以效用評分選最好的（寫入 out）。
   * attack：玩家周圍偏好距離的一圈（以目前方位為中心 ±100°）＋ 自己附近；cover：自己附近 12 m；retreat：遠離玩家的方向。
   */
  pickCombatPosition(mode: PositionMode, out: Vec3Like): boolean {
    const pl = this.world.player;
    const lk = this.perception.hasLastKnown ? this.perception.lastKnown : null;
    const target = pl && this.perception.canSee ? pl.center : lk;
    if (!target) return false;
    const b = this.def.brain;
    const w = utilityWeights(mode, b, this.weights);
    const p = this.loco.position;
    const base = Math.atan2(p.z - target.z, p.x - target.x);
    const N = 10;
    let bestScore = -Infinity;
    let found = false;
    const targetYaw = pl?.yaw ?? 0;
    const playerEye = pl?.eye ?? target;
    const orbit = ((b.orbitStep ?? 0) * Math.PI) / 180;
    for (let i = 0; i < N; i++) {
      const c = this.cand;
      if ((mode === 'attack' || mode === 'relocate') && i < 7) {
        // 繞飛（蜂刺）：沿自己的方向往前繞 orbitStep 左右；換位（長眼）：換到玩家周圍另一個方位。
        const ang =
          orbit > 0 && mode === 'attack'
            ? base + this.orbitDir * this.rng.range(orbit * 0.6, orbit * 1.2)
            : mode === 'relocate'
              ? base + (this.rng.float() < 0.5 ? -1 : 1) * this.rng.range(0.35, 1.3)
              : base + this.rng.range(-1.75, 1.75);
        const dist = this.rng.range(b.preferredMin, Math.max(b.preferredMin, b.preferredMax));
        c.x = target.x + Math.cos(ang) * dist;
        c.z = target.z + Math.sin(ang) * dist;
      } else if (mode === 'retreat') {
        const ang = base + this.rng.range(-1, 1);
        const dist = this.rng.range(8, 16);
        c.x = p.x + Math.cos(ang) * dist;
        c.z = p.z + Math.sin(ang) * dist;
      } else {
        const ang = this.rng.range(0, Math.PI * 2);
        const dist = this.rng.range(2, mode === 'cover' ? 12 : 8);
        c.x = p.x + Math.cos(ang) * dist;
        c.z = p.z + Math.sin(ang) * dist;
      }
      c.y = p.y;
      if (!this.resolveCandidate(c)) continue;
      const f = this.feat;
      f.distToTarget = Math.hypot(c.x - target.x, c.z - target.z);
      // 太靠近玩家的位置不要（與玩家保持距離）。
      if (f.distToTarget < (pl?.radius ?? 0.4) + this.def.movement.radius + this.world.config.playerSpacing) continue;
      f.travel = Math.hypot(c.x - p.x, c.z - p.z);
      // 換位：至少離開目前位置 6 m。
      if (mode === 'relocate' && f.travel < 6) continue;
      const eye = this.tmp;
      eye.x = c.x;
      eye.y = c.y + (this.flying ? 0 : this.def.perception.eyeHeight);
      eye.z = c.z;
      f.hasLos = this.world.lineOfSight(eye, playerEye);
      const body = this.tmpB;
      body.x = c.x;
      body.y = c.y + this.def.movement.centerY;
      body.z = c.z;
      f.covered = mode === 'attack' && w.cover <= 0 ? false : !this.world.lineOfSight(playerEye, body);
      f.flankDeg = flankAngleDeg(targetYaw, target.x, target.z, c.x, c.z);
      f.nearestAlly = this.world.nearestAlly(this, c);
      const s = scorePosition(f, w) + this.rng.range(0, 0.05);
      if (s > bestScore) {
        bestScore = s;
        copy(this.best, c);
        found = true;
      }
    }
    if (found) copy(out, this.best);
    return found;
  }

  /** 候選位置落到可用的地方：地面 → 最近網格點；飛行 → 飛行高度、不在幾何裡。 */
  private resolveCandidate(c: Vec3Like): boolean {
    if (this.loco instanceof FlyingLocomotion) {
      const m = this.def.movement;
      c.y = this.loco.floorY + this.rng.range(m.flyHeightMin, m.flyHeightMax);
      const ph = this.world.physics;
      return !ph || this.loco.clear(ph, this.loco.position, c);
    }
    const nav = this.world.nav;
    if (!nav.closestPoint(c, this.tmp)) return false;
    if (Math.hypot(this.tmp.x - c.x, this.tmp.z - c.z) > 2) return false;
    copy(c, this.tmp);
    return true;
  }

  // ── 更新 ─────────────────────────────────────────────

  /** 感知與決策（思考頻率）。 */
  think(dt: number): void {
    if (!this.alive) return;
    this.thinks++;
    const w = this.world;
    const pl = w.player;
    const senses = this.senses;
    this.eye(senses.eye);
    senses.yaw = this.yaw;
    senses.playerEye = pl ? pl.eye : null;
    senses.playerCenter = pl ? pl.center : null;
    senses.lineOfSight = w.lineOfSight;
    const before = this.perception.detected;
    this.perception.update(dt, senses);
    if (!before && this.perception.detected) this.attacks.armDelay(this.rng, w.attackConfig);
    if (this.loco instanceof FlyingLocomotion && w.physics) this.loco.refine(w.physics);
    if (w.config.enabled) this.brain.update(dt);
  }

  /** 群體更新前（地面）：速度倍率。 */
  preStep(): void {
    const mult = this.alive && this.world.config.enabled ? this.speedMult * this.attacks.moveMult(this.world.attackConfig) * (this.frozen ? 0 : 1) : 0;
    this.loco.speedMult = mult;
    const pl = this.world.player;
    // 不擠進玩家：已經貼近玩家且還在朝玩家移動時，這一步停下。
    if (pl && this.alive && !this.flying) {
      const p = this.loco.position;
      const dx = pl.feet.x - p.x;
      const dz = pl.feet.z - p.z;
      const d = Math.hypot(dx, dz);
      const min = pl.radius + this.def.movement.radius + this.world.config.playerSpacing * 0.5;
      const v = this.loco.velocity;
      if (d < min && dx * v.x + dz * v.z > 0) this.loco.speedMult = 0;
    }
    if (this.loco instanceof GroundLocomotion) this.loco.preStep();
  }

  /** 固定步（群體更新之後）。 */
  step(dt: number): void {
    this.prevYaw = this.yaw;
    copy(this.prevPos, this.loco.position);
    if (this.loco instanceof GroundLocomotion) this.loco.postStep(dt);
    else if (this.alive) (this.loco as FlyingLocomotion).step(dt, this.world.flyingContext);
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt / 0.12);
    if (this.shieldFlash > 0) this.shieldFlash = Math.max(0, this.shieldFlash - dt / 0.2);
    const pl = this.world.player;
    const p = this.loco.position;
    this.playerDistance = pl ? Math.hypot(pl.feet.x - p.x, pl.feet.z - p.z) : Infinity;
    if (this.life !== 'alive') {
      this.deadTime += dt;
      return;
    }
    this.stride += this.loco.horizontalSpeed * dt;
    this.sinceDamage += dt;
    this.age += dt;
    if (this.ward > 0) {
      this.ward -= dt;
      if (this.ward <= 0) this.endWard();
    }
    if (this.wardFlash > 0) this.wardFlash = Math.max(0, this.wardFlash - dt);
    this.regenShield(dt);
    this.turn(dt);
    this.attacks.step(dt, this, this.world.attackEnv);
    if (this.alive) this.stepDive();
    if (this.elite && this.alive) this.elite.step(dt);
    this.syncColliders();
    const life = this.def.lifetime ?? 0;
    if (life > 0 && this.age >= life && this.alive) this.killSelf(`${this.def.id}:expire`);
  }

  /** 俯衝中：這一步的位移掃過玩家就造成一次近戰傷害（每次俯衝最多一次）。 */
  private stepDive(): void {
    const a = this.diveAttack;
    if (!a || !(this.loco instanceof FlyingLocomotion)) return;
    if (!this.loco.dashing) {
      this.diveAttack = null;
      return;
    }
    if (this.diveHit) return;
    const p = this.loco.position;
    if (this.world.contactPlayer(this.prevPos, p, a.radius)) {
      this.diveHit = true;
      this.world.meleeHit(this, a, a.damage * this.scale.damage, p);
      this.world.onDive(this, 'hit');
    }
  }

  private regenShield(dt: number): void {
    const d = this.def.defense;
    const pool = this.defense;
    // 自己的護盾回復到原本的上限（織網者給的部分不回復）。
    const cap = pool.maxShield - this.wardBonus;
    if (d.shieldRegenRate > 0 && pool.shield < cap && this.sinceDamage >= d.shieldRegenDelay) {
      pool.shield = Math.min(cap, pool.shield + d.shieldRegenRate * this.scale.health * dt);
    }
  }

  /** 轉向：攻擊中看瞄準點，否則看注視點，否則看移動方向。 */
  private turn(dt: number): void {
    if (this.frozen) return;
    let tx = 0;
    let tz = 0;
    let has = false;
    const p = this.loco.position;
    if (this.attacks.phase === 'windup' || this.attacks.phase === 'firing') {
      tx = this.attacks.aim.x - p.x;
      tz = this.attacks.aim.z - p.z;
      has = true;
    } else if (this.hasFocus) {
      tx = this.focus.x - p.x;
      tz = this.focus.z - p.z;
      has = true;
    } else if (this.loco.horizontalSpeed > 0.3) {
      tx = this.loco.velocity.x;
      tz = this.loco.velocity.z;
      has = true;
    }
    if (!has || Math.hypot(tx, tz) < 1e-3) return;
    const target = Math.atan2(-tx, -tz);
    const diff = wrapAngle(target - this.yaw);
    const maxTurn = ((this.def.movement.turnRate * this.turnScale * Math.PI) / 180) * dt * this.speedMultTurn;
    this.yaw = wrapAngle(this.yaw + Math.max(-maxTurn, Math.min(maxTurn, diff)));
  }

  private get speedMultTurn(): number {
    return Math.max(0.2, this.speedMult);
  }

  /** 移除（屍體消失、清除）。 */
  dispose(): void {
    this.life = 'dead';
    this.detach();
    this.loco.dispose();
  }

  /** 導航網格重建後重新加入群體（地面）；失敗時回傳 false。 */
  rebindNav(): boolean {
    if (!(this.loco instanceof GroundLocomotion)) return true;
    const p = { x: this.loco.position.x, y: this.loco.position.y - (this.loco.arcY ?? 0), z: this.loco.position.z };
    return this.loco.spawn(p);
  }
}

export function wrapAngle(a: number): number {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

function copy(dst: Vec3Like, src: Readonly<Vec3Like>): void {
  dst.x = src.x;
  dst.y = src.y;
  dst.z = src.z;
}

/** 視線檢查用的遮罩（只算世界幾何；其他敵人不擋視線）。 */
export const LOS_MASK = QueryMask.world;
