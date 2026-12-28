// Boss 競技場專用的構件（M7-15）。擺放在 src/boss/visuals/ArenaDress.ts；每一區用自己的石材（themes.ts），形狀共用。
//   arenaFloor 方形場地的大型星圖：半徑 10 與 17 m 的晶紋環就是電弧分區的標線，四個角落是超出圓外的軌道
//   arenaPylon 跑牆柱的外衣：柱腳、柱頂線腳，兩個大面刻滿航跡（凸出 ≤ 0.03 m，跑牆的面保持平整）
//   arenaArm   從牆角伸出來、用手掌托住高台的石臂（掌心貼著平台底）
//   arenaIce   同一個位置，換成從深坑凍上來、在平台底下撐開的冰柱（M7-16，霜脈）
//   arenaChain 同一個位置，換成從牆角吊住平台的鎖鏈與鐵架（M7-16，鑄核巨像）
// arenaFloor 的 ice 與 arenaPylon 的 casket 是霜脈的版本：星圖封在冰下、跑牆柱是直立的石棺。
// arenaFloor 的 iron 與 arenaPylon 的 anvil 是鑄核巨像的版本：和澆道對齊的鑄鐵地面、跑牆柱是立起來的鐵砧。
import { chainLinks } from '@/world/ruins/altar';
import { arm, type Detail } from '@/world/ruins/figure';
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import { RAD, TAU, boxOf, circle, clamp, frame, frameAlong, lathe, lerp, loft, tube, toFrame, type Frame, type RuinMesh, type RuinSlot, type V3 } from '@/world/ruins/mesh';
import { bandPanel, rectMoulding } from '@/world/ruins/profiles';
import { closedEye, entombed, flat } from '@/world/ruins/tomb';
import { arcBand } from '@/world/ruins/temple';

const polar = (r: number, a: number, y: number): V3 => [Math.sin(a) * r, y, Math.cos(a) * r];

/** 地面上的一段環帶。 */
function arcZone(m: RuinMesh, slot: RuinSlot, r0: number, r1: number, y: number, a0 = 0, a1 = TAU, step = 0.1): void {
  const n = Math.max(2, Math.ceil((a1 - a0) / step));
  m.group(slot, () => {
    for (let i = 0; i < n; i++) {
      const [u, v] = [lerp(a0, a1, i / n), lerp(a0, a1, (i + 1) / n)];
      m.quad(polar(r0, u, y), polar(r1, u, y), polar(r1, v, y), polar(r0, v, y));
    }
  }, { solid: false });
}

/** 地面上的一條直線。 */
function floorLine(m: RuinMesh, slot: RuinSlot, a: V3, b: V3, w: number, y: number): void {
  const L = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
  const [nx, nz] = [((b[2] - a[2]) / L) * w, (-(b[0] - a[0]) / L) * w];
  m.group(slot, () => m.quad([a[0] - nx, y, a[2] - nz], [b[0] - nx, y, b[2] - nz], [b[0] + nx, y, b[2] + nz], [a[0] + nx, y, a[2] + nz]), { solid: false });
}

/** 四角星。 */
function star(m: RuinMesh, slot: RuinSlot, o: V3, r: number, y: number, spin: number, points = 4): void {
  m.group(slot, () => {
    for (let i = 0; i < points * 2; i++) {
      const p = (k: number): V3 => {
        const a = spin + (k / (points * 2)) * TAU;
        const q = k % 2 === 0 ? r : r * 0.3;
        return [o[0] + Math.sin(a) * q, y, o[2] + Math.cos(a) * q];
      };
      m.tri([o[0], y, o[2]], p(i), p(i + 1));
    }
  }, { solid: false });
}

export type ArenaFloorParams = { /** 方形場地的半邊長、圓形星圖的半徑。 */ half: number; radius: number; /** 兩條標線的半徑。 */ line1: number; line2: number; /** 畫星座（false = 只有圓環與方位線）。 */ stars: boolean; /** 封在冰下：刻線換成霜，表面有結冰的斑塊與裂紋。 */ ice: boolean; /** 改成鑄鐵地面（buildIronFloor）。 */ iron: boolean };

