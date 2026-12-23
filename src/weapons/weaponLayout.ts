// 槍模排版（M6-02 重做）：依 WeaponModelDef 排出部件清單與錨點。純函式，不需要 WebGL，可無頭測試。
//
// 座標（槍模本地，m）：x 右、y 上、-z 前。原點在握把附近（右手位置）；槍管沿 -Z 由機匣前端延伸到 model.muzzle。
//   muzzleZ = muzzle[2]；機匣前端 = muzzleZ + barrelLength；機匣後端 = 前端 + bodyLength；槍管軸線高度 = muzzle[1]。
// 三層變化（M2-01）：
// - 原型（frame）決定輪廓與瞄具（每種原型一具，見 weaponOptics.ts）。
// - 廠商（ModelStyle）在輪廓之上換比例、表面部件組（kit）、材質與發光條位置，不蓋掉輪廓。
// - 稀有度（model.rarity）換細節量；發光色在 colors.glow。
// 視線淨空（M6-02）：開鏡時眼睛到瞄具中心的圓錐內不能有不透明部件，由 tests/weapon-optics.test.ts 對全部組合射線檢查。
//   機匣上方的部件只能放在瞄具基座以下（安全高度 = top + RAIL_CLEAR），要更高的裝飾放在兩側。
import { DEG2RAD } from '@/core/math';
import { PartList, type ModelPart, type ModelPartGroup, type V2, type V3 } from '@/weapons/modelParts';
import type { ModelStyle } from '@/weapons/modelStyles';
import type { WeaponModelDef } from '@/weapons/WeaponDef';
import { addOptic, type ReticleDef } from '@/weapons/weaponOptics';

/** 機匣中線上方部件的最高高度（相對機匣頂；瞄具除外）。 */
export const RAIL_CLEAR = 0.014;

/** 槍模的部件清單與錨點（槍模本地座標）。 */
export interface ModelLayout {
  parts: ModelPart[];
  muzzle: V3;
  /** 開鏡時對到畫面中心的瞄具點（鏡片中心或目鏡中心）。 */
  sight: V3;
  /** 分劃（狙擊鏡與沒有瞄具時為 null）。 */
  reticle: ReticleDef | null;
  /** 彈匣群組的換彈錨點（彈匣中心；動畫以此為參考）。 */
  magazine: V3 | null;
  /** 旋轉槍管的軸（x, y；spin 群組繞這條平行 Z 的軸旋轉）。 */
  spinAxis: [number, number] | null;
  /** 機匣前後端（z）與軸線高度：換彈、拋殼位置參考。 */
  receiverFront: number;
  receiverRear: number;
  axisY: number;
}

/** 排版用的共同尺寸。 */
export interface Anchors {
  mx: number;
  my: number;
  mz: number;
  h: number;
  w: number;
  r: number;
  len: number;
  front: number;
  rear: number;
  midZ: number;
  top: number;
  bottom: number;
  cy: number;
  barrelLen: number;
  frame: string;
  gripZ: number;
}

interface FrameOut {
  leftHand: V3;
  leftGroup: ModelPartGroup;
  spinAxis: [number, number] | null;
  /** 瞄具基座的高度與中心 z。 */
  opticBase: number;
  opticZ: number;
}

const SIDES = [-1, 1] as const;

/** 依 WeaponModelDef 排出部件（純函式）。 */
export function buildWeaponLayout(m: Readonly<WeaponModelDef>, style: Readonly<ModelStyle>, detailLevel: number): ModelLayout {
  const P = new PartList();
  const [mx, my, mz] = m.muzzle;
  const frame = m.frame;
  const h = Math.max(0.02, m.bodyHeight);
  const len = Math.max(0.05, m.bodyLength);
  const w = h * style.widthRatio;
  const r = Math.max(0.002, m.barrelRadius) * style.barrelScale;
  const barrelLen = Math.max(0, m.barrelLength);
  const front = mz + barrelLen;
  const rear = front + len;
  const top = my + h * 0.35;
  const bottom = top - h;
  const a: Anchors = {
    mx, my, mz, h, w, r, len, front, rear, top, bottom, barrelLen, frame,
    midZ: (front + rear) / 2,
    cy: (top + bottom) / 2,
    gripZ: Math.min(rear - 0.03, Math.max(front + 0.04, 0.01)),
  };
  const vents = m.vents === true;
  P.staticMagazine = vents;

  const build = FRAMES[frame] ?? buildRifle;
  const out = build(P, a, style, m);

  addGrip(P, a, style);
  const magazine = addMagazine(P, a, m, out);
  if (vents) addVents(P, a);
  const optic = addOptic(P, m.optic, { ...a, base: out.opticBase, z: out.opticZ });
  if (m.stock) addStock(P, a, style);
  addKit(P, a, style);
  addGlow(P, a, style);

  P.detail = true;
  addRarityDetail(P, detailLevel, a, m.stock);
  if (style.arms) addArms(P, a, style, out);
  P.detail = false;

  return {
    parts: P.parts,
    muzzle: [mx, my, mz],
    sight: optic.sight,
    reticle: optic.reticle,
    magazine: vents ? null : magazine,
    spinAxis: out.spinAxis,
    receiverFront: front,
    receiverRear: rear,
    axisY: my,
  };
}

// ── 共用零件 ─────────────────────────────────────────────

function detailed(P: PartList, fn: () => void): void {
  const prev = P.detail;
  P.detail = true;
  fn();
  P.detail = prev;
}

/** 皮卡汀尼導軌：底座 + 齒。 */
function rail(P: PartList, name: string, x: number, y: number, z0: number, z1: number, width: number): void {
  P.box(name, [width * 0.72, 0.005, z1 - z0], [x, y + 0.0025, (z0 + z1) / 2], 'metal');
  detailed(P, () => {
    const pitch = 0.0125;
    const n = Math.max(1, Math.floor((z1 - z0) / pitch));
    const start = (z0 + z1) / 2 - ((n - 1) * pitch) / 2;
    for (let i = 0; i < n; i++) P.box(`${name}Tooth${i}`, [width, 0.004, pitch * 0.55], [x, y + 0.0068, start + i * pitch], 'metal').bevel = 0;
  });
}

/** 側面的固定銷。 */
function pins(P: PartList, a: Anchors, points: readonly V2[], radius = 0.0035, width = a.w): void {
  detailed(P, () => points.forEach(([z, y], i) => P.cylX(`pin${i}`, radius, width + 0.003, [a.mx, y, z], 'trim', 'static', 8)));
}

/** 拋殼口（右側）：深色凹槽 + 露出的槍機。 */
function ejectionPort(P: PartList, a: Anchors, z: number, y: number, length: number, height: number, width = a.w): void {
  detailed(P, () => {
    P.box('portFrame', [0.0024, height, length], [a.mx + width / 2 + 0.0004, y, z], 'dark');
    P.box('portBolt', [0.0024, height * 0.56, length * 0.66], [a.mx + width / 2 + 0.0014, y, z + length * 0.1], 'trim');
  });
}

/** 階梯狀槍管（車削）。 */
function steppedBarrel(P: PartList, a: Anchors, z0: number, z1: number, r: number, name = 'barrel', mat: 'metal' | 'dark' = 'metal'): void {
  const L = z1 - z0;
  P.lathe(name, a.mx, a.my, [[z0, 0], [z0, r * 0.92], [z0 + L * 0.42, r * 0.92], [z0 + L * 0.44, r * 1.12], [z0 + L * 0.5, r * 1.12], [z0 + L * 0.52, r], [z1, r * 1.05], [z1, 0]], mat);
}

/** 槍口制退器：車削外形、側孔與內膛。 */
function muzzleBrake(P: PartList, a: Anchors, style: Readonly<ModelStyle>, length: number, radius: number): void {
  const { mx, my, mz } = a;
  const R = radius * style.brakeScale;
  const z1 = mz + length;
  P.lathe('brake', mx, my, [[mz - 0.002, a.r * 0.62], [mz - 0.002, R * 0.86], [mz + length * 0.12, R], [mz + length * 0.7, R], [mz + length * 0.82, R * 0.78], [z1, R * 0.78], [z1, 0]], 'metal');
  P.cyl('bore', a.r * 0.62, 0.004, [mx, my, mz + 0.003], 'dark', 'static', undefined, 12);
  detailed(P, () => {
    for (let i = 0; i < 3; i++) P.box(`brakePort${i}`, [R * 2.03, R * 0.5, length * 0.1], [mx, my + R * 0.1, mz + length * (0.22 + i * 0.2)], 'dark').bevel = 0;
  });
}

/** 護木側面的散熱長孔（深色薄片，略高於表面）。 */
function slots(P: PartList, a: Anchors, z0: number, z1: number, y: number, height: number, width: number, count: number, lean = 0.4): void {
  detailed(P, () => {
    const pitch = (z1 - z0) / count;
    for (let i = 0; i < count; i++) {
      const s = z0 + pitch * (i + 0.16);
      const e = s + pitch * 0.68;
      const k = height * lean;
      P.prism(`slot${i}`, width, [[s, y - height / 2], [e - k, y - height / 2], [e, y + height / 2], [s + k, y + height / 2]], 'dark', 'static', { x: a.mx, bevel: 0 });
    }
  });
}

// ── 原型 ───────────────────────────────────────────────

type FrameBuilder = (P: PartList, a: Anchors, style: Readonly<ModelStyle>, m: Readonly<WeaponModelDef>) => FrameOut;

const FRAMES: Record<string, FrameBuilder> = {
  rifle: buildRifle,
  burst: buildBurst,
  smg: buildSmg,
  pistol: buildPistol,
  shotgun: buildShotgun,
  sniper: buildSniper,
  launcher: buildLauncher,
  beam: buildBeam,
  lmg: buildLmg,
};

