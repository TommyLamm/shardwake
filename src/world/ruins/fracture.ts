// 斷口（M7-04）：所有構件的破損都用同一支函式——先沿輪廓切出不規則折線，再往內缺 0.1–0.6 m，斷面露出較淺的石色（core 槽）。
import { Rng } from '@/core/Rng';
import { centroid, clamp, len, mad, mix, norm, sub, type RuinMesh, type V3 } from '@/world/ruins/mesh';

export interface Fracture {
  /** 輪廓上每一點沿軸向的位移（m；≤ 0 = 往內缺）。 */
  edge: number[];
  /** 往中心的幾圈：t = 往中心靠攏的比例、d = 每一點的位移（m）。 */
  rings: { t: number; d: number[] }[];
  /** 中心點的位移（m）。 */
  center: number;
}

/**
 * 斷口的折線與內圈。profile = 截面輪廓（繞一圈的點）；depth = 最深缺多少（m，夾在 0.1–0.6 × scale）。
 * 折線沿弧長取樣，所以點數多寡不影響破碎的粗細。
 */
export function fracture(profile: readonly V3[], seed: number, depth = 0.35, scale = 1, inner = 1): Fracture {
  const rng = new Rng(seed ^ 0x5f3a);
  const n = profile.length;
  const amp = clamp(depth, 0.1, 0.6) * scale;
  let total = 0;
  const at: number[] = [];
  for (let i = 0; i < n; i++) {
    at.push(total);
    total += len(sub(profile[(i + 1) % n]!, profile[i]!));
  }
  // 不規則的折線：3–7 個轉折，高低交錯。
  const kinks = clamp(Math.round(total / (1.1 * scale)), 3, 9);
  const xs: number[] = [];
  const ys: number[] = [];
  for (let k = 0; k < kinks; k++) {
    xs.push(((k + rng.range(0.15, 0.85)) / kinks) * total);
    ys.push(k % 2 === 0 ? rng.range(-0.25, 0) : rng.range(-1, -0.45));
  }
  const line = (s: number): number => {
    for (let k = 0; k < kinks; k++) {
      const x0 = xs[k]!;
      const x1 = k + 1 < kinks ? xs[k + 1]! : xs[0]! + total;
      const q = s < x0 && k === 0 ? s + total : s;
      const lo = k === 0 && s < x0 ? xs[kinks - 1]! : x0;
      const hi = k === 0 && s < x0 ? xs[0]! + total : x1;
      if (q >= lo && q <= hi) {
        const a = k === 0 && s < x0 ? ys[kinks - 1]! : ys[k]!;
        const b = k === 0 && s < x0 ? ys[0]! : ys[(k + 1) % kinks]!;
        return a + ((b - a) * (q - lo)) / Math.max(1e-6, hi - lo);
      }
    }
    return ys[0]!;
  };
  const edge = at.map((s) => (line(s) + rng.range(-0.08, 0.08)) * amp);
  const rings: Fracture['rings'] = [];
  for (let k = 1; k <= inner; k++) {
    const t = k / (inner + 1);
    rings.push({ t: t * rng.range(0.85, 1.1), d: edge.map((e) => e * (1 - t) - amp * (0.15 + 0.5 * rng.float()) * t + rng.range(-0.12, 0.12) * amp) });
  }
  return { edge, rings, center: -amp * rng.range(0.2, 0.7) };
}

/** 把截面依斷口移動（沿 axis）。 */
export function brokenRing(ring: readonly V3[], axis: V3, f: Fracture): V3[] {
  return ring.map((p, i) => mad(p, axis, f.edge[i]!));
}

/** 斷面（core 槽）：從 brokenRing 的邊往中心收。ring = 還沒移動的截面。 */
export function fractureCap(m: RuinMesh, ring: readonly V3[], axis: V3, f: Fracture): void {
  const c = centroid(ring);
  const loops: V3[][] = [brokenRing(ring, axis, f)];
  for (const r of f.rings) loops.push(ring.map((p, i) => mad(mix(p, c, Math.min(0.9, r.t)), axis, r.d[i]!)));
  const tip = mad(c, axis, f.center);
  const n = ring.length;
  // 面朝 axis：由輪廓的繞向決定要不要反過來。
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = sub(ring[i]!, c);
    const b = sub(ring[(i + 1) % n]!, c);
    area += (a[1] * b[2] - a[2] * b[1]) * axis[0] + (a[2] * b[0] - a[0] * b[2]) * axis[1] + (a[0] * b[1] - a[1] * b[0]) * axis[2];
  }
  const flip = area < 0;
  m.group('core', () => {
    for (let k = 0; k + 1 < loops.length; k++) {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const [a, b, d, e] = [loops[k]![i]!, loops[k]![j]!, loops[k + 1]![j]!, loops[k + 1]![i]!];
        const ed = k === 0 ? ([0, 0, 10, 10] as const) : ([10, 10, 10, 10] as const);
        if (flip) m.quad(b, a, e, d, { edge: [ed[1], ed[0], ed[3], ed[2]] });
        else m.quad(a, b, d, e, { edge: ed });
      }
    }
    const last = loops[loops.length - 1]!;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (flip) m.tri(tip, last[j]!, last[i]!);
      else m.tri(tip, last[i]!, last[j]!);
    }
  }, { crease: 24, solid: false });
}

/** 截面的軸向（由第一個截面指向最後一個）。 */
export function axisOf(a: readonly V3[], b: readonly V3[]): V3 {
  return norm(sub(centroid(b), centroid(a)));
}
