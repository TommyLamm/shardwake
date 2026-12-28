// LevelBuilder：LevelData → Rapier 靜態碰撞體 ＋ Three.js 網格（同一份變換資料，包圍盒一致）。
// - box → cuboid；ramp → 旋轉過的 cuboid（坡板）；cylinder → cylinder；trimesh → trimesh（FIX_INTERNAL_EDGES）。
// - 網格先在世界座標生成（含以公尺計的格線 UV），再依材質用 mergeGeometries 合併：
//   每個材質一個 Mesh（一個 draw call），靜態幾何不更新矩陣。
// - 表面資訊（跑牆、抓鉤、材質、owner = 基本體 id）登記到 physics.surfaces。
// - 陰影旗標由 visuals.shadowFlags(id) 決定；看板優先用 visuals.labels()（一次建立、合併成一個網格，M1-09 全息看板）。
// - physics 可省略（只產生網格，例如預覽）；visuals 可省略（無頭測試用 PlainVisuals）。
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { COLLISION_PRESETS } from '@/physics/groups';
import type { Physics } from '@/physics/Physics';
import { DEFAULT_SURFACE, type SurfaceInfo } from '@/physics/SurfaceRegistry';
import { PlainVisuals, type LevelVisuals } from '@/world/Greybox';
import { addEdgeAttributes } from '@/world/SurfaceShader';
import { LEVEL_MATERIAL_TABLE, type MaterialTable } from '@/world/MaterialDefs';
import {
  CYLINDER_DEFAULT_SEGMENTS,
  RAMP_DEFAULT_THICKNESS,
  degToRad,
  validateLevelData,
  type LevelData,
  type LevelPrimitive,
} from '@/world/LevelData';

export interface BuildOptions {
  /** 物理世界；省略時不建立碰撞體。 */
  physics?: Physics | null;
  /** 外觀來源；省略時用 PlainVisuals（MeshBasicMaterial，無看板、無陰影）。 */
  visuals?: LevelVisuals;
  /** 材質表（表面類型與預設旗標）。 */
  materials?: MaterialTable;
  /** 碰撞體的 interaction groups（預設 COLLISION_PRESETS.world）。 */
  collisionGroups?: number;
  /** 不建立看板。 */
  skipLabels?: boolean;
}

export interface BuiltPrimitive {
  index: number;
  id: string;
  def: LevelPrimitive;
  /** 碰撞體（noCollide 或沒有 physics 時為 null）。 */
  collider: RAPIER.Collider | null;
  /** 網格（合併前）的世界座標包圍盒。 */
  bounds: THREE.Box3;
  surface: SurfaceInfo;
}

export interface LevelBuildStats {
  primitives: number;
  colliders: number;
  /** 關卡網格數（合併後；每個大約一個 draw call）。 */
  meshes: number;
  /** 看板數（合併成一個網格時仍算各自的數量）。 */
  labels: number;
  triangles: number;
  vertices: number;
}

export interface LevelBuild {
  readonly root: THREE.Group;
  /** 合併後的網格（每個材質一個）。 */
  readonly meshes: THREE.Mesh[];
  readonly labels: THREE.Object3D[];
  readonly primitives: BuiltPrimitive[];
  readonly colliders: RAPIER.Collider[];
  readonly stats: LevelBuildStats;
  /** 移除碰撞體與表面登記、釋放幾何與看板資源、從場景移除 root。 */
  dispose(): void;
}

// ── 變換 ───────────────────────────────────────────────

const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _q = new THREE.Quaternion();
const _qPitch = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _axisX = new THREE.Vector3(1, 0, 0);

/** 基本體的旋轉（不含 ramp 的坡度）。 */
export function primitiveBaseQuat(p: LevelPrimitive, out: THREE.Quaternion = new THREE.Quaternion()): THREE.Quaternion {
  const r = p.rot ?? [0, 0, 0];
  _euler.set(degToRad(r[0]), degToRad(r[1]), degToRad(r[2]), 'YXZ');
  return out.setFromEuler(_euler);
}

/** 坡度角（弧度）與坡板長度。 */
export function rampGeometry(p: { size: readonly [number, number, number] }): { angle: number; length: number } {
  const rise = p.size[1];
  const run = p.size[2];
  return { angle: Math.atan2(rise, run), length: Math.hypot(rise, run) };
}

/**
 * 碰撞體與網格共用的變換（中心位置與旋轉）。ramp 的中心是坡板中心（坡面中線往下半個厚度）。
 */
