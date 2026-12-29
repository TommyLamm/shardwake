// 任務目標物件的外型（M7-20）：方尖碑與晶格天線、鎖鏈纏住的晶核、三隻石手的收集器、長明燈、Boss 大門上的字形。
// 每一種是 PropBatch 的一個形狀（整組只有受光、發光兩個 draw call）；原點都在底面中央，正面朝 +Z。純幾何，沒有碰撞。
import { WARDEN_IDS, type WardenId } from '@/world/glyphs';
import { hand } from '@/world/ruins/figure';
import { LEAF_GLYPHS } from '@/world/ruins/leaf';
import { boxOf, circle, frame, IDENTITY, lathe, loft, toFrame, tube, type RuinMesh, type V3 } from '@/world/ruins/mesh';
import { glyphRelief, rectMoulding } from '@/world/ruins/profiles';
import { arcBar } from '@/world/ruins/station';
import { propGeometry, type PropGeometry } from '@/world/PropBatch';

/** 方尖碑的高度、天線葉片的鉸鏈（離軸心、離碑頂）。 */
export const OBELISK_TOP = 1.72;
export const PETAL_HINGE = { out: 0.13, up: 0.16 } as const;
/** 收集器：石手的手腕離軸心多遠、凹座的高度。 */
export const COLLECTOR = { wrist: 0.62, seat: 0.98 } as const;
/** 長明燈的火焰高度。 */
export const LAMP_FLAME = 1.2;

export type MissionShape =
  | 'obelisk' | 'cracks' | 'mast' | 'petal'
  | 'core' | 'chain'
  | 'plinth' | 'handOpen' | 'handShut'
  | 'lamp' | 'flame'
  | `gate.${WardenId}.${0 | 1 | 2 | 3 | 4 | 5}`;

const square = (r: number, y: number): V3[] => [[-r, y, r], [r, y, r], [r, y, -r], [-r, y, -r]];

function obelisk(m: RuinMesh): void {
  rectMoulding(m, 'stone', 0.4, 0.4, [[0.14, 0], [0.14, 0.12], [0.06, 0.18], [0.0, 0.2], [-0.05, 0.3]], { chamfer: 0.05 });
  loft(m, 'stone', [square(0.36, 0.28), square(0.235, 1.5), square(0.25, 1.52), square(0.25, 1.6), square(0.14, OBELISK_TOP)], { crease: 18, capA: false });
  for (const y of [0.46, 1.36]) {
    const r = 0.36 - ((y - 0.28) / 1.22) * 0.125;
    rectMoulding(m, 'brass', r, r, [[-0.01, y], [0.02, y + 0.01], [0.02, y + 0.07], [-0.01, y + 0.08]], { chamfer: 0.015 });
  }
  // 四面各一個凹框（按鈕的位置），正面的字形會亮。
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const f = { o: [Math.sin(a) * 0.3, 0.92, Math.cos(a) * 0.3] as V3, x: [Math.cos(a), 0, -Math.sin(a)] as V3, y: [0, 1, 0] as V3, z: [Math.sin(a), 0, Math.cos(a)] as V3 };
    glyphRelief(m, 'lamp', f, WARDEN_IDS[i]!, 0, 0.26, 0.018, false, 8);
  }
}

/** 受干擾時碑身的裂紋：四面各一道折線，略浮在表面。 */
function cracks(m: RuinMesh): void {
  const path = [[0.3, 0.05], [0.52, -0.07], [0.66, 0.06], [0.84, -0.03], [1.02, 0.1], [1.2, -0.04], [1.46, 0.05]] as const;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const pts = path.map(([y, x], k): V3 => {
      const r = 0.36 - ((y - 0.28) / 1.22) * 0.125 + 0.004;
      const xx = (i % 2 ? -x : x) * (1 + 0.3 * Math.sin(i * 2.1 + k));
      return [Math.sin(a) * r + Math.cos(a) * xx, y, Math.cos(a) * r - Math.sin(a) * xx];
    });
    tube(m, 'molten', pts, (t) => 0.02 * (1 - 0.6 * Math.abs(t - 0.5) * 2) + 0.004, 4);
  }
}

