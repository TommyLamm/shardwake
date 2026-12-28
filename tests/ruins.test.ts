// M7-04 遺跡構件庫：每一種構件的每個變化 × 三級細節——固定種子可重現、沒有退化三角形、面數在上限內、範圍正確、
// 面與法線朝外（從外面射線，第一個打到的是正面）、鏡像後三角形方向正確而字形不反、巨像的狀態與人的尺度、畫質密度、透光開口。
import { createHash } from 'node:crypto';
import { MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { QUALITY_PRESETS } from '@/core/quality';
import type { DecorItem } from '@/world/LevelData';
import { RUINS, buildRuin, pieceKey, ruinBounds, ruinDef, ruinGaps, ruinParams, type RuinPiece, type RuinQuality } from '@/world/ruins/catalog';
import { brokenRing, fracture, fractureCap } from '@/world/ruins/fracture';
import { RUIN_GROUPS } from '@/world/ruins/kit';
import { RuinMesh, circle } from '@/world/ruins/mesh';
import { RUIN_DECOR_CONFIG, RUIN_QUALITY, RuinDecor, decorGaps, decorKept, setRuinQuality } from '@/world/ruins/RuinDecor';
import { RUIN_THEMES } from '@/world/ruins/themes';

type Params = NonNullable<DecorItem['params']>;
const LEVELS = [0, 1, 2] as const;
const q = (detail: 0 | 1 | 2, density = 1): RuinQuality => ({ detail, density });

/** 所有變化；巨像另外乘上四種姿態與三種狀態。 */
const CASES: { name: string; item: Pick<DecorItem, 'kind' | 'params' | 'seed' | 'theme'> }[] = RUINS.flatMap((d) => {
  if (d.kind === 'colossus') {
    return Object.values(RUIN_THEMES).flatMap((t) => ['whole', 'armless', 'buried'].map((state) => ({ name: `巨像・${t.name}・${state}`, item: { kind: d.kind, params: { pose: t.warden, state } as Params, seed: 5, theme: t.id } })));
  }
  return d.variants.map((v) => ({ name: `${d.label}・${v.label}`, item: { kind: d.kind, params: v.params as Params, seed: 5, theme: 'domeGarden' } }));
});

const hash = (p: RuinPiece): string => {
  const h = createHash('sha1');
  for (const s of p.parts) h.update(s.slot).update(new Uint8Array(s.position.buffer)).update(new Uint8Array(s.normal.buffer)).update(new Uint8Array(s.uv.buffer)).update(new Uint8Array(s.index.buffer));
  return h.digest('hex');
};

/** 一片一片檢查：索引、面積、單位法線、法線和面的方向一致。 */
function inspect(p: RuinPiece): { bad: string[]; min: number[]; max: number[] } {
  const bad: string[] = [];
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let count = 0;
  for (const s of p.parts) {
    const P = s.position;
    const N = s.normal;
    for (const a of [P, N, s.uv, s.swBox, s.swHalf]) for (const v of a) if (!Number.isFinite(v)) return { bad: [`${s.slot} 有非數值`], min, max };
    for (let i = 0; i < P.length; i++) {
      min[i % 3] = Math.min(min[i % 3]!, P[i]!);
      max[i % 3] = Math.max(max[i % 3]!, P[i]!);
    }
    count += s.index.length / 3;
    for (let t = 0; t < s.index.length; t += 3) {
      const [a, b, c] = [s.index[t]! * 3, s.index[t + 1]! * 3, s.index[t + 2]! * 3];
      const u = [P[b]! - P[a]!, P[b + 1]! - P[a + 1]!, P[b + 2]! - P[a + 2]!];
      const v = [P[c]! - P[a]!, P[c + 1]! - P[a + 1]!, P[c + 2]! - P[a + 2]!];
      const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
      const l = Math.hypot(n[0]!, n[1]!, n[2]!);
      if (!(l > 1e-7)) bad.push(`${s.slot}#${t / 3} 退化`);
      else for (const k of [a, b, c]) if (n[0]! * N[k]! + n[1]! * N[k + 1]! + n[2]! * N[k + 2]! <= 0) bad.push(`${s.slot}#${t / 3} 法線與面相反`);
    }
    for (let i = 0; i < N.length; i += 3) if (Math.abs(Math.hypot(N[i]!, N[i + 1]!, N[i + 2]!) - 1) > 0.01) bad.push(`${s.slot} 法線不是單位長`);
  }
  if (count !== p.triangles) bad.push(`三角形數 ${count} ≠ ${p.triangles}`);
  return { bad, min, max };
}

/** 從外面往構件射線：第一個打到的面若是背面就算錯。回傳背面的比例。 */
function backfaces(p: RuinPiece, wall: boolean): number {
  const { min, max } = inspect(p);
  const c = min.map((v, i) => (v + max[i]!) / 2);
  const R = Math.hypot(...min.map((v, i) => max[i]! - v));
  let hits = 0;
  let back = 0;
  // 貼牆的構件只從正面看；其他的繞一圈、略微俯視。
  const dirs = wall ? [[0, 0.15, 1], [0.6, 0.2, 1], [-0.6, 0.2, 1]] : Array.from({ length: 6 }, (_, i) => [Math.sin(i * 1.05 + 0.2), 0.35, Math.cos(i * 1.05 + 0.2)]);
  for (const d of dirs) {
    const l = Math.hypot(...d);
    const [dx, dy, dz] = d.map((v) => -v / l) as [number, number, number];
    const sx = [dz, 0, -dx];
    const sl = Math.hypot(sx[0]!, sx[2]!);
    const X = [sx[0]! / sl, 0, sx[2]! / sl];
    const Y = [dy * X[2]!, dz * X[0]! - dx * X[2]!, -dy * X[0]!];
    for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) {
      const [a, b] = [((i + 0.37) / 9 - 0.5) * R * 0.8, ((j + 0.41) / 9 - 0.5) * R * 0.8];
      const o = [0, 1, 2].map((k) => c[k]! - [dx, dy, dz][k]! * R + X[k]! * a + Y[k]! * b);
      let best = Infinity;
      let facing = 0;
      for (const s of p.parts) {
        const P = s.position;
        for (let t = 0; t < s.index.length; t += 3) {
          const [A, B, C] = [s.index[t]! * 3, s.index[t + 1]! * 3, s.index[t + 2]! * 3];
          const e1 = [P[B]! - P[A]!, P[B + 1]! - P[A + 1]!, P[B + 2]! - P[A + 2]!];
          const e2 = [P[C]! - P[A]!, P[C + 1]! - P[A + 1]!, P[C + 2]! - P[A + 2]!];
          const h = [dy * e2[2]! - dz * e2[1]!, dz * e2[0]! - dx * e2[2]!, dx * e2[1]! - dy * e2[0]!];
          const det = e1[0]! * h[0]! + e1[1]! * h[1]! + e1[2]! * h[2]!;
          if (Math.abs(det) < 1e-12) continue;
          const w = [o[0]! - P[A]!, o[1]! - P[A + 1]!, o[2]! - P[A + 2]!];
          const u = (w[0]! * h[0]! + w[1]! * h[1]! + w[2]! * h[2]!) / det;
          if (u < 0 || u > 1) continue;
          const g = [w[1]! * e1[2]! - w[2]! * e1[1]!, w[2]! * e1[0]! - w[0]! * e1[2]!, w[0]! * e1[1]! - w[1]! * e1[0]!];
          const v = (dx * g[0]! + dy * g[1]! + dz * g[2]!) / det;
          if (v < 0 || u + v > 1) continue;
          const T = (e2[0]! * g[0]! + e2[1]! * g[1]! + e2[2]! * g[2]!) / det;
          // 幾乎重疊的兩層（貼面）取正面那一層。
          if (T > 0 && (T < best - 1e-3 || (T < best + 1e-3 && det > 0))) {
            best = Math.min(best, T);
            facing = det;
          }
        }
      }
      if (best < Infinity) {
        hits++;
        if (facing < 0) back++;
      }
    }
  }
  return hits > 0 ? back / hits : 0;
}

