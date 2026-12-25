// 獵犬：墓前的石犬。低伏、肩高臀低，背上兩排尖鰭夾著散熱口（弱點），眼縫是兩道斜線。
// 變體爐犬：背鰭換成熱鐵片、嘴裡有火光；棘犬：背鰭換成荊棘、身上披著藤。
import type { EnemyVisualDef, LoftSection, VisualPart } from '@/ai/EnemyDef';
import { BRASS, CLOTH_WINE, GRAPHITE, block, cloth, diamond, eliteCrowns, loft, pair, plate, ring } from '@/ai/warden/parts';

export type HoundKind = 'stone' | 'slag' | 'thorn';
const NEAR = { lod: [0, 1] } as const;
const MID = { lod: [0, 2] } as const;

function legs(): VisualPart[] {
  const fore: LoftSection[] = [[0.21, 0.86, -0.5, 0.1, 0.16], [0.24, 0.55, -0.46, 0.08, 0.1], [0.245, 0.4, -0.5, 0.055, 0.065], [0.24, 0.12, -0.56, 0.05, 0.055], [0.24, 0.05, -0.56, 0.065, 0.075]];
  const hind: LoftSection[] = [[0.2, 0.78, 0.44, 0.1, 0.19], [0.235, 0.52, 0.4, 0.085, 0.13], [0.24, 0.36, 0.56, 0.05, 0.065], [0.24, 0.12, 0.5, 0.045, 0.05], [0.24, 0.05, 0.48, 0.06, 0.07]];
  const paw = (z: number, a: 'legFR' | 'legBR', l: 'legFL' | 'legBL'): VisualPart[] => pair(loft([[0.24, 0.045, z + 0.09, 0.055, 0.04, 3], [0.24, 0.045, z - 0.04, 0.085, 0.045, 3], [0.24, 0.02, z - 0.16, 0.06, 0.02, 3]], 'trim', a, { shade: 0.8 }), l);
  return [
    ...pair(loft(fore, 'body', 'legFR'), 'legFL'),
    ...pair(loft(hind, 'body', 'legBR'), 'legBL'),
    ...paw(-0.58, 'legFR', 'legFL'),
    ...paw(0.48, 'legBR', 'legBL'),
    ...pair(plate([[-0.06, -0.15], [0.06, -0.15], [0.075, 0.08], [0, 0.17], [-0.075, 0.08]], [0.245, 0.32, -0.595], 'plate', 'legFR', { bend: 0.09, thickness: 0.028, rot: [-8, 0, 0], ...MID }), 'legFL'),
    ...pair(plate([[-0.13, -0.2], [0.05, -0.22], [0.15, 0], [0.1, 0.17], [-0.1, 0.17]], [0.32, 0.62, 0.42], 'plate', 'legBR', { rot: [0, -90, -4], bend: 0.3, thickness: 0.03 }), 'legBL'),
  ];
}

function fins(kind: HoundKind): VisualPart[] {
  // [z, 高, 往後倒的角度]：肩最高，往臀遞減。
  const list = [[-0.62, 0.34, 26], [-0.42, 0.5, 30], [-0.18, 0.46, 36], [0.08, 0.37, 42], [0.32, 0.28, 48], [0.52, 0.2, 54]] as const;
  const out: VisualPart[] = [];
  list.forEach(([z, h, lean], i) => {
    const y = 1.08 - Math.max(0, z + 0.3) * 0.17;
    if (kind === 'thorn') {
      // 荊棘：粗細不一、方向雜亂的彎刺。
      for (const [dx, k, twist] of [[0.13, 1, 14], [0.2, 0.62, 38]] as const) {
        const a = ((lean * (i % 2 ? 0.7 : 1.15)) * Math.PI) / 180;
        const hh = h * k * (i % 2 ? 1.12 : 0.92);
        const lx = Math.sin((twist * Math.PI) / 180);
        out.push(...pair(loft([[dx, y - 0.06, z, 0.045, 0.045], [dx + lx * hh * 0.5, y + Math.cos(a) * hh * 0.55, z + Math.sin(a) * hh * 0.35, 0.03, 0.03], [dx + lx * hh * 0.8, y + Math.cos(a) * hh, z + Math.sin(a) * hh * 1.05, 0.002, 0.002]], 'trim', 'crown', { sides: 5, fine: true, color: 0x5c4c34, metalness: 0, roughness: 0.85, ...(k < 1 ? MID : {}) })));
      }
      return;
    }
    const w = 0.13 + h * 0.12;
    const hot = kind === 'slag';
    out.push(...pair(plate([[-w * 0.5, -0.06], [w * 0.55, -0.06], [w * 0.42, h * 0.45], [w * 0.95, h], [w * 0.1, h * 0.72], [-w * 0.35, h * 0.35]], [0.17, y, z], hot ? 'trim' : i % 2 ? 'trim' : 'plate', 'crown', { rot: [0, -90, -12], thickness: hot ? 0.04 : 0.032, bevel: 0.012, fine: true, ...(hot ? { color: 0x2b2624 } : i % 2 ? { color: BRASS } : {}) })));
    // 熱鐵片：刃口燒紅。
    if (hot) out.push(...pair(plate([[w * 0.5, h * 0.42], [w * 0.98, h * 1.01], [w * 0.12, h * 0.74], [w * 0.1, h * 0.52]], [0.17, y, z], 'ember', 'crown', { rot: [0, -90, -12], thickness: 0.046, bevel: 0.004, fine: true })));
  });
  return out;
}

