// 傷害管線的元素與防禦層（M2-02）：元素資料、防禦層、倍率表與「依各層剩餘量分段」的傷害套用。
//
// 傷害的完整順序（Ballistics.deal → 目標 applyDamage）：
//   computeDamage（基礎 → 距離衰減 → 弱點 ×（1 + 詞綴爆頭加成）× 凍結爆頭 → 部位 → 詞綴倍率 × 易傷）
//   → perk modifyDamage → 目標 applyDamage：applyLayers（護盾 → 裝甲 → 機體，每層乘「傷害種類 × 該層」倍率，
//     腐蝕的裝甲削弱加在裝甲倍率上；打穿一層時剩下的原始傷害換算到下一層）→ DamageOutcome.amount 寫回 DamageInfo
//   → perk onHit／onCrit／onKill → StatusEffects 依元素機率套用狀態（燃燒、腐蝕、緩速／凍結、電弧連鎖）→ `combat:damage`。
//
// 倍率表、元素與防禦層的顏色都是純資料（調參面板「戰鬥/元素」可調）。M3 的敵人用 DefensePools 加上 applyLayers 就有防禦層。
import {
  DEFENSE_LAYERS,
  ELEMENT_IDS,
  type DamageType,
  type DefenseLayer,
  type ElementId,
} from '@/combat/Damage';
import type { ConfigSchema } from '@/debug/DebugPanel';
import { roleColor, type CombatRole } from '@/fx/language/VisualLanguage';

export { DEFENSE_LAYERS, ELEMENT_IDS };
export type { DamageType, DefenseLayer, ElementId };

export const DAMAGE_TYPES: readonly DamageType[] = ['kinetic', ...ELEMENT_IDS];

export interface ElementDef {
  id: ElementId;
  /** 顯示名稱（繁體中文）。 */
  name: string;
  /** 狀態效果名稱與一句話說明（物品說明文字用）。 */
  status: string;
  statusText: string;
  /** 元素色（sRGB hex：傷害數字、特效、物品卡）：讀 VisualLanguage 的角色色，色盲模式會跟著換。 */
  readonly color: string;
}

/** 顏色讀角色色（每次讀取都是目前生效的顏色；M7-17）。 */
const elementDef = (id: ElementId, name: string, status: string, statusText: string): ElementDef => ({
  id,
  name,
  status,
  statusText,
  get color() {
    return roleColor(id);
  },
});

export const ELEMENTS: Record<ElementId, ElementDef> = {
  arc: elementDef('arc', '電弧', '連鎖', '跳到附近的敵人'),
  thermal: elementDef('thermal', '熱能', '燃燒', '持續燃燒傷害'),
  corrosive: elementDef('corrosive', '腐蝕', '腐蝕', '持續傷害並削弱裝甲'),
  cryo: elementDef('cryo', '冷凍', '緩速', '累積緩速，滿了就凍結'),
};

export function isElementId(x: unknown): x is ElementId {
  return typeof x === 'string' && (ELEMENT_IDS as readonly string[]).includes(x);
}

export interface LayerDef {
  id: DefenseLayer;
  name: string;
  /** 防禦層色（sRGB hex）：護盾藍、裝甲青銅、機體灰白；讀 VisualLanguage 的角色色。 */
  readonly color: string;
}

/** 防禦層 → 角色色：機體沒有自己的角色，打在機體上就是動能的灰白。 */
export const LAYER_ROLES: Readonly<Record<DefenseLayer, CombatRole>> = { shield: 'shield', armor: 'armor', hull: 'kinetic' };

const layerDef = (id: DefenseLayer, name: string): LayerDef => ({
  id,
  name,
  get color() {
    return roleColor(LAYER_ROLES[id]);
  },
});

export const LAYERS: Record<DefenseLayer, LayerDef> = {
  shield: layerDef('shield', '護盾'),
  armor: layerDef('armor', '裝甲'),
  hull: layerDef('hull', '機體'),
};

/**
 * 防禦層倍率表：每種傷害打在每一層的倍率。設計：電弧對護盾 ×2、熱能對機體 ×1.5、腐蝕對裝甲 ×2、冷凍沒有加成
 * （靠緩速與凍結爆頭）；不對應的層略減，讓「換對元素」有感。動能打裝甲 ×0.8（裝甲名副其實）。
 */
export type LayerMultipliers = Record<DamageType, Record<DefenseLayer, number>>;

export const LAYER_MULTIPLIERS: LayerMultipliers = {
  kinetic: { shield: 1, armor: 0.8, hull: 1 },
  arc: { shield: 2, armor: 0.75, hull: 0.9 },
  thermal: { shield: 0.75, armor: 0.75, hull: 1.5 },
  corrosive: { shield: 0.75, armor: 2, hull: 0.9 },
  cryo: { shield: 1, armor: 1, hull: 1 },
};

/** 一種傷害打在某一層的倍率（腐蝕削弱加在裝甲倍率上）。 */
export function layerMultiplier(
  type: DamageType,
  layer: DefenseLayer,
  armorShred = 0,
  table: Readonly<LayerMultipliers> = LAYER_MULTIPLIERS,
): number {
  const m = table[type]?.[layer] ?? 1;
  return layer === 'armor' ? m + Math.max(0, armorShred) : m;
}

/** 目標的護盾與裝甲（機體 = 目標自己的生命）。 */
export class DefensePools {
  shield: number;
  armor: number;

