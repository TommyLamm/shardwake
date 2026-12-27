// 鑄核巨像的核心機體（M7-16）：一座自己站起來的熔爐——前後各一張鍛者的面具，面具就是爐柵，柵後是火光。
//
// 受擊體和其他 Boss 同一組（Boss.ts 的 BOSS_SHAPE），外觀沿著它長：
//   八段環 → 生鐵爐膛：每張臉橫跨三個平面（額前砧角、爐柵、鼻脊）；±X 兩面在發射器後面，是鉚接的側板與通風縫
//   外甲 12 片 = 披在肩上、還沒做完的甲片（胚料的顏色、邊緣沒修）：先掉臉頰，再掉側板，最後掉額頭
//   底座 → 疊三層的鐵鬚；龍骨球 → 坩堝；四片蓋瓣 → 厚甲爐蓋
// 三根專用骨頭：爐柵（第三階段落下）、鎖鏈（護盾期纏著，換到第二階段時崩斷）。
// 爐火用 ember（暗熔金、會流動），不是訊號紅；柵後的眼縫是 eye，只有出手才亮。
import type { EnemyVisualDef, PartAnim, Vec3T, VisualPart } from '@/ai/EnemyDef';
import { block, lathe, loft, plate, ring, type PartExtra } from '@/ai/warden/parts';
import { BOSS_SHAPE } from '@/boss/Boss';
import { FLAT, RAD, arc, coreGem, emitter, four, layFlat, turned } from '@/boss/visuals/coreParts';

export const CAST_BONES = {
  tower: 'bob',
  petals: ['legFL', 'legFR', 'legBL', 'legBR'],
  emitters: ['armL', 'armR'],
  gems: ['maskL', 'maskR'],
  core: 'head',
  /** 兩面爐柵。 */
  grate: 'crown',
  /** 護盾期纏著的鎖鏈。 */
  chains: 'spin',
} as const satisfies Record<string, PartAnim | readonly PartAnim[]>;

const S = BOSS_SHAPE;
const T: PartAnim = CAST_BONES.tower;
const COAL = 0x2a2624;
const CAST_IRON = 0x4a4340;
const RAW = 0x7a6c60;
const iron: PartExtra = { color: 0x5c5048, roughness: 0.55, metalness: 0.65 };
const HALF = FLAT * Math.tan(22.5 * RAD);

/** 沿著爐膛表面的座標（u = 往右繞過去幾公尺，0 = 臉的中線；朝 −Z）；rot = 那一面的轉角。 */
function on(u: number, y: number, out = 0): Vec3T {
  const k = Math.round(u / (2 * HALF));
  const l = u - k * 2 * HALF;
  const [c, s] = [Math.cos(k * 45 * RAD), Math.sin(k * 45 * RAD)];
  return [l * c + (FLAT + out) * s, y, l * s - (FLAT + out) * c];
}
const yawAt = (u: number): number => -45 * Math.round(u / (2 * HALF));
const strip = (list: readonly (readonly [number, number, number, number, number])[], material: VisualPart['material'], anim: PartAnim, x: PartExtra = {}): VisualPart =>
  loft(list.map(([u, y, out, w, h]) => [...on(u, y, out), w, h, 2.4]), material, anim, { sides: 6, ...x });
const range = (n: number, f: (t: number) => readonly [number, number, number, number, number]): (readonly [number, number, number, number, number])[] => Array.from({ length: n + 1 }, (_, i) => f(i / n));

/** 爐口：中線的高度與半高（往兩側收、外側往上挑）。 */
const mouthY = (u: number): number => 0.34 + 0.1 * Math.abs(u) - 0.02;
const mouthH = (u: number): number => 0.4 * Math.sqrt(Math.max(0, 1 - (u / 1.62) ** 4));

