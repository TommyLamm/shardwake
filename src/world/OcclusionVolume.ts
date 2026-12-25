// 環境光遮蔽體積（M6-03）：關卡載入時由實體幾何算出每一格的「開闊度」（0 = 被包住、1 = 四周無遮蔽），
// 表面著色器沿法線取樣一次，乘在間接光上。牆腳、廊道、平台底下與巷弄會自然變暗，畫面才有深度。
// - 做法：把盒子、坡道、圓柱畫進體素格，沿固定方向掃描（往上、斜上、水平），每個方向是一次 O(格數) 的遞推；
//   離遮蔽物越遠，影響越小（附近的亮面會反光）。純函式，不依賴 Three.js 渲染器，可測試。
// - 只算一次，執行期每個像素多一次 3D 貼圖取樣；不影響碰撞、導航與玩法。
import * as THREE from 'three';
import { primitiveTransform, rampGeometry } from '@/world/LevelBuilder';
import { RAMP_DEFAULT_THICKNESS, type LevelPrimitive } from '@/world/LevelData';
import { writeHeat, type HeatSource } from '@/world/HeatVolume';
import type { DecorSolid } from '@/world/ruins/RuinDecor';

export const OCCLUSION_CONFIG = {
  /** 體素邊長（m）與格數上限（超過時放大格子）。 */
  cell: 1,
  maxCells: 400_000,
  /** 最高只算到地面以上這麼多公尺。 */
  maxHeight: 48,
  /** 有遺跡構件時，範圍往上多算幾公尺（M7-04；只有裝飾超過牆頂時）。 */
  decorHeadroom: 8,
  /** 強度（0–1）、沿法線取樣距離（m）、完全被遮蔽時剩下的間接光。 */
  strength: 1,
  normalOffset: 0.75,
  floor: 0.34,
};

export interface OcclusionVolume {
  /** 每格 stride 個位元組：1 = 只有開闊度；4 = 開闊度＋熱光（方向 × 強度，M7-11）。 */
  data: Uint8Array;
  stride: 1 | 4;
  nx: number;
  ny: number;
  nz: number;
  min: [number, number, number];
  cell: [number, number, number];
}

