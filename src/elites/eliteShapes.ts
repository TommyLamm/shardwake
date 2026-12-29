// 精英詞綴的象徵物（M7-20）：九種詞綴各有一件看得出輪廓的東西掛在身上，取代原本的色環。名牌與圖示用同一個圖形（ui/icons.ts）。
//   迅捷 腳踝小翼　堅甲 雙肩塔盾　再生 纏繞的藤　反射護盾 繞身鏡片（EliteFx）　死亡爆炸 胸口的燃燒陶罐
//   電磁脈衝 頭後分岔天線　分裂 左右各半張面具　狂暴 頭後的角面具（血量低時碎開）　傳送 腳下的碎環
// 座標是敵人的本地座標（正面 −Z、原點在腳底；飛行的原點在中心）。只有外觀：沒有碰撞，也不擋住弱點（tests/elite-symbols.test.ts 逐一射線檢查）。
import type { AffixSlots, EnemyDef } from '@/ai/EnemyDef';
import type { EliteAffixId } from '@/elites/EliteAffixes';
import { circle, IDENTITY, lathe, loft, toFrame, tube, type Frame, type RuinMesh, type RuinSlot, type V2, type V3 } from '@/world/ruins/mesh';
import { arcBar } from '@/world/ruins/station';
import { propGeometry, type PropGeometry } from '@/world/PropBatch';

export type EliteShape = 'wingL' | 'wingR' | 'towerL' | 'towerR' | 'vine' | 'pot' | 'flame' | 'fork' | 'halfL' | 'halfR' | 'mask' | 'shardL' | 'shardR' | 'ring';

/** 一塊有厚度的板：輪廓（逆時針，正面朝 +Z）往後推 d，中央鼓起 dome。 */
function slab(m: RuinMesh, slot: RuinSlot, f: Frame, pts: readonly V2[], d: number, dome = 0.3): void {
  const cx = pts.reduce((n, p) => n + p[0], 0) / pts.length;
  const cy = pts.reduce((n, p) => n + p[1], 0) / pts.length;
  const ring = (k: number, z: number): V3[] => pts.map(([x, y]) => toFrame(f, cx + (x - cx) * k, cy + (y - cy) * k, z));
  loft(m, slot, [ring(0.94, -d), ring(1, -d * 0.6), ring(1, 0), ring(0.72, d * dome)], { crease: 20 });
}

/** 沿一串點貼在正面的細條。 */
function trace(m: RuinMesh, slot: RuinSlot, f: Frame, pts: readonly V2[], w: number, z: number): void {
  tube(m, slot, pts.map(([x, y]) => toFrame(f, x, y, z)), w, 4);
}

/** 腳踝小翼：三片往後上方掃的羽，外緣發光。s = 左右。 */
function wing(m: RuinMesh, s: number): void {
  for (const [i, len, up] of [[0, 1.12, 0.92], [1, 0.95, 0.5], [2, 0.7, 0.14]] as const) {
    const root: V3 = [0, 0.02 + i * -0.03, 0.02 * i];
    const tip: V3 = [s * len * 0.62, up, len * 0.62];
    const at = (t: number, w: number, lift: number): V3 => [root[0] + (tip[0] - root[0]) * t + s * 0.05 * lift, root[1] + (tip[1] - root[1]) * t + w, root[2] + (tip[2] - root[2]) * t + 0.03 * lift];
    const ring = (t: number, h: number): V3[] => [at(t, h, 0), at(t, 0, 0.6), at(t, -h, 0), at(t, 0, -0.6)];
    loft(m, 'core', s > 0 ? [ring(0, 0.06), ring(0.35, 0.17), ring(0.75, 0.12), ring(1, 0.008)] : [ring(0, 0.06).reverse(), ring(0.35, 0.17).reverse(), ring(0.75, 0.12).reverse(), ring(1, 0.008).reverse()], { crease: 30 });
    tube(m, 'molten', [at(0.1, 0.09, 0), at(0.4, 0.175, 0), at(0.75, 0.13, 0), at(1, 0.012, 0)], (t) => 0.034 * (1 - 0.6 * t), 4);
  }
}