/** 一片石牌：上緣藏在腹內，下緣收尖。 */
const tablet = (x: number, z: number, bottom: number, yaw: number): VisualPart => plate([[-0.045, 0.66 - bottom], [0.045, 0.66 - bottom], [0.062, 0.1], [0, 0], [-0.062, 0.1]], [x, bottom, z], 'plate', 'bob', { rot: [0, yaw, 0], thickness: 0.028, bevel: 0.008, shade: 0.8 });

const vine = (sections: readonly LoftSection[], x = {}): VisualPart => loft(sections, 'trim', 'bob', { sides: 5, color: 0x3f4326, metalness: 0, roughness: 0.9, ...x });

export function houndVisual(kind: HoundKind = 'stone'): EnemyVisualDef {
  const slag = kind === 'slag';
  const thorn = kind === 'thorn';
  return {
    bodyColor: slag ? 0x1c1817 : thorn ? 0x23241d : GRAPHITE,
    trimColor: slag ? 0x3a3230 : 0x474c55,
    plateColor: slag ? 0x342c28 : thorn ? 0x66664c : 0x8a8478,
    clothColor: CLOTH_WINE,
    focus: [0, 0.86, -1.1],
    crownOn: 'bob',
    crownFold: 6,
    crownRest: 0.82,
    pivots: { legFL: [-0.22, 0.84, -0.48], legFR: [0.22, 0.84, -0.48], legBL: [-0.21, 0.76, 0.44], legBR: [0.21, 0.76, 0.44], head: [0, 0.94, -0.66], maskL: [0, 0.95, -1], maskR: [0, 0.95, -1], crown: [0, 0.96, -0.1], tail: [0, 0.9, 0.68] },
    slots: { crown: [0, 1.2, -0.72], shoulderL: [-0.32, 1.0, -0.45], shoulderR: [0.32, 1.0, -0.45], feet: [0, 0, 0] },
    parts: [
      // 軀幹：胸深、腰收、臀低。
      loft([[0, 0.86, -0.78, 0.17, 0.17], [0, 0.83, -0.58, 0.29, 0.27], [0, 0.82, -0.3, 0.3, 0.27], [0, 0.82, 0.08, 0.26, 0.22], [0, 0.8, 0.42, 0.27, 0.21], [0, 0.8, 0.68, 0.15, 0.14]], 'body', 'bob', { sides: 12 }),
      loft([[0, 0.86, -0.6, 0.18, 0.2], [0, 0.93, -0.76, 0.15, 0.17], [0, 0.95, -0.86, 0.13, 0.13]], 'body', 'head'),
      // 肩甲、肋甲、臀甲。
      ...pair(plate([[-0.24, -0.2], [0.05, -0.27], [0.22, -0.08], [0.22, 0.14], [0.06, 0.25], [-0.2, 0.2]], [0.315, 0.86, -0.46], 'plate', 'bob', { rot: [0, -90, 8], bend: 0.34, thickness: 0.045 })),
      ...pair(plate([[-0.16, -0.16], [0.14, -0.2], [0.18, 0.1], [0, 0.17], [-0.16, 0.13]], [0.295, 0.81, -0.05], slag ? 'trim' : 'plate', 'bob', { rot: [0, -90, 5], bend: 0.3, thickness: 0.032 })),
      ...[-0.22, -0.02, 0.16].flatMap((z) => pair(loft([[0.27, 0.98, z, 0.018, 0.03], [0.315, 0.8, z + 0.04, 0.018, 0.03], [0.24, 0.62, z + 0.08, 0.014, 0.024]], 'trim', 'bob', { ...NEAR, sides: 6 }))),
      ...[-0.13, 0.21].flatMap((z) => pair(block([0.014, 0.2, 0.014], [0.3, 0.8, z], slag ? 'ember' : 'seam', 'bob', { rot: [-14, 0, 0], ...MID }))),
      // 項圈與胸前的墜飾。
      ring(0.4, 0.05, [0, 0.9, -0.74], 'trim', 'head', { rot: [68, 0, 0], sides: 14, ...MID, color: BRASS }),
      plate([[-0.09, 0.05], [0, -0.13], [0.09, 0.05], [0, 0.1]], [0, 0.7, -0.83], 'plate', 'bob', { thickness: 0.03, rot: [18, 0, 0], ...MID }),
      // 散熱口：深色的槽，裡面三顆菱形弱點。
      loft([[0, 1.03, -0.12, 0.13, 0.03, 4], [0, 1.05, 0.0, 0.17, 0.045, 4], [0, 1.03, 0.46, 0.15, 0.045, 4], [0, 0.99, 0.56, 0.11, 0.03, 4]], 'body', 'bob', { shade: 0.6 }),
      ...[0.02, 0.21, 0.4].map((z, i) => diamond([0.2, 0.17, 0.17], [0, 1.1 - i * 0.012, z], 'weak', 'bob', { rot: [0, 0, 0] })),
      // 頭：長吻、下顎、豎耳；面具蓋住上半張臉。
      loft([[0, 0.94, -0.76, 0.13, 0.14], [0, 0.96, -0.9, 0.14, 0.13], [0, 0.92, -1.0, 0.1, 0.09], [0, 0.88, -1.16, 0.065, 0.055, 3], [0, 0.87, -1.2, 0.04, 0.035, 3]], 'body', 'head'),
      loft([[0, 0.83, -0.86, 0.09, 0.04], [0, 0.78, -1.02, 0.065, 0.032], [0, 0.785, -1.15, 0.035, 0.018]], 'trim', 'head', MID),
      ...pair(plate([[0.012, -0.25], [0.05, -0.23], [0.075, -0.08], [0.14, 0.02], [0.135, 0.13], [0.07, 0.2], [0.012, 0.16]], [0, 1.025, -0.99], 'mask', 'maskR', { rot: [58, 0, 0], bend: 0.13, thickness: 0.032 }), 'maskL'),
      ...pair(block([0.115, 0.032, 0.03], [0.083, 0.985, -1.035], 'eye', 'head', { rot: [0, -34, 27], bevel: 0 })),
      ...pair(plate([[-0.05, 0], [0.05, 0], [0.028, 0.2], [0, 0.29], [-0.038, 0.17]], [0.095, 1.03, -0.8], 'plate', 'crown', { rot: [-14, 24, -9], thickness: 0.026, fine: true }), 'crown'),
      ...(slag ? [loft([[0, 0.835, -0.96, 0.05, 0.03], [0, 0.825, -1.13, 0.03, 0.018]], 'ember', 'head', MID)] : []),
      ...pair(loft([[0.045, 0.85, -1.15, 0.014, 0.014], [0.048, 0.775, -1.17, 0.002, 0.002]], 'plate', 'head', { ...NEAR, sides: 5 })),
      // 尾：一節一節的刃。
      loft([[0, 0.88, 0.62, 0.05, 0.05], [0, 0.94, 0.78, 0.035, 0.045], [0, 0.9, 0.94, 0.026, 0.05], [0, 0.78, 1.1, 0.003, 0.006]], 'trim', 'tail', { fine: true, sides: 6 }),
      ...legs(),
      // 腹下垂掛的石牌：兩側各三片、胸前與臀後各一片（側面看是一排流蘇，腿間不會是空的）。
      ...[-0.27, -0.03, 0.2].flatMap((z, i) => pair(tablet(0.215, z, i === 1 ? 0.13 : 0.17, -90))),
      tablet(0, -0.42, 0.16, 0),
      tablet(0, 0.34, 0.18, 0),
      ...fins(kind),
      ...(thorn
        ? [
            ...pair(vine([[0.05, 1.08, -0.62, 0.03, 0.03], [0.27, 0.98, -0.5, 0.032, 0.032], [0.355, 0.76, -0.34, 0.032, 0.032], [0.27, 0.58, -0.14, 0.028, 0.028], [0.05, 0.56, 0.02, 0.022, 0.022]])),
            ...pair(vine([[0.2, 1.02, 0.02, 0.026, 0.026], [0.31, 0.88, 0.16, 0.028, 0.028], [0.33, 0.68, 0.32, 0.026, 0.026], [0.22, 0.56, 0.5, 0.02, 0.02]], MID)),
            ...pair(cloth([0.62, 0.34, 0.5], [0.345, 0.84, 0.02], 'bob', { rot: [0, -90, 0], color: 0x3a4022 })),
          ]
        : pair(cloth([0.5, 0.34, 0.42], [0.345, 0.79, 0.06], 'bob', { rot: [0, -90, 0] }))),
      ...eliteCrowns([0, 1.13, -0.78], 0.13, 'head', -8),
    ],
  };
}