/** 掃描方向：[dx, dy, dz, 權重, 每格恢復比例]。 */
const DIRS: readonly (readonly [number, number, number, number, number])[] = [
  [0, 1, 0, 3, 0.015],
  ...([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([x, z]) => [x, 1, z, 1.6, 0.03] as const),
  ...([[1, 1], [-1, 1], [1, -1], [-1, -1]] as const).map(([x, z]) => [x, 1, z, 1, 0.04] as const),
  ...([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([x, z]) => [x, 0, z, 0.9, 0.09] as const),
];

const _q = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _v = new THREE.Vector3();

/** 半尺寸（trimesh 不計入，回傳 null）。 */
function halfSize(p: LevelPrimitive): [number, number, number] | null {
  switch (p.type) {
    case 'box':
      return [p.size[0] / 2, p.size[1] / 2, p.size[2] / 2];
    case 'ramp':
      return [p.size[0] / 2, (p.thickness ?? RAMP_DEFAULT_THICKNESS) / 2, rampGeometry(p).length / 2];
    case 'cylinder':
      return [p.size[0] / 2, p.size[1] / 2, p.size[2] / 2];
    case 'trimesh':
      return null;
  }
}

/** 沿一個軸把每格換成「前、自己、後」三格的和（邊界外當 0），就地計算。lines 條線，每條 len 格、間隔 stride。 */
function boxSum(buf: Float32Array, len: number, stride: number, lines: number, start: (k: number) => number): void {
  for (let k = 0; k < lines; k++) {
    let i = start(k);
    let prev = 0;
    let cur = buf[i]!;
    for (let j = 0; j < len; j++, i += stride) {
      const next = j + 1 < len ? buf[i + stride]! : 0;
      buf[i] = prev + cur + next;
      prev = cur;
      cur = next;
    }
  }
}

export function buildOcclusionVolume(primitives: readonly LevelPrimitive[], blocks: (materialId: string) => boolean, cfg = OCCLUSION_CONFIG, decor: readonly DecorSolid[] = [], heat: readonly HeatSource[] = []): OcclusionVolume | null {
  // 範圍：有碰撞的實體（遠景不算）。
  const solids = primitives.filter((p) => !p.flags?.noRender && !p.flags?.noCollide && blocks(p.material) && p.type !== 'trimesh');
  if (solids.length === 0) return null;
  const min = new THREE.Vector3(Infinity, Infinity, Infinity);
  const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  const items = solids.map((p) => {
    const h = halfSize(p)!;
    primitiveTransform(p, _pos, _quat);
    const pos = _pos.clone();
    const inv = _q.copy(_quat).invert().clone();
    const ext = new THREE.Vector3();
    for (const [i, a] of h.entries()) {
      _v.set(i === 0 ? a : 0, i === 1 ? a : 0, i === 2 ? a : 0).applyQuaternion(_quat);
      ext.x += Math.abs(_v.x);
      ext.y += Math.abs(_v.y);
      ext.z += Math.abs(_v.z);
    }
    min.min(_v.copy(pos).sub(ext));
    max.max(_v.copy(pos).add(ext));
    const aligned = Math.abs(Math.abs(_quat.w) - 1) < 1e-6;
    return { h, pos, inv, ext, aligned, round: p.type === 'cylinder' };
  });
  // 遺跡構件的近似方塊（M7-04，體積 > 1 m³）：水平範圍不變，超出的部分不算。
  if (decor.length > 0) {
    let top = max.y;
    for (const { box, matrix } of decor) {
      const pos = new THREE.Vector3((box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2).applyMatrix4(matrix);
      const quat = new THREE.Quaternion();
      const s = new THREE.Vector3();
      matrix.decompose(_v, quat, s);
      const h: [number, number, number] = [((box.max[0] - box.min[0]) / 2) * s.x, ((box.max[1] - box.min[1]) / 2) * s.y, ((box.max[2] - box.min[2]) / 2) * s.z];
      const ext = new THREE.Vector3();
      for (const [i, a] of h.entries()) {
        _v.set(i === 0 ? a : 0, i === 1 ? a : 0, i === 2 ? a : 0).applyQuaternion(quat);
        ext.x += Math.abs(_v.x);
        ext.y += Math.abs(_v.y);
        ext.z += Math.abs(_v.z);
      }
      if (pos.x - ext.x > max.x || pos.x + ext.x < min.x || pos.z - ext.z > max.z || pos.z + ext.z < min.z) continue;
      top = Math.max(top, pos.y + ext.y);
      items.push({ h, pos, inv: quat.clone().invert(), ext, aligned: Math.abs(Math.abs(quat.w) - 1) < 1e-6, round: false });
    }
    max.y = Math.min(top, max.y + cfg.decorHeadroom);
  }
  max.y = Math.min(max.y, min.y + cfg.maxHeight);
  const pad = 1;
  let c = cfg.cell;
  let nx = 1;
  let ny = 1;
  let nz = 1;
  for (let k = 0; k < 24; k++) {
    nx = Math.ceil((max.x - min.x) / c) + pad * 2;
    ny = Math.ceil((max.y - min.y) / cfg.cell) + pad * 2;
    nz = Math.ceil((max.z - min.z) / c) + pad * 2;
    if (nx * ny * nz <= cfg.maxCells) break;
    c *= 1.15;
  }
  const cy = cfg.cell;
  const ox = min.x - c * pad;
  const oy = min.y - cy * pad;
  const oz = min.z - c * pad;
  const n = nx * ny * nz;
  const solid = new Float32Array(n);
  const at = (x: number, y: number, z: number): number => x + nx * (y + ny * z);
  // 覆蓋率：軸對齊的盒子算精確的重疊體積，其他的每格取 2 × 2 × 2 個樣本。
  const overlap = (a0: number, a1: number, b0: number, b1: number): number => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
  for (const it of items) {
    const x0 = Math.max(0, Math.floor((it.pos.x - it.ext.x - ox) / c));
    const x1 = Math.min(nx - 1, Math.floor((it.pos.x + it.ext.x - ox) / c));
    const y0 = Math.max(0, Math.floor((it.pos.y - it.ext.y - oy) / cy));
    const y1 = Math.min(ny - 1, Math.floor((it.pos.y + it.ext.y - oy) / cy));
    const z0 = Math.max(0, Math.floor((it.pos.z - it.ext.z - oz) / c));
    const z1 = Math.min(nz - 1, Math.floor((it.pos.z + it.ext.z - oz) / c));
    for (let z = z0; z <= z1; z++) {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          let f = 0;
          if (it.aligned && !it.round) {
            f =
              (overlap(ox + x * c, ox + (x + 1) * c, it.pos.x - it.ext.x, it.pos.x + it.ext.x) / c) *
              (overlap(oy + y * cy, oy + (y + 1) * cy, it.pos.y - it.ext.y, it.pos.y + it.ext.y) / cy) *
              (overlap(oz + z * c, oz + (z + 1) * c, it.pos.z - it.ext.z, it.pos.z + it.ext.z) / c);
          } else {
            for (let s = 0; s < 8; s++) {
              _v.set(ox + (x + (s & 1 ? 0.75 : 0.25)) * c, oy + (y + (s & 2 ? 0.75 : 0.25)) * cy, oz + (z + (s & 4 ? 0.75 : 0.25)) * c)
                .sub(it.pos)
                .applyQuaternion(it.inv);
              const inside = Math.abs(_v.y) <= it.h[1] && (it.round ? Math.hypot(_v.x, _v.z) <= it.h[0] : Math.abs(_v.x) <= it.h[0] && Math.abs(_v.z) <= it.h[2]);
              if (inside) f += 0.125;
            }
          }
          if (f > 0) solid[at(x, y, z)] = Math.min(1, solid[at(x, y, z)]! + f * 1.25);
        }
      }
    }
  }
  const sum = new Float32Array(n);
  const t = new Float32Array(n);
  let total = 0;
  for (const [dx, dy, dz, w, k] of DIRS) {
    total += w;
    // 遞推：從方向的末端往回掃；邊界外 = 全開。
    const back = dx > 0;
    const zBack = dz > 0;
    const off = dx + nx * (dy + ny * dz);
    for (let a = 0; a < nz; a++) {
      const z = zBack ? nz - 1 - a : a;
      const zOut = z + dz < 0 || z + dz >= nz;
      for (let y = ny - 1; y >= 0; y--) {
        const out = zOut || y + dy >= ny;
        const row = nx * (y + ny * z);
        for (let e = 0; e < nx; e++) {
          const x = back ? nx - 1 - e : e;
          const i = row + x;
          const next = out || x + dx < 0 || x + dx >= nx ? 1 : t[i + off]!;
          const v = (1 - solid[i]!) * (next + (1 - next) * k);
          t[i] = v;
          sum[i] = sum[i]! + v * w;
        }
      }
    }
  }
  // 實心格不該把旁邊的取樣拉黑太多：以鄰近非實心格的加權平均代替（3 × 3 × 3，拆成三個軸各加總一次）。
  const num = sum;
  const den = t;
  for (let i = 0; i < n; i++) {
    const q = 1 - solid[i]!;
    den[i] = q <= 0.02 ? 0 : q;
    num[i] = num[i]! * den[i]!;
  }
  for (const buf of [num, den]) {
    boxSum(buf, nx, 1, ny * nz, (k) => k * nx);
    boxSum(buf, ny, nx, nx * nz, (k) => (k % nx) + Math.floor(k / nx) * nx * ny);
    boxSum(buf, nz, nx * ny, nx * ny, (k) => k);
  }
  const stride = heat.length > 0 ? 4 : 1;
  const data = new Uint8Array(n * stride);
  for (let i = 0; i < n; i++) data[i * stride] = Math.round(Math.min(1, Math.max(0, den[i]! > 0 ? num[i]! / den[i]! / total : 0)) * 255);
  if (stride === 4) writeHeat(data, { nx, ny, nz, min: [ox, oy, oz], cell: [c, cy, c] }, solid, heat);
  return { data, stride, nx, ny, nz, min: [ox, oy, oz], cell: [c, cy, c] };
}

/** 某個位置的開闊度（最近的一格；體積外 = 1）。鏡頭在室內還是室外用（M7-03）。 */
export function sampleOpenness(v: Readonly<OcclusionVolume>, p: Readonly<{ x: number; y: number; z: number }>): number {
  const x = Math.floor((p.x - v.min[0]) / v.cell[0]);
  const y = Math.floor((p.y - v.min[1]) / v.cell[1]);
  const z = Math.floor((p.z - v.min[2]) / v.cell[2]);
  if (x < 0 || y < 0 || z < 0 || x >= v.nx || y >= v.ny || z >= v.nz) return 1;
  return v.data[(x + v.nx * (y + v.ny * z)) * v.stride]! / 255;
}
