// 遺跡構件的放置規則（M7-04）：裝飾沒有碰撞，所以不能長得像碰撞、不能擋住路與抓鉤點。
// validateDecor(room) 檢查一個房間模組，回傳錯誤訊息（空陣列 = 通過）；測試與房間預覽（RoomPanel）都會跑。
// 規則編號和計畫 docs/plans/M7-04-ruins-kit.md「六、放置規則」相同：
//   1 沒有碰撞／2 凸出 ≤ 0.35 m（可跑的牆 ≤ 0.2 m）／3 門洞與重要地點淨空／4 抓鉤點 2 m 內淨空、從出生點看得到
//   5 和相鄰房間重疊的自動略過（decorClashes，由任務拼裝呼叫）／6 沒有看起來能站的平面／7 三角形總量
import * as THREE from 'three';
import { QUALITY_PRESETS } from '@/core/quality';
import { primitiveTransform, rampGeometry } from '@/world/LevelBuilder';
import { RAMP_DEFAULT_THICKNESS, type DecorItem, type LevelPrimitive, type Vec3Tuple } from '@/world/LevelData';
import { dirVector, type RoomModule } from '@/world/rooms/RoomFormat';
import { ruinBounds, ruinDef, ruinPiece, type RuinQuality } from '@/world/ruins/catalog';
import { SPRIG_SHAPES, SPRIG_STRIDE } from '@/world/ruins/mesh';
import { checkDecorKinds, decorKept, decorMatrix } from '@/world/ruins/RuinDecor';

export const DECOR_RULES = {
  /** 凸出碰撞面的上限（m）：一般牆面、可跑牆的面。 */
  protrude: 0.35,
  protrudeRun: 0.2,
  /** 懸在半空的主角構件（DecorItem.overhang）至少要離地多高才免除凸出上限（m）。 */
  overhang: 3,
  /** 貼地的東西最高多少（m）。 */
  ground: 0.15,
  /** 走道的淨高與門口、地點的淨空距離（m）。 */
  walkHeight: 2.4,
  clear: 1.5,
  /** 抓鉤點周圍（m）。 */
  grapple: 2,
  /** 能站的平面：面積（m²）、最低高度、離牆多遠、下方多近要有碰撞面（m）。 */
  standArea: 1,
  standMin: 0.3,
  standWall: 0.35,
  standGap: 0.05,
  /** 每間房的三角形上限。 */
  triangles: { high: 60_000, ultra: 180_000 },
  /** 計算誤差（m）。 */
  eps: 0.01,
};

interface Solid {
  inverse: THREE.Matrix4;
  half: THREE.Vector3;
  round: boolean;
  /** 世界範圍（先粗篩）。 */
  box: THREE.Box3;
}

const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _v = new THREE.Vector3();
const ONE = new THREE.Vector3(1, 1, 1);

/** 有碰撞的基本體（trimesh 以各自的包圍盒近似）。 */
function solidsOf(list: readonly LevelPrimitive[]): Solid[] {
  const out: Solid[] = [];
  for (const p of list) {
    if (p.flags?.noCollide || p.material === 'citySkyLid') continue;
    const half = new THREE.Vector3();
    const center = new THREE.Vector3();
    if (p.type === 'trimesh') {
      const b = new THREE.Box3().setFromArray(p.vertices as unknown as number[]);
      b.getSize(half).multiplyScalar(0.5);
      b.getCenter(center);
    } else if (p.type === 'ramp') half.set(p.size[0] / 2, (p.thickness ?? RAMP_DEFAULT_THICKNESS) / 2, rampGeometry(p).length / 2);
    else half.set(p.size[0] / 2, p.size[1] / 2, p.size[2] / 2);
    primitiveTransform(p, _p, _q);
    const m = new THREE.Matrix4().compose(_p, _q, ONE);
    if (center.lengthSq() > 0) m.multiply(new THREE.Matrix4().makeTranslation(center.x, center.y, center.z));
    out.push({ inverse: m.clone().invert(), half, round: p.type === 'cylinder', box: new THREE.Box3(half.clone().negate(), half.clone()).applyMatrix4(m) });
  }
  return out;
}

