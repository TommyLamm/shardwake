// 房間外殼的通則（M7-09 的「天穹神殿」整理成與生態區無關的一份，M7-10 抽出）：骨架完成後才套用（late），依碰撞自動判斷——
//   牆面  門洞上方是大門格，其餘依寬度平均分格；窗洞從平台、跑牆面板的上緣開始；標了跑牆的牆面凸出 ≤ 0.18 m
//   平台  四面沒有靠著東西的側邊加基壇飾面；坡道加踏步與斜樑；欄杆換石欄；便橋換鋼桁架
//   柱    圓柱換環柱；方柱（pier）四角束柱、平面側留白給跑牆
//   掩體  DressStyle.block 決定換成哪一種構件；貼著生成點或跑牆的保留方盒，只換材質
// 只換材質、設成不畫或加裝飾：碰撞、導航與任務雜湊不變（tests/decor-rules、mission-golden）。
// 用法：每個生態區寫一份 DressStyle（材質、構件種類、幾個決定）與每間房的 RoomLook（looks.ts），交給 dressTheme()。
//   各區自己的構件只要參數和這裡用到的相同（例如 bay 的 style、width、height、base、foot、shafts、depth、low、ruin）就能互換。
import { Rng, hashSeed } from '@/core/Rng';
import type { DecorItem, LevelPrimitive, Vec3Tuple } from '@/world/LevelData';
import type { LevelMaterialId } from '@/world/MaterialDefs';
import type { ConnectorDir, RoomConnector } from '@/world/rooms/RoomFormat';
import type { RoomKit } from '@/world/rooms/RoomKit';
import { DIRS, SIDE, YAW, above, axes, blocked, freeSpot, frontOf, innerSpan, isShell, onRun, round, runCuts, shallow, solidsIn, subtract, uOf, zonesOf, type Span3, type Zone } from '@/world/rooms/dress/space';
import type { RoomTheme } from '@/world/rooms/theme';

export interface CrownSpec {
  /** 沿面的範圍（−1…1，佔半長的比例）。 */
  at: readonly [number, number];
  /** wall 斷牆／slab 外露樓板／merlon 城垛／rebar 鋼筋／arcade 連續拱／tower 轉角鐘樓；其他名稱交給 DressStyle.crown。 */
  kind: string;
  height: number;
  /** 比房間的破碎度多（少）多少。 */
  ruin?: number;
  /** 鐘樓的平面邊長。 */
  size?: number;
}

export interface RoomSign {
  text: string;
  sub?: string;
  pos: Vec3Tuple;
  yaw: number;
  height: number;
  color?: number;
}

/** 一間房的外觀設定：只要 hero 放主角、ground 放地面圖案、crown 排出四面牆頂；其餘有預設值。 */
export interface RoomLook<K extends RoomKit = RoomKit> {
  /** 立面的樣式順序；shift = 從第幾個開始、掩體樣式也跟著錯開。 */
  styles: readonly string[];
  /** 個別牆面改用自己的樣式（主角掛在那面牆上時留白）。 */
  wallStyles?: Partial<Record<ConnectorDir, readonly string[]>>;
  /** 個別牆面分幾格（主角掛在正中央時要奇數格，束柱才不會穿過去）。 */
  bays?: Partial<Record<ConnectorDir, number>>;
  shift?: number;
  ruin?: number;
  crownRuin?: number;
  crown: Partial<Record<ConnectorDir, readonly CrownSpec[]>>;
  /** 方柱外衣、圓柱的款式（意義由各區的構件決定）。 */
  pier?: string;
  column?: string;
  /** 門楣整條發亮的連接點（南北門與大門一定亮）。 */
  main?: readonly string[];
  /** 高掩體輪流用哪幾款。 */
  cabinets?: readonly string[];
  /** 外衣要薄一點的方柱（擋到抓鉤點視線的那根）。 */
  slim?: readonly string[];
  /** 頂上不加鐘樓的塔（主角另外放）。 */
  bareTowers?: readonly string[];
  sign?: RoomSign;
  hero(k: K): void;
  ground(k: K): void;
}

