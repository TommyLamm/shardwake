// 緊急補給（M5-08 自動試玩找到的問題）：所有裝備中的武器都沒有子彈（彈匣與備彈都空、也沒有過熱式武器）時，
// 在玩家腳邊生成彈藥盒，每種用得到的彈藥池一盒。Boss 的護衛不掉落、競技場裡也沒有別的彈藥來源，
// 起始裝備的滿彈藥打不完任何一個 Boss（docs/plans/M5-08-release-v1.md「自動試玩」），沒有這一條就會卡死到重生用完。
// 只在完全沒有子彈時才給，不影響有彈藥時的節奏與掉落表。
import type { AmmoPoolId } from '@/weapons/AmmoPools';

export interface AmmoSupplyConfig {
  /** 完全沒有子彈持續這麼久才補給（s）。 */
  delay: number;
  /** 兩次補給的最短間隔（s）。 */
  cooldown: number;
  /** 一次至少幾盒（只用到一種彈藥池時補到這個數量）。 */
  minBoxes: number;
}

export const AMMO_SUPPLY_CONFIG: AmmoSupplyConfig = { delay: 1.5, cooldown: 12, minBoxes: 2 };

/** 判斷用的武器（Weapon 符合）。 */
export interface SupplyWeapon {
  readonly ammo: number;
  readonly reserve: number;
  readonly heatDef: unknown;
}

export interface AmmoSupplyOptions {
  weapons: () => readonly (SupplyWeapon | null)[];
  /** 這把武器用的彈藥池（過熱式為 null）。 */
  poolOf: (index: number) => AmmoPoolId | null;
  /** 現在可以補給（活著、不是無限備彈）。 */
  active: () => boolean;
  spawn: (pool: AmmoPoolId, index: number, total: number) => void;
  onSupply?: () => void;
  config?: AmmoSupplyConfig;
}

/** 所有武器都打不出子彈（沒有武器時為 false：不是彈藥的問題）。 */
export function outOfAmmo(weapons: readonly (SupplyWeapon | null)[]): boolean {
  let any = false;
  for (const w of weapons) {
    if (!w) continue;
    any = true;
    if (w.heatDef || w.ammo > 0 || w.reserve > 0) return false;
  }
  return any;
}

export class AmmoSupply {
  readonly config: AmmoSupplyConfig;
  /** 沒有子彈持續的時間、下次可以補給前的剩餘時間（s）。 */
  private empty = 0;
  private wait = 0;
  readonly stats = { supplies: 0 };

  constructor(private readonly o: AmmoSupplyOptions) {
    this.config = o.config ?? AMMO_SUPPLY_CONFIG;
  }

  step(dt: number): boolean {
    this.wait = Math.max(0, this.wait - dt);
    const weapons = this.o.weapons();
    if (!this.o.active() || !outOfAmmo(weapons)) {
      this.empty = 0;
      return false;
    }
    this.empty += dt;
    if (this.empty < this.config.delay || this.wait > 0) return false;
    const pools: AmmoPoolId[] = [];
    weapons.forEach((w, i) => {
      const p = w ? this.o.poolOf(i) : null;
      if (p !== null && !pools.includes(p)) pools.push(p);
    });
    if (pools.length === 0) return false;
    const total = Math.max(pools.length, Math.round(this.config.minBoxes));
    for (let i = 0; i < total; i++) this.o.spawn(pools[i % pools.length]!, i, total);
    this.empty = 0;
    this.wait = this.config.cooldown;
    this.stats.supplies++;
    this.o.onSupply?.();
    return true;
  }
}