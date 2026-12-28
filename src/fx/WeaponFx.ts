// 武器特效（M1-11；M7-18 改成每種武器一種彈道、每種表面一種命中）：把武器事件轉成特效，並提供給敵人、元素（M2-02）沿用的生成 API。
//   weapon:fire       → 世界中的槍口點光源閃一下（光源池 FxLightPool，數量固定、只調亮度；槍模上的火焰在 weapons/GunFx.ts）、手砲推開腳邊的塵
//   weapon:hitscan    → 曳光（槍口 → 終點，霰彈依 tracerChance 降量）、依材質的命中配方（fx/impactLooks.ts）、火花、彈孔貼花
//   weapon:explosion  → 撐開後往內塌的球殼、火花、焦痕、爆炸點光源（鏡頭震動與色差在 main.ts）
// 顏色：芯永遠是象牙白；有元素時只有外緣換成元素色；稀有度色不出現在這裡。加成只疊一種外觀（pickBoost）。
//   combat:damage（近戰）→ 火花
//   投射物池（Ballistics.projectiles）→ 每畫面畫電漿球與拖尾（剛射出時外觀往槍口偏）
// 全部是固定容量的 GPU 實例化網格（每種一個 draw call，沒有特效時隱藏），生成時只寫入一個槽位，不配置記憶體。
// 曳光需要「這一畫面」的槍口位置（Viewmodel 在 fx 順序先更新），所以命中事件先排進佇列，render 時才生成。
// 時間以 frame.dt 推進（暫停時凍結）。所有網格在建構時加入世界場景（隱藏），載入預熱時一起編譯。
import * as THREE from 'three';
import type { ElementId } from '@/combat/Damage';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type FrameInfo, type GameSystem } from '@/core/Game';
import { clamp01 } from '@/core/math';
import { Rng } from '@/core/Rng';
import { Decals } from '@/fx/Decals';
import { Explosions } from '@/fx/Explosions';
import { FxLightPool } from '@/fx/FxLightPool';
import { FX_CONFIG, SURFACE_IMPACT, fxStyleFor, type FxConfig, type WeaponFxStyle } from '@/fx/FxConfig';
import { DECAL_STYLE, IMPACT_LOOKS, impactLookOf } from '@/fx/impactLooks';
import { crossLiquid, type LiquidSheet } from '@/fx/liquidSheets';
import { BOLT_STYLE, BOLT_TIME, PlasmaBolts, type BoltSource } from '@/fx/PlasmaBolts';
import { FractionalCounter } from '@/fx/ring';
import { Sparks, type SparkSpawn } from '@/fx/Sparks';
import { RAIL_STEP, TRACER_STYLE, Tracers, type TracerSpawn } from '@/fx/Tracers';
import { CORE_BLACK, roleColor } from '@/fx/language/VisualLanguage';
import type { VfxSystem } from '@/fx/vfx/VfxSystem';
import { isSupportWeapon } from '@/overdrive/OverdriveConfig';
import { isSurfaceType, type SurfaceType } from '@/physics/SurfaceRegistry';
import type { Vec3Like } from '@/physics/Physics';

/** 石屑（打在神軀或 Boss 的外甲上）的灰白色。 */
export const STONE_CHIP = 0xd8d4c8;

/** 槍口位置的來源（Viewmodel 符合）。 */
export interface MuzzleSource {
  muzzleWorld(out: THREE.Vector3): THREE.Vector3;
}

/** 投射物來源（Ballistics 符合）。 */
export interface BoltPool {
  readonly projectiles: { forEachActive(fn: (p: BoltSource & { def: { projectile?: { radius: number }; element?: { type: ElementId } | null } }) => void): void };
}

