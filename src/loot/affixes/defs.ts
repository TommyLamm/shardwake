// 詞綴資料（M2-02）：每個詞綴的名稱、分類、互斥群組、名稱形容詞 key、說明模板、T1–T3 數值範圍、限制與效果。
//
// - 數值：values[i].tiers[等級 − 1] = [擲骰 0 的值, 擲骰 1 的值]，以物品詞綴欄位的 roll 內插後取到 step（說明文字與效果用同一個數字）。
//   傳說與原型專屬詞綴只有一個等級（固定用 T3 的範圍）。範圍是資料：改了會套用到舊物品（物品只存 roll，同 M2-01）。
// - 說明模板：{0}、{1}… 代入數值；元素詞綴的 {0}（觸發機率）先乘原型的元素機率倍率（roll.ts 的 ARCHETYPE_ELEMENT_CHANCE）再取整（上限 100）。
// - 效果三種：mods（直接改 WeaponDef 數值）、element（WeaponDef.element）、perk（WeaponDef.perks，hook 實作在 perks.ts）。
// - 互斥：同一件物品每個 group 最多一個詞綴（四種元素同一群組）。
// 調參面板「詞綴」可以檢視全部詞綴並調整選中詞綴的數值範圍與權重。
import type { ElementId } from '@/combat/Damage';
import type { ManufacturerId } from '@/loot/tables/manufacturers';
import type { ArchetypeId } from '@/loot/tables/weaponTypes';
import type { WeaponDef } from '@/weapons/WeaponDef';

export type AffixCategory = 'stat' | 'element' | 'behavior' | 'mobility' | 'legendary' | 'unique';
export const AFFIX_CATEGORIES: readonly AffixCategory[] = ['stat', 'element', 'behavior', 'mobility', 'legendary', 'unique'];
export const AFFIX_CATEGORY_NAMES: Record<AffixCategory, string> = {
  stat: '數值',
  element: '元素',
  behavior: '行為',
  mobility: '機動',
  legendary: '傳說',
  unique: '原型專屬',
};

export type TierRange = [number, number];

export interface AffixValueDef {
  /** T1、T2、T3 的範圍。 */
  tiers: [TierRange, TierRange, TierRange];
  /** 取整的間隔（1 = 整數、0.05 = 兩位小數的 0.05 倍數）。 */
  step: number;
}

/** 適用條件（全部符合才會被抽到）。 */
export interface AffixRequires {
  archetypes?: readonly ArchetypeId[];
  excludeArchetypes?: readonly ArchetypeId[];
  /** 需要 hitscan（沒有投射物）／投射物。 */
  hitscan?: boolean;
  projectile?: boolean;
  /** 需要全自動。 */
  auto?: boolean;
}

export type AffixEffect =
  | { kind: 'mods'; apply: (def: WeaponDef, v: readonly number[]) => void }
  | { kind: 'element'; element: ElementId }
  | { kind: 'perk'; perk: string; params: readonly string[]; fixed?: Readonly<Record<string, number>> };

export interface AffixDef {
  id: string;
  name: string;
  category: AffixCategory;
  /** 互斥群組。 */
  group: string;
  /** 名稱形容詞的 key（loot/tables/names.ts）。 */
  nameKey: string;
  /** 說明模板（彈匣式）；heatText 為過熱式武器的版本。 */
  text: string;
  heatText?: string;
  values: AffixValueDef[];
  requires?: AffixRequires;
  effect: AffixEffect;
  /** 抽取權重（一般與傳說詞綴；原型專屬固定）。 */
  weight: number;
}

const pct = (v: number): number => v / 100;
const t3 = (a: TierRange, b: TierRange, c: TierRange, step = 1): AffixValueDef => ({ tiers: [a, b, c], step });
/** 只有一個等級（傳說、原型專屬）：三個等級用同一個範圍。 */
const one = (r: TierRange, step = 1): AffixValueDef => ({ tiers: [r, r, r], step });
const fixed = (v: number, step = 1): AffixValueDef => one([v, v], step);

