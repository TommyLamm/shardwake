// 瞄具（M6-02）：每種原型一具自己的瞄具與分劃。純函式排出部件；分劃由 reticleMaterial.ts 的著色器畫在鏡片上。
//
// - rifle 全像瞄具（圓角窗 + 斷環）、shotgun 大環瞄具（散布環）、pistol 迷你紅點（倒角窗 + 三角）、smg 微型管狀紅點、
//   burst 稜鏡鏡（管狀 + 箭頭與彈道刻度）、launcher 立式表尺窗（落點梯）、beam 六角雙框（三弧）、lmg 寬視野窗（橫桿）、
//   sniper 高倍率狙擊鏡（開鏡後由 ui/ScopeOverlay 接手）。
// - 分劃是準直的：畫在「槍的前方方向」上，和眼睛在鏡片後的位置無關，所以槍身擺動時分劃仍指著槍口方向。
// - sight = 鏡片中心；開鏡時眼睛在它正後方。鏡片開口內不得有其他部件（tests/weapon-optics.test.ts）。
import { PartList, insetPolygon, regularPolygon, roundedRect, type V2, type V3 } from '@/weapons/modelParts';
import type { WeaponModelDef } from '@/weapons/WeaponDef';

/** 分劃樣式（著色器內的編號 = 陣列順序）。 */
export const RETICLE_STYLES = ['holo', 'spread', 'delta', 'micro', 'chevron', 'ladder', 'tri', 'bar'] as const;
export type ReticleStyle = (typeof RETICLE_STYLES)[number];

export interface ReticleDef {
  style: ReticleStyle;
  /** 分劃顏色（sRGB hex）。 */
  color: string;
}

export interface OpticAnchors {
  mx: number;
  w: number;
  h: number;
  len: number;
  top: number;
  frame: string;
  /** 基座高度與瞄具中心 z。 */
  base: number;
  z: number;
}

export interface OpticOut {
  sight: V3;
  reticle: ReticleDef | null;
}

/** 每種原型的分劃。 */
export const RETICLES: Record<string, ReticleDef> = {
  rifle: { style: 'holo', color: '#ff4a3a' },
  shotgun: { style: 'spread', color: '#ffb02e' },
  pistol: { style: 'delta', color: '#ff5a2a' },
  smg: { style: 'micro', color: '#58ff8a' },
  burst: { style: 'chevron', color: '#ff3d3d' },
  launcher: { style: 'ladder', color: '#ffc845' },
  beam: { style: 'tri', color: '#5fe6ff' },
  lmg: { style: 'bar', color: '#ff7a2a' },
};

const SIDES = [-1, 1] as const;

export function addOptic(P: PartList, kind: WeaponModelDef['optic'], a: Readonly<OpticAnchors>): OpticOut {
  if (kind === 'scope') return addScope(P, a);
  if (kind === 'none') return addIronSights(P, a);
  const build = OPTICS[a.frame] ?? addHolo;
  return { sight: build(P, a), reticle: RETICLES[a.frame] ?? RETICLES.rifle! };
}

type OpticBuilder = (P: PartList, a: Readonly<OpticAnchors>) => V3;

const OPTICS: Record<string, OpticBuilder> = {
  rifle: addHolo,
  shotgun: addRing,
  pistol: addMiniReflex,
  smg: addMicroTube,
  burst: addPrism,
  launcher: addLeaf,
  beam: addHex,
  lmg: addWide,
};

function detailed(P: PartList, fn: () => void): void {
  const prev = P.detail;
  P.detail = true;
  fn();
  P.detail = prev;
}

/** 窗框 + 鏡片（鏡片比框的開口略大，塞進框裡）。 */
function window(P: PartList, outline: readonly V2[], wall: number, length: number, center: V3, paneZ: number, mat: 'metal' | 'dark' | 'body' = 'metal'): void {
  P.frame('reflexFrame', outline, wall, length, center, mat);
  P.pane('reflexGlass', insetPolygon(outline, wall * 0.7), [center[0], center[1], paneZ]);
}

