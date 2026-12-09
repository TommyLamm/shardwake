// 調參面板「詞綴」（M2-02）：等級門檻與權重、稀有度加成、元素機率的原型倍率；選一個詞綴調整權重與各數值的 T1–T3 範圍，
// 並顯示 T1 最低、T3 最高的說明文字（確認說明與數值一致）。改了立即影響之後的生成與已生成物品的 toWeaponDef（物品只存 roll）。
import type { ConfigSchema, DebugPanel, ParamSpec } from '@/debug/DebugPanel';
import { AFFIXES, AFFIX_CATEGORY_NAMES, AFFIX_CONFIG, AFFIX_IDS } from '@/loot/affixes/defs';
import { affixText, ARCHETYPE_ELEMENT_CHANCE } from '@/loot/affixes/roll';
import { RARITIES, RARITY_IDS } from '@/loot/tables/rarity';
import { ARCHETYPE_IDS, WEAPON_TYPES } from '@/loot/tables/weaponTypes';

export function bindAffixPanel(panel: DebugPanel): void {
  // 等級門檻與權重。
  const tiers: Record<string, number> = {};
  const tSchema: Record<string, ParamSpec> = {};
  for (let i = 0; i < 3; i++) {
    Object.defineProperty(tiers, `level${i}`, {
      enumerable: true,
      get: () => AFFIX_CONFIG.tierLevels[i]!,
      set: (v: number) => void (AFFIX_CONFIG.tierLevels[i] = v),
    });
    Object.defineProperty(tiers, `weight${i}`, {
      enumerable: true,
      get: () => AFFIX_CONFIG.tierWeights[i]!,
      set: (v: number) => void (AFFIX_CONFIG.tierWeights[i] = v),
    });
    tSchema[`level${i}`] = { label: `T${i + 1} 最低物品等級`, min: 1, max: 50, step: 1 };
    tSchema[`weight${i}`] = { label: `T${i + 1} 權重`, min: 0, max: 5, step: 0.05 };
  }
  panel.bindConfig('詞綴/等級', tiers, tSchema as ConfigSchema<typeof tiers>);
  const bonusSchema: Record<string, ParamSpec> = {};
  for (const r of RARITY_IDS) bonusSchema[r] = { label: `${RARITIES[r].name} T2／T3 ×`, min: 0, max: 5, step: 0.05 };
  panel.bindConfig('詞綴/等級', AFFIX_CONFIG.rarityTierBonus, bonusSchema as ConfigSchema<Record<string, number>>);
  const elSchema: Record<string, ParamSpec> = {};
  for (const a of ARCHETYPE_IDS) elSchema[a] = { label: `${WEAPON_TYPES[a].name}`, min: 0, max: 5, step: 0.05 };
  panel.bindConfig('詞綴/元素機率倍率（原型）', ARCHETYPE_ELEMENT_CHANCE, elSchema as ConfigSchema<typeof ARCHETYPE_ELEMENT_CHANCE>);

  // 選中的詞綴：權重與數值範圍。
  const options: Record<string, string> = {};
  for (const id of AFFIX_IDS) {
    const d = AFFIXES[id]!;
    options[`${AFFIX_CATEGORY_NAMES[d.category]}｜${d.name}`] = id;
  }
  const sel = { affix: AFFIX_IDS[0]!, value: 0 };
  const def = () => AFFIXES[sel.affix]!;
  const vdef = () => def().values[Math.min(def().values.length - 1, Math.max(0, Math.round(sel.value)))];
  const range: Record<string, number | string> = {};
  const rSchema: Record<string, ParamSpec> = {
    weight: { label: '權重', min: 0, max: 50, step: 0.5 },
    count: { label: '數值數量', readonly: true },
    low: { label: 'T1 最低說明', readonly: true },
    high: { label: 'T3 最高說明', readonly: true },
  };
  Object.defineProperty(range, 'weight', { enumerable: true, get: () => def().weight, set: (v: number) => void (def().weight = v) });
  Object.defineProperty(range, 'count', { enumerable: true, get: () => def().values.length });
  for (let t = 0; t < 3; t++) {
    for (const [end, k] of [
      ['min', 0],
      ['max', 1],
    ] as const) {
      const key = `t${t + 1}${end}`;
      Object.defineProperty(range, key, {
        enumerable: true,
        get: () => vdef()?.tiers[t]![k] ?? 0,
        set: (v: number) => {
          const d = vdef();
          if (d) d.tiers[t]![k] = v;
        },
      });
      rSchema[key] = { label: `T${t + 1} ${end === 'min' ? '下限' : '上限'}`, min: -1000, max: 1000, step: 0.05 };
    }
  }
  const sample = (tier: number, roll: number): string => affixText({ kind: 'normal', id: sel.affix, roll, tier }, 'assaultRifle');
  Object.defineProperty(range, 'low', { enumerable: true, get: () => sample(1, 0) });
  Object.defineProperty(range, 'high', { enumerable: true, get: () => sample(3, 1) });
  const rangeBinding = panel.bindConfig('詞綴/選中的詞綴', range, rSchema as ConfigSchema<typeof range>, { expanded: true });
  panel.bindConfig(
    '詞綴/選中的詞綴',
    sel,
    {
      affix: { label: '詞綴', options },
      value: { label: '第幾個數值', min: 0, max: 3, step: 1, description: '說明模板的 {0}、{1}…' },
    },
    { onChange: () => rangeBinding.refresh(), expanded: true },
  );
}
