// 穹頂花園的房間主題「聖林」（M7-12）：通則在 dress/theme.ts，這裡只寫這一區的材質、構件種類、植物與機關的外殼；每間的主角、輪廓與地面在 looks.ts。
// 顏色分工：牆是淺的暖石（敵人背後亮），苔與葉偏灰偏黃；樹幹、巨根是最深的褐色；腐蝕的亮黃綠不出現在植物上。花是紫與白、花粉是淡金。
import type { LevelPrimitive, Vec3Tuple } from '@/world/LevelData';
import type { ConnectorDir, RoomKitConfig } from '@/world/rooms/RoomFormat';
import { GardenKit, type TreeMark } from '@/world/rooms/domeGarden/kit';
import { GARDEN_LOOKS, type GroveLook } from '@/world/rooms/domeGarden/looks';
import { DIRS, YAW, blocked, innerSpan, round, wallSpot, type Span3 } from '@/world/rooms/dress/space';
import { DRESS, dressTheme } from '@/world/rooms/dress/theme';
import type { RoomTheme } from '@/world/rooms/theme';

const GROVE = {
  /** 每 100 m² 地面幾片：短草（走道，高 lawn）、高草與花（牆邊，高 bank）、落葉。 */
  lawn: 0.55,
  bank: 0.6,
  litter: 0.5,
  /** 草高（m）：走道 ≤ 0.15、其他 ≤ 0.35（蟎雷高 0.55 m，草叢旁要看得到）。 */
  lawnHeight: 0.13,
  bankHeight: 0.33,
  /** 牆腳苔堆：每 100 m² 幾堆；高 ≤ 0.15 m 的貼地物不算凸出。 */
  moss: 1.2,
  mossHeight: 0.13,
  /** 牆頂垂下的藤：每面牆每幾公尺一片。 */
  ivy: 7,
};

/** 房間的設定；大樹、樹樁由主角自己畫。 */
export function groveLookOf(k: GardenKit): GroveLook {
  const key = k.id.replace(/^dome-/, '');
  const l = GARDEN_LOOKS[key];
  if (!l) throw new Error(`穹頂花園的房間「${k.id}」沒有外觀設定（looks.ts）`);
  return { pier: 'trunk', ...l };
}

/** 編寫工具：穹頂花園專屬房用（共用房型在 shared/themes.ts 套同一個主題）。 */
export function gardenKit(id: string, size: readonly [number, number, number], cfg?: RoomKitConfig): GardenKit {
  return new GardenKit(id, [...size], cfg, GROVE_THEME);
}

const PLANTS = ['mixed', 'fern', 'violet', 'mixed', 'white'] as const;
const HANG = ['vine', 'moss', 'wisteria'] as const;

/** 這裡的草最多多高：重要地點的淨空範圍、可跑的牆面旁邊只留貼地的短草。 */
function grassAt(k: GardenKit, x: number, z: number, r: number, y = 0): number {
  const run = k.wallRunSurfaces.some((w) => x + r > Math.min(w.a[0], w.b[0]) - 0.6 && x - r < Math.max(w.a[0], w.b[0]) + 0.6 && z + r > Math.min(w.a[2], w.b[2]) - 0.6 && z - r < Math.max(w.a[2], w.b[2]) + 0.6);
  return run || blocked(k, [x - r, y + 0.16, z - r], [x + r, y + 0.5, z + r]) ? GROVE.lawnHeight : GROVE.bankHeight;
}

/** 離抓鉤點 2 m 以內、或在重要地點的淨空範圍裡：不垂東西。 */
function taken(k: GardenKit, min: Vec3Tuple, max: Vec3Tuple): boolean {
  if (blocked(k, min, max)) return true;
  return k.grappleAnchors.some((g) => Math.hypot(...[0, 1, 2].map((i) => Math.max(min[i]! - g.pos[i]!, 0, g.pos[i]! - max[i]!))) < 2.1);
}