export interface WeaponFxOptions {
  scene: THREE.Scene;
  bus?: EventBus<GameEvents> | undefined;
  muzzle?: MuzzleSource | null;
  ballistics?: BoltPool | null;
  /** weaponId → 武器原型（特效風格）；找不到時用 default。 */
  getArchetype?: (weaponId: string) => string | undefined;
  /** 目前畫質（低畫質時火花與曳光減量）。 */
  getQuality?: () => string;
  config?: FxConfig;
  /** 共用的特效光源池（省略 = 自己建立兩個）。 */
  lights?: FxLightPool;
  rng?: Rng;
  /** 武器超頻中：曳光與電漿球加粗、外緣更亮（M7-07）。 */
  isOverclocked?: () => boolean;
  /** 傳說武器的字形滿格（weapons/legend.ts）。 */
  isCharged?: () => boolean;
  /** 目前關卡沒有碰撞的液面（打在底下的地板時換外觀）。 */
  getLiquids?: () => readonly LiquidSheet[];
  /** weaponId → 這把槍的元素（外緣的顏色）。 */
  getElement?: (weaponId: string) => ElementId | null | undefined;
  /** 特效工具箱：命中表面的配方（省略 = 只有火花與彈孔）。 */
  getVfx?: () => Pick<VfxSystem, 'play'> | null;
  /** 玩家站在地上時的腳底位置（手砲推開地面的塵）；在空中回傳 false。 */
  getGround?: (out: Vec3Like) => boolean;
}

export interface ImpactOptions {
  /** 火花數倍率（× 風格與表面的數量）。 */
  scale?: number | undefined;
  /** 覆寫顏色與強度（例如元素命中）。 */
  color?: THREE.ColorRepresentation | undefined;
  intensity?: number | undefined;
  /** 是否留彈孔（預設依表面）。 */
  decal?: boolean | undefined;
  /** 特效風格（預設 default）。 */
  style?: WeaponFxStyle | undefined;
}

export interface ExplosionOptions {
  /** 敵方的爆炸：黑芯、威脅色的外緣。 */
  hostile?: boolean;
  color?: THREE.ColorRepresentation;
  intensity?: number;
  sparks?: number;
  scorch?: boolean;
  light?: boolean;
}

interface PendingTracer {
  end: THREE.Vector3;
  style: WeaponFxStyle;
  element: ElementId | null;
  /** 點放：這一輪的第幾發（0–2）；其他 −1。 */
  index: number;
}

/** 加成的外觀：只疊最強的那一種（超頻 > 傳說字形滿格），避免太花。 */
interface BoostLook {
  width: number;
  gain: number;
  edge: number;
}
const NO_BOOST: BoostLook = { width: 1, gain: 1, edge: 1 };
const OVERCLOCK_BOOST: BoostLook = { width: 1.9, gain: 1.35, edge: 1.7 };
const CHARGED_BOOST: BoostLook = { width: 1.35, gain: 1.1, edge: 1.4 };
export function pickBoost(overclocked: boolean, charged: boolean): Readonly<BoostLook> {
  return overclocked ? OVERCLOCK_BOOST : charged ? CHARGED_BOOST : NO_BOOST;
}

/** 自己的彈道在離槍口幾公尺內不畫。 */
export const TRACER_NEAR = 2;
/** 點放三發的間距（m）：平行的三條線、一直線上的三個彈著點。 */
const TRIO_GAP = 0.075;
/** 軌道的淡環：第一個離槍口多遠（m）、最多幾個。 */
const RAIL_FROM = 4;
const RAIL_RINGS = 14;
/** 光束停在同一處時熔斑長大：每秒加多少（m）、上限、移動超過多少算另一處。 */
const MELT = { start: 0.07, grow: 0.2, max: 0.42, reach: 0.3, keep: 0.25 };

const MAX_PENDING = 64;
const BOLT_LIGHT = { distance: 7, key: 'bolt' };
const _muzzle = new THREE.Vector3();
const _shift = new THREE.Vector3();
const _side = new THREE.Vector3();
const _at = { x: 0, y: 0, z: 0 };
const _nm = { x: 0, y: 1, z: 0 };
const _play = { pos: _at, normal: _nm, scale: 1 };
const _spark: SparkSpawn = { count: 0, speed: 0, size: 0, life: 0, color: 0xffffff, intensity: 1 };
const _tracer: TracerSpawn = { color: 0xffffff, intensity: 1, width: 0.02, life: 0.1, speed: 0, length: 0 };
const _wet: Vec3Like = { x: 0, y: 0, z: 0 };
const _lift = { x: 0, y: 0, z: 0 };
const _dir = { x: 0, y: 0, z: -1 };
const _impact: { -readonly [K in keyof ImpactOptions]?: ImpactOptions[K] | undefined } = {};