/** 突擊步槍：斜切上機匣、金屬下機匣、完整護木與護木下握板。 */
function buildRifle(P: PartList, a: Anchors, style: Readonly<ModelStyle>): FrameOut {
  const { mx, my, mz, h, w, r, len, front, rear, top, bottom, cy, barrelLen, gripZ } = a;
  P.prism('receiver', w, [[front, cy + h * 0.02], [front, top - h * 0.12], [front + len * 0.07, top], [rear - len * 0.16, top], [rear, top - h * 0.2], [rear, cy - h * 0.02], [rear - len * 0.14, cy - h * 0.12], [front + len * 0.14, cy - h * 0.12]], 'body', 'static', { x: mx });
  P.prism('lower', w * 0.82, [[front + len * 0.04, cy], [rear - len * 0.02, cy], [rear - len * 0.02, bottom + h * 0.24], [gripZ + 0.04, bottom], [front + len * 0.16, bottom], [front + len * 0.04, bottom + h * 0.32]], 'metal', 'static', { x: mx });
  P.prism('sidePlate', w * 1.05, [[rear - len * 0.46, cy + h * 0.2], [rear - len * 0.12, cy + h * 0.2], [rear - len * 0.05, cy - h * 0.06], [rear - len * 0.36, cy - h * 0.06]], 'accent', 'static', { x: mx });
  rail(P, 'rail', mx, top - 0.001, front + len * 0.1, rear - len * 0.18, w * 0.42);
  ejectionPort(P, a, front + len * 0.33, cy + h * 0.2, len * 0.17, h * 0.2);
  pins(P, a, [[front + len * 0.1, cy - h * 0.2], [rear - len * 0.09, cy - h * 0.22], [gripZ - 0.01, bottom + h * 0.2]], 0.0035, w * 0.84);
  if (barrelLen > 0) {
    const guard = barrelLen * Math.min(0.9, style.handguardRatio * 1.2);
    const g0 = front - guard;
    const gw = w * 0.9;
    P.prism('handguard', gw, [[g0, my - h * 0.2], [g0, my + h * 0.12], [g0 + guard * 0.12, my + h * 0.27], [front + 0.004, my + h * 0.3], [front + 0.004, my - h * 0.46], [g0 + guard * 0.28, my - h * 0.46]], 'body', 'static', { x: mx });
    slots(P, a, g0 + guard * 0.14, front - guard * 0.05, my + h * 0.08, h * 0.16, gw + 0.0012, 4);
    P.prism('underRail', gw * 0.72, [[g0 + guard * 0.34, my - h * 0.6], [front - guard * 0.08, my - h * 0.6], [front, my - h * 0.44], [g0 + guard * 0.24, my - h * 0.44]], 'grip', 'static', { x: mx });
    P.box('guardGlow', [gw + 0.0014, 0.0022, guard * 0.24], [mx, my - h * 0.26, g0 + guard * 0.55], 'glow').bevel = 0;
    P.box('guardTop', [w * 0.34, 0.005, guard * 0.86], [mx, my + h * 0.29, front - guard * 0.45], 'metal');
    steppedBarrel(P, a, mz + 0.02, front, r);
    P.lathe('gasBlock', mx, my, [[g0 - 0.024, r], [g0 - 0.024, r * 1.7], [g0 - 0.002, r * 1.7], [g0 + 0.004, r]], 'metal');
    muzzleBrake(P, a, style, Math.min(0.052, barrelLen * 0.24), r * 1.5);
    return { leftHand: [mx - 0.002, my - h * 0.62, g0 + guard * 0.52], leftGroup: 'static', spinAxis: null, opticBase: top + 0.008, opticZ: front + len * 0.5 };
  }
  return { leftHand: [mx - 0.004, my - h * 0.42, front], leftGroup: 'static', spinAxis: null, opticBase: top + 0.008, opticZ: front + len * 0.5 };
}

/** 連發步槍：提把（瞄具架在上面）、短護木、外露細槍管、導氣管與準星座。 */
function buildBurst(P: PartList, a: Anchors, style: Readonly<ModelStyle>): FrameOut {
  const { mx, my, mz, h, w, r, len, front, rear, top, bottom, cy, barrelLen, gripZ } = a;
  P.prism('receiver', w, [[front, bottom + h * 0.42], [front, top - h * 0.06], [front + len * 0.05, top], [rear - len * 0.1, top], [rear, top - h * 0.3], [rear, bottom + h * 0.42]], 'body', 'static', { x: mx });
  P.prism('lower', w * 0.86, [[front + len * 0.06, cy], [rear - 0.004, cy], [rear - 0.004, bottom + h * 0.3], [rear - len * 0.14, bottom], [front + len * 0.12, bottom], [front + len * 0.06, bottom + h * 0.2]], 'metal', 'static', { x: mx });
  P.prism('sidePlate', w * 1.05, [[front + len * 0.5, cy + h * 0.16], [rear - len * 0.06, cy + h * 0.16], [rear - len * 0.12, cy - h * 0.08], [front + len * 0.56, cy - h * 0.08]], 'accent', 'static', { x: mx });
  ejectionPort(P, a, front + len * 0.34, cy + h * 0.14, len * 0.18, h * 0.22);
  pins(P, a, [[front + len * 0.1, cy - h * 0.24], [rear - len * 0.08, cy - h * 0.22], [gripZ - 0.01, bottom + h * 0.2]], 0.0032, w * 0.88);
  // 提把：兩根斜撐 + 頂梁。
  const hy = top + 0.03;
  const h0 = front + len * 0.2;
  const h1 = rear - len * 0.12;
  P.prism('handleBar', w * 0.36, [[h0 - 0.012, hy - 0.003], [h0, hy + 0.006], [h1 - 0.012, hy + 0.006], [h1 + 0.004, hy - 0.003]], 'body', 'static', { x: mx });
  P.prism('handlePostF', w * 0.3, [[h0 - 0.03, top - 0.002], [h0, top - 0.002], [h0 + 0.012, hy], [h0 - 0.012, hy]], 'body', 'static', { x: mx });
  P.prism('handlePostR', w * 0.3, [[h1 - 0.012, top - 0.002], [h1 + 0.024, top - 0.002], [h1 + 0.004, hy], [h1 - 0.018, hy]], 'body', 'static', { x: mx });
  if (barrelLen > 0) {
    const guard = barrelLen * 0.42;
    const g0 = front - guard;
    P.prism('handguard', w * 0.94, [[g0, my - h * 0.3], [g0 + 0.01, my + h * 0.24], [front + 0.004, my + h * 0.3], [front + 0.004, my - h * 0.5], [g0 + 0.014, my - h * 0.42]], 'body', 'static', { x: mx });
    detailed(P, () => {
      for (let i = 0; i < 6; i++) P.box(`guardRib${i}`, [w * 0.97, h * 0.6, 0.004], [mx, my - h * 0.1, g0 + guard * (0.16 + i * 0.13)], 'dark').bevel = 0.0008;
    });
    P.box('guardGlow', [w * 0.99, 0.0022, guard * 0.3], [mx, my + h * 0.2, g0 + guard * 0.62], 'glow').bevel = 0;
    steppedBarrel(P, a, mz + 0.018, front, r);
    P.cyl('gasTube', r * 0.42, barrelLen * 0.5, [mx, my + r * 2, front - barrelLen * 0.5], 'metal', 'static', undefined, 8);
    // 三角形準星座（瞄具的視線從上方通過）。
    const fz = mz + barrelLen * 0.24;
    P.prism('frontSightA', 0.009, [[fz - 0.006, my], [fz + 0.03, my], [fz + 0.007, my + h * 0.46], [fz - 0.001, my + h * 0.46]], 'metal', 'static', { x: mx });
    P.lathe('gasBlock', mx, my, [[fz - 0.008, r], [fz - 0.008, r * 1.6], [fz + 0.03, r * 1.6], [fz + 0.03, r]], 'metal');
    muzzleBrake(P, a, style, 0.05, r * 1.45);
    return { leftHand: [mx - 0.002, my - h * 0.6, g0 + guard * 0.5], leftGroup: 'static', spinAxis: null, opticBase: hy + 0.006, opticZ: (h0 + h1) / 2 };
  }
  return { leftHand: [mx, my - h * 0.5, front], leftGroup: 'static', spinAxis: null, opticBase: hy + 0.006, opticZ: (h0 + h1) / 2 };
}

/** 衝鋒槍：極短的圓背機匣，槍管外套散熱護套。 */
function buildSmg(P: PartList, a: Anchors, style: Readonly<ModelStyle>): FrameOut {
  const { mx, my, mz, h, w, r, len, front, rear, top, bottom, cy, barrelLen, gripZ } = a;
  P.prism('receiver', w, [[front, bottom + h * 0.4], [front + len * 0.04, top - h * 0.04], [front + len * 0.14, top], [rear - len * 0.2, top], [rear, top - h * 0.34], [rear, bottom + h * 0.36]], 'body', 'static', { x: mx });
  P.prism('lower', w * 0.8, [[front + len * 0.02, bottom + h * 0.46], [rear - 0.004, bottom + h * 0.46], [rear - 0.012, bottom + h * 0.12], [gripZ + 0.03, bottom], [front + len * 0.02, bottom]], 'metal', 'static', { x: mx });
  P.prism('sidePlate', w * 1.05, [[front + len * 0.42, cy + h * 0.24], [rear - len * 0.12, cy + h * 0.24], [rear - len * 0.06, cy], [front + len * 0.5, cy]], 'accent', 'static', { x: mx });
  rail(P, 'rail', mx, top - 0.001, front + len * 0.18, rear - len * 0.24, w * 0.42);
  ejectionPort(P, a, front + len * 0.26, cy + h * 0.18, len * 0.2, h * 0.22);
  pins(P, a, [[front + len * 0.34, bottom + h * 0.26], [rear - len * 0.08, bottom + h * 0.3]], 0.003, w * 0.82);
  if (barrelLen > 0) {
    const s0 = front - barrelLen * 0.78;
    P.cyl('barrel', r, barrelLen, [mx, my, mz + barrelLen / 2], 'metal');
    P.lathe('shroud', mx, my, [[s0, r], [s0, r * 2], [s0 + 0.006, r * 2.3], [front, r * 2.3], [front, 0]], 'metal', 'static', 12);
    detailed(P, () => {
      for (let i = 0; i < 3; i++) for (const s of SIDES) P.cylX(`shroudHole${s}_${i}`, r * 0.55, 0.004, [mx + s * r * 2.05, my + r * 0.2, s0 + barrelLen * (0.2 + i * 0.22)], 'dark', 'static', 8);
    });
    muzzleBrake(P, a, style, 0.022, r * 1.5);
  }
  return { leftHand: [mx - 0.006, bottom - 0.05, front + len * 0.12], leftGroup: 'static', spinAxis: null, opticBase: top + 0.008, opticZ: front + len * 0.44 };
}

