// Boss 大門的門扇（M7-20）：四區前廳的門洞外框是各區的構件（tombGate、furnaceGate、trunkGate…），這裡是關住門洞的那一片。
// 由任務流程放置：主要目標完成後整片往上升起（MissionVisuals）；門上六個字形由另一批發光的實例逐一亮起，這裡只留凹框。
// 原點在門檻中央、正面朝 +Z；只用一個石材槽加一個金屬槽，近看與四周的遺跡是同一種石頭。
import { defineRuin, type RuinContext } from '@/world/ruins/kit';
import type { RuinDef } from '@/world/ruins/kit';
import type { WardenId } from '@/world/glyphs';
import { boxOf, frame, IDENTITY, lathe, lerp, loft, plainBox, toFrame, tube, type Frame, type RuinMesh, type V2, type V3 } from '@/world/ruins/mesh';
import { arcBar, strokeBar } from '@/world/ruins/station';
import { closedEye } from '@/world/ruins/tomb';

export type BossLeafParams = { width: number; height: number; depth: number };

/** 六個字形的位置（門寬、門高的比例；0 = 中央／門檻）與大小（門高的比例）。順序就是亮起的順序。 */
export const LEAF_GLYPHS: Readonly<Record<WardenId, { at: readonly V2[]; size: number }>> = {
  // 繞著環。
  ringbearer: { at: [[-0.155, 0.255], [-0.31, 0.5], [-0.155, 0.745], [0.155, 0.745], [0.31, 0.5], [0.155, 0.255]], size: 0.115 },
  // 閉眼下方垂成一道弧。
  sleeper: { at: [[-0.36, 0.45], [-0.225, 0.325], [-0.075, 0.265], [0.075, 0.265], [0.225, 0.325], [0.36, 0.45]], size: 0.115 },
  // 兩排鉚接的鐵板。
  smith: { at: [[-0.27, 0.3], [0, 0.3], [0.27, 0.3], [-0.27, 0.68], [0, 0.68], [0.27, 0.68]], size: 0.13 },
  // 樹枝上的六顆果。
  grower: { at: [[-0.34, 0.4], [0.34, 0.4], [-0.27, 0.66], [0.27, 0.66], [-0.1, 0.83], [0.1, 0.83]], size: 0.115 },
};

/** 字形的凹框：淺淺的圓盤，邊緣一圈。 */
function seat(m: RuinMesh, x: number, y: number, z: number, r: number): void {
  const f: Frame = { o: [x, y, z], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] };
  lathe(m, 'stone', [[r * 1.32, -0.02], [r * 1.26, 0.07], [r * 1.08, 0.075], [r * 1.0, 0.03], [0.01, 0.03]], 12, { frame: f, capA: false, capB: false, crease: 30 });
}

