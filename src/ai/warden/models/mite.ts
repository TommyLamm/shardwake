// 蟎雷：陪葬的陶罐。圓罐、兩只耳把、四隻短腳；罐口一圈是眼縫，罐身的裂縫隨引信變亮，核心（弱點）在罐口裡。變體霜雷：罐口長出一叢冰晶。
import type { EnemyVisualDef, VisualPart } from '@/ai/EnemyDef';
import { BRASS, GRAPHITE, block, diamond, eliteCrowns, lathe, loft, pair, ring } from '@/ai/warden/parts';

const NEAR = { lod: [0, 1] } as const;
const MID = { lod: [0, 2] } as const;

/** 罐身的輪廓（半徑、高）。 */
const JAR: readonly (readonly [number, number])[] = [[0.09, 0.09], [0.17, 0.13], [0.29, 0.26], [0.325, 0.38], [0.285, 0.5], [0.19, 0.58], [0.155, 0.61], [0.185, 0.645], [0.18, 0.67], [0.13, 0.665], [0.11, 0.61]];

function radiusAt(y: number): number {
  for (let i = 1; i < 7; i++) {
    const [a, b] = [JAR[i - 1]!, JAR[i]!];
    if (y <= b[1]) return a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]);
  }
  return 0.16;
}

/** 沿罐身的一道裂縫：[角度（度）, 高]。 */
function crack(points: readonly (readonly [number, number])[], w: number, x: Partial<VisualPart> = {}): VisualPart {
  return loft(points.map(([a, y], i) => {
    const r = radiusAt(y) + 0.002;
    const t = (a * Math.PI) / 180;
    const k = i === points.length - 1 ? 0.25 : 1;
    return [Math.sin(t) * r, y, -Math.cos(t) * r, w * k, w * k] as const;
  }), 'seam', 'bob', { sides: 4, ...x });
}

export function miteVisual(frost = false): EnemyVisualDef {
  const leg = (z: number, a: 'legFR' | 'legBR', l: 'legFL' | 'legBL'): VisualPart[] => {
    const s = Math.sign(z);
    return [
      ...pair(loft([[0.17, 0.24, z * 0.62, 0.05, 0.05], [0.33, 0.25, z * 1.25, 0.04, 0.04], [0.36, 0.2, z * 1.4, 0.038, 0.038], [0.34, 0.02, z * 1.5, 0.022, 0.022]], 'trim', a, { sides: 6, fine: true, lod: [0, 3] }), l),
      ...pair(loft([[0.31, 0.285, z * 1.18, 0.05, 0.02], [0.375, 0.24, z * 1.42, 0.045, 0.018], [0.38, 0.15, z * 1.5 + s * 0.01, 0.03, 0.012]], 'plate', a, { sides: 6, ...NEAR, fine: true }), l),
    ];
  };
  const ice = (x: number, y: number, z: number, h: number, w: number, rx: number, rz: number): VisualPart => diamond([w, h, w], [x, y, z], 'crystal', 'crown', { sides: 5, rot: [rx, 20, rz], fine: true });
  return {
    bodyColor: frost ? 0x343c44 : 0x3a2820,
    trimColor: 0x474c55,
    plateColor: frost ? 0x8fa0aa : 0x8a6a4a,
    focus: [0, 0.66, 0],
    crownOn: 'bob',
    crownFold: 0,
    crownRest: 0.75,
    pivots: { legFL: [-0.17, 0.25, -0.12], legFR: [0.17, 0.25, -0.12], legBL: [-0.17, 0.25, 0.12], legBR: [0.17, 0.25, 0.12], crown: [0, 0.55, 0] },
    slots: { crown: [0, 0.72, 0], shoulderL: [-0.3, 0.5, 0], shoulderR: [0.3, 0.5, 0], feet: [0, 0, 0] },
    parts: [
      lathe(JAR, [0, 0, 0], 'body', 'bob', { sides: 16, roughness: 0.75, metalness: 0 }),
      // 罐肩的飾帶、罐口、耳把。
      lathe([[0.262, 0.52], [0.285, 0.515], [0.235, 0.565], [0.215, 0.565]], [0, 0, 0], 'plate', 'bob', { sides: 16 }),
      lathe([[0.31, 0.29], [0.335, 0.33], [0.34, 0.36], [0.32, 0.36]], [0, 0, 0], 'plate', 'bob', { sides: 16, ...MID }),
      ...pair(loft([[0.17, 0.62, 0, 0.022, 0.034], [0.32, 0.64, 0, 0.022, 0.034], [0.39, 0.55, 0, 0.022, 0.034], [0.36, 0.45, 0, 0.022, 0.034], [0.28, 0.4, 0, 0.022, 0.034]], 'trim', 'bob', { sides: 6, fine: true, color: BRASS, lod: [0, 3] })),
      // 眼縫：罐口一圈。弱點：罐口裡的核心。
      ring(0.4, 0.032, [0, 0.655, 0], 'eye', 'bob', { sides: 16 }),
      diamond([0.24, 0.17, 0.24], [0, 0.665, 0], 'weak', 'bob', { sides: 8 }),
      // 裂縫（往罐口匯集）。
      crack([[-8, 0.6], [6, 0.5], [-10, 0.42], [4, 0.33], [-6, 0.24]], 0.013),
      crack([[70, 0.6], [84, 0.5], [66, 0.41], [82, 0.3]], 0.012, MID),
      crack([[150, 0.6], [168, 0.48], [150, 0.4], [170, 0.28]], 0.012),
      crack([[-80, 0.6], [-66, 0.49], [-84, 0.38], [-70, 0.27]], 0.012, MID),
      crack([[4, 0.42], [22, 0.37], [32, 0.4]], 0.009, NEAR),
      crack([[-84, 0.42], [-104, 0.36], [-112, 0.3]], 0.009, NEAR),
      crack([[160, 0.44], [140, 0.36], [128, 0.38]], 0.009, NEAR),
      ...pair(block([0.06, 0.05, 0.02], [0.09, 0.44, -0.3], 'plate', 'bob', { rot: [0, -18, 0], ...NEAR })),
      loft([[0, 0.12, 0, 0.12, 0.12], [0, 0.18, 0, 0.2, 0.2]], 'trim', 'bob', { ...MID, sides: 8, color: GRAPHITE }),
      ...leg(-0.19, 'legFR', 'legFL'),
      ...leg(0.19, 'legBR', 'legBL'),
      ...(frost
        ? [ice(0.12, 0.76, -0.06, 0.38, 0.1, -8, -24), ice(-0.13, 0.78, -0.02, 0.44, 0.11, 0, 26), ice(0.03, 0.82, 0.13, 0.46, 0.11, 18, -4), ice(-0.08, 0.72, -0.14, 0.28, 0.08, -34, 14), ice(0.2, 0.68, 0.08, 0.32, 0.085, 14, -52), ice(-0.22, 0.66, 0.08, 0.3, 0.085, 14, 54), ice(0.28, 0.46, -0.12, 0.2, 0.07, -20, -70), ice(-0.27, 0.42, 0.16, 0.2, 0.07, 30, 70)]
        : []),
      ...eliteCrowns([0, 0.74, 0], 0.14, 'bob'),
    ],
  };
}