export class WeaponFx implements GameSystem {
  readonly name = 'weaponFx';
  /** 在 Viewmodel（fx）之後：曳光要用這一畫面的槍口位置。 */
  readonly order = SystemOrder.fx + 10;
  readonly config: FxConfig;
  readonly root = new THREE.Group();
  readonly sparks: Sparks;
  readonly tracers: Tracers;
  readonly decals: Decals;
  readonly explosions: Explosions;
  readonly bolts: PlasmaBolts;
  /** 世界點光源（M7-03 光源池；同一個畫質內數量固定，不會讓材質重新編譯）。 */
  readonly lights: FxLightPool;
  /** 特效時間（s，frame.dt 累加）。 */
  time = 0;
  /** 統計（監看）。 */
  readonly stats = { tracers: 0, impacts: 0, decals: 0, explosions: 0 };
  private readonly options: WeaponFxOptions;
  private readonly rng: Rng;
  private readonly pending: PendingTracer[] = [];
  private pendingCount = 0;
  private readonly tracerCounter = new FractionalCounter();
  private readonly sparkCounter = new FractionalCounter();
  private muzzleFlash: WeaponFxStyle | null = null;
  private muzzleElement: ElementId | null = null;
  /** 點放：上一發的時間與這一輪的第幾發。 */
  private readonly trio = { shot: -1, at: -Infinity, index: 0 };
  /** 光束：沿用的曳光槽位與熔斑。 */
  private readonly beam = { slot: -1, until: -Infinity, spot: -1, at: -Infinity, size: 0, turn: 0, x: 0, y: 0, z: 0 };
  /** 命中配方：上一次的外觀與時間（同一發霰彈只播一次大的）。 */
  private readonly lastImpact = { shot: -1, look: '', at: -Infinity };
  private readonly unsubs: (() => void)[] = [];

  constructor(options: WeaponFxOptions) {
    this.options = options;
    this.config = options.config ?? FX_CONFIG;
    this.rng = options.rng ?? new Rng('shardwake:fx');
    const rand = (): number => this.rng.float();
    const c = this.config;
    this.sparks = new Sparks(c.maxSparks, rand);
    this.tracers = new Tracers(c.maxTracers);
    this.decals = new Decals(c.maxDecals, rand);
    this.explosions = new Explosions(c.maxExplosions);
    this.bolts = new PlasmaBolts(c.maxBolts);
    this.root.name = 'fx:weapons';
    this.lights = options.lights ?? new FxLightPool();
    this.root.add(this.decals.mesh, this.sparks.mesh, this.tracers.mesh, this.explosions.mesh, this.bolts.mesh, this.lights.root);
    options.scene.add(this.root);
    for (let i = 0; i < MAX_PENDING; i++) this.pending.push({ end: new THREE.Vector3(), style: fxStyleFor(undefined), element: null, index: -1 });

    const bus = options.bus;
    if (bus) {
      this.unsubs.push(
        bus.on('weapon:fire', ({ weaponId }) => this.onFire(weaponId)),
        bus.on('weapon:hitscan', (e) => this.onHitscan(e)),
        // 牆外的神軀（M7-15）：灰白石屑，不留彈孔（神軀會動）。
        bus.on('weapon:backdrop', (e) => {
          this.spawnImpact(e.point, e.normal, 'concrete', { scale: 1.4, color: STONE_CHIP, decal: false });
        }),
        // 手雷與超載有自己的特效（SupportFx、特效配方）。
        bus.on('weapon:explosion', ({ weaponId, point, normal, radius }) => {
          if (!isSupportWeapon(weaponId)) this.spawnExplosion(point, normal, radius, this.elementOptions(weaponId));
        }),
        bus.on('combat:damage', (d) => {
          if (d.kind === 'melee') this.spawnImpact(d.point, d.normal, 'metal', { scale: 1.5, decal: false });
          // 軌道穿過的每個目標前後都有噴發。
          else if (d.kind === 'hitscan' && d.source === 'player' && this.styleFor(d.weaponId).tracerKind === 'rail') this.pierce(d.point, d.dir, 0.9);
        }),
      );
    }
  }

  private styleFor(weaponId: string): WeaponFxStyle {
    return fxStyleFor(this.options.getArchetype?.(weaponId));
  }