/** 一張臉（朝 −Z）。 */
function face(): VisualPart[] {
  const g = CAST_BONES.grate;
  const z = -FLAT;
  const bars = [0.3, 0.52, 0.74, 1.02, 1.24, 1.44];
  return [
    // 爐口：火、柵後的兩道眼縫。
    strip(range(10, (t) => { const u = -1.6 + 3.2 * t; return [u, mouthY(u), 0, 0.03, Math.max(0.01, mouthH(u))]; }), 'ember', T, { metalness: 1, sides: 8 }),
    ...[-1, 1].map((s) => strip(range(5, (t) => { const u = s * (0.26 + 1.1 * t); return [u, mouthY(u) - 0.02 + 0.06 * t, 0.035, 0.03, 0.02 + 0.07 * Math.sin(Math.PI * (0.12 + 0.76 * t))]; }), 'eye', T)),
    // 爐柵：直條與上下兩道橫檔。
    ...[-1, 1].flatMap((s) => bars.map((b) => {
      const u = s * b;
      const h = mouthH(u) + 0.06;
      return block([0.075, h * 2, 0.08], on(u, mouthY(u), 0.055), 'body', g, { rot: [0, yawAt(u), 0], color: CAST_IRON, metalness: 0.6, roughness: 0.5 });
    })),
    ...[-0.15, 0.19].map((dy) => strip(range(8, (t) => { const u = -1.5 + 3 * t; return [u, mouthY(u) + dy, 0.06, 0.035, 0.028]; }), 'body', g, { color: CAST_IRON, sides: 4, lod: [0, 2] })),
    // 爐口的厚邊：下緣。
    strip(range(10, (t) => { const u = -1.7 + 3.4 * t; return [u, mouthY(u) - mouthH(u) - 0.05, 0.02, 0.07, 0.055]; }), 'mask', T),
    // 額前的砧：中間低、兩側往上挑成砧角。
    strip(range(10, (t) => { const u = -1.95 + 3.9 * t; const a = Math.abs(u); return [u, 0.82 + 0.13 * a, 0.02 + 0.02 * (1 - a / 2), 0.075 * (1 - 0.35 * a / 2), 0.13 * (1 - 0.6 * (a / 1.95) ** 2) + 0.01]; }), 'mask', T, { sides: 7 }),
    // 盔脊與鼻脊：從杯口一路到鬚。
    loft([[0, 1.36, z - 0.02, 0.09, 0.05, 2.6], [0, 0.98, z - 0.06, 0.13, 0.08, 2.6], [0, 0.5, z - 0.05, 0.11, 0.08, 2.4], [0, -0.05, z - 0.06, 0.15, 0.08, 2.4], [0, -0.52, z - 0.03, 0.08, 0.06, 2.4]], 'mask', T, { sides: 6, flat: true }),
    ...[1.24, 0.92, -0.3].map((y) => block([0.4, 0.07, 0.06], [0, y, z - 0.09], 'trim', T, { ...iron, lod: [0, 1] })),
    // 頰上的鉚釘。
    ...[-1, 1].flatMap((s) => [0.45, 0.8].map((a) => lathe([[0.055, 0], [0.04, 0.035], [0.0005, 0.045]], on(s * a, -0.36, 0), 'trim', T, { rot: [-90, 0, 0], sides: 6, ...iron, lod: [0, 1] }))),
    // 鐵鬚：三層往下收的甲片，貼在底座正面。
    ...[0, 1, 2].map((i) => {
      const w = 1.3 - i * 0.3;
      const y = S.baseY + 0.42 - i * 0.25;
      return plate([[-w, 0], [w, 0], [w * 0.92, -0.2], [w * 0.3, -0.27], [0, -0.37], [-w * 0.3, -0.27], [-w * 0.92, -0.2]], [0, y, -S.baseHalf[2] - 0.075 + i * 0.02], 'mask', T, { thickness: 0.07, bevel: 0.025, color: i === 1 ? 0x5a4e46 : 0x4c433e });
    }),
  ];
}

/** 一片沒做完的甲：外框是錘打的不規則邊，角上留著還沒切掉的料。 */
function rawPlate(y: number, w: number, h: number, seed: number): VisualPart {
  const j = (k: number): number => (((seed * 7 + k * 5) % 9) / 9 - 0.5) * 0.09;
  const o: [number, number][] = [
    [-w / 2 + j(0), -h / 2 + 0.05], [-w * 0.2, -h / 2 + j(1) * 0.6], [w * 0.22, -h / 2 - j(2) * 0.4], [w / 2 - 0.1, -h / 2 + 0.03], [w / 2 + j(3) * 0.4, -h * 0.12],
    [w / 2 - 0.02, h / 2 - 0.1], [w * 0.3, h / 2 + j(4) * 0.5], [-w * 0.12, h / 2 - 0.03], [-w / 2 + 0.12, h / 2 + j(5) * 0.5], [-w / 2 - 0.01, h * 0.2],
  ];
  return plate(o, [0, y, -FLAT - 0.03], 'plate', T, { thickness: 0.13, bevel: 0.03 });
}

