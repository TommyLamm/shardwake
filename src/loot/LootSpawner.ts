// 掉落生成器與地面物品（M2-03）。
//
// 流程：drop(來源, 位置) → 掉落表擲骰（LootTables.rollDrops）→ 每個掉落物生成一個地面物品：
//   1. 安全起點（origin）：從掉落位置往下找地面；找不到或落在 killVolume（深坑上方）時改用玩家腳下的地面。
//   2. 噴出方向：隨機水平方向，先用射線預測落點——水平方向不能撞牆、落點下方要有地面、不在 killVolume、
//      高度差不大；試 ejectTries 次都不行就往上彈（落回原處）。
//   3. Rapier 動態剛體（開 CCD）只和世界碰撞：武器用槍模包圍盒的長方體、拾取物用小方塊（球在斜坡上會一直滾）。
//   4. 靜止判定：剛體睡眠、或速度低於 settleSpeed 持續 settleTime 秒、或飛行超過 maxFlightTime 秒。
//      靜止後檢查有沒有卡在牆裡、下方有沒有地面；不合格就移回 origin（respawned）。靜止的物品移除剛體，只保留姿態。
//   5. 飛行途中掉進 killVolume 或低於 minY：立刻移回 origin。
// - 裝備模組（M2-06）：與武器相同的流程（BatchedMesh、光柱、互動：點按 = 放入背包、長按 = 裝備到模組欄；options.takeModule 決定結果），
//   與武器共用 maxWeapons 上限（「實體物品」）。
// - 武器：在互動系統登記（點按 = 放入背包、長按 = 裝備；由 options.takeWeapon 決定結果），靜止後顯示稀有度光柱與地面光圈。
// - 彈藥、晶幣、修復球：玩家靠近（magnetRadius）且能收下時被吸過去，碰到（collectRadius）就收下（options.collect）。
// - 上限：武器 maxWeapons 個，超過時先移除最舊、稀有度最低的已靜止武器；拾取物 maxPickups 個，超過時移除最舊的。
// - physics:reset（換關卡、重設世界）時清空。
// - 外觀的姿態（M7-20）只是演出，不動 g.pos：武器落地後斜插在地上；傳說與原型落下時減速、懸停在光柱裡（儀式期間照樣能拾取）；
//   寶箱的掉落物從箱口依序飛到各自的位置；被吸過去的拾取物拉一條短尾。
// 地面物品只在記憶體中（離開關卡就消失；M2-04 的存檔不保存地面物品）。
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents, LootKind } from '@/core/events';
import { SystemOrder, type GameSystem } from '@/core/Game';
import { Rng } from '@/core/Rng';
import { LootBeams } from '@/fx/LootBeam';
import { t } from '@/i18n';
import type { Interactable, InteractionSystem } from '@/interaction';
import { GroundVisuals, pickupGlow, type GroundGeometry, type PickupShape } from '@/loot/GroundVisuals';
import type { ItemInstance } from '@/loot/ItemInstance';
import { generateModule } from '@/gear/ModuleGenerator';
import type { GearItem, ModuleItem } from '@/gear/ModuleItem';
import { buildModuleGeometry, moduleModelKey } from '@/gear/ModuleModel';
import {
  createPityState,
  DROP_CONFIG,
  rollDrops,
  type DropConfig,
  type DropContext,
  type DropRoll,
  type DropSource,
  type PityState,
} from '@/loot/LootTables';
import { RARITIES, type RarityId } from '@/loot/tables/rarity';
import { generate, toWeaponDef } from '@/loot/WeaponGenerator';
import { COLLISION_PRESETS, QueryMask } from '@/physics/groups';
import type { Physics, Vec3Like } from '@/physics/Physics';
import { AMMO_CONFIG, type AmmoPoolId } from '@/weapons/AmmoPools';
import type { WeaponModelFactory } from '@/weapons/WeaponModelFactory';

export interface LootSpawnerConfig {
  /** 地面武器上限（超過時移除最舊、稀有度最低的）。 */
  maxWeapons: number;
  /** 地面拾取物上限。 */
  maxPickups: number;
  /** 噴出速度：水平（m/s）、向上（m/s）、隨機比例。 */
  ejectSpeed: number;
  ejectUp: number;
  ejectJitter: number;
  /** 噴出方向的嘗試次數。 */
  ejectTries: number;
  /** 預測落點可接受的高度差（m）。 */
  maxDropHeight: number;
  restitution: number;
  friction: number;
  linearDamping: number;
  angularDamping: number;
  /** 靜止判定：速度（m/s）與持續時間（s）、最長飛行時間（s）。 */
  settleSpeed: number;
  settleTime: number;
  maxFlightTime: number;
  /** 低於這個高度一律視為掉出地圖（m）。 */
  minY: number;
  /** 拾取物離地高度（m）。 */
  pickupHover: number;
  /** 拾取物的吸附半徑、吸附速度（m/s）、收下距離（m）、生成後多久才會被吸（s）。 */
  magnetRadius: number;
  magnetSpeed: number;
  collectRadius: number;
  pickupDelay: number;
  /** 修復球回復的生命。 */
  orbHeal: number;
  /** 地面武器生成後多久可以拾取（s）。 */
  weaponPickupDelay: number;
  /** 擊殺的掉落物幾秒後才看得到、幾秒長到原大（M7-17；只有外觀，掉落、碰撞與撿取的時間不變）。 */
  revealDelay: number;
  revealTime: number;
  /** 武器落地後斜插：往下傾的角度（度）、槍口沒入地面的深度（m）、擺正花多久（s）。 */
  plantAngle: number;
  plantSink: number;
  poseTime: number;
  /** 傳說與原型懸停的高度（m）、上下浮動（m）與每秒轉幾度。 */
  hoverHeight: number;
  hoverBob: number;
  hoverSpin: number;
  /** 這個距離內有敵人時，傳說與原型的儀式縮短（m）。 */
  threatRadius: number;
  /** 拾取物的地面光暈半徑與被吸過去時的尾巴長度（m）。 */
  haloRadius: number;
  tailLength: number;
  /** 寶箱掉落物：每件相隔幾秒、從箱口飛到定位幾秒。 */
  chestStagger: number;
  chestFly: number;
}

