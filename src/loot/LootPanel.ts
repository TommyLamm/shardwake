// 調參面板「生成器」（M2-01）：指定條件生成武器並裝備到欄位、批次生成看分佈、調整稀有度權重與等級曲線、槍模材質參數。
// 只在調參面板（#debug 或 ` 鍵）出現；面板沒有開啟時不做任何事。
import { SystemOrder, type GameSystem } from '@/core/Game';
import type { ConfigSchema, DebugPanel, ParamSpec } from '@/debug/DebugPanel';
import { serializeItem, type ItemInstance } from '@/loot/ItemInstance';
import { LOOT_CONFIG } from '@/loot/tables/config';
import { MANUFACTURERS, MANUFACTURER_IDS, type ManufacturerId } from '@/loot/tables/manufacturers';
import { RARITIES, RARITY_IDS, rarityShares, type RarityId } from '@/loot/tables/rarity';
import { ARCHETYPE_IDS, WEAPON_TYPES, type ArchetypeId } from '@/loot/tables/weaponTypes';
import { generate, summarizeItem, toWeaponDef, type GenerateOptions } from '@/loot/WeaponGenerator';
import type { WeaponManager } from '@/weapons/WeaponManager';
import { bindAffixPanel } from '@/loot/affixes/panel';
import { WEAPON_MODEL_CONFIG } from '@/weapons/WeaponModelFactory';

export interface LootPanelOptions {
  panel: DebugPanel;
  weapons: Pick<WeaponManager, 'equip' | 'selectSlot' | 'activeSlot'>;
}

/** 批次生成的統計（純函式；面板與測試用）。 */
export interface BatchStats {
  count: number;
  rarity: Record<RarityId, number>;
  archetype: Record<ArchetypeId, number>;
  manufacturer: Record<ManufacturerId, number>;
  /** 最大 |實際比例 − 權重比例|（稀有度）。 */
  maxRarityError: number;
  ms: number;
}

export function batchStats(count: number, base: Omit<GenerateOptions, 'seed'>, seedBase: number): BatchStats {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const rarity = Object.fromEntries(RARITY_IDS.map((k) => [k, 0])) as Record<RarityId, number>;
  const archetype = Object.fromEntries(ARCHETYPE_IDS.map((k) => [k, 0])) as Record<ArchetypeId, number>;
  const manufacturer = Object.fromEntries(MANUFACTURER_IDS.map((k) => [k, 0])) as Record<ManufacturerId, number>;
  for (let i = 0; i < count; i++) {
    const it = generate({ ...base, seed: (seedBase + i) >>> 0 });
    rarity[it.rarity]++;
    archetype[it.archetype]++;
    manufacturer[it.manufacturer]++;
  }
  const shares = rarityShares();
  let maxRarityError = 0;
  if (!base.rarity && count > 0) for (const r of RARITY_IDS) maxRarityError = Math.max(maxRarityError, Math.abs(rarity[r] / count - shares[r]));
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return { count, rarity, archetype, manufacturer, maxRarityError, ms: t1 - t0 };
}

const pct = (n: number, total: number): string => `${((n / Math.max(1, total)) * 100).toFixed(1)}%`;

