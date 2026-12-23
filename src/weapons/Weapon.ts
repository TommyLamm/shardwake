// 單把武器的執行期狀態（M1-10）：彈藥、射擊節奏、扳機緩衝、連發、換彈、散布擴散。
//
// 與步長無關的做法：所有事件都有精確的模擬時間戳。
// - 射擊：「下一發時間」累加（nextShotTime += 60 / rpm），同一步內可以補多發；第一發的時間 = max(步開始, nextShotTime, readyTime)。
// - 扳機緩衝：按下的那一步記下「緩衝到期時間」= 步開始 + triggerBuffer；到期前任何時間可以射擊都會發射（只發一發）。
// - 換彈：開始時間、補彈點、結束時間都是時間戳；同一步內換彈結束後的剩餘時間可以繼續射擊。
// - 散布擴散：每發加 perShot，以 recoveryPerSec 線性回復（可組合，與切分無關）。
// 開鏡、切槍、近戰、衝刺轉射擊由 WeaponManager 管理，透過 WeaponStepContext.readyTime 告訴武器最早何時可以射擊。
// 後座與彈道也在 WeaponManager（shoot 回呼），武器只決定「何時、以多大散布」開火。
// M2-01：
// - 過熱式彈藥（ammo.type = 'heat'）：熱量以時間戳計算（heatAt），每發加熱、停火後冷卻；滿了就過熱並強制散熱
//   （換彈狀態 kind = 'vent'，取代換彈，期間熱量線性降到 0）；按換彈可手動散熱（可被開火中斷）。ammo 為「到過熱前還能打幾發」。
// - 射速爬升（fire.spinUp）：spin 以射擊時間戳累積，停火後衰減（spinAt），下一發的間隔依目前射速。
// M2-02：
// - 詞綴的持續修正（liveStats，WeaponManager 每步以 modifyStats 重算）：射速倍率乘在射擊間隔上，連發數加 burstAdd。
// - hook：onFire、onReload、onMagEmpty（打空彈匣或過熱）；hook 的環境（玩家狀態、動作、亂數）由 WeaponManager 寫入 env。
// - 武器操作（PerkWeaponOps）：refill（補回彈匣比例；過熱式降熱量）、refund（退回發數）。
import { WEAPON_SYSTEM_CONFIG, type WeaponSystemConfig } from '@/weapons/WeaponConfig';
import { magSize, reserveOf, type HeatAmmoDef, type WeaponDef, type WeaponPerkRef } from '@/weapons/WeaponDef';
import {
  NO_PERK_ACTIONS,
  createLiveStats,
  createPerkPlayerState,
  resolvePerks,
  type LiveStats,
  type PerkActions,
  type PerkContext,
  type PerkEventHook,
  type PerkPlayerState,
  type PerkWeaponOps,
  type WeaponPerkHooks,
} from '@/weapons/perks';
import { recoverLinear } from '@/weapons/weaponMath';

export type ReloadKind = 'tactical' | 'empty' | 'shell' | 'vent';
/** 換彈結束原因：done 完成；swap 切槍；sprint 手動衝刺；fire 開火中斷；melee 近戰；other 其他（例如重設）。 */
export type ReloadEndReason = 'done' | 'swap' | 'sprint' | 'fire' | 'melee' | 'other';

export interface WeaponStepContext {
  /** 步開始的模擬時間與步長（s）。 */
  t0: number;
  dt: number;
  fireHeld: boolean;
  firePressed: boolean;
  reloadPressed: boolean;
  /** 最早可以射擊的時間（衝刺轉射擊、切槍完成、近戰結束）；Infinity = 這一步不能射擊。 */
  readyTime: number;
  /**
   * 衝刺中按下開火時，退出衝刺的時間：這次點擊至少保留到這時（扳機緩衝比 sprintToFire 短的半自動、泵動武器，
   * 否則在移動中點擊會直接失效）。省略 = 只用扳機緩衝。
   */
  holdPressUntil?: number;
  /** 可以開始換彈（切槍、近戰中為 false）。 */
  canReload: boolean;
  /** 這一步的基礎散布（度，已含開鏡、移動、空中）。 */
  baseSpread: number;
  /** 開火：time 為精確時間戳，spread 為這一發的散布半角（度）。 */
  shoot: (time: number, spread: number) => void;
}

/** 武器事件的接收者（WeaponManager 轉成 EventBus 事件）。 */
export interface WeaponListener {
  reloadStart?(weapon: Weapon, kind: ReloadKind, duration: number, time: number): void;
  reloadShell?(weapon: Weapon, time: number): void;
  reloadEnd?(weapon: Weapon, completed: boolean, refilled: boolean, reason: ReloadEndReason, time: number): void;
  dryFire?(weapon: Weapon, time: number): void;
}