/** 點到方塊／圓柱表面的距離（在裡面 = 0）。 */
function distance(s: Solid, p: THREE.Vector3): number {
  _v.copy(p).applyMatrix4(s.inverse);
  const y = Math.max(0, Math.abs(_v.y) - s.half.y);
  if (s.round) return Math.hypot(Math.max(0, Math.hypot(_v.x, _v.z) - s.half.x), y);
  return Math.hypot(Math.max(0, Math.abs(_v.x) - s.half.x), y, Math.max(0, Math.abs(_v.z) - s.half.z));
}

/** 樹冠與花瓣的葉團：看起來就是踩不住的，不算「能站的平面」（規則 6）；凸出、淨空、抓鉤點照樣要檢查。 */
const LEAF_SLOTS: ReadonlySet<string> = new Set(['leaf', 'leafLight', 'bloom']);

/** 一件裝飾的世界座標三角形；leaves = 每個三角形是不是葉團。 */
function trianglesOf(d: DecorItem, q: RuinQuality, biome: string, leaves?: boolean[]): Float32Array {
  const piece = ruinPiece(d, q, biome);
  const m = decorMatrix(d);
  const out = new Float32Array(piece.triangles * 9);
  let k = 0;
  for (const part of piece.parts) {
    leaves?.push(...Array.from({ length: part.index.length / 3 }, () => LEAF_SLOTS.has(part.slot)));
    for (const i of part.index) {
      _v.fromArray(part.position, i * 3).applyMatrix4(m).toArray(out, k);
      k += 3;
    }
  }
  return out;
}

export interface DecorRuleOptions {
  /** 另外要淨空的地點（終端、撤離點；腳底座標）。 */
  points?: readonly { id: string; pos: Vec3Tuple }[];
}

const f = (n: number): string => n.toFixed(2);

