// 晴空市區的房間主題「天穹神殿」（M7-09）：天穹廣場（plaza.ts）的做法整理成通則，28 間房共用；每間的主角、輪廓與地面在 looks.ts。
// 骨架完成後才套用（late），依碰撞自動判斷：
//   牆面  門洞上方是大門格，其餘依寬度平均分格；窗洞從平台、跑牆面板的上緣開始；標了跑牆的牆面凸出 ≤ 0.18 m
//   平台  四面沒有靠著東西的側邊加基壇飾面；坡道加踏步與斜樑；欄杆換石欄；便橋換鋼桁架
//   柱    圓柱換環柱；方柱（pier）四角束柱、平面側留白給跑牆
//   掩體  倒下的浮雕板、基座與石槽；高掩體是石櫃與貨櫃交錯
// 只換材質、設成不畫或加裝飾：碰撞、導航與任務雜湊不變（tests/decor-rules、mission-golden）。
import { Rng, hashSeed } from '@/core/Rng';
import type { DecorItem, LevelPrimitive, Vec3Tuple } from '@/world/LevelData';
import type { LevelMaterialId } from '@/world/MaterialDefs';
import type { ConnectorDir, RoomConnector, RoomKitConfig } from '@/world/rooms/RoomFormat';
import { RoomKit } from '@/world/rooms/RoomKit';
import type { RoomTheme } from '@/world/rooms/theme';
import { SKY_LOOKS, type CrownSpec, type SkyLook } from '@/world/rooms/skyCity/looks';

export const SKY_DRESS = {
  /** 跑牆導引線在可跑區段的哪些高度（0–1）。 */
  runLines: [0.3, 0.74],
  /** 一格立面的理想寬度與上下限（m）。 */
  bay: 10,
  bayMin: 5,
  bayMax: 13.5,
  /** 大門格比門洞寬多少。 */
  doorPad: 5,
  gatePad: 4.4,
  /** 凸出：一般、可跑的牆面（規則 2 的上限是 0.35／0.2）。 */
  depth: 0.34,
  run: 0.18,
  /** 破損度的預設值。 */
  ruin: 0.5,
  /** 每 100 m² 地面的碎石與草叢數、上限。 */
  rubble: 1.1,
  grass: 1.1,
  scatterMax: 20,
};

/** 有碰撞的方塊：舊材質 → 神殿材質（表面種類、可跑牆、可抓鉤完全相同）。坡道的鋪面（混凝土）不換。 */
const RESKIN: Partial<Record<LevelMaterialId, LevelMaterialId>> = {
  cityFacade: 'templeWall',
  cityHall: 'templeWall',
  cityRunWall: 'templeRun',
  cityTerrace: 'templeDeck',
  cityGlass: 'templeGrate',
  cityPlanter: 'ruinStoneSky',
  trimStone: 'ruinStoneSky',
  cityTrim: 'templeRail',
};

/** 舊裝飾裡留下的：水、綠籬、抓鉤點的碎晶、車身與飛船、車廂、玻璃頂。 */
const KEEP = /^(.*-(tile|water)$|hedge|grapple|car-\d|lander|carriage|roof-glass|skylight|track|supply|.*-glass$)/;

const DIRS: readonly ConnectorDir[] = ['N', 'S', 'W', 'E'];
/** 沿面座標往構件的 +x 方向走是增加還是減少。 */
const SIDE: Record<ConnectorDir, 1 | -1> = { N: 1, S: -1, W: -1, E: 1 };
const YAW: Record<ConnectorDir, number> = { N: 0, S: 180, W: 90, E: -90 };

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
const axes = (d: ConnectorDir): readonly [0 | 2, 0 | 2] => (d === 'N' || d === 'S' ? [0, 2] : [2, 0]);
/** 要淨空的範圍（放置規則 3、4）：生成點、寶物、檢查點各一個方塊；抓鉤點一個立方體。 */
type Zone = { min: Vec3Tuple; max: Vec3Tuple };
function zonesOf(k: RoomKit, spawnsOnly = false): Zone[] {
  const out: Zone[] = [];
  for (const { pos: p } of [...k.enemySpawns, ...k.lootSpots, ...k.checkpoints]) out.push({ min: [p[0] - 1.5, p[1] + 0.15, p[2] - 1.5], max: [p[0] + 1.5, p[1] + 2.4, p[2] + 1.5] });
  if (!spawnsOnly) for (const { pos: p } of k.grappleAnchors) out.push({ min: [p[0] - 2, p[1] - 2, p[2] - 2], max: [p[0] + 2, p[1] + 2, p[2] + 2] });
  return out;
}
const touches = (z: Zone, min: readonly number[], max: readonly number[], pad = 0): boolean => [0, 1, 2].every((i) => min[i]! < z.max[i]! + pad && max[i]! > z.min[i]! - pad);
/** 有沒有擋到要淨空的範圍。 */
const blocked = (k: RoomKit, min: readonly number[], max: readonly number[], pad = 0): boolean => zonesOf(k).some((z) => touches(z, min, max, pad));

