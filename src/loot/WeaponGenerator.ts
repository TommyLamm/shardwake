// 武器生成器（M2-01）：用種子重現地生成 ItemInstance，並轉成 M1 的 WeaponDef。
//
// generate({ level, rarity?, archetype?, manufacturer?, seed })：
//   亂數序列的消耗順序固定（稀有度、原型武器、原型、廠商、8 個數值、怪癖、4 個詞綴欄位、名稱），而且「指定條件」時仍照樣抽取，
//   所以同種子、同條件 → 完全相同的物品；指定其中一項條件不會改變其他欄位的擲骰值。
//   稀有度決定數值擲骰下限與詞綴欄位數；原型稀有度從 uniques.ts 挑一把（沒有符合條件的原型武器時降為傳說）。
//   M2-02：詞綴由 affixes/roll.ts 的 rollAffixes 用獨立的亂數填入（不改變上面的序列）；名稱形容詞依詞綴的 nameKey。
// toWeaponDef(item)：範本深複製 → 數值擲骰（範圍內插；傷害乘等級曲線）→ 廠商傾向 → 怪癖 → PULSE 過熱換算 → 取整 →
//   id、名稱、槍模（廠商風格、稀有度發光色與細節）。結果通過 M1-10 的 validateWeaponDef。
//   M2-02：怪癖之後、PULSE 換算之前套用詞綴（數值修正、元素、perk）。
import { Rng, hashSeed } from '@/core/Rng';
import { applyAffixes, itemAffixLines, nameKeyOf, rollAffixes } from '@/loot/affixes/roll';
import type { ElementId } from '@/combat/Damage';
import '@/loot/affixes/perks';
import { ITEM_FORMAT, type AffixSlot, type ItemInstance, type ItemRolls } from '@/loot/ItemInstance';
import { LOOT_CONFIG, clampLevel, levelScale, type LootConfig } from '@/loot/tables/config';
import { MANUFACTURERS, MANUFACTURER_IDS, type ManufacturerDef, type ManufacturerId, type Quirk, type StatMod } from '@/loot/tables/manufacturers';
import { NAME_ADJECTIVES, NAME_FALLBACK } from '@/loot/tables/names';
import { RARITIES, RARITY_IDS, type RarityDef, type RarityId } from '@/loot/tables/rarity';
import { UNIQUES, type UniqueDef } from '@/loot/tables/uniques';
import { ARCHETYPE_IDS, STAT_IDS, WEAPON_TYPES, type ArchetypeId, type StatId, type WeaponTypeDef } from '@/loot/tables/weaponTypes';
import { cloneWeaponDef, type HeatAmmoDef, type WeaponDef } from '@/weapons/WeaponDef';

export { ITEM_FORMAT };

/** 生成器使用的資料表（測試與調參面板可以換一份）。 */
export interface LootTables {
  rarities: Record<RarityId, RarityDef>;
  types: Record<ArchetypeId, WeaponTypeDef>;
  manufacturers: Record<ManufacturerId, ManufacturerDef>;
  uniques: Record<string, UniqueDef>;
  config: LootConfig;
}

export const LOOT_TABLES: LootTables = {
  rarities: RARITIES,
  types: WEAPON_TYPES,
  manufacturers: MANUFACTURERS,
  uniques: UNIQUES,
  config: LOOT_CONFIG,
};

export interface GenerateOptions {
  /** 物品等級（1–50）。 */
  level: number;
  /** 32 位元種子（其他數字會被轉成無號整數）。 */
  seed: number;
  rarity?: RarityId;
  archetype?: ArchetypeId;
  manufacturer?: ManufacturerId;
  /** 取得時間（預設 0；拾取端寫入 Date.now）。 */
  acquiredAt?: number;
  /** 指定原型武器（uniques.ts 的 id；M3-04 的 Boss 專屬）：稀有度固定為原型，忽略 rarity／archetype／manufacturer。不存在時照常生成。 */
  uniqueId?: string;
}

/** 詞綴欄位的最大數量（每件物品固定抽取這麼多個詞綴擲骰值，保持亂數序列固定）。 */
const AFFIX_DRAWS = 4;

/** 依權重以給定的 u（0..1）挑一個（權重 ≤ 0 的不選）；全部無效時回傳 undefined。 */
export function pickWeighted<T>(items: readonly T[], weightOf: (item: T) => number, u: number): T | undefined {
  let total = 0;
  for (const it of items) {
    const w = weightOf(it);
    if (w > 0 && Number.isFinite(w)) total += w;
  }
  if (total <= 0) return undefined;
  let r = Math.min(Math.max(u, 0), 1 - 1e-12) * total;
  let last: T | undefined;
  for (const it of items) {
    const w = weightOf(it);
    if (!(w > 0 && Number.isFinite(w))) continue;
    last = it;
    r -= w;
    if (r < 0) return it;
  }
  return last;
}