function buildArenaFloor(m: RuinMesh, p: ArenaFloorParams, c: RuinContext): void {
  if (p.iron) return buildIronFloor(m, p, c);
  const { rng } = c;
  const [R, a, b] = [p.radius, p.line1, p.line2];
  const [Y0, Y1, Y2] = [0.008, 0.016, 0.024];
  if (c.biome === 'domeGarden') floorRoots(m, p, c);
  const line: RuinSlot = p.ice ? 'ice' : 'brass';
  const step = c.detail === 0 ? 0.16 : 0.075;
  const w = 0.55;
  // 深石底：中央圓盤、中圈、外圈；標線兩側留出原本的鋪面，遠遠就看得到分區在哪裡。
  arcZone(m, 'inlay', 3.2, a - w - 0.5, Y0, 0, TAU, step);
  arcZone(m, 'inlay', a + w + 1.5, b - w - 1.5, Y0, 0, TAU, step);
  arcZone(m, 'inlay', b + w + 1.1, R - 1.5, Y0, 0, TAU, step);
  // 兩條標線：晶紋帶，兩側黃銅線。
  for (const [k, r] of [a, b].entries()) {
    arcBand(m, r - w, r + w, 0, TAU, (q, t) => polar(q, -t, Y1), (c.seed + k * 2) % 6, false, false);
    for (const s of [-1, 1]) arcZone(m, line, r + s * (w + 0.09) - 0.07, r + s * (w + 0.09) + 0.07, Y2, 0, TAU, step);
  }
  // 外圈的刻度環。
  arcZone(m, line, R - 0.62, R - 0.5, Y2, 0, TAU, step);
  arcZone(m, line, R - 1.52, R - 1.44, Y2, 0, TAU, step);
  const ticks = c.detail === 0 ? 48 : 144;
  for (let i = 0; i < ticks; i++) {
    const t = (i / ticks) * TAU;
    const big = i % (ticks / 24) === 0;
    floorLine(m, line, polar(R - 1.48, t, 0), polar(R - (big ? 0.56 : 1.1), t, 0), big ? 0.07 : 0.035, Y1);
  }
  // 軌道：幾圈細線，間距不等。
  for (const r of [4.3, 6.1, lerp(a, b, 0.42), lerp(b, R, 0.52)]) arcZone(m, line, r - 0.035, r + 0.035, Y1, 0, TAU, step);
  // 十二條方位線，主方位較寬；中央一顆大星。
  for (let i = 0; i < 12; i++) {
    const t = (i / 12) * TAU;
    const main = i % 3 === 0;
    for (const [r0, r1] of [[3.3, a - w - 0.2], [a + w + 0.2, b - w - 0.2], [b + w + 0.2, R - 1.55]] as const) floorLine(m, line, polar(r0, t, 0), polar(r1, t, 0), main ? 0.1 : 0.04, Y1);
  }
  arcZone(m, line, 3.05, 3.2, Y2, 0, TAU, step);
  star(m, line, [0, 0, 0], 2.9, Y1, 0, 8);
  // 行星：軌道上的圓片。
  for (const [r, t, q] of [[6.1, 0.9, 0.42], [4.3, 3.7, 0.3], [lerp(a, b, 0.42), 2.2, 0.75], [lerp(a, b, 0.42), 5.4, 0.5], [lerp(b, R, 0.52), 1.4, 0.6], [lerp(b, R, 0.52), 4.3, 0.85]] as const) {
    const o = polar(r, t, 0);
    const n = c.detail === 0 ? 8 : 16;
    for (const [slot, r0, r1, y] of [['stone' as RuinSlot, 0, q, Y2], [line, q, q + 0.09, Y2 + 0.004]] as const) m.group(slot, () => {
      for (let i = 0; i < n; i++) {
        const pt = (k: number, i2: number): V3 => [o[0] + Math.sin((i2 / n) * TAU) * k, y, o[2] + Math.cos((i2 / n) * TAU) * k];
        if (r0 === 0) m.tri([o[0], y, o[2]], pt(r1, i), pt(r1, i + 1));
        else m.quad(pt(r0, i), pt(r1, i), pt(r1, i + 1), pt(r0, i + 1));
      }
    }, { solid: false });
  }
  // 星座：每一組幾顆星，用細線相連。
  if (p.stars && c.detail > 0) for (const [r0, r1, groups] of [[a + 2.4, b - 2.2, 7], [b + 2, R - 2, 9]] as const) {
    for (let g = 0; g < groups; g++) {
      let t = ((g + rng.range(0.1, 0.3)) / groups) * TAU;
      let last: V3 | null = null;
      const n = rng.int(4, 6);
      for (let i = 0; i < n; i++) {
        const o = polar(rng.range(r0, r1), t, 0);
        if (last) floorLine(m, line, last, o, 0.022, Y1);
        star(m, line, o, rng.range(0.16, 0.34), Y2, rng.range(0, 1));
        last = o;
        t += (TAU / groups) * rng.range(0.12, 0.2);
      }
    }
  }
  // 四個角落：超出圓外的軌道，切齊方形的邊。
  const h = p.half;
  const corner = (slot: RuinSlot, r0: number, r1: number, y: number): void => {
    const r = r1;
    if (r >= h * Math.SQRT2) return;
    const e = Math.acos(Math.min(1, h / r));
    for (let q = 0; q < 4; q++) arcZone(m, slot, r0, r1, y, q * (TAU / 4) + e, (q + 1) * (TAU / 4) - e, step);
  };
  corner('inlay', R + 1.4, R + 3.4, Y0);
  for (const r of [R + 1.35, R + 3.45, R + 5.2]) corner(line, r - 0.05, r + 0.05, Y1);
  corner('inlay', R + 5.3, R + 7, Y0);
  if (p.ice) iceSheets(m, p, c, Y2 + 0.004);
}

/** 鑄鐵地面：6 m 一塊的鐵板（和澆道對齊），兩個方向的導槽在每條澆道的正中央，交會處是接熔流的淺盆。平常是暗的，不像預警。 */
function buildIronFloor(m: RuinMesh, p: ArenaFloorParams, c: RuinContext): void {
  const { rng } = c;
  const [Y0, Y1, Y2] = [0.008, 0.016, 0.024];
  const S = 6;
  const h = p.half;
  const rect = (slot: RuinSlot, x0: number, z0: number, x1: number, z1: number, y: number): void => {
    const [a, b, e, f] = [clamp(x0, -h, h), clamp(z0, -h, h), clamp(x1, -h, h), clamp(z1, -h, h)];
    if (e - a > 0.02 && f - b > 0.02) m.group(slot, () => m.quad([a, y, b], [a, y, f], [e, y, f], [e, y, b]), { solid: false });
  };
  const n = Math.ceil(h / S);
  // 導槽：兩個方向都有（澆道可能沿任一個方向）；槽邊一道薄鐵。
  for (let k = -n; k < n; k++) {
    const o = (k + 0.5) * S;
    for (const [w, slot, y] of [[0.44, 'inlay', Y0], [0.26, 'slag', Y1]] as const) {
      rect(slot, o - w, -h, o + w, h, y);
      rect(slot, -h, o - w, h, o + w, y);
    }
  }
  for (let i = -n; i < n; i++) for (let j = -n; j < n; j++) {
    const [ox, oz] = [(i + 0.5) * S, (j + 0.5) * S];
    // 四塊鐵板圍著交會的淺盆；中央留給砧紋。
    const mid = Math.hypot(ox, oz) < 5;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const [a, b] = [ox + sx * 1.72, oz + sz * 1.72];
      const core = (((i * 2 + (sx > 0 ? 1 : 0)) + (j * 2 + (sz > 0 ? 1 : 0)) * 3) % 5 + 5) % 5 === 0;
      rect(core ? 'core' : 'inlay', a - 1.12, b - 1.12, a + 1.12, b + 1.12, Y0);
      if (mid || c.detail === 0) continue;
      if (rng.chance(0.16)) {
        // 鑄模留下的刻線：一組平行的短線。
        const flip = rng.chance(0.5);
        for (let q = -1; q <= 1; q++) floorLine(m, 'steel', flip ? [a - 0.75, 0, b + q * 0.42] : [a + q * 0.42, 0, b - 0.75], flip ? [a + 0.75, 0, b + q * 0.42] : [a + q * 0.42, 0, b + 0.75], 0.05, Y1);
      } else rect('brass', a + sx * 0.82 - 0.07, b + sz * 0.82 - 0.07, a + sx * 0.82 + 0.07, b + sz * 0.82 + 0.07, Y1);
    }
    const at = Math.min(h - 0.1, Math.max(Math.abs(ox), Math.abs(oz)) + 0.9) <= Math.max(Math.abs(ox), Math.abs(oz));
    if (mid || at) continue;
    const sides = c.detail === 0 ? 6 : 12;
    const disc = (slot: RuinSlot, r0: number, r1: number, y: number): void => m.group(slot, () => {
      for (let k = 0; k < sides; k++) {
        const P = (r: number, q: number): V3 => [ox + Math.sin((q / sides) * TAU) * r, y, oz + Math.cos((q / sides) * TAU) * r];
        if (r0 === 0) m.tri([ox, y, oz], P(r1, k), P(r1, k + 1));
        else m.quad(P(r0, k), P(r1, k), P(r1, k + 1), P(r0, k + 1));
      }
    }, { solid: false });
    disc('slag', 0, 0.62, Y1 + 0.004);
    if ((i + j) % 2 === 0) disc('brass', 0.62, 0.72, Y2);
  }
  // 板縫：每條澆道的邊界一道細銅線，安全的道在哪裡平常就看得出來。
  for (let k = -n + 1; k < n; k++) {
    rect('brass', k * S - 0.045, -h, k * S + 0.045, h, Y1);
    rect('brass', -h, k * S - 0.045, h, k * S + 0.045, Y1);
  }
  // 中央：砧面，一圈鋸齒圍著四角星。
  const step = c.detail === 0 ? 0.3 : 0.12;
  arcZone(m, 'inlay', 0, 4.4, Y1 + 0.002, 0, TAU, step);
  arcZone(m, 'inlay', 3.6, 4.4, Y2, 0, TAU, step);
  arcZone(m, 'brass', 4.4, 4.52, Y2 + 0.004, 0, TAU, step);
  arcZone(m, 'brass', 3.5, 3.6, Y2 + 0.004, 0, TAU, step);
  const teeth = c.detail === 0 ? 16 : 32;
  m.group('brass', () => {
    for (let k = 0; k < teeth; k++) m.tri(polar(3.68, (k / teeth) * TAU, Y2 + 0.004), polar(4.26, ((k + 0.5) / teeth) * TAU, Y2 + 0.004), polar(3.68, ((k + 1) / teeth) * TAU, Y2 + 0.004));
  }, { solid: false });
  star(m, 'core', [0, 0, 0], 3.1, Y2, 0, 4);
  star(m, 'brass', [0, 0, 0], 1.9, Y2 + 0.005, TAU / 8, 4);
}

