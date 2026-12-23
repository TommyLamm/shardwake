// 武器管理（M1-10，Game 系統 order = weapons，在玩家之後、物理之前）：
// 5 個欄位（1–5）、滾輪循環、Q 切回上一把；切槍時間 = 舊槍 swapOut ＋ 新槍 swapIn；開鏡；近戰（V）；
// 衝刺轉射擊（自動衝刺時按開火，先在 sprintToFire 內退出衝刺）；後座偏移與回正；開火時呼叫 Ballistics。
//
// 每個固定步（step）：
//   1. 壓槍吸收：玩家這一步的視角變化先抵掉後座偏移（RecoilState.absorb），轉進玩家視角（畫面不跳）。
//   2. 讀輸入：開火、開鏡、換彈、近戰、切槍（1–5、滾輪、Q）、手動衝刺鍵。
//   3. 切槍、近戰（突進吸附、命中判定）、開鏡進度、投射物推進。
//   4. 目前武器 step：射擊時間戳、換彈、散布；每發 shoot() → 後座回正到該時間 → 沿「視線＋後座＋散布」射擊 → 加後座。
//   5. 後座回正到步結束，寫入 view.setOffset（最終視角 viewYaw／viewPitch = 玩家視角 + 偏移）。
// 渲染（render）：開鏡進度插值 → CameraRig.fovZoom（FOV 縮放）與 mouse.scale（開鏡靈敏度：焦距換算 × 使用者倍率）。
//
// 武器的狀態（HUD 讀 state）：idle／firing／reloading／swapping／meleeing。
//
// M2-02 詞綴：
// - 每步開始時更新 hook 看到的玩家狀態（空中、速度、開鏡靜止時間、生命比例），對目前武器呼叫 modifyStats 得到 liveStats：
//   射速（Weapon）、散布、後座、開鏡時間（這裡）、傷害倍率、爆頭加成、穿透、必定弱點（ShotContext → Ballistics）。
// - 移動事件（player:slideStart／dash／wallRunStart／grappleRelease／land）轉成目前武器的 onSlide／onDash／onWallRun／
//   onGrappleRelease／onLand。
// - hook 的世界動作（爆炸、跳彈、震波）排進佇列，在目前這筆傷害結算完後執行（每次最多 MAX_ACTIONS_PER_FLUSH 個，避免連鎖爆量）；
//   回盾、重置 Dash、套用狀態、標記交給 options.perkHost。
import * as THREE from 'three';
import type { Damageable, ElementId, Hitbox } from '@/combat/Damage';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type GameSystem } from '@/core/Game';
import { DEG2RAD, RAD2DEG, clamp, clamp01, damp, lerp, moveTowards, wrapAngle } from '@/core/math';
import { Rng } from '@/core/Rng';
import type { HoldToggle } from '@/core/Settings';
import { isHeld, wasPressed, type InputFrame } from '@/input/InputFrame';
import type { Vec3Like } from '@/physics/Physics';
import { defaultLoadout } from '@/weapons/archetypes';
import type { Ballistics, ShotContext } from '@/weapons/Ballistics';
import { createPerkPlayerState, resetLiveStats, type PerkActions, type PerkPlayerState } from '@/weapons/perks';
import { Weapon, createWeaponMods, type PerkEnv, type ReloadEndReason, type ReloadKind, type ReserveSource, type WeaponListener, type WeaponMods } from '@/weapons/Weapon';
import { WEAPON_SYSTEM_CONFIG, type WeaponSystemConfig } from '@/weapons/WeaponConfig';
import { DEFAULT_ZOOM_RANGE, adsSensitivityRatio, zoomedFov, type WeaponDef, type WeaponElementDef, type WeaponPerkRef } from '@/weapons/WeaponDef';
import { RecoilState, adsEase, aimDirection, baseSpread, sampleSpreadOffset } from '@/weapons/weaponMath';

export const WEAPON_SLOTS = 5;

export type WeaponPhase = 'idle' | 'firing' | 'reloading' | 'swapping' | 'meleeing';

/** 武器系統需要的玩家介面（PlayerController 符合）。 */
export interface WeaponPlayer {
  /** 這一步是否在衝刺（PlayerController.isSprinting）。 */
  isSprinting(): boolean;
  readonly state: { readonly state: string; readonly grounded: boolean; readonly speed: number };
  /** 這一步的眼睛位置（射擊起點）。 */
  eyeNow(out: THREE.Vector3): THREE.Vector3;
  /** 速度（近戰突進直接改寫水平分量）。 */
  readonly velocity: Vec3Like;
}

/** 視角（InputSystem.view：ViewAngles）。 */
export interface RecoilView {
  readonly yaw: number;
  readonly pitch: number;
  readonly pitchLimit?: number;
  setOffset(yaw: number, pitch: number): void;
  set(yaw: number, pitch: number): void;
}

export interface WeaponSettings {
  adsSensitivity: number;
  adsMode: HoldToggle;
  autoSprint: boolean;
}

/** 開鏡縮放的目標（CameraRig 符合）。 */
export interface ZoomTarget {
  fovZoom: number;
  readonly state: { readonly baseHorizontalFov: number };
}

export interface WeaponManagerOptions {
  getFrame: () => Readonly<InputFrame>;
  view: RecoilView;
  /** 目前操控的玩家；回傳 null（除錯飛行）時不能射擊、不處理輸入，只推進投射物。 */
  getPlayer: () => WeaponPlayer | null;
  ballistics?: Ballistics | null;
  bus?: EventBus<GameEvents> | undefined;
  config?: WeaponSystemConfig;
  /** 初始裝備（預設 5 把原型）。 */
  loadout?: WeaponDef[];
  rng?: Rng;
  getSettings?: () => Readonly<WeaponSettings>;
  /** 強制關閉切換模式的開鏡（input.builder.setToggle）。 */
  setToggle?: (action: 'ads', on: boolean) => void;
  /** 開鏡靈敏度：每畫面寫入 scale（input.mouse）。 */
  mouse?: { scale: number } | null;
  /** 開鏡縮放：每畫面寫入 fovZoom（CameraRig）。 */
  camera?: ZoomTarget | null;
  /** 詞綴對玩家與狀態的效果（M2-02；main.ts 接 PlayerHealth、Abilities、StatusEffects）。 */
  perkHost?: PerkHost | null;
  /** 共用備彈（M2-03 的三種備彈池）；省略時每把武器用自己的 ammo.reserve。 */
  ammo?: ReserveSource | null;
}

/** 詞綴動作中，不經過 Ballistics 的部分（M2-02）。 */
export interface PerkHost {
  /** 玩家的生命與護盾比例（modifyStats 的「生命比例」）。 */
  vitals?(): { healthFraction: number; shieldFraction: number };
  restoreShield?(amount: number): void;
  grantDash?(n: number): void;
  applyStatus?(target: Damageable, element: ElementId, raw: number, potency: number, weaponId: string): void;
  mark?(target: Damageable, vulnerability: number, duration: number): void;
  /** 玩家腳底位置（落地震波）。 */
  feet?(out: Vec3Like): Vec3Like | null;
  /** 全域的武器傷害倍率（M2-06：玩家數值 weaponDamage，例如護盾模組「護盾全滿時傷害加成」）；省略時為 1。 */
  damageMult?(): number;
  /** 玩家數值對武器的修正（M5-01 技能與裝備、增益）：把目前的倍率寫進 out（out 已重設為 1）；武器類型專精依 def。 */
  weaponMods?(def: Readonly<WeaponDef> | null, out: WeaponMods): void;
}