/** 天線的軸：繞著三道晶格環的細桿，頂端一顆發光的晶。 */
function mast(m: RuinMesh): void {
  tube(m, 'brass', [[0, OBELISK_TOP - 0.04, 0], [0, OBELISK_TOP + 0.62, 0]], (t) => 0.045 - 0.02 * t, 6);
  lathe(m, 'brass', [[0.17, OBELISK_TOP + 0.02], [0.19, OBELISK_TOP + 0.08], [0.17, OBELISK_TOP + 0.16], [0.06, OBELISK_TOP + 0.2]], 9, { crease: 30, capA: false });
  lathe(m, 'molten', [[0.004, OBELISK_TOP + 0.56], [0.085, OBELISK_TOP + 0.72], [0.004, OBELISK_TOP + 0.98]], 5, { crease: 10 });
}

/** 一片晶格天線葉：原點在鉸鏈，收合時朝上（+Y），展開時往 +Z 倒。 */
function petal(m: RuinMesh): void {
  const rib = (x: number): V3[] => [[x * 0.05, 0, 0], [x * 0.2, 0.34, 0.02], [x * 0.17, 0.72, 0.06], [0, 1.0, 0.13]];
  for (const s of [-1, 1]) tube(m, 'brass', rib(s), 0.016, 4);
  tube(m, 'brass', [[0, 0, 0], [0, 0.5, 0.03], [0, 1.0, 0.13]], 0.012, 4);
  for (const [y, w, z] of [[0.24, 0.155, 0.012], [0.46, 0.19, 0.03], [0.7, 0.175, 0.055]] as const) {
    tube(m, 'steel', [[-w, y, z], [0, y + 0.07, z - 0.02], [w, y, z]], 0.01, 4);
    tube(m, 'steel', [[-w, y, z], [w * 0.9, y + 0.2, z + 0.02]], 0.007, 3);
  }
  lathe(m, 'molten', [[0.004, 0.94], [0.04, 1.02], [0.004, 1.14]], 4, { crease: 10 });
}

/** 晶核：一大塊斜的主晶，四塊碎晶貼在旁邊。原點在晶核中心。 */
function core(m: RuinMesh): void {
  const crystal = (o: V3, yaw: number, pitch: number, r: number, h: number, slot: 'molten' | 'lamp'): void => {
    const f = frame(o, yaw, pitch);
    const ring = (k: number, y: number, p: number): V3[] => circle(5, r * k, IDENTITY, p, y).map((v) => toFrame(f, v[0], v[1], v[2]));
    loft(m, slot, [ring(0.05, -h * 0.55, 0), ring(0.85, -h * 0.22, 0), ring(1, h * 0.12, 0.2), ring(0.05, h * 0.55, 0.2)], { crease: 5 });
  };
  crystal([0, 0, 0], 20, 14, 0.2, 0.86, 'molten');
  crystal([0.22, -0.12, 0.05], 70, 32, 0.09, 0.42, 'lamp');
  crystal([-0.21, 0.06, -0.06], 200, 28, 0.085, 0.4, 'lamp');
  crystal([0.03, 0.14, -0.22], 130, 36, 0.075, 0.34, 'lamp');
  crystal([-0.05, -0.18, 0.21], 330, 34, 0.08, 0.34, 'lamp');
}

/** 纏住晶核的鎖鏈：兩道交叉的環節，一段斷掉垂著。 */
function chain(m: RuinMesh): void {
  const link = (o: V3, yaw: number, pitch: number, roll: number): void => {
    arcBar(m, 'steel', frame(o, yaw, pitch, roll), 0.055, 0.02, -0.011, 0.011, 0, 360, 8);
  };
  for (const [tilt, r] of [[24, 0.4], [-52, 0.37]] as const) {
    const n = 17;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const f = frame([0, 0, 0], 0, 0, tilt);
      link(toFrame(f, Math.cos(a) * r, 0, Math.sin(a) * r), (-a * 180) / Math.PI, i % 2 ? 90 : 0, tilt);
    }
  }
  for (let i = 0; i < 5; i++) link([0.36 + 0.02 * Math.sin(i), -0.24 - i * 0.085, 0.1], i * 25, i % 2 ? 80 : 10, 90);
}

/** 收集器的底座：三層石階，中央的凹座是石碗。 */
function plinth(m: RuinMesh): void {
  lathe(m, 'stone', [[0.92, 0], [0.92, 0.1], [0.84, 0.14], [0.6, 0.16], [0.56, 0.3], [0.3, 0.42], [0.26, 0.62], [0.32, 0.72], [0.44, 0.8], [0.46, 0.88], [0.38, 0.88], [0.2, 0.78], [0.01, 0.74]], 18, { crease: 28, capA: false });
  lathe(m, 'brass', [[0.462, 0.82], [0.478, 0.835], [0.478, 0.865], [0.462, 0.88]], 18, { crease: 20, capA: false, capB: false });
  arcBar(m, 'lamp', frame([0, 0.17, 0], 0, -90), 0.74, 0.05, -0.02, 0.012, 0, 360, 24);
}