/** 地面上一片一片不規則的薄冰：靠近邊緣較大、標線附近不放（分區要看得清楚）；冰裡有往外裂的細紋。 */
function iceSheets(m: RuinMesh, p: ArenaFloorParams, c: RuinContext, y: number): void {
  const { rng } = c;
  const n = c.detail === 0 ? 10 : 26;
  const sides = c.detail === 0 ? 8 : 17;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * TAU + rng.range(-0.15, 0.15);
    const outer = i % 2 === 0;
    const d = outer ? rng.range(p.line2 + 3.4, p.radius) : i % 4 === 1 ? rng.range(p.line1 + 3, p.line2 - 3) : rng.range(4, p.line1 - 3);
    const [ox, oz] = [Math.sin(t) * d, Math.cos(t) * d];
    const q = outer ? rng.range(1.6, 3) : rng.range(0.8, 1.7);
    const edge = Array.from({ length: sides }, (_, k): V3 => {
      const a = (k / sides) * TAU;
      const e = q * (0.86 + 0.16 * Math.sin(a * 3 + i * 1.7) + 0.1 * Math.sin(a * 5 + i)) * rng.range(0.94, 1.06);
      return [clamp(ox + Math.sin(a) * e, -p.half, p.half), y, clamp(oz + Math.cos(a) * e, -p.half, p.half)];
    });
    m.group('ice', () => {
      for (let k = 0; k < sides; k++) m.tri([ox, y, oz], edge[k]!, edge[(k + 1) % sides]!);
    }, { solid: false });
    // 冰裡往外裂的細紋。
    if (c.detail > 0) for (let k = i % 3; k < sides; k += 4) floorLine(m, 'snow', [lerp(ox, edge[k]![0], 0.15), y, lerp(oz, edge[k]![2], 0.15)], edge[k]!, 0.03, y + 0.003);
  }
}

/** 穿破星圖的根（樹心的地面）：由四周往中央爬，兩側是撐裂的深縫與翹起的碎石；最高 4 cm，不改地面與碰撞。 */
function floorRoots(m: RuinMesh, p: ArenaFloorParams, c: RuinContext): void {
  const Y = [0.027, 0.03, 0.04] as const;
  const inside = (v: V3): V3 => [clamp(v[0], -p.half + 0.1, p.half - 0.1), v[1], clamp(v[2], -p.half + 0.1, p.half - 0.1)];
  /** 一條根：中線 + 半寬。 */
  const vine = (path: readonly V3[], w0: number, w1: number): void => {
    const at = (i: number, side: number, y: number): V3 => {
      const [a, b] = [path[Math.max(0, i - 1)]!, path[Math.min(path.length - 1, i + 1)]!];
      const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
      return inside([path[i]![0] - ((b[2] - a[2]) / l) * side, y, path[i]![2] + ((b[0] - a[0]) / l) * side]);
    };
    const w = (i: number): number => lerp(w0, w1, i / (path.length - 1));
    // 深縫：比根寬，邊緣一格寬一格窄。
    m.group('shade', () => {
      for (let i = 1; i < path.length; i++) {
        const g = (k: number): number => w(k) * (k % 3 === 1 ? 1.75 : 1.4) + 0.05;
        m.quad(at(i - 1, g(i - 1), Y[0]), at(i, g(i), Y[0]), at(i, -g(i), Y[0]), at(i - 1, -g(i - 1), Y[0]));
      }
    }, { solid: false });
    m.group('bark', () => {
      for (let i = 1; i < path.length; i++) for (const s of [1, -1]) {
        const q = [at(i - 1, s * w(i - 1), Y[1]), at(i, s * w(i), Y[1]), at(i, 0, Y[2]), at(i - 1, 0, Y[2])] as const;
        if (s > 0) m.quad(...q);
        else m.quad(q[3], q[2], q[1], q[0]);
      }
    }, { solid: false });
  };
  const n = c.detail === 0 ? 5 : 7;
  for (let i = 0; i < n; i++) {
    const a0 = ((i + 0.35 * Math.sin(i * 5.1)) * TAU) / n;
    const steps = c.detail === 0 ? 10 : 26;
    // 由坑緣（方形的邊）往中央彎過來，停在中央星盤外。
    const edge = (p.half - 0.2) / Math.max(Math.abs(Math.sin(a0)), Math.abs(Math.cos(a0)));
    const path = Array.from({ length: steps + 1 }, (_, k): V3 => {
      const t = k / steps;
      const r = lerp(edge, 3.6 + (i % 3) * 2.4, t);
      const a = a0 + 0.5 * t * (i % 2 ? 1 : -1) + 0.08 * Math.sin(t * 17 + i * 2);
      return [Math.sin(a) * r, 0, Math.cos(a) * r];
    });
    vine(path, 0.42, 0.07);
    if (c.detail === 0) continue;
    // 兩條分岔。
    for (const [from, side] of [[6, 1], [13, -1]] as const) {
      const o = path[from]!;
      const d = Math.atan2(path[from + 1]![0] - o[0], path[from + 1]![2] - o[2]) + side * 0.75;
      vine(Array.from({ length: 7 }, (_, k): V3 => {
        const e = d + side * 0.09 * k + 0.2 * Math.sin(k * 1.9 + i);
        return [o[0] + Math.sin(e) * k * 0.72, 0, o[2] + Math.cos(e) * k * 0.72];
      }), 0.2, 0.03);
    }
    // 被撐起的石板碎角。
    m.group('stone', () => {
      for (let k = 2; k < steps - 1; k += 2) {
        const [o, q] = [path[k]!, path[k + 1]!];
        const l = Math.hypot(q[0] - o[0], q[2] - o[2]) || 1;
        const [ux, uz] = [(q[0] - o[0]) / l, (q[2] - o[2]) / l];
        const s = k % 4 ? 1 : -1;
        const e = lerp(0.95, 0.3, k / steps);
        const P = (along: number, off: number, y: number): V3 => inside([o[0] + ux * along - uz * off * s, y, o[2] + uz * along + ux * off * s]);
        const t = [P(0, e, 0.039), P(0.7, e * 1.1, 0.036), P(0.35, e + 0.6, 0.026)] as const;
        if (s > 0) m.tri(t[0], t[2], t[1]);
        else m.tri(t[0], t[1], t[2]);
      }
    }, { solid: false });
  }
}

