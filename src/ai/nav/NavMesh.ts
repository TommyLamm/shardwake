// 地面導航（M3-01）：recast-navigation（Recast／Detour 的 WASM 移植，MIT）在關卡載入時由靜態幾何生成導航網格。
//
// - 執行環境：單執行緒 WASM（emscripten 沒有 pthread，記憶體不是 shared），不需要 SharedArrayBuffer 與 cross-origin isolation；
//   compat 版把 WASM 以 base64 內嵌在 JS（和 Rapier 一樣），以動態 import 載入成獨立的 chunk。驗證見 M3-01 實作紀錄。
// - 生成：levelNavGeometry(LevelData) → generateSoloNavMesh（單一 tile）＋ LevelData.navLinks 轉成 off-mesh connection（跳躍連結）。
//   代理（敵人）半徑以 NAV_CONFIG.agentRadius 侵蝕網格；體型更大的敵人沿用同一張網格（中心不會離開網格，外觀可能略貼牆）。
// - 群體：Detour Crowd（路徑走廊、轉角預判、局部避讓、分離）負責地面敵人的移動；GroundLocomotion（ai/locomotion.ts）包一個 agent。
// - 查詢：closestPoint、findPath（拉直後的轉角點）、randomPointNear（用遊戲自己的 Rng，結果可重現）。
//   這些呼叫會配置少量 JS 物件（綁定層的回傳值），只在 AI 決策時使用（10–30 Hz），不在每個固定步。
import { Crowd, getNavMeshPositionsAndIndices, init as recastInit, NavMesh, NavMeshQuery } from '@recast-navigation/core';
import { generateSoloNavMesh } from '@recast-navigation/generators';
import type { Rng } from '@/core/Rng';
import type { ConfigSchema } from '@/debug/DebugPanel';
import type { Vec3Like } from '@/physics/Physics';
import type { LevelData } from '@/world/LevelData';
import { levelNavGeometry, levelNavLinks } from '@/ai/nav/navGeometry';

export interface NavConfig {
  /** 體素大小（m）：水平與垂直。越小越精細、生成越慢。 */
  cellSize: number;
  cellHeight: number;
  /** 代理尺寸（m）：半徑（網格侵蝕）、高度（頭頂淨空）、可跨越的台階高度、最大坡度（度）。 */
  agentRadius: number;
  agentHeight: number;
  agentMaxClimb: number;
  agentMaxSlopeDeg: number;
  /** 最小區域與合併區域（體素數，去掉零碎的小島）。 */
  regionMinSize: number;
  regionMergeSize: number;
  /** 輪廓邊的最大長度（m）與簡化誤差（m）。 */
  edgeMaxLen: number;
  edgeMaxError: number;
  /** 細節網格取樣距離（體素數）與最大誤差（m）。 */
  detailSampleDist: number;
  detailSampleMaxError: number;
  /** 跳躍連結端點的預設吸附半徑（m）。 */
  linkRadius: number;
  /** 找最近網格點的搜尋範圍（m，半徑）：水平與垂直。 */
  queryExtentXZ: number;
  queryExtentY: number;
  /** 群體的代理上限與最大代理半徑（m）。改了要重新生成。 */
  maxAgents: number;
  maxAgentRadius: number;
}

export const NAV_CONFIG: NavConfig = {
  cellSize: 0.3,
  cellHeight: 0.2,
  agentRadius: 0.5,
  agentHeight: 1.9,
  agentMaxClimb: 0.45,
  agentMaxSlopeDeg: 40,
  regionMinSize: 8,
  regionMergeSize: 20,
  edgeMaxLen: 12,
  edgeMaxError: 1.3,
  detailSampleDist: 6,
  detailSampleMaxError: 1,
  linkRadius: 0.6,
  queryExtentXZ: 2,
  queryExtentY: 4,
  maxAgents: 64,
  maxAgentRadius: 1.5,
};

export const NAV_PANEL: ConfigSchema<NavConfig> = {
  cellSize: { label: '體素大小 m', min: 0.1, max: 1, step: 0.05, description: '改了按「重新生成導航網格」' },
  cellHeight: { label: '體素高度 m', min: 0.05, max: 0.5, step: 0.05 },
  agentRadius: { label: '代理半徑 m', min: 0.2, max: 1.5, step: 0.05 },
  agentHeight: { label: '代理高度 m', min: 0.5, max: 4, step: 0.05 },
  agentMaxClimb: { label: '可跨台階 m', min: 0, max: 1.5, step: 0.05 },
  agentMaxSlopeDeg: { label: '最大坡度°', min: 5, max: 70, step: 1 },
  regionMinSize: { label: '最小區域（體素）', min: 0, max: 200, step: 1 },
  regionMergeSize: { label: '合併區域（體素）', min: 0, max: 400, step: 1 },
  edgeMaxLen: { label: '邊最大長度 m', min: 0, max: 50, step: 0.5 },
  edgeMaxError: { label: '輪廓誤差 m', min: 0.1, max: 3, step: 0.1 },
  detailSampleDist: { label: '細節取樣（體素）', min: 0, max: 16, step: 0.5 },
  detailSampleMaxError: { label: '細節誤差 m', min: 0, max: 4, step: 0.1 },
  linkRadius: { label: '連結吸附半徑 m', min: 0.1, max: 2, step: 0.05 },
  queryExtentXZ: { label: '最近點搜尋（水平）m', min: 0.5, max: 10, step: 0.5 },
  queryExtentY: { label: '最近點搜尋（垂直）m', min: 0.5, max: 20, step: 0.5 },
};