/** 手炮：八角重槍管、上方散熱肋、外露的六發轉輪。 */
function buildPistol(P: PartList, a: Anchors, style: Readonly<ModelStyle>): FrameOut {
  const { mx, my, mz, h, w, r, len, front, rear, top, bottom, cy, barrelLen } = a;
  P.prism('receiver', w * 0.66, [[front - 0.004, top - h * 0.26], [front - 0.004, top - h * 0.05], [front + 0.012, top], [rear - len * 0.16, top], [rear, top - h * 0.24], [rear, top - h * 0.4], [front, top - h * 0.3]], 'body', 'static', { x: mx });
  P.prism('rearFrame', w * 0.82, [[rear - len * 0.32, top - h * 0.1], [rear - len * 0.06, top - h * 0.14], [rear + 0.004, top - h * 0.42], [rear - len * 0.02, bottom], [rear - len * 0.32, bottom]], 'body', 'static', { x: mx });
  P.prism('frontFrame', w * 0.72, [[front - 0.004, top - h * 0.16], [front + len * 0.14, top - h * 0.16], [front + len * 0.14, bottom + h * 0.1], [front + len * 0.02, bottom + h * 0.24], [front - 0.004, bottom + h * 0.42]], 'metal', 'static', { x: mx });
  P.box('lowerStrap', [w * 0.6, h * 0.12, len * 0.8], [mx, bottom + h * 0.06, front + len * 0.5], 'metal');
  P.prism('sidePlate', w * 0.86, [[rear - len * 0.27, cy + h * 0.22], [rear - len * 0.08, cy + h * 0.16], [rear - len * 0.06, cy - h * 0.3], [rear - len * 0.27, cy - h * 0.3]], 'accent', 'static', { x: mx });
  pins(P, a, [[rear - len * 0.2, cy + h * 0.08], [rear - len * 0.12, cy - h * 0.2]], 0.0036, w * 0.88);
  if (barrelLen > 0) {
    P.lathe('barrel', mx, my, [[mz, r * 0.62], [mz, r * 1.08], [mz + 0.006, r * 1.2], [front, r * 1.26], [front, 0]], 'metal', 'static', 8);
    P.cyl('bore', r * 0.62, 0.004, [mx, my, mz + 0.006], 'dark', 'static', undefined, 12);
    P.prism('topRib', r * 1.05, [[mz + 0.008, my + r * 0.9], [mz + 0.02, my + r * 1.75], [front + 0.004, my + r * 1.85], [front + 0.004, my + r * 0.9]], 'body', 'static', { x: mx });
    detailed(P, () => {
      for (let i = 0; i < 4; i++) P.box(`ribSlot${i}`, [r * 1.12, r * 0.3, barrelLen * 0.13], [mx, my + r * 1.4, mz + barrelLen * (0.28 + i * 0.19)], 'dark').bevel = 0;
    });
    P.prism('underLug', r * 1.5, [[mz + 0.016, my - r * 0.8], [front, my - r * 0.8], [front, my - r * 2.7], [mz + barrelLen * 0.3, my - r * 2.5], [mz + 0.016, my - r * 1.7]], 'body', 'static', { x: mx });
    P.cyl('ejectorRod', r * 0.24, barrelLen * 0.5, [mx, my - r * 2.05, front - barrelLen * 0.32], 'trim', 'static', undefined, 8);
    P.lathe('brake', mx, my, [[mz - 0.004, r * 0.7], [mz - 0.004, r * 1.24 * Math.sqrt(style.brakeScale)], [mz + 0.012, r * 1.24 * Math.sqrt(style.brakeScale)], [mz + 0.012, r]], 'trim', 'static', 8);
  }
  return { leftHand: [mx - 0.012, bottom - 0.06, 0.005], leftGroup: 'static', spinAxis: null, opticBase: top, opticZ: rear - len * 0.42 };
}

/** 霰彈槍：弧背機匣、粗槍管加隔熱罩、管狀彈倉、泵動護木、左側彈帶。 */
function buildShotgun(P: PartList, a: Anchors): FrameOut {
  const { mx, my, mz, h, w, r, len, front, rear, top, bottom, cy, barrelLen, gripZ } = a;
  P.prism('receiver', w, [[front, bottom + h * 0.16], [front, top - h * 0.1], [front + len * 0.06, top], [rear - len * 0.24, top], [rear - len * 0.06, top - h * 0.14], [rear, top - h * 0.38], [rear, bottom + h * 0.26], [rear - len * 0.12, bottom], [front + len * 0.1, bottom]], 'body', 'static', { x: mx });
  P.prism('sidePlate', w * 1.04, [[front + len * 0.08, cy - h * 0.04], [rear - len * 0.12, cy - h * 0.04], [rear - len * 0.2, cy - h * 0.3], [front + len * 0.16, cy - h * 0.3]], 'metal', 'static', { x: mx });
  P.box('loadPort', [w * 0.6, 0.006, len * 0.3], [mx, bottom + 0.0006, front + len * 0.32], 'dark');
  ejectionPort(P, a, front + len * 0.34, cy + h * 0.18, len * 0.26, h * 0.24);
  pins(P, a, [[rear - len * 0.16, cy - h * 0.16], [gripZ - 0.03, bottom + h * 0.14], [front + len * 0.14, cy + h * 0.02]], 0.004, w * 1.02);
  // 左側彈帶：四發備彈。
  P.box('shellRack', [0.006, h * 0.34, len * 0.4], [mx - w / 2 - 0.003, cy + h * 0.06, front + len * 0.42], 'dark');
  detailed(P, () => {
    for (let i = 0; i < 4; i++) {
      const z = front + len * (0.28 + i * 0.095);
      P.cylY(`shell${i}`, 0.0105, h * 0.42, [mx - w / 2 - 0.013, cy + h * 0.08, z], 'accent', 'static', 10);
      P.cylY(`shellBase${i}`, 0.0112, h * 0.09, [mx - w / 2 - 0.013, cy - h * 0.15, z], 'trim', 'static', 10);
    }
  });
  const ty = my - r * 1.75;
  const guard = barrelLen * 0.62;
  const pumpZ = front - guard * 0.56;
  if (barrelLen > 0) {
    P.lathe('barrel', mx, my, [[mz, r * 0.72], [mz, r * 0.98], [mz + 0.004, r * 1.04], [mz + 0.02, r * 1.04], [mz + 0.024, r * 0.92], [front, r * 0.96], [front, 0]], 'metal');
    P.cyl('bore', r * 0.72, 0.006, [mx, my, mz + 0.008], 'dark', 'static', undefined, 14);
    P.prism('heatShield', r * 1.5, [[mz + barrelLen * 0.2, my + r * 0.5], [mz + barrelLen * 0.24, my + r * 1.16], [front, my + r * 1.2], [front, my + r * 0.5]], 'body', 'static', { x: mx });
    detailed(P, () => {
      for (let i = 0; i < 5; i++) P.box(`shieldSlot${i}`, [r * 0.9, 0.0016, barrelLen * 0.06], [mx, my + r * 1.2, mz + barrelLen * (0.36 + i * 0.12)], 'dark').bevel = 0;
    });
    P.cyl('tube', r * 0.72, barrelLen * 0.9, [mx, ty, mz + barrelLen * 0.55], 'metal');
    P.lathe('tubeCap', mx, ty, [[mz + barrelLen * 0.04, 0], [mz + barrelLen * 0.04, r * 0.6], [mz + barrelLen * 0.07, r * 0.84], [mz + barrelLen * 0.15, r * 0.84], [mz + barrelLen * 0.15, 0]], 'trim');
    P.prism('barrelClamp', r * 1.2, [[mz + barrelLen * 0.17, ty - r * 0.8], [mz + barrelLen * 0.17, my + r * 0.4], [mz + barrelLen * 0.24, my + r * 0.4], [mz + barrelLen * 0.24, ty - r * 0.8]], 'metal', 'static', { x: mx });
    const pl = guard * 0.8;
    P.prism('pump', w * 0.98, [[pumpZ - pl / 2, ty - r * 0.3], [pumpZ - pl / 2 + 0.01, ty + r * 0.8], [pumpZ + pl / 2, ty + r * 0.8], [pumpZ + pl / 2, ty - r * 0.9], [pumpZ + pl / 2 - 0.014, ty - r * 1.2], [pumpZ - pl / 2 + 0.018, ty - r * 1.2]], 'accent', 'pump', { x: mx });
    detailed(P, () => {
      for (let i = 0; i < 6; i++) P.box(`pumpRib${i}`, [w * 1.03, r * 1.3, 0.006], [mx, ty - r * 0.3, pumpZ - pl * 0.32 + (i * pl * 0.64) / 5], 'grip', 'pump').bevel = 0.001;
    });
    P.box('pumpGlow', [w * 1.01, 0.0022, pl * 0.3], [mx, ty + r * 0.56, pumpZ], 'glow', 'pump').bevel = 0;
  }
  return { leftHand: [mx, ty - r * 1.1, pumpZ], leftGroup: 'pump', spinAxis: null, opticBase: top, opticZ: front + len * 0.42 };
}

