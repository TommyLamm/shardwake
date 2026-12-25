// 長眼：觀星者。三根極細的長足、窄長的袍身，頭是長鏡筒套著渾天儀的圓環；眼縫是圓環中一點（紅環圍著琥珀色的透鏡）。
import type { EnemyVisualDef, VisualPart } from '@/ai/EnemyDef';
import { BRASS, BRASS_FINISH, CLOTH_INDIGO, GRAPHITE, block, cloth, diamond, eliteCrowns, glyph, lathe, loft, pair, plate, ring } from '@/ai/warden/parts';

const NEAR = { lod: [0, 1] } as const;
const MID = { lod: [0, 2] } as const;

const leg = (x: number, z: number, anim: 'legL' | 'legR' | 'legBL'): VisualPart[] => [
  loft([[x * 0.25, 1.1, z * 0.25, 0.045, 0.045], [x * 0.88, 1.06, z * 0.88, 0.04, 0.04], [x * 1.02, 0.96, z * 1.02, 0.048, 0.048], [x * 1.02, 0.84, z * 1.02, 0.03, 0.03], [x, 0.05, z, 0.017, 0.017]], 'trim', anim, { sides: 6 }),
  loft([[x * 0.97, 0.09, z * 0.97, 0.03, 0.03], [x, 0.03, z, 0.06, 0.06], [x, 0.0, z, 0.05, 0.05]], 'body', anim, { sides: 6, ...MID }),
];