/** 老樹樁的一面：整面都是直裂的樹皮，凸出 ≤ 0.03 m（這一面要能跑牆）；幾道苔與一個樹洞。 */
function stumpFace(m: RuinMesh, at: (x: number, y: number, z: number) => V3, W: number, y0: number, y1: number, c: RuinContext, s: number): void {
  const n = c.detail === 0 ? 9 : 17;
  const rows = c.detail === 0 ? 3 : 7;
  const X = (i: number, j: number): number => (i <= 0 ? -W : i >= n ? W : lerp(-W, W, i / n) + 0.13 * Math.sin(i * 2.7 + j * 1.15 + s));
  const Yr = (j: number): number => lerp(y0, y1, j / rows);
  // 樹洞：深色的長橢圓，周圍的樹皮往外繞。
  const hole = { x: s * W * 0.42, y: lerp(y0, y1, 0.62) };
  m.group('shade', () => m.quad(at(-W, y0, 0.004), at(W, y0, 0.004), at(W, y1, 0.004), at(-W, y1, 0.004)), { solid: false });
  m.group('bark', () => {
    for (let i = 0; i < n; i++) for (let j = 0; j < rows; j++) {
      const g = 0.045 + 0.03 * Math.sin(i * 3.1 + j);
      const [a, b, d, e] = [X(i, j) + g, X(i + 1, j) - g, X(i + 1, j + 1) - g, X(i, j + 1) + g];
      // 樹皮一塊一塊，上下也有裂口。
      const cut = (i * 3 + j) % 4 === 0 ? 0.09 : 0;
      const z = i % 2 ? 0.026 : 0.018;
      m.quad(at(a, Yr(j) + cut, z), at(b, Yr(j) + cut, z), at(d, Yr(j + 1), z), at(e, Yr(j + 1), z));
    }
  }, { solid: false });
  const sides = c.detail === 0 ? 8 : 16;
  const ring = (slot: RuinSlot, k: number, z: number): void => m.group(slot, () => {
    for (let i = 0; i < sides; i++) {
      const P = (q: number): V3 => at(hole.x + Math.cos((q / sides) * TAU) * 0.55 * k, hole.y + Math.sin((q / sides) * TAU) * 0.95 * k, z);
      m.tri(at(hole.x, hole.y, z), P(i), P(i + 1));
    }
  }, { solid: false });
  ring('bark', 1.35, 0.028);
  ring('shade', 1, 0.0295);
  // 苔：從腳下往上爬。
  if (c.detail > 0) m.group('leaf', () => {
    for (let i = 0; i < 6; i++) {
      const x = lerp(-W + 0.4, W - 0.8, i / 5) + 0.3 * Math.sin(i * 4 + s);
      const h = 0.7 + 1.5 * Math.abs(Math.sin(i * 1.9 + s));
      m.tri(at(x - 0.4, y0, 0.03), at(x + 0.45, y0, 0.03), at(x + 0.1, y0 + h, 0.03));
    }
  }, { solid: false });
}

/** 樹樁的切面：一圈一圈的年輪（貼在柱頂，不改高度）。 */
function stumpRings(m: RuinMesh, W: number, D: number, H: number, c: RuinContext): void {
  const sides = c.detail === 0 ? 16 : 32;
  for (const [i, k] of [0.97, 0.8, 0.62, 0.44, 0.26, 0.1].entries()) m.group(i % 2 ? 'stone' : 'bark', () => {
    // 圓角的長方形，越往中心越圓。
    const P = (q: number): V3 => {
      const a = (q / sides) * TAU;
      const e = 0.45 + 0.4 * (1 - k);
      return [Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** e * W * k, H + 0.006 + i * 0.003, Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** e * D * k];
    };
    for (let q = 0; q < sides; q++) m.tri([0, H + 0.006 + i * 0.003, 0], P(q + 1), P(q));
  }, { solid: false });
}

export type ArenaPylonParams = { width: number; height: number; depth: number; /** trail 航跡碑／casket 直立的石棺／anvil 立起來的鐵砧。 */ style: string };

