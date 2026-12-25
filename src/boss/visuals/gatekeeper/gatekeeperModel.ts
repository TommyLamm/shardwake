// 守門者的核心機體（M7-15）：四面塔——一座浮在半空、慢慢自轉的石造方塔，四個對角各刻一張持環者的面具，頭上四片蓋瓣合成冠頂。
//
// 外觀直接沿著受擊體長（Boss.ts 的 BOSS_SHAPE），子彈打在看得到的石頭上：
//   八段環（半徑 2.2 的平面，每 45° 一片）→ 塔身的八角鼓；面具貼在 45°、135°… 四片上，石牌貼在另外四片上
//   底座（方塊，跟著自轉）               → 面具的下顎：方塊的四個角剛好是四張臉的鼻樑延伸線
//   龍骨球                               → 顎下的垂飾；四片蓋瓣 → 冠頂；晶核 → 多面寶石；兩個發射器 → 赤道環上的兩顆行星
// 三道黃銅刻度環（赤道環載著行星，另外兩道斜著轉）是細飾件，不擋子彈，讓輪廓不像一顆球。
// 本地座標：原點 = Boss 的位置，y 向上；角度跟著自轉（Boss.spin）。臉在自己的框架裡朝 −Z，再轉到對角。
import * as THREE from 'three';
import type { EnemyVisualDef, PartAnim, PartMaterial, Vec3T, VisualPart } from '@/ai/EnemyDef';
import { BRASS, GRAPHITE, IRON, STONE, block, diamond, glyph, lathe, loft, plate, ring, type PartExtra } from '@/ai/warden/parts';
import { BOSS_SHAPE } from '@/boss/Boss';

/** 骨頭的用途（借用守陵者的骨頭名稱）。 */
export const GATE_BONES = {
  tower: 'bob',
  petals: ['legFL', 'legFR', 'legBL', 'legBR'],
  emitters: ['armL', 'armR'],
  /** 行星上的琥珀菱形：弱點不能打時縮到 0。 */
  gems: ['maskL', 'maskR'],
  core: 'head',
  /** 赤道環、兩道斜環。 */
  equator: 'spin',
  gimbalA: 'wheel',
  gimbalB: 'crown',
} as const satisfies Record<string, PartAnim | readonly PartAnim[]>;

/** 刻度環的半徑（m）；赤道環隨發射器伸縮。 */
export const GATE_RINGS = { equator: BOSS_SHAPE.emitterOut, a: 3.6, b: 4 } as const;

const S = BOSS_SHAPE;
/** 八角鼓的平面到軸心的距離（= 受擊環的外面）。 */
const FLAT = S.ringRadius + S.ringHalf[0];
const RAD = Math.PI / 180;
const DARK_STONE = 0x6f6a5f;
const _m = new THREE.Matrix4();
const _r = new THREE.Matrix4();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();

/** 把一個部件繞 y 軸轉 deg（左右鏡像的部件先轉換成沒有鏡像的外框）。 */
function turned(p: VisualPart, deg: number): VisualPart {
  const rot = p.rot ?? [0, 0, 0];
  _r.makeRotationY(deg * RAD);
  _m.makeRotationFromEuler(_e.set(rot[0] * RAD, rot[1] * RAD, rot[2] * RAD)).premultiply(_r);
  _e.setFromRotationMatrix(_m);
  _v.set(...p.offset).applyMatrix4(_r);
  return { ...p, rot: [_e.x / RAD, _e.y / RAD, _e.z / RAD], offset: [_v.x, _v.y, _v.z] };
}
/** 同一組部件放到四個方向（first = 第一個方向的角度）。 */
const four = (first: number, parts: readonly VisualPart[]): VisualPart[] => [0, 90, 180, 270].flatMap((d) => parts.map((p) => turned(p, first + d)));
const mirror = (o: readonly (readonly [number, number])[]): [number, number][] => o.map(([x, y]) => [-x, y]);
/** 左右兩片（外框鏡像，不用 flip，才能再旋轉）。 */
function sides(outline: readonly (readonly [number, number])[], at: Vec3T, m: PartMaterial, anim: PartAnim, x: PartExtra = {}): VisualPart[] {
  const r = x.rot ?? [0, 0, 0];
  return [plate(outline, at, m, anim, x), plate(mirror(outline), [-at[0], at[1], at[2]], m, anim, { ...x, rot: [r[0], -r[1], -r[2]] })];
}