/** 磁軌狙擊槍：全武器最長，上下雙軌夾著導體芯、折疊腳架。 */
function buildSniper(P: PartList, a: Anchors): FrameOut {
  const { mx, my, mz, h, w, r, len, front, rear, top, bottom, cy, barrelLen, gripZ } = a;
  P.prism('receiver', w, [[front, bottom + h * 0.34], [front, top - h * 0.2], [front + len * 0.08, top], [rear - len * 0.14, top], [rear, top - h * 0.24], [rear, bottom + h * 0.4]], 'body', 'static', { x: mx });
  P.prism('lower', w * 0.8, [[front + len * 0.06, bottom + h * 0.4], [rear - 0.006, bottom + h * 0.4], [rear - len * 0.06, bottom + h * 0.1], [gripZ + 0.03, bottom], [front + len * 0.2, bottom], [front + len * 0.06, bottom + h * 0.2]], 'metal', 'static', { x: mx });
  P.prism('sidePlate', w * 1.05, [[front + len * 0.2, cy + h * 0.24], [rear - len * 0.2, cy + h * 0.24], [rear - len * 0.12, cy - h * 0.02], [front + len * 0.27, cy - h * 0.02]], 'accent', 'static', { x: mx });
  rail(P, 'rail', mx, top - 0.001, front + len * 0.12, rear - len * 0.2, w * 0.42);
  ejectionPort(P, a, rear - len * 0.3, cy + h * 0.12, len * 0.14, h * 0.2, w * 1.05);
  // 槍機拉柄（右後）。
  detailed(P, () => {
    P.strut('boltHandle', [mx + w * 0.46, cy + h * 0.1, rear - len * 0.12], [mx + w * 0.95, cy - h * 0.12, rear - len * 0.09], 0.006, 'trim');
    P.cylX('boltKnob', 0.008, 0.014, [mx + w * 1.0, cy - h * 0.14, rear - len * 0.088], 'dark', 'static', 10);
  });
  pins(P, a, [[front + len * 0.12, bottom + h * 0.28], [rear - len * 0.05, bottom + h * 0.52], [gripZ - 0.012, bottom + h * 0.2]], 0.0036, w * 0.84);
  let leftHand: V3 = [mx, my - h * 0.5, front];
  if (barrelLen > 0) {
    const railH = Math.max(0.012, h * 0.17);
    const gap = Math.max(r * 2.1, h * 0.22);
    const g = barrelLen * 0.34;
    for (const [name, s] of [['railTop', 1], ['railBottom', -1]] as const) {
      const y = my + s * gap;
      P.prism(name, w * 0.5, [[mz, y - s * railH * 0.1], [mz + 0.04, y + s * railH * 0.6], [front, y + s * railH * 0.6], [front, y - s * railH * 0.4], [mz, y - s * railH * 0.4]], 'body', 'static', { x: mx });
    }
    P.cyl('barrel', r * 0.7, barrelLen, [mx, my, mz + barrelLen / 2], 'metal', 'static', undefined, 12);
    for (let i = 0; i < 4; i++) P.box(`railBrace${i}`, [w * 0.56, gap * 2 + railH * 0.7, 0.016], [mx, my, mz + 0.03 + i * barrelLen * 0.21], 'metal');
    detailed(P, () => {
      for (let i = 0; i < 9; i++) P.cyl(`railCoil${i}`, r * 1.15, 0.006, [mx, my, mz + barrelLen * (0.1 + i * 0.062)], 'trim', 'static', undefined, 10);
    });
    for (const [name, s] of [['railGlowTop', 1], ['railGlowBottom', -1]] as const) P.box(name, [w * 0.22, 0.002, barrelLen * 0.56], [mx, my + s * (gap - railH * 0.4), mz + barrelLen * 0.34], 'glow').bevel = 0;
    P.prism('handguard', w * 0.92, [[front - g, my - h * 0.28], [front - g + 0.02, my + h * 0.32], [front + 0.004, my + h * 0.34], [front + 0.004, my - h * 0.5], [front - g + 0.03, my - h * 0.46]], 'body', 'static', { x: mx });
    slots(P, a, front - g + 0.026, front - 0.008, my + h * 0.04, h * 0.18, w * 0.92 + 0.0012, 4);
    const hinge: V3 = [mx, my - gap - railH, mz + barrelLen * 0.44];
    for (const s of SIDES) {
      P.strut(`bipod${s}`, [mx + s * 0.013, hinge[1], hinge[2]], [mx + s * 0.032, hinge[1] - 0.07, hinge[2] - 0.115], 0.008, 'metal');
      detailed(P, () => P.box(`bipodFoot${s}`, [0.012, 0.01, 0.016], [mx + s * 0.032, hinge[1] - 0.072, hinge[2] - 0.118], 'dark'));
    }
    P.box('bipodHinge', [0.038, 0.014, 0.024], hinge, 'metal');
    leftHand = [mx - 0.002, my - h * 0.6, front - g * 0.45];
  }
  return { leftHand, leftGroup: 'static', spinAxis: null, opticBase: top + 0.008, opticZ: a.midZ + len * 0.02 };
}

/** 電漿發射器：大口徑發射管貫穿整把槍，管下方是機匣與前握把，後端是肩托。 */
function buildLauncher(P: PartList, a: Anchors): FrameOut {
  const { mx, my, mz, h, w, r, len, front, rear, bottom, barrelLen, midZ } = a;
  const R = Math.max(r, h * 0.36);
  const back = rear + 0.06;
  P.lathe('launchTube', mx, my, [[mz + 0.03, 0], [mz + 0.03, R * 0.96], [front - 0.03, R * 0.96], [front - 0.02, R * 1.08], [front + 0.03, R * 1.08], [front + 0.04, R], [rear - len * 0.2, R], [rear - len * 0.16, R * 1.06], [back - 0.02, R * 1.06], [back, R * 0.86], [back, 0]], 'body', 'static', 24);
  P.lathe('tubeFlare', mx, my, [[mz, R * 0.78], [mz, R * 1.1], [mz + 0.008, R * 1.2], [mz + 0.04, R * 1.2], [mz + 0.052, R * 0.96]], 'metal', 'static', 24);
  P.cyl('bore', R * 0.8, 0.004, [mx, my, mz + 0.022], 'dark', 'static', undefined, 24);
  P.lathe('tubeBand', mx, my, [[front - 0.018, R], [front - 0.018, R * 1.13], [front + 0.006, R * 1.13], [front + 0.006, R]], 'accent', 'static', 24);
  P.prism('receiver', w * 0.86, [[midZ - len * 0.24, my - R * 0.7], [rear - len * 0.02, my - R * 0.7], [rear - len * 0.06, bottom + h * 0.1], [rear - len * 0.2, bottom], [midZ - len * 0.12, bottom], [midZ - len * 0.24, bottom + h * 0.22]], 'body', 'static', { x: mx });
  P.prism('sidePlate', w * 0.92, [[midZ - len * 0.14, my - R * 1.02], [rear - len * 0.12, my - R * 1.02], [rear - len * 0.18, bottom + h * 0.1], [midZ - len * 0.06, bottom + h * 0.1]], 'accent', 'static', { x: mx });
  // 前端冷卻線圈：深色環 + 細發光環。
  for (let i = 0; i < 3; i++) {
    const z = mz + barrelLen * (0.34 + i * 0.2);
    P.lathe(`coilRing${i}`, mx, my, [[z - 0.012, R * 0.9], [z - 0.012, R * 1.1], [z + 0.012, R * 1.1], [z + 0.012, R * 0.9]], 'metal', 'static', 20);
    P.cyl(`coil${i}`, R * 1.115, 0.003, [mx, my, z], 'glow', 'static', undefined, 20);
  }
  P.prism('foregrip', w * 0.42, [[front - 0.05, my - R * 0.9], [front - 0.01, my - R * 0.9], [front - 0.004, my - h * 1.02], [front - 0.038, my - h * 1.05]], 'grip', 'static', { x: mx });
  P.prism('shoulderRest', w * 0.8, [[rear - 0.004, my - R * 0.8], [back, my - R * 0.8], [back + 0.012, my - h * 0.98], [rear + 0.028, my - h * 0.92]], 'metal', 'static', { x: mx });
  P.prism('shoulderPad', w * 0.88, [[back - 0.004, my - h * 0.16], [back + 0.014, my - h * 0.2], [back + 0.026, my - h * 1.04], [back + 0.006, my - h * 1.02]], 'dark', 'static', { x: mx });
  // 側面進氣口與管線。
  detailed(P, () => {
    for (const s of SIDES) {
      P.prism(`intake${s}`, 0.012, [[midZ + len * 0.02, my + R * 0.34], [midZ + len * 0.3, my + R * 0.34], [midZ + len * 0.26, my - R * 0.3], [midZ + len * 0.06, my - R * 0.3]], 'metal', 'static', { x: mx + s * R * 0.98 });
      for (let i = 0; i < 4; i++) P.box(`intakeFin${s}_${i}`, [0.0136, R * 0.44, 0.006], [mx + s * R * 0.98, my, midZ + len * (0.09 + i * 0.045)], 'dark').bevel = 0;
    }
    P.strut('hose', [mx + w * 0.3, my - R * 0.95, front - 0.01], [mx + w * 0.38, my - R * 0.8, midZ], 0.01, 'dark');
  });
  return { leftHand: [mx, my - h * 0.84, front - 0.03], leftGroup: 'static', spinAxis: null, opticBase: my + R * 1.02, opticZ: midZ - len * 0.12 };
}

/** 光束槍：透鏡發射頭、聚焦叉、兩側能量導管；散熱鰭片在 addVents。 */
function buildBeam(P: PartList, a: Anchors): FrameOut {
  const { mx, my, mz, h, w, r, len, front, rear, top, bottom, cy, barrelLen, gripZ } = a;
  P.prism('receiver', w, [[front, bottom + h * 0.3], [front, top - h * 0.24], [front + len * 0.12, top], [rear - len * 0.3, top], [rear, top - h * 0.3], [rear, bottom + h * 0.3], [rear - len * 0.12, bottom + h * 0.1], [front + len * 0.12, bottom + h * 0.1]], 'body', 'static', { x: mx });
  P.prism('lower', w * 0.72, [[front + len * 0.05, bottom + h * 0.2], [rear - len * 0.04, bottom + h * 0.2], [gripZ + 0.02, bottom], [front + len * 0.18, bottom - h * 0.06]], 'metal', 'static', { x: mx });
  P.prism('sidePlate', w * 1.05, [[rear - len * 0.3, cy + h * 0.2], [rear - len * 0.06, cy + h * 0.12], [rear - len * 0.06, cy - h * 0.16], [rear - len * 0.36, cy - h * 0.16]], 'accent', 'static', { x: mx });
  rail(P, 'rail', mx, top - 0.001, front + len * 0.2, rear - len * 0.36, w * 0.36);
  pins(P, a, [[rear - len * 0.1, cy - h * 0.02], [front + len * 0.08, cy - h * 0.1]], 0.0036, w * 1.02);
  const R = Math.max(0.038, h * 0.4);
  if (barrelLen > 0) {
    P.cyl('barrel', r, barrelLen * 0.9, [mx, my, mz + barrelLen * 0.55], 'metal');
    P.lathe('emitterHead', mx, my, [[mz + 0.012, R * 0.78], [mz + 0.012, R], [mz + 0.04, R], [mz + 0.062, R * 0.62], [mz + 0.062, r]], 'body', 'static', 20);
    P.tube('emitterRim', R * 1.08, R * 0.76, 0.012, [mx, my, mz + 0.008], 'metal', 'static', 20);
    P.cyl('emitterLens', R * 0.76, 0.003, [mx, my, mz + 0.0125], 'lens', 'static', undefined, 20);
    P.cyl('emitterCore', R * 0.22, 0.003, [mx, my, mz + 0.0108], 'glow', 'static', undefined, 12);
    // 三支聚焦叉。
    for (let i = 0; i < 3; i++) {
      const t = (90 + i * 120) * DEG2RAD;
      P.strut(`focusFork${i}`, [mx + Math.cos(t) * R * 0.98, my + Math.sin(t) * R * 0.98, front], [mx + Math.cos(t) * R * 0.98, my + Math.sin(t) * R * 0.98, mz - 0.012], 0.007, 'metal');
    }
    for (let i = 0; i < 2; i++) {
      P.cyl(`emitterCoil${i}`, r * 1.9, 0.004, [mx, my, mz + 0.078 + i * 0.022], 'glow', 'static', undefined, 14);
      P.cyl(`emitterStator${i}`, r * 2.2, 0.009, [mx, my, mz + 0.087 + i * 0.022], 'metal', 'static', undefined, 14);
    }
  }
  for (const s of SIDES) P.cyl(`conduit${s}`, 0.0065, len * 0.8 + barrelLen * 0.5, [mx + s * (w / 2 + 0.004), bottom + h * 0.22, front + len * 0.28], 'metal', 'static', undefined, 8);
  P.prism('powerCell', w * 0.84, [[rear - len * 0.4, bottom + h * 0.12], [rear - len * 0.12, bottom + h * 0.12], [rear - len * 0.15, bottom - 0.026], [rear - len * 0.37, bottom - 0.026]], 'dark', 'static', { x: mx });
  P.prism('frontGrip', w * 0.5, [[front + 0.012, bottom + h * 0.08], [front + 0.05, bottom + h * 0.08], [front + 0.046, bottom - 0.055], [front + 0.018, bottom - 0.06]], 'grip', 'static', { x: mx });
  return { leftHand: [mx - 0.004, bottom - 0.034, front + 0.03], leftGroup: 'static', spinAxis: null, opticBase: top + 0.008, opticZ: front + len * 0.4 };
}