function buildArenaPylon(m: RuinMesh, p: ArenaPylonParams, c: RuinContext): void {
  const { rng } = c;
  const [W, H, D] = [p.width / 2, p.height, p.depth / 2];
  if (p.style === 'stump') {
    // 樹樁：根部往外張，頂上收一圈樹皮；整根都是木頭，沒有石框。
    rectMoulding(m, 'bark', W, D, [[0.19, 0], [0.17, 0.16], [0.1, 0.4], [0.05, 0.62], [0, 0.8]], { chamfer: 0.05 });
    rectMoulding(m, 'bark', W, D, [[0, H - 0.5], [0.08, H - 0.4], [0.12, H - 0.18], [0.07, H - 0.03], [-0.02, H - 0.01]], { chamfer: 0.05 });
    for (const s of [1, -1]) {
      const f: Frame = frame([0, 0, s * D], s > 0 ? 0 : 180);
      const g: Frame = frame([s * W, 0, 0], s * 90);
      stumpFace(m, (x, y, z) => toFrame(f, x, y, z), W, 0.72, H - 0.45, c, s);
      m.group('bark', () => m.quad(toFrame(g, -D, 0.72, 0.012), toFrame(g, D, 0.72, 0.012), toFrame(g, D, H - 0.45, 0.012), toFrame(g, -D, H - 0.45, 0.012)), { solid: false });
    }
    stumpRings(m, W, D, H, c);
    m.solid([-W, 0, -D], [W, H, D]);
    return;
  }
  rectMoulding(m, 'stone', W, D, [[0.17, 0], [0.17, 0.44], [0.13, 0.52], [0.07, 0.56], [0.05, 0.72], [0, 0.76]], { chamfer: 0.05 });
  rectMoulding(m, 'stone', W, D, [[0, H - 1.16], [0.05, H - 1.12], [0.05, H - 0.62], [0.09, H - 0.56], [0.17, H - 0.34], [0.17, H - 0.12], [-0.02, H - 0.01]], { chamfer: 0.05 });
  for (const s of [1, -1]) {
    const f: Frame = frame([0, 0, s * D], s > 0 ? 0 : 180);
    const at = (x: number, y: number, z: number): V3 => toFrame(f, x, y, z);
    bandPanel(m, { ...f, o: at(0, H - 0.87, 0.055) }, W * 2 - 0.5, 0.44, (c.seed + s + 6) % 6);
    // 兩側的框：淺淺一條，跑牆時看得出邊界。
    for (const u of [-1, 1]) boxOf(m, 'stone', [u > 0 ? W - 0.34 : -W, 0.76, 0], [u > 0 ? W : -W + 0.34, H - 1.16, 0.05], { bevel: 0.02, skip: ['-z', '-y', '+y'], frame: f });
    const [x0, x1, y0, y1] = [-W + 0.44, W - 0.44, 0.86, H - 1.26];
    m.group('inlay', () => m.quad(at(x0, y0, 0.006), at(x1, y0, 0.006), at(x1, y1, 0.006), at(x0, y1, 0.006)), { solid: false });
    if (p.style === 'casket') {
      casketFace(m, f, x1, y0, y1, c, s);
      continue;
    }
    if (p.style === 'anvil') {
      anvilFace(m, f, x1, y0, y1, c, s);
      continue;
    }
    // 航跡：圍著角落一顆星的軌道，切齊面板；每一面的星在不同角落。
    const side = s > 0 ? -1 : 1;
    const o: readonly [number, number] = [side * (W - 1.6), y0 + 1.5];
    const inside = (x: number, y: number): boolean => x > x0 && x < x1 && y > y0 && y < y1;
    const seg = c.detail === 0 ? 0.16 : 0.07;
    const line = (pt: (t: number) => readonly [number, number], t0: number, t1: number, w: number, dt: number): void => {
      const n = Math.ceil((t1 - t0) / dt);
      m.group('brass', () => {
        for (let i = 0; i < n; i++) {
          const [q, r] = [pt(lerp(t0, t1, i / n)), pt(lerp(t0, t1, (i + 1) / n))];
          if (!inside(...q) || !inside(...r)) continue;
          const L = Math.hypot(r[0] - q[0], r[1] - q[1]) || 1;
          const [nx, ny] = [(-(r[1] - q[1]) / L) * w, ((r[0] - q[0]) / L) * w];
          m.quad(at(q[0] - nx, q[1] - ny, 0.022), at(r[0] - nx, r[1] - ny, 0.022), at(r[0] + nx, r[1] + ny, 0.022), at(q[0] + nx, q[1] + ny, 0.022));
        }
      }, { solid: false });
    };
    const radii = [0.9, 1.5, 2.3, 3.2, 4.3, 5.4, 6.6];
    for (const [i, r] of radii.entries()) line((t) => [o[0] + Math.cos(t) * r, o[1] + Math.sin(t) * r], 0, TAU, i % 3 === 0 ? 0.045 : 0.025, seg);
    // 船走過的路：從軌道切出去的拋物線，朝著對角上方。
    for (let i = 0; i < 5; i++) {
      const [a, k] = [rng.range(0.6, 1.9), rng.range(0.5, 1.5)];
      line((t) => [o[0] - side * t * a * 2.4, o[1] + t * 2.1 + t * t * k * 0.35], 0.4, 3.2, 0.03, seg * 1.6);
    }
    const dot = (x: number, y: number, r: number): void => {
      if (!inside(x - r, y - r) || !inside(x + r, y + r)) return;
      const n = c.detail === 0 ? 6 : 10;
      m.group('brass', () => {
        for (let i = 0; i < n; i++) m.tri(at(x, y, 0.028), at(x + Math.cos((i / n) * TAU) * r, y + Math.sin((i / n) * TAU) * r, 0.028), at(x + Math.cos(((i + 1) / n) * TAU) * r, y + Math.sin(((i + 1) / n) * TAU) * r, 0.028));
      }, { solid: false });
    };
    dot(o[0], o[1], 0.34);
    for (const r of radii.slice(1)) for (let i = 0; i < 2; i++) {
      const t = rng.range(0, TAU);
      dot(o[0] + Math.cos(t) * r, o[1] + Math.sin(t) * r, rng.range(0.07, 0.16));
    }
  }
  m.solid([-W, 0, -D], [W, H, D]);
}