/** 突擊步槍：全像瞄具。 */
function addHolo(P: PartList, a: Readonly<OpticAnchors>): V3 {
  const { mx, base, z } = a;
  const W = 0.052;
  const H = 0.043;
  const axis = base + 0.013 + H / 2;
  P.prism('reflexBase', 0.034, [[z - 0.034, base], [z - 0.03, base + 0.014], [z + 0.022, base + 0.014], [z + 0.036, base + 0.007], [z + 0.036, base]], 'dark', 'static', { x: mx });
  window(P, roundedRect(W, H, 0.008), 0.0034, 0.026, [mx, axis, z - 0.01], z - 0.012, 'dark');
  // 外罩：前緣護框與側板。
  P.frame('reflexHood', roundedRect(W + 0.005, H + 0.005, 0.01), 0.0036, 0.007, [mx, axis, z - 0.02], 'metal');
  for (const s of SIDES) P.prism(`reflexWing${s}`, 0.003, [[z - 0.03, base + 0.006], [z - 0.02, axis - 0.004], [z + 0.002, axis - 0.004], [z + 0.018, base + 0.006]], 'metal', 'static', { x: mx + s * (W / 2 + 0.0008) });
  detailed(P, () => {
    P.cylX('reflexKnob', 0.0065, 0.012, [mx + 0.022, base + 0.007, z + 0.014], 'trim', 'static', 12);
    P.cylX('reflexBattery', 0.0075, 0.04, [mx, base + 0.007, z - 0.026], 'metal', 'static', 12);
    for (let i = 0; i < 2; i++) P.box(`reflexButton${i}`, [0.006, 0.002, 0.005], [mx - 0.006 + i * 0.012, base + 0.0115, z + 0.028], 'trim').bevel = 0;
  });
  return [mx, axis, z - 0.012];
}

/** 霰彈槍：開放式大環，環內只有一圈散布分劃。 */
function addRing(P: PartList, a: Readonly<OpticAnchors>): V3 {
  const { mx, base, z } = a;
  const R = 0.029;
  const axis = base + 0.013 + R;
  P.prism('reflexBase', 0.026, [[z - 0.036, base - 0.001], [z - 0.026, base + 0.01], [z + 0.018, base + 0.01], [z + 0.032, base - 0.001]], 'metal', 'static', { x: mx });
  P.prism('ringNeck', 0.012, [[z - 0.02, base + 0.008], [z - 0.013, base + 0.0165], [z + 0.001, base + 0.0165], [z + 0.012, base + 0.008]], 'metal', 'static', { x: mx });
  window(P, regularPolygon(R, 28), 0.0036, 0.012, [mx, axis, z - 0.006], z - 0.006, 'metal');
  detailed(P, () => {
    // 環上的三個定位凸耳。
    for (let i = 0; i < 3; i++) {
      const t = ((30 + i * 60) * Math.PI) / 180;
      P.box(`ringLug${i}`, [0.006, 0.009, 0.007], [mx + Math.cos(t) * (R + 0.0012), axis + Math.sin(t) * (R + 0.0012), z - 0.006], 'trim', 'static', [0, 0, (t * 180) / Math.PI]);
    }
    for (const d of SIDES) P.cylX(`ringBolt${d}`, 0.0035, 0.029, [mx, base + 0.004, z + d * 0.014], 'trim', 'static', 8);
  });
  return [mx, axis, z - 0.006];
}

/** 手炮：低底座的迷你紅點，上窄下寬的倒角窗。 */
function addMiniReflex(P: PartList, a: Readonly<OpticAnchors>): V3 {
  const { mx, base, z } = a;
  const H = 0.034;
  const axis = base + 0.008 + H / 2;
  const outline: V2[] = [[0.0225, -H / 2], [0.0225, 0.004], [0.0165, H / 2], [-0.0165, H / 2], [-0.0225, 0.004], [-0.0225, -H / 2]];
  P.prism('reflexBase', 0.04, [[z - 0.018, base - 0.004], [z - 0.018, base + 0.0085], [z + 0.012, base + 0.0085], [z + 0.03, base + 0.004], [z + 0.03, base - 0.004]], 'metal', 'static', { x: mx });
  window(P, outline, 0.0032, 0.011, [mx, axis, z - 0.0115], z - 0.0115, 'metal');
  detailed(P, () => {
    for (const s of SIDES) P.prism(`reflexGuard${s}`, 0.0026, [[z - 0.012, base + 0.004], [z - 0.008, axis + 0.002], [z - 0.004, axis + 0.002], [z + 0.016, base + 0.004]], 'metal', 'static', { x: mx + s * 0.0212 });
    P.cylY('reflexScrew', 0.004, 0.003, [mx, base + 0.0075, z + 0.016], 'trim', 'static', 10);
  });
  return [mx, axis, z - 0.0115];
}

