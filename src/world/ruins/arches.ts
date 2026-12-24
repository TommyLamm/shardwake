// 拱（M7-04）：半圓拱、尖拱、三心拱；完整、斷一側、只剩拱腳。跨度 3–24 m，拱石一顆一顆砌。
// 三層：石造拱與拱腳（神殿層）、斷口旁的鋼夾板與撐桿（晶格層）、拱頂石的黃銅箍（修補層）。拱在 xy 平面，開口朝 ±z。
import { fracture, fractureCap, brokenRing } from '@/world/ruins/fracture';
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import { add, block, boxOf, clamp, loft, mad, mul, norm, plainBox, frameAlong, sub, type RuinMesh, type V3 } from '@/world/ruins/mesh';
import { IMPOST_PROFILE, bandPanel, bandStrip, rebar, rectMoulding, rectRing } from '@/world/ruins/profiles';

// type 而非 interface：要能當成一般的參數表（索引簽章）。
export type ArchParams = {
  type: string;
  state: string;
  /** 淨跨度、拱腳（垂直部分）高度、拱圈厚度、進深（m）。 */
  span: number;
  leg: number;
  thick: number;
  depth: number;
  stones: number;
  /** 斷掉的弧（度，從右側殘段往上算）。 */
  gap: number;
  /** 拱圈正面的晶紋帶。 */
  band: boolean;
};

const RISE_POINTED = 0.86;

/** 拱的內弧：s = −1（左拱腳）…0（拱頂）…1（右拱腳），out = 離內弧多遠。回傳位置（y 從拱腳算起）。 */
export function archPoint(type: string, span: number, s: number, out: number): readonly [number, number] {
  const a = span / 2;
  const side = s < 0 ? -1 : 1;
  const k = 1 - Math.min(1, Math.abs(s));
  if (type === 'basket') {
    // 三心拱：以橢圓近似（高為半徑的 0.62），角度依弧長分配。
    const b = a * 0.62;
    const phi = basketAngle(k);
    const x = a * Math.cos(phi);
    const y = b * Math.sin(phi);
    const n = Math.hypot(x / (a * a), y / (b * b));
    return [side * (x + (x / (a * a) / n) * out), y + (y / (b * b) / n) * out];
  }
  // 半圓：圓心在中間；尖拱：圓心往對側移，兩段弧在中線相交（外弧也在中線收齊）。
  const c = type === 'pointed' ? a * RISE_POINTED : 0;
  const rho = a + c + out;
  const top = Math.acos(clamp(c / rho, -1, 1));
  const t = k * top;
  return [side * (rho * Math.cos(t) - c), rho * Math.sin(t)];
}

/** 橢圓弧長 → 角度的近似（高寬比固定 0.62，用二次修正就夠平均）。 */
function basketAngle(k: number): number {
  const t = k * (Math.PI / 2);
  return t + 0.16 * Math.sin(2 * t);
}

/** 拱頂內緣高度（從拱腳算起）。 */
export function archRise(type: string, span: number): number {
  return archPoint(type, span, 0, 0)[1];
}