function mulPath(def: WeaponDef, path: string, m: number): void {
  const segs = path.split('.');
  let cur: unknown = def;
  for (let i = 0; i < segs.length - 1; i++) {
    if (typeof cur !== 'object' || cur === null) return;
    cur = (cur as Record<string, unknown>)[segs[i]!];
  }
  if (typeof cur !== 'object' || cur === null) return;
  const k = segs[segs.length - 1]!;
  const o = cur as Record<string, unknown>;
  if (typeof o[k] === 'number') o[k] = (o[k] as number) * m;
}

const LIST: AffixDef[] = [
  // ── 數值 ──
  {
    id: 'stat.damage',
    name: '強化彈芯',
    category: 'stat',
    group: 'damage',
    nameKey: 'damage',
    text: '傷害 +{0}%',
    values: [t3([5, 8], [9, 13], [14, 18])],
    effect: {
      kind: 'mods',
      apply: (def, v) => {
        def.damage.base *= 1 + pct(v[0]!);
        if (def.projectile) def.projectile.splashDamage *= 1 + pct(v[0]!);
      },
    },
    weight: 10,
  },
  {
    id: 'stat.crit',
    name: '弱點校準',
    category: 'stat',
    group: 'crit',
    nameKey: 'crit',
    text: '爆頭傷害 +{0}%',
    values: [t3([10, 15], [16, 24], [25, 35])],
    effect: { kind: 'mods', apply: (def, v) => mulPath(def, 'damage.critMult', 1 + pct(v[0]!)) },
    weight: 8,
  },
  {
    id: 'stat.mag',
    name: '擴容彈匣',
    category: 'stat',
    group: 'mag',
    nameKey: 'capacity',
    text: '彈匣 +{0}%',
    heatText: '過熱前發數 +{0}%',
    values: [t3([12, 20], [21, 32], [33, 45])],
    effect: {
      kind: 'mods',
      apply: (def, v) => {
        const a = def.ammo;
        if (a.type === 'mag') a.mag = Math.max(1, Math.round(a.mag * (1 + pct(v[0]!))));
        else a.heatPerShot /= 1 + pct(v[0]!);
      },
    },
    weight: 8,
  },
  {
    id: 'stat.reload',
    name: '快速裝填',
    category: 'stat',
    group: 'reload',
    nameKey: 'reload',
    text: '換彈時間 −{0}%',
    heatText: '散熱時間 −{0}%',
    values: [t3([8, 12], [13, 18], [19, 25])],
    effect: {
      kind: 'mods',
      apply: (def, v) => {
        const m = 1 - pct(v[0]!);
        const a = def.ammo;
        if (a.type === 'mag') {
          a.reloadTactical *= m;
          a.reloadEmpty *= m;
          if (a.reloadPerShell !== undefined) a.reloadPerShell *= m;
        } else {
          a.overheatTime *= m;
          a.ventTime *= m;
        }
      },
    },
    weight: 8,
  },
  {
    id: 'stat.stability',
    name: '穩定架',
    category: 'stat',
    group: 'stability',
    nameKey: 'stability',
    text: '後座 −{0}%',
    values: [t3([10, 15], [16, 24], [25, 35])],
    effect: {
      kind: 'mods',
      apply: (def, v) => {
        const m = 1 - pct(v[0]!);
        const r = def.recoil;
        r.pitchPerShot = [r.pitchPerShot[0] * m, r.pitchPerShot[1] * m];
        r.yawPerShot = [r.yawPerShot[0] * m, r.yawPerShot[1] * m];
        r.maxClimb *= m;
      },
    },
    weight: 8,
  },
  {
    id: 'stat.handling',
    name: '輕量握把',
    category: 'stat',
    group: 'handling',
    nameKey: 'handling',
    text: '掏槍與開鏡時間 −{0}%',
    values: [t3([10, 15], [16, 22], [23, 30])],
    effect: {
      kind: 'mods',
      apply: (def, v) => {
        const m = 1 - pct(v[0]!);
        def.handling.swapIn *= m;
        def.handling.swapOut *= m;
        def.handling.adsTime *= m;
      },
    },
    weight: 7,
  },
  {
    id: 'stat.range',
    name: '長管',
    category: 'stat',
    group: 'range',
    nameKey: 'range',
    text: '射程 +{0}%',
    values: [t3([10, 18], [19, 28], [29, 40])],
    effect: {
      kind: 'mods',
      apply: (def, v) => {
        def.damage.falloffStart *= 1 + pct(v[0]!);
        def.damage.falloffEnd *= 1 + pct(v[0]!);
      },
    },
    weight: 6,
  },
  // ── 元素（{0} 觸發機率 %，{1} 強度倍率）──
  ...(['arc', 'thermal', 'corrosive', 'cryo'] as const).map(
    (element): AffixDef => ({
      id: `element.${element}`,
      name: { arc: '電弧線圈', thermal: '熱能核心', corrosive: '腐蝕酸囊', cryo: '冷凍匣' }[element],
      category: 'element',
      group: 'element',
      nameKey: element,
      text: {
        arc: '電弧傷害（對護盾 ×2）；每發 {0}% 機率跳到附近 2 個敵人，強度 ×{1}',
        thermal: '熱能傷害（對機體 ×1.5）；每發 {0}% 機率燃燒，強度 ×{1}',
        corrosive: '腐蝕傷害（對裝甲 ×2）；每發 {0}% 機率腐蝕並削弱裝甲，強度 ×{1}',
        cryo: '冷凍傷害；每發 {0}% 機率累積緩速，滿了凍結（凍結時爆頭 ×1.5），強度 ×{1}',
      }[element],
      values: [t3([12, 18], [19, 26], [27, 35]), t3([1, 1], [1.15, 1.25], [1.35, 1.5], 0.05)],
      effect: { kind: 'element', element },
      weight: 4,
    }),
  ),
  // ── 行為 ──
  {
    id: 'behavior.explosive',
    name: '爆裂彈',
    category: 'behavior',
    group: 'explosive',
    nameKey: 'explosive',
    text: '每 {0} 發一發爆裂彈：命中目標時在 {1} m 內爆炸，造成 {2}% 傷害',
    values: [t3([6, 6], [5, 5], [4, 4]), fixed(2.5, 0.5), t3([40, 55], [56, 70], [71, 90])],
    requires: { excludeArchetypes: ['plasmaLauncher', 'beamGun'] },
    effect: { kind: 'perk', perk: 'affix.explosive', params: ['every', 'radius', 'pct'] },
    weight: 4,
  },
  {
    id: 'behavior.ricochet',
    name: '跳彈',
    category: 'behavior',
    group: 'ricochet',
    nameKey: 'ricochet',
    text: '打到牆的子彈有 {0}% 機率跳向 {1} m 內最近的敵人，造成 {2}% 傷害',
    values: [t3([25, 35], [36, 48], [49, 60]), fixed(10), t3([50, 60], [61, 70], [71, 80])],
    requires: { hitscan: true, excludeArchetypes: ['beamGun'] },
    effect: { kind: 'perk', perk: 'affix.ricochet', params: ['chance', 'range', 'pct'] },
    weight: 4,
  },
  {
    id: 'behavior.pierce',
    name: '穿甲彈',
    category: 'behavior',
    group: 'pierce',
    nameKey: 'pierce',
    text: '穿透 +{0}',
    values: [t3([1, 1], [1, 1], [2, 2])],
    requires: { hitscan: true },
    effect: { kind: 'mods', apply: (def, v) => void (def.damage.penetration += v[0]!) },
    weight: 4,
  },
  {
    id: 'behavior.overdrive',
    name: '過載',
    category: 'behavior',
    group: 'overdrive',
    nameKey: 'overdrive',
    text: '持續開火 {0} 秒內射速逐漸提高，最多 +{1}%',
    values: [fixed(2.5, 0.5), t3([15, 20], [21, 28], [29, 36])],
    requires: { auto: true },
    effect: { kind: 'perk', perk: 'affix.overdrive', params: ['ramp', 'max'] },
    weight: 4,
  },
  {
    id: 'behavior.freeAmmo',
    name: '回收槽',
    category: 'behavior',
    group: 'ammoSave',
    nameKey: 'freeAmmo',
    text: '{0}% 機率不耗彈',
    values: [t3([8, 12], [13, 18], [19, 25])],
    effect: { kind: 'perk', perk: 'affix.freeAmmo', params: ['chance'] },
    weight: 5,
  },
  {
    id: 'behavior.killRefill',
    name: '戰利回填',
    category: 'behavior',
    group: 'killRefill',
    nameKey: 'killRefill',
    text: '擊殺時補回 {0}% 彈匣',
    heatText: '擊殺時降低 {0}% 熱量',
    values: [t3([15, 22], [23, 32], [33, 45])],
    effect: { kind: 'perk', perk: 'affix.killRefill', params: ['pct'] },
    weight: 5,
  },
  {
    id: 'behavior.critShield',
    name: '弱點汲取',
    category: 'behavior',
    group: 'critShield',
    nameKey: 'critShield',
    text: '爆頭時回復 {0} 點護盾（每發一次）',
    values: [t3([4, 6], [7, 10], [11, 15])],
    effect: { kind: 'perk', perk: 'affix.critShield', params: ['amount'] },
    weight: 4,
  },
  {
    id: 'behavior.mark',
    name: '弱點標記',
    category: 'behavior',
    group: 'mark',
    nameKey: 'mark',
    text: '命中時標記目標 {0} 秒，受到的傷害 +{1}%',
    values: [t3([4, 4], [5, 5], [6, 6]), t3([8, 12], [13, 18], [19, 25])],
    effect: { kind: 'perk', perk: 'affix.mark', params: ['duration', 'pct'] },
    weight: 4,
  },
  {
    id: 'behavior.homing',
    name: '追蹤彈',
    category: 'behavior',
    group: 'homing',
    nameKey: 'homing',
    text: '投射物轉向準心附近的敵人（每秒 {0}°）',
    values: [t3([60, 80], [90, 120], [130, 160])],
    requires: { projectile: true },
    effect: {
      kind: 'mods',
      apply: (def, v) => {
        if (def.projectile) def.projectile.homing = { turnRate: v[0]!, coneDeg: 25, range: 45 };
      },
    },
    weight: 6,
  },
  // ── 機動系（本作特色）──
  {
    id: 'mobility.kinetic',
    name: '動能轉換',
    category: 'mobility',
    group: 'kinetic',
    nameKey: 'kinetic',
    text: '傷害隨移動速度提高：{0} m/s 起，{1} m/s 達到最高 +{2}%',
    values: [fixed(8), fixed(20), t3([15, 20], [21, 25], [26, 30])],
    effect: { kind: 'perk', perk: 'affix.kinetic', params: ['from', 'to', 'max'] },
    weight: 5,
  },
  {
    id: 'mobility.aerial',
    name: '空中射手',
    category: 'mobility',
    group: 'aerial',
    nameKey: 'aerial',
    text: '空中時散布 −{0}%、傷害 +{1}%',
    values: [t3([30, 36], [37, 44], [45, 50]), t3([8, 10], [11, 13], [14, 15])],
    effect: { kind: 'perk', perk: 'affix.aerial', params: ['spread', 'damage'] },
    weight: 5,
  },
  {
    id: 'mobility.slideReload',
    name: '滑鏟裝填',
    category: 'mobility',
    group: 'slideReload',
    nameKey: 'slideReload',
    text: '滑鏟時補回 {0}% 彈匣（冷卻 {1} 秒）',
    heatText: '滑鏟時降低 {0}% 熱量（冷卻 {1} 秒）',
    values: [t3([18, 22], [23, 27], [28, 32]), fixed(1.5, 0.5)],
    effect: { kind: 'perk', perk: 'affix.slideReload', params: ['pct', 'cooldown'] },
    weight: 5,
  },
  {
    id: 'mobility.dashCharge',
    name: '衝刺充能',
    category: 'mobility',
    group: 'dashCharge',
    nameKey: 'dashCharge',
    text: 'Dash 後 {0} 秒內射速 +{1}%',
    values: [t3([2, 2], [2.5, 2.5], [3, 3], 0.5), t3([15, 18], [19, 22], [23, 25])],
    effect: { kind: 'perk', perk: 'affix.dashCharge', params: ['duration', 'pct'] },
    weight: 5,
  },
  {
    id: 'mobility.grapple',
    name: '鉤擊',
    category: 'mobility',
    group: 'grapple',
    nameKey: 'grapple',
    text: '脫鉤後 {0} 秒內爆頭傷害 +{1}%',
    values: [fixed(2, 0.5), t3([25, 30], [31, 38], [39, 45])],
    effect: { kind: 'perk', perk: 'affix.grapple', params: ['duration', 'pct'] },
    weight: 5,
  },
  {
    id: 'mobility.wallFocus',
    name: '跑牆專注',
    category: 'mobility',
    group: 'wallFocus',
    nameKey: 'wallFocus',
    text: '跑牆時開鏡瞬間完成、後座 −{0}%',
    values: [t3([30, 36], [37, 44], [45, 50])],
    effect: { kind: 'perk', perk: 'affix.wallFocus', params: ['recoil'] },
    weight: 5,
  },
  {
    id: 'mobility.landingShock',
    name: '落地震波',
    category: 'mobility',
    group: 'landingShock',
    nameKey: 'landingShock',
    text: '從高處落地（下落速度 ≥ {0} m/s）時，{1} m 內造成每發傷害 ×{2}%',
    values: [fixed(14), fixed(5), t3([150, 200], [201, 260], [261, 320])],
    effect: { kind: 'perk', perk: 'affix.landingShock', params: ['minSpeed', 'radius', 'pct'] },
    weight: 4,
  },
  // ── 傳說（會改變玩法；傳說稀有度的專屬欄位）──
  {
    id: 'legendary.chainReaction',
    name: '連鎖反應',
    category: 'legendary',
    group: 'legendary',
    nameKey: 'chainReaction',
    text: '擊殺時目標爆炸：{0} m 內造成擊殺那一發 {1}% 的傷害（帶武器元素），可以連鎖',
    values: [one([4, 5], 0.5), one([80, 120])],
    effect: { kind: 'perk', perk: 'legendary.chainReaction', params: ['radius', 'pct'] },
    weight: 1,
  },
  {
    id: 'legendary.momentum',
    name: '慣性引擎',
    category: 'legendary',
    group: 'legendary',
    nameKey: 'momentum',
    text: '移動速度 ≥ {0} m/s 時射速 +{1}% 而且不耗彈',
    values: [fixed(12), one([20, 30])],
    effect: { kind: 'perk', perk: 'legendary.momentum', params: ['speed', 'rate'] },
    weight: 1,
  },
  {
    id: 'legendary.phantomStep',
    name: '幻影步',
    category: 'legendary',
    group: 'legendary',
    nameKey: 'phantomStep',
    text: 'Dash 後 {0} 秒內每發都命中弱點',
    values: [one([1.5, 2.5], 0.5)],
    effect: { kind: 'perk', perk: 'legendary.phantomStep', params: ['duration'] },
    weight: 1,
  },
  {
    id: 'legendary.overcharge',
    name: '超載核心',
    category: 'legendary',
    group: 'legendary',
    nameKey: 'overcharge',
    text: '打空彈匣或過熱時放出能量爆炸：{0} m 內造成整個彈匣傷害的 {1}%',
    values: [one([6, 8], 0.5), one([25, 40])],
    effect: { kind: 'perk', perk: 'legendary.overcharge', params: ['radius', 'pct'] },
    weight: 1,
  },
  {
    id: 'legendary.gravityWell',
    name: '重力井',
    category: 'legendary',
    group: 'legendary',
    nameKey: 'gravityWell',
    text: '空中時每發命中都會爆炸：{0} m 內造成 {1}% 傷害',
    values: [one([2, 3], 0.5), one([45, 65])],
    requires: { excludeArchetypes: ['plasmaLauncher'] },
    effect: { kind: 'perk', perk: 'legendary.gravityWell', params: ['radius', 'pct'] },
    weight: 1,
  },
  // ── 原型武器專屬（uniques.ts 的 affix）──
  {
    id: 'unique.zeroPoint',
    name: '零點',
    category: 'unique',
    group: 'unique',
    nameKey: 'zeroPoint',
    text: '開鏡靜止 {0} 秒後，下一發必定命中弱點並貫穿所有目標',
    values: [fixed(1, 0.5)],
    effect: { kind: 'perk', perk: 'unique.zeroPoint', params: ['steady'] },
    weight: 0,
  },
  {
    id: 'unique.forgeHeart',
    name: '熔爐之心',
    category: 'unique',
    group: 'unique',
    nameKey: 'forgeHeart',
    text: '槍管轉到滿速後，每發都點燃目標；每 {0} 次命中在命中處留下熔渣（{1} m、{2}% 傷害的熱能爆炸）',
    values: [fixed(6), fixed(1.5, 0.5), fixed(60)],
    effect: { kind: 'perk', perk: 'unique.forgeHeart', params: ['every', 'radius', 'pct'] },
    weight: 0,
  },
  {
    id: 'unique.crystalChoir',
    name: '晶歌',
    category: 'unique',
    group: 'unique',
    nameKey: 'crystalChoir',
    text: '光束持續命中同一目標時傷害逐漸提高（{0} 秒達到 +{1}%）；過熱時對周圍 {2} m 放出電弧，造成每發傷害 ×{3}',
    values: [fixed(2, 0.5), fixed(100), fixed(8), fixed(12)],
    effect: { kind: 'perk', perk: 'unique.crystalChoir', params: ['ramp', 'max', 'radius', 'mult'] },
    weight: 0,
  },
  {
    id: 'unique.magpie',
    name: '喜鵲',
    category: 'unique',
    group: 'unique',
    nameKey: 'magpie',
    text: '擊殺時把碎晶彈回彈匣（補回 {0}%）；彈匣越空射速越快（最多 +{1}%）',
    values: [fixed(35), fixed(40)],
    effect: { kind: 'perk', perk: 'unique.magpie', params: ['pct', 'rate'] },
    weight: 0,
  },
  {
    id: 'unique.severedShadow',
    name: '斷影',
    category: 'unique',
    group: 'unique',
    nameKey: 'severedShadow',
    text: '空中或滑鏟時一輪連發變成 {0} 發；命中弱點時回充 1 格 Dash（冷卻 {1} 秒）',
    values: [fixed(5), fixed(1.5, 0.5)],
    effect: { kind: 'perk', perk: 'unique.severedShadow', params: ['burst', 'cooldown'] },
    weight: 0,
  },
  {
    id: 'unique.gatebreaker',
    name: '破閘',
    category: 'unique',
    group: 'unique',
    nameKey: 'gatebreaker',
    text: '空中或跑牆時命中累積「破閘」；滿 {0} 層後下一發命中引發電弧爆炸（{1} m、{2}% 傷害）',
    values: [fixed(4), fixed(3, 0.5), fixed(150)],
    effect: { kind: 'perk', perk: 'unique.gatebreaker', params: ['stacks', 'radius', 'pct'] },
    weight: 0,
  },
];