/** 機槍：六管旋轉槍管、後段護套、側折提把、腳架與垂直前握把。 */
function buildLmg(P: PartList, a: Anchors): FrameOut {
  const { mx, my, mz, h, w, r, len, front, rear, top, bottom, cy, barrelLen, gripZ } = a;
  P.prism('receiver', w, [[front, bottom + h * 0.26], [front, top - h * 0.14], [front + len * 0.06, top - h * 0.04], [rear - len * 0.2, top - h * 0.04], [rear, top - h * 0.24], [rear, bottom + h * 0.3]], 'body', 'static', { x: mx });
  P.prism('lower', w * 0.84, [[front + len * 0.03, bottom + h * 0.32], [rear - 0.004, bottom + h * 0.32], [rear - len * 0.05, bottom + h * 0.06], [gripZ + 0.03, bottom], [front + len * 0.08, bottom], [front + len * 0.03, bottom + h * 0.12]], 'metal', 'static', { x: mx });
  P.prism('sidePlate', w * 1.04, [[rear - len * 0.46, cy + h * 0.18], [rear - len * 0.1, cy + h * 0.18], [rear - len * 0.05, cy - h * 0.1], [rear - len * 0.4, cy - h * 0.1]], 'accent', 'static', { x: mx });
  // 進彈蓋：低矮的階梯蓋板與鉸鏈。
  P.prism('feedCover', w * 0.86, [[front + len * 0.1, top - h * 0.06], [front + len * 0.13, top + h * 0.05], [front + len * 0.62, top + h * 0.05], [front + len * 0.66, top - h * 0.06]], 'metal', 'static', { x: mx });
  detailed(P, () => {
    P.cylX('feedHinge', 0.006, w * 0.94, [mx, top + 0.001, front + len * 0.1], 'trim', 'static', 10);
    for (let i = 0; i < 4; i++) P.box(`feedRib${i}`, [w * 0.5, 0.002, 0.006], [mx, top + h * 0.052, front + len * (0.2 + i * 0.035)], 'dark').bevel = 0;
    for (const s of SIDES) P.box(`feedTray${s}`, [0.014, h * 0.12, len * 0.16], [mx + s * (w / 2 + 0.005), cy + h * 0.2, front + len * 0.42], 'metal');
  });
  pins(P, a, [[front + len * 0.12, cy - h * 0.2], [rear - len * 0.06, cy - h * 0.24], [front + len * 0.12, cy + h * 0.18]], 0.0045, w * 1.0);
  const C = Math.max(0.016, r * 2.8);
  let hingeZ = front;
  if (barrelLen > 0) {
    for (let i = 0; i < 6; i++) {
      const t = (i / 6) * Math.PI * 2;
      P.cyl(`spinBarrel${i}`, r, barrelLen * 0.98, [mx + Math.cos(t) * C, my + Math.sin(t) * C, mz + barrelLen * 0.49], 'metal', 'spin', undefined, 10);
      detailed(P, () => P.cyl(`spinBore${i}`, r * 0.6, 0.002, [mx + Math.cos(t) * C, my + Math.sin(t) * C, mz - 0.0005], 'dark', 'spin', undefined, 8));
    }
    P.lathe('spinClampF', mx, my, [[mz + 0.022, 0], [mz + 0.022, C + r * 1.3], [mz + 0.026, C + r * 1.7], [mz + 0.04, C + r * 1.7], [mz + 0.044, C + r * 1.3], [mz + 0.044, 0]], 'trim', 'spin', 18);
    P.cyl('spinClampM', C + r * 1.5, 0.014, [mx, my, mz + barrelLen * 0.45], 'trim', 'spin', undefined, 18);
    const s0 = front - barrelLen * 0.36;
    P.lathe('shroud', mx, my, [[s0, C], [s0, C + r * 1.9], [s0 + 0.01, C + r * 2.5], [front, C + r * 2.7], [front, 0]], 'body', 'static', 20);
    detailed(P, () => {
      for (let i = 0; i < 4; i++) for (const s of SIDES) P.box(`shroudSlot${s}_${i}`, [0.004, h * 0.12, barrelLen * 0.035], [mx + s * (C + r * 2.5), my, s0 + barrelLen * (0.07 + i * 0.07)], 'dark').bevel = 0;
    });
    P.cyl('shroudGlow', C + r * 2.62, 0.003, [mx, my, s0 + 0.014], 'glow', 'static', undefined, 20);
    hingeZ = front - barrelLen * 0.2;
  }
  // 提把折向左側，不擋視線。
  const hx = mx - w * 0.66;
  const hy = top - h * 0.02;
  P.box('handleBar', [0.016, 0.016, 0.12], [hx, hy, front + len * 0.24], 'dark');
  for (const [name, dz] of [['handlePostF', -0.045], ['handlePostR', 0.045]] as const) P.strut(name, [mx - w * 0.42, top - h * 0.12, front + len * 0.24 + dz], [hx, hy, front + len * 0.24 + dz], 0.009, 'metal');
  const hinge: V3 = [mx, my - C - r * 2.7, hingeZ];
  for (const s of SIDES) {
    P.strut(`bipod${s}`, [mx + s * 0.016, hinge[1], hinge[2]], [mx + s * 0.038, hinge[1] - 0.078, hinge[2] - 0.12], 0.009, 'metal');
    detailed(P, () => P.box(`bipodFoot${s}`, [0.014, 0.01, 0.018], [mx + s * 0.038, hinge[1] - 0.08, hinge[2] - 0.123], 'dark'));
  }
  P.box('bipodHinge', [0.044, 0.014, 0.024], hinge, 'metal');
  P.prism('foregrip', w * 0.4, [[front + 0.028, bottom + h * 0.06], [front + 0.07, bottom + h * 0.06], [front + 0.062, bottom - 0.084], [front + 0.03, bottom - 0.088]], 'dark', 'static', { x: mx });
  return { leftHand: [mx, bottom - 0.05, front + 0.048], leftGroup: 'static', spinAxis: [mx, my], opticBase: top - h * 0.04, opticZ: front + len * 0.74 };
}

// ── 握把、彈匣、槍托、鰭片 ─────────────────────────────────

function addGrip(P: PartList, a: Anchors, style: Readonly<ModelStyle>): void {
  const { mx, w, bottom, gripZ, frame, h } = a;
  const pistol = frame === 'pistol';
  const H = pistol ? 0.108 : 0.092;
  const angle = pistol ? style.gripAngle + 10 : style.gripAngle;
  const k = Math.tan(angle * DEG2RAD);
  const y0 = bottom + h * 0.08;
  const at = (dz: number, dy: number): V2 => [gripZ + dz + k * dy, y0 - dy];
  const gw = Math.min(0.046, w * (pistol ? 0.72 : 0.8));
  P.prism('grip', gw, [at(-0.02, 0), at(-0.017, H * 0.3), at(-0.014, H * 0.42), at(-0.018, H * 0.62), at(-0.014, H * 0.95), at(-0.01, H), at(0.024, H * 1.02), at(0.028, H * 0.9), at(0.026, H * 0.4), at(0.03, H * 0.12), at(0.034, 0)], 'grip', 'static', { x: mx, bevel: 0.005 });
  P.prism('gripCap', gw * 0.96, [at(-0.013, H * 0.96), at(0.027, H * 0.98), at(0.026, H * 1.08), at(-0.009, H * 1.06)], 'metal', 'static', { x: mx });
  detailed(P, () => P.prism('gripPanel', gw + 0.0024, [at(-0.008, H * 0.18), at(0.02, H * 0.18), at(0.018, H * 0.84), at(-0.006, H * 0.84)], pistol ? 'accent' : 'grip', 'static', { x: mx }));
  // 扳機護弓（圓角環）與扳機。
  const guard: V2[] = [[-0.03, 0.017], [0.03, 0.017], [0.03, -0.008], [0.02, -0.017], [-0.018, -0.017], [-0.03, -0.004]];
  P.frame('triggerGuard', guard.map(([z, y]) => [-z, y] as V2), 0.0036, Math.min(0.014, w * 0.26), [mx, bottom - 0.012, gripZ - 0.046], 'metal', [0, 90, 0]);
  detailed(P, () => P.prism('trigger', 0.006, [[gripZ - 0.046, bottom + 0.004], [gripZ - 0.036, bottom + 0.004], [gripZ - 0.041, bottom - 0.012], [gripZ - 0.045, bottom - 0.022], [gripZ - 0.049, bottom - 0.021], [gripZ - 0.046, bottom - 0.01]], 'trim', 'static', { x: mx, bevel: 0.0008 }));
}

