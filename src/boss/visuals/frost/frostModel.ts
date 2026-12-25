// 霜脈的核心機體（M7-16）：一顆被冰封住的石鼓，前後各刻一張閉著眼的臉——沉眠者的模仿品；第三階段眼皮往上掀開。
//
// 受擊體和守門者同一組（Boss.ts 的 BOSS_SHAPE），外觀沿著它長：
//   八段環 → 石鼓：每張臉橫跨三個平面（額、眼、頰、嘴），像刻在塔柱上的巨臉；±X 兩面在發射器後面，是露出機體的側板
//   外甲 12 片是冰：先掉臉頰，再掉側板，最後掉額頭（每損失 25% 掉四片）
//   底座 → 下巴與結冰的側面；龍骨球 → 往下長的冰柱；四片蓋瓣 → 冰甲
// 冰晶冠與冰針環是光構（FrostBody），不在這裡。眼睛是敵方的訊號紅：打臉沒有加成，不能用弱點的琥珀色。
import type { EnemyVisualDef, PartAnim, Vec3T, VisualPart } from '@/ai/EnemyDef';
import { block, diamond, lathe, loft, plate, type PartExtra } from '@/ai/warden/parts';
import { BOSS_SHAPE } from '@/boss/Boss';
import { FLAT, RAD, arc, coreGem, emitter, four, layFlat, turned } from '@/boss/visuals/coreParts';

export const FROST_BONES = {
  tower: 'bob',
  petals: ['legFL', 'legFR', 'legBL', 'legBR'],
  emitters: ['armL', 'armR'],
  gems: ['maskL', 'maskR'],
  core: 'head',
  /** 兩張臉的四片眼皮：往上移 = 睜眼。 */
  lids: 'crown',
} as const satisfies Record<string, PartAnim | readonly PartAnim[]>;
/** 睜眼時眼皮往上多少（m）。 */
export const FROST_LID_LIFT = 0.2;

const S = BOSS_SHAPE;
const T: PartAnim = FROST_BONES.tower;
const STONE_COLD = 0x8d99a1;
const DARK = 0x1c242a;
const ICE = 0x8fb6c8;
const ICE_DEEP = 0x5f8799;
const steel: PartExtra = { color: 0x76848d, roughness: 0.5, metalness: 0.7 };
/** 八角形一面的半寬。 */
const HALF = FLAT * Math.tan(22.5 * RAD);

/** 沿著石鼓表面的座標（u = 往右繞過去幾公尺，0 = 臉的中線；朝 −Z）。 */
function on(u: number, y: number, out = 0): Vec3T {
  const k = Math.round(u / (2 * HALF));
  const l = u - k * 2 * HALF;
  const [c, s] = [Math.cos(k * 45 * RAD), Math.sin(k * 45 * RAD)];
  return [l * c + (FLAT + out) * s, y, l * s - (FLAT + out) * c];
}
/** 貼著表面的一條：每個截面 [u, y, 凸出, 厚度的一半, 高度的一半]。 */
const strip = (list: readonly (readonly [number, number, number, number, number])[], material: VisualPart['material'], anim: PartAnim, x: PartExtra = {}): VisualPart =>
  loft(list.map(([u, y, out, w, h]) => [...on(u, y, out), w, h, 2.2]), material, anim, { sides: 6, ...x });
const range = (n: number, f: (t: number) => readonly [number, number, number, number, number]): (readonly [number, number, number, number, number])[] => Array.from({ length: n + 1 }, (_, i) => f(i / n));

