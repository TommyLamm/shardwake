// 手雷與超載的平衡表（M5-02）：以實際的敵人、難度、手雷與超載資料估算每場任務的使用次數與傷害占比。純函式，不用亂數與時間。
//
// 模型（假設集中在 SUPPORT_MODEL；用來比較難度與類型，不是實戰預測）：
// - 一場任務擊毀 kills 個敵人，血量為 6 種一般敵人的平均 × 難度倍率；敵人血量與物品傷害共用同一條等級曲線，所以等級互相抵消。
// - 每個敵人的交戰時間 = 血量 ÷ 武器的有效 DPS + 移動與瞄準；手雷在交戰時間內回充，實際丟出其中的 grenadeUse。
// - 一枚手雷平均打到 grenadeTargets 個敵人（依爆炸或拉扯半徑 ÷ 6 m 調整，至少 1 個），每個受到平均距離衰減後的傷害（不超過血量）；狀態與控場效果不計入傷害。
// - 超載：武器傷害與手雷傷害（× grenadeMult）充能；武器超頻的傷害 = 生效期間多出的射速與省下的換彈時間；軌道打擊依命中數計算。
import { ENEMY_DIFFICULTY, difficultyScale, unitScale } from '@/ai/difficulty';
import { BULWARK } from '@/ai/enemies/bulwark';
import { HOUND } from '@/ai/enemies/hound';
import { LONGSIGHT } from '@/ai/enemies/longsight';
import { SENTINEL } from '@/ai/enemies/sentinel';
import { STINGER } from '@/ai/enemies/stinger';
import { WEAVER } from '@/ai/enemies/weaver';
import { GRENADE_CONFIG, GRENADE_TYPES, type GrenadeTypeDef } from '@/grenades/GrenadeConfig';
import { OVERDRIVE_CONFIG, OVERDRIVE_TYPES, type OverdriveTypeDef } from '@/overdrive/OverdriveConfig';

export const SUPPORT_MODEL = {
  kills: 30,
  /** 武器的有效 DPS（含換彈、命中率）與兩次擊殺之間的時間（s）。 */
  weaponDps: 180,
  killGap: 5,
  /** 手雷：可用數量中實際丟出的比例、平均命中數、平均距離衰減的位置（0 = 中心、1 = 邊緣）。 */
  grenadeUse: 0.5,
  grenadeTargets: 1.8,
  falloffAt: 0.5,
  /** 超頻：生效期間實際在射擊的比例與省下換彈的加成。 */
  overclockUptime: 0.7,
  overclockReload: 0.25,
  /** 軌道打擊：每發平均命中的敵人數。 */
  shellTargets: 0.6,
};

const ROSTER = [SENTINEL, LONGSIGHT, HOUND, STINGER, WEAVER, BULWARK];
/** M5-02 的表只列難度 1–4；M5-03 的高難度列見 src/endgame/balance.ts。 */
const DIFFICULTY_NAMES = ENEMY_DIFFICULTY.tiers.slice(0, 4).map((x) => x.name);

export interface SupportRow {
  /** 每場可用與丟出的手雷、超載次數。 */
  available: number;
  thrown: number;
  overdrives: number;
  /** 傷害占比（0–1）。 */
  grenadeShare: number;
  overdriveShare: number;
}

const falloff = (minMult: number): number => 1 - (1 - minMult) * SUPPORT_MODEL.falloffAt;

/** 一種手雷與一種核心在某個難度下的估算。 */
export function evaluateSupport(grenade: Readonly<GrenadeTypeDef>, core: Readonly<OverdriveTypeDef>, difficulty: number): SupportRow {
  const m = SUPPORT_MODEL;
  const mult = difficultyScale(difficulty, undefined, unitScale()).health;
  const hp = (ROSTER.reduce((s, d) => s + d.defense.shield + d.defense.armor + d.defense.hull, 0) / ROSTER.length) * mult;
  const total = hp * m.kills;
  const combat = m.kills * (hp / m.weaponDps + m.killGap);
  const available = GRENADE_CONFIG.charges + combat / GRENADE_CONFIG.rechargeTime;
  const thrown = available * m.grenadeUse;
  const hits = Math.max(1, (m.grenadeTargets * (grenade.field?.radius ?? grenade.radius)) / 6);
  const perThrow = hits * Math.min(hp, grenade.damage * (grenade.stuckMult ?? 1) * falloff(grenade.minMult));
  const grenadeDamage = Math.min(total, thrown * perThrow);
  let perUse = 0;
  if (core.rate) perUse = m.weaponDps * core.duration * m.overclockUptime * (core.rate.bonus + m.overclockReload);
  if (core.strike) perUse = core.strike.shells * m.shellTargets * Math.min(hp, core.strike.damage * falloff(core.strike.minMult));
  // 超載傷害不充能：總量 = 武器 + 手雷 + 超載。次數與武器傷害互相影響，解一次方程式。
  const c = OVERDRIVE_CONFIG;
  const rest = total - grenadeDamage;
  const overdrives = (rest + grenadeDamage * c.grenadeMult) / (c.chargeDamage + perUse);
  return { available, thrown, overdrives, grenadeShare: grenadeDamage / total, overdriveShare: (overdrives * perUse) / total };
}

/** 表格（計畫文件的內容必須與這裡算出的一致）。 */
export function supportMarkdown(): string {
  const pct = (x: number): string => `${Math.round(x * 100)}%`;
  const grenades = Object.values(GRENADE_TYPES);
  const cores = Object.values(OVERDRIVE_TYPES);
  const lines = [
    `| 難度 | 可用／丟出的手雷 | 超載次數 | ${grenades.map((g) => g.name.replace('手雷', '')).join('／')} 傷害占比 | ${cores.map((c) => c.name.replace('核心', '')).join('／')} 傷害占比 |`,
    '| --- | --- | --- | --- | --- |',
  ];
  DIFFICULTY_NAMES.forEach((name, d) => {
    const byGrenade = grenades.map((g) => evaluateSupport(g, OVERDRIVE_TYPES.overclock!, d));
    const byCore = cores.map((c) => evaluateSupport(GRENADE_TYPES.frag!, c, d));
    const uses = byCore.map((r) => r.overdrives);
    lines.push(
      `| ${name} | ${byGrenade[0]!.available.toFixed(1)}／${byGrenade[0]!.thrown.toFixed(1)} | ${Math.min(...uses).toFixed(1)}–${Math.max(...uses).toFixed(1)} | ${byGrenade.map((r) => pct(r.grenadeShare)).join('／')} | ${byCore.map((r) => pct(r.overdriveShare)).join('／')} |`,
    );
  });
  return lines.join('\n');
}