const hex8 = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');
/** 擲骰值存到小數 4 位（存檔小；1e-4 的差異在數值上看不出來）。 */
const q4 = (x: number): number => Math.round(x * 1e4) / 1e4;

/** 生成一件武器（同種子同條件 → 完全相同的物品）。 */
export function generate(options: Readonly<GenerateOptions>, tables: Readonly<LootTables> = LOOT_TABLES): ItemInstance {
  const seed = Math.floor(Math.abs(options.seed)) >>> 0;
  const level = clampLevel(options.level, tables.config);
  const rng = new Rng((seed ^ hashSeed('shardwake:loot')) >>> 0);
  // 固定順序抽取。
  const uRarity = rng.float();
  const uUnique = rng.float();
  const uArch = rng.float();
  const uMaker = rng.float();
  const raw = STAT_IDS.map(() => rng.float());
  const uQuirk = rng.float();
  const affixRolls = Array.from({ length: AFFIX_DRAWS }, () => rng.float());
  const uName = rng.float();

  const forced = options.uniqueId !== undefined ? tables.uniques[options.uniqueId] : undefined;
  let rarity: RarityId = forced
    ? 'prototype'
    : (options.rarity ?? pickWeighted(RARITY_IDS, (id) => tables.rarities[id].weight, uRarity) ?? 'common');
  let unique: UniqueDef | undefined = forced;
  if (rarity === 'prototype' && !unique) {
    const candidates = Object.values(tables.uniques).filter(
      (u) => (!options.archetype || u.archetype === options.archetype) && (!options.manufacturer || u.manufacturer === options.manufacturer),
    );
    unique = pickWeighted(candidates, (u) => u.weight, uUnique);
    if (!unique) rarity = 'legendary';
  }
  const archetype: ArchetypeId =
    unique?.archetype ?? options.archetype ?? pickWeighted(ARCHETYPE_IDS, (id) => tables.types[id].weight, uArch) ?? 'assaultRifle';
  const manufacturer: ManufacturerId =
    unique?.manufacturer ??
    options.manufacturer ??
    pickWeighted(MANUFACTURER_IDS, (id) => tables.manufacturers[id].weight, uMaker) ??
    'cyros';
  const rdef = tables.rarities[rarity];

  const rolls = { quirk: q4(uQuirk) } as ItemRolls;
  STAT_IDS.forEach((stat, i) => {
    const r = unique ? (unique.rolls[stat] ?? unique.defaultRoll) : rdef.rollFloor + (1 - rdef.rollFloor) * raw[i]!;
    rolls[stat] = q4(Math.min(1, Math.max(0, r)));
  });

  const affixes: AffixSlot[] = [];
  let k = 0;
  if (unique) affixes.push({ kind: 'unique', id: unique.affix, roll: 1, tier: 3 });
  else {
    for (let i = 0; i < rdef.affixSlots; i++) affixes.push({ kind: 'normal', id: null, roll: q4(affixRolls[k++ % AFFIX_DRAWS]!), tier: 0 });
    for (let i = 0; i < rdef.legendarySlots; i++) affixes.push({ kind: 'legendary', id: null, roll: q4(affixRolls[k++ % AFFIX_DRAWS]!), tier: 0 });
  }
  rollAffixes(affixes, {
    seed,
    archetype,
    rarity,
    itemLevel: level,
    type: tables.types[archetype],
    maker: tables.manufacturers[manufacturer],
  });

  const nameKey = nameKeyOf(affixes) ?? dominantStat(rolls);
  const name = unique ? unique.name : itemName(archetype, manufacturer, rolls, uName, tables, nameKey);
  const uid = `w${hex8(seed)}${hex8(hashSeed(`${archetype}|${manufacturer}|${rarity}|${level}|${unique?.id ?? ''}`))}`;
  const item: ItemInstance = {
    uid,
    kind: 'weapon',
    archetype,
    manufacturer,
    rarity,
    itemLevel: level,
    seed,
    rolls,
    affixes,
    name,
    locked: false,
    junk: false,
    acquiredAt: options.acquiredAt ?? 0,
  };
  if (unique) item.uniqueId = unique.id;
  return item;
}

/** 擲骰最高的數值（同分依 STAT_IDS 順序）。 */
export function dominantStat(rolls: Readonly<ItemRolls>): StatId {
  let best: StatId = STAT_IDS[0]!;
  for (const s of STAT_IDS) if (rolls[s] > rolls[best] + 1e-12) best = s;
  return best;
}