export function validateDecor(room: RoomModule, o: DecorRuleOptions = {}): string[] {
  const items = room.decor ?? [];
  if (items.length === 0) return [];
  const R = DECOR_RULES;
  const errors: string[] = checkDecorKinds(items);
  if (errors.length > 0) return errors;
  const solids = solidsOf(room.primitives);
  const H = room.size[1];
  const quality: RuinQuality = { detail: 1, density: 1 };

  // 要淨空的方塊（規則 3）。
  const keep: { id: string; box: THREE.Box3 }[] = [];
  for (const c of room.connectors) {
    const [dx, dz] = dirVector(c.dir);
    const w = c.width / 2 - 0.06;
    const a = new THREE.Vector3(c.pos[0] - Math.abs(dz) * w, c.pos[1] + R.ground, c.pos[2] - Math.abs(dx) * w);
    const b = new THREE.Vector3(c.pos[0] + Math.abs(dz) * w - dx * (1 + R.clear), c.pos[1] + c.height - 0.06, c.pos[2] + Math.abs(dx) * w - dz * (1 + R.clear));
    keep.push({ id: `門洞「${c.id}」`, box: new THREE.Box3().setFromPoints([a, b]) });
  }
  const point = (id: string, p: Vec3Tuple): void => {
    keep.push({ id, box: new THREE.Box3(new THREE.Vector3(p[0] - R.clear, p[1] + R.ground, p[2] - R.clear), new THREE.Vector3(p[0] + R.clear, p[1] + R.walkHeight, p[2] + R.clear)) });
  };
  for (const s of room.spawnPoints) point(`出生點「${s.id}」`, s.pos);
  for (const s of room.checkpoints) point(`檢查點「${s.id}」`, s.pos);
  room.enemySpawns.forEach((s, i) => point(`敵人生成點「${s.group}」#${i}`, s.pos));
  for (const s of room.lootSpots) point(`寶物點「${s.id}」`, s.pos);
  for (const s of o.points ?? []) point(`「${s.id}」`, s.pos);

  // 抓鉤點的視線（規則 4）：出生點的眼睛 → 抓鉤點；本來就被碰撞擋住的不算。
  const rays: { id: string; from: THREE.Vector3; to: THREE.Vector3 }[] = [];
  for (const g of room.grappleAnchors) {
    for (const s of room.spawnPoints) {
      const from = new THREE.Vector3(s.pos[0], s.pos[1] + 1.65, s.pos[2]);
      const to = new THREE.Vector3(...g.pos);
      if (!solids.some((q) => segmentHits(q, from, to))) rays.push({ id: g.id, from, to });
    }
  }

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const s = new THREE.Vector3();
  const box = new THREE.Box3();
  const ray = new THREE.Ray();
  const hit = new THREE.Vector3();
  items.forEach((d, i) => {
    const def = ruinDef(d.kind);
    const where = `decor[${i}]（${def.label}）`;
    // 1：裝飾不得帶碰撞設定。
    if ('flags' in d || 'collide' in d) errors.push(`${where}：規則 1：裝飾不可以有碰撞`);
    const leaves: boolean[] = [];
    const tris = trianglesOf(d, quality, room.biome, leaves);
    box.setFromArray(tris as unknown as number[]);
    const near = solids.filter((q) => q.box.clone().expandByScalar(R.protrude + 0.1).intersectsBox(box));
    // 整件都貼在地上的（鑲嵌、碎石；高 ≤ ground）踩得過去，經過牆腳時不算牆面凸出。
    const run = box.max.y - box.min.y <= R.ground ? [] : room.wallRunSurfaces.filter((w) => box.clone().expandByScalar(0.6).intersectsBox(runBox(w, 0.6)));
    let worst = 0;
    let at = '';
    let worstRun = 0;
    let blocked = '';
    let anchor = '';
    let sight = '';
    const flat: number[] = [];
    for (let k = 0; k < tris.length; k += 9) {
      a.fromArray(tris, k);
      b.fromArray(tris, k + 3);
      c.fromArray(tris, k + 6);
      const low = Math.min(a.y, b.y, c.y);
      // 2：H 以下的每個角與重心都要貼著碰撞面。
      const free = Math.min(H, d.overhang !== undefined ? Math.max(R.overhang, d.overhang) : H);
      if (low < free - R.eps && !def.soft) {
        for (const p of [a, b, c, s.copy(a).add(b).add(c).divideScalar(3)]) {
          if (p.y >= free - R.eps) continue;
          let dist = Infinity;
          for (const q of near) dist = Math.min(dist, distance(q, p));
          if (dist > worst) {
            worst = dist;
            at = `${f(p.x)}, ${f(p.y)}, ${f(p.z)}`;
          }
          // 藏在碰撞裡面、或剛好在碰撞面上的點看不到凸出（面板後面的牆面）。
          if (dist > R.eps) for (const w of run) if (runBox(w, 0.6).containsPoint(p)) worstRun = Math.max(worstRun, runDistance(w, p));
        }
      }
      // 3、4。
      if (!blocked) for (const z of keep) if (triInBox(a, b, c, z.box)) blocked = z.id;
      if (!anchor) for (const g of room.grappleAnchors) if (pointTriangle(s.set(...g.pos), a, b, c) < R.grapple) anchor = g.id;
      if (!sight) {
        for (const r of rays) {
          const L = hit.copy(r.to).sub(r.from).length();
          ray.origin.copy(r.from);
          ray.direction.copy(r.to).sub(r.from).divideScalar(L);
          if (ray.intersectTriangle(a, b, c, false, hit) && hit.distanceTo(r.from) < L - 0.05) sight = r.id;
        }
      }
      // 6：朝上的面先收集起來。
      if (!def.soft && !leaves[k / 9]) {
        const n = b.clone().sub(a).cross(s.copy(c).sub(a));
        const area = n.length() / 2;
        const y = (a.y + b.y + c.y) / 3;
        if (area > 1e-5 && n.y / (area * 2) > 0.94 && y > R.standMin && y < H) flat.push(k);
      }
    }
    if (worst > R.protrude + R.eps) errors.push(`${where}：規則 2：在 (${at}) 離碰撞面 ${worst === Infinity ? '太遠' : `${f(worst)} m`}，上限 ${R.protrude} m`);
    if (worstRun > R.protrudeRun + R.eps) errors.push(`${where}：規則 2：可跑的牆面上凸出 ${f(worstRun)} m，上限 ${R.protrudeRun} m`);
    if (blocked) errors.push(`${where}：規則 3：擋到${blocked}`);
    if (anchor) errors.push(`${where}：規則 4：離抓鉤點「${anchor}」不到 ${R.grapple} m`);
    if (sight) errors.push(`${where}：規則 4：擋住從出生點看抓鉤點「${sight}」的視線`);
    const leaf = sprigConflict(d, room, quality, keep);
    if (leaf) errors.push(`${where}：${leaf}`);
    const stand = standable(tris, flat, near);
    if (stand) errors.push(`${where}：規則 6：(${stand}) 有看起來能站的平面，下方沒有碰撞`);
  });
  // 7：總量。
  for (const q of ['high', 'ultra'] as const) {
    const { statueDetail, decorDensity } = QUALITY_PRESETS[q];
    const rq: RuinQuality = { detail: statueDetail as RuinQuality['detail'], density: decorDensity };
    let total = 0;
    for (const d of items) if (decorKept(d, rq.density)) {
      const p = ruinPiece(d, rq, room.biome);
      total += p.triangles + p.sprigTriangles + p.waterTriangles;
    }
    if (total > R.triangles[q]) errors.push(`規則 7：${q === 'high' ? '高' : '極致'}畫質的裝飾共 ${total} 個三角形，上限 ${R.triangles[q]}`);
  }
  return errors;
}

