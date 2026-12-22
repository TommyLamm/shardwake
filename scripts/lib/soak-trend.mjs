// 長時間遊玩測試的趨勢判斷（M5-08，scripts/soak.mjs 使用；純函式，由 tests/soak-trend.test.ts 測試）。
//
// 只比較「同一種場景狀態」的樣本（每次任務結束回到錨點站、整理好背包、觸發 GC 之後）。任務輪流到四個生態區，所以前面的樣本
// 還在暖機（第一次載入每個生態區會建立快取），從 warmup 之後才算。資源的正常情況是「在固定的幾個值之間來回」；洩漏是「越來越多」。
//
// 判定持續成長要同時成立：
//   1. 最後三分之一的中位數比最前三分之一多出容許量（絕對值與比例取大者）；
//   2. 整段的先後順序有明顯的上升（Kendall τ ≥ 0.5：隨便取兩個樣本，後面比前面大的比例明顯較多）；
//   3. 後半段仍在上升（後半的中位數 > 前半，且最後三分之一的斜率為正）：到頂之後不再增加的快取不算。

export function median(values) {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Theil–Sen 斜率（每個樣本的變化量；對離群值不敏感）。 */
export function slope(values) {
  const out = [];
  for (let i = 0; i < values.length; i++) for (let j = i + 1; j < values.length; j++) out.push((values[j] - values[i]) / (j - i));
  return median(out);
}

/** Kendall τ（−1..1；相同的值算 0）。 */
export function kendall(values) {
  let s = 0;
  let n = 0;
  for (let i = 0; i < values.length; i++)
    for (let j = i + 1; j < values.length; j++) {
      s += Math.sign(values[j] - values[i]);
      n++;
    }
  return n > 0 ? s / n : 0;
}

/** 樣本太少時不判定（至少每三分之一各 2 個）。 */
export const MIN_SAMPLES = 6;

/** 一個指標的趨勢。limit：{ abs, rel } 容許的成長。 */
export function trend(values, limit) {
  const n = values.length;
  const third = Math.max(1, Math.floor(n / 3));
  const first = median(values.slice(0, third));
  const last = median(values.slice(n - third));
  const growth = last - first;
  const allowed = Math.max(limit.abs, Math.abs(first) * limit.rel);
  const tau = kendall(values);
  const late = slope(values.slice(Math.floor(n / 2)));
  const enough = n >= MIN_SAMPLES;
  return { n, first, last, growth, allowed, tau, slope: slope(values), lateSlope: late, enough, growing: enough && growth > allowed && tau >= 0.5 && late > 0 };
}

/** 各指標的容許成長量：數量類的資源不應該隨任務次數增加；堆積有 GC 的雜訊。 */
export const LIMITS = {
  heapMiB: { abs: 6, rel: 0.05 },
  geometries: { abs: 4, rel: 0.02 },
  textures: { abs: 2, rel: 0.02 },
  programs: { abs: 0, rel: 0 },
  materials: { abs: 2, rel: 0.02 },
  textureMiB: { abs: 1, rel: 0.02 },
  colliders: { abs: 2, rel: 0.01 },
  bodies: { abs: 2, rel: 0.01 },
  sceneObjects: { abs: 8, rel: 0.02 },
  // #debug 的調參面板有十多萬個節點、五萬多個監聽，用比例會蓋掉真正的洩漏：只用絕對值。
  domNodes: { abs: 200, rel: 0 },
  listeners: { abs: 30, rel: 0 },
  audioNodes: { abs: 12, rel: 0.05 },
  audioLoops: { abs: 2, rel: 0 },
  saveKiB: { abs: 6, rel: 0.1 },
};

/** 全部指標；samples 是 [{ 指標: 數值 }]，warmup 個樣本不算。 */
export function analyze(samples, warmup, limits = LIMITS) {
  const used = samples.slice(warmup);
  const report = {};
  for (const [key, limit] of Object.entries(limits)) {
    const values = used.map((s) => s[key]).filter((v) => typeof v === 'number' && Number.isFinite(v));
    if (values.length > 0) report[key] = trend(values, limit);
  }
  return { used: used.length, enough: used.length >= MIN_SAMPLES, report, growing: Object.keys(report).filter((k) => report[k].growing) };
}