/** 樹冠：不蓋到可跑的牆面，也離抓鉤點夠遠。旁邊是跑牆面的長高一點，樹冠在牆面的上方。 */
function crownOf(k: GardenKit, t: TreeMark): { height: number; crown: number; vines: boolean } {
  const near = k.wallRunSurfaces.filter((w) => {
    const dx = Math.max(Math.min(w.a[0], w.b[0]) - t.x, 0, t.x - Math.max(w.a[0], w.b[0]));
    const dz = Math.max(Math.min(w.a[2], w.b[2]) - t.z, 0, t.z - Math.max(w.a[2], w.b[2]));
    return Math.max(dx, dz) < t.r * 1.2 + 1.4 && w.a[1] < t.y + t.h + t.ch && w.a[1] + w.height > t.y;
  });
  const top = Math.max(-Infinity, ...near.map((w) => w.a[1] + w.height));
  const height = Math.max(t.h, Math.min(top + t.ch * 0.9 + 1.2 - t.y, k.H - 2));
  let r = t.r;
  const [y0, y1] = [t.y + height - t.ch, t.y + height + t.ch];
  for (const g of k.grappleAnchors) if (g.pos[1] > y0 - 2 && g.pos[1] < y1 + 2) r = Math.min(r, (Math.hypot(g.pos[0] - t.x, g.pos[2] - t.z) - 2.1) / 1.3);
  return { height: round(height), crown: round(Math.max(0.6, r)), vines: near.length === 0 };
}

function hide(k: GardenKit, id: string): LevelPrimitive | undefined {
  const p = k.P.find((q) => q.id === id);
  if (p) p.flags = { ...p.flags, noRender: true };
  return p;
}

/** 溫室艙（石座＋玻璃＋頂環）→ 被植物擠破的鋼肋艙：外形剛好是同一個圓柱。look.bare 的由主角自己畫。 */
function pods(k: GardenKit, look: GroveLook): void {
  for (const id of k.pods) {
    const base = hide(k, id);
    hide(k, `${id}-glass`);
    const cap = hide(k, `${id}-cap`);
    if (!base || base.type !== 'cylinder' || cap?.type !== 'cylinder' || look.bare?.includes(id)) continue;
    const y0 = base.pos[1] - base.size[1] / 2;
    const h = cap.pos[1] + cap.size[1] / 2 - y0;
    k.ruin('greenPod', [base.pos[0], round(y0), base.pos[2]], { dia: base.size[0], height: round(h), cap: cap.size[1], flare: round((cap.size[0] - base.size[0]) / 2) });
  }
}

/** 牆頂垂下的藤：每面牆分幾格，避開門、跑牆面、平台與主角（look.bareWalls）。 */
function ivy(k: GardenKit, look: GroveLook, solids: readonly Span3[]): void {
  let n = look.shift ?? 0;
  for (const d of DIRS) {
    if (look.bareWalls?.includes(d)) continue;
    const [lo, hi] = innerSpan(k, d);
    const cells = Math.max(1, Math.round((hi - lo) / (GROVE.ivy / (look.ivy ?? 1))));
    for (let i = 0; i < cells; i++) {
      n++;
      const w = 4.6 + (n % 3) * 1.1;
      const u = round(lo + ((hi - lo) * (i + 0.28 + 0.44 * ((n * 0.618034) % 1))) / cells);
      const drop = 1.6 + (n % 4) * 0.5;
      const h = Math.min(k.H * 0.36, 5 + (n % 3) * 2.2);
      const top = k.H - 0.7;
      if (!wallSpot(k, d, u, w / 2 + 0.3, top - h - drop, top, solids)) continue;
      k.onWall('ivy', d, u, top, { width: w, height: round(h), dense: 1.5, hang: look.hang ?? HANG[n % HANG.length]!, drop }, { minor: n % 2 === 0 });
    }
  }
}

