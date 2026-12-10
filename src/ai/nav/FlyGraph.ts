// 飛行導航的簡易 3D 路點圖（M3-01）：關卡載入時在關卡範圍內鋪一層層的格點（間距 spacing、高度 heights），
// 以 Rapier 重疊查詢去掉卡在幾何裡的點，相鄰點之間用球形掃掠（半徑 clearance）確認沒有阻擋才連邊。
// 查詢：找起點／終點附近「看得到」的節點 → A* → 回傳路點（世界座標）；飛行時由 FlyingLocomotion 依視線略過可直達的路點。
import RAPIER from '@dimforge/rapier3d-compat';
import { AStar, buildGraph, type WaypointGraph } from '@/ai/nav/astar';
import type { ConfigSchema } from '@/debug/DebugPanel';
import { QueryMask } from '@/physics/groups';
import type { Physics, Vec3Like } from '@/physics/Physics';

export interface FlyGraphConfig {
  /** 格點間距（m）。 */
  spacing: number;
  /** 各層高度（m，相對 baseY）。 */
  heights: number[];
  /** 淨空半徑（m）：節點與連邊都要容得下這個球。 */
  clearance: number;
  /** 關卡邊界內縮（m）。 */
  margin: number;
  /** 找最近節點的搜尋半徑（m）。 */
  searchRadius: number;
}

export const FLY_GRAPH_CONFIG: FlyGraphConfig = {
  spacing: 8,
  heights: [3, 7, 12, 18],
  clearance: 1.2,
  margin: 3,
  searchRadius: 14,
};

export const FLY_GRAPH_PANEL: ConfigSchema<FlyGraphConfig> = {
  spacing: { label: '路點間距 m', min: 2, max: 20, step: 0.5, description: '改了按「重新生成導航網格」' },
  clearance: { label: '淨空半徑 m', min: 0.3, max: 3, step: 0.05 },
  margin: { label: '邊界內縮 m', min: 0, max: 10, step: 0.5 },
  searchRadius: { label: '最近路點搜尋 m', min: 4, max: 40, step: 1 },
};

export interface FlyGraphReport {
  ms: number;
  nodes: number;
  edges: number;
}

const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });

export class FlyGraph {
  graph: WaypointGraph | null = null;
  report: FlyGraphReport | null = null;
  private astar: AStar | null = null;
  private readonly indices: number[] = [];
  private readonly candidates: number[] = [];
  private readonly dir = v3();
  private readonly tmp = v3();
  private ball: RAPIER.Ball | null = null;

  constructor(readonly config: FlyGraphConfig = FLY_GRAPH_CONFIG) {}

  get available(): boolean {
    return this.graph !== null && this.graph.count > 0;
  }

  /** 在 [min, max]（xz）範圍內生成；baseY 為高度基準（地面頂面）。物理世界要先建好關卡碰撞體。 */
  build(physics: Physics, min: readonly [number, number], max: readonly [number, number], baseY = 0): FlyGraphReport {
    const t0 = now();
    const c = this.config;
    const s = Math.max(1, c.spacing);
    const x0 = min[0] + c.margin;
    const z0 = min[1] + c.margin;
    const nx = Math.max(1, Math.floor((max[0] - c.margin - x0) / s) + 1);
    const nz = Math.max(1, Math.floor((max[1] - c.margin - z0) / s) + 1);
    const heights = c.heights.length ? c.heights : [5];
    const ny = heights.length;
    const ball = new RAPIER.Ball(Math.max(0.05, c.clearance));
    this.ball = ball;
    const slot = new Int32Array(nx * ny * nz).fill(-1);
    const pos: number[] = [];
    const p = this.tmp;
    let count = 0;
    for (let iy = 0; iy < ny; iy++)
      for (let iz = 0; iz < nz; iz++)
        for (let ix = 0; ix < nx; ix++) {
          p.x = x0 + ix * s;
          p.y = baseY + heights[iy]!;
          p.z = z0 + iz * s;
          if (physics.overlap(ball, p, QueryMask.world, undefined, null, 1) > 0) continue;
          slot[(iy * nz + iz) * nx + ix] = count++;
          pos.push(p.x, p.y, p.z);
        }
    const positions = new Float32Array(pos);
    const edges: number[] = [];
    const castBall = new RAPIER.Ball(Math.max(0.05, c.clearance * 0.8));
    const tryEdge = (a: number, b: number): void => {
      const d = this.dir;
      d.x = positions[b * 3]! - positions[a * 3]!;
      d.y = positions[b * 3 + 1]! - positions[a * 3 + 1]!;
      d.z = positions[b * 3 + 2]! - positions[a * 3 + 2]!;
      const len = Math.hypot(d.x, d.y, d.z);
      p.x = positions[a * 3]!;
      p.y = positions[a * 3 + 1]!;
      p.z = positions[a * 3 + 2]!;
      if (!physics.shapeCast(castBall, p, d, len, QueryMask.world)) edges.push(a, b);
    };
    const at = (ix: number, iy: number, iz: number): number =>
      ix < 0 || iz < 0 || iy < 0 || ix >= nx || iz >= nz || iy >= ny ? -1 : slot[(iy * nz + iz) * nx + ix]!;
    for (let iy = 0; iy < ny; iy++)
      for (let iz = 0; iz < nz; iz++)
        for (let ix = 0; ix < nx; ix++) {
          const a = at(ix, iy, iz);
          if (a < 0) continue;
          // 同層：東、南、東南、東北（每對只檢查一次）；上一層：正上方。
          for (const [dx, dy, dz] of NEIGHBORS) {
            const b = at(ix + dx, iy + dy, iz + dz);
            if (b >= 0) tryEdge(a, b);
          }
        }
    this.graph = buildGraph(positions, count, edges);
    this.astar = new AStar(this.graph);
    this.report = { ms: now() - t0, nodes: count, edges: edges.length / 2 };
    return this.report;
  }