/** 進行中的換彈。 */
export interface ReloadState {
  active: boolean;
  kind: ReloadKind;
  start: number;
  /** 預計結束時間（逐發裝填為「裝滿」的預估時間）。 */
  end: number;
  /** 彈匣式：補彈時間點。 */
  ammoPointTime: number;
  /** 彈匣式：已補彈。逐發：這次換彈至少入膛一發。 */
  refilled: boolean;
  /** 逐發：目前這一發的週期開始、入膛時間、週期結束。 */
  cycleStart: number;
  shellInsertTime: number;
  cycleEnd: number;
  shellInserted: boolean;
  shellsLoaded: number;
  /** 散熱：開始時的熱量、是否為過熱強制散熱（不能被開火中斷）。 */
  startHeat: number;
  forced: boolean;
}

/**
 * 共用備彈（M2-03 的三種備彈池）：掛上後，彈匣式武器的 reserve 改讀這裡（不足一發的單位不算）；過熱式武器不受影響。
 * available 回傳 Infinity 表示無限（不扣除）。
 */
export interface ReserveSource {
  available(def: Readonly<WeaponDef>): number;
  consume(def: Readonly<WeaponDef>, rounds: number): void;
  /** 設定為 rounds 發（錄影重播的起點）；非有限值忽略。 */
  set(def: Readonly<WeaponDef>, rounds: number): void;
}

/** hook 的環境（WeaponManager 提供；預設為沒有玩家、沒有動作）。 */
export interface PerkEnv {
  player: PerkPlayerState;
  actions: PerkActions;
  random: () => number;
  /** 全域的武器修正（M5-01；所有武器共用同一個物件，WeaponManager 每步更新）；省略 = 沒有修正。 */
  mods?: Readonly<WeaponMods>;
}

/** 玩家數值對武器的修正（M5-01；倍率，1 = 沒有修正）。時間類已換成時間倍率（越小越快）。 */
export interface WeaponMods {
  /** 武器傷害、爆頭傷害、後座、散布（併入 LiveStats）。 */
  damage: number;
  crit: number;
  recoil: number;
  spread: number;
  /** 開鏡、切槍、換彈（逐發裝填、散熱）的時間。 */
  adsTime: number;
  swapTime: number;
  reloadTime: number;
  /** 彈匣容量（過熱式為到過熱的發數）。 */
  mag: number;
  /** 射速倍率（M5-02 武器超頻）。 */
  rate: number;
  /** 射擊不消耗彈藥、不累積熱量（M5-02 武器超頻）；空彈匣與過熱時也能射擊，結束後彈藥與熱量保持原狀。 */
  freeAmmo: boolean;
}

export function createWeaponMods(): WeaponMods {
  return { damage: 1, crit: 1, recoil: 1, spread: 1, adsTime: 1, swapTime: 1, reloadTime: 1, mag: 1, rate: 1, freeAmmo: false };
}

export function defaultPerkEnv(): PerkEnv {
  return { player: createPerkPlayerState(), actions: NO_PERK_ACTIONS, random: Math.random };
}

const MAX_EVENTS_PER_STEP = 4096;
/**
 * 步邊界的容差：剛好落在步結束（t1）的事件留給下一步處理。模擬時間是逐步累加的浮點數，
 * 不加容差時「第 100 發剛好在 10.000 s」會因為 1e-12 級的誤差在某些步長被算進前一步。
 */
const EDGE_EPS = 1e-7;

export class Weapon {
  private _def: WeaponDef;
  ammo: number;
  /** 自己的備彈（沒有掛共用備彈時使用）。 */
  private _reserve: number;
  /** 共用備彈（M2-03；WeaponManager 掛上 AmmoPools）。 */
  reserveSource: ReserveSource | null = null;
  /** 下一發最早可以射擊的時間。 */
  nextShotTime = Number.NEGATIVE_INFINITY;
  lastShotTime = Number.NEGATIVE_INFINITY;
  /** 扳機緩衝到期時間。 */
  bufferUntil = Number.NEGATIVE_INFINITY;
  /** 衝刺中按下的開火還在等退出衝刺（換彈的「開火中斷」延到那時判定）。 */
  private pressWaiting = false;
  /** 連發：這一輪剩下的發數與開始時間。 */
  burstLeft = 0;
  burstStart = 0;
  /** 散布擴散（度，基礎散布之上）與它的時間戳。 */
  bloom = 0;
  bloomTime = 0;
  shotsFired = 0;
  /** 開鏡的滾輪倍率格數（0 = 基本倍率；WeaponManager.adjustZoom）。 */
  zoomStep = 0;
  readonly reload: ReloadState = {
    active: false,
    kind: 'tactical',
    start: 0,
    end: 0,
    ammoPointTime: 0,
    refilled: false,
    cycleStart: 0,
    shellInsertTime: 0,
    cycleEnd: 0,
    shellInserted: false,
    shellsLoaded: 0,
    startHeat: 0,
    forced: false,
  };
  /** 過熱式：熱量（0..1，於 heatTime 時的值）、是否過熱與過熱的時間。 */
  heat = 0;
  heatTime = 0;
  /** 開始冷卻的時間（上一發 + coolDelay；散熱被中斷時為中斷時間）。 */
  coolStart = Number.NEGATIVE_INFINITY;
  overheated = false;
  overheatAt = 0;
  /** 射速爬升：上一發後的 spin（0..1）。 */
  spin = 0;
  /** 生效中的 hook：武器自己的詞綴，接著是全域的（M5-01 技能）。 */
  perkHooks: WeaponPerkHooks[];
  private ownHooks: WeaponPerkHooks[];
  private globalHooks: WeaponPerkHooks[] = [];
  /** 詞綴的持續修正（WeaponManager 每步重算；沒有詞綴時保持「沒有修正」）。 */
  readonly liveStats: LiveStats = createLiveStats();
  /** hook 的環境（WeaponManager 寫入）。 */
  env: PerkEnv = defaultPerkEnv();
  /** 這一步是否試著開火但打不出來（空倉點擊只發一次）。 */
  private dryFiredForPress = false;
  private lastStepEnd = 0;
  private readonly perkCtx: PerkContext;