/** 衝鋒槍：短管微型紅點。 */
function addMicroTube(P: PartList, a: Readonly<OpticAnchors>): V3 {
  const { mx, base, z } = a;
  const R = 0.0235;
  const axis = base + 0.01 + R;
  P.prism('reflexBase', 0.022, [[z - 0.02, base], [z - 0.015, base + 0.0135], [z + 0.012, base + 0.0135], [z + 0.018, base]], 'metal', 'static', { x: mx });
  P.tube('reflexFrame', R, R - 0.0036, 0.034, [mx, axis, z - 0.004], 'dark', 'static', 24);
  P.pane('reflexGlass', regularPolygon(R - 0.0026, 24), [mx, axis, z - 0.012]);
  detailed(P, () => {
    P.tube('tubeRimF', R + 0.0016, R - 0.0034, 0.005, [mx, axis, z - 0.02], 'metal', 'static', 24);
    P.tube('tubeRimR', R + 0.0014, R - 0.0034, 0.004, [mx, axis, z + 0.012], 'metal', 'static', 24);
    P.cylX('reflexKnob', 0.0075, 0.009, [mx + R + 0.003, axis, z - 0.004], 'trim', 'static', 12);
    P.cylY('reflexKnobTop', 0.0065, 0.006, [mx, axis + R + 0.002, z - 0.004], 'trim', 'static', 12);
  });
  return [mx, axis, z - 0.012];
}

/** 連發步槍：架在提把上的稜鏡鏡（較長的鏡筒）。 */
function addPrism(P: PartList, a: Readonly<OpticAnchors>): V3 {
  const { mx, base, z } = a;
  const R = 0.0245;
  const axis = base + 0.012 + R;
  const L = 0.074;
  const eye = z + L / 2;
  P.prism('reflexBase', 0.02, [[z - 0.034, base - 0.002], [z - 0.028, base + 0.016], [z + 0.022, base + 0.016], [z + 0.03, base - 0.002]], 'metal', 'static', { x: mx });
  P.tube('reflexFrame', R, R - 0.0034, L, [mx, axis, z], 'dark', 'static', 26);
  P.tube('prismSleeve', R + 0.0014, R - 0.001, L * 0.6, [mx, axis, z + 0.002], 'body', 'static', 26);
  P.pane('reflexGlass', regularPolygon(R - 0.0024, 26), [mx, axis, z + 0.012]);
  P.tube('prismEye', R + 0.0024, R - 0.0032, 0.012, [mx, axis, eye - 0.004], 'dark', 'static', 26);
  P.tube('prismBell', R + 0.0034, R - 0.003, 0.016, [mx, axis, z - L / 2 + 0.006], 'dark', 'static', 26);
  detailed(P, () => {
    // 稜鏡座、調整鈕與頂部集光管（在鏡筒外側）。
    P.prism('prismBody', 0.03, [[z - 0.018, base + 0.012], [z - 0.014, axis - R * 0.72], [z + 0.012, axis - R * 0.72], [z + 0.016, base + 0.012]], 'body', 'static', { x: mx });
    P.cylX('reflexKnob', 0.0085, 0.01, [mx + R + 0.003, axis, z - 0.004], 'trim', 'static', 12);
    P.cylY('reflexKnobTop', 0.0085, 0.008, [mx, axis + R + 0.003, z - 0.004], 'trim', 'static', 12);
    P.cyl('prismFiber', 0.0022, 0.03, [mx, axis + R + 0.0022, z + 0.018], 'glow', 'static', undefined, 6);
  });
  return [mx, axis, z + 0.012];
}