export const LOOT_SPAWNER_CONFIG: LootSpawnerConfig = {
  maxWeapons: 60,
  maxPickups: 48,
  ejectSpeed: 2.6,
  ejectUp: 4.6,
  ejectJitter: 0.35,
  ejectTries: 8,
  maxDropHeight: 1.6,
  restitution: 0.22,
  friction: 0.85,
  linearDamping: 0.15,
  angularDamping: 0.9,
  settleSpeed: 0.18,
  settleTime: 0.25,
  maxFlightTime: 5,
  minY: -40,
  pickupHover: 0.32,
  magnetRadius: 3,
  magnetSpeed: 9,
  collectRadius: 0.65,
  pickupDelay: 0.45,
  orbHeal: 35,
  weaponPickupDelay: 0.2,
  revealDelay: 0.25,
  revealTime: 0.1,
  plantAngle: 54,
  plantSink: 0.12,
  poseTime: 0.22,
  hoverHeight: 0.62,
  hoverBob: 0.04,
  hoverSpin: 26,
  threatRadius: 16,
  haloRadius: 0.34,
  tailLength: 0.75,
  chestStagger: 0.04,
  chestFly: 0.2,
};

/** 這個稀有度階級以上有儀式（傳說、原型）。 */
export const CEREMONY_TIER = 4;

/** 地面物品。 */
export interface GroundItem {
  readonly id: number;
  readonly kind: LootKind;
  /** 武器或模組（M2-06）；拾取物為 null。 */
  readonly item: GearItem | null;
  readonly rarity: RarityId | null;
  readonly pool: AmmoPoolId | null;
  readonly amount: number;
  readonly source: string;
  state: 'flying' | 'settled' | 'magnet';
  readonly pos: THREE.Vector3;
  readonly quat: THREE.Quaternion;
  /** 安全落點（地面上的點）。 */
  readonly origin: THREE.Vector3;
  /** 光柱底部的高度（地面）。 */
  groundY: number;
  age: number;
  /** 幾秒後才顯示（0 = 立刻）。 */
  reveal: number;
  /** 從哪裡飛過來（寶箱的箱口；只有外觀）。 */
  from: THREE.Vector3 | null;
  /** 落地後擺姿勢的進度（s）；≥ poseTime = 擺好了。 */
  pose: number;
  /** 目標姿態（只有外觀）。 */
  readonly restPos: THREE.Vector3;
  readonly restQuat: THREE.Quaternion;
  slowTime: number;
  respawned: boolean;
  body: RAPIER.RigidBody | null;
  collider: RAPIER.Collider | null;
  generation: number;
  geom: GroundGeometry | null;
  instance: number;
  pickup: number;
  beam: number;
  phase: number;
  interactable: (Interactable & { readonly ground: GroundItem }) | null;
  unregister: (() => void) | null;
  /** 半邊長（武器）／半徑（拾取物）。 */
  readonly half: THREE.Vector3;
}

export interface LootLevelLike {
  isInKillVolume(p: Readonly<Vec3Like>): boolean;
}

export interface LootSpawnerOptions {
  physics: Physics;
  factory: WeaponModelFactory;
  parent: THREE.Object3D;
  bus?: EventBus<GameEvents>;
  interaction?: InteractionSystem | null;
  getLevel: () => LootLevelLike | null;
  /** 玩家身體中心（死亡、除錯飛行時可回傳 null：不吸附拾取物）。 */
  getPlayerCenter: (out: Vec3Like) => Vec3Like | null;
  /** 掉落的預設情境（等級、難度、彈藥需求）。 */
  dropContext: () => DropContext;
  /** 光柱顯示的最低稀有度階級（設定「掉落光柱」）。 */
  beamMinTier: () => number;
  /** 傳說掉落的字形屬於哪位守序者（0–3，依生態區；省略 = 0）。 */
  warden?: () => number;
  /** 附近有沒有威脅：有的話傳說與原型的儀式縮短（省略 = 沒有）。 */
  threatNear?: (p: Readonly<Vec3Like>, radius: number) => boolean;
  /** 拾取武器：equip = 長按裝備。回傳 true = 從地上移除。 */
  takeWeapon: (item: ItemInstance, equip: boolean, ground: GroundItem) => boolean;
  /** 拾取模組（M2-06）：equip = 長按裝備到模組欄。回傳 true = 從地上移除。省略時模組不能拾取。 */
  takeModule?: (item: ModuleItem, equip: boolean, ground: GroundItem) => boolean;
  /** 拾取物能不能收下（彈藥滿了、生命滿了時回傳 false，物品留在地上）。 */
  canCollect: (kind: LootKind, pool: AmmoPoolId | null) => boolean;
  /** 收下拾取物；回傳實際加入的量。 */
  collect: (kind: LootKind, pool: AmmoPoolId | null, amount: number) => number;
  /** 彈藥盒的量（省略 = AMMO_CONFIG 的 pickup）。 */
  ammoAmount?: (pool: AmmoPoolId) => number;
  config?: LootSpawnerConfig;
  dropConfig?: DropConfig;
  seed?: number;
}

export interface SpawnOptions {
  source?: string;
  /** false = 不噴出（原地落下；面板的稀有度展示用）。 */
  eject?: boolean;
  /** 指定初速（覆蓋噴出方向）。 */
  velocity?: Readonly<Vec3Like>;
  /** 指定 yaw（弧度；不噴出時的朝向）。 */
  yaw?: number;
}

