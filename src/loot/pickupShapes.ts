// 拾取物的外型（M7-20）：彈藥 = 彈匣、晶幣 = 菱形幣、修復球 = 六角球。原點在中心，單位 m。
// 用遺跡的網格工具捏（受光部分用頂點色，發光部分乘上拾取物的顏色），輪廓在 5 m 外仍分得出來。
import { boxOf, circle, frame, loft, plainBox, toFrame, type RuinMesh, type V2, type V3 } from '@/world/ruins/mesh';
import type { PropShape } from '@/world/PropBatch';

/** 往前彎的彈匣：底板、匣身、露出的兩發子彈與側面的觀察窗。 */
function magazine(m: RuinMesh): void {
  const at = (t: number): { f: ReturnType<typeof frame> } => ({ f: frame([0, -0.2 + t * 0.36, 0.05 * (1 - t) * (1 - t)], 0, 14 * (1 - t)) });
  const ring = (t: number, hx: number, hz: number): V3[] => {
    const { f } = at(t);
    return [toFrame(f, -hx, 0, -hz), toFrame(f, hx, 0, -hz), toFrame(f, hx, 0, hz), toFrame(f, -hx, 0, hz)];
  };
  loft(m, 'steel', [ring(0, 0.058, 0.115), ring(0.12, 0.058, 0.115), ring(0.12, 0.048, 0.1), ring(0.5, 0.048, 0.1), ring(1, 0.046, 0.098)], { crease: 20 });
  for (const s of [-1, 1]) for (const y of [0.32, 0.56, 0.8]) {
    const { f } = at(y);
    plainBox(m, 'molten', [s > 0 ? 0.044 : -0.054, -0.028, -0.07], [s > 0 ? 0.054 : -0.044, 0.028, 0.07], f);
  }
  // 匣口露出的子彈。
  for (const x of [-0.02, 0.022]) {
    const rings = ([[0.02, -0.075], [0.02, 0.03], [0.004, 0.1]] as V2[]).map(([r, z]) => circle(6, r, { o: [x, 0.19 + x * 0.5, z], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] }));
    loft(m, 'brass', rings, { crease: 60 });
  }
  plainBox(m, 'lamp', [-0.046, 0.158, -0.098], [0.046, 0.17, 0.098]);
}

/** 菱形幣：厚厚的菱形框、中央鏤空、嵌一片發光的小菱形。 */
function coin(m: RuinMesh): void {
  const rhomb = (r: number, z: number): V3[] => [[r * 0.72, 0, z], [0, r, z], [-r * 0.72, 0, z], [0, -r, z]];
  loft(m, 'brass', [rhomb(0.105, 0.026), rhomb(0.17, 0.022), rhomb(0.17, -0.022), rhomb(0.105, -0.026)], { crease: 20, capA: false, capB: false });
  loft(m, 'molten', [rhomb(0.09, -0.016), rhomb(0.09, 0.016)], { crease: 20 });
  for (const z of [0.024, -0.03]) loft(m, 'lamp', [rhomb(0.142, z), rhomb(0.128, z + 0.006), rhomb(0.118, z)], { crease: 20, capA: false, capB: false });
}

/** 六角球：上下兩片六角蓋與中間三道箍，縫裡透光。 */
function orb(m: RuinMesh): void {
  const R = 0.17;
  const ring = (y: number, r: number): V3[] => circle(6, r, undefined, 0.5, y);
  loft(m, 'molten', [ring(-0.105, 0.09), ring(-0.05, 0.135), ring(0.05, 0.135), ring(0.105, 0.09)], { crease: 10 });
  for (const s of [-1, 1]) loft(m, 'plate', [ring(s * 0.062, R * 0.94), ring(s * 0.112, R * 0.7), ring(s * 0.15, R * 0.36)], { crease: 10 });
  loft(m, 'steel', [ring(-0.02, R), ring(0.02, R), ring(0.02, R * 0.84), ring(-0.02, R * 0.84), ring(-0.02, R)], { crease: 10, capA: false, capB: false });
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) / 6) * Math.PI * 2;
    const f = frame([Math.cos(a) * R * 0.88, 0, -Math.sin(a) * R * 0.88], (a * 180) / Math.PI);
    boxOf(m, 'steel', [-0.012, -0.075, -0.014], [0.014, 0.075, 0.014], { frame: f, bevel: 0 });
  }
}

export const PICKUP_SHAPES: Readonly<Record<'ammo' | 'credits' | 'orb', PropShape>> = { ammo: magazine, credits: coin, orb };