  constructor(
    def: WeaponDef,
    private readonly listener: WeaponListener = {},
    private readonly config: WeaponSystemConfig = WEAPON_SYSTEM_CONFIG,
  ) {
    this._def = def;
    this.ammo = magSize(def);
    this._reserve = reserveOf(def);
    this.ownHooks = resolvePerks(def.perks);
    this.perkHooks = this.ownHooks;
    // hook 的 ctx：唯讀檢視（每次呼叫前更新 time）。
    const w = this;
    let ctxTime = 0;
    const ops: PerkWeaponOps = {
      refill: (f) => this.refillFraction(f, ctxTime),
      refund: (n) => this.refund(n, ctxTime),
    };
    this.perkCtx = {
      get def() {
        return w._def;
      },
      get ammo() {
        return w.ammo;
      },
      get mag() {
        return w.mag;
      },
      get time() {
        return ctxTime;
      },
      set time(t: number) {
        ctxTime = t;
      },
      get heat() {
        return w.heatAt(ctxTime);
      },
      get spin() {
        return w.spinAt(ctxTime);
      },
      get player() {
        return w.env.player;
      },
      get actions() {
        return w.env.actions;
      },
      weapon: ops,
      random: () => w.env.random(),
    } as PerkContext;
  }

  get def(): WeaponDef {
    return this._def;
  }

  /** 實際的彈匣容量（過熱式為到過熱的發數）：WeaponDef × 玩家數值的彈匣倍率，加成時至少 +1 發。 */
  get mag(): number {
    const base = magSize(this._def);
    const m = this.env.mods?.mag ?? 1;
    return m === 1 ? base : Math.max(1, Math.ceil(base * m - 1e-6));
  }

  /** 換彈與散熱的時間倍率。 */
  private get reloadMult(): number {
    return this.env.mods?.reloadTime ?? 1;
  }

  /** 過熱式：每發的熱量（彈匣倍率讓到過熱的發數變多）。 */
  private heatPerShotOf(h: Readonly<HeatAmmoDef>): number {
    return h.heatPerShot / (this.env.mods?.mag ?? 1);
  }

  /** 全域 hook（M5-01 技能；接在武器自己的詞綴之後）。每把武器各自一份實例，重新設定時計數歸零。 */
  setGlobalPerks(refs: readonly WeaponPerkRef[]): void {
    this.globalHooks = resolvePerks(refs);
    this.perkHooks = this.globalHooks.length > 0 ? [...this.ownHooks, ...this.globalHooks] : this.ownHooks;
  }

  /** 備彈（無限為 Infinity）：掛了共用備彈時讀池子（彈匣式），否則是自己的。 */
  get reserve(): number {
    const src = this.reserveSource;
    if (src && this._def.ammo.type === 'mag') return src.available(this._def);
    return this._reserve;
  }

  /** 寫入備彈：共用備彈時換算成扣除（變少）或設定（變多）；池子無限時不變。 */
  set reserve(v: number) {
    const src = this.reserveSource;
    if (src && this._def.ammo.type === 'mag') {
      const cur = src.available(this._def);
      if (!Number.isFinite(cur)) return;
      if (v < cur) src.consume(this._def, cur - v);
      else if (v > cur && Number.isFinite(v)) src.set(this._def, v);
      return;
    }
    this._reserve = v;
  }

  /** 換成新的 WeaponDef（調參面板「重設」、M2 換裝）；彈藥夾在新彈匣內。 */
  set def(def: WeaponDef) {
    this._def = def;
    this.ownHooks = resolvePerks(def.perks);
    this.perkHooks = this.globalHooks.length > 0 ? [...this.ownHooks, ...this.globalHooks] : this.ownHooks;
    this.clampAmmo();
  }