const PICKUP_COLORS: Record<'credits' | 'orb', string> = { credits: '#ffd84a', orb: '#3dffb0' };
const DOWN = { x: 0, y: -1, z: 0 };
const RAD = Math.PI / 180;
const _shownPos = new THREE.Vector3();
const _shownQuat = new THREE.Quaternion();
const _dir = new THREE.Vector3();
const _glow = new THREE.Color();
const _tail = { x: 0, y: 0, z: 0 };
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _a = { x: 0, y: 0, z: 0 };
const _b = { x: 0, y: 0, z: 0 };
const _player = { x: 0, y: 0, z: 0 };
const IDENT = { x: 0, y: 0, z: 0, w: 1 };

/** 實體物品（武器、模組）：剛體姿態、BatchedMesh、光柱、互動；其餘是會被吸過去的拾取物。 */
function isSolid(g: { readonly kind: LootKind }): boolean {
  return g.kind === 'weapon' || g.kind === 'module';
}

export class LootSpawner implements GameSystem {
  readonly name = 'loot';
  readonly order = SystemOrder.world + 5;
  readonly config: LootSpawnerConfig;
  readonly dropConfig: DropConfig;
  readonly visuals: GroundVisuals;
  readonly beams: LootBeams;
  readonly items: GroundItem[] = [];
  // 換裝成功後才移除新物品。暫借它的名額，失敗時仍可原地拾取。
  private replacing: GroundItem | null = null;
  readonly pity: PityState = createPityState();
  rng: Rng;
  /** 累計統計（面板、測試）。 */
  readonly stats = { spawned: 0, settled: 0, respawned: 0, despawned: 0, collected: 0 };
  private nextId = 1;
  private time = 0;
  private beamTier = -1;
  private reveal = 0;
  private from: Readonly<Vec3Like> | null = null;
  private stagger = 0;
  private shownTime = 0;
  private hasPlayer = false;
  private readonly offReset: () => void;
  private readonly probe = new RAPIER.Ball(0.008);

  constructor(private readonly options: LootSpawnerOptions) {
    this.config = options.config ?? LOOT_SPAWNER_CONFIG;
    this.dropConfig = options.dropConfig ?? DROP_CONFIG;
    this.rng = new Rng(options.seed ?? (Math.random() * 0x100000000) >>> 0);
    const maxW = Math.max(1, Math.floor(this.config.maxWeapons)) + 8;
    this.visuals = new GroundVisuals(options.factory, maxW, Math.min(96, maxW + 4), Math.max(8, Math.floor(this.config.maxPickups)) + 8);
    // 多留的槽位給拾取物的光暈與寶箱的光扇（Chests）。
    this.beams = new LootBeams(maxW + Math.max(8, Math.floor(this.config.maxPickups)) + 8 + 16);
    options.parent.add(this.visuals.root, this.beams.root);
    this.offReset = options.bus?.on('physics:reset', () => this.clear()) ?? (() => {});
  }

  get weaponCount(): number {
    let n = 0;
    for (const g of this.items) if (g.kind === 'weapon') n++;
    return n;
  }

  get moduleCount(): number {
    let n = 0;
    for (const g of this.items) if (g.kind === 'module') n++;
    return n;
  }

  /** 武器 + 模組（共用 maxWeapons 上限）。 */
  get solidCount(): number {
    let n = 0;
    for (const g of this.items) if (isSolid(g)) n++;
    return n;
  }

  get pickupCount(): number {
    return this.items.length - this.solidCount;
  }

  get flyingCount(): number {
    let n = 0;
    for (const g of this.items) if (g.state === 'flying') n++;
    return n;
  }

  /** 互動物對應的地面物品（物品卡用）。 */
  groundOf(it: Interactable | null | undefined): GroundItem | null {
    const g = (it as { ground?: GroundItem } | null | undefined)?.ground;
    return g && this.items.includes(g) ? g : null;
  }

  // ── 掉落 ───────────────────────────────────────────────

  /** 依來源擲骰並生成所有掉落物。from = 從哪裡依序飛出來（寶箱的箱口；只有外觀）。 */
  drop(source: DropSource, at: Readonly<Vec3Like>, ctx?: Partial<DropContext>, reveal = 0, from: Readonly<Vec3Like> | null = null): DropRoll {
    this.reveal = reveal;
    this.from = from;
    this.stagger = 0;
    const base = this.options.dropContext();
    const full: DropContext = { ...base, ...ctx };
    const roll = rollDrops(source, full, this.rng, this.pity, this.dropConfig);
    for (const w of roll.weapons) {
      const item = generate({ level: w.level, seed: w.seed, rarity: w.rarity, acquiredAt: 0 });
      this.spawnWeapon(item, at, { source });
    }
    for (const pool of roll.ammo) this.spawnPickup('ammo', at, { source, pool });
    for (const c of roll.credits) this.spawnPickup('credits', at, { source, amount: c });
    for (let i = 0; i < roll.orbs; i++) this.spawnPickup('orb', at, { source, amount: this.config.orbHeal });
    for (const m of roll.modules) {
      const item = generateModule({ level: m.level, seed: m.seed, rarity: m.rarity, acquiredAt: 0 });
      this.spawnModule(item, at, { source });
    }
    this.reveal = 0;
    this.from = null;
    return roll;
  }

  private reserveSolid(opts: SpawnOptions): boolean {
    if (opts.source === 'swap' && this.replacing) return true;
    while (this.solidCount >= Math.max(1, this.config.maxWeapons)) if (!this.evictWeapon()) return false;
    return true;
  }

  /** 生成一把地面武器。 */
  spawnWeapon(item: ItemInstance, at: Readonly<Vec3Like>, opts: SpawnOptions = {}): GroundItem | null {
    if (!this.reserveSolid(opts)) return null;
    const def = toWeaponDef(item);
    let geom = this.visuals.acquireGeometry(def.model);
    if (!geom && !this.replacing && this.evictWeapon()) geom = this.visuals.acquireGeometry(def.model);
    if (!geom) return null;
    const instance = this.visuals.addWeapon(geom);
    if (instance < 0) {
      this.visuals.releaseGeometry(geom);
      return null;
    }
    const g = this.makeItem('weapon', item, item.rarity, null, 1, opts.source ?? 'drop', geom.halfExtents);
    g.geom = geom;
    g.instance = instance;
    g.beam = this.beams.alloc();
    this.launch(g, at, opts);
    this.registerWeapon(g);
    this.placeSolid(g, 0);
    return g;
  }