  private get qualityMult(): number {
    return this.options.getQuality?.() === 'low' ? this.config.lowQualityMult : 1;
  }

  private elementOf(weaponId: string): ElementId | null {
    return this.options.getElement?.(weaponId) ?? null;
  }

  private elementOptions(weaponId: string): ExplosionOptions | undefined {
    const el = this.elementOf(weaponId);
    return el ? { color: roleColor(el) } : undefined;
  }

  private onFire(weaponId: string): void {
    const style = this.styleFor(weaponId);
    this.muzzleFlash = style;
    this.muzzleElement = this.elementOf(weaponId);
    if (style.flashKind === 'jets' && this.options.getGround?.(_at)) this.play('weapon.dustPush', 1.7);
  }

  /** 播一個配方（位置與法線先寫進 _at、_nm）。 */
  private play(id: string, scale: number): void {
    _play.scale = scale;
    this.options.getVfx?.()?.play(id, _play);
  }

  /** 貫穿：沿著彈道前後各噴一次。 */
  private pierce(p: Readonly<Vec3Like>, dir: Readonly<Vec3Like>, scale: number): void {
    _at.x = p.x;
    _at.y = p.y;
    _at.z = p.z;
    _nm.x = -dir.x;
    _nm.y = -dir.y;
    _nm.z = -dir.z;
    if (dir.x * dir.x + dir.y * dir.y + dir.z * dir.z > 0.01) this.play('impact.pierce', scale);
  }

  /** 下一次打到目標的火花改用這個顏色（M7-15：Boss 的弱點與外甲）；用過就清掉。 */
  tintNextHit(color: number, scale: number): void {
    this.hitColor = color;
    this.hitScale = scale;
  }
  private hitColor = -1;
  private hitScale = 1;

  private onHitscan(e: Readonly<GameEvents['weapon:hitscan']>): void {
    const style = this.styleFor(e.weaponId);
    const trio = style.tracerKind === 'trio' ? this.nextInBurst(e.shotId) : -1;
    // 點放的三發往旁邊錯開一點：彈道平行、彈著點排成一線（只有外觀，判定在正中央）。
    _side.set(0, 0, 0);
    if (trio >= 0) this.trioOffset(e.origin, e.end, trio);
    // 曳光：霰彈依機率降量（低畫質再減半）。
    const chance = style.tracerChance < 1 ? style.tracerChance * this.qualityMult : style.tracerChance;
    if (chance > 0 && this.tracerCounter.take(chance)) {
      if (this.pendingCount < MAX_PENDING) {
        const p = this.pending[this.pendingCount++]!;
        p.end.set(e.end.x, e.end.y, e.end.z);
        p.style = style;
        p.element = this.elementOf(e.weaponId);
        p.index = trio;
      }
    }
    if (e.hitWorld) this.onWorldHit(e, style);
    else if (e.targets > 0) {
      // 打到目標（命中標記與受擊回饋在 M1-12）：少量火花、不留彈孔；大小與樣式由 CombatFx 的配方決定。
      if (this.hitColor >= 0) this.spawnImpact(e.end, e.normal, 'metal', { style, scale: this.hitScale, color: this.hitColor, decal: false });
      else this.spawnImpact(e.end, e.normal, 'metal', { style, scale: 0.6, decal: false });
    }
    this.hitColor = -1;
  }

  /** 這一輪的第幾發（隔太久就重新開始）。 */
  private nextInBurst(shotId: number): number {
    const t = this.trio;
    if (shotId === t.shot) return t.index;
    t.index = this.time - t.at > 0.16 ? 0 : (t.index + 1) % 3;
    t.shot = shotId;
    t.at = this.time;
    return t.index;
  }

  /** 第幾條線的錯開（寫進 _side）：斜的一排，從任何方向都看得到三條。 */
  private trioOffset(from: Readonly<Vec3Like>, to: Readonly<Vec3Like>, index: number): void {
    const x = to.x - from.x;
    const z = to.z - from.z;
    const l = Math.hypot(x, z);
    const k = (index - 1) * TRIO_GAP;
    if (l > 1e-3) _side.set((-z / l) * k, -k * 0.55, (x / l) * k);
    else _side.set(k, 0, 0);
  }

