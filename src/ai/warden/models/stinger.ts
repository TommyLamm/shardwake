// 蜂刺：送信的聖甲蟲。橫向的菱形（上翅由背往兩側斜下、膜翅由腹往兩側斜上，在翼尖會合），翼往後掠，後面一根尾針；眼縫是單點。
// 變體花粉蜂：翼換成葉脈翼，腹部裝滿花粉。
import type { EnemyVisualDef, VisualPart } from '@/ai/EnemyDef';
import { BRASS, BRASS_FINISH, CLOTH_INDIGO, GRAPHITE, block, cloth, diamond, eliteCrowns, lathe, loft, pair, plate, ring } from '@/ai/warden/parts';

const NEAR = { lod: [0, 1] } as const;
const MID = { lod: [0, 2] } as const;

function wings(leaf: boolean): VisualPart[] {
  if (leaf) {
    // 葉脈翼：鋸齒的葉形，中肋是凸起的木筋。
    return [
      ...pair(plate([[0, -0.1], [0.24, -0.2], [0.36, -0.13], [0.58, -0.12], [0.68, 0], [0.98, 0.2], [0.7, 0.2], [0.58, 0.34], [0.4, 0.27], [0.24, 0.36], [0.02, 0.2]], [0.2, 0.25, 0.0], 'plate', 'bob', { rot: [90, -16, 0], thickness: 0.022, bevel: 0.007, fine: true, lod: [0, 3], color: 0x56603a, roughness: 0.8, metalness: 0 })),
      ...pair(plate([[0, -0.012], [0.88, 0.17], [0, 0.02]], [0.22, 0.268, 0.03], 'trim', 'bob', { rot: [90, -16, 0], thickness: 0.03, bevel: 0.006, fine: true, color: 0x6a5836, metalness: 0, ...MID })),
      ...pair(plate([[0, -0.06], [0.3, -0.12], [0.42, -0.02], [0.66, 0.06], [0.86, 0.36], [0.6, 0.32], [0.48, 0.42], [0.28, 0.3], [0, 0.14]], [0.2, -0.2, 0.08], 'crystal', 'flapR', { rot: [90, 17, 0], thickness: 0.012, bevel: 0.004, fine: true, lod: [0, 3], color: 0x7c8450 }), 'flapL'),
    ];
  }
  return [
    // 上翅：兩片有稜的甲殼。
    ...pair(plate([[0, -0.16], [0.34, -0.17], [0.72, 0.04], [0.98, 0.34], [0.62, 0.3], [0.3, 0.36], [0.02, 0.32]], [0.18, 0.27, -0.02], 'plate', 'bob', { rot: [90, -17, 0], thickness: 0.03, fine: true, lod: [0, 3] })),
    ...pair(plate([[0.03, -0.12], [0.33, -0.13], [0.66, 0.05], [0.3, 0.06], [0.04, 0.02]], [0.19, 0.292, -0.02], 'trim', 'bob', { rot: [90, -17, 0], thickness: 0.024, fine: true, ...NEAR })),
    // 膜翅：深色、更長、往後掠，會拍動。
    ...pair(plate([[0, -0.08], [0.4, -0.02], [0.9, 0.36], [1.02, 0.62], [0.62, 0.46], [0.3, 0.36], [0, 0.18]], [0.19, -0.2, 0.0], 'body', 'flapR', { rot: [90, 17, 0], thickness: 0.014, bevel: 0.005, fine: true, shade: 1.5, lod: [0, 3] }), 'flapL'),
    ...pair(plate([[0.05, -0.05], [0.86, 0.35], [0.05, -0.02]], [0.19, -0.19, 0.0], 'seam', 'flapR', { rot: [90, 17, 0], thickness: 0.016, bevel: 0, fine: true, ...MID }), 'flapL'),
  ];
}