export function longsightVisual(): EnemyVisualDef {
  const petal = (a: number): VisualPart => {
    const t = (a * Math.PI) / 180;
    return plate([[-0.085, 0.36], [0.085, 0.36], [0.125, -0.1], [0.05, -0.4], [0, -0.46], [-0.05, -0.4], [-0.125, -0.1]], [Math.sin(t) * 0.235, 1.4, -Math.cos(t) * 0.235], 'plate', 'bob', { rot: [0, -a, 0], bend: 0.22, thickness: 0.026 });
  };
  return {
    bodyColor: GRAPHITE,
    trimColor: 0x4a5059,
    plateColor: BRASS,
    plateFinish: BRASS_FINISH,
    clothColor: CLOTH_INDIGO,
    focus: [0.24, 1.95, -1.25],
    crownOn: 'head',
    crownFold: 40,
    crownRest: 0.7,
    pivots: { legL: [-0.09, 1.16, -0.06], legR: [0.09, 1.16, -0.06], legBL: [0, 1.16, 0.1], head: [0, 1.88, 0], maskL: [0, 2.05, -0.25], maskR: [0, 2.05, -0.25], crown: [0, 2.05, 0] },
    slots: { crown: [0, 2.45, 0.1], shoulderL: [-0.26, 1.78, 0], shoulderR: [0.26, 1.78, 0], feet: [0, 0, 0] },
    parts: [
      ...leg(-0.34, -0.24, 'legL'),
      ...leg(0.34, -0.24, 'legR'),
      ...leg(0, 0.35, 'legBL'),
      // 髖部的轂、垂下的鉛錘。
      lathe([[0.05, 0.98], [0.2, 1.04], [0.24, 1.12], [0.2, 1.22], [0.1, 1.26]], [0, 0, 0], 'body', 'bob', { sides: 12 }),
      ring(0.5, 0.04, [0, 1.12, 0], 'trim', 'bob', { sides: 14, ...MID }),
      loft([[0, 1.0, 0, 0.012, 0.012], [0, 0.56, 0, 0.012, 0.012]], 'trim', 'bob', { sides: 4 }),
      diamond([0.12, 0.32, 0.12], [0, 0.42, 0], 'plate', 'bob', { sides: 6 }),
      // 四根擺：細桿吊著銅錘，隨身體輕晃。
      ...([[0.25, 0.2, 0.1], [-0.25, 0.2, 0.15], [0.17, -0.1, 0.13], [-0.17, -0.1, 0.08]] as const).map(([x, z, y]) => loft([[x * 0.9, 1.08, z, 0.011, 0.011], [x, y + 0.13, z, 0.011, 0.011], [x, y + 0.06, z, 0.03, 0.03], [x, y, z, 0.002, 0.002]], 'trim', 'bob', { sides: 4, color: BRASS })),
      // 袍身：窄長的軀幹外面六片長瓣。
      loft([[0, 1.16, 0, 0.17, 0.17], [0, 1.4, 0, 0.2, 0.2], [0, 1.66, 0, 0.19, 0.18], [0, 1.82, 0, 0.1, 0.1], [0, 1.94, 0, 0.07, 0.07]], 'body', 'bob', { sides: 10 }),
      ...[0, 60, 120, 180, 240, 300].map(petal),
      ...[30, 150, 210, 330].map((a) => block([0.014, 0.5, 0.014], [Math.sin((a * Math.PI) / 180) * 0.205, 1.42, -Math.cos((a * Math.PI) / 180) * 0.205], 'seam', 'bob', MID)),
      glyph(2, 0.12, 0.014, [0, 1.56, -0.262], 'bob'),
      ring(0.34, 0.045, [0, 1.8, 0], 'trim', 'bob', { sides: 14, ...MID, color: BRASS }),
      // 鏡筒：前端大、往後一節一節收細。
      lathe([[0.03, -0.86], [0.045, -0.84], [0.045, -0.56], [0.062, -0.55], [0.062, -0.38]], [0, 2.05, 0], 'trim', 'head', { rot: [-90, 0, 0], sides: 10, fine: true }),
      lathe([[0.1, -0.42], [0.14, -0.38], [0.15, -0.2], [0.17, -0.18], [0.17, 0.1], [0.19, 0.12], [0.195, 0.22], [0.16, 0.23], [0.15, 0.16]], [0, 2.05, 0], 'body', 'head', { rot: [-90, 0, 0], sides: 14, shade: 1.3 }),
      ...[0.05, -0.12].map((z) => ring(0.37, 0.03, [0, 2.05, -z], 'trim', 'head', { rot: [90, 0, 0], sides: 14, ...NEAR, color: BRASS })),
      // 面具：左右兩片半月，中間是透鏡與紅環。
      ...pair(plate([[0.012, 0.215], [0.1, 0.2], [0.19, 0.12], [0.225, 0], [0.19, -0.12], [0.1, -0.2], [0.012, -0.215], [0.012, -0.155], [0.08, -0.13], [0.135, -0.07], [0.152, 0], [0.135, 0.07], [0.08, 0.13], [0.012, 0.155]], [0, 2.05, -0.255], 'mask', 'maskR', { thickness: 0.04, bevel: 0.012 }), 'maskL'),
      ring(0.29, 0.028, [0, 2.05, -0.272], 'eye', 'head', { rot: [90, 0, 0], sides: 16 }),
      lathe([[0.001, 0], [0.11, 0], [0.11, 0.02]], [0, 2.05, -0.24], 'body', 'head', { rot: [-90, 0, 0], shade: 0.4, sides: 12, ...MID }),
      diamond([0.19, 0.19, 0.16], [0, 2.05, -0.3], 'weak', 'head', { rot: [0, 0, 0] }),
      // 右側的長槍管與左側的配重。
      loft([[0.24, 1.95, 0.34, 0.03, 0.05, 4], [0.24, 1.95, 0.06, 0.045, 0.06, 4], [0.24, 1.95, -0.2, 0.035, 0.045, 4], [0.24, 1.95, -0.26, 0.02, 0.02, 4]], 'body', 'head', { shade: 1.3 }),
      loft([[0.24, 1.95, -0.2, 0.02, 0.02], [0.24, 1.95, -1.27, 0.016, 0.016]], 'trim', 'head', { sides: 6, fine: true }),
      lathe([[0.02, -0.06], [0.036, -0.04], [0.036, 0.04], [0.02, 0.06]], [0.24, 1.95, -1.2], 'trim', 'head', { rot: [90, 0, 0], sides: 8, fine: true, color: BRASS }),
      block([0.014, 0.014, 0.36], [0.276, 1.97, -0.02], 'seam', 'head', MID),
      lathe([[0.02, -0.07], [0.055, -0.04], [0.055, 0.04], [0.02, 0.07]], [-0.25, 1.96, 0.04], 'trim', 'head', { rot: [90, 0, 0], sides: 8 }),
      // 渾天儀：正面一圈大環、側面一圈、斜的一圈（發現玩家時張開）。
      ring(0.98, 0.034, [0, 2.05, 0.04], 'plate', 'crown', { rot: [90, 0, 0], sides: 26, fine: true }),
      ring(0.86, 0.028, [0, 2.05, 0.04], 'trim', 'crown', { rot: [0, 0, 90], sides: 22, fine: true, color: BRASS }),
      ring(0.9, 0.022, [0, 2.05, 0.04], 'trim', 'crown', { rot: [24, 0, 18], sides: 22, fine: true, ...MID }),
      ...[0, 90, 180, 270].map((a) => diamond([0.05, 0.12, 0.04], [Math.sin((a * Math.PI) / 180) * 0.5, 2.05 + Math.cos((a * Math.PI) / 180) * 0.5, 0.04], 'plate', 'crown', { rot: [0, 0, -a], fine: true, ...MID })),
      ...pair(cloth([0.16, 0.95, 0.22], [0.14, 1.76, 0.19], 'bob', { rot: [0, 12, 0] })),
      ...eliteCrowns([0, 2.24, 0.02], 0.15, 'head'),
    ],
  };
}