function buildArch(m: RuinMesh, p: ArchParams, c: RuinContext): void {
  const { rng } = c;
  const { span, thick: t, depth: d, type } = p;
  const n = Math.max(5, Math.round(p.stones) | (type === 'pointed' ? 0 : 1)) + (type === 'pointed' && Math.round(p.stones) % 2 ? 1 : 0);
  const leg = p.leg;
  const bevel = clamp(t * 0.07, 0.03, 0.12);
  const at = (s: number, out: number, z: number): V3 => {
    const [x, y] = archPoint(type, span, s, out);
    return [x, leg + y, z];
  };
  // 拱腳：柱礎、柱身、線腳。
  const hw = t * 0.62;
  const hd = d / 2 + 0.06;
  const cap = clamp(t * 0.55, 0.35, 1.1);
  for (const side of [-1, 1]) {
    const cx = side * (span / 2 + t * 0.5);
    if (leg > 0.8) {
      const base = Math.min(leg * 0.18, t * 0.7);
      const f = { o: [cx, 0, 0] as V3, x: [1, 0, 0] as V3, y: [0, 1, 0] as V3, z: [0, 0, 1] as V3 };
      boxOf(m, 'stone', [cx - hw - 0.12, 0, -hd - 0.12], [cx + hw + 0.12, base, hd + 0.12], { bevel, skip: ['-y'] });
      loft(m, 'stone', [rectRing(hw, hd, bevel, base, f), rectRing(hw, hd, bevel, leg - cap, f)], { capA: false, capB: false, crease: 50 });
      rectMoulding(m, 'stone', hw, hd, IMPOST_PROFILE.map(([g, y]) => [g * cap * 0.8, leg - cap + y * cap]), { frame: f, capA: false, chamfer: bevel });
      m.solid([cx - hw, 0, -hd], [cx + hw, leg, hd]);
      // 柱身正反面的晶紋帶。
      const bh = clamp(hw * 0.9, 0.4, 1.2);
      if (p.band) for (const z of [-1, 1]) bandPanel(m, { o: [cx, leg - cap - bh * 0.8, z * (hd + 0.015)], x: [z, 0, 0], y: [0, 1, 0], z: [0, 0, z] }, Math.floor((hw * 1.8) / bh) * bh || bh, bh, (side + 3 + c.seed) % 6);
    }
  }
  // 缺口的範圍（s 座標）。
  const right = p.state === 'stub' ? 0.72 : 0.8;
  const cutHi = right;
  const total = type === 'pointed' ? Math.acos(RISE_POINTED / (1 + RISE_POINTED)) * (180 / Math.PI) : 90;
  const cutLo = p.state === 'stub' ? -0.62 : p.state === 'broken' ? Math.max(-0.7, right - p.gap / total) : 2;
  const kept: number[] = [];
  for (let i = 0; i < n; i++) {
    const s0 = -1 + (2 * i) / n;
    const s1 = s0 + 2 / n;
    const mid = (s0 + s1) / 2;
    if (mid > cutLo && mid < cutHi) continue;
    kept.push(i);
    const key = i === (n - 1) / 2;
    // 拱石交錯凸出；拱頂石更大。
    const top = t * (key ? 1.32 : i % 2 === 0 ? 1.06 : 0.98);
    const zz = d / 2 + (key ? 0.12 : i % 2 === 0 ? 0.03 : 0);
    const low = key ? -t * 0.12 : 0;
    const hs = 1 / n;
    block(m, 'stone', [hs * span * 0.8, (top - low) / 2, zz], (x, y, z) => at(mid + (x / (hs * span * 0.8)) * hs * 0.995, low + (top - low) / 2 + y, z), { bevel, skip: key ? [] : ['-x', '+x'], jitter: key ? 0 : bevel * 0.35, rng });
  }
  if (span + t > 6) {
    const e = at(0, t, 0)[1];
    if (p.state === 'whole') m.solid([-span * 0.3, e - t, -d / 2], [span * 0.3, e, d / 2]);
  }
  // 正反面的晶紋帶：貼在拱圈中央，跟著弧。
  const bw = clamp(t * 0.5, 0.4, 1.2);
  const strip = (i0: number, i1: number, row: number): void => {
    const steps = Math.max(2, Math.round((i1 - i0) * 1.25));
    for (const z of [1, -1]) {
      const lower: V3[] = [];
      const upper: V3[] = [];
      for (let k = 0; k <= steps; k++) {
        const q = k / steps;
        const s = -1 + (2 * (i0 + (i1 - i0) * (z > 0 ? q : 1 - q))) / n;
        lower.push(at(s, t * 0.5 - bw / 2, z * (d / 2 + 0.05)));
        upper.push(at(s, t * 0.5 + bw / 2, z * (d / 2 + 0.05)));
      }
      bandStrip(m, lower, upper, bw, row);
    }
  };
  if (p.band) {
    let from = 0;
    while (from < kept.length) {
      let to = from;
      while (to + 1 < kept.length && kept[to + 1] === kept[to]! + 1) to++;
      const [i0, i1] = [kept[from]!, kept[to]! + 1];
      const mid = Math.floor(n / 2);
      if (n % 2 && i0 <= mid && i1 > mid) {
        if (mid - i0 > 0) strip(i0, mid, 1 + (c.seed % 5));
        if (i1 - mid - 1 > 0) strip(mid + 1, i1, 2 + (c.seed % 3));
      } else strip(i0, i1, 3);
      from = to + 1;
    }
  }
  // 斷口：接在最後一顆拱石後面的殘塊。
  const ringAt = (s: number): V3[] => {
    const r: V3[] = [];
    const ys = [0, 0.33, 0.67, 1];
    for (const y of ys) r.push(at(s, y * t, -d / 2));
    r.push(at(s, t, -d / 6), at(s, t, d / 6));
    for (const y of [...ys].reverse()) r.push(at(s, y * t, d / 2));
    r.push(at(s, 0, d / 6), at(s, 0, -d / 6));
    return r;
  };
  const ends: { s: number; dir: 1 | -1 }[] = [];
  for (let k = 0; k + 1 < kept.length; k++) if (kept[k + 1] !== kept[k]! + 1) ends.push({ s: -1 + (2 * (kept[k]! + 1)) / n, dir: 1 }, { s: -1 + (2 * kept[k + 1]!) / n, dir: -1 });
  ends.forEach((e, k) => {
    const len = clamp((0.9 * t) / (span * 0.5 + t), 0.03, 0.12);
    const a = ringAt(e.s);
    const b = ringAt(e.s + e.dir * len);
    const axis = norm(sub(mul(b.reduce((q, v) => add(q, v), [0, 0, 0] as V3), 1 / b.length), mul(a.reduce((q, v) => add(q, v), [0, 0, 0] as V3), 1 / a.length)));
    const f = fracture(b, c.seed + 31 * (k + 1), t * 0.42, clamp(t, 0.6, 1.5));
    loft(m, 'stone', [a, brokenRing(b, axis, f)], { capA: false, capB: false, crease: 30 });
    fractureCap(m, b, axis, f);
    // 晶格層：夾在斷口兩側的鋼板與露出的鋼筋。
    if (p.state === 'broken' || k === 0) {
      const s0 = e.s - e.dir * (1.6 / n);
      const s1 = e.s + e.dir * len * 0.4;
      for (const z of [-1, 1]) block(m, 'plate', [1, t * 0.2, 0.05], (x, y, zz) => at(s0 + ((x + 1) / 2) * (s1 - s0), t * 0.5 + y, z * (d / 2 + 0.11) + zz), { bevel: 0 });
      const o = at(e.s + e.dir * len * 0.3, t * 0.55, 0);
      for (let i = 0; i < 2; i++) rebar(m, mad(o, [0, 0, 1], (i - 0.4) * d * 0.4), mad(axis, [0, 1, 0], rng.range(-0.1, 0.3)), t * rng.range(0.7, 1.3), 0.035 + t * 0.012, [rng.range(-0.4, 0.4), rng.range(-1, 0.2), rng.range(-0.5, 0.5)]);
    }
  });
  if (p.state === 'broken' && leg > 2) {
    // 撐住懸空那一段的斜桿：從拱腳到斷口前。
    const e = ends[0]!;
    const hold = at(e.s - 1.2 / n, 0, 0);
    const foot: V3 = [-span / 2 - 0.02, leg * 0.72, 0];
    for (const z of [-0.3, 0.3]) {
      const f = frameAlong(add(foot, [0, 0, z * d]), add(hold, [0, 0, z * d]), [0, 0, 1]);
      const L = Math.hypot(...sub(hold, foot));
      plainBox(m, 'steel', [-0.05 - t * 0.04, 0, -0.05 - t * 0.04], [0.05 + t * 0.04, L, 0.05 + t * 0.04], f, ['-y', '+y']);
    }
  }
  // 修補層：拱頂石的黃銅箍；橫拉的繫桿。
  if (kept.includes((n - 1) / 2)) {
    const hs = 1.15 / n;
    for (const out of [0.16, 0.98]) block(m, 'brass', [1, 0.05 + t * 0.03, d / 2 + 0.17], (x, y, z) => at(x * hs, t * out + y, z), { bevel: 0, skip: [] });
  }
  if (p.state === 'whole') {
    const y = leg + 0.12;
    plainBox(m, 'steel', [-span / 2, y, -0.05], [span / 2, y + 0.1, 0.05], undefined, ['-x', '+x']);
    boxOf(m, 'brass', [-0.22, y - 0.08, -0.13], [0.22, y + 0.18, 0.13], { bevel: 0.03 });
  }
}