function addMagazine(P: PartList, a: Anchors, m: Readonly<WeaponModelDef>, out: FrameOut): V3 | null {
  const { mx, my, h, w, r, len, front, rear, bottom, cy, frame } = a;
  const look = m.magazine;
  if (frame === 'pistol' && look !== 'none') {
    // 手炮：六發轉輪（換彈時整個卸下）。
    const R = h * 0.42;
    const L = len * 0.42;
    const p: V3 = [mx, cy - h * 0.02, front + len * 0.39];
    P.lathe('mag', p[0], p[1], [[p[2] - L / 2, 0], [p[2] - L / 2, R * 0.86], [p[2] - L / 2 + 0.006, R], [p[2] + L * 0.2, R], [p[2] + L * 0.24, R * 0.94], [p[2] + L / 2, R * 0.94], [p[2] + L / 2, 0]], 'metal', 'magazine', 18);
    for (let i = 0; i < 6; i++) {
      const t = ((i + 0.5) / 6) * Math.PI * 2;
      P.cyl(`magFlute${i}`, R * 0.2, L * 0.62, [p[0] + Math.cos(t) * R * 0.94, p[1] + Math.sin(t) * R * 0.94, p[2] - L * 0.2], 'dark', 'magazine', undefined, 8);
    }
    P.cyl('magGlow', R * 0.955, 0.0025, [p[0], p[1], p[2] + L * 0.36], 'glow', 'magazine', undefined, 18);
    // 擊錘（機匣後上方；低於瞄具視線）。
    const { top } = a;
    P.prism('hammer', w * 0.26, [[rear - 0.03, top - h * 0.2], [rear - 0.004, top - h * 0.28], [rear + 0.016, top + 0.002], [rear + 0.004, top + 0.004], [rear - 0.006, top - h * 0.1]], 'trim', 'static', { x: mx });
    return p;
  }
  if (look === 'box' || look === 'curved') {
    const smg = frame === 'smg';
    const H = smg ? Math.max(0.1, h * 1.35) : Math.max(0.06, h * 1.25);
    const z = smg ? front + len * 0.12 : front + len * 0.3;
    const d = smg ? 0.034 : 0.056;
    const mw = w * (smg ? 0.56 : 0.6);
    // 彈匣井。
    P.prism('magwell', w * 0.94, [[z - d * 0.62, bottom + h * 0.2], [z + d * 0.62, bottom + h * 0.2], [z + d * 0.56, bottom - 0.012], [z - d * 0.66, bottom - 0.016]], 'body', 'static', { x: mx });
    if (look === 'curved') {
      // 香蕉形彈匣：沿圓弧往前彎。
      const R = 0.17;
      const total = H * 1.15;
      const point = (along: number, side: number): V2 => {
        const t = along / R;
        const rr = R + side * d * 0.5;
        return [z - R + rr * Math.cos(t), bottom + 0.004 - rr * Math.sin(t)];
      };
      const seg = 6;
      const fwd: V2[] = [];
      const back: V2[] = [];
      for (let i = 0; i <= seg; i++) {
        fwd.push(point((total * i) / seg, -1));
        back.push(point((total * i) / seg, 1));
      }
      P.prism('mag1', mw, [...fwd, ...[...back].reverse()], 'accent', 'magazine', { x: mx });
      const end0 = point(total * 0.94, -1.12);
      const end1 = point(total * 0.94, 1.12);
      const end2 = point(total * 1.06, 1.12);
      const end3 = point(total * 1.06, -1.12);
      P.prism('mag2', mw * 1.12, [end0, end1, end2, end3], 'dark', 'magazine', { x: mx });
      detailed(P, () => {
        for (let i = 0; i < 3; i++) P.prism(`magRib${i}`, mw * 1.05, [point(total * (0.3 + i * 0.18), -0.8), point(total * (0.3 + i * 0.18), 0.8), point(total * (0.35 + i * 0.18), 0.8), point(total * (0.35 + i * 0.18), -0.8)], 'dark', 'magazine', { x: mx, bevel: 0 });
      });
      const g0 = point(total * 0.2, 0);
      P.box('magGlow', [mw * 1.04, 0.0022, d * 0.5], [mx, g0[1], g0[0]], 'glow', 'magazine').bevel = 0;
      const mid = point(total * 0.5, 0);
      return [mx, mid[1], mid[0]];
    }
    const tilt = Math.tan((smg ? 3 : 10) * DEG2RAD);
    const at = (dz: number, dy: number): V2 => [z + dz - tilt * dy, bottom - dy];
    P.prism('mag', mw, [at(-d / 2, -0.006), at(d / 2, -0.006), at(d / 2, H * 0.92), at(-d / 2, H * 0.98)], 'accent', 'magazine', { x: mx });
    P.prism('magBase', mw * 1.14, [at(-d * 0.56, H * 0.94), at(d * 0.56, H * 0.88), at(d * 0.56, H * 0.98), at(-d * 0.52, H * 1.05)], 'dark', 'magazine', { x: mx });
    detailed(P, () => {
      for (let i = 0; i < 3; i++) P.prism(`magRib${i}`, mw * 1.05, [at(-d * 0.38, H * (0.36 + i * 0.17)), at(d * 0.38, H * (0.33 + i * 0.17)), at(d * 0.38, H * (0.38 + i * 0.17)), at(-d * 0.38, H * (0.41 + i * 0.17))], 'dark', 'magazine', { x: mx, bevel: 0 });
    });
    const g = at(0, H * 0.24);
    P.box('magGlow', [mw * 1.03, 0.0022, d * 0.5], [mx, g[1], g[0]], 'glow', 'magazine').bevel = 0;
    if (smg) out.leftHand = [mx - 0.004, bottom - H * 0.5, z - tilt * H * 0.5];
    const c = at(0, H * 0.45);
    return [mx, c[1], c[0]];
  }
  if (look === 'drum') {
    // 彈鼓：機匣下方的大圓盤（軸沿 X）。
    const R = Math.max(0.05, h * 0.55);
    const p: V3 = [mx, bottom - R * 0.72, front + len * 0.42];
    P.cylX('mag', R, w * 0.96, p, 'accent', 'magazine', 24).bevel = 0.006;
    P.cylX('magHub', R * 0.5, w * 1.06, p, 'metal', 'magazine', 16);
    detailed(P, () => {
      P.cylX('magHubCap', R * 0.2, w * 1.12, p, 'trim', 'magazine', 10);
      for (let i = 0; i < 6; i++) {
        const t = (i / 6) * Math.PI * 2;
        P.box(`magSpoke${i}`, [w * 1.0, R * 0.3, 0.008], [p[0], p[1] + Math.sin(t) * R * 0.74, p[2] + Math.cos(t) * R * 0.74], 'dark', 'magazine', [90 - (i / 6) * 360, 0, 0]).bevel = 0.001;
      }
    });
    for (const s of SIDES) P.box(`magGlow${s}`, [0.002, 0.004, R * 0.5], [p[0] + s * w * 0.535, p[1], p[2]], 'glow', 'magazine').bevel = 0;
    P.prism('magNeck', w * 0.6, [[p[2] - 0.034, bottom + 0.006], [p[2] + 0.034, bottom + 0.006], [p[2] + 0.028, bottom - R * 0.3], [p[2] - 0.028, bottom - R * 0.3]], 'metal', 'magazine', { x: mx });
    return p;
  }
  if (look === 'cell') {
    if (frame === 'launcher') {
      // 能量罐：發射管左後上方斜掛，低於瞄具視線。
      const R = Math.max(r, h * 0.36);
      const p: V3 = [mx - R * 1.02, my + R * 0.5, rear - len * 0.26];
      P.lathe('mag', p[0], p[1], [[p[2] - 0.075, 0], [p[2] - 0.075, 0.017], [p[2] - 0.066, 0.025], [p[2] + 0.062, 0.025], [p[2] + 0.075, 0.019], [p[2] + 0.075, 0]], 'metal', 'magazine', 16);
      P.cyl('magGlow', 0.0256, 0.034, p, 'glow', 'magazine', undefined, 16);
      detailed(P, () => {
        for (const s of SIDES) P.cyl(`magBand${s}`, 0.028, 0.008, [p[0], p[1], p[2] + s * 0.024], 'accent', 'magazine', undefined, 16);
      });
      P.cyl('magCap', 0.029, 0.014, [p[0], p[1], p[2] - 0.062], 'accent', 'magazine', undefined, 16);
      return p;
    }
    const p: V3 = [mx, bottom - 0.026, front + len * 0.34];
    P.prism('mag', w * 0.68, [[p[2] - 0.044, bottom + 0.004], [p[2] + 0.044, bottom + 0.004], [p[2] + 0.04, bottom - 0.05], [p[2] - 0.036, bottom - 0.056]], 'accent', 'magazine', { x: mx });
    P.box('magWindow', [w * 0.7, 0.02, 0.05], p, 'dark', 'magazine');
    P.box('magGlow', [w * 0.715, 0.007, 0.036], p, 'glow', 'magazine').bevel = 0;
    P.prism('magwell', w * 0.88, [[p[2] - 0.052, bottom + h * 0.14], [p[2] + 0.052, bottom + h * 0.14], [p[2] + 0.05, bottom - 0.01], [p[2] - 0.05, bottom - 0.012]], 'body', 'static', { x: mx });
    return p;
  }
  return null;
}

function addVents(P: PartList, a: Anchors): void {
  const { mx, h, w, len, front, rear, top, cy, frame } = a;
  if (frame === 'beam') {
    // 光束槍：機匣兩側高出頂線的大鰭片（剪影特徵），往外張開，不擋中線。
    for (const s of SIDES)
      for (let i = 0; i < 5; i++) {
        const z = front + len * (0.16 + i * 0.12);
        P.prism(`fin${s}_${i}`, 0.005, [[z - 0.012, cy - h * 0.1], [z + 0.012, cy - h * 0.1], [z + 0.018, top + h * 0.22], [z + 0.002, top + h * 0.3], [z - 0.01, top]], 'heat', 'static', { x: mx + s * (w / 2 + 0.006), bevel: 0.001 });
      }
    return;
  }
  const back = frame === 'pistol' ? 0.36 : 0.12;
  for (const s of SIDES)
    for (let i = 0; i < 4; i++) P.box(`fin${s}_${i}`, [0.005, h * 0.42, 0.007], [mx + s * (w * (frame === 'pistol' ? 0.36 : 0.5) + 0.002), cy + h * 0.14, rear - len * (back + i * 0.055)], 'heat', 'static', [-14, 0, 0]);
}

