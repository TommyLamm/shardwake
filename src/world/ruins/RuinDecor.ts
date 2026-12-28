// 遺跡構件的繪製（M7-04）：把關卡的 decor 收集成批次。
// - 每 64 m 一個區塊，各自做視錐剔除；同一區塊裡同一種、同參數、同種子出現 3 次以上（中低畫質 6 次）用 InstancedMesh，其餘依材質合併成一個網格。
// - 材質由關卡的材質庫提供（owner = 關卡 id，卸載時一起釋放），幾何由這裡釋放。
// - 畫質：decorDensity（小飾件放幾成、散布物的數量）、statueDetail（巨像與構件的細節級別）。改變時整批重建（不在遊玩中切換）。
// - 沒有碰撞、不進導航；資料與 primitives 分開。
import * as THREE from 'three';
import { hashSeed } from '@/core/Rng';
import type { QualityPreset } from '@/core/quality';
import type { LevelVisuals } from '@/world/Greybox';
import { degToRad, type DecorItem, type LevelData, type LightGap, type Vec3Tuple } from '@/world/LevelData';
import type { LevelMaterialId } from '@/world/MaterialDefs';
import { ruinDef, ruinGaps, ruinPiece, type RuinQuality } from '@/world/ruins/catalog';
import { foliageMeshes } from '@/world/Foliage';
import { SPRIG_STRIDE, type BakedPart, type Box, type RuinSlot } from '@/world/ruins/mesh';
import { ARMILLARY_RINGS } from '@/world/ruins/sanctum';
import { ruinTheme } from '@/world/ruins/themes';

export const RUIN_DECOR_CONFIG = {
  /** 區塊邊長（m）。 */
  chunk: 64,
  /** 同一件出現幾次以上改用實例化。 */
  instanceMin: 3,
  /** 比關卡的方塊（0）早畫。 */
  renderOrder: -1,
  /** 風箱：一次呼吸幾秒、收起來時剩幾成（M7-11）。 */
  bellows: { period: 6.5, rest: 0.35 },
};

/** 目前的畫質（main.ts 在套用畫質時設定；測試與工具可直接改）。 */
export const RUIN_QUALITY: RuinQuality = { detail: 1, density: 1 };

/** 套用畫質；回傳有沒有改變（要重建目前關卡的構件）。 */
export function setRuinQuality(q: Pick<QualityPreset, 'decorDensity' | 'statueDetail'>): boolean {
  const detail = Math.min(2, Math.max(0, Math.round(q.statueDetail))) as RuinQuality['detail'];
  const density = Math.max(0, q.decorDensity);
  if (detail === RUIN_QUALITY.detail && density === RUIN_QUALITY.density) return false;
  RUIN_QUALITY.detail = detail;
  RUIN_QUALITY.density = density;
  return true;
}

const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _v = new THREE.Vector3();

export function decorMatrix(d: Pick<DecorItem, 'pos' | 'rot' | 'scale'>, out = new THREE.Matrix4()): THREE.Matrix4 {
  const r = d.rot ?? [0, 0, 0];
  _q.setFromEuler(_e.set(degToRad(r[0]), degToRad(r[1]), degToRad(r[2]), 'YXZ'));
  return out.compose(_p.set(...d.pos), _q, _s.setScalar(d.scale ?? 1));
}

/** 這個密度下要不要放（小飾件依位置決定順位，畫質越低放越少；同一間房每次相同）。 */
export function decorKept(d: DecorItem, density: number): boolean {
  if (!d.minor || density >= 1) return true;
  const rank = (hashSeed(`${d.kind}:${d.pos.map((v) => v.toFixed(2)).join(',')}`) % 1000) / 1000;
  return rank < density;
}

/** 構件的透光開口（世界座標；M7-03 的光束面片）。 */
export function decorGaps(items: readonly DecorItem[] | undefined): LightGap[] {
  const out: LightGap[] = [];
  for (const d of items ?? []) {
    for (const g of ruinGaps(d)) {
      const m = decorMatrix(d);
      _v.set(...g.pos).applyMatrix4(m);
      const s = d.scale ?? 1;
      out.push({
        ...g,
        pos: [_v.x, _v.y, _v.z] as Vec3Tuple,
        size: [g.size[0] * s, g.size[1] * s],
        yaw: (g.yaw ?? 0) + (d.rot?.[1] ?? 0),
        length: d.beam?.length ?? (g.length ?? 12) * s,
        strength: (g.strength ?? 1) * (d.beam?.strength ?? 1),
      });
    }
  }
  return out;
}

