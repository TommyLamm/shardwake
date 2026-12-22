// DPS 與擊殺時間估算（M2-05）：依 WeaponDef（已套用擲骰、廠商、怪癖與數值詞綴，見 WeaponGenerator.toWeaponDef）
// 估算爆發與持續每秒傷害，以及對各參考目標（INVENTORY_CONFIG.ttkTargets）的擊殺時間。純函式，可無頭測試。
//
// 假設（介面上也會註明）：每發全部彈丸命中、直擊與範圍傷害都吃到、沒有命中弱點、在距離衰減之內；
// 不計狀態效果（燃燒、腐蝕…）與行為詞綴的觸發效果。元素依防禦層倍率表（combat/DamagePipeline.ts）換算。
// 射擊時間軸：
//   - 第一發在 t = 0；之後每發間隔 60 / rpm（連發：一輪 burstCount 發，輪內間隔 60 / burstRpm，每輪開始間隔 60 / rpm）。
//   - 射速爬升（機槍）：從 startMult 線性爬到全速（time 秒）。
//   - 彈匣打空後換彈（空匣換彈；逐發裝填為 reloadEmpty + 彈匣 × 每發時間）；過熱式在熱量滿時強制散熱 overheatTime。
//   - 過熱式在兩發之間停火超過 coolDelay 的部分會自然冷卻（M5-08）：射速慢的武器（PULSE 的狙擊槍、霰彈槍、發射器）冷卻比加熱快，永遠不會過熱。
import { DefensePools, LAYER_MULTIPLIERS, applyLayers, createLayerResult, layerMultiplier, type DamageType, type DefenseLayer, type LayerMultipliers } from '@/combat/DamagePipeline';
import { INVENTORY_CONFIG, type TtkTarget } from '@/inventory/InventoryConfig';
import type { HeatAmmoDef, WeaponDef } from '@/weapons/WeaponDef';

export interface WeaponEstimate {
  /** 每發（含所有彈丸與範圍傷害）的原始傷害。 */
  perShot: number;
  /** 不換彈時的平均每秒發數（全速）。 */
  shotsPerSec: number;
  /** 爆發每秒傷害（不換彈、全速）。 */
  burstDps: number;
  /** 持續每秒傷害（含換彈或過熱散熱、射速爬升）。 */
  sustainedDps: number;
  /** 一個彈匣（或過熱前）的發數。 */
  magShots: number;
  /** 打完一個彈匣所需時間（s，全速）。 */
  magTime: number;
  /** 換彈或過熱散熱時間（s）。 */
  reloadTime: number;
  /** 傷害種類（動能或元素）。 */
  type: DamageType;
  /** 各防禦層的持續每秒傷害（持續 × 該層倍率）。 */
  layerDps: Record<DefenseLayer, number>;
  /** 各參考目標的擊殺時間（s）；打不動或超過上限時為 Infinity。 */
  ttk: Record<string, number>;
}

/** 每發的原始傷害（彈丸 × 每顆 + 範圍傷害；與 WeaponGenerator.summarizeDef 一致）。 */
export function perShotDamage(def: Readonly<WeaponDef>): number {
  const pellets = Math.max(1, def.fire.pellets);
  return def.damage.base * pellets + (def.projectile?.splashDamage ?? 0);
}

/** 過熱式：打到過熱的發數與散熱時間。兩發之間的冷卻與 Weapon.heatAt 相同（停火 coolDelay 後以 coolRate 冷卻）。 */
function heatCycle(def: Readonly<WeaponDef>, a: Readonly<HeatAmmoDef>): { shots: number; reload: number } {
  const h = Math.max(1e-6, a.heatPerShot);
  const nominal = Math.max(1, Math.round(1 / h));
  // 沒有任何間隔長到會冷卻（大多數自動武器）。
  if (60 / Math.max(1e-3, def.fire.rpm) <= a.coolDelay) return { shots: nominal, reload: Math.max(0, a.overheatTime) };
  let heat = 0;
  let spin = 0;
  for (let i = 0; i < nominal * 10; i++) {
    heat += h;
    if (heat >= 1 - 1e-6) return { shots: i + 1, reload: Math.max(0, a.overheatTime) };
    const dt = nextInterval(def, i, spin);
    spin += dt;
    heat = Math.max(0, heat - Math.max(0, a.coolRate) * Math.max(0, dt - a.coolDelay));
  }
  // 冷卻跟得上：不會過熱。一個循環仍以 nominal 發計，換彈換成一次正常的射擊間隔。
  return { shots: nominal, reload: nextInterval(def, nominal - 1, spin) };
}

/** 一個彈匣的發數與換彈時間。 */
export function magCycle(def: Readonly<WeaponDef>): { shots: number; reload: number } {
  const a = def.ammo;
  if (a.type === 'heat') return heatCycle(def, a);
  const shots = Math.max(1, Math.round(a.mag));
  const reload = a.reloadPerShell !== undefined ? a.reloadEmpty + shots * a.reloadPerShell : Math.max(a.reloadEmpty, a.reloadTactical);
  return { shots, reload: Math.max(0, reload) };
}