/** 塔盾：高而方的盾片，外面疊兩層小甲片；原點在肩，往外側掛。 */
function tower(m: RuinMesh, s: number): void {
  // 正面朝外側（±X）略偏前。
  const f: Frame = { o: [s * 0.2, 0, 0], x: [s * 0.5, 0, s > 0 ? 0.866 : -0.866], y: [0, 1, 0], z: [s * 0.866, 0, -0.5] };
  if (s > 0) f.x = [-0.5, 0, -0.866];
  else f.x = [-0.5, 0, 0.866];
  const out: V2[] = [[-0.27, -0.62], [0, -0.74], [0.27, -0.62], [0.3, 0.34], [0.15, 0.46], [-0.15, 0.46], [-0.3, 0.34]];
  slab(m, 'brass', f, out, 0.07, 0.5);
  for (const [y, w, z] of [[0.12, 0.2, 0.05], [-0.22, 0.17, 0.06], [-0.5, 0.11, 0.06]] as const) slab(m, 'steel', { ...f, o: toFrame(f, 0, y, z) }, [[-w, -0.15], [0, -0.2], [w, -0.15], [w, 0.13], [-w, 0.13]], 0.04, 0.6);
  trace(m, 'molten', f, [...out, out[0]!], 0.02, 0.005);
}

/** 藤：兩條從腳邊繞到肩下的藤，長著尖葉與發光的芽。半徑、高度都是 1，外面再縮放。 */
function vine(m: RuinMesh): void {
  for (const [start, turns] of [[0.3, 1.35], [3.5, 1.35]] as const) {
    const at = (t: number, r: number): V3 => {
      const a = start + t * turns * Math.PI * 2;
      return [Math.sin(a) * r, t, Math.cos(a) * r];
    };
    tube(m, 'leaf', Array.from({ length: 19 }, (_, i) => at(i / 18, 1 + 0.06 * Math.sin(i * 1.9))), (t) => 0.1 - 0.055 * t, 5, { crease: 60 });
    for (let i = 1; i < 8; i++) {
      const t = i / 8;
      const p = at(t, 1.02);
      const q = at(t + 0.02, 1.65);
      const mid = at(t + 0.035, 1.34);
      // 尖葉。
      loft(m, 'snow', [[[p[0], p[1] - 0.012, p[2]], [p[0], p[1] + 0.012, p[2]], [p[0] * 1.02, p[1], p[2] * 1.02]], [[mid[0], mid[1] - 0.075, mid[2]], [mid[0], mid[1] + 0.055, mid[2]], [mid[0] * 1.05, mid[1], mid[2] * 1.05]], [[q[0], q[1] - 0.003, q[2]], [q[0], q[1] + 0.003, q[2]], [q[0] * 1.003, q[1], q[2] * 1.003]]] as V3[][], { crease: 20 });
      if (i % 2) lathe(m, 'molten', [[0.01, -0.05], [0.11, 0], [0.01, 0.06]], 5, { frame: { ...IDENTITY, o: at(t - 0.04, 1.12) } });
    }
  }
}

/** 陶罐：鼓腹、窄口，腹上一圈火紋裂縫。原點在罐心。 */
function pot(m: RuinMesh): void {
  lathe(m, 'brass', [[0.1, -0.27], [0.2, -0.22], [0.29, -0.06], [0.26, 0.1], [0.15, 0.18], [0.19, 0.25], [0.15, 0.26], [0.1, 0.2]], 10, { crease: 50 });
  const zig = Array.from({ length: 13 }, (_, i): V3 => {
    const a = (i / 12) * Math.PI * 2;
    const y = i % 2 ? 0.05 : -0.1;
    const r = 0.283 - (y > 0 ? 0.012 : 0.012);
    return [Math.sin(a) * r, y, Math.cos(a) * r];
  });
  tube(m, 'molten', zig, 0.022, 4);
}