  /** 生成一個地面模組（M2-06）。 */
  spawnModule(item: ModuleItem, at: Readonly<Vec3Like>, opts: SpawnOptions = {}): GroundItem | null {
    if (!this.reserveSolid(opts)) return null;
    const key = moduleModelKey(item.slot, item.rarity, item.variant);
    const build = (): THREE.BufferGeometry => buildModuleGeometry(item.slot, item.rarity, item.variant);
    let geom = this.visuals.acquireCustomGeometry(key, build);
    if (!geom && !this.replacing && this.evictWeapon()) geom = this.visuals.acquireCustomGeometry(key, build);
    if (!geom) return null;
    const instance = this.visuals.addWeapon(geom);
    if (instance < 0) {
      this.visuals.releaseGeometry(geom);
      return null;
    }
    const g = this.makeItem('module', item, item.rarity, null, 1, opts.source ?? 'drop', geom.halfExtents);
    g.geom = geom;
    g.instance = instance;
    g.beam = this.beams.alloc();
    this.launch(g, at, opts);
    this.registerWeapon(g);
    this.placeSolid(g, 0);
    return g;
  }

  /** 生成一個拾取物（彈藥盒、晶幣、修復球）。 */
  spawnPickup(kind: Exclude<LootKind, 'weapon' | 'module'>, at: Readonly<Vec3Like>, opts: SpawnOptions & { pool?: AmmoPoolId; amount?: number } = {}): GroundItem | null {
    while (this.pickupCount >= Math.max(1, this.config.maxPickups)) if (!this.evictPickup()) break;
    const slot = this.visuals.addPickup(kind as PickupShape);
    if (slot < 0) return null;
    const pool = kind === 'ammo' ? (opts.pool ?? 'normal') : null;
    const amount =
      opts.amount ??
      (kind === 'ammo' && pool ? (this.options.ammoAmount?.(pool) ?? AMMO_CONFIG.pools[pool].pickup) : kind === 'orb' ? this.config.orbHeal : 1);
    const r = kind === 'orb' ? 0.14 : 0.12;
    const g = this.makeItem(kind, null, null, pool, amount, opts.source ?? 'drop', new THREE.Vector3(r, r, r));
    g.pickup = slot;
    g.beam = this.beams.alloc();
    this.visuals.setPickupColor(slot, kind === 'ammo' && pool ? AMMO_CONFIG.pools[pool].color : PICKUP_COLORS[kind as 'credits' | 'orb']);
    this.launch(g, at, opts);
    this.placePickup(g);
    return g;
  }

  private makeItem(
    kind: LootKind,
    item: GearItem | null,
    rarity: RarityId | null,
    pool: AmmoPoolId | null,
    amount: number,
    source: string,
    half: THREE.Vector3,
  ): GroundItem {
    const g: GroundItem = {
      id: this.nextId++,
      kind,
      item,
      rarity,
      pool,
      amount,
      source,
      state: 'flying',
      pos: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      origin: new THREE.Vector3(),
      groundY: 0,
      age: 0,
      // 寶箱的掉落物一件接一件；最後一件也不超過三件的間隔，整段才不會拖長。
      reveal: this.reveal + (this.from ? Math.min(3, this.stagger++) * this.config.chestStagger : 0),
      from: this.from ? new THREE.Vector3(this.from.x, this.from.y, this.from.z) : null,
      pose: Infinity,
      restPos: new THREE.Vector3(),
      restQuat: new THREE.Quaternion(),
      slowTime: 0,
      respawned: false,
      body: null,
      collider: null,
      generation: -1,
      geom: null,
      instance: -1,
      pickup: -1,
      beam: -1,
      phase: this.rng.float(),
      interactable: null,
      unregister: null,
      half: half.clone(),
    };
    this.items.push(g);
    this.stats.spawned++;
    return g;
  }

  // ── 安全生成 ───────────────────────────────────────────

  /** 地面高度（在 x, z 從 fromY 往下找；找不到回傳 null）。 */
  private groundBelow(x: number, fromY: number, z: number, maxDist: number): { y: number; ny: number } | null {
    _a.x = x;
    _a.y = fromY;
    _a.z = z;
    const hit = this.options.physics.raycast(_a, DOWN, maxDist, QueryMask.world);
    return hit ? { y: hit.point.y, ny: hit.normal.y } : null;
  }

  private killed(x: number, y: number, z: number): boolean {
    _b.x = x;
    _b.y = y;
    _b.z = z;
    return this.options.getLevel()?.isInKillVolume(_b) ?? false;
  }

  /** 找安全起點：掉落位置下方的地面，不行就用玩家腳下的地面，再不行用掉落位置本身。 */
  private findOrigin(at: Readonly<Vec3Like>, out: THREE.Vector3): void {
    const g = this.groundBelow(at.x, at.y + 0.5, at.z, 12);
    if (g && g.ny > 0.5 && !this.killed(at.x, g.y + 0.1, at.z)) {
      out.set(at.x, g.y, at.z);
      return;
    }
    const p = this.options.getPlayerCenter(_player);
    if (p) {
      const pg = this.groundBelow(p.x, p.y + 0.5, p.z, 6);
      if (pg && !this.killed(p.x, pg.y + 0.1, p.z)) {
        out.set(p.x, pg.y, p.z);
        return;
      }
    }
    out.set(at.x, at.y, at.z);
  }