  constructor(
    public maxShield = 0,
    public maxArmor = 0,
  ) {
    this.shield = maxShield;
    this.armor = maxArmor;
  }

  /** 還有護盾或裝甲。 */
  get any(): boolean {
    return this.shield > 0 || this.armor > 0;
  }

  /** 最外層（目前會先承受傷害的層）。 */
  get outer(): DefenseLayer {
    return this.shield > 0 ? 'shield' : this.armor > 0 ? 'armor' : 'hull';
  }

  refill(): void {
    this.shield = this.maxShield;
    this.armor = this.maxArmor;
  }

  /** 改上限（調參面板）：存活時直接補滿。 */
  setMax(shield: number, armor: number): void {
    this.maxShield = Math.max(0, shield);
    this.maxArmor = Math.max(0, armor);
    this.refill();
  }
}

/** applyLayers 的結果（物件重複使用）。 */
export interface LayerResult {
  /** 實際傷害總量（各層扣掉的量 + 機體傷害）。 */
  amount: number;
  /** 最先打到的層。 */
  layer: DefenseLayer;
  shield: number;
  armor: number;
  /** 打到機體的傷害（交給目標自己的生命）。 */
  hull: number;
  /** 這一筆打穿（歸零）的最外層；沒有時 null。 */
  broke: DefenseLayer | null;
}

export function createLayerResult(): LayerResult {
  return { amount: 0, layer: 'hull', shield: 0, armor: 0, hull: 0, broke: null };
}

/**
 * 依各層剩餘量分段套用傷害（會改寫 pools）：護盾 → 裝甲 → 機體。每層的實際傷害 = 剩餘原始傷害 × 該層倍率；
 * 打穿一層時，用掉的原始傷害 = 該層剩餘量 ÷ 倍率，剩下的原始傷害換到下一層。pools 為 null 時只有機體。
 */
export function applyLayers(
  pools: DefensePools | null,
  raw: number,
  type: DamageType,
  armorShred = 0,
  table: Readonly<LayerMultipliers> = LAYER_MULTIPLIERS,
  out: LayerResult = createLayerResult(),
): LayerResult {
  out.amount = 0;
  out.shield = 0;
  out.armor = 0;
  out.hull = 0;
  out.broke = null;
  let first: DefenseLayer | null = null;
  let remaining = raw > 0 && Number.isFinite(raw) ? raw : 0;
  if (pools) {
    for (const layer of ['shield', 'armor'] as const) {
      const hp = pools[layer];
      if (!(hp > 0) || remaining <= 0) continue;
      first ??= layer;
      const mult = layerMultiplier(type, layer, armorShred, table);
      if (!(mult > 0)) {
        // 這一層完全免疫：剩下的傷害被吸收。
        remaining = 0;
        break;
      }
      const eff = remaining * mult;
      if (eff < hp) {
        pools[layer] = hp - eff;
        out[layer] = eff;
        out.amount += eff;
        remaining = 0;
        break;
      }
      pools[layer] = 0;
      out[layer] = hp;
      out.amount += hp;
      out.broke = layer;
      remaining -= hp / mult;
    }
  }
  if (remaining > 1e-9) {
    first ??= 'hull';
    const eff = remaining * layerMultiplier(type, 'hull', 0, table);
    out.hull = eff;
    out.amount += eff;
  }
  out.layer = first ?? (pools ? pools.outer : 'hull');
  return out;
}

/** 多彈丸武器的「每顆彈丸」觸發機率：讓每一發（全部彈丸）至少觸發一次的機率等於 chance。 */
export function perPelletChance(chance: number, pellets: number): number {
  const c = Math.min(1, Math.max(0, chance));
  const n = Math.max(1, Math.floor(pellets));
  return n === 1 ? c : 1 - Math.pow(1 - c, 1 / n);
}

/** 傷害數字與特效用的顏色：有元素時用元素色，否則護盾／裝甲用防禦層色，機體為 null（沿用一般／爆頭色）。 */
export function damageTint(element: ElementId | null, layer: DefenseLayer | null): string | null {
  if (element) return ELEMENTS[element].color;
  if (layer === 'shield' || layer === 'armor') return LAYERS[layer].color;
  return null;
}

/** 倍率表的面板規格（每一列一個 binding）。 */
export const LAYER_ROW_PANEL: ConfigSchema<Record<DefenseLayer, number>> = {
  shield: { label: '護盾', min: 0, max: 4, step: 0.05 },
  armor: { label: '裝甲', min: 0, max: 4, step: 0.05 },
  hull: { label: '機體', min: 0, max: 4, step: 0.05 },
};

/** 倍率表的合法性（測試與面板）：每一格都是 0–10 的有限數字。 */
export function validateLayerMultipliers(table: unknown): string[] {
  const errors: string[] = [];
  if (typeof table !== 'object' || table === null) return ['倍率表必須是物件'];
  for (const t of DAMAGE_TYPES) {
    const row = (table as Record<string, unknown>)[t] as Record<string, unknown> | undefined;
    if (typeof row !== 'object' || row === null) {
      errors.push(`${t} 缺少`);
      continue;
    }
    for (const l of DEFENSE_LAYERS) {
      const v = row[l];
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 10) errors.push(`${t}.${l} 必須在 0–10`);
    }
  }
  return errors;
}