  get id(): string {
    return this._def.id;
  }

  get reloading(): boolean {
    return this.reload.active;
  }

  get isShellReload(): boolean {
    const a = this._def.ammo;
    return a.type === 'mag' && a.reloadPerShell !== undefined;
  }

  /** 過熱式彈藥的定義（彈匣式為 null）。 */
  get heatDef(): Readonly<HeatAmmoDef> | null {
    const a = this._def.ammo;
    return a.type === 'heat' ? a : null;
  }

  /** 熱量 0..1（不改變狀態）：散熱中線性降到 0；否則停火 coolDelay 後以 coolRate 冷卻。彈匣式為 0。 */
  heatAt(time: number): number {
    const h = this.heatDef;
    if (!h) return 0;
    const r = this.reload;
    if (r.active && r.kind === 'vent') {
      const len = r.end - r.start;
      const p = len > 0 ? Math.min(1, Math.max(0, (time - r.start) / len)) : 1;
      return r.startHeat * (1 - p);
    }
    const start = Math.max(this.heatTime, this.coolStart);
    return recoverLinear(this.heat, h.coolRate, time - start);
  }

  /** 射速爬升 0..1（不改變狀態）：過了下一發可以射擊的時間仍沒有開火就以 decay 衰減。 */
  spinAt(time: number): number {
    const s = this._def.fire.spinUp;
    if (!s || this.spin <= 0) return 0;
    return Math.max(0, this.spin - s.decay * Math.max(0, time - this.nextShotTime));
  }

  /** 射速倍率（詞綴；夾在 0.1–5）。 */
  private get rateMult(): number {
    const m = this.liveStats.fireRateMult;
    return m > 0.1 ? Math.min(5, m) : 0.1;
  }

  /** 基本射擊間隔（s；含詞綴射速倍率）。 */
  baseInterval(): number {
    return 60 / Math.max(1e-6, this._def.fire.rpm * this.rateMult);
  }

  /** spin 為 s 時的射擊間隔（s）。 */
  private intervalAt(spin: number): number {
    const def = this._def;
    const s = def.fire.spinUp;
    if (!s) return this.baseInterval();
    const mult = s.startMult + (1 - s.startMult) * Math.min(1, Math.max(0, spin));
    return 60 / Math.max(1e-6, def.fire.rpm * mult * this.rateMult);
  }

  /** 過熱式：熱量 h 時到過熱前還能打的發數。 */
  private shotsLeft(heat: number): number {
    const h = this.heatDef;
    if (!h) return this.ammo;
    if (this.overheated) return 0;
    return Math.max(0, Math.ceil((1 - heat) / Math.max(1e-6, this.heatPerShotOf(h)) - 1e-6));
  }

  /** 過熱式：把熱量結算到 time（散熱中不結算）並更新 ammo。 */
  private settleHeat(time: number): void {
    if (!this.heatDef) return;
    if (this.reload.active && this.reload.kind === 'vent') {
      this.ammo = 0;
      return;
    }
    if (time > this.heatTime) {
      this.heat = this.heatAt(time);
      this.heatTime = time;
    }
    if (this.overheated && this.heat <= 1e-9) this.overheated = false;
    this.ammo = this.shotsLeft(this.heat);
  }

  /** 換彈進度 0..1（沒有換彈時為 0）。 */
  reloadProgress(time: number): number {
    const r = this.reload;
    if (!r.active) return 0;
    const len = r.end - r.start;
    return len > 0 ? Math.min(1, Math.max(0, (time - r.start) / len)) : 1;
  }

  /** 目前的散布擴散（不改變狀態）。停火 recoveryDelay 後才回復。 */
  bloomAt(time: number): number {
    const start = Math.max(this.bloomTime, this.lastShotTime + this._def.spread.recoveryDelay);
    return recoverLinear(this.bloom, this._def.spread.recoveryPerSec, time - start);
  }

  /** 這一發會用的散布半角（度）。 */
  spreadAt(time: number, baseSpread: number): number {
    return Math.min(this._def.spread.max, baseSpread + this.bloomAt(time));
  }

  /** 彈匣上限改小時夾住彈藥（調參面板修改）。 */
  clampAmmo(): void {
    const a = this._def.ammo;
    if (a.type === 'heat') {
      this._reserve = Number.POSITIVE_INFINITY;
      if (this.reload.active && this.reload.kind !== 'vent') this.reload.active = false;
      this.heat = Math.min(1, Math.max(0, this.heat));
      this.ammo = this.reload.active ? 0 : this.shotsLeft(this.heat);
      return;
    }
    if (this.reload.active && this.reload.kind === 'vent') this.reload.active = false;
    this.overheated = false;
    this.heat = 0;
    const mag = Math.max(1, Math.floor(this.mag));
    if (this.ammo > mag) this.ammo = mag;
    const reserve = a.reserve;
    if (reserve === 'infinite') this._reserve = Number.POSITIVE_INFINITY;
    else if (!Number.isFinite(this._reserve)) this._reserve = reserve;
  }

