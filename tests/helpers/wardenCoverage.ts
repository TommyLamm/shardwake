// 外觀與受擊範圍的比對（M7-14）。
//
// 覆蓋：在受擊體表面取樣（藏在別的受擊體裡面的、朝下貼地的不算），從 8 個水平方向與 4 個俯視 35° 的方向看過去——
//   子彈沿這個方向打到這一點時，準線 0.08 m 內有沒有看得見的部件。布不算（低、中畫質沒有布）。
// 超出：立體部件離最近的受擊體超過 0.15 m 的地方。布、精英冠冕與標成 fine 的細飾件不算，但細飾件必須真的細（最薄的方向 ≤ 0.16 m）。
import type { EnemyDef, HitboxDef, VisualPart } from '@/ai/EnemyDef';
import { inLevel, partTriangles, type WardenLevel } from '@/ai/warden/WardenMesh';

export interface Coverage {
  /** 被外觀覆蓋的比例（全部方向的平均與最差的一個方向）。 */
  covered: number;
  worst: number;
  perHitbox: Record<string, number>;
  /** 超出 0.15 m 的部件：說明與最遠距離（m）。 */
  outside: { part: string; distance: number }[];
  /** 標成 fine 卻不細的部件。 */
  thick: { part: string; size: number }[];
}

export const TOLERANCE = 0.08;
export const OVERHANG = 0.15;
export const FINE_MAX = 0.16;

const name = (d: EnemyDef, p: VisualPart): string => `#${d.visual.parts.indexOf(p)} ${p.shape}/${p.material}/${p.anim ?? 'none'}`;

function distanceTo(h: Readonly<HitboxDef>, x: number, y: number, z: number): number {
  const [dx, dy, dz] = [x - h.offset[0], y - h.offset[1], z - h.offset[2]];
  if (h.shape === 'ball') return Math.hypot(dx, dy, dz) - h.size[0];
  if (h.shape === 'capsule') return Math.hypot(dx, Math.max(0, Math.abs(dy) - h.size[1]), dz) - h.size[0];
  const q = [Math.abs(dx) - h.size[0], Math.abs(dy) - h.size[1], Math.abs(dz) - h.size[2]];
  return Math.hypot(Math.max(0, q[0]!), Math.max(0, q[1]!), Math.max(0, q[2]!)) + Math.min(0, Math.max(...q));
}

/** 受擊體表面的取樣點與法線。 */
function samples(h: Readonly<HitboxDef>): number[][] {
  const out: number[][] = [];
  const step = 0.06;
  if (h.shape === 'box') {
    for (let k = 0; k < 3; k++) for (const s of [-1, 1]) {
      const [u, v] = [(k + 1) % 3, (k + 2) % 3];
      const [nu, nv] = [Math.max(2, Math.ceil((h.size[u]! * 2) / step)), Math.max(2, Math.ceil((h.size[v]! * 2) / step))];
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        const p = [0, 0, 0];
        const n = [0, 0, 0];
        p[k] = h.offset[k]! + s * h.size[k]!;
        p[u] = h.offset[u]! + ((i + 0.5) / nu - 0.5) * 2 * h.size[u]!;
        p[v] = h.offset[v]! + ((j + 0.5) / nv - 0.5) * 2 * h.size[v]!;
        n[k] = s;
        out.push([...p, ...n]);
      }
    }
    return out;
  }
  const r = h.size[0];
  const half = h.shape === 'capsule' ? h.size[1] : 0;
  const n = Math.max(60, Math.ceil((4 * Math.PI * r * r) / (step * step)));
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n;
    const a = i * 2.399963;
    const q = Math.sqrt(1 - y * y);
    const d = [Math.cos(a) * q, y, Math.sin(a) * q];
    out.push([h.offset[0] + d[0]! * r, h.offset[1] + d[1]! * r + Math.sign(y) * half, h.offset[2] + d[2]! * r, ...d]);
  }
  for (let y = -half + step / 2; y < half; y += step) for (let a = 0; a < Math.PI * 2; a += step / r) out.push([h.offset[0] + Math.cos(a) * r, h.offset[1] + y, h.offset[2] + Math.sin(a) * r, Math.cos(a), 0, Math.sin(a)]);
  return out;
}

/** 2D 點到三角形的距離平方（在裡面 = 0）。 */
function triDistance2(px: number, py: number, t: Float64Array, o: number): number {
  let best = Infinity;
  let pos = false;
  let neg = false;
  for (let k = 0; k < 3; k++) {
    const ax = t[o + k * 2]!;
    const ay = t[o + k * 2 + 1]!;
    const bx = t[o + ((k + 1) % 3) * 2]!;
    const by = t[o + ((k + 1) % 3) * 2 + 1]!;
    const [ex, ey, wx, wy] = [bx - ax, by - ay, px - ax, py - ay];
    const c = ex * wy - ey * wx;
    if (c > 0) pos = true;
    else if (c < 0) neg = true;
    const l = ex * ex + ey * ey;
    const u = l > 0 ? Math.min(1, Math.max(0, (wx * ex + wy * ey) / l)) : 0;
    best = Math.min(best, (wx - ex * u) ** 2 + (wy - ey * u) ** 2);
  }
  return pos && neg ? best : 0;
}