/** 發射器後面的側板：通風縫裡看得到火。 */
function flank(): VisualPart[] {
  const z = -FLAT;
  return [
    block([1.4, 1.75, 0.05], [0, 0.42, z - 0.002], 'body', T, { color: COAL, metalness: 0.3 }),
    ...[-0.36, -0.12, 0.12, 0.36].map((x) => block([0.075, 1.25, 0.05], [x, 0.42, z - 0.022], 'ember', T, { metalness: 1, lod: [0, 2] })),
    ...[-0.25, 0.3, 0.85].map((y) => block([1.5, 0.07, 0.07], [0, y, z - 0.05], 'trim', T, { ...iron, lod: [0, 1] })),
  ];
}

/** 爐蓋的一片（閉合姿勢）：厚鑄鐵、三道往外的筋、鉚釘；背面透出火光。 */
function petal(i: number): VisualPart[] {
  const anim = CAST_BONES.petals[i]!;
  const phi = 45 + i * 90;
  const R = S.hingeRadius + 0.06;
  const h = 43.5;
  const y = S.petalY + (i % 2) * 0.03;
  const rib = (deg: number, r0: number, r1: number, w: number): VisualPart => {
    const [c, s] = [Math.cos(deg * RAD), Math.sin(deg * RAD)];
    return turned(loft([[r0 * c, y + 0.09, r0 * s, w * 0.7, 0.05, 4], [r1 * c, y + 0.09, r1 * s, w, 0.075, 4]], 'mask', anim, { sides: 4, flat: true, color: 0x5a4e46 }), -phi);
  };
  return [
    layFlat(plate([[0.1, 0], ...arc(R, -h, h, 8)], [0, 0, y], 'mask', anim, { thickness: 0.2, bevel: 0.06, color: 0x453d39 }), phi),
    layFlat(plate([...arc(R - 0.02, -h + 2, h - 2, 8), ...arc(R - 0.2, h - 2, -h + 2, 8)], [0, 0, y + 0.1], 'trim', anim, { thickness: 0.07, ...iron }), phi),
    rib(0, 0.32, 1.72, 0.1), rib(-27, 0.62, 1.7, 0.075), rib(27, 0.62, 1.7, 0.075),
    ...[-36, -13, 13, 36].map((a) => turned(lathe([[0.06, 0], [0.045, 0.04], [0.0005, 0.05]], [1.85, y + 0.12, 0], 'trim', anim, { sides: 6, ...iron, lod: [0, 1] }), -phi - a)),
    turned(block([1.1, 0.04, 0.12], [1.1, y - 0.11, 0], 'ember', anim, { metalness: 1 }), -phi),
  ];
}

/** 一圈鎖鏈：沿著爐膛繞，鏈環一正一側；phase 決定高低起伏從哪裡開始。 */
function chain(y0: number, swing: number, phase: number): VisualPart[] {
  const n = 48;
  const L = 16 * HALF;
  return Array.from({ length: n }, (_, i) => {
    const u = (i / n) * L;
    const at = (v: number): number => y0 + swing * Math.sin((v / L) * Math.PI * 4 + phase);
    const slope = Math.atan2(at(u + 0.1) - at(u - 0.1), 0.2) / RAD;
    // 轉角的鏈環放在兩面之間。
    const odd = i % 2 === 1;
    return block([0.31, odd ? 0.05 : 0.17, odd ? 0.17 : 0.05], on(u, at(u), 0.035), 'trim', CAST_BONES.chains, { rot: [0, yawAt(u), slope], bevel: 0.02, color: 0x6a5c50, roughness: 0.5, metalness: 0.7, lod: odd ? [0, 2] : [0, 3] });
  });
}