/**
 * 射擊時間軸：第 i 發（從 0 開始、不含換彈）距離「這個彈匣第一發」的時間。
 * 回傳下一發的間隔（s）。spinTime 為連續射擊的累計時間（射速爬升用）。
 */
function nextInterval(def: Readonly<WeaponDef>, indexInMag: number, spinTime: number): number {
  const f = def.fire;
  const rpm = Math.max(1e-3, f.rpm);
  if (f.mode === 'burst' && (f.burstCount ?? 1) > 1) {
    const n = f.burstCount ?? 1;
    const inner = 60 / Math.max(1e-3, f.burstRpm ?? rpm);
    // 輪內第 k 發之後：還在同一輪 → 輪內間隔；一輪的最後一發 → 補足到下一輪開始。
    const k = indexInMag % n;
    return k < n - 1 ? inner : Math.max(inner, 60 / rpm - inner * (n - 1));
  }
  let interval = 60 / rpm;
  const spin = f.spinUp;
  if (spin && spin.time > 0) {
    const mult = spin.startMult + (1 - spin.startMult) * Math.min(1, spinTime / spin.time);
    interval /= Math.max(0.05, mult);
  }
  return interval;
}

export interface EstimateOptions {
  targets?: readonly TtkTarget[];
  /** 擊殺時間上限（s）。 */
  cap?: number;
  table?: Readonly<LayerMultipliers>;
}

/** 依時間軸逐發模擬，直到目標的所有層歸零；回傳擊殺時間（超過上限為 Infinity）。 */
export function timeToKill(def: Readonly<WeaponDef>, target: Readonly<TtkTarget>, options: EstimateOptions = {}): number {
  const cap = options.cap ?? INVENTORY_CONFIG.ttkCap;
  const table = options.table ?? LAYER_MULTIPLIERS;
  const type: DamageType = def.element?.type ?? 'kinetic';
  const perShot = perShotDamage(def);
  if (!(perShot > 0)) return Infinity;
  const pools = new DefensePools(Math.max(0, target.shield), Math.max(0, target.armor));
  let hull = Math.max(0, target.hull);
  if (pools.shield <= 0 && pools.armor <= 0 && hull <= 0) return 0;
  const { shots: magShots, reload } = magCycle(def);
  const res = createLayerResult();
  let t = 0;
  let inMag = 0;
  let spinTime = 0;
  // 安全上限：最多 20,000 發。
  for (let shot = 0; shot < 20000; shot++) {
    applyLayers(pools, perShot, type, 0, table, res);
    hull -= res.hull;
    if (pools.shield <= 1e-6 && pools.armor <= 1e-6 && hull <= 1e-6) return t;
    inMag++;
    if (inMag >= magShots) {
      t += reload;
      inMag = 0;
      spinTime = 0;
    } else {
      const dt = nextInterval(def, inMag - 1, spinTime);
      t += dt;
      spinTime += dt;
    }
    if (t > cap) return Infinity;
  }
  return Infinity;
}

/** 估算一把武器。 */
export function estimateWeapon(def: Readonly<WeaponDef>, options: EstimateOptions = {}): WeaponEstimate {
  const table = options.table ?? LAYER_MULTIPLIERS;
  const targets = options.targets ?? INVENTORY_CONFIG.ttkTargets;
  const type: DamageType = def.element?.type ?? 'kinetic';
  const perShot = perShotDamage(def);
  const { shots: magShots, reload } = magCycle(def);
  // 全速時一個彈匣的時間（不含爬升）與含爬升的時間。
  const full = { ...def, fire: { ...def.fire } } as WeaponDef;
  delete full.fire.spinUp;
  let magTime = 0;
  let spunTime = 0;
  let spin = 0;
  for (let i = 0; i < magShots - 1; i++) {
    magTime += nextInterval(full, i, 0);
    const dt = nextInterval(def, i, spin);
    spunTime += dt;
    spin += dt;
  }
  const shotsPerSec = magShots > 1 && magTime > 0 ? (magShots - 1) / magTime : def.fire.rpm / 60;
  const burstDps = perShot * shotsPerSec;
  // 持續：一個循環 = 打完彈匣（含爬升）+ 換彈；最後一發到換彈完成之間沒有額外間隔。
  const cycle = spunTime + reload;
  const sustainedDps = cycle > 0 ? (perShot * magShots) / cycle : burstDps;
  const layerDps = {} as Record<DefenseLayer, number>;
  for (const layer of ['shield', 'armor', 'hull'] as const) layerDps[layer] = sustainedDps * layerMultiplier(type, layer, 0, table);
  const ttk: Record<string, number> = {};
  for (const target of targets) ttk[target.id] = timeToKill(def, target, options);
  return { perShot, shotsPerSec, burstDps, sustainedDps, magShots, magTime, reloadTime: reload, type, layerDps, ttk };
}

/** 擊殺時間的顯示文字（秒，兩位小數；Infinity 顯示「> 上限」）。 */
export function formatTtk(seconds: number, cap: number = INVENTORY_CONFIG.ttkCap): string {
  if (!Number.isFinite(seconds)) return `> ${cap}s`;
  return `${seconds.toFixed(seconds < 10 ? 2 : 1)}s`;
}