/** 發射器：立起的長方形表尺窗，兩側刻度柱。 */
function addLeaf(P: PartList, a: Readonly<OpticAnchors>): V3 {
  const { mx, base, z } = a;
  const W = 0.05;
  const H = 0.066;
  const lift = 0.018;
  const axis = base + lift + 0.002 + H * 0.56;
  P.prism('reflexBase', 0.036, [[z - 0.03, base - 0.004], [z - 0.022, base + lift + 0.002], [z + 0.008, base + lift + 0.002], [z + 0.034, base - 0.004]], 'metal', 'static', { x: mx });
  const cy = base + lift + H / 2;
  window(P, [[W / 2, -H / 2], [W / 2, H / 2 - 0.012], [W / 2 - 0.012, H / 2], [-W / 2 + 0.012, H / 2], [-W / 2, H / 2 - 0.012], [-W / 2, -H / 2]], 0.0036, 0.012, [mx, cy, z - 0.01], z - 0.01, 'metal');
  for (const s of SIDES) P.box(`leafPost${s}`, [0.006, H * 0.8, 0.018], [mx + s * (W / 2 + 0.0026), cy - H * 0.08, z - 0.01], 'dark');
  detailed(P, () => {
    for (const s of SIDES) for (let i = 0; i < 4; i++) P.box(`leafTick${s}_${i}`, [0.0072, 0.0016, 0.004], [mx + s * (W / 2 + 0.0026), cy - H * 0.32 + i * H * 0.17, z + 0.0002], 'trim').bevel = 0;
    P.cylX('leafHinge', 0.006, W + 0.014, [mx, base + lift, z - 0.01], 'trim', 'static', 12);
  });
  return [mx, axis, z - 0.01];
}

/** 光束槍：六角雙框（前大後小）。 */
function addHex(P: PartList, a: Readonly<OpticAnchors>): V3 {
  const { mx, base, z } = a;
  const R = 0.0275;
  const axis = base + 0.011 + R;
  P.prism('reflexBase', 0.024, [[z - 0.044, base], [z - 0.036, base + 0.012], [z + 0.012, base + 0.012], [z + 0.026, base]], 'body', 'static', { x: mx });
  window(P, regularPolygon(R, 6), 0.0034, 0.01, [mx, axis, z - 0.004], z - 0.004, 'body');
  P.frame('hexOuter', regularPolygon(R + 0.0055, 6), 0.0034, 0.008, [mx, axis, z - 0.032], 'metal');
  detailed(P, () => {
    for (let i = 0; i < 6; i++) {
      if (i === 4 || i === 5) continue;
      const t = (i * 60 * Math.PI) / 180;
      P.strut(`hexSpar${i}`, [mx + Math.cos(t) * (R - 0.0014), axis + Math.sin(t) * (R - 0.0014), z - 0.004], [mx + Math.cos(t) * (R + 0.0036), axis + Math.sin(t) * (R + 0.0036), z - 0.032], 0.0032, 'trim');
    }
    P.box('hexLamp', [0.008, 0.0016, 0.012], [mx, base + 0.0124, z + 0.004], 'glow').bevel = 0;
  });
  return [mx, axis, z - 0.004];
}

/** 機槍：寬視野窗，兩側厚護板與頂部遮光罩。 */
function addWide(P: PartList, a: Readonly<OpticAnchors>): V3 {
  const { mx, base, z } = a;
  const W = 0.078;
  const H = 0.047;
  const axis = base + 0.016 + H / 2;
  P.prism('reflexBase', 0.046, [[z - 0.04, base - 0.002], [z - 0.034, base + 0.017], [z + 0.02, base + 0.017], [z + 0.036, base - 0.002]], 'dark', 'static', { x: mx });
  window(P, roundedRect(W, H, 0.007), 0.0036, 0.022, [mx, axis, z - 0.012], z - 0.014, 'dark');
  P.prism('wideVisor', W * 0.86, [[z - 0.044, axis + H / 2 - 0.001], [z - 0.044, axis + H / 2 + 0.003], [z + 0.002, axis + H / 2 + 0.004], [z + 0.002, axis + H / 2 - 0.002]], 'metal', 'static', { x: mx });
  for (const s of SIDES) P.prism(`wideGuard${s}`, 0.0046, [[z - 0.034, base + 0.008], [z - 0.028, axis + H * 0.4], [z + 0.002, axis + H * 0.4], [z + 0.022, base + 0.008]], 'metal', 'static', { x: mx + s * (W / 2 + 0.0016) });
  detailed(P, () => {
    for (const s of SIDES) for (let i = 0; i < 2; i++) P.cylX(`wideBolt${s}_${i}`, 0.0034, 0.004, [mx + s * (W / 2 + 0.0044), axis - H * 0.3 + i * H * 0.42, z - 0.012], 'trim', 'static', 8);
    P.cylX('reflexKnob', 0.008, 0.012, [mx + 0.028, base + 0.008, z + 0.012], 'trim', 'static', 12);
  });
  return [mx, axis, z - 0.014];
}

