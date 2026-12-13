// 遭遇戰的安全生成點（M3-03）：不在玩家視線內、離玩家 ≥ minPlayerDistance、和其他預警中的生成點保持距離；
// 地面敵人修正到導航網格，飛行敵人在飛行高度且不在幾何內。純函式（世界查詢由呼叫端注入），可以無頭測試。
import type { Rng } from '@/core/Rng';
import type { Vec3Like } from '@/physics/Physics';
import type { SpawnRules } from '@/encounters/encounters';

/**
 * 生成點：[x, z] 或 [x, z, y]。第三個值是該點的地面高度（M4-03：多層的房間模組，例如平台與天橋上的生成點）；
 * 省略時用區域的 y。
 */
export type SpawnAreaPoint = readonly [number, number] | readonly [number, number, number];

/** 遭遇戰區域（M4-03 的房間模組提供自己的區域）：生成點群組（xz，可帶地面高度）、地面高度、飛行高度範圍、中心。 */
export interface SpawnArea {
  id: string;
  y: number;
  flyHeight: readonly [number, number];
  center: readonly [number, number];
  groups: Readonly<Record<string, readonly SpawnAreaPoint[]>>;
}

/** 生成點的地面高度（有第三個值時用它，否則用區域的 y）。 */
export function spawnPointY(area: Readonly<SpawnArea>, p: SpawnAreaPoint): number {
  return p.length > 2 ? (p as readonly [number, number, number])[2] : area.y;
}

export interface SpawnViewer {
  readonly eye: Readonly<Vec3Like>;
  readonly feet: Readonly<Vec3Like>;
  /** 視角 yaw（0 = −Z，正值向左）。 */
  readonly yaw: number;
}

export interface SpawnEnv {
  player: SpawnViewer | null;
  /** from → to 之間沒有世界幾何。 */
  lineOfSight(from: Readonly<Vec3Like>, to: Readonly<Vec3Like>): boolean;
  /** 地面點修正到導航網格（寫回 p，y 為腳底高度）；不可用時回傳 false。 */
  snapGround(p: Vec3Like): boolean;
  /** 飛行點可用（不在幾何內）。 */
  clearAir(p: Readonly<Vec3Like>, radius: number): boolean;
  /** 其他預警中的生成點。 */
  reserved: readonly Readonly<Vec3Like>[];
}

export type SpawnPick = 'hidden' | 'visible';

/** 群組名稱 → 生成點（空陣列或都不存在 = 全部群組）。 */
export function areaPoints(area: Readonly<SpawnArea>, groups: readonly string[]): SpawnAreaPoint[] {
  const out: SpawnAreaPoint[] = [];
  for (const g of groups) for (const p of area.groups[g] ?? []) out.push(p);
  if (out.length > 0) return out;
  for (const list of Object.values(area.groups)) for (const p of list) out.push(p);
  return out;
}

/** p 在玩家的水平視角內（fovDeg）且從眼睛看得到 p 或 p 上方 1 m（沒有被世界擋住）。 */
export function inPlayerView(player: SpawnViewer, p: Readonly<Vec3Like>, fovDeg: number, lineOfSight: SpawnEnv['lineOfSight'], probe: Vec3Like = { x: 0, y: 0, z: 0 }): boolean {
  const dx = p.x - player.eye.x;
  const dz = p.z - player.eye.z;
  const d = Math.hypot(dx, dz);
  if (d > 1e-3) {
    const fx = -Math.sin(player.yaw);
    const fz = -Math.cos(player.yaw);
    const cos = (dx * fx + dz * fz) / d;
    if (cos < Math.cos(((Math.max(0, Math.min(360, fovDeg)) / 2) * Math.PI) / 180)) return false;
  }
  probe.x = p.x;
  probe.z = p.z;
  for (const h of [0.6, 1.6]) {
    probe.y = p.y + h;
    if (lineOfSight(player.eye, probe)) return true;
  }
  return false;
}

/**
 * 挑一個生成點（寫入 out）：回傳 'hidden'（看不見的點）、'visible'（allowVisible 時的備案：看得見但夠遠）或 null（現在沒有可用的點）。
 * flying：飛行敵人（y = area.y + 飛行高度，clearAir 檢查 radius）。
 */
export function pickSpawnPoint(
  rng: Rng,
  area: Readonly<SpawnArea>,
  groups: readonly string[],
  flying: boolean,
  radius: number,
  env: SpawnEnv,
  rules: Readonly<SpawnRules>,
  allowVisible: boolean,
  out: Vec3Like,
): SpawnPick | null {
  const pts = areaPoints(area, groups);
  if (pts.length === 0) return null;
  const c: Vec3Like = { x: 0, y: 0, z: 0 };
  const probe: Vec3Like = { x: 0, y: 0, z: 0 };
  let fallback: Vec3Like | null = null;
  let fallbackDist = -1;
  const pl = env.player;
  const tries = Math.max(1, Math.floor(rules.tries));
  for (let i = 0; i < tries; i++) {
    const base = pts[rng.int(0, pts.length - 1)]!;
    const ang = rng.range(0, Math.PI * 2);
    const r = rules.jitter * Math.sqrt(rng.float());
    c.x = base[0] + Math.cos(ang) * r;
    c.z = base[1] + Math.sin(ang) * r;
    c.y = spawnPointY(area, base);
    if (flying) {
      c.y += rng.range(area.flyHeight[0], Math.max(area.flyHeight[0], area.flyHeight[1]));
      if (!env.clearAir(c, radius)) continue;
    } else if (!env.snapGround(c)) continue;
    const dPlayer = pl ? Math.hypot(c.x - pl.feet.x, c.z - pl.feet.z) : Infinity;
    if (dPlayer < rules.minPlayerDistance) continue;
    let crowded = false;
    for (const q of env.reserved) {
      if (Math.hypot(q.x - c.x, q.z - c.z) < rules.minSeparation) {
        crowded = true;
        break;
      }
    }
    if (crowded) continue;
    const seen = pl ? inPlayerView(pl, c, rules.viewFovDeg, env.lineOfSight, probe) : false;
    if (!seen) {
      out.x = c.x;
      out.y = c.y;
      out.z = c.z;
      return 'hidden';
    }
    if (dPlayer >= rules.visibleMinDistance && dPlayer > fallbackDist) {
      fallback = fallback ?? { x: 0, y: 0, z: 0 };
      fallback.x = c.x;
      fallback.y = c.y;
      fallback.z = c.z;
      fallbackDist = dPlayer;
    }
  }
  if (allowVisible && fallback) {
    out.x = fallback.x;
    out.y = fallback.y;
    out.z = fallback.z;
    return 'visible';
  }
  return null;
}