export function bindLootPanel(options: LootPanelOptions): GameSystem & { last: ItemInstance | null; generateAndEquip(): ItemInstance } {
  const { panel, weapons } = options;
  const ANY = 'any';
  const cond = {
    level: 10,
    rarity: ANY as RarityId | typeof ANY,
    archetype: ANY as ArchetypeId | typeof ANY,
    manufacturer: ANY as ManufacturerId | typeof ANY,
    seed: 1,
    slot: 1,
    autoSeed: true,
  };
  const opt = <T extends string>(ids: readonly T[], name: (id: T) => string): Record<string, string> => {
    const o: Record<string, string> = { 不指定: ANY };
    for (const id of ids) o[name(id)] = id;
    return o;
  };
  const condBinding = panel.bindConfig(
    '生成器/條件',
    cond,
    {
      level: { label: '物品等級', min: LOOT_CONFIG.minLevel, max: LOOT_CONFIG.maxLevel, step: 1 },
      rarity: { label: '稀有度', options: opt(RARITY_IDS, (id) => RARITIES[id].name) },
      archetype: { label: '原型', options: opt(ARCHETYPE_IDS, (id) => WEAPON_TYPES[id].name) },
      manufacturer: { label: '廠商', options: opt(MANUFACTURER_IDS, (id) => MANUFACTURERS[id].name) },
      seed: { label: '種子', min: 0, max: 0xffffffff, step: 1, description: '同種子同條件 → 同一把武器' },
      slot: { label: '裝備到欄位', min: 1, max: 5, step: 1 },
      autoSeed: { label: '每次換種子', description: '生成後種子 +1' },
    },
    { expanded: true },
  );

  const result = { item: '', detail: '', stats: '', rolls: '', affixes: '', save: '', batch: '', batchArch: '', batchMaker: '' };
  // 結果欄位是唯讀監看（面板定時讀取），不需要手動 refresh。
  panel.bindConfig('生成器/結果', result, {
    item: { label: '物品', readonly: true },
    detail: { label: '稀有度／等級', readonly: true },
    stats: { label: '數值', readonly: true },
    rolls: { label: '擲骰', readonly: true },
    affixes: { label: '詞綴', readonly: true, params: { multiline: true, rows: 5 } },
    save: { label: '存檔大小', readonly: true },
    batch: { label: '批次：稀有度', readonly: true },
    batchArch: { label: '批次：原型', readonly: true },
    batchMaker: { label: '批次：廠商', readonly: true },
  });

  const current = (): Omit<GenerateOptions, 'seed'> => {
    const o: Omit<GenerateOptions, 'seed'> = { level: cond.level };
    if (cond.rarity !== ANY) o.rarity = cond.rarity;
    if (cond.archetype !== ANY) o.archetype = cond.archetype;
    if (cond.manufacturer !== ANY) o.manufacturer = cond.manufacturer;
    return o;
  };

  const sys = {
    name: 'lootPanel',
    order: SystemOrder.debug,
    last: null as ItemInstance | null,
    generateAndEquip(): ItemInstance {
      const item = generate({ ...current(), seed: Math.floor(cond.seed) >>> 0, acquiredAt: Date.now() });
      const def = toWeaponDef(item);
      const slot = Math.min(4, Math.max(0, Math.round(cond.slot) - 1));
      weapons.equip(slot, def);
      if (weapons.activeSlot !== slot) weapons.selectSlot(slot);
      sys.last = item;
      const s = summarizeItem(item);
      result.item = `${item.name}（${WEAPON_TYPES[item.archetype].code}-${item.uid.slice(1, 7)}）`;
      result.detail = `${RARITIES[item.rarity].name}／Lv ${item.itemLevel}／${MANUFACTURERS[item.manufacturer].english}`;
      result.stats = `傷害 ${s.damage} · ${s.rpm} rpm · ${s.heat ? `過熱 ${s.capacity} 發` : `彈匣 ${s.capacity}`} · DPS≈${s.dps}${s.quirk ? ` · 怪癖：${s.quirk}` : ''}`;
      result.rolls = Object.entries(item.rolls)
        .map(([k, v]) => `${k} ${v.toFixed(2)}`)
        .join(' ');
      result.affixes = s.affixes.length ? s.affixes.join('\n') : '無';
      result.save = `${JSON.stringify(serializeItem(item)).length} 字元`;
      if (cond.autoSeed) cond.seed = (cond.seed + 1) >>> 0;
      condBinding.refresh();
      return item;
    },
  };

  panel.bindButtons('生成器/操作', [
    { title: '生成並裝備', onClick: () => void sys.generateAndEquip() },
    {
      title: '批次生成 1000 把',
      onClick: () => {
        const n = 1000;
        const st = batchStats(n, current(), cond.seed * 7919);
        const sh = rarityShares();
        result.batch = RARITY_IDS.map((r) => `${RARITIES[r].name} ${pct(st.rarity[r], n)}（${(sh[r] * 100).toFixed(1)}%）`).join(' ');
        if (!current().rarity) result.batch += ` · 最大誤差 ${(st.maxRarityError * 100).toFixed(2)}%`;
        result.batch += ` · ${st.ms.toFixed(0)} ms`;
        result.batchArch = ARCHETYPE_IDS.map((a) => `${WEAPON_TYPES[a].code} ${pct(st.archetype[a], n)}`).join(' ');
        result.batchMaker = MANUFACTURER_IDS.map((m) => `${MANUFACTURERS[m].english} ${pct(st.manufacturer[m], n)}`).join(' ');
      },
    },
  ]);

  // 稀有度權重與等級曲線（改了立即影響之後的生成）。
  const weights: Record<string, number> = {};
  const wSchema: Record<string, ParamSpec> = {};
  for (const r of RARITY_IDS) {
    Object.defineProperty(weights, r, { enumerable: true, get: () => RARITIES[r].weight, set: (v: number) => void (RARITIES[r].weight = v) });
    wSchema[r] = { label: `${RARITIES[r].name}權重`, min: 0, max: 100, step: 0.1 };
  }
  panel.bindConfig('生成器/稀有度權重', weights, wSchema as ConfigSchema<typeof weights>);
  panel.bindConfig('生成器/等級曲線', LOOT_CONFIG, {
    damageGrowth: { label: '傷害成長／級', min: 1, max: 1.2, step: 0.001, description: '傷害 = 基礎 × 成長^(等級 − 1)' },
  });
  bindAffixPanel(panel);
  panel.bindConfig('武器表現/槍模材質', WEAPON_MODEL_CONFIG, {
    minGlowLuminance: { label: '發光條最低亮度', min: 0, max: 6, step: 0.01, description: 'M2-00 定標：Bloom 閾值 × 2 = 1.6（新建槍模時套用）' },
    heatColor: { label: '散熱鰭片發光色' },
    heatGlow: { label: '鰭片滿熱發光', min: 0, max: 20, step: 0.1 },
    finColor: { label: '鰭片底色' },
  });
  return sys;
}
