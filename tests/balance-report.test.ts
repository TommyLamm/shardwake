// M5-08 平衡總表：docs/balance.md 與目前設定一致、重算結果相同，以及總表依賴的不變量（沒有套利循環、沒有失控的組合）。
// 設定改變後更新文件：npx vitest run tests/balance-report.test.ts -u
import { describe, expect, it } from 'vitest';
import { affixRows, balanceReport, bossOptions, delveRows, economyLoops, missionSamples, weaponOutliers } from '@/balance/report';
import { ENDGAME_MODEL, incomeRow } from '@/endgame/balance';
import { ENEMY_DIFFICULTY } from '@/ai/difficulty';

describe('平衡總表（docs/balance.md）', () => {
  it('文件與目前設定算出的內容一致（不一致時用 -u 更新）', async () => {
    const text = balanceReport();
    expect(text).not.toMatch(/NaN|undefined|Infinity|∞/);
    await expect(text).toMatchFileSnapshot('../docs/balance.md');
  });

  it('沒有可以重複獲利的經濟循環', () => {
    // 普通物品強化再分解的碎片因取整剛好持平（另外要付晶幣），所以是 ≤ 1。
    for (const loop of economyLoops()) expect(loop.ratio, `${loop.name}：${loop.worst}`).toBeLessThanOrEqual(1);
  });

  it('沒有持續 DPS 超過同類中位數 2 倍的武器', () => {
    const { combos, rolls } = weaponOutliers();
    expect(combos.length).toBe(9 * 5 * 5 * 4);
    expect(combos[0]!.ratio).toBeLessThan(2);
    expect(rolls[0]!.ratio).toBeLessThan(2);
  });

  it('任務取樣：每個難度都有敵人與寶箱，難度越高精英越多', () => {
    const s = missionSamples();
    expect(s).toHaveLength(ENEMY_DIFFICULTY.tiers.length);
    for (const row of s) {
      expect(row.kills).toBeGreaterThan(20);
      expect(row.chests).toBeGreaterThan(0);
      expect(row.elites).toBeLessThan(row.kills);
    }
    expect(s.at(-1)!.elites).toBeGreaterThan(s[0]!.elites);
    // 傳入 M5-03 的假設時與省略時相同。
    const m = ENDGAME_MODEL;
    expect(incomeRow(3, { kills: m.kills, elites: m.kills * ENEMY_DIFFICULTY.tiers[3]!.eliteChance, chests: m.chests })).toEqual(incomeRow(3));
  });

  it('詞綴的期望增益是有限值，沒有負的數值詞綴', () => {
    for (const r of affixRows()) {
      if (r.mean === null) continue;
      expect(Number.isFinite(r.mean), r.affix.id).toBe(true);
      expect(r.mean, r.affix.id).toBeGreaterThanOrEqual(0);
    }
  });

  it('深潛：累積獎金遞增，損益兩平的成功率在 0–1 之間', () => {
    const rows = delveRows(3);
    rows.forEach((r, i) => {
      expect(r.breakEven).toBeGreaterThan(0);
      expect(r.breakEven).toBeLessThan(1);
      if (i > 0) expect(r.bank).toBeGreaterThan(rows[i - 1]!.bank);
    });
  });

  it('建議的 Boss 方案（A2）讓所有難度都不超過 15 分鐘；A＋C 讓難度 10 不超過', () => {
    const options = bossOptions();
    expect(options[2]!.longest).toBeLessThanOrEqual(15);
    for (const list of options.at(-1)!.times) for (const t of list) expect(t).toBeLessThanOrEqual(15);
  });
});