  /** 補滿彈匣（除錯、重生）；過熱式武器熱量歸零。 */
  refill(): void {
    if (this.heatDef) {
      if (this.reload.active && this.reload.kind === 'vent') this.reload.active = false;
      this.heat = 0;
      this.overheated = false;
    }
    this.ammo = this.mag;
  }

  canStartReload(time = this.lastStepEnd): boolean {
    if (this.reload.active) return false;
    if (this.heatDef) return this.heatAt(time) > 1e-6;
    return this.ammo < this.mag && this.reserve > 0;
  }

  /** 在 time 開始換彈（已經在換彈、彈匣已滿或沒有備彈時回傳 false）；過熱式武器為散熱。 */
  startReload(time: number): boolean {
    if (!this.canStartReload(time)) return false;
    const h = this.heatDef;
    if (h) return this.startVent(time, this.overheated, h);
    const a = this._def.ammo;
    if (a.type !== 'mag') return false;
    const r = this.reload;
    const empty = this.ammo <= 0;
    r.active = true;
    r.start = time;
    r.refilled = false;
    r.shellsLoaded = 0;
    r.forced = false;
    this.burstLeft = 0;
    const k = this.reloadMult;
    if (a.reloadPerShell !== undefined) {
      r.kind = 'shell';
      const prep = (empty ? a.reloadEmpty : a.reloadTactical) * k;
      const per = a.reloadPerShell * k;
      r.cycleStart = time + prep;
      r.cycleEnd = r.cycleStart + per;
      r.shellInsertTime = r.cycleStart + per * a.reloadAmmoPoint;
      r.shellInserted = false;
      const need = Math.min(this.mag - this.ammo, this.reserve);
      r.end = r.cycleStart + per * need;
      r.ammoPointTime = r.shellInsertTime;
    } else {
      r.kind = empty ? 'empty' : 'tactical';
      const duration = (empty ? a.reloadEmpty : a.reloadTactical) * k;
      r.end = time + duration;
      r.ammoPointTime = time + duration * a.reloadAmmoPoint;
    }
    this.listener.reloadStart?.(this, r.kind, r.end - r.start, time);
    return true;
  }

  /** 散熱：時間 = （過熱 overheatTime｜手動 ventTime）× 目前熱量；熱量在結束時歸零。 */
  private startVent(time: number, forced: boolean, h: Readonly<HeatAmmoDef>): boolean {
    const heat = this.heatAt(time);
    if (!(heat > 1e-6)) return false;
    const r = this.reload;
    r.active = true;
    r.kind = 'vent';
    r.start = time;
    r.end = time + (forced ? h.overheatTime : h.ventTime) * heat * this.reloadMult;
    r.ammoPointTime = r.end;
    r.refilled = false;
    r.shellsLoaded = 0;
    r.startHeat = heat;
    r.forced = forced;
    this.heat = heat;
    this.heatTime = time;
    this.burstLeft = 0;
    this.ammo = 0;
    this.listener.reloadStart?.(this, 'vent', r.end - r.start, time);
    return true;
  }

  /** 在 time 取消換彈：補彈點之前取消不補彈，之後已補彈（逐發裝填保留已入膛的彈）；散熱保留已降的熱量。 */
  cancelReload(time: number, reason: ReloadEndReason): void {
    const r = this.reload;
    if (!r.active) return;
    // 確保 time 之前的事件都處理過（同一步內取消）。
    this.advanceReload(time);
    if (!r.active) return;
    if (r.kind === 'vent') {
      this.heat = this.heatAt(time);
      this.heatTime = time;
      // 中斷後從目前熱量直接冷卻（不再等 coolDelay）。
      this.coolStart = time;
    }
    r.active = false;
    if (r.kind === 'vent') this.settleHeat(time);
    this.listener.reloadEnd?.(this, false, r.refilled, reason, time);
  }

