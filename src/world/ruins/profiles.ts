// 截面與線腳的資料（M7-04）：柱身、柱頭、柱礎、矩形線腳與晶紋帶。
import type { WardenId } from '@/world/glyphs';
import { GLYPH_GRID, wardenGlyphs } from '@/world/glyphs';
import { IDENTITY, TAU, block, loft, mad, norm, sub, toFrame, tube, type Frame, type LoftOptions, type RuinMesh, type RuinSlot, type V2, type V3 } from '@/world/ruins/mesh';

// ── 截面 ────────────────────────────────────────────────

/** 切角矩形（8 點）；半寬 hx、半深 hz、切角 c。 */
export function rectRing(hx: number, hz: number, c: number, y: number, f: Frame = IDENTITY): V3[] {
  const k = Math.min(c, hx * 0.8, hz * 0.8);
  const pts: V2[] = [[hx, -hz + k], [hx, hz - k], [hx - k, hz], [-hx + k, hz], [-hx, hz - k], [-hx, -hz + k], [-hx + k, -hz], [hx - k, -hz]];
  return pts.map(([x, z]) => toFrame(f, x, y, z));
}

/** 矩形線腳：profile = [往外凸多少, 高度]。 */
export function rectMoulding(m: RuinMesh, slot: RuinSlot, hx: number, hz: number, profile: readonly V2[], o: LoftOptions & { frame?: Frame; chamfer?: number } = {}): void {
  loft(m, slot, profile.map(([g, y]) => rectRing(hx + g, hz + g, o.chamfer ?? 0.06, y, o.frame)), { crease: 35, ...o });
}

/** 有凹槽的圓（每條凹槽 3 點：兩個稜與一個谷底）。depth = 凹多深（半徑的比例）。 */
export function flutedRing(flutes: number, r: number, depth: number, y: number, f: Frame = IDENTITY): V3[] {
  const out: V3[] = [];
  for (let i = 0; i < flutes; i++) {
    for (const [t, k] of [[0.08, 1], [0.5, 1 - depth], [0.92, 1]] as const) {
      const a = ((i + t) / flutes) * TAU;
      out.push(toFrame(f, Math.cos(a) * r * k, y, -Math.sin(a) * r * k));
    }
  }
  return out;
}

/** 柱礎：[半徑倍率, 高度（以柱徑計）]。 */
export const BASE_PROFILE: readonly V2[] = [[1.36, 0], [1.36, 0.12], [1.14, 0.17], [1.2, 0.25], [1.06, 0.31]];

/** 牆頂與拱腳的線腳：[凸出（以線腳高度計）, 高度（0–1）]。 */
export const IMPOST_PROFILE: readonly V2[] = [[0, 0], [0.13, 0.1], [0.14, 0.3], [0.46, 0.6], [0.44, 1]];

/** 四款柱頭（每位守序者一款）的高度（以柱徑計）。 */
export const CAPITAL_HEIGHT: Readonly<Record<WardenId, number>> = { ringbearer: 0.95, sleeper: 0.9, smith: 0.85, grower: 1.05 };

// ── 晶紋 ────────────────────────────────────────────────

/** 晶紋帶的一格在貼圖座標裡是 1 m（reliefBand：6 m 一張、6 列）。height = 帶子實際的高度（字形約為它的 0.62）。 */
export function bandUv(s: number, height: number, row: number, v: number): V2 {
  return [s / height, (((row % 6) + 6) % 6) + v];
}

/** 平的晶紋帶：f 的原點在帶子中央、x 往右、y 往上、z 朝外；寬 w、高 h。寬度取整數格，字不會被切斷。 */
export function bandPanel(m: RuinMesh, f: Frame, w: number, h: number, row: number, live = false): void {
  const cells = Math.max(1, Math.round(w / h));
  const start = row * 2;
  m.group(live ? 'bandLive' : 'band', () => {
    m.quad(toFrame(f, -w / 2, -h / 2, 0), toFrame(f, w / 2, -h / 2, 0), toFrame(f, w / 2, h / 2, 0), toFrame(f, -w / 2, h / 2, 0), {
      uv: [bandUv(start * h, h, row, 0.01), bandUv((start + cells) * h, h, row, 0.01), bandUv((start + cells) * h, h, row, 0.99), bandUv(start * h, h, row, 0.99)],
    });
  }, { solid: false });
}