export function primitiveTransform(
  p: LevelPrimitive,
  outPos: THREE.Vector3 = new THREE.Vector3(),
  outQuat: THREE.Quaternion = new THREE.Quaternion(),
): { pos: THREE.Vector3; quat: THREE.Quaternion } {
  primitiveBaseQuat(p, outQuat);
  outPos.set(p.pos[0], p.pos[1], p.pos[2]);
  if (p.type === 'ramp') {
    const t = p.thickness ?? RAMP_DEFAULT_THICKNESS;
    const { angle } = rampGeometry(p);
    // 坡面中點 (0, rise/2, 0)，坡板法線 (0, cos, sin)；中心 = 中點 − 法線 × 厚度/2。
    _v.set(0, p.size[1] / 2 - (Math.cos(angle) * t) / 2, -(Math.sin(angle) * t) / 2).applyQuaternion(outQuat);
    outPos.add(_v);
    _qPitch.setFromAxisAngle(_axisX, angle);
    outQuat.multiply(_qPitch);
  }
  return { pos: outPos, quat: outQuat };
}

// ── 碰撞體 ─────────────────────────────────────────────

/** 基本體 → Rapier ColliderDesc（已設定位置與旋轉，未設定群組）。 */
export function primitiveColliderDesc(p: LevelPrimitive): RAPIER.ColliderDesc {
  let desc: RAPIER.ColliderDesc;
  switch (p.type) {
    case 'box':
      desc = RAPIER.ColliderDesc.cuboid(p.size[0] / 2, p.size[1] / 2, p.size[2] / 2);
      break;
    case 'ramp': {
      const { length } = rampGeometry(p);
      desc = RAPIER.ColliderDesc.cuboid(p.size[0] / 2, (p.thickness ?? RAMP_DEFAULT_THICKNESS) / 2, length / 2);
      break;
    }
    case 'cylinder':
      desc = RAPIER.ColliderDesc.cylinder(p.size[1] / 2, p.size[0] / 2);
      break;
    case 'trimesh': {
      const built = RAPIER.ColliderDesc.trimesh(
        new Float32Array(p.vertices),
        new Uint32Array(p.indices),
        RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
      );
      if (!built) throw new Error(`trimesh 建立失敗：${p.id ?? '(未命名)'}`);
      desc = built;
      break;
    }
  }
  const { pos, quat } = primitiveTransform(p, _v2, _q2);
  desc.setTranslation(pos.x, pos.y, pos.z);
  desc.setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w });
  return desc;
}
const _v2 = new THREE.Vector3();
const _q2 = new THREE.Quaternion();

// ── 網格 ───────────────────────────────────────────────

/**
 * 基本體在自己座標系（primitiveTransform 的中心）中的幾何（含法線，UV 之後重算）。
 * M4-01：另帶 swBox／swHalf 頂點屬性（表面著色器的邊緣磨損與牆腳髒污；trimesh 沒有邊緣資訊，全部 0）。
 */
export function primitiveLocalGeometry(p: LevelPrimitive, bevel = false): THREE.BufferGeometry {
  const box = (w: number, h: number, d: number): THREE.BufferGeometry => {
    const c = bevel ? bevelSize(w, h, d) : 0;
    return addEdgeAttributes(c > 0 ? bevelBoxGeometry(w, h, d, c) : new THREE.BoxGeometry(w, h, d), { type: 'box', half: [w / 2, h / 2, d / 2] });
  };
  switch (p.type) {
    case 'box':
      return box(p.size[0], p.size[1], p.size[2]);
    case 'ramp':
      return box(p.size[0], p.thickness ?? RAMP_DEFAULT_THICKNESS, rampGeometry(p).length);
    case 'cylinder': {
      const r = p.size[0] / 2;
      const g = new THREE.CylinderGeometry(r, r, p.size[1], p.segments ?? CYLINDER_DEFAULT_SEGMENTS, 1);
      return addEdgeAttributes(g, { type: 'cylinder', halfHeight: p.size[1] / 2, radiusTop: r, radiusBottom: r });
    }
    case 'trimesh':
      return addEdgeAttributes(flatTrimeshGeometry(p.vertices, p.indices, p.uvs, p.normals), { type: 'none' });
  }
}

/** 倒角大小（m）：依最短邊，2–7 cm；薄片（< 12 cm）不倒角。 */
export function bevelSize(w: number, h: number, d: number): number {
  const m = Math.min(w, h, d);
  return m < 0.12 ? 0 : Math.min(0.07, Math.max(0.02, m * 0.1));
}

/**
 * 倒角盒（M6-03）：外框尺寸和 BoxGeometry 相同（碰撞體不變），十二條邊換成斜面。斜面兩側沿用相鄰面的法線，
 * 光線下看起來是圓邊、會帶出一條高光，不再是銳利的方塊。userData.projNormals = 每個頂點投影 UV 用的面法線。
 */