  /**
   * 推進換彈到 t1（處理補彈與逐發入膛）。回傳結束時間（在 t1 之前或剛好在 t1 結束）；仍在換彈中回傳 Infinity。
   */
  private advanceReload(t1: number): number {
    const r = this.reload;
    if (!r.active) return Number.NEGATIVE_INFINITY;
    const a = this._def.ammo;
    if (r.kind === 'vent') {
      if (r.end <= t1) {
        r.active = false;
        r.refilled = true;
        this.heat = 0;
        this.heatTime = r.end;
        this.overheated = false;
        this.ammo = this.mag;
        this.firePerk('onReload', r.end);
        this.listener.reloadEnd?.(this, true, true, 'done', r.end);
        return r.end;
      }
      return Number.POSITIVE_INFINITY;
    }
    if (a.type !== 'mag') {
      r.active = false;
      return t1;
    }
    if (r.kind !== 'shell') {
      if (!r.refilled && r.ammoPointTime <= t1) this.refillFromReserve(r.ammoPointTime);
      if (r.end <= t1) {
        if (!r.refilled) this.refillFromReserve(r.end);
        r.active = false;
        this.listener.reloadEnd?.(this, true, true, 'done', r.end);
        return r.end;
      }
      return Number.POSITIVE_INFINITY;
    }
    const per = (a.reloadPerShell ?? 0.5) * this.reloadMult;
    for (let guard = 0; guard < 1000; guard++) {
      if (!r.shellInserted && r.shellInsertTime <= t1) {
        if (this.ammo < this.mag && this.reserve > 0) {
          this.ammo++;
          if (Number.isFinite(this.reserve)) this.reserve--;
          r.shellsLoaded++;
          r.refilled = true;
          this.listener.reloadShell?.(this, r.shellInsertTime);
        }
        r.shellInserted = true;
      }
      if (r.cycleEnd > t1) return Number.POSITIVE_INFINITY;
      // 這一發的週期結束：滿了就結束，否則開始下一發。
      if (this.ammo >= this.mag || this.reserve <= 0) {
        r.active = false;
        this.firePerk('onReload', r.cycleEnd);
        this.listener.reloadEnd?.(this, true, r.refilled, 'done', r.cycleEnd);
        return r.cycleEnd;
      }
      r.cycleStart = r.cycleEnd;
      r.cycleEnd = r.cycleStart + per;
      r.shellInsertTime = r.cycleStart + per * a.reloadAmmoPoint;
      r.shellInserted = false;
    }
    return Number.POSITIVE_INFINITY;
  }

  private refillFromReserve(time: number): void {
    const take = Math.min(this.mag - this.ammo, this.reserve);
    if (take > 0) {
      this.ammo += take;
      if (Number.isFinite(this.reserve)) this.reserve -= take;
    }
    this.reload.refilled = true;
    this.firePerk('onReload', time);
  }

  /** 扳機在 time 是否要求射擊。 */
  private wantsFire(time: number, fireHeld: boolean): boolean {
    const mode = this._def.fire.mode;
    if (mode === 'burst' && this.burstLeft > 0) return true;
    if (time <= this.bufferUntil + 1e-9) return true;
    return mode === 'auto' && fireHeld;
  }

  /** 推進一個固定步。 */
  step(ctx: WeaponStepContext): void {
    const def = this._def;
    const t0 = ctx.t0;
    const t1 = t0 + ctx.dt;
    if (ctx.firePressed) {
      this.bufferUntil = Math.max(t0 + def.fire.triggerBuffer, ctx.holdPressUntil ?? Number.NEGATIVE_INFINITY);
      this.dryFiredForPress = false;
      this.pressWaiting = ctx.holdPressUntil !== undefined && ctx.holdPressUntil >= t1;
    }
    const pressed = ctx.firePressed || (this.pressWaiting && t0 <= this.bufferUntil);
    if (this.pressWaiting && (ctx.readyTime < t1 || t0 > this.bufferUntil)) this.pressWaiting = false;
    // 換彈中按開火：逐發裝填直接中斷；彈匣式在補彈點之後可以取消剩下的動作。
    // 過熱式：手動散熱（不是過熱）可以被開火中斷。
    const free = this.env.mods?.freeAmmo === true;
    if (free && this.reload.active && (pressed || ctx.fireHeld) && ctx.readyTime < t1) {
      // 武器超頻：任何換彈與散熱都可以直接開火中斷（已補的彈藥、已散的熱量保留）。
      this.advanceReload(t0);
      if (this.reload.active) this.cancelReload(t0, 'fire');
    }
    if (this.reload.active && pressed && ctx.readyTime < t1) {
      this.advanceReload(t0);
      if (this.reload.active) {
        const kind = this.reload.kind;
        if (kind === 'vent') {
          if (!this.reload.forced) this.cancelReload(t0, 'fire');
        } else if (kind === 'shell' && this.ammo > 0) this.cancelReload(t0, 'fire');
        else if (kind !== 'shell' && this.reload.refilled && this.config.fireCancelsReloadAfterAmmoPoint) {
          this.cancelReload(t0, 'fire');
        }
      }
    }
    this.settleHeat(t0);
    if (ctx.reloadPressed && ctx.canReload) this.startReload(t0);
    const heat = this.heatDef;

    let t = t0;
    for (let guard = 0; guard < MAX_EVENTS_PER_STEP; guard++) {
      if (this.reload.active) {
        const end = this.advanceReload(t1);
        if (end === Number.POSITIVE_INFINITY) break;
        t = Math.max(t, end);
        continue;
      }
      // 過熱：立刻開始強制散熱（切槍等不能換彈時等待；熱量自然冷卻到 0 也會解除）。
      if (heat && this.overheated && !free) {
        const at = Math.max(t, this.overheatAt);
        if (this.heatAt(at) <= 1e-9) {
          this.settleHeat(at);
          continue;
        }
        if (ctx.canReload && at < t1 - EDGE_EPS) {
          this.startReload(at);
          t = at;
          continue;
        }
        if (at < t1 - EDGE_EPS && this.wantsFire(at, ctx.fireHeld) && !this.dryFiredForPress && ctx.readyTime < t1) {
          this.dryFiredForPress = true;
          this.bufferUntil = Number.NEGATIVE_INFINITY;
          this.listener.dryFire?.(this, Math.max(at, ctx.readyTime));
        }
        break;
      }
      // 空倉：射擊週期結束後自動換彈。
      if (!heat && this.ammo <= 0 && !free) {
        const at = Math.max(t, this.nextShotTime);
        if (this.config.autoReload && ctx.canReload && this.reserve > 0) {
          if (at < t1 - EDGE_EPS) {
            this.startReload(at);
            t = at;
            continue;
          }
          break;
        }
        if (at < t1 - EDGE_EPS && this.wantsFire(at, ctx.fireHeld) && !this.dryFiredForPress && ctx.readyTime < t1) {
          this.dryFiredForPress = true;
          this.bufferUntil = Number.NEGATIVE_INFINITY;
          this.listener.dryFire?.(this, Math.max(at, ctx.readyTime));
        }
        break;
      }
      const ts = Math.max(t, this.nextShotTime, ctx.readyTime);
      if (!(ts < t1 - EDGE_EPS)) break;
      if (!this.wantsFire(ts, ctx.fireHeld)) break;
      this.fireAt(ts, ctx);
      t = ts;
    }
    // 緩衝過期就清掉（避免很久以後的時間比較誤差）。
    if (this.bufferUntil < t1 && this.bufferUntil !== Number.NEGATIVE_INFINITY && t1 - this.bufferUntil > 1) {
      this.bufferUntil = Number.NEGATIVE_INFINITY;
    }
    this.settleBloom(t1);
    this.lastStepEnd = t1;
  }