/** 名稱：「廠商簡稱「形容詞」原型簡稱」；形容詞依詞綴的 nameKey（沒有詞綴時依擲骰最高的數值）。 */
export function itemName(
  archetype: ArchetypeId,
  manufacturer: ManufacturerId,
  rolls: Readonly<ItemRolls>,
  u: number,
  tables: Readonly<LootTables> = LOOT_TABLES,
  nameKey: string = dominantStat(rolls),
): string {
  const list = NAME_ADJECTIVES[nameKey] ?? NAME_FALLBACK;
  const adj = list[Math.min(list.length - 1, Math.floor(Math.max(0, u) * list.length))] ?? NAME_FALLBACK[0]!;
  return `${tables.manufacturers[manufacturer].short}「${adj}」${tables.types[archetype].short}`;
}

// ── WeaponDef ────────────────────────────────────────────

const lerp = (r: readonly [number, number], t: number): number => r[0] + (r[1] - r[0]) * t;

function getPath(obj: unknown, segs: readonly string[]): { parent: Record<string, unknown>; key: string } | null {
  let cur: unknown = obj;
  for (let i = 0; i < segs.length - 1; i++) {
    if (typeof cur !== 'object' || cur === null) return null;
    cur = (cur as Record<string, unknown>)[segs[i]!];
  }
  if (typeof cur !== 'object' || cur === null) return null;
  const key = segs[segs.length - 1]!;
  if (typeof (cur as Record<string, unknown>)[key] !== 'number') return null;
  return { parent: cur as Record<string, unknown>, key };
}

/** 依路徑套用修正（路徑不存在或不是數字時略過）。 */
export function applyMods(def: WeaponDef, mods: readonly StatMod[]): void {
  for (const m of mods) {
    const p = getPath(def, m.path.split('.'));
    if (!p) continue;
    let v = p.parent[p.key] as number;
    if (m.mul !== undefined) v *= m.mul;
    if (m.add !== undefined) v += m.add;
    p.parent[p.key] = v;
  }
}

/** 拾荒聯合的怪癖（其他廠商為 null）。 */
export function quirkOf(item: Readonly<ItemInstance>, tables: Readonly<LootTables> = LOOT_TABLES): Quirk | null {
  const list = tables.manufacturers[item.manufacturer].quirks;
  if (!list || list.length === 0) return null;
  return list[Math.min(list.length - 1, Math.floor(item.rolls.quirk * list.length))] ?? null;
}

const round = (v: number, step: number): number => Math.round(v / step) * step;