/** 半張臉（s = ±1）：眼、眉。 */
function eye(s: 1 | -1): VisualPart[] {
  const lids = FROST_BONES.lids;
  const u = (t: number): number => s * (0.34 + 1.44 * t);
  const fat = (t: number): number => Math.sin(Math.PI * Math.min(1, Math.max(0, t))) ** 0.7;
  const low = (t: number): number => 0.45 - 0.2 * fat(t);
  return [
    // 眼窩、眼縫（睜開後才看得到）。
    strip(range(6, (t) => [u(t), 0.42, -0.02, 0.05, 0.02 + 0.2 * fat(t)]), 'body', T, { color: 0x0c1013 }),
    strip(range(6, (t) => [u(0.12 + 0.76 * t), 0.37, 0.02, 0.05, 0.015 + 0.075 * fat(t)]), 'eye', T),
    // 眼皮與下緣一條往下彎的深線（睫毛）。
    strip(range(8, (t) => [u(t), 0.45, 0, 0.02 + 0.09 * fat(t), 0.03 + 0.22 * fat(t)]), 'mask', lids, { sides: 8 }),
    strip(range(8, (t) => [u(t), low(t), 0.05 * fat(t), 0.05, 0.028]), 'body', lids, { color: DARK, sides: 4 }),
    ...[0.2, 0.4, 0.6, 0.8].map((t) => lathe([[0.0005, -0.2], [0.03, 0]], [on(u(t), 0, 0.07)[0], low(t), on(u(t), 0, 0.07)[2]], 'crystal', lids, { sides: 4, flat: true, fine: true, color: ICE, lod: [0, 1] })),
    // 眉骨。
    strip(range(7, (t) => [s * (0.1 + 1.95 * t), 0.86 + 0.13 * Math.sin(Math.PI * (0.18 + 0.72 * t)), 0.02, 0.05 + 0.03 * Math.sin(Math.PI * t), 0.06 * (1 - 0.5 * t)]), 'mask', T),
    // 法令紋：從鼻翼往下的一道淺溝。
    strip(range(4, (t) => [s * (0.32 + 0.34 * t), -0.02 - 0.36 * t, 0, 0.03, 0.022]), 'body', T, { color: DARK, sides: 4, lod: [0, 1] }),
  ];
}

/** 一張臉（朝 −Z）。 */
function face(): VisualPart[] {
  const z = -FLAT;
  return [
    ...eye(1),
    ...eye(-1),
    // 鼻。
    loft([[0, 0.98, z - 0.01, 0.06, 0.05, 2.2], [0, 0.5, z - 0.05, 0.08, 0.07, 2.2], [0, 0.06, z - 0.08, 0.16, 0.1, 2.2], [0, -0.06, z - 0.04, 0.2, 0.07, 2.2]], 'mask', T, { sides: 7 }),
    // 閉著的嘴：上唇、下唇、中間一條線，嘴角微微往上。
    strip(range(6, (t) => [-0.62 + 1.24 * t, -0.3 + 0.09 * (2 * t - 1) ** 2, 0.01, 0.055 * Math.sin(Math.PI * (0.1 + 0.8 * t)), 0.05 * Math.sin(Math.PI * (0.1 + 0.8 * t))]), 'mask', T),
    strip(range(6, (t) => [-0.5 + 1.0 * t, -0.43 + 0.09 * (2 * t - 1) ** 2, 0.01, 0.065 * Math.sin(Math.PI * (0.1 + 0.8 * t)), 0.06 * Math.sin(Math.PI * (0.1 + 0.8 * t))]), 'mask', T),
    strip(range(6, (t) => [-0.66 + 1.32 * t, -0.365 + 0.1 * (2 * t - 1) ** 2, 0.03, 0.035, 0.014]), 'body', T, { color: DARK, sides: 4 }),
    // 下巴：貼在底座的正面。
    plate([[-1.2, 0.42], [1.2, 0.42], [1.05, 0.02], [0.52, -0.43], [-0.52, -0.43], [-1.05, 0.02]], [0, S.baseY, -S.baseHalf[2] - 0.03], 'mask', T, { thickness: 0.14, bevel: 0.05 }),
// 額頭正中的一道縫：平常閉著眼，只有這裡透出一點敵意。
    strip(range(4, (t) => [-0.34 + 0.68 * t, 1.12 + 0.05 * Math.sin(Math.PI * t), 0.02, 0.03, 0.02]), 'seam', T, { sides: 4, lod: [0, 2] }),
  ];
}

/** 一片冰甲：上緣參差。w、h = 寬高；seed 決定缺口。 */
function icePlate(y: number, w: number, h: number, seed: number): VisualPart {
  const n = 5;
  const top = Array.from({ length: n + 1 }, (_, i): [number, number] => [w / 2 - (w * i) / n, h / 2 - ((i * 7 + seed * 3) % 4) * 0.045]);
  return plate([[-w / 2 + 0.06, -h / 2], [w / 2 - 0.1, -h / 2], [w / 2, -h / 2 + 0.12], ...top, [-w / 2, -h / 2 + 0.1]], [0, y, -FLAT - 0.035], 'plate', T, { thickness: 0.13, bevel: 0.03 });
}