  /** 把擴散回復結算到 time（停火 recoveryDelay 之後的部分才回復；可任意切分）。 */
  settleBloom(time: number): void {
    if (time <= this.bloomTime) return;
    this.bloom = this.bloomAt(time);
    this.bloomTime = time;
  }

  private fireAt(ts: number, ctx: WeaponStepContext): void {
    const def = this._def;
    const fire = def.fire;
    this.settleBloom(ts);
    const spread = Math.min(def.spread.max, ctx.baseSpread + this.bloom);
    const heat = this.heatDef;
    const free = this.env.mods?.freeAmmo === true;
    if (free) {
      // 武器超頻：不動彈匣、備彈與熱量。
    } else if (heat) {
      // 過熱式：加熱；滿了就過熱（下一輪迴圈開始強制散熱）。
      this.settleHeat(ts);
      this.heat = Math.min(1, this.heat + this.heatPerShotOf(heat));
      this.heatTime = ts;
      this.coolStart = ts + heat.coolDelay;
      if (this.heat >= 1 - 1e-9) {
        this.heat = 1;
        this.overheated = true;
        this.overheatAt = ts;
      }
      this.ammo = this.shotsLeft(this.heat);
    } else this.ammo--;
    const emptied = free ? false : heat ? this.overheated : this.ammo <= 0;
    this.shotsFired++;
    this.lastShotTime = ts;
    this.bloom = Math.min(this.bloom + def.spread.perShot, def.spread.max);
    // 節奏（射速爬升：這一發之後的 spin 決定下一發的間隔）。
    let interval = this.baseInterval();
    if (fire.spinUp) {
      const s0 = this.spinAt(ts);
      this.spin = Math.min(1, s0 + this.intervalAt(s0) / fire.spinUp.time);
      interval = this.intervalAt(this.spin);
    }
    if (fire.mode === 'burst') {
      const inner = 60 / (fire.burstRpm ?? fire.rpm);
      if (this.burstLeft <= 0) {
        this.burstLeft = Math.max(1, Math.floor((fire.burstCount ?? 1) + this.liveStats.burstAdd));
        this.burstStart = ts;
        this.bufferUntil = Number.NEGATIVE_INFINITY;
      }
      this.burstLeft--;
      this.nextShotTime = this.burstLeft > 0 ? ts + inner : Math.max(ts + inner, this.burstStart + interval);
      if (this.ammo <= 0 && !free) this.burstLeft = 0;
    } else {
      // 按住全自動時 ts == nextShotTime：nextShotTime += interval，保證 RPM 與步長無關。
      this.nextShotTime = ts + interval;
      if (fire.mode !== 'auto' || ts <= this.bufferUntil) this.bufferUntil = Number.NEGATIVE_INFINITY;
    }
    this.firePerk('onFire', ts);
    ctx.shoot(ts, spread);
    // 打空（擊殺回填等在 shoot 中補回時不算）。
    if (emptied && (heat ? this.overheated : this.ammo <= 0)) this.firePerk('onMagEmpty', ts);
  }