/** 葉片（M7-12）：不在門洞與重要地點的淨空範圍內（貼地 0.15 m 以下的可以），也不靠近抓鉤點、不蓋住可跑的牆面。 */
function sprigConflict(d: DecorItem, room: RoomModule, q: RuinQuality, keep: readonly { id: string; box: THREE.Box3 }[]): string | null {
  const { sprigs } = ruinPiece(d, q, room.biome);
  if (!sprigs) return null;
  const m = decorMatrix(d);
  const box = new THREE.Box3();
  for (let i = 0; i < sprigs.length; i += SPRIG_STRIDE) {
    const shape = SPRIG_SHAPES[sprigs[i]!]!;
    const [w, h] = [sprigs[i + 9]! / 2, sprigs[i + 10]!];
    _v.set(sprigs[i + 2]!, sprigs[i + 3]!, sprigs[i + 4]!).applyMatrix4(m);
    const [x, y, z] = [_v.x, _v.y, _v.z];
    // 圖集四周是空的：以 0.8 倍的大小計算。
    const r = w * 0.8;
    if (shape === 'tuft') box.min.set(x - r, y, z - r), box.max.set(x + r, y + h * 0.9, z + r);
    else if (shape === 'strand') box.min.set(x - r, y - h * 0.9, z - r), box.max.set(x + r, y, z + r);
    else if (shape === 'pad') {
      _v.set(sprigs[i + 5]!, sprigs[i + 6]!, sprigs[i + 7]!).transformDirection(m);
      const [a, b, c] = [r * Math.sqrt(1 - Math.min(1, _v.x * _v.x)), r * Math.sqrt(1 - Math.min(1, _v.y * _v.y)), r * Math.sqrt(1 - Math.min(1, _v.z * _v.z))];
      box.min.set(x - a, y - b, z - c), box.max.set(x + a, y + b, z + c);
    } else box.min.set(x - r, y - r, z - r), box.max.set(x + r, y + r, z + r);
    for (const k of keep) if (k.box.intersectsBox(box)) return `規則 3：葉片擋到${k.id}（${f(x)}, ${f(y)}, ${f(z)}）`;
    for (const g of room.grappleAnchors) if (box.distanceToPoint(_p.set(...g.pos)) < DECOR_RULES.grapple - 0.05) return `規則 4：葉片離抓鉤點「${g.id}」不到 ${DECOR_RULES.grapple} m`;
    if (box.max.y - box.min.y > DECOR_RULES.ground) for (const s of room.wallRunSurfaces) if (runBox(s, 0.3).intersectsBox(box)) return `規則 2：葉片蓋住可跑的牆面（${f(x)}, ${f(y)}, ${f(z)}）`;
  }
  return null;
}

type RunSurface = RoomModule['wallRunSurfaces'][number];

function runBox(w: RunSurface, pad: number): THREE.Box3 {
  const g = new THREE.Box3().setFromPoints([new THREE.Vector3(...w.a), new THREE.Vector3(...w.b), new THREE.Vector3(w.b[0], w.b[1] + w.height, w.b[2])]);
  const thin = Math.abs(w.a[0] - w.b[0]) < Math.abs(w.a[2] - w.b[2]) ? 'x' : 'z';
  g.min[thin] -= pad;
  g.max[thin] += pad;
  return g;
}