/** 牆上這一段最多能凸出多少：生成點離牆太近時變淺。low 看 9.5 m 以下，high 看以上。 */
function shallow(k: RoomKit, d: ConnectorDir, u0: number, u1: number, y0: number, y1: number, want: number, spawnsOnly = false): number {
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
function above(k: RoomKit, d: ConnectorDir, u0: number, u1: number): number {
  const [a, w] = axes(d);
  const plane = k.inner(d);
  let y = 0;
  for (const z of zonesOf(k, true)) if (z.max[a] > u0 && z.min[a] < u1 && (plane < 0 ? z.min[w] - plane : plane - z.max[w]) < 0.07 && z.max[1] < k.H - 8) y = Math.max(y, z.max[1]);
  return y;
}

/** 標了跑牆的面附近（0.65 m 內）不放凸出的東西：回傳沿面要扣掉的範圍。 */
function runCuts(k: RoomKit, along: 0 | 2, y0: number, y1: number, at: number): [number, number][] {
  const other = along === 0 ? 2 : 0;
  return k.wallRunSurfaces.flatMap((r): [number, number][] => {
    if (Math.abs(r.a[along] - r.b[along]) > 0.1 || r.a[1] > y1 || r.a[1] + r.height < y0) return [];
    if (at < Math.min(r.a[other], r.b[other]) - 0.7 || at > Math.max(r.a[other], r.b[other]) + 0.7) return [];
    return [[r.a[along] - 0.65, r.a[along] + 0.65]];
  });
}

const isShell = (id: string): boolean => /^(floor|sky-lid|wall-[NSWE]-|lintel-|sill-|cornice-)/.test(id);

export function lookOf(k: RoomKit): SkyLook {
  const key = k.id.replace(/^city-/, '');
  const l = SKY_LOOKS[key];
  if (!l) throw new Error(`晴空市區的房間「${k.id}」沒有外觀設定（looks.ts）`);
  return l;
}

/** 編寫工具：晴空市區專屬房用（共用房型在 shared/themes.ts 套同一個主題）。 */
export function skyKit(id: string, size: readonly [number, number, number], cfg?: RoomKitConfig): RoomKit {
  return new RoomKit(id, [...size], cfg, 'skyCity', SKY_THEME);
}

export const SKY_THEME: RoomTheme = {
  late: true,
  prepare(k) {
    const kept = k.P.filter((p) => !p.flags?.noCollide || KEEP.test(p.id ?? ''));
    k.P.length = 0;
    k.P.push(...kept);
    for (const p of k.P) {
      const id = p.id ?? '';
      if (p.flags?.noCollide) {
        // 車身、飛船、車廂：停了七十年，蒙塵、燈不亮。
        if (/^(car-|lander|carriage)/.test(id) && p.material !== 'cityGlass') p.material = 'templeWreck';
        else if (/^carriage/.test(id)) p.material = 'ruinShade';
        else if (/^track/.test(id)) p.material = p.material === 'trimBrass' ? 'trimBrass' : 'templeRail';
        continue;
      }
      const shell = isShell(id);
      const to = RESKIN[p.material as LevelMaterialId];
      if (to) p.material = to === 'templeRail' && (shell || /-(crown|cap)$|^arch-|^sky-beam|^truss|^roof-beam|^proscenium/.test(id)) ? 'templeTrim' : to;
    }
    k.labels.length = 0;
  },
  door(k, c) {
    const look = lookOf(k);
    const main = c.spec === 'gate' || c.dir === 'N' || c.dir === 'S' || (look.main ?? []).includes(c.id);
    const u = uOf(c);
    const r = c.width / 2 + 2.8;
    const h = c.pos[1] + c.height;
    const [a, w] = axes(c.dir);
    const plane = k.inner(c.dir);
    // 生成點貼著門邊：省略兩側的線腳；抓鉤點貼著門楣：省略門楣。
    const jambs = above(k, c.dir, u - r, u + r) <= c.pos[1];
    const lintel = !k.grappleAnchors.some((g) => Math.abs(g.pos[w] - plane) < 2.4 && Math.abs(g.pos[a] - u) < r + 2 && Math.abs(g.pos[1] - h - 1.7) < 3.2);
    // 轉角就是可跑的牆：線腳縮一點，不伸進跑牆的範圍。
    const corner = k.wallRunSurfaces.some((q) => Math.abs(q.a[a] - q.b[a]) < 0.1 && Math.abs(Math.abs(q.a[a] - u) - c.width / 2 - 1.8) < 0.5 && Math.max(Math.abs(q.a[w]), Math.abs(q.b[w])) > Math.abs(plane) - 1);
    const run = k.wallRunSurfaces.some((q) => onRun(k, c.dir, u - r, u + r, q));
    const depth = !lintel ? 0.1 : jambs ? shallow(k, c.dir, u - r, u + r, c.pos[1], h + 0.8, run ? SKY_DRESS.run : 0.36, true) : 0.36;
    k.onWall('portal', c.dir, u, c.pos[1], {
      width: c.width, height: c.height, live: main ? 1 : 0.4, ruin: look.ruin ?? SKY_DRESS.ruin,
      ...(depth < 0.36 ? { depth } : {}), ...(!lintel ? { trim: 0.3 } : corner ? { trim: 0.88 } : {}), ...(jambs ? {} : { jambs }), ...(lintel ? {} : { lintel }),
    });
  },
  wall(k, dir) {
    const look = lookOf(k);
    const opens = k.openings(dir);
    const solids = solidsIn(k);
    // 緊貼著牆、一路高到牆頂的大樓：後面那段牆看不到，立面避開轉角 1.6 m。
    let [lo, hi] = innerSpan(k, dir);
    const [a, w] = axes(dir);
    for (const s of solids) {
      if (isShell(s.p.id ?? '') || s.max[1] < k.H - 1.5 || s.min[1] > 1 || s.min[w] > k.inner(dir) + 0.1 || s.max[w] < k.inner(dir) - 0.1) continue;
      if (s.max[a] > hi - 1) hi = Math.min(hi, s.min[a] - 1.6);
      else if (s.min[a] < lo + 1) lo = Math.max(lo, s.max[a] + 1.6);
    }
    const height = k.H - k.corniceHeight - 0.4;
    type Cell = { u0: number; u1: number; door?: RoomConnector };
    const cells: Cell[] = [];
    let cur = lo;
    const want = look.bays?.[dir];
    const fill = (a: number, b: number): void => {
      const w = b - a;
      if (w < 2.6) return;
      const n = want ?? Math.max(1, Math.round(w / SKY_DRESS.bay), Math.ceil(w / SKY_DRESS.bayMax));
      for (let i = 0; i < n; i++) cells.push({ u0: a + (w * i) / n, u1: a + (w * (i + 1)) / n });
    };
    for (const { c, u } of opens) {
      // 大門格以門為中心：靠近轉角時兩側一起縮。
      const pad = c.width / 2 + (c.spec === 'gate' ? SKY_DRESS.gatePad : SKY_DRESS.doorPad) / 2;
      const reach = Math.min(pad, u - cur, hi - u);
      fill(cur, u - reach);
      cells.push({ u0: u - reach, u1: u + reach, door: c });
      cur = u + reach;
    }
    fill(cur, hi);
    // 構件的 +x 方向和沿面座標相反的牆，兩格共用的束柱在另一側。
    let styled = SKY_DRESS_ORDER[dir] + (look.shift ?? 0);
    cells.forEach((q, i) => {
      const width = q.u1 - q.u0;
      const front = frontOf(k, dir, q.u0, q.u1, solids);
      const runs = k.wallRunSurfaces.some((r) => onRun(k, dir, q.u0, q.u1, r));
      let base = front.base;
      let style = q.door ? 'portal' : (look.wallStyles?.[dir] ?? look.styles)[styled++ % (look.wallStyles?.[dir] ?? look.styles).length]!;
      if (q.door) base = Math.max(base, q.door.pos[1] + q.door.height + 3);
      let foot = front.foot;
      const clear = above(k, dir, q.u0 - 1.3, q.u1 + 1.3);
      if (clear > 0) {
        base = Math.max(base, clear + 0.2);
        foot = Math.max(foot, clear + 1.1);
      }
      // 窗洞上下不到 3.5 m 就只留束柱與橫帶。
      const span = width - 3.4;
      const spring = height - 3.1 - 2 - span / 2;
      if (span < 1.6 || spring - base < (q.door ? 0.4 : 2.5)) style = 'plain';
      // 抓鉤點離牆剛好 2 m：這一格只留束柱與橫帶，正對抓鉤點的地方是平的。
      if (!q.door && k.grappleAnchors.some((g) => Math.abs(g.pos[w] - k.inner(dir)) < 2.4 && g.pos[a] > q.u0 - 1 && g.pos[a] < q.u1 + 1)) style = 'plain';
      const last = i === cells.length - 1;
      k.onWall('bay', dir, (q.u0 + q.u1) / 2, 0, {
        style, width: round(width), height: round(height), base: round(style === 'plain' ? Math.min(base, height - 6) : base), foot: round(foot),
        shafts: q.door && width < q.door.width + 3 ? 'none' : last ? 'both' : SIDE[dir] > 0 ? 'left' : 'right',
        depth: shallow(k, dir, q.u0 - 1.3, q.u1 + 1.3, 8.2, k.H, runs ? SKY_DRESS.run : SKY_DRESS.depth, true), low: shallow(k, dir, q.u0 - 1.3, q.u1 + 1.3, 0, 12, runs ? SKY_DRESS.run : SKY_DRESS.depth, true), ruin: look.ruin ?? SKY_DRESS.ruin,
      });
    });
  },
  crown(k, dir) {
    const look = lookOf(k);
    for (const s of look.crown[dir] ?? []) crownPiece(k, dir, s, look.crownRuin ?? 0.55);
  },
  column(k, p) {
    const capBox = k.P.find((q) => q.id === `${p.id}-cap`);
    const cap = capBox && capBox.type === 'box' ? capBox.size[1] : 0;
    if (capBox && capBox.type === 'box') capBox.flags = { ...capBox.flags, noRender: true };
    k.ruin('pier', [p.x, 0, p.z], { width: p.w, height: p.h, cap, flare: capBox && capBox.type === 'box' ? round((capBox.size[0] - p.w) / 2) : 0.2, style: lookOf(k).pier ?? 'cluster', ...(lookOf(k).slim?.includes(p.id) ? { skin: 0.08 } : {}) });
  },
  hero(k) {
    lookOf(k).hero(k);
  },
  ground(k) {
    const look = lookOf(k);
    look.ground(k);
    scatter(k, look);
  },
  finish(k) {
    const look = lookOf(k);
    const solids = solidsIn(k);
    decks(k, solids, look);
    ramps(k, look);
    bridges(k, look);
    posts(k, look);
    blocks(k, look);
    greens(k, look);
    runLines(k, solids);
    waymarks(k);
    const s = look.sign;
    if (s) k.sign(s.text, s.sub, [...s.pos], s.yaw, Math.min(1.2, s.height), s.color);
  },
};

const SKY_DRESS_ORDER: Record<ConnectorDir, number> = { N: 0, E: 1, S: 2, W: 3 };
const round = (x: number): number => Math.round(x * 100) / 100;
const uOf = (c: RoomConnector): number => (c.dir === 'N' || c.dir === 'S' ? c.pos[0] : c.pos[2]);

/** 牆面內側的沿面範圍（扣掉轉角的牆厚）。 */
function innerSpan(k: RoomKit, d: ConnectorDir): [number, number] {
  const h = (k.along(d) === 'x' ? k.hx : k.hz) - k.t;
  return [-h, h];
}

/** 這一段牆前面靠著的平台與跑牆面板有多高；foot = 整格都是實心平台時，束柱從平台頂面開始。 */
function frontOf(k: RoomKit, d: ConnectorDir, u0: number, u1: number, solids: readonly Span3[]): { base: number; foot: number } {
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
function onRun(k: RoomKit, d: ConnectorDir, u0: number, u1: number, r: RoomKit['wallRunSurfaces'][number]): boolean {
  const [a, w] = axes(d);
  if (Math.abs(r.a[w] - k.inner(d)) > 0.1 || Math.abs(r.b[w] - k.inner(d)) > 0.1) return false;
  return Math.min(u1, Math.max(r.a[a], r.b[a])) - Math.max(u0, Math.min(r.a[a], r.b[a])) > -1.4;
}

// ── 牆頂 ────────────────────────────────────────────────

function crownPiece(k: RoomKit, d: ConnectorDir, s: CrownSpec, ruin: number): void {
  const half = k.along(d) === 'x' ? k.hx : k.hz;
  const [u0, u1] = [s.at[0] * half, s.at[1] * half];
  const r = Math.min(1, ruin + (s.ruin ?? 0));
  if (s.kind === 'tower') {
    // 轉角的鐘樓：中心離兩面牆各半個塔寬。
    const size = s.size ?? 6.4;
    const w = (k.along(d) === 'x' ? k.hz : k.hx) - size / 2 - 0.2;
    const u = Math.max(-half + size / 2 + 0.2, Math.min(half - size / 2 - 0.2, (u0 + u1) / 2));
    const pos: [number, number, number] = d === 'N' ? [u, k.H, -w] : d === 'S' ? [u, k.H, w] : d === 'W' ? [-w, k.H, u] : [w, k.H, u];
    k.ruin('gatehead', pos, { size, height: s.height, open: round(Math.min(s.height * 0.5, size * 1.15)), ruin: r }, { yaw: YAW[d] });
    return;
  }
  const L = round(Math.abs(u1 - u0));
  if (s.kind === 'arcade') {
    const u = (u0 + u1) / 2;
    const w = (k.along(d) === 'x' ? k.hz : k.hx) - k.t / 2;
    const pos: [number, number, number] = d === 'N' ? [u, k.H, -w] : d === 'S' ? [u, k.H, w] : d === 'W' ? [-w, k.H, u] : [w, k.H, u];
    k.ruin('arcade', pos, { length: L, height: s.height, bays: Math.max(1, Math.round(L / Math.max(4.5, s.height * 0.75))), depth: 0.95, ruin: r, open: 0.68 }, { yaw: YAW[d] });
    return;
  }
  k.crown(d, u0, u1, { type: s.kind, height: s.height, ruin: r });
}

// ── 平台 ────────────────────────────────────────────────

/** 從 [a, b] 扣掉幾段。 */
function subtract(a: number, b: number, cuts: readonly (readonly [number, number])[]): [number, number][] {
  let out: [number, number][] = [[a, b]];
  for (const [lo, hi] of cuts) out = out.flatMap(([x, y]): [number, number][] => (hi <= x || lo >= y ? [[x, y]] : [...(lo > x ? [[x, lo] as [number, number]] : []), ...(hi < y ? [[hi, y] as [number, number]] : [])]));
  return out;
}

function decks(k: RoomKit, solids: readonly Span3[], look: SkyLook): void {
  const ruin = look.ruin ?? SKY_DRESS.ruin;
  for (const s of solids) {
    const { p } = s;
    const rim = /-rim-/.test(p.id ?? '');
    if (p.type !== 'box' || p.rot || !(p.material === 'templeDeck' || rim) || p.flags?.noRender) continue;
    const top = s.max[1];
    // 薄樓板的側緣用 0.6 m 高的飾帶（比樓板厚一點）。
    const h = Math.max(0.6, top - s.min[1]);
    for (const d of DIRS) {
      const [a, w] = axes(d);
      const out = d === 'N' || d === 'W' ? -1 : 1;
      const face = out < 0 ? s.min[w] : s.max[w];
      // 池緣只做外側。
      if (rim && !(p.id ?? '').endsWith(`-${d.toLowerCase()}`)) continue;
      if (Math.abs(face) > (w === 0 ? k.hx : k.hz) - k.t - 0.6) continue;
      const cuts = runCuts(k, a, top - h, top, face);
      for (const q of solids) {
        if (q === s || q.p.flags?.noRender) continue;
        const near = out < 0 ? q.max[w] > face - 0.3 && q.min[w] < face - 0.02 : q.min[w] < face + 0.3 && q.max[w] > face + 0.02;
        if (!near || q.max[1] < top - Math.min(1, h * 0.7) || q.min[1] > top - 0.1) continue;
        cuts.push([q.min[a] - 0.02, q.max[a] + 0.02]);
      }
      const doors = k.connectors.map((c): Zone => {
        const [dx, dz] = [c.dir === 'E' ? 1 : c.dir === 'W' ? -1 : 0, c.dir === 'S' ? 1 : c.dir === 'N' ? -1 : 0];
        const q = c.width / 2;
        const far = (i: 0 | 2, v: number): [number, number] => (v === 0 ? [c.pos[i] - q, c.pos[i] + q] : v > 0 ? [c.pos[i] - 2.5, c.pos[i]] : [c.pos[i], c.pos[i] + 2.5]);
        const [x, z] = [far(0, dx), far(2, dz)];
        return { min: [x[0], c.pos[1] + 0.15, z[0]], max: [x[1], c.pos[1] + c.height, z[1]] };
      });
      for (const z of [...zonesOf(k, true), ...doors]) if (z.min[w] < face + 0.35 && z.max[w] > face - 0.35 && z.min[1] < top + 0.1 && z.max[1] > top - h) cuts.push([z.min[a] - 0.05, z.max[a] + 0.05]);
      for (const [x0, x1] of subtract(s.min[a], s.max[a], cuts)) {
        const L = x1 - x0;
        if (L < 1.4) continue;
        const u = (x0 + x1) / 2;
        k.ruin('dado', w === 2 ? [u, round(top - h), face] : [face, round(top - h), u], { length: round(L), height: round(h), panels: Math.max(1, Math.round(L / 5)), ruin }, { yaw: YAW[d] + 180 });
      }
    }
  }
}

function ramps(k: RoomKit, look: SkyLook): void {
  for (const p of k.P) {
    if (p.type !== 'ramp') continue;
    // 生成點貼著坡道的一側：飾邊往另一側縮。
    const yaw = p.rot?.[1] ?? 0;
    const x = Math.abs(Math.round(yaw / 90)) % 2 === 0;
    const [across, along] = x ? [0, 2] as const : [2, 0] as const;
    let lo = p.pos[across] - p.size[0] / 2 - 0.35;
    let hi = p.pos[across] + p.size[0] / 2 + 0.35;
    const [c, half] = [p.pos[along], p.size[2] / 2];
    const up = Math.round((((yaw % 360) + 360) % 360) / 90);
    // 坡頂在 −z（yaw 0）、−x（90）、+z（180）、+x（270）。
    const s = up === 0 || up === 1 ? -1 : 1;
    const yAt = (q: number): number => p.pos[1] + p.size[1] * Math.min(1, Math.max(0, 0.5 + (s * (q - c)) / (half * 2)));
    for (const z of zonesOf(k)) {
      if (z.min[along] > c + half || z.max[along] < c - half || z.min[across] > hi || z.max[across] < lo) continue;
      const [ya, yb] = [yAt(z.min[along]), yAt(z.max[along])];
      if (Math.max(ya, yb) + 0.12 < z.min[1] || Math.min(ya, yb) - 0.5 > z.max[1]) continue;
      if (z.max[across] < (lo + hi) / 2) lo = Math.max(lo, z.max[across] + 0.02);
      else if (z.min[across] > (lo + hi) / 2) hi = Math.min(hi, z.min[across] - 0.02);
    }
    const w = round(hi - lo - 0.7);
    if (w < 1.5) continue;
    const pos: [number, number, number] = [...p.pos];
    pos[across] = (lo + hi) / 2;
    k.ruin('rampTrim', pos, { width: w, rise: p.size[1], run: p.size[2], ruin: look.ruin ?? SKY_DRESS.ruin }, { yaw });
  }
}

// ── 便橋與欄杆 ──────────────────────────────────────────

function bridges(k: RoomKit, look: SkyLook): void {
  const ruin = look.ruin ?? SKY_DRESS.ruin;
  const done = new Set<string>();
  for (const p of k.P) {
    const id = p.id ?? '';
    if (p.type !== 'box' || !id.endsWith('-deck') || !k.P.some((q) => q.id === `${id.slice(0, -5)}-beam1`)) continue;
    const base = id.slice(0, -5);
    const x = p.size[0] > p.size[2];
    const rails = k.P.filter((q) => q.id === `${base}-rail-a` || q.id === `${base}-rail-b`);
    // 抓鉤點貼著橋邊：保留原本的橋樑與玻璃欄板。
    const box = [p.size[0] / 2 + 0.2, p.size[1] / 2, p.size[2] / 2 + 0.2];
    if (k.grappleAnchors.some((g) => Math.hypot(...[0, 1, 2].map((i) => Math.max(0, Math.abs(g.pos[i]! - p.pos[i]! - (i === 1 ? 0.2 : 0)) - box[i]! - (i === 1 ? 0.8 : 0)))) < 2)) {
      for (const r of rails) done.add(r.id!);
      continue;
    }
    for (const r of rails) {
      r.flags = { ...r.flags, noRender: true };
      done.add(r.id!);
    }
    k.ruin('girder', [p.pos[0], p.pos[1] + p.size[1] / 2, p.pos[2]], { length: round(Math.max(p.size[0], p.size[2])), width: round(Math.min(p.size[0], p.size[2])), up: rails.length > 0 ? 1.04 : 0.4, down: 0.6, ruin }, x ? {} : { yaw: 90 });
  }
  // 平台邊的欄杆：石欄，缺口用黃銅管補。
  for (const p of k.P) {
    if (p.type !== 'box' || p.flags?.noCollide || p.material !== 'templeGrate' || done.has(p.id ?? '') || p.size[1] > 1.05 || Math.min(p.size[0], p.size[2]) > 0.1) continue;
    const x = p.size[0] > p.size[2];
    if (blocked(k, [p.pos[0] - p.size[0] / 2, p.pos[1] - 0.5, p.pos[2] - p.size[2] / 2], [p.pos[0] + p.size[0] / 2, p.pos[1] + 0.6, p.pos[2] + p.size[2] / 2], 0.16)) continue;
    p.flags = { ...p.flags, noRender: true };
    k.ruin('balustrade', [p.pos[0], p.pos[1] - p.size[1] / 2, p.pos[2]], { length: round(Math.max(p.size[0], p.size[2])), height: 1.05, broken: 0.25 }, x ? {} : { yaw: 90 });
  }
}

// ── 圓柱 ────────────────────────────────────────────────

function posts(k: RoomKit, look: SkyLook): void {
  for (const p of k.P) {
    if (p.type !== 'cylinder' || p.flags?.noCollide || p.flags?.noRender) continue;
    const h = p.size[1];
    if (h < 2.4 || p.size[0] > 1.5 || p.pos[1] - h / 2 > 0.1) continue;
    const r = p.size[0] * 0.72 + 0.05;
    if (blocked(k, [p.pos[0] - r, 0, p.pos[2] - r], [p.pos[0] + r, h, p.pos[2] + r])) {
      p.material = 'templeTrim';
      continue;
    }
    p.flags = { ...p.flags, noRender: true };
    const tall = h > 8;
    k.column([p.pos[0], 0, p.pos[2]], { height: h, dia: p.size[0], taper: 0.03, patched: false, type: tall ? 'cluster' : (look.column ?? 'fluted') });
  }
}

// ── 掩體與方塊 ──────────────────────────────────────────

function blocks(k: RoomKit, look: SkyLook): void {
  const styles = ['slab', 'plinth'] as const;
  let n = look.shift ?? 0;
  let hi = look.shift ?? 0;
  for (const p of [...k.P]) {
    const id = p.id ?? '';
    if (p.type !== 'box' || p.rot || p.flags?.noCollide || p.flags?.noRender) continue;
    const bottom = p.pos[1] - p.size[1] / 2;
    const params = { width: round(p.size[0]), depth: round(p.size[2]), height: round(p.size[1]) };
    // 貼著生成點、寶物或跑牆面板的方塊：保留原本的方盒，只換成石材。
    const lo = [p.pos[0] - p.size[0] / 2, bottom, p.pos[2] - p.size[2] / 2] as const;
    const up = [p.pos[0] + p.size[0] / 2, bottom + p.size[1], p.pos[2] + p.size[2] / 2] as const;
    const run = k.wallRunSurfaces.some((r) => [0, 2].every((i) => lo[i as 0 | 2] < Math.max(r.a[i as 0 | 2], r.b[i as 0 | 2]) + 0.7 && up[i as 0 | 2] > Math.min(r.a[i as 0 | 2], r.b[i as 0 | 2]) - 0.7) && up[1] > r.a[1] && lo[1] < r.a[1] + r.height);
    if ((p.material === 'cover' || /^(supply|hi-)/.test(id) || k.P.some((q) => q.id === `${id}-hedge`)) && (run || blocked(k, lo, up, 0.1))) {
      p.material = p.material === 'cover' ? 'templeDeck' : p.material === 'templeRail' ? 'templeTrim' : p.material;
      continue;
    }
    const hide = (kind: string, extra: DecorItem['params']): void => {
      p.flags = { ...p.flags, noRender: true };
      k.ruin(kind, [p.pos[0], round(bottom), p.pos[2]], { ...params, ...extra });
    };
    if (k.P.some((q) => q.id === `${id}-hedge`)) hide('reliefBlock', { style: 'basin' });
    else if (/^hi-/.test(id)) hide('cabinet', { style: look.cabinets?.[hi++ % look.cabinets.length] ?? (hi++ % 2 ? 'crate' : 'shelf') });
    else if (id === 'kiosk') hide('cabinet', { style: 'crate' });
    else if (p.material === 'cover' || /^supply/.test(id)) hide('reliefBlock', { style: styles[n++ % 2]! });
  }
  towers(k, look);
  // 剩下的零星鋼件用同一個材質，少一次繪製。
  for (const p of k.P) if (!p.flags?.noCollide && p.material === 'cityTrim') p.material = 'templeRail';
}

/** 房間裡的塔：四面立面、頂上的鐘樓（塔頂還站得上去，底下是空的）。 */
function towers(k: RoomKit, look: SkyLook): void {
  for (const p of [...k.P]) {
    const id = p.id ?? '';
    if (p.type !== 'box' || p.flags?.noCollide || !k.P.some((q) => q.id === `${id}-crown`)) continue;
    const y1 = p.pos[1] + p.size[1] / 2;
    const y0 = p.pos[1] - p.size[1] / 2;
    const h = p.size[1];
    const solids = solidsIn(k);
    for (const d of DIRS) {
      const [a, w] = axes(d);
      const out = d === 'N' || d === 'W' ? -1 : 1;
      const face = p.pos[w] + (out * p.size[w]) / 2;
      const width = p.size[a];
      if (Math.abs(face) > (w === 0 ? k.hx : k.hz) - k.t - 0.6 || h < 7 || width < 3.4) continue;
      // 靠著這一面的平台：窗洞從平台以上開始。
      let base = 0;
      let foot = 0;
      for (const s of solids) {
        if (s.p === p || s.p.id === `${id}-crown`) continue;
        const near = out < 0 ? s.max[w] > face - 0.3 && s.min[w] < face - 0.05 : s.min[w] < face + 0.3 && s.max[w] > face + 0.05;
        const over = Math.min(p.pos[a] + width / 2, s.max[a]) - Math.max(p.pos[a] - width / 2, s.min[a]);
        if (!near || over < 1 || s.max[1] > y1 - 3) continue;
        base = Math.max(base, s.max[1] - y0 + 0.3);
        if (s.min[1] < y0 + 0.05 && over > width * 0.95) foot = Math.max(foot, s.max[1] - y0);
      }
      const run = k.wallRunSurfaces.some((r) => Math.abs(r.a[w] - face) < 0.1 && Math.abs(r.b[w] - face) < 0.1);
      const depth = run ? SKY_DRESS.run : 0.3;
      const n = Math.max(1, Math.round(width / 9));
      // 轉角的束柱不超出塔身。
      const usable = width - 1.9;
      for (let i = 0; i < n; i++) {
        const u = p.pos[a] - usable / 2 + (usable * (i + 0.5)) / n;
        const bw = usable / n;
        const top = h - 1.2;
        const room = top - 3.1 - 2 - (bw - 3.4) / 2 - Math.max(base, 8.5);
        const style = run || bw < 5 || room < 3 ? 'plain' : look.styles[(i + DIRS.indexOf(d)) % look.styles.length]!;
        k.ruin('bay', w === 2 ? [u, y0, face] : [face, y0, u], { style, width: round(bw), height: round(top), base: round(Math.min(base, top - 6)), foot: round(foot), shafts: i === n - 1 ? 'both' : SIDE[d] < 0 ? 'left' : 'right', depth, low: depth, ruin: look.ruin ?? SKY_DRESS.ruin }, { yaw: YAW[d] + 180 });
      }
    }
    if (!look.bareTowers?.includes(id)) {
      const size = Math.min(p.size[0], p.size[2]) + 0.5;
      // 牆頂要高過 H：低於 H 的平頂會像站得上去。
      if (size >= 4 && y1 < k.H - 4) k.ruin('gatehead', [p.pos[0], y1, p.pos[2]], { size: round(size), height: round((k.H - y1) * 1.3 + 1.5), open: round(Math.max(4.4, size * 0.95)), ruin: 0.2 }, { overhang: Math.max(3, y1) });
    }
  }
}

// ── 地面散布與植被 ──────────────────────────────────────

/** 這個地面點能不能放小東西：避開門口、出生點、生成點、寶物、掩體與平台。 */
export function freeSpot(k: RoomKit, x: number, z: number, pad: number): boolean {
  if (k.connectors.some((c) => c.pos[1] < 1 && Math.abs(x - c.pos[0]) < c.width / 2 + 1.5 && Math.abs(z - c.pos[2]) < c.width / 2 + 1.5)) return false;
  for (const s of [...k.enemySpawns, ...k.lootSpots, ...k.checkpoints]) if (s.pos[1] < 1 && Math.hypot(x - s.pos[0], z - s.pos[2]) < pad + 1.6) return false;
  return !solidsIn(k).some((s) => s.max[1] > 0.1 && s.min[1] < 1.5 && x > s.min[0] - pad * 0.6 && x < s.max[0] + pad * 0.6 && z > s.min[2] - pad * 0.6 && z < s.max[2] + pad * 0.6);
}

function scatter(k: RoomKit, look: SkyLook): void {
  const rng = new Rng(hashSeed(`${k.id}:scatter`));
  const area = (k.size[0] * k.size[2]) / 100;
  const [wx, wz] = [k.hx - k.t, k.hz - k.t];
  const place = (n: number, pad: number, edge: number, put: (x: number, z: number, i: number) => void): void => {
    let done = 0;
    for (let i = 0; i < n * 6 && done < n; i++) {
      const wall = rng.float() < edge;
      const long = rng.float() < wz / (wx + wz);
      const near = rng.range(0.7, 3);
      const x = wall && long ? rng.sign() * (wx - near) : rng.range(-0.9, 0.9) * wx;
      const z = wall && !long ? rng.sign() * (wz - near) : rng.range(-0.9, 0.9) * wz;
      if (freeSpot(k, x, z, pad)) put(round(x), round(z), done++);
    }
  };
  const count = (per: number, k2: number): number => Math.min(SKY_DRESS.scatterMax, Math.round(area * per * k2));
  place(count(SKY_DRESS.rubble, look.rubble ?? 1), 1.7, 0.7, (x, z, i) => k.ruin('rubble', [x, 0, z], { radius: rng.range(0.6, 1.4), height: 0.14, count: rng.int(5, 9) }, { minor: i % 2 === 1 }));
  place(count(SKY_DRESS.grass, look.grass ?? 1), 1.1, 0.85, (x, z, i) => k.ruin('grass', [x, 0, z], { radius: rng.range(0.5, 1.1), height: rng.range(0.35, 0.6), count: 24 }, { minor: i % 3 !== 0 }));
}

function greens(k: RoomKit, look: SkyLook): void {
  for (const [i, v] of (look.vines ?? []).entries()) k.onWall('vine', v.dir, v.u, v.y ?? k.H - 1.4, { width: v.width, length: v.length, count: Math.round(v.width * 1.2) + 1, bloom: 0 }, { minor: i > 1 });
}

// ── 跑牆導引線 ──────────────────────────────────────────

/** 每一段可跑的牆面兩條水平黃銅線：一眼看出哪裡能跑、往哪個方向跑。 */
function runLines(k: RoomKit, solids: readonly Span3[]): void {
  for (const r of k.wallRunSurfaces) {
    const a = Math.abs(r.a[0] - r.b[0]) > Math.abs(r.a[2] - r.b[2]) ? 0 : 2;
    const w = a === 0 ? 2 : 0;
    const at = r.a[w];
    const [u0, u1] = [Math.min(r.a[a], r.b[a]), Math.max(r.a[a], r.b[a])];
    const mid = (u0 + u1) / 2;
    const y = r.a[1] + r.height / 2;
    // 牆在哪一側：往兩邊各探 0.1 m。
    const solid = (v: number): boolean => solids.some((s) => s.min[a] < mid && s.max[a] > mid && s.min[1] < y && s.max[1] > y && s.min[w] < v && s.max[w] > v);
    const n = solid(at - 0.1) ? 1 : -1;
    const yaw = w === 2 ? (n > 0 ? 0 : 180) : n > 0 ? 90 : -90;
    const L = round(u1 - u0 - 0.6);
    if (L < 2) continue;
    for (const f of SKY_DRESS.runLines) {
      const pos: [number, number, number] = [0, round(r.a[1] + r.height * f), 0];
      pos[a] = round(mid);
      pos[w] = at;
      k.ruin('runLine', pos, { length: L }, { yaw });
    }
  }
}

// ── 路標 ────────────────────────────────────────────────

/** 每扇門旁一塊刻著箭頭與守序者字形的石板；面板、相鄰的門或轉角擋住時換另一側，都不行就不放。 */
function waymarks(k: RoomKit): void {
  const solids = solidsIn(k);
  k.connectors.forEach((c, i) => {
    const u = uOf(c);
    const [lo, hi] = innerSpan(k, c.dir);
    const [a, w] = axes(c.dir);
    const plane = k.inner(c.dir);
    for (const s of [1, -1]) {
      const q = u + s * (c.width / 2 + (c.spec === 'gate' ? 4.2 : 4.5));
      if (q < lo + 0.7 || q > hi - 0.7) continue;
      if (k.connectors.some((o) => o !== c && o.dir === c.dir && Math.abs(uOf(o) - q) < o.width / 2 + 2.6 && Math.abs(o.pos[1] - c.pos[1]) < 8)) continue;
      const y = c.pos[1] + 1.5;
      if (solids.some((o) => !isShell(o.p.id ?? '') && o.min[a] < q + 0.8 && o.max[a] > q - 0.8 && o.min[w] < plane + 0.5 && o.max[w] > plane - 0.5 && o.min[1] < y + 1.7 && o.max[1] > y)) continue;
      // 構件的 +x 在這面牆是沿面座標的哪個方向 → 箭頭要指回門口。
      k.onWall('waymark', c.dir, q, y, { size: 1.1, dir: s * SIDE[c.dir] > 0 ? 180 : 0, glyph: i % 6 });
      return;
    }
  });
}