/** 罐口的火：往上的尖葉；原點在罐口。 */
function flame(m: RuinMesh): void {
  for (const [a, r, h, off, slot] of [[0, 0.13, 0.5, 0, 'molten'], [1.1, 0.08, 0.3, 0.11, 'lamp'], [3.2, 0.085, 0.34, 0.1, 'lamp'], [5.1, 0.075, 0.26, 0.11, 'lamp']] as const) {
    const ring = (k: number, y: number, dx: number): V3[] => circle(6, r * k, IDENTITY, a, y).map(([x, yy, z]) => [x + Math.sin(a) * off + dx, yy, z + Math.cos(a) * off]);
    loft(m, slot, [ring(0.5, -0.04, 0), ring(1, h * 0.2, 0.01), ring(0.7, h * 0.55, -0.03), ring(0.03, h, 0.04)], { crease: 60 });
  }
}

/** 分岔天線：一根桿分成兩支往外彎的叉，叉尖發光。原點在頭後。 */
function fork(m: RuinMesh): void {
  tube(m, 'steel', [[0, -0.35, 0.06], [0, 0.12, 0.02]], 0.05, 6);
  arcBar(m, 'steel', { ...IDENTITY, o: [0, 0.14, 0.02] }, 0.1, 0.05, -0.04, 0.04, 0, 360, 10);
  for (const s of [-1, 1]) {
    const pts: V3[] = [[s * 0.06, 0.2, 0.02], [s * 0.34, 0.42, 0], [s * 0.42, 0.72, -0.02], [s * 0.3, 1.02, -0.02]];
    tube(m, 'steel', pts, (t) => 0.052 - 0.022 * t, 6, { crease: 60 });
    tube(m, 'steel', [[s * 0.38, 0.55, 0], [s * 0.62, 0.72, 0], [s * 0.66, 0.92, 0]], (t) => 0.036 - 0.016 * t, 5, { crease: 60 });
    for (const [x, y, r] of [[0.29, 1.07, 0.075], [0.665, 0.96, 0.055]] as const) lathe(m, 'molten', [[0.004, -r], [r, 0], [0.004, r * 1.7]], 5, { frame: { ...IDENTITY, o: [s * x, y, -0.02] } });
  }
}

/** 面具的半邊輪廓（中線在 x = 0，往 +X；逆時針）。 */
const HALF: readonly V2[] = [[0, -0.46], [0.16, -0.38], [0.28, -0.14], [0.33, 0.14], [0.26, 0.36], [0, 0.44]];
const mirrored = (pts: readonly V2[], s: number): V2[] => (s > 0 ? [...pts] : pts.map(([x, y]): V2 => [-x, y]).reverse());
/** 面具的正面朝 −Z：x 反向。 */
const MASK_FACE: Frame = { o: [0, 0, 0], x: [-1, 0, 0], y: [0, 1, 0], z: [0, 0, -1] };

/** 半張面具：中線是斷口（發光的鋸齒邊），一隻眼。 */
function half(m: RuinMesh, s: number): void {
  // 畫面上左右由 MASK_FACE 反過來，所以輪廓也反過來：s > 0 = 敵人的右側（+X）。
  const k = -s;
  const f = MASK_FACE;
  slab(m, 'core', f, mirrored(HALF, k), 0.06, 0.9);
  trace(m, 'shade', f, [[k * 0.07, 0.08], [k * 0.15, 0.12], [k * 0.24, 0.07]], 0.036, 0.055);
  trace(m, 'molten', f, [[0, -0.46], [k * 0.05, -0.3], [-k * 0.02, -0.15], [k * 0.05, 0], [-k * 0.02, 0.16], [k * 0.05, 0.3], [0, 0.44]], 0.034, 0.02);
}