/** 石棺的一面：六角棺形的淺框、冰裡一個人影、上方一道閉著的眼。全部凸出 ≤ 0.03 m（這一面要能跑牆）。 */
function casketFace(m: RuinMesh, f: Frame, w: number, y0: number, y1: number, c: RuinContext, s: number): void {
  const H = y1 - y0;
  // 棺形：肩最寬、往腳收窄。
  const plan = (k: number, e: number): [number, number][] => [[0.34 * w * k + e * 0.4, y0 + e], [0.86 * w * k, y0 + H * 0.62], [0.5 * w * k + e * 0.2, y1 - e], [-0.5 * w * k - e * 0.2, y1 - e], [-0.86 * w * k, y0 + H * 0.62], [-0.34 * w * k - e * 0.4, y0 + e]];
  flat(m, 'stone', plan(1, 0.12), 0.012, undefined, f);
  flat(m, 'ice', plan(0.84, 0.42), 0.018, undefined, f);
  flat(m, 'molten', plan(0.62, 0.95), 0.021, undefined, f);
  const h = H * 0.7;
  entombed(m, (x, y) => toFrame(f, x * h, y0 + 1.05 + y * h, 0.025));
  // 冰面的裂紋與兩側的字帶。
  const seg = c.detail === 0 ? 3 : 7;
  for (let i = 0; i < seg; i++) {
    const a = plan(0.82, 0.45)[i % 6]!;
    const b: [number, number] = [a[0] * c.rng.range(0.35, 0.7), lerp(a[1], (y0 + y1) / 2, c.rng.range(0.3, 0.6))];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [nx, ny] = [(-(b[1] - a[1]) / L) * 0.02, ((b[0] - a[0]) / L) * 0.02];
    flat(m, 'snow', [[a[0] - nx, a[1] - ny], [b[0], b[1]], [a[0] + nx, a[1] + ny]], 0.027, undefined, f);
    flat(m, 'snow', [[a[0] + nx, a[1] + ny], [b[0], b[1]], [a[0] - nx, a[1] - ny]], 0.027, undefined, f);
  }
  for (const u of [-1, 1]) bandPanel(m, { ...f, o: toFrame(f, u * (w - 0.42), y0 + H * 0.2, 0.012) }, 0.5, H * 0.3, (c.seed + s + u + 6) % 6);
  closedEye(m, { ...f, o: toFrame(f, 0, y1 - 0.24, 0.006) }, 1.5, 0.024);
}

/** 鐵砧的一面：立起來的砧（寬面、窄腰、寬腳），中間一把往下的錘，下緣一排鋸齒。全部凸出 ≤ 0.03 m（這一面要能跑牆）。 */
function anvilFace(m: RuinMesh, f: Frame, w: number, y0: number, y1: number, c: RuinContext, s: number): void {
  const H = y1 - y0;
  // 砧的輪廓：一側伸出尖角。
  const horn = s > 0 ? 1 : -1;
  const plan = (e: number): [number, number][] => [[w * 0.72 - e, y0 + e], [w * 0.72 - e, y0 + H * 0.12 - e * 0.4], [w * 0.36 - e, y0 + H * 0.26], [w * 0.36 - e, y0 + H * 0.56], [w * 0.8 - e, y0 + H * 0.7], [w * 0.8 - e, y1 - H * 0.08 - e], [-w * 0.8 + e, y1 - H * 0.08 - e], [-w * 0.8 + e, y0 + H * 0.7], [-w * 0.36 + e, y0 + H * 0.56], [-w * 0.36 + e, y0 + H * 0.26], [-w * 0.72 + e, y0 + H * 0.12 - e * 0.4], [-w * 0.72 + e, y0 + e]];
  // 凹的輪廓拆成三塊凸的：腳、腰、面。
  const parts = (e: number): [number, number][][] => {
    const q = plan(e);
    return [[q[0]!, q[1]!, q[10]!, q[11]!], [q[1]!, q[2]!, q[9]!, q[10]!], [q[2]!, q[3]!, q[8]!, q[9]!], [q[3]!, q[4]!, q[7]!, q[8]!], [q[4]!, q[5]!, q[6]!, q[7]!]];
  };
  for (const q of parts(0)) flat(m, 'brass', q, 0.01, undefined, f);
  for (const q of parts(0.09)) flat(m, 'steel', q, 0.014, undefined, f);
  const tip: [number, number][] = [[horn * w * 0.8, y1 - H * 0.1], [horn * w * 0.8, y1 - H * 0.24], [horn * w * 0.99, y1 - H * 0.11]];
  flat(m, 'steel', horn > 0 ? [tip[0]!, tip[1]!, tip[2]!] : [tip[2]!, tip[1]!, tip[0]!], 0.012, undefined, f);
  // 錘：頭在腰上、柄往上。
  const box = (slot: RuinSlot, x0: number, a: number, x1: number, b: number, z: number): void => flat(m, slot, [[x1, a], [x1, b], [x0, b], [x0, a]], z, undefined, f);
  box('brass', -0.09, y0 + H * 0.44, 0.09, y1 - H * 0.14, 0.02);
  box('slag', -w * 0.5, y0 + H * 0.62, w * 0.5, y0 + H * 0.78, 0.022);
  for (const x of [-w * 0.42, w * 0.34]) box('brass', x, y0 + H * 0.61, x + w * 0.08, y0 + H * 0.79, 0.026);
  // 腰上的爐口：一格一格的暗縫。
  for (let i = 0; i < 4; i++) box('slag', -w * 0.24, y0 + H * (0.3 + i * 0.055), w * 0.24, y0 + H * (0.325 + i * 0.055), 0.02);
  // 下緣的鋸齒與兩側的字帶。
  const n = c.detail === 0 ? 6 : 12;
  for (let i = 0; i < n; i++) {
    const [a, b] = [lerp(-w, w, i / n), lerp(-w, w, (i + 1) / n)];
    flat(m, 'brass', [[b, y0 + 0.04], [(a + b) / 2, y0 + 0.34], [a, y0 + 0.04]], 0.02, undefined, f);
  }
  for (const u of [-1, 1]) bandPanel(m, { ...f, o: toFrame(f, u * (w - 0.5), y0 + H * 0.42, 0.012) }, 0.5, H * 0.3, (c.seed + s + u + 6) % 6);
}

export type ArenaArmParams = { /** 牆角到手腕的水平距離、手長（m）。 */ reach: number; hand: number; /** 拇指在哪一側。 */ left: boolean };