function parts(): VisualPart[] {
  const cheeks = [45, 135, 225, 315];
  const flanks = [90, 270];
  const box = S.baseHalf[0];
  return [
    // ── 外甲（順序 = 掉落的順序）：臉頰、側板、額頭。
    ...cheeks.map((d, i) => turned(rawPlate(-0.3, 1.5, 0.5, i), d)),
    ...flanks.flatMap((d, i) => [turned(rawPlate(-0.05, 1.6, 0.92, i + 4), d), turned(rawPlate(0.92, 1.6, 0.86, i + 6), d)]),
    ...cheeks.map((d, i) => turned(rawPlate(1.2, 1.66, 0.36, i + 8), d)),
    // ── 爐膛、杯口、晶核座。
    lathe([[2.14, -0.6], [2.38, -0.5], [2.38, 1.33], [2.3, 1.42], [1.72, 1.42], [1.6, 0.7], [1.3, -0.2], [0.02, -0.4]], [0, 0, 0], 'mask', T, { sides: 8, flat: true, color: 0x352f2c }),
    lathe([[2.4, 1.3], [2.46, 1.34], [2.46, 1.43], [2.38, 1.46], [1.7, 1.46], [1.7, 1.38]], [0, 0, 0], 'trim', T, { sides: 8, flat: true, ...iron }),
    lathe([[2.36, -0.62], [2.44, -0.58], [2.44, -0.48], [2.36, -0.44]], [0, 0, 0], 'trim', T, { sides: 8, flat: true, ...iron }),
    // 底座、側面的鉚釘帶、底面的爐條。
    block([box * 2, S.baseHalf[1] * 2, S.baseHalf[2] * 2], [0, S.baseY, 0], 'body', T, { bevel: 0.07, color: CAST_IRON, metalness: 0.4, roughness: 0.6 }),
    ...[90, 270].flatMap((d) => [0.28, -0.28].map((y) => turned(block([2.7, 0.12, 0.07], [0, S.baseY + y, -box - 0.03], 'trim', T, { ...iron }), d))),
    lathe([[1.36, -0.02], [1.36, 0.02], [0.8, 0.04]], [0, S.baseY - S.baseHalf[1] - 0.03, 0], 'ember', T, { metalness: 1, sides: 12 }),
    ...[-0.9, -0.45, 0, 0.45, 0.9].map((x) => block([0.16, 0.08, 2.5], [x, S.baseY - S.baseHalf[1] - 0.06, 0], 'body', T, { color: CAST_IRON, metalness: 0.5 })),
    // 坩堝：厚唇、兩側的耳、往下收的底；唇下一圈火光。
    lathe([[0.02, -2.72], [0.34, -2.66], [0.6, -2.46], [0.79, -2.12], [0.84, -1.8], [0.78, -1.52], [0.92, -1.42]], [0, 0, 0], 'mask', T, { sides: 10, flat: true, color: 0x3a3330 }),
    ring(1.76, 0.12, [0, -1.72, 0], 'trim', T, { sides: 16, ...iron }),
    ring(1.52, 0.09, [0, -2.2, 0], 'ember', T, { metalness: 1, sides: 16 }),
    ...[0, 180].flatMap((d) => face().map((p) => turned(p, d))),
    ...flanks.flatMap((d) => flank().map((p) => turned(p, d))),
    ...four(45, [strip([[-0.86, -0.02, 0, 0.05, 0.03], [0.86, -0.02, 0, 0.05, 0.03]], 'trim', T, { ...iron, lod: [0, 1] })]),
    ...[0, 1, 2, 3].flatMap(petal),
    ...emitter(0, CAST_BONES.emitters[0], CAST_BONES.gems[0], iron),
    ...emitter(1, CAST_BONES.emitters[1], CAST_BONES.gems[1], iron),
    coreGem(CAST_BONES.core),
    // ── 鎖鏈：一上一下兩圈，在臉前面交叉。
    ...chain(0.42, 0.42, 0.4),
    ...chain(0.42, 0.42, 0.4 + Math.PI),
  ];
}

export const CAST_CORE: EnemyVisualDef = {
  bodyColor: COAL,
  trimColor: 0x5c5048,
  plateColor: RAW,
  plateFinish: [0.62, 0.45],
  focus: [0, 0.4, 0],
  parts: parts().map((p) => (p.material === 'mask' && p.color === undefined ? { ...p, color: 0x4f4641 } : p)),
};
/** 外甲片數（每掉一批四片）。 */
export const CAST_PLATES = 12;