/** 大型構件的近似方塊（世界座標；環境光遮蔽用）。 */
export interface DecorSolid {
  box: Box;
  matrix: THREE.Matrix4;
}

export function decorSolids(data: Pick<LevelData, 'decor' | 'biome'>, quality: RuinQuality = RUIN_QUALITY): DecorSolid[] {
  const out: DecorSolid[] = [];
  for (const d of data.decor ?? []) {
    if (d.minor || d.far) continue;
    const { solids } = ruinPiece(d, quality, data.biome);
    if (solids.length === 0) continue;
    const matrix = decorMatrix(d);
    for (const box of solids) out.push({ box, matrix });
  }
  return out;
}

/** 構件裡發光的部分（molten 槽）的外框（世界座標；熱光用）。 */
export interface DecorGlow {
  min: [number, number, number];
  max: [number, number, number];
}

export function decorGlows(data: Pick<LevelData, 'decor' | 'biome'>, quality: RuinQuality = RUIN_QUALITY, slots: readonly RuinSlot[] = ['molten']): DecorGlow[] {
  const out: DecorGlow[] = [];
  const m = new THREE.Matrix4();
  for (const d of data.decor ?? []) {
    if (d.far) continue;
    const parts = ruinPiece(d, quality, data.biome).parts.filter((p) => slots.includes(p.slot) && p.position.length > 0);
    if (parts.length === 0) continue;
    decorMatrix(d, m);
    // 依三角形所在的 6 m 格子分開：一件構件可能在好幾個地方發光（四面的爐門、整條熔流）。
    const cells = new Map<string, DecorGlow>();
    for (const part of parts) for (let t = 0; t < part.index.length; t += 3) {
      let key = '';
      for (let k = 0; k < 3; k++) {
        const i = part.index[t + k]! * 3;
        _v.set(part.position[i]!, part.position[i + 1]!, part.position[i + 2]!).applyMatrix4(m);
        if (k === 0) key = `${Math.floor(_v.x / 6)},${Math.floor(_v.y / 6)},${Math.floor(_v.z / 6)}`;
        const g = cells.get(key) ?? { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
        if (g.min[0] === Infinity) cells.set(key, g);
        const p = [_v.x, _v.y, _v.z];
        for (let a = 0; a < 3; a++) {
          g.min[a as 0 | 1 | 2] = Math.min(g.min[a as 0 | 1 | 2], p[a]!);
          g.max[a as 0 | 1 | 2] = Math.max(g.max[a as 0 | 1 | 2], p[a]!);
        }
      }
    }
    out.push(...cells.values());
  }
  return out;
}

export interface RuinDecorStats {
  items: number;
  triangles: number;
  /** 畫出來的網格數（實例化的算一個）。 */
  meshes: number;
  instanced: number;
  chunks: number;
  /** 葉片數與它們的三角形（M7-12；已含在 triangles）。 */
  sprigs: number;
  sprigTriangles: number;
  ms: number;
}

interface Batch {
  matrix: THREE.Matrix4;
  part: BakedPart;
  /** 每垂 1 m 的擺幅（RuinDef.sway）。 */
  sway: number;
}

export class RuinDecor {
  readonly root = new THREE.Group();
  stats: RuinDecorStats = { items: 0, triangles: 0, meshes: 0, instanced: 0, chunks: 0, sprigs: 0, sprigTriangles: 0, ms: 0 };
  private readonly geometries: THREE.BufferGeometry[] = [];
  /** 會轉的環（渾天儀的內環；M7-09）。 */
  /** 有整片蓋牆裝飾的批次。 */
  private readonly covers = new Set<string>();
  private readonly spins: { group: THREE.Group; rate: number }[] = [];
  /** 會開合的風箱：外板、皮褶與張開的最大角度（M7-11）。 */
  private readonly bellows: { board: THREE.Object3D; fold: THREE.Object3D; open: number; length: number }[] = [];
  private time = 0;

  constructor(
    private readonly data: Pick<LevelData, 'id' | 'biome' | 'decor' | 'vista'>,
    private readonly visuals: LevelVisuals,
  ) {
    this.root.name = `level:${data.id}:decor`;
    this.rebuild();
  }

  /** 依目前的畫質重新建立。 */
  rebuild(): void {
    const t0 = performance.now();
    this.clear();
    this.covers.clear();
    const { chunk, instanceMin } = RUIN_DECOR_CONFIG;
    const chunks = new Map<string, DecorItem[]>();
    const stats: RuinDecorStats = { items: 0, triangles: 0, meshes: 0, instanced: 0, chunks: 0, sprigs: 0, sprigTriangles: 0, ms: 0 };
    for (const item of this.data.decor ?? []) {
      if (!decorKept(item, RUIN_QUALITY.density)) continue;
      const d = item.lite && RUIN_QUALITY.density < 1 ? { ...item, params: { ...item.params, ...item.lite } } : item;
      // 遠景的主角由 world/vista 畫（M7-08）；這裡只留標記。
      if (d.far && this.data.vista) continue;
      // 任務裡一間房一批（視錐剔除剛好以房間為單位）；其他以原點為中心的區塊——單獨一間房不會被切成四塊。
      const key = d.far ? 'far' : d.room !== undefined ? `room${d.room}` : `${Math.round(d.pos[0] / chunk)},${Math.round(d.pos[2] / chunk)}`;
      (chunks.get(key) ?? chunks.set(key, []).get(key)!).push(d);
      if (d.cover) this.covers.add(key);
      stats.items++;
    }
    stats.chunks = chunks.size;
    for (const [name, items] of chunks) {
      const byPiece = new Map<string, DecorItem[]>();
      for (const d of items) {
        const { key } = ruinPiece(d, RUIN_QUALITY, this.data.biome);
        (byPiece.get(key) ?? byPiece.set(key, []).get(key)!).push(d);
      }
      const merge = new Map<string, Batch[]>();
      const leaves = new Map<LevelMaterialId, { sprigs: Float32Array; matrix: THREE.Matrix4 }[]>();
      for (const list of byPiece.values()) {
        const first = list[0]!;
        const piece = ruinPiece(first, RUIN_QUALITY, this.data.biome);
        const theme = ruinTheme(first.theme ?? this.data.biome);
        const merged: Partial<Record<RuinSlot, RuinSlot>> = RUIN_QUALITY.detail === 0 ? { ...MERGE_LOW, ...theme.merge?.low } : RUIN_QUALITY.density < 1 ? { ...MERGE_MEDIUM, ...theme.merge?.medium } : {};
        const slots = first.far && theme.far ? { ...theme.slots, ...theme.far } : theme.slots;
        const sway = first.far ? 0 : (ruinDef(first.kind).sway ?? 0);
        stats.triangles += (piece.triangles + piece.sprigTriangles + piece.waterTriangles) * list.length;
        if (piece.sprigs && theme.foliage) {
          const all = leaves.get(theme.foliage) ?? leaves.set(theme.foliage, []).get(theme.foliage)!;
          for (const d of list) all.push({ sprigs: piece.sprigs, matrix: decorMatrix(d) });
          stats.sprigs += (piece.sprigs.length / SPRIG_STRIDE) * list.length;
          stats.sprigTriangles += piece.sprigTriangles * list.length;
        }
        if (piece.water && theme.falls) {
          const all = leaves.get(theme.falls) ?? leaves.set(theme.falls, []).get(theme.falls)!;
          for (const d of list) all.push({ sprigs: piece.water, matrix: decorMatrix(d) });
        }
        for (const part of piece.parts) {
          const id = slots[merged[part.slot] ?? part.slot];
          // 發光的燈不受光、面數少，一律合併（不必多一個實例化的著色器程式）。
          if (list.length >= instanceMin && (RUIN_QUALITY.density >= 1 || list.length >= 2 * instanceMin) && part.slot !== 'lamp' && !theme.merged) {
            const mesh = new THREE.InstancedMesh(this.geometry([{ part, matrix: IDENTITY, sway }]), this.visuals.material(id, this.data.id), list.length);
            list.forEach((d, i) => mesh.setMatrixAt(i, decorMatrix(d)));
            mesh.instanceMatrix.needsUpdate = true;
            mesh.computeBoundingSphere();
            this.add(mesh, id, name);
            stats.instanced++;
          } else {
            const batch = merge.get(id) ?? merge.set(id, []).get(id)!;
            for (const d of list) batch.push({ part, matrix: decorMatrix(d), sway });
          }
        }
      }
      for (const [id, list] of leaves) for (const mesh of foliageMeshes(list, this.visuals.material(id, this.data.id))) {
        this.geometries.push(mesh.geometry);
        this.add(mesh, id, name);
        // 葉片最後畫：前面的石頭與樹幹先寫好深度，丟像素的面少算一點。
        mesh.renderOrder = 0;
        stats.instanced++;
      }
      for (const [id, batch] of merge) this.add(new THREE.Mesh(this.geometry(batch), this.visuals.material(id, this.data.id)), id, name);
    }
    this.addSpins(stats);
    this.addBellows(stats);
    stats.meshes = this.root.children.length;
    stats.ms = +(performance.now() - t0).toFixed(1);
    this.stats = stats;
    this.root.updateMatrixWorld(true);
  }

  /** 渾天儀：三圈內環各自一個群組，animate() 轉動；不投影（影子快取不必為它更新）。 */
  private addSpins(stats: RuinDecorStats): void {
    for (const d of this.data.decor ?? []) {
      if (d.kind !== 'armillary' || !decorKept(d, RUIN_QUALITY.density)) continue;
      const R = Number(d.params?.radius ?? 4) * (d.scale ?? 1);
      const theme = ruinTheme(d.theme ?? this.data.biome);
      for (const r of ARMILLARY_RINGS) {
        const group = new THREE.Group();
        group.position.set(...d.pos);
        group.rotation.set(THREE.MathUtils.degToRad(r.tilt), THREE.MathUtils.degToRad(r.yaw), 0, 'YXZ');
        const piece = ruinPiece({ kind: 'spinRing', params: { radius: R * r.r, width: R * r.w } }, RUIN_QUALITY, this.data.biome);
        stats.triangles += piece.triangles;
        const batch = (part: (typeof piece.parts)[number]): Batch => ({ part, matrix: IDENTITY, sway: 0 });
        // 低畫質的合併場景（錨點站）：一圈只畫一次，全部用黃銅。
        const single = theme.merged && RUIN_QUALITY.detail === 0;
        for (const parts of single ? [piece.parts] : piece.parts.map((x) => [x])) {
          const id = theme.slots[single ? 'brass' : parts[0]!.slot];
          const mesh = new THREE.Mesh(this.geometry(parts.map(batch)), this.visuals.material(id, this.data.id));
          mesh.name = `level:${this.data.id}:decor:${id}:spin`;
          mesh.receiveShadow = this.visuals.shadowFlags?.(id).receive ?? false;
          group.add(mesh);
        }
        this.root.add(group);
        this.spins.push({ group, rate: (r.rpm * Math.PI * 2) / 60 });
      }
    }
  }

  /** 一件會動的構件：每個材質槽一個網格，放在自己的群組裡；不投影。 */
  private moving(d: DecorItem, parent: THREE.Group, stats: RuinDecorStats): THREE.Group {
    const group = new THREE.Group();
    const theme = ruinTheme(this.data.biome);
    const piece = ruinPiece(d, RUIN_QUALITY, this.data.biome);
    stats.triangles += piece.triangles;
    for (const part of piece.parts) {
      const id = theme.slots[part.slot];
      const mesh = new THREE.Mesh(this.geometry([{ part, matrix: IDENTITY, sway: 0 }]), this.visuals.material(id, this.data.id));
      mesh.name = `level:${this.data.id}:decor:${id}:move`;
      mesh.receiveShadow = this.visuals.shadowFlags?.(id).receive ?? false;
      group.add(mesh);
    }
    parent.add(group);
    return group;
  }

  /** 巨型風箱（M7-11）：外板以噴嘴那一端為軸開合，皮褶跟著伸縮。 */
  private addBellows(stats: RuinDecorStats): void {
    for (const d of this.data.decor ?? []) {
      if (d.kind !== 'bellows') continue;
      const length = Number(d.params?.length ?? 9);
      const width = Number(d.params?.width ?? 7);
      const group = new THREE.Group();
      decorMatrix(d, group.matrix).decompose(group.position, group.quaternion, group.scale);
      const pivot = new THREE.Group();
      pivot.position.set(0, -length, 0.6);
      group.add(pivot);
      const fold = this.moving({ kind: 'bellowsFold', pos: [0, 0, 0], params: { length, width } }, pivot, stats);
      const board = this.moving({ kind: 'bellowsBoard', pos: [0, 0, 0], params: { length, width } }, pivot, stats);
      this.root.add(group);
      this.bellows.push({ board, fold, open: THREE.MathUtils.degToRad(Number(d.params?.open ?? 24)), length });
    }
    this.pump();
  }

  /** 風箱現在的開合：慢慢吸氣、比較快地壓下去。 */
  private pump(): void {
    const { period, rest } = RUIN_DECOR_CONFIG.bellows;
    const t = (this.time / period) % 1;
    const k = t < 0.62 ? 0.5 - 0.5 * Math.cos((t / 0.62) * Math.PI) : 0.5 + 0.5 * Math.cos(((t - 0.62) / 0.38) * Math.PI);
    for (const b of this.bellows) {
      const a = b.open * (rest + (1 - rest) * k);
      b.board.rotation.x = a;
      b.fold.scale.z = Math.max(0.05, b.length * Math.tan(a));
      b.board.updateMatrixWorld(true);
      b.fold.updateMatrixWorld(true);
    }
  }

  /** 每畫面轉動一次（繞各自傾斜的軸）；沒有會動的東西時什麼都不做。 */
  animate(dt: number): void {
    if (this.bellows.length > 0) {
      this.time += dt;
      this.pump();
    }
    for (const { group, rate } of this.spins) {
      group.rotateX(rate * dt);
      group.updateMatrixWorld(true);
    }
  }

  /** 遠景不投影不收影；低畫質的構件不投影（有碰撞的方塊照常投影），省下一次送全部石材。 */
  private add(mesh: THREE.Mesh, id: string, chunk: string): void {
    mesh.name = `level:${this.data.id}:decor:${id}:${chunk}`;
    const shadow = this.visuals.shadowFlags?.(id);
    mesh.castShadow = chunk !== 'far' && !THIN.has(id) && RUIN_QUALITY.detail > 0 && (RUIN_QUALITY.density >= 1 || CASTERS.test(id)) && (shadow?.cast ?? false);
    mesh.receiveShadow = chunk !== 'far' && (shadow?.receive ?? false);
    // 先讓前景構件寫深度，牆面被遮住的像素就能略過光照。低畫質已合併材質，
    // 同一批構件維持原有的相對次序。中畫質以上及整片覆牆的場地仍讓浮雕先於石材。
    if (RUIN_QUALITY.detail > 0 || this.covers.has(chunk)) {
      mesh.renderOrder = RUIN_DECOR_CONFIG.renderOrder - (/^ruin(Stone|Core)/.test(id) ? 0 : 1);
    } else if (chunk !== 'far' && !Array.isArray(mesh.material) && !mesh.material.transparent && mesh.material.depthWrite) {
      mesh.renderOrder = RUIN_DECOR_CONFIG.renderOrder;
    }
    mesh.matrixAutoUpdate = false;
    this.root.add(mesh);
  }

  private geometry(batch: readonly Batch[]): THREE.BufferGeometry {
    const geo = bakeGeometry(batch, this.visuals.uvTileMeters);
    this.geometries.push(geo);
    return geo;
  }

  private clear(): void {
    for (const c of this.root.children) if ((c as THREE.InstancedMesh).isInstancedMesh) (c as THREE.InstancedMesh).dispose();
    this.root.clear();
    this.spins.length = 0;
    this.bellows.length = 0;
    for (const g of this.geometries) g.dispose();
    this.geometries.length = 0;
  }

  dispose(): void {
    this.clear();
    this.root.removeFromParent();
  }
}

/** 合併一批（位置換成世界座標；貼圖座標換成關卡的 UV 單位）。 */
function bakeGeometry(batch: readonly Batch[], uvTileMeters: number): THREE.BufferGeometry {
  let nv = 0;
  let ni = 0;
  for (const { part } of batch) {
    nv += part.position.length / 3;
    ni += part.index.length;
  }
  const position = new Float32Array(nv * 3);
  const normal = new Float32Array(nv * 3);
  const uv = new Float32Array(nv * 2);
  const swBox = new Float32Array(nv * 3);
  const swHalf = new Float32Array(nv * 3);
  const index = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  const k = 1 / uvTileMeters;
  let v = 0;
  let q = 0;
  const nm = new THREE.Matrix3();
  for (const { part, matrix, sway } of batch) {
    const n = part.position.length / 3;
    const e = matrix.elements;
    nm.getNormalMatrix(matrix);
    const g = nm.elements;
    for (let i = 0; i < n; i++) {
      const x = part.position[i * 3]!;
      const y = part.position[i * 3 + 1]!;
      const z = part.position[i * 3 + 2]!;
      const o = (v + i) * 3;
      position[o] = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!;
      position[o + 1] = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!;
      position[o + 2] = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
      const nx = part.normal[i * 3]!;
      const ny = part.normal[i * 3 + 1]!;
      const nz = part.normal[i * 3 + 2]!;
      const ax = g[0]! * nx + g[3]! * ny + g[6]! * nz;
      const ay = g[1]! * nx + g[4]! * ny + g[7]! * nz;
      const az = g[2]! * nx + g[5]! * ny + g[8]! * nz;
      const l = Math.hypot(ax, ay, az) || 1;
      normal[o] = ax / l;
      normal[o + 1] = ay / l;
      normal[o + 2] = az / l;
      uv[(v + i) * 2] = part.uv[i * 2]! * k;
      uv[(v + i) * 2 + 1] = part.uv[i * 2 + 1]! * k;
    }
    if (sway > 0) {
      // 會擺動的構件不用邊緣磨損：swHalf 留 0，swBox.z = 擺幅（越往下越大）。
      for (let i = 0; i < n; i++) swBox[(v + i) * 3 + 2] = Math.min(0.3, Math.max(0, -part.position[i * 3 + 1]!) * sway);
    } else {
      swBox.set(part.swBox, v * 3);
      swHalf.set(part.swHalf, v * 3);
    }
    for (let i = 0; i < part.index.length; i++) index[q + i] = part.index[i]! + v;
    v += n;
    q += part.index.length;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('swBox', new THREE.BufferAttribute(swBox, 3));
  geo.setAttribute('swHalf', new THREE.BufferAttribute(swHalf, 3));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/** 單獨一件構件的網格（機關會動的部分用；M7-11）：每個材質槽一份幾何，原點與方向照構件。 */
export function pieceGeometry(kind: string, params: DecorItem['params'], biome: string, uvTileMeters: number): { material: LevelMaterialId; geometry: THREE.BufferGeometry }[] {
  const theme = ruinTheme(biome);
  return ruinPiece({ kind, ...(params ? { params } : {}) }, RUIN_QUALITY, biome).parts.map((part) => ({ material: theme.slots[part.slot], geometry: bakeGeometry([{ part, matrix: IDENTITY, sway: 0 }], uvTileMeters) }));
}

/** 中、低畫質把相近的材質併在一起，每間房少 2–4 個 draw call（低畫質沒有細節層，差別幾乎看不出來）。 */
const MERGE_MEDIUM: Partial<Record<RuinSlot, RuinSlot>> = { leafLight: 'leaf', bark: 'leaf', core: 'stone', shade: 'steel' };
// 小型非發光浮雕與底材共批，保留 bandLive、燈、互動與危險提示的獨立材質。
const MERGE_LOW: Partial<Record<RuinSlot, RuinSlot>> = {
  ...MERGE_MEDIUM, plate: 'steel', slag: 'steel', brass: 'steel', inlay: 'steel',
  band: 'stone', motif: 'stone', procession: 'stone',
};

/** 細枝與花瓣：葉片已經投影，不為幾個像素的影子多送一次。 */
const THIN = new Set(['gardenBark', 'gardenBloom']);

/** 中畫質只有石材、裝甲板與葉片投影：細鋼筋與黃銅線的影子只有幾個像素，卻各多一次繪製。 */
const CASTERS = /^(ruinStone|ruinCore|ruinPlate|gardenLeaf|groveBark)/;

const IDENTITY = new THREE.Matrix4();

/** 目錄裡有沒有這一種（關卡資料驗證用）。 */
export function checkDecorKinds(items: readonly DecorItem[] | undefined): string[] {
  const errors: string[] = [];
  items?.forEach((d, i) => {
    try {
      const def = ruinDef(d.kind);
      for (const [k, v] of Object.entries(d.params ?? {})) {
        if (!(k in def.defaults)) errors.push(`decor[${i}]（${d.kind}）：沒有參數「${k}」`);
        const opts = def.options?.[k];
        if (opts && !opts.includes(String(v))) errors.push(`decor[${i}]（${d.kind}）：${k} 不可以是「${String(v)}」`);
      }
    } catch {
      errors.push(`decor[${i}]：未知的構件「${d.kind}」`);
    }
  });
  return errors;
}