/** 一隻從底座邊緣伸上來的石手：原點在底座中心，手在 +Z，掌心朝內。 */
function stoneHand(m: RuinMesh, shut: boolean): void {
  const S = 1;
  const z = COLLECTOR.wrist;
  const lean = shut ? -0.24 : 0.3;
  tube(m, 'core', [[0, 0.1, z + 0.12], [0, 0.32, z + 0.13], [0, 0.6, z + 0.05]], (t) => 0.13 - 0.035 * t, 9, { crease: 60 });
  lathe(m, 'brass', [[0.125, 0], [0.135, 0.015], [0.135, 0.06], [0.125, 0.075]], 10, { frame: frame([0, 0.46, z + 0.1], 0, 10), crease: 20, capA: false, capB: false });
  hand(m, S, { wrist: [0, 0.58, z + 0.05], dir: [0, 1, lean], palm: [0, 0, -1], curl: shut ? 34 : 11, spread: shut ? 0.25 : 0.7, thumb: 1 }, 0.52, 2, 'core');
}

/** 長明燈：石柱托著三足的銅碗。 */
function lamp(m: RuinMesh): void {
  rectMoulding(m, 'stone', 0.16, 0.16, [[0.08, 0], [0.08, 0.08], [0.02, 0.14], [-0.02, 0.18], [-0.05, 0.74], [-0.01, 0.8], [0.03, 0.84], [0.03, 0.9]], { chamfer: 0.03 });
  boxOf(m, 'stone', [-0.17, 0.86, -0.17], [0.17, 0.91, 0.17], { bevel: 0.015 });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    tube(m, 'brass', [[Math.sin(a) * 0.13, 0.9, Math.cos(a) * 0.13], [Math.sin(a) * 0.09, 0.98, Math.cos(a) * 0.09], [Math.sin(a) * 0.14, 1.06, Math.cos(a) * 0.14]], 0.016, 4);
  }
  lathe(m, 'brass', [[0.05, 1.0], [0.16, 1.06], [0.2, 1.14], [0.185, 1.15], [0.13, 1.1], [0.01, 1.08]], 12, { crease: 30, capA: false });
}

/** 火焰：三片往上的尖葉；原點在碗口。 */
function flame(m: RuinMesh): void {
  for (const [a, r, h, slot] of [[0, 0.075, 0.42, 'molten'], [2.2, 0.05, 0.26, 'lamp'], [4.3, 0.045, 0.22, 'lamp']] as const) {
    const [ox, oz] = slot === 'molten' ? [0, 0] : [Math.sin(a) * 0.07, Math.cos(a) * 0.07];
    const ring = (k: number, y: number, dx: number): V3[] => circle(6, r * k, IDENTITY, a, y).map(([x, yy, z]) => [x + ox + dx, yy, z + oz]);
    loft(m, slot, [ring(0.3, -0.06, 0), ring(1, h * 0.18, 0.004), ring(0.72, h * 0.5, -0.012), ring(0.03, h, 0.02)], { crease: 60 });
  }
}

/** 高 8 m 的大門用的字形大小（門高不同時整個放大縮小）。 */
export const GATE_GLYPH_HEIGHT = 8;

export function missionGeometries(): Record<MissionShape, PropGeometry> {
  const out: Partial<Record<MissionShape, PropGeometry>> = {
    obelisk: propGeometry(obelisk, {}, 0.7),
    cracks: propGeometry(cracks),
    mast: propGeometry(mast),
    petal: propGeometry(petal),
    core: propGeometry(core),
    chain: propGeometry(chain),
    plinth: propGeometry(plinth, {}, 0.5),
    handOpen: propGeometry((m) => stoneHand(m, false), {}, 0.6),
    handShut: propGeometry((m) => stoneHand(m, true), {}, 0.6),
    lamp: propGeometry(lamp, {}, 0.5),
    flame: propGeometry(flame),
  };
  for (const w of WARDEN_IDS) for (const i of [0, 1, 2, 3, 4, 5] as const) out[`gate.${w}.${i}`] = propGeometry((m) => glyphRelief(m, 'molten', IDENTITY, w, i, LEAF_GLYPHS[w].size * GATE_GLYPH_HEIGHT, 0.05, false, 10));
  return out as Record<MissionShape, PropGeometry>;
}