  dispose(): void {
    this.graph = null;
    this.astar = null;
    this.report = null;
  }

  /** 節點座標。 */
  node(i: number, out: Vec3Like): Vec3Like {
    const P = this.graph!.positions;
    out.x = P[i * 3]!;
    out.y = P[i * 3 + 1]!;
    out.z = P[i * 3 + 2]!;
    return out;
  }

  /**
   * p 附近、能直線到達（球形掃掠沒有阻擋）的最近節點；找不到時 -1。依距離由近到遠最多檢查 maxChecks 個。
   */
  nearestReachable(physics: Physics, p: Readonly<Vec3Like>, maxChecks = 8): number {
    const G = this.graph;
    if (!G || !this.ball) return -1;
    const r2 = this.config.searchRadius * this.config.searchRadius;
    const P = G.positions;
    const cand = this.candidates;
    cand.length = 0;
    for (let i = 0; i < G.count; i++) {
      const dx = P[i * 3]! - p.x;
      const dy = P[i * 3 + 1]! - p.y;
      const dz = P[i * 3 + 2]! - p.z;
      if (dx * dx + dy * dy + dz * dz <= r2) cand.push(i);
    }
    const d2 = (i: number): number => (P[i * 3]! - p.x) ** 2 + (P[i * 3 + 1]! - p.y) ** 2 + (P[i * 3 + 2]! - p.z) ** 2;
    cand.sort((a, b) => d2(a) - d2(b));
    const d = this.dir;
    for (let k = 0; k < Math.min(maxChecks, cand.length); k++) {
      const i = cand[k]!;
      d.x = P[i * 3]! - p.x;
      d.y = P[i * 3 + 1]! - p.y;
      d.z = P[i * 3 + 2]! - p.z;
      const len = Math.hypot(d.x, d.y, d.z);
      if (len < 1e-3) return i;
      if (!physics.raycast(p, d, len, QueryMask.world)) return i;
    }
    return -1;
  }

  /**
   * from → to 的路點（不含 from，含 to）寫入 out（不足時補新物件），回傳點數；找不到時回傳 0。
   */
  findPath(physics: Physics, from: Readonly<Vec3Like>, to: Readonly<Vec3Like>, out: Vec3Like[]): number {
    if (!this.astar || !this.graph) return 0;
    const a = this.nearestReachable(physics, from);
    const b = this.nearestReachable(physics, to);
    if (a < 0 || b < 0) return 0;
    const n = this.astar.search(a, b, this.indices);
    if (n === 0) return 0;
    let k = 0;
    for (let i = 0; i < n; i++) this.node(this.indices[i]!, out[k] ?? (out[k] = v3())), k++;
    const last = out[k] ?? (out[k] = v3());
    last.x = to.x;
    last.y = to.y;
    last.z = to.z;
    return k + 1;
  }

  /** 除錯顯示：節點與邊（線段端點，xyz 攤平）。 */
  debugLines(): Float32Array | null {
    const G = this.graph;
    if (!G) return null;
    const out = new Float32Array(G.adjacency.length * 3);
    let k = 0;
    for (let i = 0; i < G.count; i++)
      for (let j = G.offsets[i]!; j < G.offsets[i + 1]!; j++) {
        const nb = G.adjacency[j]!;
        if (nb < i) continue;
        out.set(G.positions.subarray(i * 3, i * 3 + 3), k);
        out.set(G.positions.subarray(nb * 3, nb * 3 + 3), k + 3);
        k += 6;
      }
    return out.subarray(0, k);
  }
}

const NEIGHBORS: readonly (readonly [number, number, number])[] = [
  [1, 0, 0],
  [0, 0, 1],
  [1, 0, 1],
  [1, 0, -1],
  [0, 1, 0],
];

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