function addStock(P: PartList, a: Anchors, style: Readonly<ModelStyle>): void {
  const { mx, h, w, rear, top, bottom, cy, frame } = a;
  const sl = style.stockLength * (frame === 'sniper' ? 1.3 : frame === 'lmg' ? 1.1 : 1);
  const k = style.stockScale;
  const end = rear + sl;
  if (frame === 'smg' || frame === 'beam' || frame === 'burst') {
    // 骨架托：上下兩根桿 + 托板。
    const e = rear + sl * 0.86;
    const t0 = frame === 'burst' ? 0.013 : 0.01;
    P.strut('stockTop', [mx, top - h * 0.34, rear - 0.006], [mx, cy + h * 0.24, e], t0, 'metal', 'static', w * 0.34);
    P.strut('stockLow', [mx, bottom + h * 0.4, rear - 0.006], [mx, cy - h * 0.44 * k, e], t0, 'metal', 'static', w * 0.34);
    P.prism('buttPad', w * 0.7, [[e - 0.008, cy + h * 0.42 * k], [e + 0.012, cy + h * 0.46 * k], [e + 0.018, cy - h * 0.62 * k], [e - 0.004, cy - h * 0.58 * k]], 'dark', 'static', { x: mx });
    if (frame === 'burst') P.prism('cheekRest', w * 0.56, [[rear + sl * 0.2, cy + h * 0.2], [rear + sl * 0.26, cy + h * 0.38], [rear + sl * 0.72, cy + h * 0.38], [rear + sl * 0.76, cy + h * 0.2]], 'accent', 'static', { x: mx });
    return;
  }
  if (frame === 'shotgun') {
    // 傳統托：往下斜的整塊托身。
    P.prism('stock', w * 0.74, [[rear - 0.012, top - h * 0.34], [rear + sl * 0.3, top - h * 0.42], [end, top - h * 0.46], [end + 0.004, bottom - h * 0.42 * k], [end - 0.02, bottom - h * 0.44 * k], [rear + sl * 0.34, bottom + h * 0.16], [rear - 0.012, bottom + h * 0.24]], 'accent', 'static', { x: mx });
    P.prism('buttPad', w * 0.78, [[end - 0.006, top - h * 0.44], [end + 0.016, top - h * 0.42], [end + 0.022, bottom - h * 0.44 * k], [end, bottom - h * 0.46 * k]], 'dark', 'static', { x: mx });
    detailed(P, () => P.prism('stockWrap', w * 0.8, [[rear + sl * 0.44, top - h * 0.4], [rear + sl * 0.8, top - h * 0.42], [rear + sl * 0.84, bottom - h * 0.24 * k], [rear + sl * 0.46, bottom + h * 0.02]], 'dark', 'static', { x: mx }));
    return;
  }
  const hh = h * k;
  P.cyl('stockTube', h * 0.16, sl * 0.8, [mx, cy + h * 0.12, rear + sl * 0.38], 'metal', 'static', undefined, 14);
  P.prism('stock', w * 0.72, [[rear + sl * 0.16, cy + h * 0.32], [end, cy + h * 0.36], [end, cy - hh * 0.72], [end - sl * 0.2, cy - hh * 0.74], [rear + sl * 0.34, cy - h * 0.18], [rear + sl * 0.16, cy - h * 0.12]], 'body', 'static', { x: mx });
  P.prism('buttPad', w * 0.76, [[end - 0.004, cy + h * 0.38], [end + 0.012, cy + h * 0.4], [end + 0.018, cy - hh * 0.76], [end - 0.002, cy - hh * 0.78]], 'dark', 'static', { x: mx });
  detailed(P, () => P.prism('stockPanel', w * 0.76, [[rear + sl * 0.34, cy + h * 0.2], [end - sl * 0.12, cy + h * 0.22], [end - sl * 0.1, cy - hh * 0.36], [rear + sl * 0.5, cy - h * 0.12]], 'metal', 'static', { x: mx }));
  if (frame === 'sniper') P.prism('cheekRest', w * 0.62, [[rear + sl * 0.22, cy + h * 0.28], [rear + sl * 0.28, cy + h * 0.5], [end - sl * 0.18, cy + h * 0.5], [end - sl * 0.12, cy + h * 0.3]], 'accent', 'static', { x: mx });
  if (frame === 'lmg') P.prism('cheekRest', w * 0.6, [[rear + sl * 0.24, cy + h * 0.28], [rear + sl * 0.3, cy + h * 0.42], [end - sl * 0.14, cy + h * 0.42], [end - sl * 0.08, cy + h * 0.3]], 'accent', 'static', { x: mx });
}

// ── 廠商與稀有度 ───────────────────────────────────────────

/** 廠商的表面部件組（在輪廓之上，不改變輪廓；中線上方不高過 RAIL_CLEAR）。 */
function addKit(P: PartList, a: Anchors, style: Readonly<ModelStyle>): void {
  const { mx, my, mz, h, w, r, len, front, rear, midZ, top, bottom, cy, barrelLen, frame } = a;
  // 發射器的機匣較窄且在管下，側面部件貼在機匣上。
  const side = w * (frame === 'pistol' ? 0.41 : frame === 'launcher' ? 0.44 : 0.5);
  const y = frame === 'launcher' ? bottom + h * 0.22 : cy;
  switch (style.kit) {
    case 'cyros':
      // 兩側流線整流罩、槍口環、後段精密刻線。
      for (const s of SIDES) {
        P.prism(`kitFairing${s}`, 0.006, [[midZ - len * 0.36, y - h * 0.08], [midZ - len * 0.3, y + h * 0.06], [midZ + len * 0.1, y + h * 0.02], [midZ + len * 0.02, y - h * 0.16]], 'body', 'static', { x: mx + s * (side + 0.002) });
        detailed(P, () => P.box(`kitLine${s}`, [0.0016, 0.0024, len * 0.3], [mx + s * (side + 0.0056), y - h * 0.04, midZ - len * 0.14], 'trim'));
      }
      if (barrelLen > 0 && frame !== 'launcher') P.cyl('kitMuzzleRing', r * 1.55, 0.007, [mx, my, mz + Math.min(0.06, barrelLen * 0.42)], 'trim');
      break;
    case 'anvilcore':
      // 側裝甲板與鉚釘。
      for (const s of SIDES) {
        P.prism(`kitArmor${s}`, 0.01, [[midZ - len * 0.28, y - h * 0.3], [midZ - len * 0.24, y + h * 0.12], [midZ + len * 0.18, y + h * 0.12], [midZ + len * 0.24, y - h * 0.02], [midZ + len * 0.2, y - h * 0.3]], 'metal', 'static', { x: mx + s * (side + 0.004) });
        detailed(P, () => {
          for (let i = 0; i < 3; i++) P.cylX(`kitRivet${s}_${i}`, 0.0042, 0.006, [mx + s * (side + 0.01), y - h * 0.12, midZ - len * 0.18 + i * len * 0.17], 'trim', 'static', 8);
        });
      }
      if (frame !== 'launcher' && frame !== 'pistol') P.box('kitTopPlate', [w * 0.86, 0.007, len * 0.14], [mx, top + 0.002, front + len * 0.09], 'metal');
      break;
    case 'pulse':
      // 側掛電容管、機匣前端的圓形接頭。
      P.cyl('kitCapacitor', h * 0.1, len * 0.42, [mx - side - h * 0.07, y + h * 0.18, midZ + len * 0.04], 'trim', 'static', undefined, 12);
      detailed(P, () => {
        for (const d of SIDES) P.cyl(`kitCapEnd${d}`, h * 0.12, 0.012, [mx - side - h * 0.07, y + h * 0.18, midZ + len * (0.04 + d * 0.21)], 'dark', 'static', undefined, 12);
      });
      P.lathe('kitCoupler', mx, frame === 'launcher' ? my : cy + h * 0.06, frame === 'launcher' ? [[front + 0.05, h * 0.3], [front + 0.05, h * 0.415], [front + 0.066, h * 0.415], [front + 0.066, h * 0.3]] : [[front - 0.018, h * 0.2], [front - 0.018, h * 0.36], [front - 0.012, h * 0.4], [front + 0.002, h * 0.4], [front + 0.002, h * 0.2]], 'accent', 'static', 18);
      break;
    case 'scrapworks':
      // 焊上去的不對稱鋼板、外掛小盒、槍管綁帶。
      P.prism('kitWeldPlate', 0.008, [[midZ - len * 0.26, y - h * 0.16], [midZ - len * 0.22, y + h * 0.24], [midZ + len * 0.06, y + h * 0.3], [midZ + len * 0.1, y - h * 0.2]], 'accent', 'static', { x: mx + side + 0.003 });
      detailed(P, () => {
        for (let i = 0; i < 4; i++) P.cylX(`kitBolt${i}`, 0.0036, 0.005, [mx + side + 0.008, y + (i < 2 ? -0.1 : 0.18) * h, midZ + (i % 2 ? 0.04 : -0.19) * len], 'trim', 'static', 6);
      });
      P.box('kitSideBox', [0.02, h * 0.34, len * 0.17], [mx - side - 0.009, y - h * 0.12, midZ + len * 0.12], 'dark');
      if (barrelLen > 0 && frame !== 'launcher') for (let i = 0; i < 2; i++) P.cyl(`kitBand${i}`, r * 1.75, 0.008, [mx, my, mz + barrelLen * (0.22 + i * 0.1)], 'accent', 'static', undefined, 10);
      break;
    case 'umbra':
      // 兩側往後斜切的刃片與下顎板。
      for (const s of SIDES) P.prism(`kitBlade${s}`, 0.006, [[midZ - len * 0.2, y + h * 0.06], [midZ + len * 0.26, y + h * 0.34], [midZ + len * 0.34, y + h * 0.26], [midZ + len * 0.12, y - h * 0.04]], 'metal', 'static', { x: mx + s * (side + 0.003) });
      if (frame !== 'launcher') P.prism('kitChin', w * 0.6, [[front + len * 0.02, bottom + h * 0.12], [front + len * 0.2, bottom + h * 0.12], [front + len * 0.16, bottom - h * 0.08], [front + len * 0.07, bottom - h * 0.12]], 'accent', 'static', { x: mx });
      break;
    default:
      break;
  }
}