/** 發射器後面的側板：露出來的機體與紅縫。 */
function side(): VisualPart[] {
  const z = -FLAT;
  return [
    block([1.3, 1.7, 0.05], [0, 0.42, z - 0.005], 'body', T, { color: 0x20272c, metalness: 0.2 }),
    ...[-0.3, 0, 0.3].map((x) => block([0.045, 1.4, 0.05], [x, 0.42, z - 0.035], 'seam', T, { lod: [0, 2] })),
  ];
}

/** 冰甲蓋瓣（閉合姿勢）：一塊從中央裂開的冰，稜線朝外。 */
function petal(i: number): VisualPart[] {
  const anim = FROST_BONES.petals[i]!;
  const phi = 45 + i * 90;
  const R = S.hingeRadius + 0.06;
  const h = 43.5;
  const y = S.petalY + (i % 2) * 0.03;
  const ridge = (deg: number, r0: number, r1: number, w: number): VisualPart => {
    const [c, s] = [Math.cos(deg * RAD), Math.sin(deg * RAD)];
    // 稜線：沿徑向的一條三角形的冰。
    return turned(loft([[r0 * c, y + 0.08, r0 * s, w * 0.4, 0.04, 2], [((r0 + r1) / 2) * c, y + 0.11, ((r0 + r1) / 2) * s, w, 0.07, 2], [r1 * c, y + 0.07, r1 * s, w * 0.5, 0.03, 2]], 'crystal', anim, { sides: 4, flat: true, color: 0xb6d2de, roughness: 0.3 }), -phi);
  };
  return [
    layFlat(plate([[0.1, 0], ...arc(R, -h, h, 8)], [0, 0, y], 'crystal', anim, { thickness: 0.2, bevel: 0.05, color: ICE, roughness: 0.35 }), phi),
    layFlat(plate([...arc(R - 0.02, -h + 3, h - 3, 8), ...arc(R - 0.12, h - 3, -h + 3, 8)], [0, 0, y + 0.09], 'trim', anim, { thickness: 0.05, ...steel }), phi),
    ridge(0, 0.35, 1.85, 0.09), ridge(-24, 0.7, 1.8, 0.07), ridge(22, 0.6, 1.75, 0.07),
    turned(block([1.1, 0.04, 0.09], [1.1, y - 0.11, 0], 'seam', anim), -phi),
  ];
}

/** 冰柱：從 at 往下，尖端朝下。 */
const icicle = (at: Vec3T, len: number, r: number, tilt: Vec3T = [0, 0, 0]): VisualPart => lathe([[0.0005, -len], [r * 0.6, -len * 0.5], [r, 0]], at, 'crystal', T, { sides: 5, flat: true, color: ICE, rot: tilt, lod: [0, 2] });

