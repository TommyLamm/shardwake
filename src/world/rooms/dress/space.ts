// 房間外殼的幾何判斷（M7-09 寫在晴空市區的主題裡，M7-10 抽出來給四個生態區共用）：依碰撞算出牆面前面靠著什麼、哪裡要淨空、凸出多少才合規。
// 座標見 RoomFormat.ts（-Z 為北）；沿面座標：N、S 牆是 x，W、E 牆是 z。只讀 RoomKit 的資料，不改東西；純函式，可無頭測試。
import type { LevelPrimitive, Vec3Tuple } from '@/world/LevelData';
import type { ConnectorDir, RoomConnector } from '@/world/rooms/RoomFormat';
import type { RoomKit } from '@/world/rooms/RoomKit';

export const DIRS: readonly ConnectorDir[] = ['N', 'S', 'W', 'E'];
/** 沿面座標往構件的 +x 方向走是增加還是減少。 */
export const SIDE: Record<ConnectorDir, 1 | -1> = { N: 1, S: -1, W: -1, E: 1 };
export const YAW: Record<ConnectorDir, number> = { N: 0, S: 180, W: 90, E: -90 };

export interface Span3 {
  p: LevelPrimitive;
  min: [number, number, number];
  max: [number, number, number];
}

/** 有碰撞的方塊、圓柱與坡道的範圍（只處理轉 90° 倍數的；斜放的取外接）。 */
export function solidsIn(k: RoomKit): Span3[] {
  const out: Span3[] = [];
  for (const p of k.P) {
    if (p.flags?.noCollide || p.type === 'trimesh' || p.material === 'citySkyLid') continue;
    const turned = Math.abs(Math.round((p.rot?.[1] ?? 0) / 90)) % 2 === 1;
    const [w, d] = turned ? [p.size[2], p.size[0]] : [p.size[0], p.size[2]];
    const y0 = p.type === 'ramp' ? p.pos[1] : p.pos[1] - p.size[1] / 2;
    out.push({ p, min: [p.pos[0] - w / 2, y0, p.pos[2] - d / 2], max: [p.pos[0] + w / 2, y0 + p.size[1], p.pos[2] + d / 2] });
  }
  return out;
}

/** 牆的沿面軸與法線軸。 */
export const axes = (d: ConnectorDir): readonly [0 | 2, 0 | 2] => (d === 'N' || d === 'S' ? [0, 2] : [2, 0]);
/** 要淨空的範圍（放置規則 3、4）：生成點、寶物、檢查點各一個方塊；抓鉤點一個立方體。 */
export type Zone = { min: Vec3Tuple; max: Vec3Tuple };
export function zonesOf(k: RoomKit, spawnsOnly = false): Zone[] {
  const out: Zone[] = [];
  for (const { pos: p } of [...k.enemySpawns, ...k.lootSpots, ...k.checkpoints]) out.push({ min: [p[0] - 1.5, p[1] + 0.15, p[2] - 1.5], max: [p[0] + 1.5, p[1] + 2.4, p[2] + 1.5] });
  if (!spawnsOnly) for (const { pos: p } of k.grappleAnchors) out.push({ min: [p[0] - 2, p[1] - 2, p[2] - 2], max: [p[0] + 2, p[1] + 2, p[2] + 2] });
  return out;
}
export const touches = (z: Zone, min: readonly number[], max: readonly number[], pad = 0): boolean => [0, 1, 2].every((i) => min[i]! < z.max[i]! + pad && max[i]! > z.min[i]! - pad);
/** 有沒有擋到要淨空的範圍。 */
export const blocked = (k: RoomKit, min: readonly number[], max: readonly number[], pad = 0): boolean => zonesOf(k).some((z) => touches(z, min, max, pad));

/** 牆上這一段最多能凸出多少：生成點離牆太近時變淺。low 看 9.5 m 以下，high 看以上。 */
export function shallow(k: RoomKit, d: ConnectorDir, u0: number, u1: number, y0: number, y1: number, want: number, spawnsOnly = false): number {
  const [a, w] = axes(d);
  const plane = k.inner(d);
  let out = want;
  for (const z of zonesOf(k, spawnsOnly)) {
    if (z.max[a] < u0 || z.min[a] > u1 || z.max[1] < y0 || z.min[1] > y1) continue;
    const gap = plane < 0 ? z.min[w] - plane : plane - z.max[w];
    if (gap > -1) out = Math.min(out, Math.max(0.05, gap - 0.02));
  }
  return round(out);
}

/** 生成點或寶物貼著牆（凸出 0.05 m 都不行）：這一段的立面從多高才能開始。 */
export function above(k: RoomKit, d: ConnectorDir, u0: number, u1: number): number {
  const [a, w] = axes(d);
  const plane = k.inner(d);
  let y = 0;
  for (const z of zonesOf(k, true)) if (z.max[a] > u0 && z.min[a] < u1 && (plane < 0 ? z.min[w] - plane : plane - z.max[w]) < 0.07 && z.max[1] < k.H - 8) y = Math.max(y, z.max[1]);
  return y;
}

/** 標了跑牆的面附近（0.65 m 內）不放凸出的東西：回傳沿面要扣掉的範圍。 */
export function runCuts(k: RoomKit, along: 0 | 2, y0: number, y1: number, at: number): [number, number][] {
  const other = along === 0 ? 2 : 0;
  return k.wallRunSurfaces.flatMap((r): [number, number][] => {
    if (Math.abs(r.a[along] - r.b[along]) > 0.1 || r.a[1] > y1 || r.a[1] + r.height < y0) return [];
    if (at < Math.min(r.a[other], r.b[other]) - 0.7 || at > Math.max(r.a[other], r.b[other]) + 0.7) return [];
    return [[r.a[along] - 0.65, r.a[along] + 0.65]];
  });
}