export const ARCHES = [
  defineRuin<ArchParams>({
    kind: 'arch',
    label: '拱',
    group: 'arch',
    limit: () => 900,
    defaults: { type: 'round', state: 'whole', span: 8, leg: 5, thick: 1.1, depth: 1.4, stones: 9, gap: 55, band: true },
    options: { type: ['round', 'pointed', 'basket'], state: ['whole', 'broken', 'stub'] },
    ranges: { span: [3, 24, 0.5], leg: [0, 16, 0.5], thick: [0.5, 3, 0.1], depth: [0.6, 4, 0.1], stones: [7, 15, 2], gap: [20, 110, 5] },
    variants: [
      { label: '半圓拱', params: {} },
      { label: '半圓拱・斷一側', params: { state: 'broken' } },
      { label: '尖拱', params: { type: 'pointed', stones: 10 } },
      { label: '尖拱・斷一側', params: { type: 'pointed', state: 'broken', stones: 10, gap: 40 } },
      { label: '三心拱', params: { type: 'basket', span: 10, leg: 4 } },
      { label: '只剩拱腳', params: { state: 'stub' } },
      { label: '大門（14 m）', params: { span: 14, leg: 8, thick: 1.9, depth: 2.6, stones: 11 } },
    ],
    bounds: (p) => {
      const w = p.span / 2 + p.thick * 1.7 + 0.5;
      const z = p.depth / 2 + p.thick * 0.6 + 0.4;
      return { min: [-w, -0.05, -z], max: [w, p.leg + archRise(p.type, p.span) + p.thick * 1.6 + 1.2, z] };
    },
    // 光從缺口與拱洞斜射下來。
    gaps: (p) => {
      if (p.state === 'whole') return [{ pos: [0, p.leg + archRise(p.type, p.span) * 0.6, 0], size: [p.span * 0.7, Math.max(1, p.depth)], length: clamp(p.leg * 1.6 + 4, 6, 40), strength: 0.6 }];
      const s = p.state === 'stub' ? 0 : 0.35;
      const [x, y] = archPoint(p.type, p.span, s, p.thick);
      return [{ pos: [x, p.leg + y, 0], size: [p.span * 0.35, Math.max(1.5, p.depth * 1.5)], length: clamp((p.leg + y) * 1.4, 6, 40), strength: 0.8 }];
    },
    build: buildArch,
  }),
];