describe('構件目錄', () => {
  it('十類構件加巨像都有；種類名稱不重複；每一種都有展示的變化', () => {
    expect(new Set(RUINS.map((d) => d.kind)).size).toBe(RUINS.length);
    expect([...new Set(RUINS.map((d) => d.group))].sort()).toEqual([...RUIN_GROUPS].sort());
    for (const d of RUINS) {
      expect(d.variants.length, d.kind).toBeGreaterThan(0);
      for (const v of d.variants) for (const k of Object.keys(v.params)) expect(k in d.defaults, `${d.kind}.${k}`).toBe(true);
    }
  });

  it('同一份參數與種子每次相同；換種子形狀不同；快取鍵包含主題、細節、密度與鏡像', () => {
    for (const { name, item } of CASES) {
      const a = hash(buildRuin(item, q(1)));
      expect(hash(buildRuin(item, q(1))), name).toBe(a);
    }
    const base = { kind: 'crown', seed: 1 };
    expect(hash(buildRuin(base, q(1)))).not.toBe(hash(buildRuin({ ...base, seed: 2 }, q(1))));
    const keys = [pieceKey(base, q(1)), pieceKey(base, q(2)), pieceKey(base, q(1, 0.5)), pieceKey({ ...base, theme: 'forgeWorks' }, q(1)), pieceKey({ ...base, mirror: true }, q(1))];
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('網格品質', () => {
  it.each(CASES)('$name：沒有退化三角形、法線與面一致、面數在上限內、沒有超出宣告的範圍', ({ item }) => {
    const def = ruinDef(item.kind);
    const p = ruinParams(item.kind, item.params);
    const b = ruinBounds(item);
    for (const detail of LEVELS) {
      const piece = buildRuin(item, q(detail));
      const { bad, min, max } = inspect(piece);
      expect(bad.slice(0, 4), `細節 ${detail}`).toEqual([]);
      // 整件都是葉片的草地（M7-12）：低畫質整片不畫，只留枝幹與大塊樹冠。
      if (item.kind !== 'meadow' || detail > 0) expect(piece.triangles + piece.sprigTriangles, `細節 ${detail}`).toBeGreaterThan(0);
      expect(piece.triangles + piece.waterTriangles, `細節 ${detail}`).toBeLessThanOrEqual(def.limit(p, detail));
      for (let k = 0; k < 3; k++) {
        expect(min[k]!, `細節 ${detail} 的 ${'xyz'[k]} 下限`).toBeGreaterThanOrEqual(b.min[k]! - 0.3);
        expect(max[k]!, `細節 ${detail} 的 ${'xyz'[k]} 上限`).toBeLessThanOrEqual(b.max[k]! + 0.3);
      }
    }
  });

  const wall = new Set(['niche', 'blindArch', 'portico', 'plates', 'roots', 'vine', 'banner', 'slag', 'rivets', 'snow', 'icicles', 'collapse', 'strut', 'bay', 'dado', 'portal', 'starChart', 'waymark', 'runLine', 'frieze', 'vaultDoor', 'guard', 'wallGod',
    'tombBay', 'tombDado', 'sleeperFace', 'sleepEye', 'iceWindow', 'cortege', 'tombGate', 'tombLamp', 'iceNiche', 'giantArm', 'plaque',
    'altarBay', 'altarDado', 'altarGate', 'nameSlate', 'wound', 'lavaFall', 'armorMold', 'furnaceGate', 'furnaceSlit', 'greatHelm', 'hearthGod', 'chainWheel', 'bearers',
    'groveGate', 'groveBay', 'groveDado', 'treeArch', 'trunkGate', 'growerKnees', 'rootStele', 'leafHalo', 'lecturer', 'waterHands', 'rootWall', 'mossMound', 'ivy', 'relicNiche', 'gunRack', 'statueHead', 'stashNiche', 'toolWall', 'sandbags', 'targetBoards', 'kidDrawing', 'carveLine', 'hookMark']);
  const onWall = (item: { kind: string; params?: Readonly<Record<string, unknown>> }): boolean => wall.has(item.kind) || item.params?.['relief'] === true || (item.kind === 'iceFall' && item.params?.['free'] !== true) || (item.kind === 'maw' && item.params?.['wall'] === true) || (item.kind === 'stoneFlower' && item.params?.['wall'] === true) || (item.kind === 'handTree' && item.params?.['from'] !== 'arm') || item.kind === 'waterFall';
  // 箍、音管方柱與航跡碑（M7-15）一定套在柱子或管子外面、盤旋的航跡貼在塔身上，內側看不到。
  it.each(CASES.filter((c) => c.item.kind !== 'hoop' && c.item.kind !== 'spiral' && c.item.kind !== 'tombPier' && c.item.kind !== 'arenaPylon'))('$name：從外面看到的都是正面（背面 ≤ 4%：交疊處與鋼筋、管子的開口）', ({ item }) => {
    expect(backfaces(buildRuin(item, q(1)), onWall(item))).toBeLessThanOrEqual(0.04);
  });

  it('鏡像：左右對調、三角形方向正確；晶紋帶的貼圖手性不變，字不會反', () => {
    for (const { name, item } of CASES) {
      const a = buildRuin(item, q(1));
      const b = buildRuin({ ...item, mirror: true }, q(1));
      expect(inspect(b).bad.slice(0, 3), name).toEqual([]);
      expect(b.triangles, name).toBe(a.triangles);
      const [ia, ib] = [inspect(a), inspect(b)];
      expect(ib.min[0]!, name).toBeCloseTo(-ia.max[0]!, 3);
      expect(ib.max[0]!, name).toBeCloseTo(-ia.min[0]!, 3);
    }
    // 貼圖座標的行列式：從正面看，字形貼圖不是左右相反（行列式 > 0）。
    const handed = (p: RuinPiece): number[] => p.parts.filter((s) => s.slot === 'band').flatMap((s) => {
      const out: number[] = [];
      for (let t = 0; t < s.index.length; t += 3) {
        const [a, b, c] = [s.index[t]! * 2, s.index[t + 1]! * 2, s.index[t + 2]! * 2];
        out.push(Math.sign((s.uv[b]! - s.uv[a]!) * (s.uv[c + 1]! - s.uv[a + 1]!) - (s.uv[c]! - s.uv[a]!) * (s.uv[b + 1]! - s.uv[a + 1]!)));
      }
      return out;
    });
    for (const kind of ['arch', 'column', 'crown', 'portico', 'pedestal', 'dome', 'colossus']) {
      for (const mirror of [false, true]) {
        const h = handed(buildRuin({ kind, seed: 5, ...(mirror ? { mirror } : {}) }, q(1)));
        expect(h.length, kind).toBeGreaterThan(0);
        expect(h.every((s) => s > 0), `${kind} 鏡像=${mirror}`).toBe(true);
      }
    }
  });

  it('鏡像的巨像額頭：立體字形先反過來，鏡像後和原本的字相同', () => {
    // 持環者的第 0 個字左右不對稱；黃銅筆畫相對額頭中央的偏移，鏡像前後應該相同。
    const offset = (mirror: boolean): number => {
      const p = buildRuin({ kind: 'colossus', params: { pose: 'ringbearer', size: 60 }, seed: 5, ...(mirror ? { mirror } : {}) }, q(1));
      const s = p.parts.find((x) => x.slot === 'brass')!;
      const S = 60 / 1.352;
      let sum = 0;
      let n = 0;
      for (let i = 0; i < s.position.length; i += 3) {
        const [x, y, z] = [s.position[i]! / S, s.position[i + 1]! / S, s.position[i + 2]! / S];
        if (y > 0.88 && y < 0.97 && z > 0.02 && Math.abs(x) < 0.03) {
          sum += x;
          n++;
        }
      }
      expect(n).toBeGreaterThan(0);
      return sum / n;
    };
    expect(offset(true)).toBeCloseTo(offset(false), 3);
  });
});

describe('斷口', () => {
  it('折線不規則、只往內缺，深度落在 0.1–0.6 m（乘以比例）；同一個種子相同', () => {
    const ring = circle(16, 1);
    const f = fracture(ring, 9, 0.5);
    expect(fracture(ring, 9, 0.5)).toEqual(f);
    expect(Math.max(...f.edge)).toBeLessThanOrEqual(0.05);
    expect(Math.min(...f.edge)).toBeLessThan(-0.1);
    expect(Math.min(...f.edge)).toBeGreaterThan(-0.6);
    expect(new Set(f.edge.map((v) => v.toFixed(3))).size).toBeGreaterThan(8);
    const m = new RuinMesh();
    fractureCap(m, ring, [0, 1, 0], f);
    const [cap] = m.bake();
    expect(cap!.slot).toBe('core');
    expect(brokenRing(ring, [0, 1, 0], f).map((p) => p[1])).toEqual(f.edge.map((v) => expect.closeTo(v, 6)));
  });
});

describe('巨像', () => {
  it('四種姿態、三種狀態；細節級別的面數差距；高度等於參數（埋住的是露出的高度）', () => {
    for (const t of Object.values(RUIN_THEMES)) {
      for (const size of [12, 60, 120]) {
        const p = inspect(buildRuin({ kind: 'colossus', params: { pose: t.warden, size }, theme: t.id }, q(1)));
        expect(p.max[1]! / size, `${t.name} ${size} m`).toBeGreaterThan(0.93);
        expect(p.max[1]! / size, `${t.name} ${size} m`).toBeLessThan(1.05);
      }
      const n = LEVELS.map((d) => buildRuin({ kind: 'colossus', params: { pose: t.warden }, theme: t.id }, q(d)).triangles);
      expect(n[0]!).toBeLessThanOrEqual(600);
      expect(n[1]!).toBeGreaterThan(n[0]! * 4);
      expect(n[2]!).toBeGreaterThan(n[1]! * 2);
    }
  });

  it('detail 參數是上限：遠景指定 0 就算極致也是剪影級', () => {
    const p = buildRuin({ kind: 'colossus', params: { detail: 0 } }, q(2, 2));
    expect(p.triangles).toBeLessThanOrEqual(600);
  });

  it('每尊都有人的尺度的東西：門（暗部）與燈，大小不隨巨像放大', () => {
    for (const t of Object.values(RUIN_THEMES)) {
      const lamps = [30, 120].map((size) => {
        const s = buildRuin({ kind: 'colossus', params: { pose: t.warden, size }, theme: t.id }, q(1)).parts.find((x) => x.slot === 'lamp')!;
        let area = 0;
        for (let i = 0; i < s.index.length; i += 3) {
          const [a, b, c] = [0, 1, 2].map((k) => s.index[i + k]! * 3) as [number, number, number];
          const P = s.position;
          const [ux, uy, uz, vx, vy, vz] = [P[b]! - P[a]!, P[b + 1]! - P[a + 1]!, P[b + 2]! - P[a + 2]!, P[c]! - P[a]!, P[c + 1]! - P[a + 1]!, P[c + 2]! - P[a + 2]!];
          area += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
        }
        return area;
      });
      expect(lamps[1]!, t.name).toBeCloseTo(lamps[0]!, 1);
    }
  });
});

describe('畫質與光', () => {
  it('低畫質只提前畫會寫深度的近景，畫質切換後仍保留原有幾何', () => {
    const before = { ...RUIN_QUALITY };
    const material = new MeshBasicMaterial();
    const visuals = { material: () => material, uvTileMeters: 2 } as unknown as ConstructorParameters<typeof RuinDecor>[1];
    let decor: RuinDecor | undefined;
    try {
      setRuinQuality(QUALITY_PRESETS.low);
      decor = new RuinDecor({ id: 'order', biome: 'skyCity', decor: [
        { kind: 'arch', pos: [0, 0, 0] },
        { kind: 'arch', pos: [0, 0, -80], far: true },
      ] }, visuals);
      const snapshot = () => decor!.root.children.map((m) => [m.name, m.renderOrder]);
      const initial = snapshot();
      const triangles = decor.stats.triangles;
      expect(RUIN_DECOR_CONFIG.renderOrder).toBeLessThan(0);
      expect(initial).toContainEqual([expect.stringMatching(/:0,0$/), RUIN_DECOR_CONFIG.renderOrder]);
      expect(initial).toContainEqual([expect.stringMatching(/:far$/), 0]);
      material.transparent = true;
      decor.rebuild();
      expect(decor.root.children.every((m) => m.renderOrder === 0)).toBe(true);
      material.transparent = false;
      material.depthWrite = false;
      decor.rebuild();
      expect(decor.root.children.every((m) => m.renderOrder === 0)).toBe(true);
      material.depthWrite = true;
      setRuinQuality(QUALITY_PRESETS.medium);
      decor.rebuild();
      setRuinQuality(QUALITY_PRESETS.low);
      decor.rebuild();
      expect(snapshot()).toEqual(initial);
      expect(decor.stats.triangles).toBe(triangles);
    } finally {
      decor?.dispose();
      material.dispose();
      Object.assign(RUIN_QUALITY, before);
    }
  });

  it('decorDensity、statueDetail 生效：低畫質是剪影級與三成的小飾件；沒改變時不重建', () => {
    const before = { ...RUIN_QUALITY };
    expect(setRuinQuality(QUALITY_PRESETS.low)).toBe(true);
    expect(RUIN_QUALITY).toEqual({ detail: 0, density: 0.3 });
    expect(setRuinQuality(QUALITY_PRESETS.low)).toBe(false);
    RUIN_QUALITY.detail = before.detail;
    RUIN_QUALITY.density = before.density;
    const minor: DecorItem[] = Array.from({ length: 400 }, (_, i) => ({ kind: 'grass', pos: [i * 1.3, 0, (i % 7) * 2.1], minor: true }));
    const kept = minor.filter((d) => decorKept(d, 0.3)).length;
    expect(kept / 400).toBeGreaterThan(0.2);
    expect(kept / 400).toBeLessThan(0.4);
    expect(decorKept({ kind: 'arch', pos: [0, 0, 0] }, 0)).toBe(true);
    expect(buildRuin({ kind: 'grass' }, q(1, 2)).triangles).toBeGreaterThan(buildRuin({ kind: 'grass' }, q(1, 0.3)).triangles * 3);
  });

  it('透光的開口：穹頂缺口、斷拱與破筒拱都有；跟著擺放與鏡像變換；殼體在開口處真的沒有面', () => {
    expect(ruinGaps({ kind: 'dome', params: { gap: 0 } })).toHaveLength(1);
    expect(ruinGaps({ kind: 'dome' }).length).toBeGreaterThan(1);
    expect(ruinGaps({ kind: 'arch', params: { state: 'broken' } }).length).toBeGreaterThan(0);
    expect(ruinGaps({ kind: 'barrel' }).length).toBeGreaterThan(0);
    const [a] = decorGaps([{ kind: 'arch', params: { state: 'broken' }, pos: [10, 5, 0], rot: [0, 90, 0], scale: 2 }]);
    const [g] = ruinGaps({ kind: 'arch', params: { state: 'broken' } });
    expect(a!.pos[1]).toBeCloseTo(5 + g!.pos[1] * 2, 5);
    expect(a!.pos[2]).toBeCloseTo(-g!.pos[0] * 2, 5);
    expect(a!.size[0]).toBeCloseTo(g!.size[0] * 2, 5);
    // 缺口（+z 方向）中段：從外往圓心的線在殼體厚度內打不到石頭。
    const dome = buildRuin({ kind: 'dome', seed: 5 }, q(1));
    const blocked = (deg: number): boolean => dome.parts.filter((s) => s.slot === 'stone').some((s) => {
      const phi = 0.95;
      const [x, y, z] = [Math.sin((deg * Math.PI) / 180) * Math.cos(phi) * 10.2, Math.sin(phi) * 8.2, Math.cos((deg * Math.PI) / 180) * Math.cos(phi) * 10.2];
      for (let i = 0; i < s.position.length; i += 3) if (Math.hypot(s.position[i]! - x, s.position[i + 1]! - y, s.position[i + 2]! - z) < 0.9) return true;
      return false;
    });
    expect(blocked(180)).toBe(true);
    expect(blocked(0)).toBe(false);
  });
});