export const isShell = (id: string): boolean => /^(floor|sky-lid|wall-[NSWE]-|lintel-|sill-|cornice-)/.test(id);


export const round = (x: number): number => Math.round(x * 100) / 100;
export const uOf = (c: RoomConnector): number => (c.dir === 'N' || c.dir === 'S' ? c.pos[0] : c.pos[2]);

/** 牆面內側的沿面範圍（扣掉轉角的牆厚）。 */
export function innerSpan(k: RoomKit, d: ConnectorDir): [number, number] {
  const h = (k.along(d) === 'x' ? k.hx : k.hz) - k.t;
  return [-h, h];
}

/** 這一段牆前面靠著的平台與跑牆面板有多高；foot = 整格都是實心平台時，束柱從平台頂面開始。 */
export function frontOf(k: RoomKit, d: ConnectorDir, u0: number, u1: number, solids: readonly Span3[]): { base: number; foot: number } {
  const [a, w] = axes(d);
  const plane = k.inner(d);
  let base = 0;
  let foot = 0;
  for (const s of solids) {
    const id = s.p.id ?? '';
    if (isShell(id) || s.p.type === 'ramp' || /^rail|^line|^crane|^beam|^elevated|^arch-|^sky-beam|^truss|^roof-beam|^span|^high-|^bridge/.test(id)) continue;
    if (s.min[w] > plane + 0.4 || s.max[w] < plane - 0.4) continue;
    const over = Math.min(u1, s.max[a]) - Math.max(u0, s.min[a]);
    if (over < Math.min(1.2, (u1 - u0) * 0.2)) continue;
    const top = s.max[1];
    if (top < 1 || top > k.H - 8) continue;
    base = Math.max(base, top + (id.startsWith('run-') ? 0.4 : 0));
    if (s.min[1] < 0.05 && !id.startsWith('run-') && over > (u1 - u0) * 0.95) foot = Math.max(foot, top);
  }
  return { base, foot };
}

/** 牆面本身標了跑牆（不是貼在牆上的面板）。 */
export function onRun(k: RoomKit, d: ConnectorDir, u0: number, u1: number, r: RoomKit['wallRunSurfaces'][number]): boolean {
  const [a, w] = axes(d);
  if (Math.abs(r.a[w] - k.inner(d)) > 0.1 || Math.abs(r.b[w] - k.inner(d)) > 0.1) return false;
  return Math.min(u1, Math.max(r.a[a], r.b[a])) - Math.max(u0, Math.min(r.a[a], r.b[a])) > -1.4;
}

/** 從 [a, b] 扣掉幾段。 */
export function subtract(a: number, b: number, cuts: readonly (readonly [number, number])[]): [number, number][] {
  let out: [number, number][] = [[a, b]];
  for (const [lo, hi] of cuts) out = out.flatMap(([x, y]): [number, number][] => (hi <= x || lo >= y ? [[x, y]] : [...(lo > x ? [[x, lo] as [number, number]] : []), ...(hi < y ? [[hi, y] as [number, number]] : [])]));
  return out;
}

/** 這個地面點能不能放小東西：避開門口、出生點、生成點、寶物、掩體與平台。 */
export function freeSpot(k: RoomKit, x: number, z: number, pad: number): boolean {
  if (k.connectors.some((c) => c.pos[1] < 1 && Math.abs(x - c.pos[0]) < c.width / 2 + 1.5 && Math.abs(z - c.pos[2]) < c.width / 2 + 1.5)) return false;
  for (const s of [...k.enemySpawns, ...k.lootSpots, ...k.checkpoints]) if (s.pos[1] < 1 && Math.hypot(x - s.pos[0], z - s.pos[2]) < pad + 1.6) return false;
  return !solidsIn(k).some((s) => s.max[1] > 0.1 && s.min[1] < 1.5 && x > s.min[0] - pad * 0.6 && x < s.max[0] + pad * 0.6 && z > s.min[2] - pad * 0.6 && z < s.max[2] + pad * 0.6);
}

/** 牆上以 (u, y) 為中心、寬 2·half、高 y0–y1 的一塊能不能掛東西：避開門、平台與面板、跑牆面、相鄰的淨空範圍。 */
export function wallSpot(k: RoomKit, d: ConnectorDir, u: number, half: number, y0: number, y1: number, solids: readonly Span3[]): boolean {
  const [lo, hi] = innerSpan(k, d);
  if (u - half < lo + 0.2 || u + half > hi - 0.2) return false;
  const [a, w] = axes(d);
  const plane = k.inner(d);
  if (k.connectors.some((c) => c.dir === d && Math.abs(uOf(c) - u) < c.width / 2 + half && c.pos[1] < y1 && c.pos[1] + c.height > y0)) return false;
  if (solids.some((o) => !isShell(o.p.id ?? '') && o.min[a] < u + half && o.max[a] > u - half && o.min[w] < plane + 0.6 && o.max[w] > plane - 0.6 && o.min[1] < y1 && o.max[1] > y0)) return false;
  if (k.wallRunSurfaces.some((r) => Math.abs(r.a[w] - plane) < 0.6 && Math.abs(r.b[w] - plane) < 0.6 && Math.min(r.a[a], r.b[a]) < u + half + 0.65 && Math.max(r.a[a], r.b[a]) > u - half - 0.65 && r.a[1] < y1 && r.a[1] + r.height > y0)) return false;
  const min = [0, y0, 0];
  const max = [0, y1, 0];
  [min[a], max[a]] = [u - half, u + half];
  [min[w], max[w]] = [plane - 0.4, plane + 0.4];
  return !blocked(k, min, max);
}