/** 原點 = 牆角、高度 = 平台底；+z 指向平台中心。 */
function buildArenaArm(m: RuinMesh, p: ArenaArmParams, c: RuinContext): void {
  const L = p.hand;
  const dt = clamp(c.detail, 0, 2) as Detail;
  const wrist: V3 = [0, -L * 0.075, p.reach];
  const e: V3 = [0, -4.1, p.reach * 0.46];
  arm(m, 1, {
    shoulder: [0, -6.5, -0.3], elbow: e, r: [1.5, 1.22, 0.86], sleeve: 1.5,
    hand: { wrist, dir: [0, 0.02, 1], palm: [p.left ? -0.17 : 0.17, 1, 0], curl: 1.5, spread: 1.15, thumb: p.left ? 1 : -1 },
  }, L, dt, c.seed, false);
  // 手腕的黃銅環（神像戴的刻度環）與上臂的石環。
  const along = (k: number): V3 => [0, lerp(e[1], wrist[1], k), lerp(e[2], wrist[2], k)];
  const pitch = Math.atan2(wrist[1] - e[1], wrist[2] - e[2]) / RAD;
  const ringAt = (o: V3, tilt: number, r: number, h: number, slot: RuinSlot): void => {
    // y 軸沿著手臂。
    const t = tilt * RAD;
    const f: Frame = { o, x: [1, 0, 0], y: [0, Math.sin(t), Math.cos(t)], z: [0, -Math.cos(t), Math.sin(t)] };
    lathe(m, slot, [[r * 0.8, -h / 2], [r, -h / 2 + 0.05], [r, h / 2 - 0.05], [r * 0.8, h / 2]], c.detail === 0 ? 8 : 16, { frame: f, capA: false, capB: false, crease: 35 });
  };
  ringAt(along(0.9), pitch, 1.12, 0.34, 'brass');
  if (c.detail > 0) ringAt(along(0.96), pitch, 1.02, 0.16, 'brass');
  ringAt([0, -5.7, p.reach * 0.13], 25, 1.72, 0.6, 'stone');
  if (c.detail > 0) for (let i = 0; i < 6; i++) {
    // 指縫間垂下來的碎藤／纜線，讓手掌和平台底咬在一起。
    const x = (i - 2.5) * L * 0.1;
    const z = p.reach + L * (0.3 + 0.09 * (i % 3));
    if (i % 2) tube(m, 'steel', [[x, -0.05, z], [x * 1.1, -0.9, z + 0.2], [x * 1.05, -1.7 - (i % 3) * 0.5, z + 0.1]], 0.05, 4);
  }
}

export type ArenaIceParams = { /** 牆角到平台中心附近的水平距離、頂端撐開的大小（m）。 */ reach: number; spread: number };

/** 原點 = 牆角、高度 = 平台底；+z 指向平台中心。和 arenaArm 佔同樣的空間。 */
function buildArenaIce(m: RuinMesh, p: ArenaIceParams, c: RuinContext): void {
  const { rng } = c;
  const [R, L] = [p.reach, p.spread];
  const d = c.detail;
  const sides = d === 0 ? 5 : 7;
  // 三股冰從坑壁往上斜，合成一根，再往平台底下散開。
  const joint: V3 = [0, -3.1, R * 0.9];
  for (const [x, y, r] of [[0, -7.5, 0.95], [-1.3, -6.9, 0.8], [1.4, -7.1, 0.85]] as const) tube(m, 'ice', [[x, y, -0.3], [x * 0.6, lerp(y, joint[1], 0.44), R * 0.42], [x * 0.25, lerp(y, joint[1], 0.8), R * 0.72], joint], (t) => r * (1 + 0.1 * Math.sin(t * 9)), sides, { crease: 26 });
  const n = d === 0 ? 5 : d === 1 ? 9 : 15;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rng.range(-0.2, 0.2);
    // 平台中心在 reach + 3.3；尖端都落在平台底下。
    const e = L * (i % 2 ? 0.2 : 0.36);
    const tip: V3 = [Math.sin(a) * e, -0.04, R + 3.3 + Math.cos(a) * e];
    const r = i % 2 ? 0.36 : 0.6;
    tube(m, 'ice', [joint, [lerp(joint[0], tip[0], 0.55), lerp(joint[1], tip[1], 0.4), lerp(joint[2], tip[2], 0.55)], tip], (t) => r * (0.7 + 0.55 * t), d === 0 ? 4 : 5, { crease: 24 });
  }
  // 往下掛的冰柱與坑壁上的冰面。
  if (d > 0) for (let i = 0; i < (d === 2 ? 26 : 12); i++) {
    const t = rng.range(0.12, 1.25);
    const z = R * t;
    const x = rng.range(-1, 1) * lerp(1, L * 0.4, clamp(t - 0.5, 0, 1));
    const top = t < 0.86 ? lerp(-7.6, -3.9, t / 0.86) : lerp(-3.9, -0.6, (t - 0.86) / 0.39);
    // 不垂到人碰得到的高度。
    const h = Math.min(rng.range(0.8, 2.6), top + 8.4);
    if (h < 0.4) continue;
    const o: V3 = [x, top, z];
    const g = frameAlong(o, [x, top - 1, z]);
    loft(m, 'ice', [circle(4, 0.16, g, 0, -0.3), circle(4, 0.13, g, 0, h * 0.4), circle(4, 0.01, g, 0, h)], { capA: false, crease: 60 });
  }
}

export type ArenaChainParams = { /** 牆角到平台內側角附近的水平距離（平台中心 = reach + 3.3）。 */ reach: number };