export interface NavBuildReport {
  ok: boolean;
  /** 生成時間（ms，不含 WASM 初始化）。 */
  ms: number;
  /** 輸入三角形數、導航多邊形數（以除錯網格的三角形數近似）、跳躍連結數。 */
  inputTriangles: number;
  navTriangles: number;
  links: number;
  error: string | null;
}

let initPromise: Promise<void> | null = null;
let initError: string | null = null;
let initDone = false;

/** 一般向量（recast-navigation 的 Vector3 也是 { x, y, z }）。 */
const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });

export class NavWorld {
  readonly config: NavConfig;
  navMesh: NavMesh | null = null;
  query: NavMeshQuery | null = null;
  crowd: Crowd | null = null;
  report: NavBuildReport | null = null;
  /** 生成版本（每次 build 加一；GroundLocomotion 以此判斷 agent 是否屬於目前的群體）。 */
  generation = 0;
  /** 目前網格的跳躍連結（世界座標；除錯顯示與落地弧線用）。 */
  links: { start: Vec3Like; end: Vec3Like; bidirectional: boolean }[] = [];
  /** 輸入幾何的範圍（xz；飛行路點圖的預設範圍）。 */
  readonly boundsMin: [number, number] = [0, 0];
  readonly boundsMax: [number, number] = [0, 0];
  private readonly extents = { x: 2, y: 4, z: 2 };
  private readonly tmpIn = v3();

  constructor(config: NavConfig = NAV_CONFIG) {
    this.config = config;
  }

  /** 載入並初始化 WASM（只做一次；失敗時 available 為 false，遊戲仍可遊玩，只是不能生成地面敵人）。 */
  static init(): Promise<void> {
    initPromise ??= recastInit().then(
      () => {
        initDone = true;
      },
      (err: unknown) => {
        initError = String((err as Error)?.message ?? err);
        throw err;
      },
    );
    return initPromise;
  }

  static get ready(): boolean {
    return initDone;
  }

  static get initError(): string | null {
    return initError;
  }

  /** 已生成可用的網格與群體。 */
  get available(): boolean {
    return this.navMesh !== null && this.query !== null && this.crowd !== null;
  }

  /** 由關卡資料生成導航網格與群體（會先釋放舊的）。回傳生成報告。 */
  build(data: Pick<LevelData, 'primitives' | 'navLinks'>): NavBuildReport {
    this.dispose();
    const c = this.config;
    if (!initDone) {
      this.report = { ok: false, ms: 0, inputTriangles: 0, navTriangles: 0, links: 0, error: initError ?? 'recast-navigation 尚未初始化' };
      return this.report;
    }
    const t0 = now();
    const geo = levelNavGeometry(data);
    const links = levelNavLinks(data);
    if (geo.triangles > 0) {
      this.boundsMin[0] = geo.min[0];
      this.boundsMin[1] = geo.min[2];
      this.boundsMax[0] = geo.max[0];
      this.boundsMax[1] = geo.max[2];
    }
    const cs = c.cellSize;
    const ch = c.cellHeight;
    const result = generateSoloNavMesh(geo.positions, geo.indices, {
      cs,
      ch,
      walkableSlopeAngle: c.agentMaxSlopeDeg,
      walkableHeight: Math.ceil(c.agentHeight / ch),
      walkableClimb: Math.floor(c.agentMaxClimb / ch),
      walkableRadius: Math.ceil(c.agentRadius / cs),
      maxEdgeLen: Math.round(c.edgeMaxLen / cs),
      maxSimplificationError: c.edgeMaxError,
      minRegionArea: c.regionMinSize,
      mergeRegionArea: c.regionMergeSize,
      maxVertsPerPoly: 6,
      detailSampleDist: c.detailSampleDist,
      detailSampleMaxError: c.detailSampleMaxError,
      // 端點抬高一個體素高度：Detour 以細節網格的最低高度過濾連結起點，貼著地面頂面（y = 0）的點會被整條丟掉（實測）。
      offMeshConnections: links.map((l, i) => ({
        startPosition: { x: l.start[0], y: l.start[1] + ch, z: l.start[2] },
        endPosition: { x: l.end[0], y: l.end[1] + ch, z: l.end[2] },
        userId: 1000 + i,
        radius: l.radius ?? c.linkRadius,
        bidirectional: l.bidirectional ?? true,
        area: 0,
        flags: 1,
      })),
    });
    if (!result.success) {
      const ms = now() - t0;
      this.report = { ok: false, ms, inputTriangles: geo.triangles, navTriangles: 0, links: links.length, error: result.error ?? '導航網格生成失敗' };
      return this.report;
    }
    this.navMesh = result.navMesh;
    this.query = new NavMeshQuery(this.navMesh, { maxNodes: 4096 });
    this.extents.x = c.queryExtentXZ;
    this.extents.y = c.queryExtentY;
    this.extents.z = c.queryExtentXZ;
    this.query.defaultQueryHalfExtents = { ...this.extents };
    this.crowd = new Crowd(this.navMesh, { maxAgents: Math.max(1, Math.floor(c.maxAgents)), maxAgentRadius: c.maxAgentRadius });
    this.crowd.navMeshQuery.defaultQueryHalfExtents = { ...this.extents };
    const ms = now() - t0;
    this.links = links.map((l) => ({
      start: { x: l.start[0], y: l.start[1], z: l.start[2] },
      end: { x: l.end[0], y: l.end[1], z: l.end[2] },
      bidirectional: l.bidirectional ?? true,
    }));
    const [, idx] = getNavMeshPositionsAndIndices(this.navMesh);
    this.generation++;
    this.report = { ok: true, ms, inputTriangles: geo.triangles, navTriangles: idx.length / 3, links: links.length, error: null };
    return this.report;
  }