/** 狂暴的角面具（完整）：兩支往上彎的角、皺眉的眼、尖齒；shards 是碎開後的左右兩塊。 */
function horned(m: RuinMesh, side: 0 | 1 | -1): void {
  const f = MASK_FACE;
  for (const s of side === 0 ? [-1, 1] : [side]) {
    const k = -s;
    slab(m, 'core', f, mirrored(HALF.map(([x, y]): V2 => [x * 1.15, y * 0.92]), k), 0.07, 0.8);
    tube(m, 'steel', [[s * 0.24, 0.3, 0], [s * 0.46, 0.44, 0.02], [s * 0.52, 0.72, 0]], (t) => 0.085 * (1 - 0.92 * t), 6, { crease: 60 });
    trace(m, 'molten', f, [[k * 0.05, 0.02], [k * 0.28, 0.16]], 0.036, 0.055);
    for (const x of [0.06, 0.16]) loft(m, 'snow', [[[-0.035, -0.22], [0.035, -0.22], [0, -0.2]], [[-0.004, -0.37], [0.004, -0.37], [0, -0.365]]].map((r, i) => r.map(([a, b]) => toFrame(f, k * x + a!, b!, i ? 0.075 : 0.055))) as V3[][], { crease: 10 });
    if (side !== 0) {
      // 碎開：斷口與往外爬的紅縫。
      trace(m, 'molten', f, [[0, -0.42], [k * 0.05, -0.26], [-k * 0.02, -0.1], [k * 0.06, 0.06], [-k * 0.01, 0.22], [0, 0.4]], 0.045, 0.02);
      trace(m, 'molten', f, [[k * 0.05, 0.06], [k * 0.18, -0.06], [k * 0.22, -0.2], [k * 0.32, -0.12]], 0.026, 0.06);
      trace(m, 'molten', f, [[k * 0.02, 0.24], [k * 0.16, 0.28], [k * 0.24, 0.36]], 0.024, 0.055);
    }
  }
}

/** 腳下的碎環：六塊往上翹的碎晶繞成一圈，留著缺口。半徑 1。 */
function ring(m: RuinMesh): void {
  for (let i = 0; i < 6; i++) {
    const a0 = (i / 6) * Math.PI * 2 + 0.1;
    const a1 = a0 + 0.72 - (i % 3) * 0.13;
    const at = (a: number, r: number, y: number): V3 => [Math.sin(a) * r, y, Math.cos(a) * r];
    const h = 0.12 + 0.05 * (i % 3);
    const sect = (a: number, k: number): V3[] => [at(a, 1 - 0.09 * k, h - 0.05 * k), at(a, 1, h + 0.16 * k), at(a, 1 + 0.09 * k, h - 0.05 * k)];
    loft(m, 'shade', [sect(a0, 0.12), sect(a0 + (a1 - a0) * 0.35, 1), sect(a0 + (a1 - a0) * 0.7, 0.8), sect(a1, 0.06)], { crease: 15 });
    tube(m, 'molten', [at(a0, 1, h + 0.03), at(a0 + (a1 - a0) * 0.35, 1, h + 0.17), at(a0 + (a1 - a0) * 0.7, 1, h + 0.14), at(a1, 1, h + 0.02)], 0.028, 4);
  }
}

export function eliteGeometries(): Record<EliteShape, PropGeometry> {
  const g = propGeometry;
  return {
    wingL: g((m) => wing(m, -1), { core: 0x8f9aa0 }), wingR: g((m) => wing(m, 1), { core: 0x8f9aa0 }),
    towerL: g((m) => tower(m, -1), { brass: 0x7c6540, steel: 0x9a8254 }), towerR: g((m) => tower(m, 1), { brass: 0x7c6540, steel: 0x9a8254 }),
    vine: g(vine, { leaf: 0x46602f, snow: 0x7d9a4c }),
    pot: g(pot, { brass: 0x8d4a2c }), flame: g(flame),
    fork: g(fork, { steel: 0x59626b }),
    halfL: g((m) => half(m, -1)), halfR: g((m) => half(m, 1)),
    mask: g((m) => horned(m, 0), { core: 0x8e857a }), shardL: g((m) => horned(m, -1), { core: 0x6f675e }), shardR: g((m) => horned(m, 1), { core: 0x6f675e }),
    ring: g(ring),
  };
}

/** 一件象徵物的位置（敵人本地座標，還沒乘精英的大小倍率）與縮放。 */
export interface SymbolPart {
  shape: EliteShape;
  at: V3;
  scale: V3;
}

