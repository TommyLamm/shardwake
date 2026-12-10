// 路點圖與 A*（M3-01）：飛行敵人的 3D 路點圖使用。圖以 CSR 格式儲存（offsets／adjacency），節點座標在 positions（xyz 攤平）。
// 搜尋的暫存陣列重複使用（搜尋本身不配置記憶體，結果寫進呼叫端的陣列）。純邏輯，可無頭測試。

export interface WaypointGraph {
  /** 節點數。 */
  readonly count: number;
  /** 節點座標（xyz 攤平，長度 count × 3）。 */
  readonly positions: Float32Array;
  /** 節點 i 的鄰居是 adjacency[offsets[i] .. offsets[i + 1])。 */
  readonly offsets: Int32Array;
  readonly adjacency: Int32Array;
}

/** 由邊列表建立 CSR 圖（無向：每條邊兩個方向都加）。 */
export function buildGraph(positions: Float32Array, count: number, edges: readonly number[]): WaypointGraph {
  const degree = new Int32Array(count);
  for (let i = 0; i < edges.length; i += 2) {
    degree[edges[i]!]!++;
    degree[edges[i + 1]!]!++;
  }
  const offsets = new Int32Array(count + 1);
  for (let i = 0; i < count; i++) offsets[i + 1] = offsets[i]! + degree[i]!;
  const fill = offsets.slice(0, count);
  const adjacency = new Int32Array(offsets[count]!);
  for (let i = 0; i < edges.length; i += 2) {
    const a = edges[i]!;
    const b = edges[i + 1]!;
    adjacency[fill[a]!++] = b;
    adjacency[fill[b]!++] = a;
  }
  return { count, positions, offsets, adjacency };
}

function dist(p: Float32Array, a: number, b: number): number {
  const dx = p[a * 3]! - p[b * 3]!;
  const dy = p[a * 3 + 1]! - p[b * 3 + 1]!;
  const dz = p[a * 3 + 2]! - p[b * 3 + 2]!;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** A* 搜尋器（暫存陣列依圖的大小配置一次）。 */
export class AStar {
  private g: Float32Array;
  private f: Float32Array;
  private came: Int32Array;
  private stamp: Uint32Array;
  private closedStamp: Uint32Array;
  private heap: Int32Array;
  private heapSize = 0;
  private run = 0;
  /** 上一次搜尋展開的節點數（監看、測試）。 */
  expanded = 0;

  constructor(private graph: WaypointGraph) {
    const n = Math.max(1, graph.count);
    this.g = new Float32Array(n);
    this.f = new Float32Array(n);
    this.came = new Int32Array(n);
    this.stamp = new Uint32Array(n);
    this.closedStamp = new Uint32Array(n);
    this.heap = new Int32Array(n * 2);
  }

  /** 換一張圖（重新配置暫存）。 */
  setGraph(graph: WaypointGraph): void {
    this.graph = graph;
    const n = Math.max(1, graph.count);
    this.g = new Float32Array(n);
    this.f = new Float32Array(n);
    this.came = new Int32Array(n);
    this.stamp = new Uint32Array(n);
    this.closedStamp = new Uint32Array(n);
    this.heap = new Int32Array(n * 2);
    this.run = 0;
  }

  /**
   * 從 start 到 goal 的最短路徑（節點索引，含兩端）寫入 out，回傳節點數；不連通時回傳 0。
   * maxExpand 限制展開數（避免單次搜尋太久；超過時回傳 0）。
   */
  search(start: number, goal: number, out: number[], maxExpand = 20000): number {
    const G = this.graph;
    out.length = 0;
    if (start < 0 || goal < 0 || start >= G.count || goal >= G.count) return 0;
    if (start === goal) {
      out.push(start);
      return 1;
    }
    const run = ++this.run;
    if (run === 0xffffffff) {
      this.stamp.fill(0);
      this.closedStamp.fill(0);
      this.run = 1;
    }
    const P = G.positions;
    this.heapSize = 0;
    this.g[start] = 0;
    this.f[start] = dist(P, start, goal);
    this.came[start] = -1;
    this.stamp[start] = this.run;
    this.push(start);
    this.expanded = 0;
    while (this.heapSize > 0) {
      const cur = this.pop();
      if (this.closedStamp[cur] === this.run) continue;
      if (cur === goal) {
        for (let n = goal; n !== -1; n = this.came[n]!) out.push(n);
        out.reverse();
        return out.length;
      }
      this.closedStamp[cur] = this.run;
      if (++this.expanded > maxExpand) return 0;
      const gc = this.g[cur]!;
      for (let k = G.offsets[cur]!; k < G.offsets[cur + 1]!; k++) {
        const nb = G.adjacency[k]!;
        if (this.closedStamp[nb] === this.run) continue;
        const ng = gc + dist(P, cur, nb);
        if (this.stamp[nb] !== this.run || ng < this.g[nb]!) {
          this.stamp[nb] = this.run;
          this.g[nb] = ng;
          this.f[nb] = ng + dist(P, nb, goal);
          this.came[nb] = cur;
          this.push(nb);
        }
      }
    }
    return 0;
  }

  private push(node: number): void {
    if (this.heapSize >= this.heap.length) {
      const bigger = new Int32Array(this.heap.length * 2);
      bigger.set(this.heap);
      this.heap = bigger;
    }
    const h = this.heap;
    const f = this.f;
    let i = this.heapSize++;
    h[i] = node;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (f[h[parent]!]! <= f[h[i]!]!) break;
      const t = h[parent]!;
      h[parent] = h[i]!;
      h[i] = t;
      i = parent;
    }
  }

  private pop(): number {
    const h = this.heap;
    const f = this.f;
    const top = h[0]!;
    const last = h[--this.heapSize]!;
    if (this.heapSize > 0) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < this.heapSize && f[h[l]!]! < f[h[m]!]!) m = l;
        if (r < this.heapSize && f[h[r]!]! < f[h[m]!]!) m = r;
        if (m === i) break;
        const t = h[m]!;
        h[m] = h[i]!;
        h[i] = t;
        i = m;
      }
    }
    return top;
  }
}
