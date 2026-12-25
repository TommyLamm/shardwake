// 守陵者部件的簡寫（M7-14）：models/*.ts 用它們把一種敵人寫成一張部件表。座標和受擊範圍相同：原點在腳底（地面）或中心（飛行），−Z 朝前、+X 右、+Y 上。
import type { LoftSection, PartAnim, PartMaterial, Vec3T, VisualPart } from '@/ai/EnemyDef';

export type PartExtra = Partial<Omit<VisualPart, 'shape' | 'material'>>;
const ONE: Vec3T = [1, 1, 1];

/** 車削：由下往上的 [半徑, 高]，軸是本地 Y。 */
export function lathe(profile: readonly (readonly [number, number])[], offset: Vec3T, material: PartMaterial, anim: PartAnim, x: PartExtra = {}): VisualPart {
  return { shape: 'lathe', size: ONE, offset, material, anim, profile, ...x };
}

/** 截面放樣：[x, y, z, 半寬, 半高, 形狀]，直接用敵人的座標。 */
export function loft(sections: readonly LoftSection[], material: PartMaterial, anim: PartAnim, x: PartExtra = {}): VisualPart {
  return { shape: 'loft', size: ONE, offset: [0, 0, 0], material, anim, sections, ...x };
}

/** 甲片：外框在本地 XY 平面、正面朝 −Z。 */
export function plate(outline: readonly (readonly [number, number])[], offset: Vec3T, material: PartMaterial, anim: PartAnim, x: PartExtra = {}): VisualPart {
  return { shape: 'plate', size: ONE, offset, material, anim, outline, thickness: 0.04, ...x };
}

/** 布：上緣寬、長、下緣寬，從 offset 往下掛。 */
export function cloth(size: Vec3T, offset: Vec3T, anim: PartAnim, x: PartExtra = {}): VisualPart {
  return { shape: 'cloth', size, offset, material: 'cloth', anim, ...x };
}

/** 晶紋：邊長、筆畫寬。預設是紅色縫隙，只在近級出現。 */
export function glyph(index: number, size: number, stroke: number, offset: Vec3T, anim: PartAnim, x: PartExtra = {}): VisualPart {
  return { shape: 'glyph', size: [size, stroke, 0], offset, material: 'seam', anim, glyph: index, lod: [0, 1], ...x };
}

/** 倒角方塊。 */
export function block(size: Vec3T, offset: Vec3T, material: PartMaterial, anim: PartAnim, x: PartExtra = {}): VisualPart {
  return { shape: 'box', size, offset, material, anim, ...x };
}

/** 圓環（外徑、管徑），環面在 XZ 平面。 */
export function ring(diameter: number, tube: number, offset: Vec3T, material: PartMaterial, anim: PartAnim, x: PartExtra = {}): VisualPart {
  return { shape: 'torus', size: [diameter, tube, diameter], offset, material, anim, ...x };
}

/** 弱點與眼睛共用的菱形（八面體）：寬、高、厚。 */
export function diamond(size: Vec3T, offset: Vec3T, material: PartMaterial, anim: PartAnim, x: PartExtra = {}): VisualPart {
  return { shape: 'lathe', size, offset, material, anim, profile: [[0.0005, -0.5], [0.5, 0], [0.0005, 0.5]], sides: 4, flat: true, rot: [0, 45, 0], ...x };
}

/** 左右一對：寫右邊（+X），左邊鏡像。 */
export function pair(p: VisualPart, animL: PartAnim = p.anim ?? 'none'): VisualPart[] {
  return [{ ...p, flip: true, anim: animL }, p];
}

/** 精英冠冕：詞綴數量 1–3 各一種輪廓（一道額環、三根尖、一輪日冕）。at = 冠底中央，r = 半徑。 */
export function eliteCrowns(at: Vec3T, r: number, anim: PartAnim, tilt = 0): VisualPart[] {
  const gold: PartExtra = { color: 0xb98a3a, roughness: 0.35, metalness: 0.85, fine: true };
  const [x, y, z] = at;
  const spike = (dx: number, h: number, a: number, tier: 1 | 2 | 3): VisualPart => plate([[-r * 0.16, 0], [0, h], [r * 0.16, 0]], [x + dx, y, z], 'trim', anim, { rot: [tilt, 0, a], thickness: r * 0.09, crown: tier, ...gold });
  const out: VisualPart[] = [
    ring(r * 2, r * 0.16, [x, y, z], 'trim', anim, { crown: 1, rot: [tilt, 0, 0], sides: 10, lod: [0, 2], ...gold }),
    spike(0, r * 0.9, 0, 1),
    ring(r * 2, r * 0.16, [x, y, z], 'trim', anim, { crown: 2, rot: [tilt, 0, 0], sides: 10, lod: [0, 2], ...gold }),
    spike(0, r * 1.7, 0, 2),
    ...[-1, 1].map((s) => spike(s * r * 0.7, r * 1.3, -s * 16, 2)),
  ];
  // 日冕：直立的環與放射的尖。
  out.push(ring(r * 2.3, r * 0.14, [x, y + r * 0.9, z], 'trim', anim, { crown: 3, rot: [90 + tilt, 0, 0], sides: 14, lod: [0, 2], ...gold }));
  for (let i = -3; i <= 3; i++) {
    const a = (i * 30 * Math.PI) / 180;
    out.push(plate([[-r * 0.13, 0], [0, r * 0.75], [r * 0.13, 0]], [x + Math.sin(a) * r * 1.1, y + r * 0.9 + Math.cos(a) * r * 1.1, z], 'trim', anim, { rot: [0, 0, -i * 30], thickness: r * 0.09, crown: 3, ...gold }));
  }
  return out;
}

/** 石甲、黃銅、機體、布的顏色。外甲約占表面三成、集中在上緣；機體一律深色（亮的背景前剪影清楚）。 */
export const STONE = 0x9a9486;
export const BRASS = 0x8f7443;
export const BRASS_FINISH = [0.44, 0.75] as const;
export const GRAPHITE = 0x1d2026;
export const IRON = 0x3a3f47;
export const CLOTH_WINE = 0x3a1c18;
export const CLOTH_INDIGO = 0x1f2836;