/** 物品 → WeaponDef（每次呼叫都是新的物件；數值依目前資料表計算）。 */
export function toWeaponDef(item: Readonly<ItemInstance>, tables: Readonly<LootTables> = LOOT_TABLES): WeaponDef {
  const type = tables.types[item.archetype];
  const maker = tables.manufacturers[item.manufacturer];
  const rarity = tables.rarities[item.rarity];
  const tpl = type.template;
  const def = cloneWeaponDef(tpl);
  const R = type.ranges;
  const roll = item.rolls;
  const lvl = levelScale(item.itemLevel, tables.config);

  // 傷害（範圍傷害同比例）。
  const dmg = lerp(R.damage, roll.damage);
  const ratio = tpl.damage.base > 0 ? dmg / tpl.damage.base : 1;
  def.damage.base = dmg * lvl;
  if (def.projectile) def.projectile.splashDamage *= ratio * lvl;
  // 射速、彈匣。
  def.fire.rpm = lerp(R.fireRate, roll.fireRate);
  const capacity = Math.max(1, round(lerp(R.capacity, roll.capacity), Math.max(1, type.capacityStep)));
  if (def.ammo.type === 'mag') def.ammo.mag = capacity;
  else def.ammo.heatPerShot = 1 / capacity;
  // 倍率類。
  const reload = lerp(R.reload, roll.reload);
  if (def.ammo.type === 'mag') {
    def.ammo.reloadTactical *= reload;
    def.ammo.reloadEmpty *= reload;
    if (def.ammo.reloadPerShell !== undefined) def.ammo.reloadPerShell *= reload;
  } else {
    def.ammo.overheatTime *= reload;
    def.ammo.ventTime *= reload;
  }
  const handling = lerp(R.handling, roll.handling);
  def.handling.swapIn *= handling;
  def.handling.swapOut *= handling;
  def.handling.adsTime *= handling;
  def.handling.sprintToFire *= handling;
  const acc = lerp(R.accuracy, roll.accuracy);
  def.spread.hip *= acc;
  def.spread.ads *= acc;
  def.spread.perShot *= acc;
  def.spread.max *= acc;
  if (def.spread.pelletPattern) def.spread.pelletPattern = def.spread.pelletPattern.map(([x, y]) => [x * acc, y * acc]);
  const stab = lerp(R.stability, roll.stability);
  def.recoil.pitchPerShot = [def.recoil.pitchPerShot[0] * stab, def.recoil.pitchPerShot[1] * stab];
  def.recoil.yawPerShot = [def.recoil.yawPerShot[0] * stab, def.recoil.yawPerShot[1] * stab];
  def.recoil.maxClimb *= stab;
  const range = lerp(R.range, roll.range);
  def.damage.falloffStart *= range;
  def.damage.falloffEnd *= range;

  // 廠商傾向與怪癖。
  applyMods(def, maker.mods);
  const quirk = quirkOf(item, tables);
  if (quirk) applyMods(def, quirk.mods);
  def.perks = [];
  delete def.element;
  // 詞綴（M2-02）：在 PULSE 過熱換算之前，彈匣與換彈類詞綴會一起換算。
  applyAffixes(def, item);

  // PULSE：彈匣換成過熱式彈藥。
  let vents = tpl.model.vents === true;
  if (maker.heat && def.ammo.type === 'mag') {
    const a = def.ammo;
    const h = maker.heat;
    const shots = Math.max(h.minShots, Math.round(a.mag * h.capacityMult));
    const base = a.reloadPerShell !== undefined ? a.reloadEmpty + a.mag * a.reloadPerShell : Math.max(a.reloadEmpty, a.reloadTactical);
    const heat: HeatAmmoDef = {
      type: 'heat',
      heatPerShot: 1 / shots,
      coolRate: h.coolRate,
      coolDelay: h.coolDelay,
      overheatTime: base * h.overheatMult,
      ventTime: base * h.ventMult,
    };
    def.ammo = heat;
    def.audio = { ...def.audio, reload: 'vent' };
    vents = true;
  }

  // 取整與夾值（驗證範圍內）。
  if (def.ammo.type === 'mag') def.ammo.mag = Math.max(1, Math.round(def.ammo.mag));
  def.damage.penetration = Math.max(0, Math.min(16, Math.round(def.damage.penetration)));
  def.damage.base = Math.round(def.damage.base * 100) / 100;
  if (def.projectile) def.projectile.splashDamage = Math.round(def.projectile.splashDamage * 100) / 100;
  def.fire.rpm = Math.round(def.fire.rpm * 10) / 10;
  def.handling.adsMoveSpeedMult = Math.min(1.5, def.handling.adsMoveSpeedMult);
  def.handling.adsZoom = Math.max(1, def.handling.adsZoom);
  def.spread.max = Math.max(def.spread.max, def.spread.hip, def.spread.ads);

  def.id = item.uid;
  def.name = item.name;
  def.model = {
    ...def.model,
    manufacturer: maker.style,
    rarity: rarity.id,
    colors: { body: maker.colors.body, accent: maker.colors.accent, glow: rarity.color },
  };
  if (vents) def.model.vents = true;
  return def;
}

/** 物品卡與面板用的摘要數值（依目前資料表）。 */
export interface ItemSummary {
  damage: number;
  rpm: number;
  capacity: number;
  heat: boolean;
  dps: number;
  quirk: string | null;
  /** 詞綴說明（每個詞綴一行，帶實際數值；M2-02）。 */
  affixes: string[];
  /** 元素（沒有時 null）。 */
  element: ElementId | null;
  /** 每發彈丸數。 */
  pellets: number;
  /** 換彈時間（彈匣：戰術換彈 s）／散熱時間（過熱武器：過熱後的冷卻 s）。 */
  reload: number;
  /** 腰射散布（度）。 */
  spread: number;
}

export function summarizeItem(item: Readonly<ItemInstance>, tables: Readonly<LootTables> = LOOT_TABLES): ItemSummary {
  const def = toWeaponDef(item, tables);
  return {
    ...summarizeDef(def),
    quirk: quirkOf(item, tables)?.name ?? null,
    affixes: itemAffixLines(item, def.ammo.type === 'heat'),
  };
}

/** 任何武器定義的數值摘要（M2-03 物品卡比較用；M1 原型武器沒有物品，怪癖與詞綴為空）。 */
export function summarizeDef(def: Readonly<WeaponDef>): ItemSummary {
  const pellets = Math.max(1, def.fire.pellets);
  const shotsPerSec = (def.fire.rpm / 60) * (def.fire.mode === 'burst' ? (def.fire.burstCount ?? 1) : 1);
  const perShot = def.damage.base * pellets + (def.projectile?.splashDamage ?? 0);
  const capacity = def.ammo.type === 'mag' ? def.ammo.mag : Math.round(1 / def.ammo.heatPerShot);
  return {
    damage: def.damage.base,
    rpm: def.fire.rpm,
    capacity,
    heat: def.ammo.type === 'heat',
    dps: Math.round(perShot * shotsPerSec),
    quirk: null,
    affixes: [],
    element: def.element?.type ?? null,
    pellets,
    reload: def.ammo.type === 'mag' ? def.ammo.reloadTactical : def.ammo.overheatTime,
    spread: def.spread.hip,
  };
}