/** 離可跑的牆面多遠（往房間裡或外；牆後面的看不到，呼叫端用範圍排除）。 */
function runDistance(w: RunSurface, p: THREE.Vector3): number {
  return Math.abs(w.a[0] - w.b[0]) < Math.abs(w.a[2] - w.b[2]) ? Math.abs(p.x - w.a[0]) : Math.abs(p.z - w.a[2]);
}

const _t = new THREE.Triangle();
function triInBox(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, box: THREE.Box3): boolean {
  return box.intersectsTriangle(_t.set(a, b, c));
}

const _c = new THREE.Vector3();
function pointTriangle(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): number {
  _t.set(a, b, c).closestPointToPoint(p, _c);
  return _c.distanceTo(p);
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _box = new THREE.Box3();
const _r = new THREE.Ray();
function segmentHits(s: Solid, from: THREE.Vector3, to: THREE.Vector3): boolean {
  _a.copy(from).applyMatrix4(s.inverse);
  _b.copy(to).applyMatrix4(s.inverse);
  _box.set(s.half.clone().negate(), s.half);
  const L = _b.sub(_a).length();
  _r.origin.copy(_a);
  _r.direction.copy(_b).divideScalar(L);
  const h = _r.intersectBox(_box, new THREE.Vector3());
  return h !== null && h.distanceTo(_a) < L - 1; // 抓鉤點自己的碰撞盒邊長 1 m
}

/** 相連（共用頂點、高度相近）的朝上三角形合計超過 1 m²，而且懸空：回傳位置。 */
function standable(tris: Float32Array, flat: readonly number[], solids: readonly Solid[]): string | null {
  const R = DECOR_RULES;
  const parent = flat.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  const seen = new Map<string, number>();
  flat.forEach((k, i) => {
    for (let j = 0; j < 9; j += 3) {
      const key = `${Math.round(tris[k + j]! * 50)},${Math.round(tris[k + j + 1]! * 20)},${Math.round(tris[k + j + 2]! * 50)}`;
      const o = seen.get(key);
      if (o === undefined) seen.set(key, i);
      else parent[find(i)] = find(o);
    }
  });
  const sum = new Map<number, { area: number; x: number; y: number; z: number }>();
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  flat.forEach((k, i) => {
    a.fromArray(tris, k);
    b.fromArray(tris, k + 3);
    c.fromArray(tris, k + 6);
    const area = _t.set(a, b, c).getArea();
    const mid = a.add(b).add(c).divideScalar(3);
    // 靠牆的部分（0.35 m 內）與正下方就有碰撞面的部分不算。
    let ok = false;
    for (const s of solids) {
      const under = s.box.max.y <= mid.y + R.standGap + R.eps;
      const d = distance(s, mid);
      if (under ? d <= R.standGap + R.eps : d <= R.standWall) ok = true;
    }
    if (ok) return;
    const r = find(i);
    const g = sum.get(r) ?? sum.set(r, { area: 0, x: 0, y: 0, z: 0 }).get(r)!;
    g.area += area;
    g.x += mid.x * area;
    g.y += mid.y * area;
    g.z += mid.z * area;
  });
  for (const g of sum.values()) if (g.area > R.standArea) return `${f(g.x / g.area)}, ${f(g.y / g.area)}, ${f(g.z / g.area)}`;
  return null;
}

// ── 規則 5：任務拼裝 ────────────────────────────────────

interface Bounds {
  min: Vec3Tuple;
  max: Vec3Tuple;
}

/** 裝飾的世界範圍（以目錄的範圍估計，不建網格）。 */
export function decorWorldBounds(d: DecorItem): Bounds {
  const g = ruinBounds(d);
  const b = new THREE.Box3(new THREE.Vector3(...g.min), new THREE.Vector3(...g.max)).applyMatrix4(decorMatrix(d));
  return { min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] };
}

/** 有沒有伸進別的房間。邊界內 0.45 m 不算：那是對方 1 m 厚的牆裡面，看不到（M7-09：轉角的束柱會伸進去 0.3 m）。 */
export function decorClashes(d: DecorItem, others: readonly Bounds[], slack = 0.45): boolean {
  if (others.length === 0) return false;
  const w = decorWorldBounds(d);
  return others.some((o) => [0, 1, 2].every((k) => w.min[k]! < o.max[k]! - slack && w.max[k]! > o.min[k]! + slack));
}