function buildLeaf(m: RuinMesh, p: BossLeafParams, c: RuinContext): void {
  const [W, H, D] = [p.width / 2, p.height, p.depth / 2];
  // 兩片門板，中央一道縫；上下各一道橫帶。
  for (const s of [-1, 1]) {
    const [a, b] = s < 0 ? [-W, -0.03] : [0.03, W];
    boxOf(m, 'stone', [a, 0.02, -D], [b, H, D - 0.06], { bevel: 0.05 });
    boxOf(m, 'stone', [lerp(a, b, 0.03), 0.12, D - 0.1], [lerp(a, b, 0.97), H * 0.115, D], { bevel: 0.04 });
    boxOf(m, 'stone', [lerp(a, b, 0.03), H * 0.9, D - 0.1], [lerp(a, b, 0.97), H - 0.1, D], { bevel: 0.04 });
  }
  const g = LEAF_GLYPHS[c.warden];
  const front = D - 0.06;
  for (const [x, y] of g.at) seat(m, x * p.width, y * H, front, (g.size * H) / 2 / 0.72);
  const face: Frame = { ...IDENTITY, o: [0, 0, front] };
  switch (c.warden) {
    case 'ringbearer': {
      const f: Frame = { ...IDENTITY, o: [0, H * 0.5, front] };
      arcBar(m, 'stone', f, H * 0.395, 0.16, -0.02, 0.13, -78, 258, 40, true);
      arcBar(m, 'brass', f, H * 0.2, 0.1, -0.02, 0.15, 20, 340, 28, true);
      lathe(m, 'brass', [[0.36, -0.02], [0.32, 0.12], [0.16, 0.18], [0.02, 0.2]], 10, { frame: { o: f.o, x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] }, capA: false, crease: 40 });
      for (let i = 0; i < 6; i++) {
        const t = ((i + 0.5) / 6) * Math.PI * 2 + Math.PI / 6;
        strokeBar(m, 'stone', f, [Math.cos(t) * H * 0.22, Math.sin(t) * H * 0.22], [Math.cos(t) * H * 0.38, Math.sin(t) * H * 0.38], 0.07, -0.02, 0.09);
      }
      break;
    }
    case 'sleeper': {
      closedEye(m, { ...IDENTITY, o: [0, H * 0.64, front] }, p.width * 0.62, 0.2);
      for (const [y, w] of [[0.4, 0.46], [0.36, 0.38]] as const) arcBar(m, 'stone', { ...IDENTITY, o: [0, H * (y + 0.42), front] }, H * w, 0.09, -0.02, 0.08, 222, 318, 22, true);
      for (const [x, l] of [[-0.44, 0.9], [-0.3, 0.5], [0.12, 0.7], [0.27, 0.45], [0.43, 1.05]] as const) lathe(m, 'brass', [[0.01, -l], [0.07, -0.05], [0.09, 0.05]], 5, { frame: { ...IDENTITY, o: [x * p.width, H * 0.9, D - 0.04] } });
      break;
    }
    case 'smith': {
      // 三道斜切的鐵帶、滿釘，中央往下的楔。
      for (const y of [0.115, 0.49, 0.875]) {
        plainBox(m, 'brass', [-W + 0.1, H * y - 0.13, front - 0.02], [W - 0.1, H * y + 0.13, front + 0.09]);
        for (let i = 0; i < 13; i++) {
          const x = lerp(-W + 0.35, W - 0.35, i / 12);
          boxOf(m, 'stone', [x - 0.07, H * y - 0.07, front + 0.05], [x + 0.07, H * y + 0.07, front + 0.15], { bevel: 0.03 });
        }
      }
      for (const s of [-1, 1]) for (const y of [0.3, 0.68]) strokeBar(m, 'stone', face, [s * p.width * 0.135, H * (y - 0.12)], [s * p.width * 0.135, H * (y + 0.12)], 0.12, -0.02, 0.1);
      break;
    }
    case 'grower': {
      const trunk: V3[] = [[0, 0.1, front], [-0.12, H * 0.25, front + 0.03], [0.08, H * 0.5, front + 0.02], [0, H * 0.72, front]];
      tube(m, 'stone', trunk, (t) => 0.34 - 0.2 * t, 8);
      const limb = (y: number, to: V2, r: number): void => {
        const end: V3 = [to[0] * p.width, to[1] * H - 0.35, front];
        tube(m, 'stone', [[0, H * y, front], [end[0] * 0.55, lerp(H * y, end[1], 0.35), front + 0.05], end], (t) => r * (1 - 0.62 * t), 6);
      };
      for (const at of g.at) limb(at[1] * 0.42 + 0.08, at, 0.17);
      for (const s of [-1, 1]) for (const [x, k] of [[0.18, 1], [0.34, 0.8], [0.46, 0.6]] as const) tube(m, 'stone', [[s * 0.1, 0.55 * k + 0.1, front], [s * x * p.width * 0.6, 0.32 * k + 0.1, front + 0.05], [s * x * p.width, 0.12, front]], (t) => 0.15 * (1 - 0.6 * t), 5);
      for (const [x, y] of g.at) {
        const f = frame([x * p.width, y * H - 0.42, front + 0.02], 0, 0, x < 0 ? 30 : -30);
        const leaf = (k: number, z: number): V3[] => [toFrame(f, 0, -0.3 * k, z), toFrame(f, 0.13 * k, 0, z), toFrame(f, 0, 0.3 * k, z), toFrame(f, -0.13 * k, 0, z)];
        loft(m, 'brass', [leaf(1, 0), leaf(0.7, 0.09)], { crease: 20, capA: false });
      }
      break;
    }
  }
}

export const LEAF: readonly RuinDef[] = [
  defineRuin<BossLeafParams>({
    kind: 'bossLeaf', label: 'Boss 大門的門扇', group: 'wall', limit: () => 3200,
    defaults: { width: 10.4, height: 8, depth: 0.6 },
    ranges: { width: [3, 16, 0.1], height: [3, 12, 0.1], depth: [0.3, 1.5, 0.05] },
    variants: [{ label: 'Boss 大門的門扇', params: {} }],
    bounds: (p) => ({ min: [-p.width / 2 - 0.1, -0.05, -p.depth / 2 - 0.05], max: [p.width / 2 + 0.1, p.height + 0.1, p.depth / 2 + 0.3] }),
    build: buildLeaf,
  }),
];