  /** 打在世界上：依材質的配方、火花與彈孔。 */
  private onWorldHit(e: Readonly<GameEvents['weapon:hitscan']>, style: WeaponFxStyle): void {
    const surface: SurfaceType = isSurfaceType(e.surface) ? e.surface : 'metal';
    // 淺水池、熔岩面沒有碰撞，打到的是底下的地板：換成液面的外觀與位置。
    const sheets = e.normal.y > 0.5 ? this.options.getLiquids?.() : undefined;
    const sheet = sheets && sheets.length > 0 ? crossLiquid(sheets, e.origin, e.end, _wet) : null;
    const end = sheet ? _wet : e.end;
    const material = sheet ? sheet.material : e.material;
    const id = impactLookOf(material, surface);
    const look = IMPACT_LOOKS[id];
    _lift.x = end.x + _side.x;
    _lift.y = end.y + _side.y;
    _lift.z = end.z + _side.z;
    // 沒有材質資料時（移動平台、閘門）維持原本依表面的火花。
    const own = material !== undefined && material !== null && look.sparkColor !== undefined;
    const opts = _impact;
    opts.style = style;
    opts.scale = material ? look.sparks : 1;
    opts.color = own ? look.sparkColor : undefined;
    opts.intensity = own ? look.sparkIntensity : undefined;
    opts.decal = false;
    this.spawnImpact(_lift, e.normal, surface, opts);
    if (look.decal && style.decalSize > 0) this.spawnDecal(_lift, e.normal, style.decalSize * look.decalScale, 1, DECAL_STYLE[look.decal], look.heatTime);
    if (style.tracerKind === 'beam' && !sheet) this.melt(e.end, e.normal);
    if (style.impactScale <= 0) return;
    // 霰彈：同一發打在同一種表面只播一次，靠近時換成整片揚塵。
    const last = this.lastImpact;
    const first = last.shot !== e.shotId;
    if (!first && last.look === id) return;
    // 低畫質連射打同一種表面：只有第一下播完整的配方，後面靠火花與彈孔（省下一整道特效繪製）。
    const spray = last.look === id && this.time - last.at < this.config.lowSprayGap && this.options.getQuality?.() === 'low';
    last.shot = e.shotId;
    last.look = id;
    last.at = this.time;
    if (spray) return;
    const near = style.flashKind === 'fan' && Math.hypot(e.end.x - e.origin.x, e.end.y - e.origin.y, e.end.z - e.origin.z) < 8;
    _at.x = _lift.x;
    _at.y = _lift.y;
    _at.z = _lift.z;
    _nm.x = e.normal.x;
    _nm.y = e.normal.y;
    _nm.z = e.normal.z;
    const base = style.flashKind === 'fan' ? style.impactScale * 2 : style.impactScale;
    this.play(look.recipe, base);
    if (near && (id === 'stone' || id === 'metal' || id === 'cloth')) this.play('impact.dustSheet', 1);
    if (style.tracerKind === 'rail') this.pierce(e.end, this.dirOf(e), 0.8);
  }

  private dirOf(e: Readonly<GameEvents['weapon:hitscan']>): Readonly<Vec3Like> {
    const x = e.end.x - e.origin.x;
    const y = e.end.y - e.origin.y;
    const z = e.end.z - e.origin.z;
    const l = Math.hypot(x, y, z) || 1;
    _dir.x = x / l;
    _dir.y = y / l;
    _dir.z = z / l;
    return _dir;
  }

  /** 光束停在同一處：同一塊熔斑越來越大。 */
  private melt(p: Readonly<Vec3Like>, n: Readonly<Vec3Like>): void {
    const b = this.beam;
    const gap = this.time - b.at;
    const same = b.spot >= 0 && gap < MELT.keep && Math.hypot(p.x - b.x, p.y - b.y, p.z - b.z) < MELT.reach;
    if (!same) {
      b.spot = this.decals.spawn(this.time, p, n, MELT.start, 1, DECAL_STYLE.melt, 0.9);
      b.size = MELT.start;
      b.turn = (this.time * 7) % 6.28;
      b.x = p.x;
      b.y = p.y;
      b.z = p.z;
      this.stats.decals = this.decals.count;
    } else {
      b.size = Math.min(MELT.max, b.size + MELT.grow * gap);
      _at.x = b.x;
      _at.y = b.y;
      _at.z = b.z;
      this.decals.write(b.spot, this.time, _at, n, b.size, 1, b.turn, DECAL_STYLE.melt, 0.9);
    }
    b.at = this.time;
  }

