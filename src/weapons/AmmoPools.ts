// 三種備彈池（M2-03）：普通（突擊步槍、衝鋒槍、手炮、連發步槍）、特殊（霰彈槍、狙擊槍）、重型（發射器、機槍）。
// 過熱式武器（光束槍、PULSE 廠商）不需要彈藥。
//
// - 池子的量以「單位」計：每把武器每發消耗 cost 個單位（依原型），所以同一個池子裡彈匣很大的機槍與每發很重的發射器可以並存：
//   重型池 300 單位 = 機槍 300 發（3 個彈匣）或發射器 20 發（cost 15，5 個彈匣）。
// - 武器（Weapon.reserveSource）透過 ReserveSource 讀取與扣除備彈；無限模式（訓練場預設，設定「訓練場無限備彈」）時回傳 Infinity、不扣除。
// - 數值是資料（AMMO_CONFIG），調參面板「掉落/彈藥」可調。
import type { WeaponDef } from '@/weapons/WeaponDef';
import type { ReserveSource } from '@/weapons/Weapon';

export type AmmoPoolId = 'normal' | 'special' | 'heavy';
export const AMMO_POOL_IDS: readonly AmmoPoolId[] = ['normal', 'special', 'heavy'];

export interface AmmoPoolDef {
  id: AmmoPoolId;
  /** 顯示名稱（繁體中文）。 */
  name: string;
  /** HUD 與地面彈藥盒的顏色（sRGB hex）。 */
  color: string;
  /** 上限（單位）。 */
  capacity: number;
  /** 開局與重新開始時的量（單位）。 */
  start: number;
  /** 一個地面彈藥盒補充的量（單位）。 */
  pickup: number;
}

export interface AmmoConfig {
  pools: Record<AmmoPoolId, AmmoPoolDef>;
  /** 原型 → 備彈池（不在表內的原型視為不需要彈藥）。 */
  archetypePool: Record<string, AmmoPoolId>;
  /** 原型每發消耗的單位（預設 1）。 */
  cost: Record<string, number>;
}

export const AMMO_CONFIG: AmmoConfig = {
  pools: {
    normal: { id: 'normal', name: '普通', color: '#5fe3ff', capacity: 360, start: 240, pickup: 60 },
    special: { id: 'special', name: '特殊', color: '#ffb347', capacity: 60, start: 36, pickup: 12 },
    heavy: { id: 'heavy', name: '重型', color: '#ff5fd7', capacity: 300, start: 150, pickup: 60 },
  },
  archetypePool: {
    assaultRifle: 'normal',
    smg: 'normal',
    handCannon: 'normal',
    burstRifle: 'normal',
    shotgun: 'special',
    railSniper: 'special',
    plasmaLauncher: 'heavy',
    machineGun: 'heavy',
  },
  // 依消耗平衡：步槍類 1、手炮 3（8 發彈匣，一池約 16 個彈匣）、霰彈 1（每發一顆殼）、狙擊 3、機槍 1、發射器 15。
  cost: { assaultRifle: 1, smg: 1, burstRifle: 1, handCannon: 3, shotgun: 1, railSniper: 3, machineGun: 1, plasmaLauncher: 15 },
};

/** 原型使用的備彈池（不需要彈藥時為 null）。 */
export function ammoPoolOf(archetype: string, cfg: Readonly<AmmoConfig> = AMMO_CONFIG): AmmoPoolId | null {
  return cfg.archetypePool[archetype] ?? null;
}

/** 原型每發消耗的單位（至少 1）。 */
export function ammoCostOf(archetype: string, cfg: Readonly<AmmoConfig> = AMMO_CONFIG): number {
  const c = cfg.cost[archetype];
  return c !== undefined && Number.isFinite(c) && c >= 1 ? Math.round(c) : 1;
}

/** 武器使用的備彈池（過熱式武器為 null）。 */
export function weaponPoolOf(def: Readonly<WeaponDef>, cfg: Readonly<AmmoConfig> = AMMO_CONFIG): AmmoPoolId | null {
  return def.ammo.type === 'heat' ? null : ammoPoolOf(def.archetype, cfg);
}

export interface AmmoPoolsOptions {
  config?: AmmoConfig;
  /** 是否無限（每次查詢時讀取；例如「訓練場無限備彈」）。 */
  isInfinite?: () => boolean;
}

/** 三種備彈池的狀態；同時是武器的 ReserveSource。 */
export class AmmoPools implements ReserveSource {
  readonly config: AmmoConfig;
  readonly amounts: Record<AmmoPoolId, number> = { normal: 0, special: 0, heavy: 0 };
  private readonly isInfiniteFn: () => boolean;

  constructor(options: AmmoPoolsOptions = {}) {
    this.config = options.config ?? AMMO_CONFIG;
    this.isInfiniteFn = options.isInfinite ?? (() => false);
    this.reset();
  }

  get infinite(): boolean {
    return this.isInfiniteFn();
  }

  /** 回到開局的量。 */
  reset(): void {
    for (const id of AMMO_POOL_IDS) {
      const p = this.config.pools[id];
      this.amounts[id] = Math.max(0, Math.min(p.capacity, Math.round(p.start)));
    }
  }

  capacity(pool: AmmoPoolId): number {
    return Math.max(0, this.config.pools[pool].capacity);
  }

  /** 池子的量 0..1（無限時為 1）。 */
  fraction(pool: AmmoPoolId): number {
    if (this.infinite) return 1;
    const cap = this.capacity(pool);
    return cap > 0 ? Math.min(1, this.amounts[pool] / cap) : 1;
  }

  /** 加入單位（夾在上限內）；回傳實際加入的量。無限時不加（回傳 0）。 */
  add(pool: AmmoPoolId, units: number): number {
    if (!(units > 0) || this.infinite) return 0;
    const before = this.amounts[pool];
    this.amounts[pool] = Math.min(this.capacity(pool), before + Math.round(units));
    return this.amounts[pool] - before;
  }

  /** 是否還裝得下（拾取前判斷；無限時視為已滿）。 */
  hasRoom(pool: AmmoPoolId): boolean {
    return !this.infinite && this.amounts[pool] < this.capacity(pool);
  }

  // ── ReserveSource ─────────────────────────────────────

  available(def: Readonly<WeaponDef>): number {
    const pool = weaponPoolOf(def, this.config);
    if (!pool || this.infinite) return Number.POSITIVE_INFINITY;
    return Math.floor(this.amounts[pool] / ammoCostOf(def.archetype, this.config));
  }

  consume(def: Readonly<WeaponDef>, rounds: number): void {
    const pool = weaponPoolOf(def, this.config);
    if (!pool || this.infinite || !(rounds > 0)) return;
    this.amounts[pool] = Math.max(0, this.amounts[pool] - Math.round(rounds) * ammoCostOf(def.archetype, this.config));
  }

  set(def: Readonly<WeaponDef>, rounds: number): void {
    const pool = weaponPoolOf(def, this.config);
    if (!pool || this.infinite || !Number.isFinite(rounds) || rounds < 0) return;
    this.amounts[pool] = Math.min(this.capacity(pool), Math.round(rounds) * ammoCostOf(def.archetype, this.config));
  }
}
