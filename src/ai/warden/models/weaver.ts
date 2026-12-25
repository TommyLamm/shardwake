// 織網者：織命的祭司。傘狀的披肩與布幔、兜帽裡的面具（三點成三角的眼縫），兩對下垂的長臂，腹下是發光的紡錘（弱點）。
// 砲台：祭司插下的香柱——束腰的台座、旋轉的頭、三支香。
import type { EnemyVisualDef, VisualPart } from '@/ai/EnemyDef';
import { BRASS, BRASS_FINISH, CLOTH_INDIGO, GRAPHITE, STONE, block, cloth, diamond, eliteCrowns, lathe, loft, pair, plate, ring } from '@/ai/warden/parts';

const NEAR = { lod: [0, 1] } as const;
const MID = { lod: [0, 2] } as const;

export function weaverVisual(): EnemyVisualDef {
  // 傘面的一片：從領口往外斜下到傘緣，邊緣微微上翹。
  const gore = (a: number, i: number): VisualPart => {
    const t = (a * Math.PI) / 180;
    const at = (r: number, y: number, w: number, h: number): readonly [number, number, number, number, number] => [Math.sin(t) * r, y, -Math.cos(t) * r, w, h];
    return loft([at(0.17, 0.33, 0.05, 0.014), at(0.34, 0.2, 0.13, 0.018), at(0.5, 0.0, 0.2, 0.018), at(0.55, -0.06, 0.03, 0.008)], i % 2 ? 'trim' : 'plate', 'bob', { sides: 6, ...(i % 2 ? { shade: 0.9 } : {}) });
  };
  const arm = (x: number, z: number, len: number, x2: number): VisualPart => loft([[x, 0.02, z, 0.032, 0.032], [x + x2, -0.26, z * 1.25, 0.028, 0.028], [x + x2 * 1.1, -0.32, z * 1.3, 0.036, 0.036], [x + x2 * 0.5, -0.32 - len * 0.6, z * 1.5, 0.018, 0.018], [x + x2 * 0.1, -0.32 - len, z * 1.7, 0.004, 0.004]], 'trim', 'armR', { sides: 6, fine: true });
  return {
    bodyColor: GRAPHITE,
    trimColor: 0x474c55,
    plateColor: STONE,
    clothColor: CLOTH_INDIGO,
    focus: [0, -0.5, 0],
    crownOn: 'bob',
    crownFold: 24,
    armRaise: 34,
    pivots: { armL: [-0.3, 0.04, 0], armR: [0.3, 0.04, 0], head: [0, 0.2, -0.05], maskL: [0, 0.32, -0.25], maskR: [0, 0.32, -0.25], crown: [0, 0.42, 0.1], spin: [0, 0.6, 0.02] },
    slots: { crown: [0, 0.66, 0.05], shoulderL: [-0.42, 0.14, 0], shoulderR: [0.42, 0.14, 0], feet: [0, -0.7, 0] },
    parts: [
      // 內部機體與傘面。
      loft([[0, -0.36, 0, 0.15, 0.15], [0, -0.2, 0, 0.3, 0.3], [0, 0.0, 0, 0.37, 0.37], [0, 0.18, 0, 0.28, 0.28], [0, 0.34, 0, 0.14, 0.14]], 'body', 'bob', { sides: 12 }),
      ...[22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5].map(gore),
      ring(1.0, 0.036, [0, -0.03, 0], 'trim', 'bob', { sides: 18, color: BRASS, fine: true }),
      ...[45, 135, 225, 315].map((a) => block([0.016, 0.3, 0.016], [Math.sin((a * Math.PI) / 180) * 0.345, -0.16, -Math.cos((a * Math.PI) / 180) * 0.345], 'seam', 'bob', { ...MID, rot: [0, -a, 0] })),
      // 兜帽與面具。
      loft([[0, 0.2, -0.05, 0.16, 0.16], [0, 0.34, -0.06, 0.15, 0.16], [0, 0.45, -0.02, 0.1, 0.12], [0, 0.54, 0.05, 0.02, 0.03]], 'body', 'head', { shade: 1.2 }),
      ...pair(plate([[0.01, -0.2], [0.06, -0.15], [0.12, 0.02], [0.115, 0.13], [0.06, 0.19], [0.01, 0.2]], [0, 0.32, -0.235], 'mask', 'maskR', { bend: 0.17, thickness: 0.032, rot: [4, 0, 0] }), 'maskL'),
      ...pair(diamond([0.07, 0.065, 0.06], [0.05, 0.33, -0.262], 'eye', 'head', { rot: [0, 0, 0] })),
      diamond([0.07, 0.065, 0.06], [0, 0.42, -0.262], 'eye', 'head', { rot: [0, 0, 0] }),
      // 紡錘（弱點）：上下各一個錠，中間是光。
      lathe([[0.03, -0.32], [0.13, -0.35], [0.15, -0.38], [0.05, -0.4]], [0, 0, 0], 'trim', 'bob', { sides: 10, ...MID, color: BRASS }),
      diamond([0.32, 0.4, 0.32], [0, -0.52, 0], 'weak', 'bob', { sides: 6 }),
      loft([[0, -0.66, 0, 0.05, 0.05], [0, -0.74, 0, 0.03, 0.03], [0, -1.02, 0, 0.004, 0.004]], 'trim', 'bob', { sides: 6, fine: true, color: BRASS }),
      ring(0.38, 0.026, [0, -0.52, 0], 'trim', 'bob', { ...MID, sides: 14, color: BRASS }),
      // 兩對下垂的長臂。
      ...pair(arm(0.32, -0.1, 0.72, 0.2), 'armL'),
      ...pair(arm(0.3, 0.12, 0.6, 0.1), 'armL'),
      ...pair(lathe([[0.02, -0.05], [0.06, 0], [0.02, 0.05]], [0.32, 0.03, -0.09], 'plate', 'armR', { rot: [0, 0, 90], sides: 8, ...NEAR }), 'armL'),
      // 頭上轉動的紡輪。
      ring(0.62, 0.03, [0, 0.6, 0.02], 'plate', 'spin', { sides: 18, fine: true }),
      ...[0, 90, 180, 270].map((a) => diamond([0.06, 0.13, 0.06], [Math.sin((a * Math.PI) / 180) * 0.3, 0.6, 0.02 + Math.cos((a * Math.PI) / 180) * 0.3], 'trim', 'spin', { fine: true, ...MID, color: BRASS })),
      ...[0, 90].map((a) => block([0.58, 0.014, 0.014], [0, 0.6, 0.02], 'trim', 'spin', { rot: [0, a, 0], fine: true, ...MID })),
      ...pair(loft([[0.05, 0.42, 0.08, 0.014, 0.014], [0.2, 0.66, 0.16, 0.012, 0.012], [0.24, 0.84, 0.14, 0.003, 0.003]], 'trim', 'crown', { sides: 5, fine: true, color: BRASS })),
      // 布幔：傘緣垂下六片，正面留空。
      ...[60, 100, 145, 180, 215, 260, 300].map((a) => cloth([0.3, a > 120 && a < 240 ? 0.24 : 0.36, 0.34], [Math.sin((a * Math.PI) / 180) * 0.48, -0.04, -Math.cos((a * Math.PI) / 180) * 0.48], 'bob', { rot: [0, -a, 0], bend: 0.48 })),
      ...eliteCrowns([0, 0.5, 0.0], 0.15, 'head'),
    ],
  };
}