/** 罐子掛在哪裡：各種身形的胸口（不擋弱點）。 */
function potAt(def: EnemyDef): V3 {
  const id = def.id.toLowerCase();
  const m = def.movement;
  if (id.includes('hound')) return [0, 0.42, -0.62];
  if (id.includes('bulwark')) return [0, 1.15, -0.95];
  if (id.includes('longsight')) return [0, 1.3, -0.42];
  if (def.locomotion === 'flying') return id === 'weaver' ? [0, 0.02, -0.72] : [0, -0.42, 0.05];
  return [0, m.height * 0.5, -0.42];
}

/** 身形大小（m）：象徵物依它縮放；1 = 哨兵。 */
export function symbolSize(def: EnemyDef): number {
  const m = def.movement;
  return Math.min(1.35, Math.max(0.72, def.locomotion === 'flying' ? m.radius * 1.7 : 0.4 + m.height * 0.32));
}

/** 詞綴 → 要掛的象徵物（反射護盾由 EliteFx 畫，這裡是空的）。 */
export function symbolParts(def: EnemyDef, id: EliteAffixId, slots: Readonly<AffixSlots>): SymbolPart[] {
  const k = symbolSize(def);
  const m = def.movement;
  const flying = def.locomotion === 'flying';
  const [lo, hi] = flying ? [-m.radius, m.radius] : [0, m.height];
  const u: V3 = [k, k, k];
  const c = slots.crown;
  // 四足的弱點在背上：盾片往下掛、天線改插在尾端、面具再高一點，讓背上露出來。
  const low = !flying && m.height < 1.35;
  const sy = low ? -0.42 : 0;
  switch (id) {
    case 'swift': {
      const y = flying ? 0 : 0.24;
      const x = Math.max(0.26, m.radius * (flying ? 0.85 : 0.55));
      return [{ shape: 'wingL', at: [-x, y, 0], scale: u }, { shape: 'wingR', at: [x, y, 0], scale: u }];
    }
    case 'armored':
      return [
        { shape: 'towerL', at: [slots.shoulderL[0] - 0.12, slots.shoulderL[1] + sy, slots.shoulderL[2]], scale: u },
        { shape: 'towerR', at: [slots.shoulderR[0] + 0.12, slots.shoulderR[1] + sy, slots.shoulderR[2]], scale: u },
      ];
    case 'regen': {
      const r = m.radius * (flying ? 1.15 : 1.12) + 0.06;
      return [{ shape: 'vine', at: [0, lo + (flying ? m.radius * 0.6 : 0.06), 0], scale: [r, (hi - lo) * (flying ? 0.55 : 0.72), r] }];
    }
    case 'volatile': {
      const p = potAt(def);
      return [{ shape: 'pot', at: p, scale: u }, { shape: 'flame', at: [p[0], p[1] + 0.24 * k, p[2]], scale: [k, k * 0.85, k] }];
    }
    case 'emp':
      return [{ shape: 'fork', at: low ? [0, m.height * 0.86, m.radius + 0.12] : [c[0], c[1] - 0.05, c[2] + 0.1], scale: u }];
    case 'splitter': {
      const x = m.radius + 0.42 * k + 0.12;
      const y = lo + (hi - lo) * 0.62;
      return [{ shape: 'halfL', at: [-x, y, -0.05], scale: [k * 1.15, k * 1.15, k * 1.15] }, { shape: 'halfR', at: [x, y, -0.05], scale: [k * 1.15, k * 1.15, k * 1.15] }];
    }
    case 'berserk': {
      const at: V3 = [c[0], c[1] + (low ? 0.52 : 0.42) * k, c[2] + 0.12];
      return [{ shape: 'mask', at, scale: u }, { shape: 'shardL', at, scale: u }, { shape: 'shardR', at, scale: u }];
    }
    case 'blink': {
      const r = m.radius * 1.35 + 0.28;
      return [{ shape: 'ring', at: [0, lo + (flying ? -0.2 : 0), 0], scale: [r, 1, r] }];
    }
    case 'reflect':
      return [];
  }
}