type QueuedAction = {
  kind: 'explode' | 'ricochet' | 'shockwave';
  weapon: Weapon | null;
  readonly point: Vec3Like;
  radius: number;
  damage: number;
  element: ElementId | null;
  exclude: Damageable | null;
};

/** 每次清空佇列最多執行的詞綴動作（避免爆炸擊殺 → 回填 → 爆炸的無限連鎖）。 */
export const MAX_ACTIONS_PER_FLUSH = 24;
const ACTION_QUEUE = 24;

/** 錄影重播的起始狀態（M1-15；JSON 相容）。 */
export interface WeaponReplayState {
  /** 武器模擬時間（s）。 */
  time: number;
  /** 散布與後座亂數的狀態（Rng.getState）。 */
  rng: number;
  activeSlot: number;
  lastSlot: number;
  /** 各欄位的彈匣與備彈（空欄位為 null；備彈無限為 null）。 */
  ammo: (number | null)[];
  reserve: (number | null)[];
}

/** HUD／準星／音效讀取的唯讀狀態（每步更新）。 */
export interface WeaponHudState {
  /** 目前手持的欄位 0..4（切槍中為正在收或掏的那一把）。 */
  slot: number;
  weaponId: string;
  name: string;
  phase: WeaponPhase;
  ammo: number;
  mag: number;
  /** 備彈（無限為 Infinity）。 */
  reserve: number;
  reloadKind: ReloadKind | null;
  reloadProgress: number;
  /** 開鏡進度 0..1（固定步；畫面用 renderAds）。 */
  ads: number;
  /** 目前的散布半角（度；準星大小）。 */
  spread: number;
  /** 切槍進度 0..1（不在切槍時為 1）；swapTo 為目標欄位。 */
  swapProgress: number;
  swapTo: number;
  /** 近戰冷卻剩餘比例 1 → 0。 */
  meleeCooldown: number;
  /** 後座偏移（度，視角慣例）。 */
  recoilPitch: number;
  recoilYaw: number;
  /** 距下一發可以射擊的時間（s，0 = 可以）。 */
  nextShotIn: number;
  shotsFired: number;
  /** 過熱式武器（M2-01）：是否使用熱量、熱量 0..1、是否過熱（散熱中）。 */
  usesHeat: boolean;
  heat: number;
  overheated: boolean;
  /** 射速爬升 0..1（機槍）。 */
  spin: number;
}

interface SwapState {
  active: boolean;
  phase: 'out' | 'in';
  from: number;
  to: number;
  start: number;
  outEnd: number;
  inEnd: number;
}

interface MeleeState {
  active: boolean;
  start: number;
  hitTime: number;
  end: number;
  resolved: boolean;
  lunge: boolean;
  target: Hitbox | null;
}

const _eye = new THREE.Vector3();
const _dir = { x: 0, y: 0, z: -1 };
const _center = { x: 0, y: 0, z: -1 };
const _offset = { x: 0, y: 0 };
const _pellet = { x: 0, y: 0 };
const _kick = { pitch: 0, yaw: 0 };
const _absorb = { pitch: 0, yaw: 0 };
const _target = { x: 0, y: 0, z: 0 };
const _neg = { x: 0, y: 0, z: 0 };
const _up = { x: 0, y: 1, z: 0 };
const _feet = { x: 0, y: 0, z: 0 };
const NO_HOLD = {};
/** 退出衝刺後多擋一小段時間（s）：射擊時間剛好落在步邊界時，不會在開火之前又回到衝刺。 */
const SPRINT_EXIT_MARGIN = 0.05;

export class WeaponManager implements GameSystem {
  readonly name = 'weapons';
  readonly order = SystemOrder.weapons;
  readonly config: WeaponSystemConfig;
  readonly slots: (Weapon | null)[] = [];
  readonly recoil = new RecoilState();
  readonly rng: Rng;
  readonly state: WeaponHudState;
  /** 模擬時間（s；只在 step 中前進）。 */
  time = 0;
  /** 開鏡進度 0..1（上一步與這一步，插值用）與畫面插值後的值。 */
  ads = 0;
  previousAds = 0;
  renderAds = 0;
  /** 目前手持的欄位（切槍中，收槍階段為舊槍、掏槍階段為新槍）。 */
  activeSlot = 0;
  /** Q：切回上一把的欄位。 */
  lastSlot = 0;
  readonly swap: SwapState = { active: false, phase: 'out', from: 0, to: 0, start: 0, outEnd: 0, inEnd: 0 };
  readonly melee: MeleeState = { active: false, start: 0, hitTime: 0, end: 0, resolved: true, lunge: false, target: null };
  meleeCooldownUntil = Number.NEGATIVE_INFINITY;
  /** 近戰中按的切槍（動作結束後執行；-1 = 沒有）。 */
  private pendingSlot = -1;
  /** 最近一次衝刺的步結束時間 + sprintToFire：在這之前不能射擊。 */
  sprintReadyTime = Number.NEGATIVE_INFINITY;
  /** 開火（或衝刺中按下開火）之後，到這個時間才恢復自動衝刺。 */
  sprintBlockUntil = Number.NEGATIVE_INFINITY;
  /** 開鏡的滾輪倍率（上一步與這一步，插值用）：1 = 武器的基本倍率。 */
  private zoomScale = 1;
  private previousZoomScale = 1;
  /** 切槍、近戰結束的時間（同一步內結束後可以接著射擊）。 */
  private swapDoneTime = Number.NEGATIVE_INFINITY;
  private meleeDoneTime = Number.NEGATIVE_INFINITY;
  shotId = 0;
  private meleeId = 0;
  private recoilTime = 0;
  private adsTarget = 0;
  private hasPrevView = false;
  private prevYaw = 0;
  private prevPitch = 0;
  /** 這一步瞄準用的玩家視角（壓槍吸收後）。 */
  private aimYaw = 0;
  private aimPitch = 0;
  private stepEnd = 0;
  private lowered = false;
  private readonly unsubs: (() => void)[] = [];
  private readonly listener: WeaponListener;
  private readonly shot: ShotContext;
  private readonly meleeShot: ShotContext;
  private readonly ev: {
    fire: GameEvents['weapon:fire'];
    dry: GameEvents['weapon:dryFire'];
    reloadStart: GameEvents['weapon:reloadStart'];
    reloadShell: GameEvents['weapon:reloadShell'];
    reloadEnd: GameEvents['weapon:reloadEnd'];
    swap: GameEvents['weapon:swap'];
    ads: GameEvents['weapon:ads'];
    melee: GameEvents['weapon:melee'];
  };
  /** 這一步的開火回呼（重複使用，避免每步建立閉包）。 */
  private readonly shootFn: (time: number, spread: number) => void;
  private currentFrame: Readonly<InputFrame> | null = null;
  /** 詞綴 hook 的環境（M2-02；所有武器共用）。 */
  readonly perkPlayer: PerkPlayerState = createPerkPlayerState();
  readonly perkEnv: PerkEnv;
  /** 玩家數值對武器的修正（每步由 perkHost.weaponMods 更新；所有武器共用）。 */
  readonly mods: WeaponMods = createWeaponMods();
  private globalPerks: readonly WeaponPerkRef[] = [];
  private readonly actionQueue: QueuedAction[] = [];
  private actionCount = 0;
  private flushing = false;
  private readonly actionShot: ShotContext;
  private readonly actionElement: WeaponElementDef = { type: 'thermal', chance: 1, potency: 1 };
  /** 統計（監看、測試）：執行過與丟棄的詞綴動作。 */
  readonly actionStats = { run: 0, dropped: 0 };