  // ── 公開 API（敵人、元素特效沿用）──────────────────────

  /** 命中特效：依表面換顏色的火花，並視表面留彈孔。 */
  spawnImpact(point: Readonly<Vec3Like>, normal: Readonly<Vec3Like>, surface: SurfaceType = 'metal', opts: ImpactOptions = {}): void {
    const style = opts.style ?? fxStyleFor(undefined);
    const surf = SURFACE_IMPACT[surface] ?? SURFACE_IMPACT.metal;
    const count = this.sparkCounter.scale(style.impactSparks * surf.sparks * (opts.scale ?? 1), this.qualityMult);
    if (count > 0) {
      _spark.count = count;
      _spark.speed = style.impactSpeed;
      _spark.speedJitter = 0.6;
      _spark.spread = 0.8;
      _spark.size = style.impactSize;
      _spark.life = style.impactLife;
      _spark.color = opts.color ?? surf.color;
      _spark.intensity = opts.intensity ?? surf.intensity;
      _spark.gravity = 1;
      this.sparks.spawn(this.time, point, normal, _spark);
    }
    const decal = opts.decal ?? surf.decal;
    if (decal && style.decalSize > 0) this.spawnDecal(point, normal, style.decalSize, 1, DECAL_STYLE.metal, 0.4);
    this.stats.impacts++;
  }

  /** 彈孔貼花（size 為直徑，m）。 */
  spawnDecal(point: Readonly<Vec3Like>, normal: Readonly<Vec3Like>, size: number, heat = 1, style: number = DECAL_STYLE.scorch, heatTime = 0): void {
    this.decals.spawn(this.time, point, normal, size, heat, style, heatTime);
    this.stats.decals = this.decals.count;
  }

  /** 曳光（from → to）；style 省略時用 default 風格。整條都畫（敵人與展示用）；自己的彈道走 shoot()。 */
  spawnTracer(from: Readonly<Vec3Like>, to: Readonly<Vec3Like>, style: Readonly<WeaponFxStyle> = fxStyleFor(undefined)): void {
    this.fillTracer(style, null, NO_BOOST);
    _tracer.near = 0;
    this.tracers.spawn(this.time, from, to, _tracer);
    this.stats.tracers++;
  }

  private fillTracer(style: Readonly<WeaponFxStyle>, element: ElementId | null, boost: Readonly<BoostLook>): void {
    _tracer.color = style.tracerColor;
    _tracer.intensity = style.tracerIntensity;
    // 元素色比淡金暗得多（電弧紫、腐蝕綠）：外緣亮一點才看得出來。
    _tracer.edge = element ? roleColor(element) : style.tracerEdge;
    _tracer.edgeIntensity = style.tracerIntensity * (element ? 0.62 : 0.34) * boost.edge;
    _tracer.width = style.tracerWidth * boost.width;
    _tracer.life = style.tracerLife;
    _tracer.speed = style.tracerSpeed;
    _tracer.length = style.tracerLength;
    _tracer.style = TRACER_STYLE[style.tracerKind];
    _tracer.near = TRACER_NEAR;
    _tracer.range = style.tracerRange;
    _tracer.gain = boost.gain;
  }