/** 發光條（位置依廠商）：窄的指示燈，不再是整條燈管。 */
function addGlow(P: PartList, a: Anchors, style: Readonly<ModelStyle>): void {
  const { mx, my, mz, h, w, r, len, front, rear, midZ, top, bottom, cy, barrelLen, frame } = a;
  const side = w * (frame === 'pistol' ? 0.41 : frame === 'launcher' ? 0.44 : 0.5);
  const y = frame === 'launcher' ? bottom + h * 0.3 : cy;
  const strip = (name: string, s: number, sy: number, z: number, length: number, height: number, out = 0.0028): void => {
    P.box(name, [0.0016, height, length], [mx + s * (side + out), sy, z], 'glow').bevel = 0;
  };
  switch (style.glow) {
    case 'rear':
      for (const s of SIDES) for (let i = 0; i < 3; i++) strip(`glow${s}_${i}`, s, y + h * 0.18, rear - len * (0.12 + i * 0.035), 0.0035, h * 0.13);
      break;
    case 'rings':
      if (barrelLen > 0 && frame !== 'launcher') for (let i = 0; i < 2; i++) P.cyl(`glowRing${i}`, r * 1.3, 0.004, [mx, my, mz + barrelLen * 0.3 + i * 0.012], 'glow', 'static', undefined, 14);
      for (const s of SIDES) strip(`glowCore${s}`, s, y + h * 0.02, midZ + len * 0.04, len * 0.07, h * 0.07);
      break;
    case 'stripe':
      strip('glowStripe', 1, y - h * 0.02, midZ + len * 0.2, len * 0.14, 0.004);
      strip('glowStripeL', -1, y + h * 0.24, midZ + len * 0.16, len * 0.12, 0.004);
      break;
    case 'edge':
      for (const s of SIDES) strip(`glowEdge${s}`, s, y - h * 0.08, midZ - len * 0.02, len * 0.42, 0.0018, 0.0006);
      break;
    default:
      for (const s of SIDES) strip(`glow${s > 0 ? 'R' : 'L'}`, s, frame === 'launcher' ? y : top - h * 0.3, front + len * 0.13, len * 0.13, 0.0032, 0.0006);
  }
}

/** 稀有度細節：等級越高部件越多（都併入既有網格，不增加網格數）。 */
function addRarityDetail(P: PartList, level: number, a: Anchors, stock: boolean): void {
  const { mx, my, mz, h, w, r, len, front, rear, midZ, bottom, cy, barrelLen, frame } = a;
  const side = w * (frame === 'pistol' ? 0.41 : frame === 'launcher' ? 0.44 : 0.5);
  const y = frame === 'launcher' ? bottom + h * 0.2 : cy;
  const barrelR = frame === 'launcher' ? Math.max(r, h * 0.36) * 1.16 : r * 1.32;
  if (level >= 1) for (const s of SIDES) P.box(`rarityMark${s}`, [0.0016, 0.006, 0.006], [mx + s * (side + 0.003), y - h * 0.2, rear - len * 0.16], 'glow', 'static', [45, 0, 0]).bevel = 0;
  if (level >= 2) {
    for (const s of SIDES) P.box(`rarityRib${s}`, [0.004, 0.0028, len * 0.34], [mx + s * (side + 0.002), y - h * 0.32, midZ], 'trim');
    if (barrelLen > 0) P.cyl('rarityMuzzle', barrelR, 0.004, [mx, my, mz + barrelLen * 0.52], 'trim');
  }
  if (level >= 3) {
    if (stock) P.box('rarityStock', [w * 0.44, 0.004, 0.05], [mx, cy + h * (frame === 'shotgun' ? 0.1 : 0.36), rear + 0.075], 'trim');
    for (const s of SIDES) for (let i = 0; i < 3; i++) P.box(`rarityVent${s}_${i}`, [0.0022, h * 0.14, 0.004], [mx + s * (side + 0.0026), y + h * 0.1, midZ - len * (0.3 - i * 0.03)], 'dark', 'static', [-20, 0, 0]).bevel = 0;
  }
  if (level >= 4) {
    for (const s of SIDES) {
      P.prism(`rarityPlate${s}`, 0.0045, [[front + len * 0.06, y - h * 0.02], [front + len * 0.1, y + h * 0.2], [front + len * 0.3, y + h * 0.26], [front + len * 0.2, y - h * 0.02]], 'trim', 'static', { x: mx + s * (side + 0.0024) });
      P.box(`rarityInlay${s}`, [0.0014, 0.0022, len * 0.13], [mx + s * (side + 0.0052), y + h * 0.1, front + len * 0.18], 'glow', 'static', [-4, 0, 0]).bevel = 0;
    }
  }
  if (level >= 5) {
    for (const s of SIDES) {
      P.prism(`rarityWing${s}`, 0.005, [[rear - len * 0.3, y + h * 0.3], [rear - len * 0.02, y + h * 0.56], [rear + 0.012, y + h * 0.5], [rear - len * 0.1, y + h * 0.18]], 'trim', 'static', { x: mx + s * (side + 0.004) });
      P.box(`rarityCore${s}`, [0.002, h * 0.12, len * 0.05], [mx + s * (side + 0.0036), y - h * 0.02, rear - len * 0.42], 'glow').bevel = 0;
    }
    if (frame !== 'launcher') P.box('rarityKeel', [w * 0.3, 0.004, len * 0.24], [mx, bottom - 0.001, midZ + len * 0.02], 'trim');
  }
}

// ── 手套與前臂 ─────────────────────────────────────────────

/** 前臂的輪廓：手腕收窄、中段肌肉、手肘收口。 */
const FOREARM: V2[] = [[0, 0.72], [0.08, 0.8], [0.3, 1.08], [0.55, 1.12], [1, 1]];

function addArms(P: PartList, a: Anchors, style: Readonly<ModelStyle>, out: FrameOut): void {
  const { mx, w, bottom, gripZ, h, frame } = a;
  const gw = Math.min(0.046, w * 0.8);
  const k = Math.tan((frame === 'pistol' ? style.gripAngle + 10 : style.gripAngle) * DEG2RAD);
  // 右手：手掌包住握把後方，四指繞到前方與左側。
  const gy = bottom + h * 0.08;
  const palm: V3 = [mx + gw * 0.42, gy - 0.044, gripZ + 0.016 + k * 0.044];
  P.box('handR', [0.03, 0.078, 0.062], palm, 'suit', 'static', [-style.gripAngle, 0, 0]).bevel = 0.009;
  for (let i = 0; i < 3; i++) {
    const dy = 0.032 + i * 0.021;
    P.box(`fingerR${i}`, [gw + 0.03, 0.0185, 0.022], [mx - 0.004, gy - dy, gripZ - 0.024 + k * dy], 'suit').bevel = 0.006;
    P.box(`fingerTipR${i}`, [0.018, 0.0175, 0.036], [mx - gw / 2 - 0.009, gy - dy, gripZ - 0.006 + k * dy], 'suit').bevel = 0.006;
  }
  P.strut('triggerFinger', [mx + gw / 2 + 0.008, bottom + 0.002, gripZ + 0.012], [mx + gw * 0.3, bottom - 0.004, gripZ - 0.036], 0.0165, 'suit').bevel = 0.005;
  P.strut('thumbR', [mx + gw * 0.2, gy - 0.004, gripZ + 0.04], [mx - gw / 2 - 0.008, gy - 0.008, gripZ + 0.004], 0.019, 'suit').bevel = 0.006;
  const wristR: V3 = [mx + 0.03, palm[1] - 0.034, palm[2] + 0.05];
  const elbowR: V3 = [mx + 0.12, wristR[1] - 0.22, wristR[2] + 0.36];
  arm(P, 'R', palm, wristR, elbowR, 'static');
  // 左手：從下方托住護木（或握住前握把、泵動護木）。
  const [lx, ly, lz] = out.leftHand;
  const g = out.leftGroup;
  const half = Math.min(0.034, w * 0.5) + 0.006;
  P.box('handL', [half * 2, 0.026, 0.078], [lx, ly - 0.008, lz], 'suit', g).bevel = 0.009;
  for (let i = 0; i < 4; i++) P.box(`fingerL${i}`, [0.017, 0.044, 0.0178], [lx + half - 0.002, ly + 0.012, lz - 0.03 + i * 0.0195], 'suit', g, [0, 0, 10]).bevel = 0.006;
  P.box('thumbL', [0.018, 0.044, 0.021], [lx - half + 0.002, ly + 0.012, lz - 0.004], 'suit', g, [14, 0, -12]).bevel = 0.006;
  P.box('knuckleL', [0.02, 0.014, 0.07], [lx + half - 0.004, ly - 0.012, lz], 'armor', g, [0, 0, 28]).bevel = 0.004;
  const wristL: V3 = [lx - 0.03, ly - 0.04, lz + 0.062];
  const elbowL: V3 = [lx - 0.2, ly - 0.26, lz + 0.36];
  arm(P, 'L', [lx, ly - 0.012, lz + 0.02], wristL, elbowL, g);
}

/** 前臂：布料、手腕束帶與上方的裝甲板。 */
function arm(P: PartList, side: 'L' | 'R', hand: V3, wrist: V3, elbow: V3, group: ModelPartGroup): void {
  const at = (t: number, dx = 0, dy = 0): V3 => [wrist[0] + (elbow[0] - wrist[0]) * t + dx, wrist[1] + (elbow[1] - wrist[1]) * t + dy, wrist[2] + (elbow[2] - wrist[2]) * t];
  // 手掌到手腕的手套口。
  P.limb(`wrist${side}`, hand, at(0.05), 0.024, 0.026, 'suit', group, [[0, 1], [0.6, 0.98], [1, 1.08]], 14);
  P.limb(`arm${side}`, wrist, elbow, 0.03, 0.05, 'suit', group, FOREARM, 18);
  P.limb(`armCuff${side}`, at(0.02), at(0.075), 0.027, 0.028, 'armor', group, [[0, 1], [0.25, 1.08], [0.75, 1.08], [1, 1]], 18);
  // 裝甲板：兩片疊在前臂上方。
  P.strut(`armPlateA${side}`, at(0.13, 0, 0.022), at(0.42, 0, 0.031), 0.018, 'armor', group, 0.044).bevel = 0.006;
  P.strut(`armPlateB${side}`, at(0.4, 0, 0.03), at(0.86, 0, 0.041), 0.02, 'armor', group, 0.054).bevel = 0.007;
  P.strut(`armGlow${side}`, at(0.2, 0, 0.0336), at(0.27, 0, 0.0358), 0.0024, 'glow', group, 0.0036).bevel = 0;
}
