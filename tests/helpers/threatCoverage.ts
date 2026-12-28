// 預警的形狀和判定逐點比對（M7-19）：每一種攻擊取 2,000 個站立點，問兩邊同一個問題——
//   hit   站在這裡會不會被打到（呼叫遊戲真正的判定函式）
//   shown 畫面有沒有把這裡畫成危險（和著色器同一個算法）
// missing = 會被打到卻沒畫（不允許）；extra = 畫了但打不到（只能是抗鋸齒等級的差距）。
export interface Point {
  x: number;
  z: number;
}
export interface Coverage {
  id: string;
  points: number;
  hits: number;
  missing: number;
  extra: number;
}
export const COVERAGE_POINTS = 2000;
export const COVERAGE_LIMIT = 0.01;

/** 取樣點：低差異數列鋪滿以 (cx, cz) 為中心、半寬 hx × hz 的長方形。 */
export function samples(cx: number, cz: number, hx: number, hz: number, n = COVERAGE_POINTS): Point[] {
  const out: Point[] = [];
  for (let i = 1; i <= n; i++) out.push({ x: cx + (((i * 0.7548776662466927) % 1) * 2 - 1) * hx, z: cz + (((i * 0.5698402909980532) % 1) * 2 - 1) * hz });
  return out;
}

export function checkThreatCoverage(id: string, points: readonly Point[], hit: (x: number, z: number) => boolean, shown: (x: number, z: number) => boolean): Coverage {
  const r: Coverage = { id, points: points.length, hits: 0, missing: 0, extra: 0 };
  for (const p of points) {
    const h = hit(p.x, p.z);
    const s = shown(p.x, p.z);
    if (h) r.hits++;
    if (h && !s) r.missing++;
    if (s && !h) r.extra++;
  }
  return r;
}