  /** 自己的彈道：從這一畫面的槍口出發，依武器的畫法。 */
  private shoot(p: Readonly<PendingTracer>, boost: Readonly<BoostLook>): void {
    const { style } = p;
    this.fillTracer(style, p.element, boost);
    const kind = style.tracerKind;
    this.stats.tracers++;
    if (kind === 'beam') {
      const b = this.beam;
      // 上一條還在就接著用同一個槽位，看起來是一道連續的光束。
      if (b.slot >= 0 && this.time < b.until) this.tracers.write(b.slot, this.time, _muzzle, p.end, _tracer);
      else b.slot = this.tracers.spawn(this.time, _muzzle, p.end, _tracer);
      b.until = this.time + style.tracerLife;
      return;
    }
    if (kind === 'trio') {
      this.trioOffset(_muzzle, p.end, p.index);
      _at.x = _muzzle.x + _side.x;
      _at.y = _muzzle.y + _side.y;
      _at.z = _muzzle.z + _side.z;
      _lift.x = p.end.x + _side.x;
      _lift.y = p.end.y + _side.y;
      _lift.z = p.end.z + _side.z;
      // 第三發較亮，留得久一點。
      if (p.index === 2) {
        _tracer.gain = boost.gain * 1.8;
        _tracer.width *= 1.35;
      }
      this.tracers.spawn(this.time, _at, _lift, _tracer);
      return;
    }
    this.tracers.spawn(this.time, _muzzle, p.end, _tracer);
    if (kind === 'rail') this.railRings(p.end, style);
  }

  /** 軌道：亮線淡掉時留下一串淡環（唯一會留在空中的彈道）。 */
  private railRings(end: Readonly<THREE.Vector3>, style: Readonly<WeaponFxStyle>): void {
    _shift.subVectors(end, _muzzle);
    const dist = _shift.length();
    if (!(dist > RAIL_FROM + 1)) return;
    _shift.divideScalar(dist);
    const most = Math.max(3, Math.round(RAIL_RINGS * this.qualityMult));
    const step = Math.max(RAIL_STEP, (dist - RAIL_FROM) / most);
    const line = _tracer.width;
    _tracer.style = TRACER_STYLE.ring;
    _tracer.near = 0;
    _tracer.intensity *= 0.55;
    _tracer.edgeIntensity = (_tracer.edgeIntensity ?? 1) * 0.9;
    for (let s = RAIL_FROM; s < dist - 0.3; s += step) {
      _tracer.width = Math.min(0.6, 0.24 + s * 0.009) * (0.8 + line * 4);
      _tracer.life = style.tracerLife * 0.8;
      _at.x = _muzzle.x + _shift.x * s;
      _at.y = _muzzle.y + _shift.y * s;
      _at.z = _muzzle.z + _shift.z * s;
      this.tracers.spawn(this.time + 0.05 + (0.06 * s) / dist, _at, end, _tracer);
    }
  }

  /** 爆炸：擴散球殼、火花、焦痕、閃光點光源。 */
  spawnExplosion(point: Readonly<Vec3Like>, normal: Readonly<Vec3Like>, radius: number, opts: ExplosionOptions = {}): void {
    const c = this.config;
    _lift.x = point.x + normal.x * 0.1;
    _lift.y = point.y + normal.y * 0.1;
    _lift.z = point.z + normal.z * 0.1;
    const color = opts.color ?? (opts.hostile ? roleColor('threat') : c.explosionColor);
    const power = opts.intensity ?? c.explosionIntensity;
    this.explosions.spawn(this.time, _lift, Math.max(0.3, radius), c.explosionLife, color, opts.hostile ? power * 0.8 : power * 0.7, opts.hostile ? CORE_BLACK : c.boltColor, power);
    const n = this.sparkCounter.scale(opts.sparks ?? c.explosionSparks, this.qualityMult);
    if (n > 0) {
      _spark.count = n;
      _spark.speed = c.explosionSparkSpeed;
      _spark.speedJitter = 0.7;
      _spark.spread = 1.4;
      _spark.size = 0.03;
      _spark.life = 0.6;
      _spark.color = opts.hostile ? color : c.boltSparkColor;
      _spark.intensity = 6;
      _spark.gravity = 0.6;
      this.sparks.spawn(this.time, point, normal, _spark);
    }
    if (opts.scorch ?? true) {
      const size = radius * c.explosionScorch * 2;
      if (size > 0) this.spawnDecal(point, normal, size, c.explosionScorchHeat, DECAL_STYLE.scorch, 0.35);
    }
    if (opts.light ?? true) {
      _lift.x += normal.x * 0.4;
      _lift.y += normal.y * 0.4;
      _lift.z += normal.z * 0.4;
      this.lights.request(1, _lift, color, c.explosionLight, Math.max(0.01, c.explosionLightTime), {
        distance: c.explosionLightDistance,
        fade: 2,
        // 只有兩個光時是固定位置；多的時候每次爆炸各自一個。
        ...(this.lights.count <= 2 ? { key: 'explosion' } : {}),
      });
    }
    this.stats.explosions++;
  }