/** 原點 = 牆角、高度 = 平台底；+z 指向平台中心。牆角的托架拉出三條鎖鏈，吊著平台底下的鐵架；一根斜撐從坑壁頂著。 */
function buildArenaChain(m: RuinMesh, p: ArenaChainParams, c: RuinContext): void {
  const R = p.reach;
  const d = c.detail;
  const mid = R + 3.3;
  // 平台底下的十字鐵架，四端是包住平台角的鉤。
  boxOf(m, 'steel', [-4.4, -0.42, mid - 0.26], [4.4, -0.03, mid + 0.26], { bevel: 0.05 });
  boxOf(m, 'steel', [-0.26, -0.46, mid - 4.4], [0.26, -0.05, mid + 4.4], { bevel: 0.05 });
  lathe(m, 'brass', [[0.5, -0.86], [0.86, -0.66], [0.86, -0.46], [0.5, -0.1]], d === 0 ? 8 : 12, { frame: frame([0, 0, mid]), crease: 30, capB: false });
  const ends: readonly V3[] = [[0, 0, mid - 4.42], [4.42, 0, mid], [-4.42, 0, mid]];
  for (const e of ends) boxOf(m, 'brass', [e[0] - 0.24, -0.5, e[2] - 0.24], [e[0] + 0.24, 0.16, e[2] + 0.24], { bevel: 0.05 });
  // 牆上的托架：兩面牆各一塊鐵板，夾著轉角。
  const anchors: readonly V3[] = [[0, 3.9, 0.75], [3.1, 3.6, 3.3], [-3.1, 3.6, 3.3]];
  for (const [i, a] of anchors.entries()) {
    const yaw = i === 0 ? 0 : i === 1 ? -45 : 45;
    boxOf(m, 'steel', [-0.62, -0.75, -0.45], [0.62, 0.75, 0.05], { bevel: 0.06, frame: frame(a, yaw) });
    lathe(m, 'brass', [[0.42, 0], [0.42, 0.14], [0.2, 0.3]], d === 0 ? 6 : 10, { frame: { ...frame(a, yaw), y: frame(a, yaw).z, z: [0, -1, 0] }, capA: false });
    chainLinks(m, [a[0], a[1], a[2] + 0.2], [ends[i]![0], 0.08, ends[i]![2]], 0.72, 0.5, 'steel', d);
  }
  // 斜撐：從坑壁頂住鐵架的中心。
  const foot: V3 = [0, -6.2, -0.2];
  tube(m, 'steel', [foot, [0, -3.4, mid * 0.5], [0, -0.62, mid]], (t) => 0.62 - 0.26 * t, d === 0 ? 5 : 8, { crease: 50 });
  for (const t of [0.24, 0.55, 0.8]) {
    const q: V3 = [0, lerp(foot[1], -0.62, t), lerp(foot[2], mid, t)];
    const g = frameAlong(q, [0, -0.62, mid]);
    lathe(m, 'brass', [[0.6, -0.16], [0.68, -0.1], [0.68, 0.1], [0.6, 0.16]], d === 0 ? 6 : 10, { frame: g, crease: 35 });
  }
}

export const ARENA = [
  defineRuin<ArenaFloorParams>({
    kind: 'arenaFloor', label: '競技場星圖', group: 'ground', limit: () => 9000,
    defaults: { half: 23.2, radius: 23.6, line1: 10, line2: 17, stars: true, ice: false, iron: false },
    ranges: { half: [12, 40, 0.2], radius: [12, 40, 0.2], line1: [5, 20, 0.5], line2: [8, 30, 0.5] },
    variants: [{ label: '星圖', params: {} }, { label: '只有圓環', params: { stars: false } }, { label: '封在冰下', params: { stars: false, ice: true } }, { label: '鑄鐵地面', params: { iron: true } }],
    bounds: (p) => ({ min: [-p.radius, 0, -p.radius], max: [p.radius, 0.05, p.radius] }),
    build: buildArenaFloor,
  }),
  defineRuin<ArenaPylonParams>({
    kind: 'arenaPylon', label: '航跡碑', group: 'wall', limit: () => 4200,
    defaults: { width: 7, height: 10, depth: 2, style: 'trail' },
    options: { style: ['trail', 'casket', 'anvil', 'stump'] },
    ranges: { width: [4, 12, 0.5], height: [6, 16, 0.5], depth: [1, 4, 0.1] },
    variants: [{ label: '航跡碑', params: {} }, { label: '直立石棺', params: { style: 'casket' } }, { label: '立起來的鐵砧', params: { style: 'anvil' } }, { label: '老樹樁', params: { style: 'stump' } }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.2, 0, -p.depth / 2 - 0.2], max: [p.width / 2 + 0.2, p.height + (p.style === 'stump' ? 0.03 : 0), p.depth / 2 + 0.2] }),
    build: buildArenaPylon,
  }),
  defineRuin<ArenaArmParams>({
    kind: 'arenaArm', label: '托住高台的手臂', group: 'colossus', limit: () => 2600,
    defaults: { reach: 12, hand: 6.6, left: false },
    ranges: { reach: [6, 20, 0.5], hand: [2, 10, 0.2] },
    variants: [{ label: '右手', params: {} }, { label: '左手', params: { left: true } }],
    bounds: (p) => ({ min: [-p.hand * 0.6, -9, -2], max: [p.hand * 0.6, 0.4, p.reach + p.hand * 1.15] }),
    build: buildArenaArm,
  }),
  defineRuin<ArenaIceParams>({
    kind: 'arenaCap', label: '托住高台的菌蓋', group: 'colossus', limit: () => 1800,
    defaults: { reach: 12, spread: 6.6 },
    ranges: { reach: [6, 20, 0.5], spread: [2, 10, 0.2] },
    variants: [{ label: '菌蓋', params: {} }],
    bounds: (p) => ({ min: [-p.spread * 0.6, -9, -2], max: [p.spread * 0.6, 0.4, p.reach + p.spread * 1.15] }),
    build(m, p, c) {
      const z = p.reach + p.spread * 0.5;
      const r = p.spread * 0.46;
      const sides = c.detail === 0 ? 10 : 18;
      const f = frame([0, 0, z], 0);
      lathe(m, 'bark', [[r * 0.48, -7.8], [r * 0.27, -4.2], [r * 0.3, -1.7], [r, -0.45]], sides, { frame: f, capB: false });
      lathe(m, 'leaf', [[r, -0.45], [r, -0.38], [r * 0.82, 0]], sides, { frame: f, capA: false });
      for (let i = 0; i < sides; i++) {
        const a = i * TAU / sides;
        const gill = (d: number, y: number): V3 => [d * Math.cos(a), y, z + d * Math.sin(a)];
        tube(m, 'stone', [gill(r * 0.29, -2.4), gill(r * 0.52, -1.38), gill(r, -0.43)], 0.06, 4);
      }
    },
  }),
  defineRuin<ArenaIceParams>({
    kind: 'arenaIce', label: '托住高台的冰柱', group: 'colossus', limit: () => 2600,
    defaults: { reach: 12, spread: 6.6 },
    ranges: { reach: [6, 20, 0.5], spread: [2, 10, 0.2] },
    variants: [{ label: '冰柱', params: {} }],
    bounds: (p) => ({ min: [-p.spread * 0.6, -9, -2], max: [p.spread * 0.6, 0.4, p.reach + p.spread * 1.15] }),
    build: buildArenaIce,
  }),
  defineRuin<ArenaChainParams>({
    kind: 'arenaChain', label: '吊住高台的鎖鏈', group: 'colossus', limit: () => 4200,
    defaults: { reach: 12 },
    ranges: { reach: [6, 20, 0.5] },
    variants: [{ label: '鎖鏈', params: {} }],
    bounds: (p) => ({ min: [-4.8, -7, -1], max: [4.8, 5, p.reach + 8] }),
    build: buildArenaChain,
  }),
];