export function turretVisual(): EnemyVisualDef {
  const stick = (x: number, z: number, h: number, a: number): VisualPart[] => [
    loft([[x, 0.86, z, 0.013, 0.013], [x + a, 0.86 + h, z + 0.04, 0.011, 0.011]], 'trim', 'crown', { sides: 5, fine: true, color: 0x6a4a34, metalness: 0 }),
    diamond([0.045, 0.07, 0.045], [x + a * 1.03, 0.87 + h, z + 0.042], 'ember', 'crown', { fine: true }),
  ];
  return {
    bodyColor: GRAPHITE,
    trimColor: 0x474c55,
    plateColor: BRASS,
    plateFinish: BRASS_FINISH,
    focus: [0, 0.8, -0.6],
    crownOn: 'head',
    crownFold: 0,
    crownRest: 0.7,
    pivots: { head: [0, 0.8, 0], crown: [0, 0.86, 0.06], maskL: [0, 0.8, -0.2], maskR: [0, 0.8, -0.2] },
    slots: { crown: [0, 1.0, 0.05], shoulderL: [-0.24, 0.8, 0], shoulderR: [0.24, 0.8, 0], feet: [0, 0, 0] },
    parts: [
      // 束腰的台座：方底、四片立鰭、柱身、承盤。
      loft([[0, 0.0, 0, 0.33, 0.33, 8], [0, 0.08, 0, 0.33, 0.33, 8], [0, 0.11, 0, 0.26, 0.26, 8], [0, 0.17, 0, 0.24, 0.24, 8]], 'plate', 'none', { shade: 0.8 }),
      lathe([[0.18, 0.14], [0.13, 0.26], [0.115, 0.4], [0.14, 0.52], [0.22, 0.6], [0.24, 0.66], [0.1, 0.68]], [0, 0, 0], 'body', 'none', { sides: 12 }),
      ...[45, 135, 225, 315].map((a) => plate([[0.06, -0.2], [0.33, -0.2], [0.24, 0.0], [0.24, 0.12], [0.32, 0.26], [0.06, 0.26]], [0, 0.36, 0], 'trim', 'none', { rot: [0, a, 0], thickness: 0.035 })),
      ...[0, 90, 180, 270].map((a) => block([0.02, 0.3, 0.02], [Math.sin((a * Math.PI) / 180) * 0.125, 0.38, Math.cos((a * Math.PI) / 180) * 0.125], 'seam', 'none', MID)),
      ring(0.5, 0.035, [0, 0.64, 0], 'trim', 'none', { sides: 14, ...MID, color: BRASS }),
      // 旋轉的頭：雙管、單點的眼縫、後面的弱點。
      loft([[0, 0.8, 0.2, 0.13, 0.1, 4], [0, 0.8, 0.06, 0.2, 0.13, 4], [0, 0.8, -0.14, 0.19, 0.125, 4], [0, 0.8, -0.21, 0.13, 0.09, 4]], 'body', 'head', { shade: 1.2 }),
      ...pair(plate([[0.012, -0.12], [0.15, -0.1], [0.21, 0], [0.16, 0.12], [0.012, 0.15]], [0, 0.8, -0.21], 'mask', 'maskR', { bend: 0.3, thickness: 0.03 }), 'maskL'),
      diamond([0.09, 0.1, 0.06], [0, 0.82, -0.23], 'eye', 'head', { rot: [0, 0, 0] }),
      ...pair(lathe([[0.02, -0.3], [0.024, 0.24], [0.034, 0.25], [0.034, 0.3], [0.02, 0.3]], [0.1, 0.8, -0.4], 'trim', 'head', { rot: [-90, 0, 0], sides: 7, fine: true })),
      diamond([0.17, 0.18, 0.12], [0, 0.8, 0.24], 'weak', 'head', { rot: [0, 0, 0] }),
      ring(0.24, 0.03, [0, 0.8, 0.21], 'trim', 'head', { rot: [90, 0, 0], sides: 12, ...MID, color: BRASS }),
      ...stick(0, 0.05, 0.46, 0),
      ...stick(-0.1, 0.06, 0.32, -0.07),
      ...stick(0.1, 0.06, 0.38, 0.06),
      ...eliteCrowns([0, 0.92, 0.0], 0.13, 'head'),
    ],
  };
}