export function wardenCoverage(def: EnemyDef, level: WardenLevel = 1): Coverage {
  const solid: number[] = [];
  const outside: Coverage['outside'] = [];
  const thick: Coverage['thick'] = [];
  def.visual.parts.forEach((p, i) => {
    if (p.material === 'shield' || p.material === 'cloth' || p.crown || !inLevel(p, level)) return;
    const q = partTriangles(p, level, i + 1).p;
    for (const v of q) solid.push(v);
    if (p.fine) {
      if (p.shape === 'loft') {
        // 彎的東西看截面，不看外框。
        const t = 2 * Math.max(...p.sections!.map((s) => Math.min(s[3], s[4])));
        if (t > FINE_MAX) thick.push({ part: name(def, p), size: +t.toFixed(3) });
        return;
      }
      const flat = partTriangles({ ...p, rot: [0, 0, 0], offset: [0, 0, 0] }, level, i + 1).p;
      const d = [0, 1, 2].map((k) => {
        let [lo, hi] = [Infinity, -Infinity];
        for (let j = k; j < flat.length; j += 3) {
          lo = Math.min(lo, flat[j]!);
          hi = Math.max(hi, flat[j]!);
        }
        return hi - lo;
      });
      if (Math.min(...d) > FINE_MAX) thick.push({ part: name(def, p), size: +Math.min(...d).toFixed(3) });
      return;
    }
    let far = 0;
    const at = (x: number, y: number, z: number): void => void (far = Math.max(far, Math.min(...def.hitboxes.map((h) => distanceTo(h, x, y, z)))));
    for (let j = 0; j < q.length; j += 3) at(q[j]!, q[j + 1]!, q[j + 2]!);
    for (let j = 0; j < q.length; j += 9) at((q[j]! + q[j + 3]! + q[j + 6]!) / 3, (q[j + 1]! + q[j + 4]! + q[j + 7]!) / 3, (q[j + 2]! + q[j + 5]! + q[j + 8]!) / 3);
    if (far > OVERHANG) outside.push({ part: name(def, p), distance: +far.toFixed(3) });
  });
  const dirs: number[][] = [];
  for (let i = 0; i < 8; i++) dirs.push([Math.cos((i * Math.PI) / 4), 0, Math.sin((i * Math.PI) / 4)]);
  const down = (35 * Math.PI) / 180;
  for (let i = 0; i < 4; i++) dirs.push([Math.cos((i * Math.PI) / 2) * Math.cos(down), -Math.sin(down), Math.sin((i * Math.PI) / 2) * Math.cos(down)]);
  const pts = def.hitboxes.map((h) => samples(h).filter((s) => def.hitboxes.every((o) => o === h || distanceTo(o, s[0]!, s[1]!, s[2]!) > -1e-3) && !(def.locomotion === 'ground' && (s[4]! < -0.6 || s[1]! < 0.02))));
  const hit = def.hitboxes.map(() => [0, 0]);
  let worst = 1;
  for (const d of dirs) {
    // 垂直於視線的平面座標。
    const u = [-d[2]!, 0, d[0]!].map((x) => x / Math.hypot(d[0]!, d[2]!));
    const v = [u[1]! * d[2]! - u[2]! * d[1]!, u[2]! * d[0]! - u[0]! * d[2]!, u[0]! * d[1]! - u[1]! * d[0]!];
    const flat = new Float64Array((solid.length / 3) * 2);
    for (let i = 0, j = 0; i < solid.length; i += 3, j += 2) {
      flat[j] = solid[i]! * u[0]! + solid[i + 1]! * u[1]! + solid[i + 2]! * u[2]!;
      flat[j + 1] = solid[i]! * v[0]! + solid[i + 1]! * v[1]! + solid[i + 2]! * v[2]!;
    }
    let [n, ok] = [0, 0];
    pts.forEach((list, hi) => {
      for (const s of list) {
        if (s[3]! * d[0]! + s[4]! * d[1]! + s[5]! * d[2]! > -0.2) continue;
        const x = s[0]! * u[0]! + s[1]! * u[1]! + s[2]! * u[2]!;
        const y = s[0]! * v[0]! + s[1]! * v[1]! + s[2]! * v[2]!;
        let c = false;
        for (let o = 0; o < flat.length && !c; o += 6) c = triDistance2(x, y, flat, o) <= TOLERANCE * TOLERANCE;
        n++;
        hit[hi]![1]!++;
        if (c) {
          ok++;
          hit[hi]![0]!++;
        }
      }
    });
    if (n > 0) worst = Math.min(worst, ok / n);
  }
  const sum = hit.reduce((a, [c, n]) => [a[0]! + c!, a[1]! + n!], [0, 0]);
  return {
    covered: sum[0]! / Math.max(1, sum[1]!),
    worst,
    perHitbox: Object.fromEntries(def.hitboxes.map((h, i) => [h.id, +(hit[i]![0]! / Math.max(1, hit[i]![1]!)).toFixed(3)])),
    outside: outside.sort((a, b) => b.distance - a.distance),
    thick,
  };
}