export function bevelBoxGeometry(w: number, h: number, d: number, c: number): THREE.BufferGeometry {
  const H = [w / 2, h / 2, d / 2] as const;
  const pos: number[] = [];
  const nrm: number[] = [];
  const proj: number[] = [];
  const index: number[] = [];
  type V = [number, number, number];
  const axis = (a: number, s: number): V => [a === 0 ? s : 0, a === 1 ? s : 0, a === 2 ? s : 0];
  // face a、符號 s 的面上，另外兩軸各在 ±(half − c) 的角。
  const corner = (a: number, s: V): V => [s[0] * (H[0] - (a === 0 ? 0 : c)), s[1] * (H[1] - (a === 1 ? 0 : c)), s[2] * (H[2] - (a === 2 ? 0 : c))];
  const poly = (pts: V[], ns: V[], pn: V): void => {
    const base = pos.length / 3;
    // 繞序：讓幾何法線與第一個頂點的法線同向。
    const [p0, p1, p2] = [pts[0]!, pts[1]!, pts[2]!];
    const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]] as const;
    const e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]] as const;
    const g = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]] as const;
    const n = ns.reduce<V>((a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], [0, 0, 0]);
    const flip = g[0] * n[0] + g[1] * n[1] + g[2] * n[2] < 0;
    pts.forEach((p, i) => {
      pos.push(...p);
      nrm.push(...ns[i]!);
      proj.push(...pn);
    });
    for (let i = 1; i + 1 < pts.length; i++) index.push(base, base + (flip ? i + 1 : i), base + (flip ? i : i + 1));
  };
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3;
    const e = (a + 2) % 3;
    for (const s of [-1, 1]) {
      const n = axis(a, s);
      const pts = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([sb, se]) => {
        const v: V = [0, 0, 0];
        v[a] = s;
        v[b] = sb;
        v[e] = se;
        return corner(a, v);
      });
      poly(pts, [n, n, n, n], n);
      // 這個面和 b 面之間的斜邊（每條邊只做一次）。
      for (const sb of [-1, 1]) {
        const nb = axis(b, sb);
        const v0: V = [0, 0, 0];
        v0[a] = s;
        v0[b] = sb;
        v0[e] = -1;
        const v1: V = [...v0];
        v1[e] = 1;
        // UV 投影取較大的一面，貼圖才會接著相鄰的面走。
        poly([corner(a, v0), corner(a, v1), corner(b, v1), corner(b, v0)], [n, n, nb, nb], H[a]! < H[b]! ? n : nb);
      }
    }
  }
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const v: V = [sx, sy, sz];
        poly([corner(0, v), corner(1, v), corner(2, v)], [axis(0, sx), axis(1, sy), axis(2, sz)], axis(1, sy));
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  geo.setIndex(index);
  geo.userData.projNormals = proj;
  return geo;
}

/**
 * 由頂點／索引建立平面著色（每個三角形獨立頂點）的帶索引幾何。uvs（選填，以公尺計、依頂點索引）存在時保留在 uv 屬性，
 * 並標記 userData.metricUvs（toWorldWithGridUVs 改用它，例如半管的弧長 UV）。
 */