  constructor(private readonly options: WeaponManagerOptions) {
    this.config = options.config ?? WEAPON_SYSTEM_CONFIG;
    this.rng = options.rng ?? new Rng('shardwake:weapons');
    const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });
    this.ev = {
      fire: {
        weaponId: '',
        slot: 0,
        shotId: 0,
        time: 0,
        origin: v3(),
        dir: v3(),
        pellets: 1,
        ammo: 0,
        mag: 0,
        spread: 0,
        ads: 0,
        mode: 'auto',
        firstShot: false,
        recoilPitch: 0,
        recoilYaw: 0,
      },
      dry: { weaponId: '', slot: 0 },
      reloadStart: { weaponId: '', slot: 0, kind: 'tactical', duration: 0, ammo: 0, time: 0 },
      reloadShell: { weaponId: '', slot: 0, ammo: 0, time: 0 },
      reloadEnd: { weaponId: '', slot: 0, completed: false, refilled: false, reason: 'done', ammo: 0, time: 0 },
      swap: { phase: 'out', fromId: '', toId: '', fromSlot: 0, toSlot: 0, duration: 0 },
      ads: { weaponId: '', active: false, forced: false },
      melee: { phase: 'start', lunge: false, damage: 0 },
    };
    this.listener = {
      reloadStart: (w, kind, duration, time) => {
        const e = this.ev.reloadStart;
        e.weaponId = w.id;
        e.slot = this.slotOf(w);
        e.kind = kind;
        e.duration = duration;
        e.ammo = w.ammo;
        e.time = time;
        this.options.bus?.emit('weapon:reloadStart', e);
      },
      reloadShell: (w, time) => {
        const e = this.ev.reloadShell;
        e.weaponId = w.id;
        e.slot = this.slotOf(w);
        e.ammo = w.ammo;
        e.time = time;
        this.options.bus?.emit('weapon:reloadShell', e);
      },
      reloadEnd: (w, completed, refilled, reason, time) => {
        const e = this.ev.reloadEnd;
        e.weaponId = w.id;
        e.slot = this.slotOf(w);
        e.completed = completed;
        e.refilled = refilled;
        e.reason = reason;
        e.ammo = w.ammo;
        e.time = time;
        this.options.bus?.emit('weapon:reloadEnd', e);
      },
      dryFire: (w) => {
        const e = this.ev.dry;
        e.weaponId = w.id;
        e.slot = this.slotOf(w);
        this.options.bus?.emit('weapon:dryFire', e);
      },
    };
    const loadout = options.loadout ?? defaultLoadout();
    for (let i = 0; i < WEAPON_SLOTS; i++) {
      const def = loadout[i];
      this.slots.push(def ? new Weapon(def, this.listener, this.config) : null);
    }
    this.activeSlot = Math.max(0, this.slots.findIndex((w) => w !== null));
    this.lastSlot = this.activeSlot;
    this.shot = { shotId: 0, weaponId: '', source: 'player', def: null as unknown as WeaponDef, perks: [], perkCtx: null };
    this.meleeShot = { shotId: 0, weaponId: 'melee', source: 'player', def: null as unknown as WeaponDef, perks: [], perkCtx: null, stats: null, element: null };
    this.shootFn = (time, spread) => this.shoot(time, spread);
    this.actionShot = { shotId: 0, weaponId: '', source: 'player', def: null as unknown as WeaponDef, perks: [], perkCtx: null, stats: null, element: null };
    for (let i = 0; i < ACTION_QUEUE; i++) {
      this.actionQueue.push({ kind: 'explode', weapon: null, point: { x: 0, y: 0, z: 0 }, radius: 0, damage: 0, element: null, exclude: null });
    }
    this.perkEnv = { player: this.perkPlayer, actions: this.createActions(), random: () => this.rng.float(), mods: this.mods };
    for (const w of this.slots) {
      if (!w) continue;
      w.env = this.perkEnv;
      w.reserveSource = options.ammo ?? null;
    }
    this.state = {
      slot: this.activeSlot,
      weaponId: '',
      name: '',
      phase: 'idle',
      ammo: 0,
      mag: 0,
      reserve: 0,
      reloadKind: null,
      reloadProgress: 0,
      ads: 0,
      spread: 0,
      swapProgress: 1,
      swapTo: this.activeSlot,
      meleeCooldown: 0,
      recoilPitch: 0,
      recoilYaw: 0,
      nextShotIn: 0,
      shotsFired: 0,
      usesHeat: false,
      heat: 0,
      overheated: false,
      spin: 0,
    };
    const bus = options.bus;
    if (bus) {
      this.unsubs.push(
        bus.on('player:respawn', () => this.onRespawn()),
        bus.on('physics:reset', () => this.options.ballistics?.clear()),
        bus.on('player:slideStart', () => this.movementHook('onSlide')),
        bus.on('player:dash', () => this.movementHook('onDash')),
        bus.on('player:wallRunStart', () => this.movementHook('onWallRun')),
        bus.on('player:grappleRelease', () => this.movementHook('onGrappleRelease')),
        bus.on('player:land', ({ impactSpeed }) => this.landHook(impactSpeed)),
      );
    }
    this.publish(null);
  }

  // ── 查詢 ───────────────────────────────────────────────

  get active(): Weapon | null {
    return this.slots[this.activeSlot] ?? null;
  }

  get ballistics(): Ballistics | null {
    return this.options.ballistics ?? null;
  }

  /** 目前的散布半角（度；準星大小）。 */
  currentSpread(): number {
    const w = this.active;
    if (!w) return 0;
    return w.spreadAt(this.time, this.baseSpreadFor(w.def, this.options.getPlayer()));
  }

  /** 開鏡時的地面移動速度倍率（PlayerController 的 getMoveSpeedScale）。 */
  get moveSpeedScale(): number {
    const w = this.active;
    return w ? lerp(1, w.def.handling.adsMoveSpeedMult, this.ads) : 1;
  }

  /** 開火前後不自動衝刺（PlayerController 的 isSprintBlocked）。 */
  get blocksSprint(): boolean {
    return this.time < this.sprintBlockUntil;
  }

  /** 目前武器開鏡完成時的放大倍率（含滾輪調整的目標值）；沒有武器時為 1。 */
  get zoom(): number {
    const w = this.active;
    return w ? w.def.handling.adsZoom * this.zoomTarget(w) : 1;
  }

  /** 開鏡中用滾輪調整倍率：steps 為正 = 放大。不在開鏡中回傳 false（滾輪交給按鍵綁定）。倍率記在每把武器上。 */
  adjustZoom(steps: number): boolean {
    const w = this.active;
    if (!w || this.adsTarget !== 1 || !Number.isFinite(steps)) return false;
    const max = Math.max(1, Math.round(this.config.zoomSteps));
    w.zoomStep = clamp(w.zoomStep + Math.trunc(steps), 0, max);
    return true;
  }

  private zoomTarget(w: Weapon): number {
    const range = Math.max(1, w.def.handling.zoomRange ?? DEFAULT_ZOOM_RANGE);
    const n = Math.max(1, Math.round(this.config.zoomSteps));
    return range ** (Math.min(n, w.zoomStep) / n);
  }

  get phase(): WeaponPhase {
    return this.state.phase;
  }

  // ── 裝備 ───────────────────────────────────────────────

  /** 把 WeaponDef 裝進欄位（M2 的拾取與換裝）；null 清空欄位。回傳新的 Weapon。 */
  equip(slot: number, def: WeaponDef | null): Weapon | null {
    if (slot < 0 || slot >= WEAPON_SLOTS) return null;
    const old = this.slots[slot];
    if (old?.reloading) old.cancelReload(this.time, 'other');
    const w = def ? new Weapon(def, this.listener, this.config) : null;
    if (w) {
      w.env = this.perkEnv;
      w.reserveSource = this.options.ammo ?? null;
      if (this.globalPerks.length > 0) w.setGlobalPerks(this.globalPerks);
      if (this.mods.mag !== 1) w.refill();
    }
    this.slots[slot] = w;
    if (slot === this.activeSlot && !w) {
      const next = this.slots.findIndex((x) => x !== null);
      if (next >= 0) this.activeSlot = next;
    }
    this.publish(this.options.getPlayer());
    return w;
  }

  /** 換掉欄位武器的定義（M5-03 工坊改造後）：彈匣與熱量保留（夾到新的容量），不會補滿。 */
  replaceDef(slot: number, def: WeaponDef): Weapon | null {
    const old = this.slots[slot];
    if (!old) return null;
    const { ammo, overheated, overheatAt } = old;
    const heat = old.heatAt(this.time);
    const w = this.equip(slot, def);
    if (!w) return null;
    w.ammo = ammo;
    w.heat = heat;
    w.heatTime = this.time;
    w.overheated = overheated;
    w.overheatAt = overheatAt;
    w.clampAmmo();
    this.publish(this.options.getPlayer());
    return w;
  }

  /** 所有武器共用的 hook（M5-01 技能）；之後裝備的武器也會套用。 */
  setGlobalPerks(refs: readonly WeaponPerkRef[]): void {
    this.globalPerks = refs.map((r) => ({ ...r }));
    for (const w of this.slots) w?.setGlobalPerks(this.globalPerks);
  }

  /** 重新讀取玩家數值對武器的修正（每步呼叫；配點、重置後立即呼叫讓 HUD 馬上反映）。彈匣倍率改變時夾住彈藥。 */
  refreshMods(): void {
    const m = this.mods;
    const mag = m.mag;
    m.damage = m.crit = m.recoil = m.spread = m.adsTime = m.swapTime = m.reloadTime = m.mag = m.rate = 1;
    m.freeAmmo = false;
    this.options.perkHost?.weaponMods?.(this.active?.def ?? null, m);
    if (m.mag !== mag) for (const w of this.slots) w?.clampAmmo();
  }

  /** 要求切到欄位（0..4）；和按 1–5 相同。 */
  selectSlot(slot: number): boolean {
    return this.requestSwap(slot, this.time);
  }

  // ── Game 系統 ──────────────────────────────────────────

  fixedUpdate(dt: number): void {
    this.step(dt);
  }

  /** 推進一個固定步（無頭測試直接呼叫）。 */
  step(dt: number): void {
    if (!(dt > 0)) return;
    const t0 = this.time;
    const t1 = t0 + dt;
    this.stepEnd = t1;
    this.previousAds = this.ads;
    const f = this.options.getFrame();
    this.currentFrame = f;
    const player = this.options.getPlayer();
    const cfg = this.config;

    // 1. 壓槍吸收（玩家這一步的視角變化）。
    this.aimYaw = f.yaw;
    this.aimPitch = f.pitch;
    if (this.hasPrevView && player && cfg.recoilCompensation) {
      const dPitch = (f.pitch - this.prevPitch) * RAD2DEG;
      const dYaw = wrapAngle(f.yaw - this.prevYaw) * RAD2DEG;
      const t = this.recoil.absorb(dPitch, dYaw, _absorb);
      if (t.pitch !== 0 || t.yaw !== 0) {
        this.aimYaw = wrapAngle(f.yaw + t.yaw * DEG2RAD);
        this.aimPitch = f.pitch + t.pitch * DEG2RAD;
        const view = this.options.view;
        view.set(view.yaw + t.yaw * DEG2RAD, view.pitch + t.pitch * DEG2RAD);
      }
    }
    this.prevYaw = this.aimYaw;
    this.prevPitch = this.aimPitch;
    this.hasPrevView = true;

    if (!player) {
      this.options.ballistics?.step(dt);
      this.finishStep(t1);
      this.publish(null);
      return;
    }

    const settings = this.options.getSettings?.();
    const moveState = player.state.state;
    this.lowered = moveState === 'mantle';
    // 詞綴：更新 hook 看到的玩家狀態，重算目前武器的持續修正。
    this.updatePerkPlayer(player, dt);
    this.refreshMods();
    this.updateLiveStats(t0);

    // 2. 衝刺轉射擊、手動衝刺鍵。衝刺中按下開火：這次點擊保留到退出衝刺，期間不恢復衝刺。
    const weapon0 = this.active;
    const firePressed = wasPressed(f, 'fire');
    const leavingSprint = firePressed && this.sprintReadyTime > t0;
    if (leavingSprint) this.sprintBlockUntil = Math.max(this.sprintBlockUntil, this.sprintReadyTime + SPRINT_EXIT_MARGIN);
    if (!firePressed && t0 >= this.sprintBlockUntil && player.isSprinting() && moveState === 'ground') {
      this.sprintReadyTime = t1 + (weapon0?.def.handling.sprintToFire ?? 0);
    }
    if (settings && !settings.autoSprint && wasPressed(f, 'sprint')) {
      this.options.setToggle?.('ads', false);
      if (cfg.sprintCancelsReload && weapon0?.reloading) weapon0.cancelReload(t0, 'sprint');
    }

    // 3. 切槍。
    this.readSlotInput(f, t0);
    this.advanceSwap(t1);

    // 近戰。
    if (wasPressed(f, 'melee') && !this.swap.active && !this.melee.active && t0 >= this.meleeCooldownUntil - 1e-9) {
      this.startMelee(t0, player);
    }
    this.advanceMelee(t0, t1, player);
    if (!this.melee.active && this.pendingSlot >= 0) {
      const slot = this.pendingSlot;
      this.pendingSlot = -1;
      this.requestSwap(slot, Math.max(t0, this.meleeDoneTime));
      this.advanceSwap(t1);
    }

    // 開鏡。
    const adsHeld = isHeld(f, 'ads');
    const blocked = this.swap.active || this.melee.active || this.lowered || moveState === 'dash';
    if (blocked && adsHeld) this.options.setToggle?.('ads', false);
    const target = adsHeld && !blocked && this.active ? 1 : 0;
    if (target !== this.adsTarget) {
      this.adsTarget = target;
      const e = this.ev.ads;
      e.weaponId = this.active?.id ?? '';
      e.active = target === 1;
      e.forced = target === 0 && adsHeld && blocked;
      this.options.bus?.emit('weapon:ads', e);
    }
    const adsTime = (this.active?.def.handling.adsTime ?? 0.2) * (this.active?.liveStats.adsTimeMult ?? 1);
    this.ads = adsTime > 0 ? moveTowards(this.ads, this.adsTarget, dt / adsTime) : this.adsTarget;
    // 完全沒開鏡時直接換成目前武器的倍率，開鏡中才平滑過渡。
    this.previousZoomScale = this.zoomScale;
    const zoomTo = this.active ? this.zoomTarget(this.active) : 1;
    this.zoomScale = this.ads <= 0 ? zoomTo : damp(this.zoomScale, zoomTo, this.config.zoomRate, dt);
    if (this.ads <= 0) this.previousZoomScale = this.zoomScale;

    // 投射物（這一步新開火的投射物在生成時自己推進剩下的時間）。
    this.options.ballistics?.step(dt);
    this.flushActions();

    // 4. 目前武器。
    const weapon = this.active;
    if (weapon) {
      const swapReady = this.swap.active ? Number.POSITIVE_INFINITY : this.swapDoneTime;
      const meleeReady = this.melee.active ? Number.POSITIVE_INFINITY : this.meleeDoneTime;
      const readyTime = this.lowered ? Number.POSITIVE_INFINITY : Math.max(this.sprintReadyTime, swapReady, meleeReady);
      weapon.step({
        t0,
        dt,
        fireHeld: isHeld(f, 'fire'),
        firePressed,
        ...(leavingSprint ? { holdPressUntil: this.sprintReadyTime } : NO_HOLD),
        reloadPressed: wasPressed(f, 'reload'),
        readyTime,
        canReload: !this.swap.active && !this.melee.active,
        baseSpread: this.baseSpreadFor(weapon.def, player),
        shoot: this.shootFn,
      });
    }

    // 5. 後座回正到步結束、寫入視角偏移。
    this.flushActions();
    this.finishStep(t1);
    this.publish(player);
  }

  render(alpha: number): void {
    const a = clamp01(alpha);
    this.renderAds = lerp(this.previousAds, this.ads, a);
    const w = this.active;
    const eased = adsEase(this.renderAds, this.config.adsZoomEase);
    const zoom = w ? lerp(1, w.def.handling.adsZoom * lerp(this.previousZoomScale, this.zoomScale, a), eased) : 1;
    const cam = this.options.camera;
    if (cam) cam.fovZoom = zoom;
    const mouse = this.options.mouse;
    if (mouse) {
      const hip = cam && cam.state.baseHorizontalFov > 0 ? cam.state.baseHorizontalFov : 103;
      const user = this.options.getSettings?.().adsSensitivity ?? 1;
      mouse.scale = adsSensitivityRatio(hip, zoomedFov(hip, zoom)) * lerp(1, user, eased);
    }
  }

  dispose(): void {
    for (const u of this.unsubs.splice(0)) u();
    const cam = this.options.camera;
    if (cam) cam.fovZoom = 1;
    if (this.options.mouse) this.options.mouse.scale = 1;
  }

  // ── 內部：射擊 ─────────────────────────────────────────

  private baseSpreadFor(def: Readonly<WeaponDef>, player: WeaponPlayer | null): number {
    const mult = this.active?.def === def ? this.active.liveStats.spreadMult : 1;
    if (!player) return baseSpread(def.spread, this.ads, 0, false) * mult;
    const st = player.state;
    const airborne = !st.grounded && st.state !== 'wallRun';
    return baseSpread(def.spread, this.ads, st.speed / Math.max(0.01, this.config.spreadMoveRefSpeed), airborne) * mult;
  }

  // ── 內部：詞綴（M2-02）──────────────────────────────────

  private updatePerkPlayer(player: WeaponPlayer, dt: number): void {
    const p = this.perkPlayer;
    const st = player.state;
    p.present = true;
    p.state = st.state;
    p.airborne = !st.grounded && st.state !== 'wallRun';
    p.speed = st.speed;
    p.ads = this.ads;
    p.steadyTime = this.ads >= 0.99 && st.speed < 0.6 && st.grounded ? p.steadyTime + dt : 0;
    const v = this.options.perkHost?.vitals?.();
    p.healthFraction = v?.healthFraction ?? 1;
    p.shieldFraction = v?.shieldFraction ?? 1;
  }

  private updateLiveStats(time: number): void {
    const w = this.active;
    if (!w) return;
    const stats = resetLiveStats(w.liveStats);
    const mult = this.options.perkHost?.damageMult?.() ?? 1;
    if (Number.isFinite(mult) && mult !== 1) stats.damageMult *= Math.max(0, mult);
    const m = this.mods;
    stats.damageMult *= m.damage;
    stats.critBonus += m.crit - 1;
    stats.recoilMult *= m.recoil;
    stats.spreadMult *= m.spread;
    stats.adsTimeMult *= m.adsTime;
    stats.fireRateMult *= m.rate;
    if (w.perkHooks.length === 0) return;
    const ctx = w.perkContext(time);
    for (const h of w.perkHooks) h.modifyStats?.(ctx, stats);
  }

  private movementHook(hook: 'onSlide' | 'onDash' | 'onWallRun' | 'onGrappleRelease'): void {
    const w = this.active;
    if (!w || w.perkHooks.length === 0) return;
    w.firePerk(hook, this.time);
    this.flushActions();
  }

  private landHook(impactSpeed: number): void {
    const w = this.active;
    if (!w || w.perkHooks.length === 0) return;
    const ctx = w.perkContext(this.time);
    for (const h of w.perkHooks) h.onLand?.(ctx, impactSpeed);
    this.flushActions();
  }

  private createActions(): PerkActions {
    const host = (): PerkHost | null => this.options.perkHost ?? null;
    const enqueue = (kind: QueuedAction['kind'], point: Readonly<Vec3Like> | null, radius: number, damage: number, element: ElementId | null, exclude: Damageable | null): void => {
      if (this.actionCount >= this.actionQueue.length) {
        this.actionStats.dropped++;
        return;
      }
      const a = this.actionQueue[this.actionCount++]!;
      a.kind = kind;
      a.weapon = this.active;
      if (point) Object.assign(a.point, point);
      a.radius = radius;
      a.damage = damage;
      a.element = element;
      a.exclude = exclude;
    };
    return {
      explode: (point, radius, damage, element) => enqueue('explode', point, radius, damage, element, null),
      ricochet: (point, range, damage, element, exclude) => enqueue('ricochet', point, range, damage, element, exclude),
      shockwave: (radius, damage, element) => enqueue('shockwave', null, radius, damage, element ?? null, null),
      restoreShield: (amount) => host()?.restoreShield?.(amount),
      grantDash: (n) => host()?.grantDash?.(n),
      applyStatus: (target, element, raw, potency) => host()?.applyStatus?.(target, element, raw, potency, this.active?.id ?? ''),
      mark: (target, vulnerability, duration) => host()?.mark?.(target, vulnerability, duration),
    };
  }

  /**
   * 玩家周圍的震波（M2-06 的裝備模組：破盾震波、脫鉤震波）：與詞綴的落地震波相同（不傷害自己、發 weapon:explosion），
   * 傷害記在目前手上的武器（沒有武器時不觸發）。立即執行；回傳是否觸發。
   */
  shockwave(radius: number, damage: number, element: ElementId | null = null): boolean {
    if (!this.active || !(radius > 0) || !(damage > 0)) return false;
    this.perkEnv.actions.shockwave(radius, damage, element);
    this.flushActions();
    return true;
  }

  /** 執行排隊的詞綴動作（爆炸、跳彈、震波）。動作造成的傷害可能再排入新動作，同一次最多 MAX_ACTIONS_PER_FLUSH 個。 */
  flushActions(): void {
    if (this.flushing || this.actionCount === 0) return;
    const bal = this.options.ballistics;
    this.flushing = true;
    let run = 0;
    try {
      while (this.actionCount > 0) {
        // 取出第一個（往前移動；佇列很短）。
        const a = this.actionQueue[0]!;
        const kind = a.kind;
        const weapon = a.weapon;
        const point = _target;
        Object.assign(point, a.point);
        const radius = a.radius;
        const damage = a.damage;
        const element = a.element;
        const exclude = a.exclude;
        this.actionQueue.copyWithin(0, 1, this.actionCount);
        this.actionCount--;
        this.actionQueue[this.actionCount] = a;
        if (run >= MAX_ACTIONS_PER_FLUSH) {
          this.actionStats.dropped++;
          continue;
        }
        run++;
        this.actionStats.run++;
        if (!bal || !weapon) continue;
        const shot = this.actionShot;
        shot.shotId = ++this.shotId;
        shot.weaponId = weapon.id;
        shot.def = weapon.def;
        shot.perks = weapon.perkHooks;
        shot.perkCtx = weapon.perkHooks.length > 0 ? weapon.perkContext(this.time) : null;
        shot.stats = null;
        shot.element = this.elementSpec(weapon.def, element);
        if (kind === 'explode') bal.blast(point, _up, radius, damage, shot);
        else if (kind === 'ricochet') bal.ricochet(point, radius, damage, shot, exclude);
        else {
          const feet = this.options.perkHost?.feet?.(_feet) ?? null;
          if (feet) bal.blast(feet, _up, radius, damage, shot, 0.4);
        }
      }
    } finally {
      this.flushing = false;
    }
  }

  /** 動作的元素：與武器相同時沿用武器的機率與強度，否則必定觸發、強度 1。 */
  private elementSpec(def: Readonly<WeaponDef>, element: ElementId | null): WeaponElementDef | null {
    if (!element) return null;
    const e = this.actionElement;
    e.type = element;
    e.chance = def.element?.type === element ? def.element.chance : 1;
    e.potency = def.element?.type === element ? def.element.potency : 1;
    return e;
  }

  private shoot(time: number, spread: number): void {
    const weapon = this.active;
    const player = this.options.getPlayer();
    if (!weapon || !player) return;
    const def = weapon.def;
    // 後座回正到這一發的時間，再以目前偏移決定瞄準方向（這一發的後座在射擊後才加上）。
    this.recoil.recover(this.recoilTime, time);
    this.recoilTime = Math.max(this.recoilTime, time);
    const lim = this.options.view.pitchLimit ?? 89 * DEG2RAD;
    const yaw = this.aimYaw + this.recoil.yaw * DEG2RAD;
    const pitch = clamp(this.aimPitch + this.recoil.pitch * DEG2RAD, -lim, lim);
    player.eyeNow(_eye);
    const shot = this.shot;
    shot.shotId = ++this.shotId;
    shot.weaponId = def.id;
    shot.def = def;
    shot.perks = weapon.perkHooks;
    shot.perkCtx = weapon.perkHooks.length > 0 ? weapon.perkContext(time) : null;
    shot.stats = weapon.liveStats;
    shot.element = def.element ?? null;
    // 整體散布：一次隨機偏移套在整個彈丸圖案上；沒有圖案的多彈丸各自隨機。
    sampleSpreadOffset(this.rng, spread, _offset);
    aimDirection(yaw, pitch, _offset.x, _offset.y, _center);
    const pellets = Math.max(1, Math.floor(def.fire.pellets));
    const pattern = def.spread.pelletPattern;
    const bal = this.options.ballistics;
    const remaining = Math.max(0, this.stepEnd - time);
    for (let i = 0; i < pellets; i++) {
      let dir: Vec3Like = _center;
      if (pellets > 1) {
        const p = pattern?.[i];
        if (p) aimDirection(yaw, pitch, _offset.x + p[0], _offset.y + p[1], _dir);
        else {
          sampleSpreadOffset(this.rng, spread, _pellet);
          aimDirection(yaw, pitch, _pellet.x, _pellet.y, _dir);
        }
        dir = _dir;
      }
      if (bal) {
        if (def.projectile) bal.spawnProjectile(_eye, dir, shot, remaining);
        else bal.hitscan(_eye, dir, shot, i);
      }
    }
    // 「必定弱點」只作用一發。
    if (weapon.liveStats.forceCrit) weapon.liveStats.forceCrit = false;
    const kick = this.recoil.kick(time, def.recoil, this.ads, weapon.baseInterval(), this.rng, _kick, weapon.liveStats.recoilMult);
    const e = this.ev.fire;
    e.weaponId = def.id;
    e.slot = this.activeSlot;
    e.shotId = shot.shotId;
    e.time = time;
    e.origin.x = _eye.x;
    e.origin.y = _eye.y;
    e.origin.z = _eye.z;
    e.dir.x = _center.x;
    e.dir.y = _center.y;
    e.dir.z = _center.z;
    e.pellets = pellets;
    e.ammo = weapon.ammo;
    e.mag = weapon.mag;
    e.spread = spread;
    e.ads = this.ads;
    e.mode = def.fire.mode;
    e.firstShot = this.recoil.lastWasFirst;
    e.recoilPitch = kick.pitch;
    e.recoilYaw = kick.yaw;
    this.options.bus?.emit('weapon:fire', e);
    const resume = clamp(weapon.nextShotTime - time + 0.1, this.config.sprintResumeMin, Math.max(this.config.sprintResumeMin, this.config.sprintResumeMax));
    this.sprintBlockUntil = Math.max(this.sprintBlockUntil, time + resume);
    this.flushActions();
  }

  private finishStep(t1: number): void {
    this.recoil.recover(this.recoilTime, t1);
    this.recoilTime = t1;
    this.options.view.setOffset(this.recoil.yaw * DEG2RAD, this.recoil.pitch * DEG2RAD);
    this.time = t1;
  }

  // ── 內部：切槍 ─────────────────────────────────────────

  private readSlotInput(f: Readonly<InputFrame>, t: number): void {
    const slotActions = ['weapon1', 'weapon2', 'weapon3', 'weapon4', 'weapon5'] as const;
    for (let i = 0; i < slotActions.length; i++) {
      if (wasPressed(f, slotActions[i]!)) {
        this.requestSwap(i, t);
        return;
      }
    }
    if (wasPressed(f, 'weaponLast')) {
      this.requestSwap(this.lastSlot, t);
      return;
    }
    const next = wasPressed(f, 'weaponNext');
    const prev = wasPressed(f, 'weaponPrev');
    if (next !== prev) this.requestSwap(this.cycleFrom(this.swap.active ? this.swap.to : this.activeSlot, next ? 1 : -1), t);
  }

  /** 從 slot 往 step 方向找下一個有武器的欄位（循環）。 */
  cycleFrom(slot: number, step: 1 | -1): number {
    for (let k = 1; k <= WEAPON_SLOTS; k++) {
      const i = (((slot + step * k) % WEAPON_SLOTS) + WEAPON_SLOTS) % WEAPON_SLOTS;
      if (this.slots[i]) return i;
    }
    return slot;
  }

  private requestSwap(slot: number, t: number): boolean {
    if (slot < 0 || slot >= WEAPON_SLOTS || !this.slots[slot]) return false;
    if (this.melee.active) {
      // 近戰動作中：記下來，動作結束時再切。
      this.pendingSlot = slot;
      return true;
    }
    const sw = this.swap;
    if (!sw.active && slot === this.activeSlot) return false;
    if (sw.active && slot === sw.to) return false;
    const toDef = this.slots[slot]!.def;
    if (sw.active && sw.phase === 'out') {
      // 收槍中改變目標：收槍時間不變，掏槍換成新目標。
      sw.to = slot;
      sw.inEnd = sw.outEnd + toDef.handling.swapIn * this.mods.swapTime;
      this.emitSwap('out', sw.inEnd - t);
      return true;
    }
    const cur = this.active;
    const swapTime = this.mods.swapTime;
    let outTime = (cur?.def.handling.swapOut ?? 0) * swapTime;
    if (sw.active && sw.phase === 'in') {
      // 掏槍中再切：只需要收回已經掏出的比例。
      const len = (cur?.def.handling.swapIn ?? 0) * swapTime;
      const progress = len > 0 ? clamp01((t - sw.outEnd) / len) : 1;
      outTime *= progress;
    }
    if (cur?.reloading) cur.cancelReload(t, 'swap');
    this.lastSlot = this.activeSlot;
    sw.active = true;
    sw.phase = 'out';
    sw.from = this.activeSlot;
    sw.to = slot;
    sw.start = t;
    sw.outEnd = t + outTime;
    sw.inEnd = sw.outEnd + toDef.handling.swapIn * swapTime;
    this.emitSwap('out', sw.inEnd - t);
    return true;
  }

  private advanceSwap(t1: number): void {
    const sw = this.swap;
    if (!sw.active) return;
    if (sw.phase === 'out' && sw.outEnd <= t1 + 1e-9) {
      this.activeSlot = sw.to;
      sw.phase = 'in';
      this.emitSwap('in', sw.inEnd - sw.outEnd);
    }
    if (sw.phase === 'in' && sw.inEnd <= t1 + 1e-9) {
      sw.active = false;
      this.swapDoneTime = sw.inEnd;
      this.emitSwap('done', 0);
    }
  }

  private emitSwap(phase: 'out' | 'in' | 'done', duration: number): void {
    const bus = this.options.bus;
    if (!bus) return;
    const sw = this.swap;
    const e = this.ev.swap;
    e.phase = phase;
    e.fromSlot = sw.from;
    e.toSlot = sw.to;
    e.fromId = this.slots[sw.from]?.id ?? '';
    e.toId = this.slots[sw.to]?.id ?? '';
    e.duration = duration;
    bus.emit('weapon:swap', e);
  }

  // ── 內部：近戰 ─────────────────────────────────────────

  private forward(out: Vec3Like): Vec3Like {
    const lim = this.options.view.pitchLimit ?? 89 * DEG2RAD;
    return aimDirection(
      this.aimYaw + this.recoil.yaw * DEG2RAD,
      clamp(this.aimPitch + this.recoil.pitch * DEG2RAD, -lim, lim),
      0,
      0,
      out,
    );
  }

  private startMelee(t: number, player: WeaponPlayer): void {
    const cfg = this.config;
    const w = this.active;
    if (w?.reloading) w.cancelReload(t, 'melee');
    const m = this.melee;
    m.active = true;
    m.start = t;
    m.hitTime = t + cfg.meleeHitTime;
    m.end = t + Math.max(cfg.meleeDuration, cfg.meleeHitTime);
    m.resolved = false;
    m.target = null;
    m.lunge = false;
    this.meleeCooldownUntil = t + cfg.meleeCooldown;
    const bal = this.options.ballistics;
    if (bal) {
      player.eyeNow(_eye);
      const found = bal.findMeleeTarget(_eye, this.forward(_dir), cfg.meleeRange, cfg.meleeConeDeg, cfg.meleeHitTolerance, _target);
      if (found) {
        m.target = found.hitbox;
        m.lunge = found.distance > cfg.meleeLungeMinDist;
      }
    }
    const e = this.ev.melee;
    e.phase = 'start';
    e.lunge = m.lunge;
    e.damage = 0;
    this.options.bus?.emit('weapon:melee', e);
  }

  private advanceMelee(t0: number, t1: number, player: WeaponPlayer): void {
    const m = this.melee;
    if (!m.active) return;
    const cfg = this.config;
    // 突進吸附：命中判定前，水平速度朝目標。
    if (m.lunge && !m.resolved && m.target && m.target.target.alive && t0 < m.hitTime) {
      player.eyeNow(_eye);
      m.target.target.getCenter(_target);
      const dx = _target.x - _eye.x;
      const dz = _target.z - _eye.z;
      const d = Math.hypot(dx, dz);
      if (d > cfg.meleeLungeStopDist && d > 1e-6) {
        player.velocity.x = (dx / d) * cfg.meleeLungeSpeed;
        player.velocity.z = (dz / d) * cfg.meleeLungeSpeed;
      } else m.lunge = false;
    }
    if (!m.resolved && m.hitTime <= t1 + 1e-9) {
      m.resolved = true;
      this.resolveMelee(player);
    }
    if (m.end <= t1 + 1e-9) {
      m.active = false;
      this.meleeDoneTime = m.end;
    }
  }

  private resolveMelee(player: WeaponPlayer): void {
    const cfg = this.config;
    const bal = this.options.ballistics;
    let damage = 0;
    if (bal) {
      player.eyeNow(_eye);
      const fwd = this.forward(_dir);
      const found = bal.findMeleeTarget(_eye, fwd, cfg.meleeRange, cfg.meleeConeDeg, cfg.meleeHitTolerance, _target);
      if (found) {
        const s = this.meleeShot;
        s.shotId = -++this.meleeId;
        const dir = _center;
        dir.x = _target.x - _eye.x;
        dir.y = _target.y - _eye.y;
        dir.z = _target.z - _eye.z;
        const l = Math.hypot(dir.x, dir.y, dir.z) || 1;
        dir.x /= l;
        dir.y /= l;
        dir.z /= l;
        _neg.x = -dir.x;
        _neg.y = -dir.y;
        _neg.z = -dir.z;
        bal.deal(found.hitbox, cfg.meleeDamage, 'melee', _target, _neg, dir, found.distance, s);
        damage = cfg.meleeDamage;
      }
    }
    const e = this.ev.melee;
    e.phase = damage > 0 ? 'hit' : 'miss';
    e.lunge = this.melee.lunge;
    e.damage = damage;
    this.options.bus?.emit('weapon:melee', e);
  }

  // ── 錄影重播（M1-15）──────────────────────────────────

  /** 擷取錄影重播的起始狀態：模擬時間、亂數狀態、欄位與彈藥（備彈無限為 null）。 */
  captureReplayState(): WeaponReplayState {
    return {
      time: this.time,
      rng: this.rng.getState(),
      activeSlot: this.swap.active ? this.swap.to : this.activeSlot,
      lastSlot: this.lastSlot,
      ammo: this.slots.map((w) => (w ? w.ammo : null)),
      reserve: this.slots.map((w) => (w && Number.isFinite(w.reserve) ? w.reserve : null)),
    };
  }

  /**
   * 還原起始狀態：取消切槍、近戰、換彈與開鏡，清除後座與計時，清掉飛行中的投射物；結果只依 s 決定。
   * 錄製開始（擷取後立即還原）與重播開始都呼叫，兩邊從相同狀態出發。
   */
  restoreReplayState(s: Readonly<WeaponReplayState>): void {
    const t = s.time;
    this.time = t;
    this.stepEnd = t;
    this.recoilTime = t;
    this.rng.setState(s.rng);
    this.slots.forEach((w, i) => {
      if (!w) return;
      const ammo = s.ammo[i];
      const reserve = s.reserve[i];
      w.resetForReplay(t, typeof ammo === 'number' ? ammo : w.mag, typeof reserve === 'number' ? reserve : Number.POSITIVE_INFINITY);
    });
    const valid = (slot: number): boolean => slot >= 0 && slot < this.slots.length && this.slots[slot] != null;
    if (valid(s.activeSlot)) this.activeSlot = s.activeSlot;
    this.lastSlot = valid(s.lastSlot) ? s.lastSlot : this.activeSlot;
    const sw = this.swap;
    sw.active = false;
    sw.phase = 'out';
    sw.from = sw.to = this.activeSlot;
    sw.start = sw.outEnd = sw.inEnd = t;
    const m = this.melee;
    m.active = false;
    m.resolved = true;
    m.lunge = false;
    m.target = null;
    m.start = m.hitTime = m.end = t;
    this.meleeCooldownUntil = Number.NEGATIVE_INFINITY;
    this.pendingSlot = -1;
    this.sprintReadyTime = Number.NEGATIVE_INFINITY;
    this.sprintBlockUntil = Number.NEGATIVE_INFINITY;
    this.swapDoneTime = Number.NEGATIVE_INFINITY;
    this.meleeDoneTime = Number.NEGATIVE_INFINITY;
    this.recoil.reset();
    this.recoil.recoveryDelay = 0;
    this.recoil.recoveryPerSec = 0;
    this.recoil.lastWasFirst = false;
    this.options.view.setOffset(0, 0);
    this.adsTarget = 0;
    this.ads = this.previousAds = this.renderAds = 0;
    this.hasPrevView = false;
    this.prevYaw = this.prevPitch = this.aimYaw = this.aimPitch = 0;
    this.lowered = false;
    this.currentFrame = null;
    this.actionCount = 0;
    this.perkPlayer.steadyTime = 0;
    this.options.ballistics?.clear();
    this.publish(this.options.getPlayer());
  }

  // ── 內部：狀態 ─────────────────────────────────────────

  private onRespawn(): void {
    this.recoil.reset();
    this.options.view.setOffset(0, 0);
    this.ads = this.previousAds = this.renderAds = 0;
    this.hasPrevView = false;
    this.melee.active = false;
  }

  private slotOf(w: Weapon): number {
    const i = this.slots.indexOf(w);
    return i >= 0 ? i : this.activeSlot;
  }

  private publish(player: WeaponPlayer | null): void {
    const s = this.state;
    const w = this.active;
    const t = this.time;
    s.slot = this.activeSlot;
    s.weaponId = w?.id ?? '';
    s.name = w?.def.name ?? '';
    s.ammo = w?.ammo ?? 0;
    s.mag = w ? w.mag : 0;
    s.heat = w ? w.heatAt(t) : 0;
    s.usesHeat = Boolean(w?.heatDef);
    s.overheated = Boolean(w?.overheated);
    s.spin = w ? w.spinAt(t) : 0;
    s.reserve = w?.reserve ?? 0;
    s.reloadKind = w?.reloading ? w.reload.kind : null;
    s.reloadProgress = w ? w.reloadProgress(t) : 0;
    s.ads = this.ads;
    s.spread = w ? w.spreadAt(t, this.baseSpreadFor(w.def, player)) : 0;
    const sw = this.swap;
    s.swapProgress = sw.active && sw.inEnd > sw.start ? clamp01((t - sw.start) / (sw.inEnd - sw.start)) : 1;
    s.swapTo = sw.active ? sw.to : this.activeSlot;
    const cd = this.config.meleeCooldown;
    s.meleeCooldown = cd > 0 ? clamp01((this.meleeCooldownUntil - t) / cd) : 0;
    s.recoilPitch = this.recoil.pitch;
    s.recoilYaw = this.recoil.yaw;
    s.nextShotIn = w ? Math.max(0, w.nextShotTime - t) : 0;
    s.shotsFired = w?.shotsFired ?? 0;
    const f = this.currentFrame;
    s.phase = sw.active
      ? 'swapping'
      : this.melee.active
        ? 'meleeing'
        : w?.reloading
          ? 'reloading'
          : w && (t < w.nextShotTime || (f !== null && isHeld(f, 'fire') && w.ammo > 0))
            ? 'firing'
            : 'idle';
  }
}

export type { ReloadEndReason };
