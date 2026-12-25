// 核心機體的共用部件（M7-16，從 gatekeeperModel.ts 抽出）：旋轉與鏡射、蓋瓣的攤平、發射器、晶核。
// 四個 Boss 的受擊體都是 BOSS_SHAPE（八角環、底座方塊、龍骨球、四片蓋瓣、兩個發射器、晶核），外觀只換石頭怎麼刻。
import * as THREE from 'three';
import type { PartAnim, PartMaterial, Vec3T, VisualPart } from '@/ai/EnemyDef';
import { IRON, diamond, lathe, plate, ring, type PartExtra } from '@/ai/warden/parts';
import { BOSS_SHAPE } from '@/boss/Boss';

const S = BOSS_SHAPE;
/** 八角環的平面到軸心的距離（= 受擊環的外面）。 */
export const FLAT = S.ringRadius + S.ringHalf[0];
export const RAD = Math.PI / 180;
const _m = new THREE.Matrix4();
const _r = new THREE.Matrix4();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();

/** 把一個部件繞 y 軸轉 deg（左右鏡像的部件先轉換成沒有鏡像的外框）。 */
export function turned(p: VisualPart, deg: number): VisualPart {
  const rot = p.rot ?? [0, 0, 0];
  _r.makeRotationY(deg * RAD);
  _m.makeRotationFromEuler(_e.set(rot[0] * RAD, rot[1] * RAD, rot[2] * RAD)).premultiply(_r);
  _e.setFromRotationMatrix(_m);
  _v.set(...p.offset).applyMatrix4(_r);
  return { ...p, rot: [_e.x / RAD, _e.y / RAD, _e.z / RAD], offset: [_v.x, _v.y, _v.z] };
}
/** 同一組部件放到四個方向（first = 第一個方向的角度）。 */
export const four = (first: number, parts: readonly VisualPart[]): VisualPart[] => [0, 90, 180, 270].flatMap((d) => parts.map((p) => turned(p, first + d)));
export const mirror = (o: readonly (readonly [number, number])[]): [number, number][] => o.map(([x, y]) => [-x, y]);
/** 左右兩片（外框鏡像，不用 flip，才能再旋轉）。 */
export function sides(outline: readonly (readonly [number, number])[], at: Vec3T, m: PartMaterial, anim: PartAnim, x: PartExtra = {}): VisualPart[] {
  const r = x.rot ?? [0, 0, 0];
  return [plate(outline, at, m, anim, x), plate(mirror(outline), [-at[0], at[1], at[2]], m, anim, { ...x, rot: [r[0], -r[1], -r[2]] })];
}

/** 發射器（i = 0 在 +X、1 在 −X）：深色球、兩道金屬環，一圈琥珀菱形（弱點；四個 Boss 相同，玩家認得出要打哪裡）。 */
export function emitter(i: number, body: PartAnim, gem: PartAnim, metal: PartExtra): VisualPart[] {
  const s = i === 0 ? 1 : -1;
  const x = s * S.emitterOut;
  const y = S.emitterY;
  const R = S.emitterRadius;
  return [
    { shape: 'sphere', size: [R * 1.86, R * 1.86, R * 1.86], offset: [x, y, 0], material: 'body', anim: body, color: IRON, sides: 14 },
    ring(R * 2.02, 0.09, [x, y + 0.24, 0], 'trim', body, { sides: 16, ...metal }),
    ring(R * 2.02, 0.09, [x, y - 0.24, 0], 'trim', body, { sides: 16, ...metal }),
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

/** 圓弧上的點（度）。 */
export const arc = (r: number, a0: number, a1: number, n: number): [number, number][] => Array.from({ length: n + 1 }, (_, k) => {
  const a = (a0 + ((a1 - a0) * k) / n) * RAD;
  return [Math.cos(a) * r, Math.sin(a) * r];
});

/** 蓋瓣的板子：在 XY 平面畫（x = 往外、y = 切線），正面朝上，徑向轉到 phi 度（three 的 y 轉角 = −phi）。 */
export function layFlat(p: VisualPart, phi: number): VisualPart {
  return turned({ ...p, rot: [90, 0, 0], offset: [p.offset[0], p.offset[2], p.offset[1]] }, -phi);
}

/** 晶核：多面寶石（metalness > 0.5 = 著色器畫切面）。 */
export function coreGem(anim: PartAnim): VisualPart {
  const gem = S.coreRadius * 1.045;
  const lat = (deg: number): [number, number] => [Math.max(0.0005, Math.cos(deg * RAD) * gem), Math.sin(deg * RAD) * gem];
  return lathe([lat(-90), lat(-52), lat(-17), lat(17), lat(52), lat(90)], [0, S.coreY, 0], 'weak', anim, { sides: 10, flat: true, metalness: 1 });
}