  render(alpha: number, frame: Readonly<FrameInfo>): void {
    this.advance(frame.dt, alpha);
  }

  /** 推進 dt 秒並更新所有特效（無頭測試直接呼叫）。 */
  advance(dt: number, alpha = 1): void {
    if (dt > 0) this.time += dt;
    BOLT_TIME.value = this.time % 1000;
    const c = this.config;
    const muzzle = this.options.muzzle;
    const boost = pickBoost(this.options.isOverclocked?.() ?? false, this.options.isCharged?.() ?? false);
    // 排隊的曳光：從這一畫面的槍口出發。
    if (this.pendingCount > 0 || this.muzzleFlash) {
      if (muzzle) muzzle.muzzleWorld(_muzzle);
      else _muzzle.set(0, 0, 0);
      for (let i = 0; i < this.pendingCount; i++) {
        this.shoot(this.pending[i]!, boost);
      }
      this.pendingCount = 0;
      const flash = this.muzzleFlash;
      if (flash) {
        this.lights.request(2, _muzzle, this.muzzleElement ? roleColor(this.muzzleElement) : flash.flashColor, flash.flashLight, Math.max(0.02, flash.flashTime * 1.2), { distance: c.muzzleLightDistance, key: 'muzzle' });
        this.muzzleFlash = null;
      }
    }
    // 光束的起點每畫面跟著槍口。
    const beam = this.beam;
    if (beam.slot >= 0) {
      if (this.time >= beam.until) beam.slot = -1;
      else if (muzzle) this.tracers.moveStart(beam.slot, muzzle.muzzleWorld(_muzzle));
    }
    // 光源池：槍口、爆炸與其他特效的亮度。
    this.lights.update(dt);

    // 電漿投射物。
    const bolts = this.bolts;
    bolts.begin();
    const pool = this.options.ballistics?.projectiles;
    if (pool) {
      let haveMuzzle = false;
      pool.forEachActive((p) => {
        if (!haveMuzzle) {
          if (muzzle) muzzle.muzzleWorld(_muzzle);
          else _muzzle.set(p.origin.x, p.origin.y, p.origin.z);
          haveMuzzle = true;
        }
        const radius = Math.max(0.05, p.def.projectile?.radius ?? 0.15) * c.boltGlowScale;
        _shift.set(_muzzle.x - p.origin.x, _muzzle.y - p.origin.y, _muzzle.z - p.origin.z);
        const dx = p.position.x - p.origin.x;
        const dy = p.position.y - p.origin.y;
        const dz = p.position.z - p.origin.z;
        const w = clamp01(1 - Math.hypot(dx, dy, dz) / 8);
        const el = p.def.element?.type;
        const color = el ? roleColor(el) : c.boltColor;
        bolts.add(p, alpha, radius * Math.min(1.35, boost.width), c.boltTrail, color, c.boltIntensity * 0.3 * boost.gain, _shift, w * w, BOLT_STYLE.orb);
        // 照亮沿途的地面（高、極致；低與中沒有空位）。
        this.lights.request(2, p.position, color, c.boltLight, 0.09, BOLT_LIGHT);
      });
    }
    bolts.end();

    this.sparks.update(this.time, c.sparkGravity, c.sparkStretch);
    this.tracers.update(this.time);
    this.decals.update(this.time, c.decalHeatTime, c.decalLift);
    this.explosions.update(this.time);
  }

  /** 清除所有特效（換關卡、重設）。 */
  clear(): void {
    this.sparks.clear();
    this.tracers.clear();
    this.decals.clear();
    this.explosions.clear();
    this.lights.clear();
    this.muzzleFlash = null;
    this.pendingCount = 0;
    this.beam.slot = this.beam.spot = -1;
    this.trio.at = -Infinity;
    this.stats.decals = 0;
  }

  dispose(): void {
    for (const u of this.unsubs.splice(0)) u();
    this.root.removeFromParent();
    this.sparks.dispose();
    this.tracers.dispose();
    this.decals.dispose();
    this.explosions.dispose();
    this.bolts.dispose();
    this.lights.dispose();
  }
}