const DRESSED: RoomTheme<GardenKit> = dressTheme<GardenKit, GroveLook>({
  tune: DRESS,
  look: groveLookOf,
  reskin: {
    cityFacade: 'groveWall', cityHall: 'groveWall',
    cityRunWall: 'groveRun',
    cityTerrace: 'groveDeck',
    cityGlass: 'groveGrate',
    cityPlanter: 'ruinStoneGarden', trimStone: 'ruinStoneGarden',
    cityTrim: 'groveRail',
  },
  keep: /^(vine-|spore-|mover-|grapple|car-\d|carriage|track|supply)/,
  relic(p, id) {
    if (/^track/.test(id)) p.material = p.material === 'trimBrass' ? 'trimBrass' : 'groveRail';
    else if (p.material === 'cityTerrace') p.material = 'groveDeck';
  },
  mats: { deck: 'groveDeck', grate: 'groveGrate', rail: 'groveRail', trim: 'groveTrim' },
  trimIds: /-(crown|cap)$|^arch-|^sky-beam|^truss|^roof-beam|^proscenium|-ring$/,
  kinds: { portal: 'groveGate', bay: 'groveBay', pier: 'grovePier', dado: 'groveDado', rampTrim: 'rampTrim', girder: 'girder', balustrade: 'balustrade', gatehead: 'groveCap', arcade: 'arcade' },
  waySafe: true,
  post(k, p, h, look) {
    // 旁邊就是生成點：只換材質，不加外形。
    const pad = p.size![0] / 2 + 0.55;
    if (blocked(k, [p.pos[0] - pad, 0, p.pos[2] - pad], [p.pos[0] + pad, h, p.pos[2] + pad])) {
      p.flags = { ...p.flags, noRender: false };
      p.material = 'groveTrim';
      return;
    }
    const root = p.material === 'gardenBark';
    k.ruin('grovePost', [p.pos[0], round(p.pos[1] - h / 2), p.pos[2]], { height: round(h), dia: p.size![0], style: root ? 'root' : h > 6 ? 'vine' : look.column ?? 'plain' });
  },
  block(k, p: LevelPrimitive, look) {
    const id = p.id ?? '';
    if (p.type !== 'box') return null;
    const h = p.size[1];
    if (k.shelves.has(id)) return { make: () => ['seedRack', { style: 'rack' }] };
    if (h > 1.5 || !(p.material === 'ruinStoneGarden' || p.material === 'cover' || /^supply/.test(id))) return null;
    // 離生成點太近的掩體只換材質，不加外框。
    const [x, y, z] = p.size.map((v) => v / 2 + 0.17) as [number, number, number];
    if (blocked(k, [p.pos[0] - x, p.pos[1] - y, p.pos[2] - z], [p.pos[0] + x, p.pos[1] + y + 0.4, p.pos[2] + z])) return null;
    if (p.material === 'cover') return { make: (n) => ['planter', { style: 'log', plant: n.low++ % 2 ? 'fern' : 'white' }] };
    if (/^supply/.test(id)) return { make: () => ['planter', { style: 'trough', plant: 'fern' }] };
    return { make: (n) => ['planter', { style: 'bed', plant: look.plants?.[n.low % look.plants.length] ?? PLANTS[n.low++ % PLANTS.length]! }] };
  },
  crown(k, d, s, [u0, u1], ruin) {
    if (s.kind !== 'canopy' && s.kind !== 'ribs' && s.kind !== 'roots') return false;
    const w = (k.along(d) === 'x' ? k.hz : k.hx) - k.t / 2;
    const u = round((u0 + u1) / 2);
    const pos: Vec3Tuple = d === 'N' ? [u, k.H, -w] : d === 'S' ? [u, k.H, w] : d === 'W' ? [-w, k.H, u] : [w, k.H, u];
    k.ruin('groveCrown', pos, { type: s.kind, length: round(Math.abs(u1 - u0)), height: s.height, depth: k.t, ruin }, { yaw: YAW[d] });
    return true;
  },
  scatter(k, look, rng, place, count) {
    const g = look.grass ?? 1;
    place(count(GROVE.bank, g), 1.5, 0.92, (x, z, i) => k.ruin('meadow', [x, 0, z], { width: 3, depth: 2.6, height: grassAt(k, x, z, 2), dense: 2.7, bloom: i % 3 === 0 ? 0.45 : 0.16, kind: i % 2 ? 'fern' : 'mixed' }, { minor: i % 3 === 2, yaw: rng.int(0, 11) * 30 }));
    place(count(GROVE.lawn, g), 1.7, 0.25, (x, z, i) => k.ruin('meadow', [x, 0, z], { width: 3.4, depth: 3, height: GROVE.lawnHeight, dense: 2.2, bloom: 0, kind: 'grass' }, { minor: i % 2 === 1, yaw: rng.int(0, 11) * 30 }));
    place(count(GROVE.litter, look.litter ?? 1), 1.5, 0.35, (x, z, i) => k.ruin('meadow', [x, 0, z], { width: 3.6, depth: 3.2, height: 0.05, dense: 1.1, bloom: 0, kind: 'litter' }, { minor: i % 2 === 1, yaw: rng.int(0, 11) * 30 }));
    place(count(0.3, look.rubble ?? 1), 1.7, 0.7, (x, z, i) => k.ruin('rubble', [x, 0, z], { radius: rng.range(0.6, 1.2), height: 0.14, count: rng.int(4, 7) }, { minor: i % 2 === 1 }));
  },
  nature(k, look, solids) {
    for (const t of k.trees) if (!look.bare?.includes(t.id)) {
      k.ruin('sacredTree', [t.x, t.y, t.z], { ...crownOf(k, t), dia: t.d, trunk: round(t.h - t.ch * 0.2), crownHeight: round(t.ch), leaf: t.leaf, root: t.y > 0 ? 0 : 0.3 });
    }
    pods(k, look);
    for (const z of k.sporeClouds) {
      // 菌叢放滿判定圈；圈裡有重要地點的，改放在旁邊的一小叢。
      const [x, y, zz] = z.pos;
      const free = (cx: number, cz: number, r: number): boolean => !blocked(k, [cx - r, y + 0.16, cz - r], [cx + r, y + 0.4, cz + r]);
      const R = round(z.radius - 0.12);
      if (free(x, zz, R)) k.ruin('fungusBed', [x, y, zz], { radius: R });
      else for (let i = 0; i < 8; i++) {
        const [cx, cz] = [x + Math.cos((i * Math.PI) / 4) * R * 0.5, zz + Math.sin((i * Math.PI) / 4) * R * 0.5];
        if (!free(cx, cz, R * 0.5)) continue;
        k.ruin('fungusBed', [round(cx), y, round(cz)], { radius: round(R * 0.5) });
        break;
      }
    }
    k.hangs.filter((h) => !taken(k, [h.x - h.w / 2 - 0.7, h.y0, h.z - h.d / 2 - 0.7], [h.x + h.w / 2 + 0.7, h.y1 + 0.2, h.z + h.d / 2 + 0.7])).forEach((h, i) => k.ruin('hanging', [h.x, h.y1, h.z], { width: h.w, depth: h.d, drop: round(h.y1 - h.y0), count: h.n, leaf: look.hang ?? HANG[(i + (look.shift ?? 0)) % HANG.length]! }, { minor: i % 3 === 2 }));
    k.ferns.forEach((f, i) => k.ruin('meadow', [f.x, f.y, f.z], { width: round(f.r * 2), depth: round(f.r * 2), height: grassAt(k, f.x, f.z, f.r + 0.4, f.y), dense: 4, bloom: i % 2 ? 0.35 : 0.1, kind: 'fern' }));
    for (const [i, r] of (look.roots ?? []).entries()) {
      const h = r.height ?? k.H;
      k.onWall('rootWall', r.dir, r.u, r.y ?? 0, { width: r.width, height: h, count: r.count ?? Math.max(2, Math.round(r.width / 1.6)), thick: r.thick ?? 0.42, ...(r.depth ? { depth: r.depth } : {}), leaf: r.leaf ?? 1 }, { minor: i > 1 });
    }
    const vault = look.noVault ? null : (k.vaultAt ?? (look.vault ? { y0: round(k.H * 0.62), spacing: 8 } : null));
    if (vault) {
      const { y0, spacing } = vault;
      const L = (k.hz - k.t) * 2 - 0.4;
      k.ruin('greenVault', [0, y0, 0], { width: round((k.hx - k.t) * 2 - 0.3), rise: round(k.H - 0.7 - y0), length: round(L), bays: Math.max(1, Math.round(L / spacing)), ruin: look.vaultRuin ?? 0.42 });
    }
    ivy(k, look, solids);
    // 牆腳的苔堆。
    const want = Math.min(12, Math.round(((k.size[0] * k.size[2]) / 100) * GROVE.moss * (look.moss ?? 1)));
    let n = 0;
    for (let i = 0; i < want * 4 && n < want; i++) {
      const d = DIRS[i % 4] as ConnectorDir;
      const [lo, hi] = innerSpan(k, d);
      const L = 2.6 + ((i * 7) % 5) * 0.8;
      // 黃金比例的步進：均勻又不成排，不用亂數。
      const u = lo + L / 2 + 0.3 + (((i * 0.618034 + DIRS.indexOf(d) * 0.29) % 1) * (hi - lo - L - 0.6));
      if (!wallSpot(k, d, u, L / 2, 0, 1.2, solids)) continue;
      const g = k.inner(d) * (1 - 0.6 / Math.abs(k.inner(d)));
      const tall = (k.along(d) === 'x' ? grassAt(k, u, g, L / 2) : grassAt(k, g, u, L / 2)) > 0.15;
      k.onWall('mossMound', d, round(u), 0, { length: L, depth: 1.1, height: GROVE.mossHeight, grass: tall ? GROVE.bankHeight : 0.12 }, { minor: n % 3 === 2 });
      n++;
    }
  },
});

export const GROVE_THEME: RoomTheme<GardenKit> = {
  ...DRESSED,
  prepare(k, key) {
    DRESSED.prepare!(k, key);
    // 樹幹由樹的構件畫：先收起來，才不會被當成一般的圓柱。
    for (const t of k.trees) hide(k, t.id);
  },
};