/** 通則的尺寸；各區可以覆寫幾個欄位（{ ...DRESS, … }）。 */
export const DRESS = {
  /** 跑牆導引線在可跑區段的哪些高度（0–1）。 */
  runLines: [0.3, 0.74] as readonly number[],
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
  /** 每間地面散布物的上限。 */
  scatterMax: 20,
};

/** 掩體換成什麼：make 回傳構件種類與額外參數（width／depth／height 自動帶入）；always = 貼著生成點也照換（輪廓沒有變大的構件）。 */
export interface BlockDress {
  always?: boolean;
  make(count: { low: number; high: number }): readonly [string, DecorItem['params']];
}

type Place = (n: number, pad: number, edge: number, put: (x: number, z: number, i: number) => void) => void;

/** 一個生態區的神殿怎麼蓋。 */
export interface DressStyle<K extends RoomKit = RoomKit, L extends RoomLook<K> = RoomLook<K>> {
  tune: typeof DRESS;
  look(k: K): L;
  /** 有碰撞的方塊：舊材質 → 這一區的材質（表面種類、可跑牆、可抓鉤要完全相同）。 */
  reskin: Partial<Record<LevelMaterialId, LevelMaterialId>>;
  /** 舊裝飾裡留下的。 */
  keep: RegExp;
  /** 留下的舊裝飾怎麼換材質。 */
  relic?(p: LevelPrimitive, id: string): void;
  /** reskin 之後的材質：平台、玻璃欄板與便橋、鋼樑（可抓鉤）、線腳（可抓鉤）；trimIds = 哪些鋼樑改用線腳。 */
  mats: { deck: LevelMaterialId; grate: LevelMaterialId; rail: LevelMaterialId; trim: LevelMaterialId };
  trimIds: RegExp;
  /** 構件種類（參數和晴空市區的同名構件相同）。 */
  kinds: { portal: string; bay: string; pier: string; dado: string; rampTrim: string; girder: string; balustrade: string; gatehead: string; arcade: string };
  /** 圓柱（已設成不畫）的外形；h = 柱高。 */
  post(k: K, p: LevelPrimitive, h: number, look: L): void;
  /** 這個方塊是不是掩體；null = 不處理。 */
  block(k: K, p: LevelPrimitive, look: L): BlockDress | null;
  /** 牆頂的其他種類；回傳 false = 用共用的 k.crown。 */
  crown?(k: K, d: ConnectorDir, s: CrownSpec, u: readonly [number, number], ruin: number): boolean;
  /** 地面散布：place(數量, 半徑, 靠牆的機率, 放一件)；count(每 100 m² 幾件, 倍率)。 */
  scatter(k: K, look: L, rng: Rng, place: Place, count: (per: number, mult: number) => number): void;
  /** 植被、冰柱、積雪。 */
  nature?(k: K, look: L, solids: readonly Span3[]): void;
  /** 路標避開重要地點的淨空範圍（前三區當時沒有檢查，位置不改）。 */
  waySafe?: boolean;
  /** 最後一步（路標之後）。 */
  after?(k: K, look: L): void;
}

const ORDER: Record<ConnectorDir, number> = { N: 0, E: 1, S: 2, W: 3 };