export const AFFIXES: Record<string, AffixDef> = Object.fromEntries(LIST.map((a) => [a.id, a]));
export const AFFIX_IDS: readonly string[] = LIST.map((a) => a.id);

export function isAffixId(x: unknown): x is string {
  return typeof x === 'string' && Object.hasOwn(AFFIXES, x);
}

/** 抽取設定（純資料，調參面板「詞綴/抽取」可調）。 */
export interface AffixConfig {
  /** T1、T2、T3 的最低物品等級。 */
  tierLevels: [number, number, number];
  /** T1、T2、T3 的基礎權重（達到等級後）。 */
  tierWeights: [number, number, number];
  /** 稀有度對 T2、T3 權重的倍率。 */
  rarityTierBonus: Record<string, number>;
  /** 廠商對各分類權重的倍率（UMBRA 機動系、ANVILCORE 行為系較多）。 */
  makerCategoryWeights: Partial<Record<ManufacturerId, Partial<Record<AffixCategory, number>>>>;
}

export const AFFIX_CONFIG: AffixConfig = {
  tierLevels: [1, 10, 25],
  tierWeights: [1, 0.8, 0.5],
  rarityTierBonus: { common: 1, uncommon: 1, rare: 1.2, epic: 1.5, legendary: 2, prototype: 1 },
  makerCategoryWeights: {
    umbra: { mobility: 2.5 },
    anvilcore: { behavior: 1.5 },
    cyros: { stat: 1.3 },
    scrapworks: { behavior: 1.3 },
    pulse: { element: 1.5 },
  },
};