export function flatTrimeshGeometry(vertices: readonly number[], indices: readonly number[], uvs?: readonly number[], normals?: readonly number[]): THREE.BufferGeometry {
  const pos = new Float32Array(indices.length * 3);
  const uv = new Float32Array(indices.length * 2);
  for (let i = 0; i < indices.length; i++) {
    const v = indices[i]! * 3;
    pos[i * 3] = vertices[v]!;
    pos[i * 3 + 1] = vertices[v + 1]!;
    pos[i * 3 + 2] = vertices[v + 2]!;
    if (uvs) {
      uv[i * 2] = uvs[indices[i]! * 2]!;
      uv[i * 2 + 1] = uvs[indices[i]! * 2 + 1]!;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (uvs) geo.userData.metricUvs = true;
  const index = new Uint32Array(indices.length);
  for (let i = 0; i < index.length; i++) index[i] = i;
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  if (normals) {
    const nrm = new Float32Array(indices.length * 3);
    for (let i = 0; i < indices.length; i++) for (let k = 0; k < 3; k++) nrm[i * 3 + k] = normals[indices[i]! * 3 + k]!;
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  } else geo.computeVertexNormals();
  return geo;
}

const _n = new THREE.Vector3();
const _p = new THREE.Vector3();
const _t1 = new THREE.Vector3();
const _t2 = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _one = new THREE.Vector3(1, 1, 1);

/**
 * 把 local 幾何變換到世界座標，並以「公尺 / tileMeters」重算 UV：
 * 依 local 法線的主軸挑兩條 local 切線，轉到世界後與世界座標內積；
 * 沒有旋轉的面會和世界格線對齊（相鄰地板的線接得起來），斜坡沿坡面量測、不拉伸。
 * M4-01：側面的 u 方向朝「面向該面時的右手邊」（標誌字樣不會左右相反）；圓柱側面改用弧長（不再因投影壓縮），
 * 端面照舊；帶公尺 UV 的 trimesh（userData.metricUvs，例如半管的弧長）直接用它。
 */
export function toWorldWithGridUVs(
  geo: THREE.BufferGeometry,
  pos: THREE.Vector3,
  quat: THREE.Quaternion,
  tileMeters: number,
  shape?: { type: 'cylinder'; radius: number },
): THREE.BufferGeometry {
  const position = geo.getAttribute('position');
  const normal = geo.getAttribute('normal');
  let uv = geo.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (!uv) {
    uv = new THREE.BufferAttribute(new Float32Array(position.count * 2), 2);
    geo.setAttribute('uv', uv);
  }
  const inv = 1 / tileMeters;
  const metric = geo.userData.metricUvs === true;
  const circumference = shape ? 2 * Math.PI * shape.radius : 0;
  const proj = geo.userData.projNormals as readonly number[] | undefined;
  for (let i = 0; i < position.count; i++) {
    if (metric) {
      uv.setXY(i, uv.getX(i) * inv, uv.getY(i) * inv);
      continue;
    }
    if (proj) _n.set(proj[i * 3]!, proj[i * 3 + 1]!, proj[i * 3 + 2]!);
    else _n.set(normal.getX(i), normal.getY(i), normal.getZ(i));
    const ax = Math.abs(_n.x);
    const ay = Math.abs(_n.y);
    const az = Math.abs(_n.z);
    _p.set(position.getX(i), position.getY(i), position.getZ(i)).applyQuaternion(quat).add(pos);
    if (shape && ay < 0.5) {
      // 圓柱側面：u = 弧長（CylinderGeometry 原本的 u 是 0–1 的圓周比例），v = 沿軸的世界距離。
      _t2.set(0, 1, 0).applyQuaternion(quat);
      uv.setXY(i, uv.getX(i) * circumference * inv, _p.dot(_t2) * inv);
      continue;
    }
    if (ay >= ax && ay >= az) {
      _t1.set(1, 0, 0);
      _t2.set(0, 0, 1);
    } else if (ax >= az) {
      _t1.set(0, 0, _n.x > 0 ? -1 : 1);
      _t2.set(0, 1, 0);
    } else {
      _t1.set(_n.z > 0 ? 1 : -1, 0, 0);
      _t2.set(0, 1, 0);
    }
    _t1.applyQuaternion(quat);
    _t2.applyQuaternion(quat);
    uv.setXY(i, _p.dot(_t1) * inv, _p.dot(_t2) * inv);
  }
  uv.needsUpdate = true;
  geo.applyMatrix4(_m.compose(pos, quat, _one));
  geo.clearGroups();
  return geo;
}

/** 基本體 → 世界座標幾何（含格線 UV）。 */
export function primitiveWorldGeometry(p: LevelPrimitive, tileMeters: number, bevel = false): THREE.BufferGeometry {
  const { pos, quat } = primitiveTransform(p, _v3, _q3);
  const geo = primitiveLocalGeometry(p, bevel);
  return toWorldWithGridUVs(geo, pos, quat, tileMeters, p.type === 'cylinder' ? { type: 'cylinder', radius: p.size[0] / 2 } : undefined);
}
const _v3 = new THREE.Vector3();
const _q3 = new THREE.Quaternion();

// ── 建構 ───────────────────────────────────────────────

/** 基本體的表面資訊（材質預設 → flags 覆寫）。 */
export function resolveSurface(p: LevelPrimitive, id: string, materials: MaterialTable): SurfaceInfo {
  const def = materials[p.material];
  const f = p.flags ?? {};
  return {
    wallRunnable: f.wallRunnable ?? def?.wallRunnable ?? DEFAULT_SURFACE.wallRunnable,
    grappleable: f.grappleable ?? def?.grappleable ?? DEFAULT_SURFACE.grappleable,
    surface: f.surface ?? def?.surface ?? DEFAULT_SURFACE.surface,
    owner: id,
    material: p.material,
  };
}

/** 建構關卡。資料不合法時丟出例外（列出所有錯誤）。 */
export function buildLevel(data: LevelData, options: BuildOptions = {}): LevelBuild {
  const materials = options.materials ?? LEVEL_MATERIAL_TABLE;
  const errors = validateLevelData(data, Object.keys(materials));
  if (errors.length > 0) throw new Error(`關卡「${data.id}」資料不合法：\n${errors.join('\n')}`);

  const physics = options.physics ?? null;
  const ownVisuals = options.visuals ? null : new PlainVisuals(materials);
  const visuals: LevelVisuals = options.visuals ?? ownVisuals!;
  const groups = options.collisionGroups ?? COLLISION_PRESETS.world;
  const generation = physics?.generation ?? 0;

  const root = new THREE.Group();
  root.name = `level:${data.id}`;
  const primitives: BuiltPrimitive[] = [];
  const colliders: RAPIER.Collider[] = [];
  const byMaterial = new Map<string, THREE.BufferGeometry[]>();

  data.primitives.forEach((p, index) => {
    const id = p.id ?? `${data.id}#${index}`;
    const surface = resolveSurface(p, id, materials);
    let collider: RAPIER.Collider | null = null;
    if (physics && !p.flags?.noCollide) {
      const desc = primitiveColliderDesc(p).setCollisionGroups(groups);
      collider = physics.createStaticCollider(desc, surface);
      colliders.push(collider);
    }
    const geo = primitiveWorldGeometry(p, visuals.uvTileMeters, visuals.bevel?.(p.material) ?? false);
    geo.computeBoundingBox();
    const bounds = geo.boundingBox!.clone();
    if (p.flags?.noRender) geo.dispose();
    else {
      let list = byMaterial.get(p.material);
      if (!list) byMaterial.set(p.material, (list = []));
      list.push(geo);
    }
    primitives.push({ index, id, def: p, collider, bounds, surface });
  });

  const meshes: THREE.Mesh[] = [];
  let triangles = 0;
  let vertices = 0;
  for (const [materialId, list] of byMaterial) {
    const merged = list.length === 1 ? list[0]! : mergeGeometries(list, false);
    if (!merged) throw new Error(`合併材質「${materialId}」的幾何失敗`);
    if (list.length > 1) for (const g of list) g.dispose();
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, visuals.material(materialId, data.id));
    mesh.name = `level:${data.id}:${materialId}`;
    mesh.renderOrder = visuals.drawOrder?.(materialId) ?? 0;
    const shadow = visuals.shadowFlags?.(materialId);
    mesh.castShadow = shadow?.cast ?? false;
    mesh.receiveShadow = shadow?.receive ?? false;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    root.add(mesh);
    meshes.push(mesh);
    vertices += merged.getAttribute('position').count;
    triangles += (merged.index ? merged.index.count : merged.getAttribute('position').count) / 3;
  }

  const labels: THREE.Object3D[] = [];
  let labelCount = 0;
  const addLabel = (obj: THREE.Object3D, count: number): void => {
    obj.updateMatrix();
    obj.matrixAutoUpdate = false;
    root.add(obj);
    labels.push(obj);
    labelCount += count;
  };
  if (!options.skipLabels && data.labels.length > 0) {
    if (visuals.labels) {
      const obj = visuals.labels(data.labels);
      if (obj) addLabel(obj, typeof obj.userData.labelCount === 'number' ? obj.userData.labelCount : data.labels.length);
    } else if (visuals.label) {
      for (const l of data.labels) {
        const obj = visuals.label(l);
        if (obj) addLabel(obj, 1);
      }
    }
  }
  root.updateMatrixWorld(true);
  if (physics) physics.syncQueries();

  let disposed = false;
  return {
    root,
    meshes,
    labels,
    primitives,
    colliders,
    stats: {
      primitives: primitives.length,
      colliders: colliders.length,
      meshes: meshes.length,
      labels: labelCount,
      triangles,
      vertices,
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (physics && !physics.isDisposed) for (const c of colliders) physics.removeCollider(c, generation);
      for (const m of meshes) m.geometry.dispose();
      for (const obj of labels) {
        if (typeof obj.userData.dispose === 'function') {
          (obj.userData.dispose as () => void)();
          continue;
        }
        obj.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh && !(o as THREE.Sprite).isSprite) return;
          if (!o.userData.sharedGeometry) mesh.geometry?.dispose();
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const mat of mats) {
            (mat as THREE.MeshBasicMaterial).map?.dispose();
            mat.dispose();
          }
        });
      }
      root.removeFromParent();
      ownVisuals?.dispose();
    },
  };
}