export function dressTheme<K extends RoomKit, L extends RoomLook<K> = RoomLook<K>>(S: DressStyle<K, L>): RoomTheme<K> {
  const D = S.tune;

  function crownPiece(k: K, d: ConnectorDir, s: CrownSpec, ruin: number): void {
    const half = k.along(d) === 'x' ? k.hx : k.hz;
    const [u0, u1] = [s.at[0] * half, s.at[1] * half];
    const r = Math.min(1, ruin + (s.ruin ?? 0));
    if (s.kind === 'tower') {
      // 轉角的鐘樓：中心離兩面牆各半個塔寬。
      const size = s.size ?? 6.4;
      const w = (k.along(d) === 'x' ? k.hz : k.hx) - size / 2 - 0.2;
      const u = Math.max(-half + size / 2 + 0.2, Math.min(half - size / 2 - 0.2, (u0 + u1) / 2));
      const pos: [number, number, number] = d === 'N' ? [u, k.H, -w] : d === 'S' ? [u, k.H, w] : d === 'W' ? [-w, k.H, u] : [w, k.H, u];
      k.ruin(S.kinds.gatehead, pos, { size, height: s.height, open: round(Math.min(s.height * 0.5, size * 1.15)), ruin: r }, { yaw: YAW[d] });
      return;
    }
    const L = round(Math.abs(u1 - u0));
    if (s.kind === 'arcade') {
      const u = (u0 + u1) / 2;
      const w = (k.along(d) === 'x' ? k.hz : k.hx) - k.t / 2;
      const pos: [number, number, number] = d === 'N' ? [u, k.H, -w] : d === 'S' ? [u, k.H, w] : d === 'W' ? [-w, k.H, u] : [w, k.H, u];
      k.ruin(S.kinds.arcade, pos, { length: L, height: s.height, bays: Math.max(1, Math.round(L / Math.max(4.5, s.height * 0.75))), depth: 0.95, ruin: r, open: 0.68 }, { yaw: YAW[d] });
      return;
    }
    if (S.crown?.(k, d, s, [u0, u1], r)) return;
    k.crown(d, u0, u1, { type: s.kind, height: s.height, ruin: r });
  }

  // ── 平台 ────────────────────────────────────────────────

  function decks(k: K, solids: readonly Span3[], look: L): void {
    const ruin = look.ruin ?? D.ruin;
    for (const s of solids) {
      const { p } = s;
      const rim = /-rim-/.test(p.id ?? '');
      if (p.type !== 'box' || p.rot || !(p.material === S.mats.deck || rim) || p.flags?.noRender) continue;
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
          k.ruin(S.kinds.dado, w === 2 ? [u, round(top - h), face] : [face, round(top - h), u], { length: round(L), height: round(h), panels: Math.max(1, Math.round(L / 5)), ruin }, { yaw: YAW[d] + 180 });
        }
      }
    }
  }

  function ramps(k: K, look: L): void {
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
      // 坡道緊貼著可跑的牆：離牆 0.6 m 以內不放飾邊。
      const [e0, e1] = [p.pos[across] - p.size[0] / 2, p.pos[across] + p.size[0] / 2];
      for (const r of k.wallRunSurfaces) {
        const at = r.a[across];
        if (Math.abs(at - r.b[across]) > 0.1 || Math.min(r.a[along], r.b[along]) > c + half || Math.max(r.a[along], r.b[along]) < c - half || r.a[1] + r.height < p.pos[1]) continue;
        if (at < e0 && at > e0 - 0.5) lo = Math.max(lo, at + 0.62);
        if (at > e1 && at < e1 + 0.5) hi = Math.min(hi, at - 0.62);
      }
      const w = round(hi - lo - 0.7);
      if (w < 1.5) continue;
      const pos: [number, number, number] = [...p.pos];
      pos[across] = (lo + hi) / 2;
      k.ruin(S.kinds.rampTrim, pos, { width: w, rise: p.size[1], run: p.size[2], ruin: look.ruin ?? D.ruin }, { yaw });
    }
  }

  // ── 便橋與欄杆 ──────────────────────────────────────────

  function bridges(k: K, look: L): void {
    const ruin = look.ruin ?? D.ruin;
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
      k.ruin(S.kinds.girder, [p.pos[0], p.pos[1] + p.size[1] / 2, p.pos[2]], { length: round(Math.max(p.size[0], p.size[2])), width: round(Math.min(p.size[0], p.size[2])), up: rails.length > 0 ? 1.04 : 0.4, down: 0.6, ruin }, x ? {} : { yaw: 90 });
    }
    // 平台邊的欄杆：石欄，缺口用黃銅管補。
    for (const p of k.P) {
      if (p.type !== 'box' || p.flags?.noCollide || p.material !== S.mats.grate || done.has(p.id ?? '') || p.size[1] > 1.05 || Math.min(p.size[0], p.size[2]) > 0.1) continue;
      const x = p.size[0] > p.size[2];
      if (blocked(k, [p.pos[0] - p.size[0] / 2, p.pos[1] - 0.5, p.pos[2] - p.size[2] / 2], [p.pos[0] + p.size[0] / 2, p.pos[1] + 0.6, p.pos[2] + p.size[2] / 2], 0.16)) continue;
      p.flags = { ...p.flags, noRender: true };
      k.ruin(S.kinds.balustrade, [p.pos[0], p.pos[1] - p.size[1] / 2, p.pos[2]], { length: round(Math.max(p.size[0], p.size[2])), height: 1.05, broken: 0.25 }, x ? {} : { yaw: 90 });
    }
  }

  // ── 圓柱 ────────────────────────────────────────────────

  function posts(k: K, look: L): void {
    for (const p of k.P) {
      if (p.type !== 'cylinder' || p.flags?.noCollide || p.flags?.noRender) continue;
      const h = p.size[1];
      if (h < 2.4 || p.size[0] > 1.5 || p.pos[1] - h / 2 > 0.1) continue;
      const r = p.size[0] * 0.72 + 0.05;
      if (blocked(k, [p.pos[0] - r, 0, p.pos[2] - r], [p.pos[0] + r, h, p.pos[2] + r])) {
        p.material = S.mats.trim;
        continue;
      }
      p.flags = { ...p.flags, noRender: true };
      S.post(k, p, h, look);
    }
  }

  // ── 掩體與方塊 ──────────────────────────────────────────

  function blocks(k: K, look: L): void {
    const n = { low: look.shift ?? 0, high: look.shift ?? 0 };
    for (const p of [...k.P]) {
      const id = p.id ?? '';
      if (p.type !== 'box' || p.rot || p.flags?.noCollide || p.flags?.noRender) continue;
      const bottom = p.pos[1] - p.size[1] / 2;
      const params = { width: round(p.size[0]), depth: round(p.size[2]), height: round(p.size[1]) };
      // 貼著生成點、寶物或跑牆面板的方塊：保留原本的方盒，只換成石材。
      const lo = [p.pos[0] - p.size[0] / 2, bottom, p.pos[2] - p.size[2] / 2] as const;
      const up = [p.pos[0] + p.size[0] / 2, bottom + p.size[1], p.pos[2] + p.size[2] / 2] as const;
      const run = k.wallRunSurfaces.some((r) => [0, 2].every((i) => lo[i as 0 | 2] < Math.max(r.a[i as 0 | 2], r.b[i as 0 | 2]) + 0.7 && up[i as 0 | 2] > Math.min(r.a[i as 0 | 2], r.b[i as 0 | 2]) - 0.7) && up[1] > r.a[1] && lo[1] < r.a[1] + r.height);
      const dress = S.block(k, p, look);
      if (!dress) continue;
      if (!dress.always && (run || blocked(k, lo, up, 0.1))) {
        p.material = p.material === 'cover' ? S.mats.deck : p.material === S.mats.rail ? S.mats.trim : p.material;
        continue;
      }
      p.flags = { ...p.flags, noRender: true };
      const [kind, extra] = dress.make(n);
      k.ruin(kind, [p.pos[0], round(bottom), p.pos[2]], { ...params, ...extra });
    }
    towers(k, look);
    // 剩下的零星鋼件用同一個材質，少一次繪製。
    for (const p of k.P) if (!p.flags?.noCollide && p.material === 'cityTrim') p.material = S.mats.rail;
  }

  /** 房間裡的塔：四面立面、頂上的鐘樓（塔頂還站得上去，底下是空的）。 */
  function towers(k: K, look: L): void {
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
        const depth = run ? D.run : 0.3;
        const n = Math.max(1, Math.round(width / 9));
        // 轉角的束柱不超出塔身。
        const usable = width - 1.9;
        for (let i = 0; i < n; i++) {
          const u = p.pos[a] - usable / 2 + (usable * (i + 0.5)) / n;
          const bw = usable / n;
          const top = h - 1.2;
          const room = top - 3.1 - 2 - (bw - 3.4) / 2 - Math.max(base, 8.5);
          const style = run || bw < 5 || room < 3 ? 'plain' : look.styles[(i + DIRS.indexOf(d)) % look.styles.length]!;
          k.ruin(S.kinds.bay, w === 2 ? [u, y0, face] : [face, y0, u], { style, width: round(bw), height: round(top), base: round(Math.min(base, top - 6)), foot: round(foot), shafts: i === n - 1 ? 'both' : SIDE[d] < 0 ? 'left' : 'right', depth, low: depth, ruin: look.ruin ?? D.ruin }, { yaw: YAW[d] + 180 });
        }
      }
      if (!look.bareTowers?.includes(id)) {
        const size = Math.min(p.size[0], p.size[2]) + 0.5;
        // 牆頂要高過 H：低於 H 的平頂會像站得上去。
        if (size >= 4 && y1 < k.H - 4) k.ruin(S.kinds.gatehead, [p.pos[0], y1, p.pos[2]], { size: round(size), height: round((k.H - y1) * 1.3 + 1.5), open: round(Math.max(4.4, size * 0.95)), ruin: 0.2 }, { overhang: Math.max(3, y1) });
      }
    }
  }

  // ── 地面散布與植被 ──────────────────────────────────────

  function scatter(k: K, look: L): void {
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
    const count = (per: number, k2: number): number => Math.min(D.scatterMax, Math.round(area * per * k2));
    S.scatter(k, look, rng, place, count);
  }

  // ── 跑牆導引線 ──────────────────────────────────────────

  /** 每一段可跑的牆面兩條水平黃銅線：一眼看出哪裡能跑、往哪個方向跑。 */
  function runLines(k: K, solids: readonly Span3[]): void {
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
      for (const f of D.runLines) {
        const pos: [number, number, number] = [0, round(r.a[1] + r.height * f), 0];
        pos[a] = round(mid);
        pos[w] = at;
        k.ruin('runLine', pos, { length: L }, { yaw });
      }
    }
  }

  // ── 路標 ────────────────────────────────────────────────

  /** 每扇門旁一塊刻著箭頭與守序者字形的石板；面板、相鄰的門或轉角擋住時換另一側，都不行就不放。 */
  function waymarks(k: K): void {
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
        const at: Vec3Tuple = a === 0 ? [q, y, plane] : [plane, y, q];
        if (S.waySafe && blocked(k, at.map((v, j) => v - (j === 1 ? 0 : 0.6)), at.map((v, j) => v + (j === 1 ? 1.4 : 0.6)))) continue;
        // 構件的 +x 在這面牆是沿面座標的哪個方向 → 箭頭要指回門口。
        k.onWall('waymark', c.dir, q, y, { size: 1.1, dir: s * SIDE[c.dir] > 0 ? 180 : 0, glyph: i % 6 });
        return;
      }
    });
  }

  return {
    late: true,
    prepare(k) {
      const kept = k.P.filter((p) => !p.flags?.noCollide || S.keep.test(p.id ?? ''));
      k.P.length = 0;
      k.P.push(...kept);
      for (const p of k.P) {
        const id = p.id ?? '';
        if (p.flags?.noCollide) {
          S.relic?.(p, id);
          continue;
        }
        const to = S.reskin[p.material as LevelMaterialId];
        if (to) p.material = to === S.mats.rail && (isShell(id) || S.trimIds.test(id)) ? S.mats.trim : to;
      }
      k.labels.length = 0;
    },
    door(k, c) {
      const look = S.look(k);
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
      const depth = !lintel ? 0.1 : jambs ? shallow(k, c.dir, u - r, u + r, c.pos[1], h + 0.8, run ? D.run : 0.36, true) : 0.36;
      k.onWall(S.kinds.portal, c.dir, u, c.pos[1], {
        width: c.width, height: c.height, live: main ? 1 : 0.4, ruin: look.ruin ?? D.ruin,
        ...(depth < 0.36 ? { depth } : {}), ...(!lintel ? { trim: 0.3 } : corner ? { trim: 0.88 } : {}), ...(jambs ? {} : { jambs }), ...(lintel ? {} : { lintel }),
      });
    },
    wall(k, dir) {
      const look = S.look(k);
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
        const n = want ?? Math.max(1, Math.round(w / D.bay), Math.ceil(w / D.bayMax));
        for (let i = 0; i < n; i++) cells.push({ u0: a + (w * i) / n, u1: a + (w * (i + 1)) / n });
      };
      for (const { c, u } of opens) {
        // 大門格以門為中心：靠近轉角時兩側一起縮。
        const pad = c.width / 2 + (c.spec === 'gate' ? D.gatePad : D.doorPad) / 2;
        const reach = Math.min(pad, u - cur, hi - u);
        fill(cur, u - reach);
        cells.push({ u0: u - reach, u1: u + reach, door: c });
        cur = u + reach;
      }
      fill(cur, hi);
      // 構件的 +x 方向和沿面座標相反的牆，兩格共用的束柱在另一側。
      let styled = ORDER[dir] + (look.shift ?? 0);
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
        k.onWall(S.kinds.bay, dir, (q.u0 + q.u1) / 2, 0, {
          style, width: round(width), height: round(height), base: round(style === 'plain' ? Math.min(base, height - 6) : base), foot: round(foot),
          shafts: q.door && width < q.door.width + 3 ? 'none' : last ? 'both' : SIDE[dir] > 0 ? 'left' : 'right',
          depth: shallow(k, dir, q.u0 - 1.3, q.u1 + 1.3, 8.2, k.H, runs ? D.run : D.depth, true), low: shallow(k, dir, q.u0 - 1.3, q.u1 + 1.3, 0, 12, runs ? D.run : D.depth, true), ruin: look.ruin ?? D.ruin,
        });
      });
    },
    crown(k, dir) {
      const look = S.look(k);
      for (const s of look.crown[dir] ?? []) crownPiece(k, dir, s, look.crownRuin ?? 0.55);
    },
    column(k, p) {
      const capBox = k.P.find((q) => q.id === `${p.id}-cap`);
      const cap = capBox && capBox.type === 'box' ? capBox.size[1] : 0;
      if (capBox && capBox.type === 'box') capBox.flags = { ...capBox.flags, noRender: true };
      k.ruin(S.kinds.pier, [p.x, 0, p.z], { width: p.w, height: p.h, cap, flare: capBox && capBox.type === 'box' ? round((capBox.size[0] - p.w) / 2) : 0.2, style: S.look(k).pier ?? 'cluster', ...(S.look(k).slim?.includes(p.id) ? { skin: 0.08 } : {}) });
    },
    hero(k) {
      S.look(k).hero(k);
    },
    ground(k) {
      const look = S.look(k);
      look.ground(k);
      scatter(k, look);
    },
    finish(k) {
      const look = S.look(k);
      const solids = solidsIn(k);
      decks(k, solids, look);
      ramps(k, look);
      bridges(k, look);
      posts(k, look);
      blocks(k, look);
      S.nature?.(k, look, solids);
      runLines(k, solids);
      waymarks(k);
      const s = look.sign;
      if (s) k.sign(s.text, s.sub, [...s.pos], s.yaw, Math.min(1.2, s.height), s.color);
      S.after?.(k, look);
    },
  };
}