/** 沿一串點貼的晶紋帶：lower、upper 是下緣與上緣（面向外側時由左到右）。 */
export function bandStrip(m: RuinMesh, lower: readonly V3[], upper: readonly V3[], height: number, row: number, live = false): void {
  let total = 0;
  const s: number[] = [0];
  for (let i = 1; i < lower.length; i++) s.push((total += (dist(lower[i]!, lower[i - 1]!) + dist(upper[i]!, upper[i - 1]!)) / 2));
  const k = total > 0 ? (Math.max(1, Math.round(total / height)) * height) / total : 1;
  m.group(live ? 'bandLive' : 'band', () => {
    for (let i = 0; i + 1 < lower.length; i++) {
      m.quad(lower[i]!, lower[i + 1]!, upper[i + 1]!, upper[i]!, {
        uv: [bandUv(s[i]! * k, height, row, 0.01), bandUv(s[i + 1]! * k, height, row, 0.01), bandUv(s[i + 1]! * k, height, row, 0.99), bandUv(s[i]! * k, height, row, 0.99)],
      });
    }
  }, { solid: false, crease: 80 });
}

const dist = (a: V3, b: V3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** 立體的單一晶紋（筆畫擠出）：f 的原點在字形中央、z 朝外；size = 字高。鏡像時字形先反過來，鏡像後才是正的。 */
export function glyphRelief(m: RuinMesh, slot: RuinSlot, f: Frame, warden: WardenId, index: number, size: number, depth: number, flipped = false, segments = 10): void {
  const g = wardenGlyphs(warden)[index % 6]!;
  const u = size / GLYPH_GRID;
  const w = u * 0.24;
  const at = (x: number, y: number, z: number): V3 => toFrame(f, (x - GLYPH_GRID / 2) * u * (flipped ? -1 : 1), (y - GLYPH_GRID / 2) * u, z);
  for (const s of g.strokes) {
    if (s.t === 'line') {
      const dx = s.b[0] - s.a[0];
      const dy = s.b[1] - s.a[1];
      const l = Math.hypot(dx, dy) || 1;
      const nx = (-dy / l) * (w / u);
      const ny = (dx / l) * (w / u);
      const ring = (x: number, y: number): V3[] => [at(x + nx, y + ny, 0), at(x + nx * 0.7, y + ny * 0.7, depth), at(x - nx * 0.7, y - ny * 0.7, depth), at(x - nx, y - ny, 0)];
      loft(m, slot, [ring(s.a[0], s.a[1]), ring(s.b[0], s.b[1])], { crease: 20 });
    } else if (s.t === 'arc') {
      const n = Math.max(3, Math.ceil(((s.to - s.from) / 360) * segments * Math.max(1, s.r / 1.4)));
      const rings: V3[][] = [];
      for (let i = 0; i <= n; i++) {
        const a = ((s.from + ((s.to - s.from) * i) / n) * Math.PI) / 180;
        const p = (r: number, z: number): V3 => at(s.c[0] + Math.cos(a) * r, s.c[1] + Math.sin(a) * r, z);
        const hw = w / u;
        rings.push([p(s.r + hw, 0), p(s.r + hw * 0.7, depth), p(s.r - hw * 0.7, depth), p(s.r - hw, 0)]);
      }
      const closed = s.to - s.from >= 360;
      loft(m, slot, rings, { crease: 40, capA: !closed, capB: !closed });
    } else {
      const c = at(s.c[0], s.c[1], 0);
      const r = w * 1.6;
      block(m, slot, [r, r, depth], (x, y, z) => mad(mad(mad(c, f.x, (x + y) * 0.707), f.y, (y - x) * 0.707), f.z, z), { bevel: depth * 0.3, skip: ['-z'] });
    }
  }
}

// ── 鋼構 ────────────────────────────────────────────────

/** 圓管或鋼筋（六角）。 */
export function rod(m: RuinMesh, slot: RuinSlot, a: V3, b: V3, r: number, sides = 6): void {
  tube(m, slot, [a, b], r, sides, { crease: 80 });
}

/** 斷掉的鋼筋：從 a 往 dir 伸出，末端隨意彎折。 */
export function rebar(m: RuinMesh, a: V3, dir: V3, length: number, r: number, bend: V3, sides = 4): void {
  const d = norm(dir);
  const p1 = mad(a, d, length * 0.45);
  const p2 = mad(mad(a, d, length * 0.8), bend, length * 0.18);
  const p3 = mad(mad(a, d, length * 0.95), bend, length * 0.5);
  tube(m, 'steel', [a, p1, p2, p3], r, sides, { crease: 80 });
}

/** 垂纜：a 到 b 的懸垂線，中間下沉 sag。 */
export function catenary(a: V3, b: V3, sag: number, n: number): V3[] {
  const out: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = mad(a, sub(b, a), t);
    out.push([p[0], p[1] - sag * 4 * t * (1 - t), p[2]]);
  }
  return out;
}