  /** 噴出方向的落點是否安全。 */
  private landingOk(origin: Readonly<THREE.Vector3>, dx: number, dz: number, dist: number): boolean {
    _a.x = origin.x;
    _a.y = origin.y + 0.6;
    _a.z = origin.z;
    _b.x = dx;
    _b.y = 0;
    _b.z = dz;
    if (this.options.physics.raycast(_a, _b, dist + 0.35, QueryMask.world)) return false;
    const lx = origin.x + dx * dist;
    const lz = origin.z + dz * dist;
    const g = this.groundBelow(lx, origin.y + 0.6, lz, this.config.maxDropHeight + 0.6);
    if (!g || g.ny < 0.6) return false;
    if (Math.abs(g.y - origin.y) > this.config.maxDropHeight) return false;
    return !this.killed(lx, g.y + 0.1, lz);
  }

  private launch(g: GroundItem, at: Readonly<Vec3Like>, opts: SpawnOptions): void {
    const cfg = this.config;
    this.findOrigin(at, g.origin);
    g.groundY = g.origin.y;
    const rng = this.rng;
    // 噴出速度。
    let vx = 0;
    let vy = 0;
    let vz = 0;
    if (opts.velocity) {
      vx = opts.velocity.x;
      vy = opts.velocity.y;
      vz = opts.velocity.z;
    } else if (opts.eject !== false) {
      const up = cfg.ejectUp * (1 - cfg.ejectJitter * 0.5 + cfg.ejectJitter * rng.float());
      const speed = cfg.ejectSpeed * (1 - cfg.ejectJitter + cfg.ejectJitter * 2 * rng.float());
      // 預估飛行時間（上升 + 落回原高度）× 水平速度 ≈ 落點距離（阻尼讓實際落點近一點）。
      const flight = (2 * up) / Math.max(0.1, Math.abs(this.options.physics.config.worldGravityY));
      const dist = speed * flight * 0.85;
      let found = false;
      const start = rng.float() * Math.PI * 2;
      for (let i = 0; i < Math.max(1, cfg.ejectTries); i++) {
        const yaw = start + (i * Math.PI * 2 * 0.381966) + rng.range(-0.3, 0.3);
        const dx = Math.cos(yaw);
        const dz = Math.sin(yaw);
        if (this.landingOk(g.origin, dx, dz, dist)) {
          vx = dx * speed;
          vz = dz * speed;
          found = true;
          break;
        }
      }
      vy = found ? up : up * 0.7;
    }
    // 起始位置：掉落位置（不低於地面 + 0.6），重疊時往上抬。
    const lift = Math.max(g.half.x, g.half.y, g.half.z) + 0.1;
    const physics = this.options.physics;
    let sx = g.origin.x;
    let sz = g.origin.z;
    let sy = Math.max(at.y, g.origin.y + 0.6 + lift * 0.5);
    if (Math.hypot(at.x - g.origin.x, at.z - g.origin.z) < 0.01) {
      sx = at.x;
      sz = at.z;
    }
    // 拾取物也用長方體（球在斜坡上會一直滾）。
    const shape = new RAPIER.Cuboid(g.half.x, g.half.y, g.half.z);
    const yaw0 = opts.yaw ?? rng.float() * Math.PI * 2;
    // 不噴出的武器側躺（繞槍管軸 z 轉 90°）。
    _q.setFromEuler(_e.set(0, yaw0, g.kind === 'weapon' && opts.eject === false ? Math.PI / 2 : 0, 'YXZ'));
    for (let k = 0; k < 6; k++) {
      _a.x = sx;
      _a.y = sy;
      _a.z = sz;
      if (physics.overlap(shape, _a, QueryMask.world, _q, null, 1) === 0) break;
      sy += 0.35;
    }
    g.pos.set(sx, sy, sz);
    g.quat.copy(_q);
    // 剛體。
    const world = physics.world;
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(sx, sy, sz)
      .setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w })
      .setLinvel(vx, vy, vz)
      .setAngvel({ x: rng.range(-4, 4), y: rng.range(-3, 3), z: rng.range(-4, 4) })
      .setLinearDamping(cfg.linearDamping)
      .setAngularDamping(cfg.angularDamping)
      .setCcdEnabled(true)
      .setCanSleep(true);
    if (opts.eject === false && !opts.velocity) bodyDesc.setAngvel({ x: 0, y: 0, z: 0 });
    const body = world.createRigidBody(bodyDesc);
    const colDesc = RAPIER.ColliderDesc.cuboid(g.half.x, g.half.y, g.half.z)
      .setCollisionGroups(COLLISION_PRESETS.loot)
      .setSolverGroups(COLLISION_PRESETS.loot)
      .setRestitution(cfg.restitution)
      .setFriction(cfg.friction)
      .setDensity(isSolid(g) ? 400 : 200);
    const collider = world.createCollider(colDesc, body);
    physics.markDirty();
    g.body = body;
    g.collider = collider;
    g.generation = physics.generation;
    g.state = 'flying';
    g.age = 0;
    g.slowTime = 0;
    this.options.bus?.emit('loot:drop', {
      kind: g.kind,
      rarity: g.rarity,
      source: g.source,
      position: { x: sx, y: sy, z: sz },
    });
  }

  private registerWeapon(g: GroundItem): void {
    const inter = this.options.interaction;
    if (!inter || !g.item) return;
    const item = g.item;
    const it: Interactable & { readonly ground: GroundItem } = {
      kind: 'loot',
      ground: g,
      radius: Math.max(0.18, Math.max(g.half.x, g.half.y, g.half.z) * 0.8),
      holdTime: 0.45,
      getPosition: (out) => {
        out.x = g.pos.x;
        out.y = g.pos.y;
        out.z = g.pos.z;
        return out;
      },
      enabled: () => g.age >= this.config.weaponPickupDelay && g.state !== 'magnet',
      prompt: () => ({ press: t('loot.press'), hold: t('loot.hold') }),
      onPress: () => (item.kind === 'module' ? this.takeModule(g, item, false) : this.takeWeapon(g, item, false)),
      onHold: () => (item.kind === 'module' ? this.takeModule(g, item, true) : this.takeWeapon(g, item, true)),
    };
    g.interactable = it;
    g.unregister = inter.register(it);
  }

  /** 拾取武器（互動系統呼叫；測試也可直接呼叫）。 */
  takeWeapon(g: GroundItem, item: ItemInstance, equip: boolean): boolean {
    if (!this.items.includes(g)) return false;
    this.replacing = equip ? g : null;
    try {
      if (!this.options.takeWeapon(item, equip, g)) return false;
    } finally {
      this.replacing = null;
    }
    this.stats.collected++;
    this.remove(g);
    return true;
  }

  /** 拾取模組（M2-06；互動系統呼叫；測試也可直接呼叫）。 */
  takeModule(g: GroundItem, item: ModuleItem, equip: boolean): boolean {
    if (!this.items.includes(g)) return false;
    this.replacing = equip ? g : null;
    try {
      if (!this.options.takeModule?.(item, equip, g)) return false;
    } finally {
      this.replacing = null;
    }
    this.stats.collected++;
    this.remove(g);
    return true;
  }

  // ── 每步 ───────────────────────────────────────────────

  fixedUpdate(dt: number): void {
    this.step(dt);
  }

  step(dt: number): void {
    this.time += dt;
    const cfg = this.config;
    const physics = this.options.physics;
    const player = this.options.getPlayerCenter(_player);
    this.hasPlayer = player !== null;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const g = this.items[i]!;
      g.age += dt;
      if (g.state === 'flying') {
        const body = g.body;
        if (!body || g.generation !== physics.generation) {
          this.respawn(g);
          continue;
        }
        const tr = body.translation();
        const rot = body.rotation();
        g.pos.set(tr.x, tr.y, tr.z);
        g.quat.set(rot.x, rot.y, rot.z, rot.w);
        if (g.pos.y < cfg.minY || this.killed(g.pos.x, g.pos.y, g.pos.z) || !Number.isFinite(g.pos.y)) {
          this.respawn(g);
          continue;
        }
        const lv = body.linvel();
        const speed = Math.hypot(lv.x, lv.y, lv.z);
        g.slowTime = speed < cfg.settleSpeed ? g.slowTime + dt : 0;
        if (body.isSleeping() || g.slowTime >= cfg.settleTime || g.age >= cfg.maxFlightTime) this.settle(g);
        continue;
      }
      if (isSolid(g)) continue;
      // 拾取物：吸附與收下。
      if (!player || g.age < cfg.pickupDelay) {
        if (g.state === 'magnet') this.dropMagnet(g);
        continue;
      }
      const dx = player.x - g.pos.x;
      const dy = player.y - g.pos.y;
      const dz = player.z - g.pos.z;
      const dist = Math.hypot(dx, dy, dz);
      if (g.state === 'settled') {
        if (dist <= cfg.magnetRadius && this.options.canCollect(g.kind, g.pool)) g.state = 'magnet';
        else continue;
      }
      if (!this.options.canCollect(g.kind, g.pool)) {
        this.dropMagnet(g);
        continue;
      }
      if (dist <= cfg.collectRadius) {
        this.collectPickup(g);
        continue;
      }
      if (dist > cfg.magnetRadius * 1.6) {
        this.dropMagnet(g);
        continue;
      }
      const k = Math.min(1, (cfg.magnetSpeed * dt * (1 + (cfg.magnetRadius - Math.min(dist, cfg.magnetRadius)) / Math.max(0.1, cfg.magnetRadius))) / dist);
      g.pos.x += dx * k;
      g.pos.y += dy * k;
      g.pos.z += dz * k;
    }
  }

  private collectPickup(g: GroundItem): void {
    const amount = this.options.collect(g.kind, g.pool, g.amount);
    this.stats.collected++;
    this.options.bus?.emit('loot:pickup', {
      kind: g.kind,
      rarity: null,
      name: '',
      amount,
      equipped: false,
      pool: g.pool,
    });
    this.remove(g);
  }

  /** 吸附中斷：落回下方地面。 */
  private dropMagnet(g: GroundItem): void {
    g.state = 'settled';
    const gr = this.groundBelow(g.pos.x, g.pos.y + 0.3, g.pos.z, 6);
    if (gr && !this.killed(g.pos.x, gr.y + 0.1, g.pos.z)) {
      g.pos.y = gr.y + this.config.pickupHover;
      g.groundY = gr.y;
    } else {
      g.pos.set(g.origin.x, g.origin.y + this.config.pickupHover, g.origin.z);
      g.groundY = g.origin.y;
    }
    this.writeHalo(g);
  }

  private removeBody(g: GroundItem): void {
    const physics = this.options.physics;
    if (g.body && g.generation === physics.generation && !physics.isDisposed) {
      const world = physics.world;
      if (world.getRigidBody(g.body.handle)) world.removeRigidBody(g.body);
      physics.markDirty();
    }
    g.body = null;
    g.collider = null;
  }

  /** 靜止：檢查位置，移除剛體。 */
  private settle(g: GroundItem): void {
    const physics = this.options.physics;
    const collider = g.collider;
    // 卡在牆裡（中心在世界幾何內）或下方沒有地面：移回安全落點。
    _a.x = g.pos.x;
    _a.y = g.pos.y;
    _a.z = g.pos.z;
    const stuck = physics.overlap(this.probe, _a, QueryMask.world, IDENT, collider, 1) > 0;
    const gr = this.groundBelow(g.pos.x, g.pos.y + 0.05, g.pos.z, Math.max(g.half.x, g.half.y, g.half.z) + 1.2);
    if (stuck || !gr || this.killed(g.pos.x, gr.y + 0.1, g.pos.z)) {
      this.respawn(g);
      return;
    }
    this.removeBody(g);
    g.state = 'settled';
    g.groundY = gr.y;
    if (!isSolid(g)) g.pos.y = gr.y + this.config.pickupHover;
    this.finishSettle(g);
  }

  /** 移回安全落點（掉出地圖、卡進牆內、飛太久）。 */
  respawn(g: GroundItem): void {
    this.removeBody(g);
    g.state = 'settled';
    g.respawned = true;
    this.stats.respawned++;
    const o = g.origin;
    const gr = this.groundBelow(o.x, o.y + 0.5, o.z, 3);
    const y = gr ? gr.y : o.y;
    g.groundY = y;
    if (g.kind === 'weapon') {
      // 側躺在地上：槍模的 x 軸朝上。
      g.quat.setFromEuler(_e.set(0, this.rng.float() * Math.PI * 2, Math.PI / 2, 'YXZ'));
      g.pos.set(o.x, y + g.half.x + 0.01, o.z);
    } else if (g.kind === 'module') {
      // 模組平放（只轉 yaw）。
      g.quat.setFromEuler(_e.set(0, this.rng.float() * Math.PI * 2, 0, 'YXZ'));
      g.pos.set(o.x, y + g.half.y + 0.01, o.z);
    } else {
      g.pos.set(o.x, y + this.config.pickupHover, o.z);
    }
    this.finishSettle(g);
  }

  private finishSettle(g: GroundItem): void {
    this.stats.settled++;
    if (isSolid(g)) {
      this.restPose(g);
      g.pose = 0;
      this.placeSolid(g, 0);
      this.writeBeam(g, this.time);
    } else this.writeHalo(g);
    this.options.bus?.emit('loot:settle', {
      kind: g.kind,
      rarity: g.rarity,
      respawned: g.respawned,
      position: { x: g.pos.x, y: g.pos.y, z: g.pos.z },
    });
  }

  private writeBeam(g: GroundItem, start: number): void {
    if (g.beam < 0 || !g.rarity) return;
    const r = RARITIES[g.rarity];
    _v.set(g.pos.x, g.groundY, g.pos.z);
    this.beams.set(g.beam, {
      position: _v,
      color: r.color,
      tier: r.tier,
      beamAlpha: r.tier >= this.beamTier ? 1 : 0,
      ringAlpha: 1,
      start,
      warden: this.options.warden?.() ?? 0,
      ceremony: r.tier >= CEREMONY_TIER && this.options.threatNear?.(g.pos, this.config.threatRadius) ? this.beams.config.ceremonyShort : this.beams.config.ceremony,
    });
  }

  /** 拾取物：地上的小光暈；被吸過去時改成拖在後面的短尾。 */
  private writeHalo(g: GroundItem): void {
    if (g.beam < 0) return;
    const glow = pickupGlow(g.kind === 'ammo' && g.pool ? AMMO_CONFIG.pools[g.pool].color : PICKUP_COLORS[g.kind as 'credits' | 'orb'], _glow);
    if (g.state !== 'magnet' || !this.hasPlayer) {
      this.beams.setPickup(g.beam, g.pos, glow, g.groundY, this.config.haloRadius, g.state === 'settled' ? 1 : 0, null);
      return;
    }
    _dir.set(g.pos.x - _player.x, g.pos.y - _player.y, g.pos.z - _player.z);
    const l = _dir.length();
    const k = l > 1e-3 ? this.config.tailLength / l : 0;
    _tail.x = _dir.x * k;
    _tail.y = _dir.y * k;
    _tail.z = _dir.z * k;
    this.beams.setPickup(g.beam, g.pos, glow, g.groundY, this.config.haloRadius, 0.9, _tail);
  }

  // ── 外觀的姿態（不動 g.pos）─────────────────────────────

  private tierOf(g: GroundItem): number {
    return g.rarity ? RARITIES[g.rarity].tier : 0;
  }

  /** 落地後的姿態：武器斜插（槍口朝下）；傳說與原型懸停；模組平放。 */
  private restPose(g: GroundItem): void {
    const cfg = this.config;
    g.restPos.copy(g.pos);
    g.restQuat.copy(g.quat);
    // 槍口（−Z）目前朝向的水平方位。
    _dir.set(0, 0, -1).applyQuaternion(g.quat);
    const yaw = Math.hypot(_dir.x, _dir.z) > 0.05 ? Math.atan2(-_dir.x, -_dir.z) : g.phase * Math.PI * 2;
    if (this.tierOf(g) >= CEREMONY_TIER) {
      g.restQuat.setFromEuler(_e.set(g.kind === 'weapon' ? 14 * RAD : 0, yaw, 0, 'YXZ'));
      g.restPos.set(g.pos.x, g.groundY + cfg.hoverHeight + g.half.y, g.pos.z);
      return;
    }
    if (g.kind !== 'weapon') return;
    const a = cfg.plantAngle * RAD;
    g.restQuat.setFromEuler(_e.set(-a, yaw, 10 * RAD, 'YXZ'));
    g.restPos.set(g.pos.x, g.groundY + g.half.z * Math.sin(a) + g.half.y * Math.cos(a) * 0.4 - cfg.plantSink, g.pos.z);
  }

  /** 寫入武器與模組目前顯示的姿態。回傳 true = 還在動（下一個畫面要再寫）。 */
  private placeSolid(g: GroundItem, dt: number): boolean {
    const cfg = this.config;
    const high = this.tierOf(g) >= CEREMONY_TIER;
    let moving = g.state === 'flying' || g.reveal > 0;
    _shownPos.copy(g.pos);
    _shownQuat.copy(g.quat);
    if (g.state === 'flying') {
      // 落下減速：離地越近抬得越高，落地時剛好停在懸停的高度。
      if (high) {
        const near = 1 - Math.min(1, Math.max(0, (g.pos.y - g.origin.y - 0.15) / 1.3));
        _shownPos.y += near * near * cfg.hoverHeight * Math.min(1, g.age / 0.25);
      }
    } else {
      const total = Math.max(0.01, cfg.poseTime);
      g.pose += dt;
      const k = Math.min(1, g.pose / total);
      const e = k * k * (3 - 2 * k);
      if (high) {
        _shownPos.y += cfg.hoverHeight;
        const spin = Number.isFinite(g.pose) ? g.pose : this.time;
        _shownPos.lerp(g.restPos, e);
        _shownQuat.slerp(g.restQuat, e);
        _q.setFromAxisAngle(_v.set(0, 1, 0), spin * cfg.hoverSpin * RAD);
        _shownQuat.premultiply(_q);
        _shownPos.y += Math.sin(spin * 1.9) * cfg.hoverBob * e;
        moving = true;
      } else {
        _shownPos.lerp(g.restPos, e);
        _shownQuat.slerp(g.restQuat, e);
        if (k < 1) moving = true;
      }
    }
    this.flyOut(g);
    this.visuals.setWeaponTransform(g.instance, _shownPos, _shownQuat, this.shown(g));
    return moving;
  }

  private placePickup(g: GroundItem): void {
    _shownPos.copy(g.pos);
    this.flyOut(g);
    this.visuals.setPickupTransform(g.pickup, _shownPos, this.time, g.phase, this.shown(g));
  }

  /** 從箱口飛到定位：改寫 _shownPos。 */
  private flyOut(g: GroundItem): void {
    if (!g.from) return;
    const k = Math.min(1, Math.max(0, (g.age - g.reveal) / Math.max(0.01, this.config.chestFly)));
    if (g.reveal <= 0 && k >= 1) {
      g.from = null;
      return;
    }
    const e = 1 - (1 - k) * (1 - k);
    _v.copy(g.from).lerp(_shownPos, e);
    _v.y += Math.sin(k * Math.PI) * 0.35;
    _shownPos.copy(_v);
  }

  /** 稀有度色改變（M5-07 色盲模式）：重寫地上掉落物的光柱與光圈顏色。 */
  refreshBeams(): void {
    for (const g of this.items) if (g.state !== 'flying' && isSolid(g)) this.writeBeam(g, -1e3);
  }

  // ── 移除 ───────────────────────────────────────────────

  remove(g: GroundItem): void {
    const i = this.items.indexOf(g);
    if (i < 0) return;
    this.items.splice(i, 1);
    this.removeBody(g);
    g.unregister?.();
    g.unregister = null;
    if (g.instance >= 0) this.visuals.removeWeapon(g.instance);
    if (g.geom) this.visuals.releaseGeometry(g.geom);
    if (g.pickup >= 0) this.visuals.removePickup(g.pickup);
    if (g.beam >= 0) this.beams.release(g.beam);
    g.instance = -1;
    g.pickup = -1;
    g.beam = -1;
    g.geom = null;
  }

  /** 移除最舊、稀有度最低的武器（優先已靜止的）。 */
  private evictWeapon(): boolean {
    let best: GroundItem | null = null;
    let bestKey = Infinity;
    for (let i = 0; i < this.items.length; i++) {
      const g = this.items[i]!;
      if (!isSolid(g) || g.source === 'swap' || g.item?.locked) continue;
      const tier = g.rarity ? RARITIES[g.rarity].tier : 0;
      const key = (g.state === 'flying' ? 1000 : 0) + tier * 100000 + i * 0.001;
      if (key < bestKey) {
        bestKey = key;
        best = g;
      }
    }
    if (!best) return false;
    this.remove(best);
    this.stats.despawned++;
    return true;
  }

  private evictPickup(): boolean {
    const g = this.items.find((x) => !isSolid(x) && x.state !== 'magnet') ?? this.items.find((x) => !isSolid(x));
    if (!g) return false;
    this.remove(g);
    this.stats.despawned++;
    return true;
  }

  clear(): void {
    for (const g of this.items) {
      g.unregister?.();
      g.unregister = null;
      g.body = null;
      g.collider = null;
    }
    this.items.length = 0;
    this.visuals.clear();
    this.beams.clear();
  }

  /** 清除並移除剛體（世界沒有重建時使用）。 */
  clearAll(): void {
    for (const g of [...this.items]) this.remove(g);
    this.clear();
  }

  /** 掉落物目前的大小：擊殺的碎片散開之後才長出來。 */
  private shown(g: GroundItem): number {
    if (g.reveal <= 0) return 1;
    const k = (g.age - g.reveal) / Math.max(0.01, this.config.revealTime);
    if (k >= 1) g.reveal = 0;
    return Math.min(1, Math.max(0, k));
  }

  // ── 繪製 ───────────────────────────────────────────────

  render(): void {
    const tier = this.options.beamMinTier();
    const tierChanged = tier !== this.beamTier;
    this.beamTier = tier;
    let pickups = 0;
    const dt = Math.min(0.1, Math.max(0, this.time - this.shownTime));
    this.shownTime = this.time;
    for (const g of this.items) {
      if (isSolid(g)) {
        const tierOf = this.tierOf(g);
        if (g.state === 'flying' || g.reveal > 0 || g.from || g.pose < this.config.poseTime || tierOf >= CEREMONY_TIER) this.placeSolid(g, dt);
        if (tierChanged && g.state !== 'flying' && g.beam >= 0 && g.rarity) this.beams.setAlpha(g.beam, tierOf >= tier ? 1 : 0, 1);
      } else {
        pickups++;
        this.placePickup(g);
        if (g.state === 'magnet') this.writeHalo(g);
      }
    }
    this.visuals.pickupGlowBatch.visible = pickups > 0;
    this.beams.update(this.time);
    const anyBeam = this.beams.count > 0;
    this.beams.beamMesh.visible = anyBeam;
    this.beams.ringMesh.visible = anyBeam;
  }

  dispose(): void {
    this.offReset();
    this.clearAll();
    this.visuals.dispose();
    this.beams.dispose();
  }
}