  /** 補回彈匣 fraction（至少 1 發，不超過彈匣；有限備彈時從備彈扣）；過熱式為降低熱量。回傳補回的發數。 */
  refillFraction(fraction: number, time: number = this.lastStepEnd): number {
    const f = Math.min(1, Math.max(0, fraction));
    if (!(f > 0)) return 0;
    const h = this.heatDef;
    if (h) {
      if (this.reload.active && this.reload.kind === 'vent') return 0;
      this.settleHeat(time);
      const before = this.ammo;
      this.heat = Math.max(0, this.heat - f);
      this.heatTime = Math.max(this.heatTime, time);
      if (this.overheated && this.heat <= 1e-9) this.overheated = false;
      this.ammo = this.shotsLeft(this.heat);
      return this.ammo - before;
    }
    const mag = this.mag;
    const want = Math.max(1, Math.ceil(mag * f - 1e-9));
    const take = Math.max(0, Math.min(want, mag - this.ammo, this.reserve));
    if (take <= 0) return 0;
    this.ammo += take;
    if (Number.isFinite(this.reserve)) this.reserve -= take;
    // 換彈中補滿：直接結束換彈（逐發裝填保留已入膛）。
    if (this.reload.active && this.ammo >= mag) this.cancelReload(time, 'other');
    return take;
  }

  /** 退回 n 發（機率不耗彈）：彈匣式加回彈匣（不超過上限）；過熱式退回熱量。 */
  refund(n: number, time: number = this.lastStepEnd): void {
    if (!(n > 0)) return;
    const h = this.heatDef;
    if (h) {
      if (this.overheated || (this.reload.active && this.reload.kind === 'vent')) return;
      this.settleHeat(time);
      this.heat = Math.max(0, this.heat - this.heatPerShotOf(h) * n);
      this.ammo = this.shotsLeft(this.heat);
      return;
    }
    this.ammo = Math.min(this.mag, this.ammo + Math.floor(n));
  }

  /** 重設到滿彈、沒有進行中的動作（重生、除錯）。 */
  reset(time: number): void {
    if (this.reload.active) this.cancelReload(time, 'other');
    this.refill();
    this.nextShotTime = Number.NEGATIVE_INFINITY;
    this.bufferUntil = Number.NEGATIVE_INFINITY;
    this.pressWaiting = false;
    this.burstLeft = 0;
    this.bloom = 0;
    this.bloomTime = time;
    this.spin = 0;
    this.heatTime = time;
  }

  /**
   * 錄影重播的起點（M1-15）：取消換彈並清除所有計時狀態（包含 reset() 不清的上一發時間與連發），
   * 彈藥設為指定值；結果只依參數決定。
   */
  resetForReplay(time: number, ammo: number, reserve: number): void {
    if (this.reload.active) this.cancelReload(time, 'other');
    this.reload.active = false;
    this.reload.refilled = false;
    this.reload.shellInserted = false;
    this.reload.shellsLoaded = 0;
    this.nextShotTime = Number.NEGATIVE_INFINITY;
    this.lastShotTime = Number.NEGATIVE_INFINITY;
    this.bufferUntil = Number.NEGATIVE_INFINITY;
    this.pressWaiting = false;
    this.burstLeft = 0;
    this.burstStart = 0;
    this.bloom = 0;
    this.bloomTime = time;
    this.shotsFired = 0;
    this.dryFiredForPress = false;
    this.lastStepEnd = time;
    this.spin = 0;
    this.heat = 0;
    this.heatTime = time;
    this.coolStart = Number.NEGATIVE_INFINITY;
    this.overheated = false;
    this.ammo = ammo;
    this.reserve = reserve;
    this.clampAmmo();
  }

  /** perk hook 用的唯讀狀態（同一個物件；time 設為給定的時間）。 */
  perkContext(time: number): PerkContext {
    (this.perkCtx as { time: number }).time = time;
    return this.perkCtx;
  }

  /** 呼叫所有 hook 的某個事件（onFire、onReload、onMagEmpty、onSlide、onDash、onWallRun、onGrappleRelease）。 */
  firePerk(hook: PerkEventHook, time: number): void {
    if (this.perkHooks.length === 0) return;
    const ctx = this.perkContext(time);
    for (const h of this.perkHooks) h[hook]?.(ctx);
  }

  /** 最後一次 step 結束的時間（除錯）。 */
  get lastStepTime(): number {
    return this.lastStepEnd;
  }
}
