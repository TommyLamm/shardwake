// 長時間遊玩測試的趨勢判斷（M5-08，scripts/lib/soak-trend.mjs）：洩漏要抓得到，暖機、輪替與雜訊不能誤判。
import { describe, expect, it } from 'vitest';
import { LIMITS, analyze, kendall, median, slope, trend } from '../scripts/lib/soak-trend.mjs';

const run = (n: number, f: (i: number) => number): number[] => Array.from({ length: n }, (_, i) => f(i));
/** 固定的「雜訊」（−1..1）。 */
const noise = (i: number): number => Math.sin(i * 12.9898) * Math.cos(i * 4.137);

describe('soak 趨勢判斷', () => {
  it('統計函式', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(slope([1, 3, 5, 7])).toBe(2);
    expect(kendall([1, 2, 3])).toBe(1);
    expect(kendall([2, 2, 2])).toBe(0);
  });

  it('每次任務漏一點：抓得到（即使有雜訊、即使輪流到四個生態區）', () => {
    expect(trend(run(20, (i) => 200 + i * 2), LIMITS.textures).growing).toBe(true);
    expect(trend(run(20, (i) => 180 + i * 1.5 + noise(i) * 3), LIMITS.heapMiB).growing).toBe(true);
    expect(trend(run(20, (i) => 500 + [0, 6, 3, 9][i % 4]! + i * 3), LIMITS.geometries).growing).toBe(true);
    expect(trend(run(12, (i) => 90 + Math.floor(i / 4)), LIMITS.programs).growing).toBe(true);
  });

  it('固定值、輪替、雜訊、到頂的快取、下降：不誤判', () => {
    expect(trend(run(20, () => 64), LIMITS.programs).growing).toBe(false);
    expect(trend(run(20, (i) => 500 + [0, 40, 10, 25][i % 4]!), LIMITS.geometries).growing).toBe(false);
    expect(trend(run(20, (i) => 180 + noise(i) * 8), LIMITS.heapMiB).growing).toBe(false);
    expect(trend(run(24, (i) => Math.min(260, 200 + i * 10)), LIMITS.textures).growing).toBe(false);
    expect(trend(run(20, (i) => 300 - i), LIMITS.domNodes).growing).toBe(false);
  });

  it('暖機的樣本不算；樣本太少時標示為不足、不下結論', () => {
    const samples = run(12, (i) => i).map((i) => ({ textures: i < 4 ? 100 + i * 50 : 300, heapMiB: 200 }));
    expect(analyze(samples, 4)).toMatchObject({ used: 8, enough: true, growing: [] });
    expect(analyze(samples.slice(0, 7), 4)).toMatchObject({ used: 3, enough: false, growing: [] });
    const leak = run(14, (i) => i).map((i) => ({ textures: 300, listeners: 400 + i * 12 }));
    expect(analyze(leak, 4).growing).toEqual(['listeners']);
  });
});