const T: PartAnim = GATE_BONES.tower;
const brass: PartExtra = { color: BRASS, roughness: 0.44, metalness: 0.75 };

/** 一張臉（朝 −Z）：額、眼縫、頰、鼻樑、顎。 */
function face(): VisualPart[] {
  const z = -FLAT;
  // 顎貼在底座方塊相鄰的兩個面上（方塊的角 = 臉的中線）。
  const jawAt = S.baseHalf[0] + 0.03;
  const c = Math.SQRT1_2;
  const jaw = (s: 1 | -1): VisualPart[] => {
    // 面的法線 (s·c, 0, −c)；沿面往外（遠離中線）的方向 (s·c, 0, c)。
    const at = (u: number, y: number, out = 0): Vec3T => [s * c * (jawAt + out) + s * c * (u - S.baseHalf[2]), y, -c * (jawAt + out) + c * (u - S.baseHalf[2])];
    const rot: Vec3T = [0, -45 * s, 0];
    const o: [number, number][] = [[-0.7, 0.43], [0.7, 0.43], [0.7, 0.02], [0.34, -0.43], [-0.7, -0.43]];
    return [
      plate(s > 0 ? o : mirror(o), at(0.74, S.baseY), 'mask', T, { rot, thickness: 0.14, bevel: 0.035 }),
      ...[0.22, 0.02, -0.18].map((dy, k) => block([1.0 - k * 0.2, 0.05, 0.06], at(0.62 - k * 0.1, S.baseY + dy, 0.06), 'body', T, { rot, color: GRAPHITE, lod: [0, 1] })),
    ];
  };
  return [
    // 額：上緣一道黃銅、中央直脊、兩側往下收。
    plate([[-0.93, 1.36], [0.93, 1.36], [0.96, 0.66], [0.66, 0.53], [0.16, 0.57], [0, 0.48], [-0.16, 0.57], [-0.66, 0.53], [-0.96, 0.66]], [0, 0, z - 0.03], 'mask', T, { thickness: 0.15, bevel: 0.04 }),
    block([1.62, 0.09, 0.07], [0, 1.24, z - 0.1], 'trim', T, { ...brass }),
    ...[-0.5, 0.5].map((x) => block([0.05, 0.4, 0.05], [x, 0.94, z - 0.11], 'body', T, { color: GRAPHITE, lod: [0, 1] })),
    glyph(5, 0.42, 0.045, [0, 0.93, z - 0.125], T, { lod: [0, 2] }),
    // 眼縫：深色的凹槽裡一條光。
    block([1.5, 0.3, 0.06], [0, 0.4, z + 0.01], 'body', T, { color: 0x0c0d10 }),
    block([1.36, 0.15, 0.07], [0, 0.4, z - 0.035], 'eye', T),
    // 鼻樑：從眼縫下緣到顎，往前突出一點。
    loft([[0, 0.28, z - 0.02, 0.07, 0.05, 2.2], [0, -0.1, z - 0.07, 0.12, 0.08, 2.2], [0, -0.52, z - 0.05, 0.17, 0.1, 2.2]], 'mask', T, { sides: 6, flat: true }),
    // 頰。
    ...sides([[0.12, 0.27], [0.93, 0.27], [0.94, -0.3], [0.8, -0.58], [0.14, -0.58]], [0, 0, z - 0.02], 'mask', T, { thickness: 0.13, bevel: 0.035 }),
    // 頰上往下的刻痕（像眼淚的渠）。
    ...[-1, 1].map((s) => block([0.045, 0.6, 0.05], [s * 0.45, -0.1, z - 0.09], 'seam', T, { lod: [0, 2] })),
    ...jaw(1),
    ...jaw(-1),
    // 顎尖的黃銅包角。
    loft([[0, S.baseY + 0.44, -2.1, 0.09, 0.05, 2], [0, S.baseY - 0.44, -2.1, 0.06, 0.05, 2]], 'trim', T, { sides: 4, flat: true, ...brass }),
  ];
}