/** 狙擊鏡：鏡筒、物鏡罩、目鏡、三個調整鈕與兩個鏡環。 */
function addScope(P: PartList, a: Readonly<OpticAnchors>): OpticOut {
  const { mx, base, z, len } = a;
  const R = 0.0165;
  const L = Math.min(0.29, len * 0.6);
  const axis = base + 0.03;
  const z0 = z - L / 2;
  const z1 = z + L / 2;
  P.lathe('scopeTube', mx, axis, [[z0, 0.021], [z0, 0.0275], [z0 + L * 0.16, 0.0275], [z0 + L * 0.27, R], [z1 - L * 0.24, R], [z1 - L * 0.16, 0.0225], [z1 - 0.004, 0.0225], [z1, 0.0205], [z1, 0.018]], 'body', 'static', 22);
  P.cyl('scopeLensF', 0.0246, 0.002, [mx, axis, z0 + 0.006], 'lens', 'static', undefined, 22);
  P.cyl('scopeLensR', 0.0196, 0.002, [mx, axis, z1 - 0.003], 'lens', 'static', undefined, 22);
  for (const [i, dz] of [-L * 0.17, L * 0.17].entries()) {
    P.lathe(`scopeRing${i}`, mx, axis, [[z + dz - 0.008, R], [z + dz - 0.008, R + 0.0045], [z + dz + 0.008, R + 0.0045], [z + dz + 0.008, R]], 'metal', 'static', 18);
    P.prism(`scopeMount${i}`, 0.018, [[z + dz - 0.012, base - 0.001], [z + dz - 0.007, axis - R], [z + dz + 0.007, axis - R], [z + dz + 0.012, base - 0.001]], 'metal', 'static', { x: mx });
  }
  P.cylY('scopeTurretTop', 0.0095, 0.016, [mx, axis + R + 0.006, z], 'trim', 'static', 14);
  P.cylX('scopeTurretSide', 0.0095, 0.016, [mx + R + 0.006, axis, z], 'trim', 'static', 14);
  detailed(P, () => {
    P.lathe('scopeRimF', mx, axis, [[z0 - 0.003, 0.0236], [z0 - 0.003, 0.0288], [z0 + 0.01, 0.0288], [z0 + 0.01, 0.0274]], 'metal', 'static', 22);
    P.lathe('scopeZoomRing', mx, axis, [[z1 - L * 0.15, 0.0224], [z1 - L * 0.15, 0.0242], [z1 - L * 0.08, 0.0242], [z1 - L * 0.08, 0.0224]], 'grip', 'static', 22);
    P.box('scopeZoomTab', [0.004, 0.008, 0.012], [mx, axis + 0.0265, z1 - L * 0.115], 'trim');
  });
  P.cyl('scopeGlow', R + 0.0006, 0.003, [mx, axis, z + L * 0.09], 'glow', 'static', undefined, 18);
  return { sight: [mx, axis, z1], reticle: null };
}

/** 機械瞄具（optic: 'none'；目前沒有原型使用，保留給資料編輯）。 */
function addIronSights(P: PartList, a: Readonly<OpticAnchors>): OpticOut {
  const { mx, base, z, len } = a;
  const y = base + 0.034;
  for (const s of SIDES) P.box(`rearSight${s}`, [0.005, 0.03, 0.01], [mx + s * 0.009, base + 0.015, z + len * 0.2], 'metal');
  P.box('frontPost', [0.0035, 0.032, 0.007], [mx, base + 0.016, z - len * 0.4], 'metal');
  P.box('frontDot', [0.0035, 0.0035, 0.002], [mx, y - 0.003, z - len * 0.4 + 0.0045], 'glow').bevel = 0;
  return { sight: [mx, y, z + len * 0.2], reticle: null };
}