export function stingerVisual(pollen = false): EnemyVisualDef {
  const sac = (x: number, y: number, z: number, r: number): VisualPart => ({ shape: 'sphere', size: [r * 2, r * 2, r * 2], offset: [x, y, z], material: 'crystal', anim: 'tail', color: 0xa8935a, sides: 8 });
  return {
    bodyColor: pollen ? 0x25261f : GRAPHITE,
    trimColor: 0x474c55,
    plateColor: pollen ? 0x6a6244 : BRASS,
    plateFinish: pollen ? [0.8, 0] : BRASS_FINISH,
    clothColor: CLOTH_INDIGO,
    focus: [0, -0.16, -0.6],
    crownOn: 'bob',
    crownFold: 30,
    pivots: { flapL: [-0.19, -0.2, 0.05], flapR: [0.19, -0.2, 0.05], tail: [0, 0, 0.3], crown: [0, 0.2, -0.3], head: [0, 0, -0.35], maskL: [0, 0, -0.45], maskR: [0, 0, -0.45] },
    slots: { crown: [0, 0.42, -0.2], shoulderL: [-0.34, 0.22, 0], shoulderR: [0.34, 0.22, 0], feet: [0, -0.42, 0] },
    parts: [
      // 飽滿的甲蟲身體。
      loft([[0, 0.02, -0.42, 0.2, 0.2], [0, 0.01, -0.22, 0.34, 0.31], [0, 0, 0.04, 0.38, 0.36], [0, -0.01, 0.26, 0.3, 0.29], [0, -0.01, 0.42, 0.13, 0.13]], 'body', 'bob', { sides: 12 }),
      // 背甲：中縫、前胸板。
      ...pair(plate([[0.01, -0.3], [0.13, -0.26], [0.2, -0.05], [0.17, 0.2], [0.01, 0.36]], [0, 0.345, 0.05], 'plate', 'bob', { rot: [90, -24, 0], bend: 0.36, thickness: 0.03 })),
      block([0.014, 0.02, 0.6], [0, 0.372, 0.04], 'seam', 'bob', MID),
      plate([[-0.3, -0.02], [-0.2, -0.15], [0, -0.2], [0.2, -0.15], [0.3, -0.02], [0.16, 0.06], [0, 0.08], [-0.16, 0.06]], [0, 0.27, -0.3], 'plate', 'bob', { rot: [62, 0, 0], bend: 0.34, thickness: 0.035 }),
      // 腹節。
      ...[-0.02, 0.14, 0.28].map((z, i) => ring(0.72 - i * 0.12, 0.03, [0, -0.015, z], 'trim', 'bob', { rot: [90, 0, 0], sides: 14, ...NEAR })),
      // 頭與面具：單點的眼，下面是弱點（前方感測器）。
      loft([[0, 0.05, -0.36, 0.17, 0.17], [0, 0.05, -0.5, 0.14, 0.14], [0, 0.04, -0.6, 0.07, 0.08]], 'body', 'head', { lod: [0, 3] }),
      ...pair(plate([[0.012, 0.09], [0.07, 0.1], [0.15, 0.19], [0.13, 0.265], [0.012, 0.28]], [0, 0.02, -0.53], 'mask', 'maskR', { rot: [-22, 0, 0], bend: 0.16, thickness: 0.03 }), 'maskL'),
      ...pair(plate([[0.09, -0.08], [0.16, 0.0], [0.17, 0.1], [0.08, 0.075]], [0, 0.03, -0.56], 'mask', 'maskR', { bend: 0.17, thickness: 0.028 }), 'maskL'),
      diamond([0.07, 0.085, 0.06], [0, 0.215, -0.49], 'eye', 'head', { rot: [-22, 0, 0] }),
      diamond([0.21, 0.21, 0.08], [0, 0.05, -0.6], 'body', 'head', { rot: [0, 0, 0], shade: 0.5, ...MID }),
      diamond([0.16, 0.17, 0.12], [0, 0.05, -0.62], 'weak', 'head', { rot: [0, 0, 0] }),
      // 大顎與下方的槍管。
      ...pair(loft([[0.09, -0.08, -0.5, 0.03, 0.035], [0.15, -0.1, -0.64, 0.024, 0.028], [0.09, -0.12, -0.76, 0.006, 0.01]], 'trim', 'head', { fine: true })),
      loft([[0, -0.17, -0.3, 0.045, 0.045], [0, -0.16, -0.6, 0.028, 0.028]], 'trim', 'head', MID),
      // 縮著的足。
      ...[-0.22, 0.02, 0.24].flatMap((z) => pair(loft([[0.2, -0.24, z, 0.026, 0.026], [0.34, -0.36, z + 0.03, 0.02, 0.02], [0.24, -0.5, z + 0.12, 0.006, 0.006]], 'trim', 'bob', { sides: 5, fine: true, ...MID }))),
      // 尾針。
      loft([[0, 0, 0.38, 0.078, 0.076], [0, -0.01, 0.52, 0.076, 0.074], [0, -0.05, 0.62, 0.07, 0.066], [0, -0.1, 0.74, 0.045, 0.045], [0, -0.13, 1.18, 0.003, 0.003]], 'trim', 'tail', { fine: true, sides: 8, ...(pollen ? { color: 0x4a3f2c } : {}) }),
      lathe([[0.05, -0.03], [0.07, 0], [0.05, 0.03]], [0, -0.075, 0.68], 'seam', 'tail', { rot: [100, 0, 0], ...MID, sides: 8, fine: true }),
      ...wings(pollen),
      // 觸角（發現玩家時豎起）。
      ...pair(loft([[0.08, 0.22, -0.4, 0.012, 0.012], [0.2, 0.46, -0.42, 0.01, 0.01], [0.3, 0.52, -0.3, 0.02, 0.02], [0.34, 0.5, -0.22, 0.003, 0.003]], 'trim', 'crown', { sides: 5, fine: true, color: BRASS })),
      ...(pollen ? [sac(0, -0.2, 0.34, 0.17), sac(0.16, -0.1, 0.36, 0.14), sac(-0.16, -0.1, 0.36, 0.14), sac(0, -0.3, 0.2, 0.13), sac(0.11, -0.24, 0.22, 0.12), sac(-0.12, -0.23, 0.24, 0.12)] : []),
      cloth([0.1, 0.5, 0.16], [0, -0.3, 0.3], 'bob', { rot: [20, 0, 0] }),
      ...eliteCrowns([0, 0.4, -0.12], 0.15, 'bob'),
    ],
  };
}