/** 臉與臉之間的石牌（朝 −Z）：三塊外甲（受傷時由下往上剝落），底下是刻著紋路的深色機體。 */
function sidePanel(): VisualPart[] {
  const z = -FLAT;
  return [
    // 露出來的內層。
    block([1.2, 1.5, 0.05], [0, 0.4, z - 0.005], 'body', T, { color: 0x26262a, metalness: 0.2 }),
    ...[-0.28, 0, 0.28].map((x) => block([0.05, 1.3, 0.05], [x, 0.4, z - 0.035], 'seam', T, { lod: [0, 2] })),
  ];
}
/** 石牌：寬度幾乎補滿兩張臉之間。 */
const slab = (y: number, w: number, h: number): VisualPart => plate([[-w / 2, h / 2 - 0.06], [-w / 2 + 0.08, h / 2], [w / 2 - 0.08, h / 2], [w / 2, h / 2 - 0.06], [w / 2, -h / 2], [-w / 2, -h / 2]], [0, y, -FLAT - 0.035], 'plate', T, { thickness: 0.13, bevel: 0.035 });

/** 蓋瓣（閉合姿勢的塔座標）：四分之一圓的冠頂，上面刻著星盤的刻度。 */
function petal(i: number): VisualPart[] {
  const anim = GATE_BONES.petals[i]!;
  const phi = 45 + i * 90;
  // 本地：+X = 往外，板面朝上。先在 XY 平面畫扇形（x = 往外、y = 切線），再轉平。
  const R = S.hingeRadius + 0.06;
  const half = 43.5;
  const arc = (r: number, a0: number, a1: number, n: number): [number, number][] => Array.from({ length: n + 1 }, (_, k) => {
    const a = (a0 + ((a1 - a0) * k) / n) * RAD;
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
  const y = S.petalY + (i % 2) * 0.03;
  const lay = (p: VisualPart): VisualPart => {
    // 板子朝 −Z → 朝上（+Y）：繞 X 轉 90°；再把徑向轉到 phi（three 的 y 轉角 = −phi）。
    const flatRot: VisualPart = { ...p, rot: [90, 0, 0], offset: [p.offset[0], p.offset[2], p.offset[1]] };
    return turned(flatRot, -phi);
  };
  return [
    lay(plate([[0.1, 0], ...arc(R, -half, half, 8)], [0, 0, y], 'mask', anim, { thickness: 0.2, bevel: 0.05 })),
    lay(plate([...arc(R - 0.12, -half + 4, half - 4, 8), ...arc(R - 0.24, half - 4, -half + 4, 8)], [0, 0, y + 0.1], 'trim', anim, { thickness: 0.05, ...brass })),
    lay(plate([...arc(1.12, -half + 6, half - 6, 6), ...arc(1.02, half - 6, -half + 6, 6)], [0, 0, y + 0.1], 'trim', anim, { thickness: 0.05, lod: [0, 1], ...brass })),
    ...[-30, -15, 0, 15, 30].map((a) => turned(block([a === 0 ? 0.42 : 0.24, 0.05, 0.05], [1.42, y + 0.1, 0], 'trim', anim, { lod: [0, 1], ...brass }), -phi - a)),
    // 背面（打開時看得到）：眼縫一樣的一道紅光。
    turned(block([1.1, 0.04, 0.09], [1.1, y - 0.11, 0], 'seam', anim), -phi),
  ];
}

/** 行星（發射器）：深色球、黃銅環，一圈琥珀菱形（弱點）。 */
function planet(i: number): VisualPart[] {
  const s = i === 0 ? 1 : -1;
  const body = GATE_BONES.emitters[i]!;
  const gem = GATE_BONES.gems[i]!;
  const x = s * S.emitterOut;
  const y = S.emitterY;
  const R = S.emitterRadius;
  return [
    { shape: 'sphere', size: [R * 1.86, R * 1.86, R * 1.86], offset: [x, y, 0], material: 'body', anim: body, color: IRON, sides: 14 },
    ring(R * 2.02, 0.09, [x, y + 0.24, 0], 'trim', body, { sides: 16, ...brass }),
    ring(R * 2.02, 0.09, [x, y - 0.24, 0], 'trim', body, { sides: 16, ...brass }),
    ...Array.from({ length: 6 }, (_, k) => {
      const a = (k / 6) * Math.PI * 2;
      const g = diamond([0.36, 0.42, 0.16], [0, 0, -R * 0.94], 'weak', gem);
      const t = turned(g, (a / Math.PI) * 180);
      return { ...t, offset: [t.offset[0] + x, y, t.offset[2]] as Vec3T };
    }),
    diamond([0.34, 0.22, 0.34], [x, y - R * 0.92, 0], 'weak', gem),
    diamond([0.34, 0.22, 0.34], [x, y + R * 0.92, 0], 'weak', gem),
  ];
}

/** 刻度環：一道細環加刻度；gap = 缺口的刻度數（持環者的星盤缺一角）。 */
function dial(r: number, anim: PartAnim, ticks: number, tube: number, long: number): VisualPart[] {
  const out: VisualPart[] = [ring(r * 2 + tube, tube, [0, 0, 0], 'trim', anim, { sides: 40, fine: true, ...brass })];
  for (let i = 0; i < ticks; i++) {
    const big = i % 4 === 0;
    out.push(turned(block([0.05, big ? 0.16 : 0.08, big ? long : long * 0.55], [0, 0, -(r - (big ? long : long * 0.55) / 2)], 'trim', anim, { fine: true, lod: [0, big ? 2 : 1], ...brass }), (i / ticks) * 360));
  }
  return out;
}

function parts(): VisualPart[] {
  const gem = S.coreRadius * 1.045;
  const lat = (deg: number): [number, number] => [Math.max(0.0005, Math.cos(deg * RAD) * gem), Math.sin(deg * RAD) * gem];
  return [
    // ── 外甲的鍵依這裡的順序：先掉低處的石牌，最後才是上面那一排（每損失 25% 掉四塊，共 12 塊）。
    ...four(0, [slab(-0.13, 1.6, 0.6)]),
    ...four(0, [slab(0.5, 1.6, 0.56)]),
    ...four(0, [slab(1.08, 1.6, 0.5)]),
    // ── 塔身：八角鼓、杯口、晶核座。
    lathe([[2.18, -0.6], [2.38, -0.52], [2.38, 1.33], [2.3, 1.42], [1.72, 1.42], [1.6, 0.7], [1.3, -0.2], [0.02, -0.4]], [0, 0, 0], 'body', T, { sides: 8, flat: true, color: 0x4d4b48, metalness: 0.1, roughness: 0.8 }),
    lathe([[2.4, 1.3], [2.44, 1.34], [2.44, 1.42], [2.38, 1.45], [1.7, 1.45], [1.7, 1.38]], [0, 0, 0], 'trim', T, { sides: 8, flat: true, ...brass }),
    // 底座方塊與顎下的收分。
    block([S.baseHalf[0] * 2, S.baseHalf[1] * 2, S.baseHalf[2] * 2], [0, S.baseY, 0], 'body', T, { bevel: 0.06, color: 0x5a564e, metalness: 0.05, roughness: 0.85 }),
    // 底面（玩家從下面最常看到的一面）：收分的石階與兩圈黃銅刻度。
    block([2.6, 0.12, 2.6], [0, S.baseY - S.baseHalf[1] - 0.04, 0], 'mask', T, { bevel: 0.03, color: 0x8a8375 }),
    ring(2.5, 0.09, [0, S.baseY - S.baseHalf[1] - 0.1, 0], 'trim', T, { sides: 24, ...brass }),
    ...Array.from({ length: 16 }, (_, k) => turned(block([0.05, 0.05, k % 4 === 0 ? 0.36 : 0.2], [0, S.baseY - S.baseHalf[1] - 0.11, -1.04], 'trim', T, { lod: [0, 1], ...brass }), k * 22.5)),
    // 垂飾：沿著龍骨球往下收成尖。
    lathe([[0.02, -3.0], [0.16, -2.78], [0.46, -2.56], [0.76, -2.18], [0.82, -1.86], [0.7, -1.5], [0.9, -1.42]], [0, 0, 0], 'mask', T, { sides: 8, flat: true, color: DARK_STONE }),
    ring(1.72, 0.1, [0, -1.95, 0], 'trim', T, { sides: 16, ...brass }),
    diamond([0.26, 0.5, 0.26], [0, -3.05, 0], 'eye', T),
    ...four(45, face()),
    ...four(0, sidePanel()),
    // 冠上的四根晷針：在蓋瓣之間、面具之間，細長。
    ...four(0, [plate([[-0.16, 0], [-0.05, 0.62], [0, 0.95], [0.05, 0.62], [0.16, 0]], [0, 1.4, -2.26], 'trim', T, { thickness: 0.07, fine: true, rot: [-14, 0, 0], ...brass })]),
    ...[0, 1, 2, 3].flatMap(petal),
    ...planet(0),
    ...planet(1),
    // ── 晶核：多面寶石（metalness > 0.5 = 著色器畫切面）。
    lathe([lat(-90), lat(-52), lat(-17), lat(17), lat(52), lat(90)], [0, S.coreY, 0], 'weak', GATE_BONES.core, { sides: 10, flat: true, metalness: 1 }),
    // ── 刻度環（原點在塔中央，姿勢由骨頭決定）。
    ...dial(GATE_RINGS.equator, GATE_BONES.equator, 48, 0.1, 0.24),
    ...dial(GATE_RINGS.a, GATE_BONES.gimbalA, 36, 0.12, 0.3),
    ...dial(GATE_RINGS.b, GATE_BONES.gimbalB, 48, 0.14, 0.34),
  ];
}

export const GATE_CORE: EnemyVisualDef = {
  bodyColor: GRAPHITE,
  trimColor: BRASS,
  plateColor: 0xa9a18f,
  focus: [0, 0.4, 0],
  parts: parts().map((p) => (p.material === 'mask' && p.color === undefined ? { ...p, color: STONE } : p)),
};
/** 外甲片數（每掉一批四片）。 */
export const GATE_PLATES = 12;

/** 追蹤飛彈：從環上脫離的小行星（−Z 朝前；長約 0.9 m，和舊飛彈相同）。 */
export const GATE_MISSILE: EnemyVisualDef = {
  bodyColor: GRAPHITE,
  trimColor: BRASS,
  plateColor: STONE,
  parts: [
    lathe([[0.02, -0.5], [0.16, -0.24], [0.21, 0.05], [0.15, 0.3], [0.05, 0.42]], [0, 0, 0], 'plate', 'none', { sides: 6, flat: true, rot: [90, 0, 0] }),
    ring(0.52, 0.06, [0, 0, 0.02], 'trim', 'none', { sides: 14, rot: [90, 0, 0], ...brass }),
    ...[0, 120, 240].map((a) => block([0.05, 0.05, 0.4], [Math.sin(a * RAD) * 0.2, Math.cos(a * RAD) * 0.2, -0.06], 'seam', 'none')),
    diamond([0.16, 0.16, 0.24], [0, 0, -0.46], 'eye', 'none'),
  ],
};