function parts(): VisualPart[] {
  const cheeks = [45, 135, 225, 315];
  const flanks = [90, 270];
  const box = S.baseHalf[0];
  return [
    // ── 外甲（順序 = 掉落的順序）：臉頰、側板、額頭。
    ...cheeks.map((d, i) => turned(icePlate(-0.24, 1.42, 0.6, i), d)),
    ...flanks.flatMap((d, i) => [turned(icePlate(-0.05, 1.56, 0.92, i + 4), d), turned(icePlate(0.92, 1.56, 0.86, i + 6), d)]),
    ...cheeks.map((d, i) => turned(icePlate(1.17, 1.6, 0.4, i + 8), d)),
    // ── 石鼓、杯口、晶核座。
    lathe([[2.14, -0.6], [2.38, -0.5], [2.38, 1.33], [2.3, 1.42], [1.72, 1.42], [1.6, 0.7], [1.3, -0.2], [0.02, -0.4]], [0, 0, 0], 'mask', T, { sides: 8, flat: true, color: 0x7d8a93 }),
    lathe([[2.4, 1.32], [2.44, 1.36], [2.44, 1.43], [2.38, 1.46], [1.7, 1.46], [1.7, 1.4]], [0, 0, 0], 'trim', T, { sides: 8, flat: true, ...steel }),
    // 底座、底面的冰與霜紋。
    block([box * 2, S.baseHalf[1] * 2, S.baseHalf[2] * 2], [0, S.baseY, 0], 'body', T, { bevel: 0.06, color: 0x4a565e, metalness: 0.05, roughness: 0.85 }),
    ...[90, 270].map((d) => turned(plate([[-1.3, 0.38], [1.3, 0.38], [1.36, -0.05], [0.9, -0.4], [0.3, -0.28], [-0.4, -0.42], [-1.1, -0.2]], [0, S.baseY, -box - 0.03], 'crystal', T, { thickness: 0.12, bevel: 0.04, color: ICE_DEEP, roughness: 0.4 }), d)),
    lathe([[0.9, -0.24], [1.34, -0.1], [1.46, 0.02]], [0, S.baseY - S.baseHalf[1], 0], 'crystal', T, { sides: 8, flat: true, color: ICE_DEEP, roughness: 0.4 }),
    ...four(0, [icicle([-0.95, S.baseY - 0.42, -1.4], 0.42, 0.09), icicle([0.55, S.baseY - 0.42, -1.42], 0.3, 0.075), icicle([1.25, S.baseY - 0.42, -1.3], 0.5, 0.1)]),
    // 龍骨：往下長的大冰柱，旁邊幾根短的。
    lathe([[0.0005, -3.3], [0.2, -2.86], [0.5, -2.5], [0.8, -2.12], [0.83, -1.8], [0.74, -1.5], [0.95, -1.38]], [0, 0, 0], 'crystal', T, { sides: 7, flat: true, color: ICE, roughness: 0.3 }),
    ...[20, 95, 165, 240, 310].map((d, i) => turned(lathe([[0.0005, -0.95 - (i % 3) * 0.18], [0.13, -0.45], [0.19, 0]], [0, -1.42, -0.62], 'crystal', T, { sides: 5, flat: true, color: ICE_DEEP, rot: [-9, 0, 0], lod: [0, 2] }), d)),
    diamond([0.2, 0.42, 0.2], [0, -2.2, -0.62], 'seam', T, { lod: [0, 1] }),
    ...[0, 180].flatMap((d) => face().map((p) => turned(p, d))),
    ...flanks.flatMap((d) => side().map((p) => turned(p, d))),
    ...[0, 1, 2, 3].flatMap(petal),
    ...emitter(0, FROST_BONES.emitters[0], FROST_BONES.gems[0], steel),
    ...emitter(1, FROST_BONES.emitters[1], FROST_BONES.gems[1], steel),
    coreGem(FROST_BONES.core),
  ];
}

export const FROST_CORE: EnemyVisualDef = {
  bodyColor: DARK,
  trimColor: 0x76848d,
  plateColor: 0xa6c4d2,
  plateFinish: [0.36, 0.05],
  focus: [0, 0.4, 0],
  parts: parts().map((p) => (p.material === 'mask' && p.color === undefined ? { ...p, color: STONE_COLD } : p)),
};
/** 外甲片數（每掉一批四片）。 */
export const FROST_PLATES = 12;

/** 落冰：天上掉下來的大冰晶（長軸 Y，尖端朝下；長約 3 m）。 */
export const FROST_ICICLE: EnemyVisualDef = {
  bodyColor: DARK,
  trimColor: 0x76848d,
  plateColor: 0xa6c4d2,
  parts: [
    lathe([[0.0005, -1.5], [0.24, -0.7], [0.42, 0.2], [0.34, 0.8], [0.0005, 1.3]], [0, 0, 0], 'crystal', 'none', { sides: 6, flat: true, color: 0xa9cad8, roughness: 0.3 }),
    ...[30, 150, 270].map((d, i) => turned(lathe([[0.0005, -0.7], [0.15, -0.1], [0.0005, 0.6]], [0, 0.35 + i * 0.14, -0.34], 'crystal', 'none', { sides: 5, flat: true, color: ICE_DEEP, rot: [-14, 0, 0] }), d)),
  ],
};