  /** 除錯顯示用的網格三角形（世界座標）。 */
  debugGeometry(): { positions: number[]; indices: number[] } | null {
    if (!this.navMesh) return null;
    const [positions, indices] = getNavMeshPositionsAndIndices(this.navMesh);
    return { positions, indices };
  }

  /** p 附近最近的網格點（寫入 out）；找不到時回傳 false。 */
  closestPoint(p: Readonly<Vec3Like>, out: Vec3Like): boolean {
    const q = this.query;
    if (!q) return false;
    const r = q.findClosestPoint(copyIn(this.tmpIn, p), { halfExtents: this.extents });
    if (!r.success || !r.polyRef) return false;
    out.x = r.point.x;
    out.y = r.point.y;
    out.z = r.point.z;
    return true;
  }

  /** p 是否在網格上（水平距離 tolerance 以內、垂直 maxDy 以內有網格）。 */
  isOnMesh(p: Readonly<Vec3Like>, tolerance = 0.3, maxDy = 0.6): boolean {
    const out = this.tmpOut;
    if (!this.closestPoint(p, out)) return false;
    return Math.hypot(out.x - p.x, out.z - p.z) <= tolerance && Math.abs(out.y - p.y) <= maxDy;
  }
  private readonly tmpOut = v3();

  /**
   * 路徑（拉直後的轉角點，含起點與終點）寫入 out（不足時補新物件），回傳點數；找不到路徑時回傳 0。
   * 終點不可達時回傳到最接近終點處的部分路徑（Detour 的 partial result）。
   */
  findPath(start: Readonly<Vec3Like>, end: Readonly<Vec3Like>, out: Vec3Like[]): number {
    const q = this.query;
    if (!q) return 0;
    const r = q.computePath(copyIn(this.tmpIn, start), { x: end.x, y: end.y, z: end.z }, { halfExtents: this.extents });
    if (!r.success || r.path.length === 0) return 0;
    for (let i = 0; i < r.path.length; i++) {
      const p = r.path[i]!;
      const o = out[i] ?? (out[i] = v3());
      o.x = p.x;
      o.y = p.y;
      o.z = p.z;
    }
    return r.path.length;
  }

  /**
   * center 附近 radius 以內的隨機網格點（用 rng，結果可重現）：在圓盤內取點再找最近網格點，最多試 tries 次；
   * 要求和 center 在同一個連通的高度附近（垂直差 ≤ maxDy）。成功時寫入 out。
   */
  randomPointNear(center: Readonly<Vec3Like>, radius: number, rng: Rng, out: Vec3Like, tries = 6, maxDy = 3): boolean {
    for (let i = 0; i < tries; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = radius * Math.sqrt(rng.float());
      const p = this.tmpIn;
      p.x = center.x + Math.cos(a) * r;
      p.y = center.y;
      p.z = center.z + Math.sin(a) * r;
      if (this.closestPoint(p, out) && Math.abs(out.y - center.y) <= maxDy && Math.hypot(out.x - p.x, out.z - p.z) < 1.5) return true;
    }
    return false;
  }

  dispose(): void {
    // 群體內的 agent 由群體一起釋放；GroundLocomotion 以 generation 判斷自己的 agent 是否仍有效。
    if (this.crowd) this.generation++;
    this.crowd?.destroy();
    this.query?.destroy();
    this.navMesh?.destroy();
    this.crowd = null;
    this.query = null;
    this.navMesh = null;
    this.links = [];
  }
}

function copyIn(dst: Vec3Like, src: Readonly<Vec3Like>): Vec3Like {
  dst.x = src.x;
  dst.y = src.y;
  dst.z = src.z;
  return dst;
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
