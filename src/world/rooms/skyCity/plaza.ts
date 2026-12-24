// 天穹廣場的外觀（M7-05 樣板房間）：持環者的前庭。朝聖者從南門走向北側的巨門，門後就是神像；晶格時代改成轉運廣場，
// 崩解時神像手上的星盤環斷了一段，砸進廣場中央的水池。
// - 這裡只換外觀：有碰撞的方塊只換材質（表面種類與旗標相同）或設成不畫，再用構件套在外面；碰撞、導航與任務雜湊不變。
// - 由外殼到細節的順序：牆面材質與立面 → 巨門 → 高台、軌道、便橋 → 星盤環與水池 → 地面 → 掩體 → 導引與植被。
// - 破損度與數量在 plazaConfig.ts；整理成通則的檢查表在 docs/plans/M7-05-hero-room.md。
import { Rng, hashSeed } from '@/core/Rng';
import type { LevelMaterialId } from '@/world/MaterialDefs';
import type { ConnectorDir } from '@/world/rooms/RoomFormat';
import { SIGN, type RoomKit } from '@/world/rooms/RoomKit';
import { PLAZA_CONFIG, PLAZA_DAMAGE, type PlazaDamageParams } from '@/world/rooms/skyCity/plazaConfig';

/** 立面的一格：沿面座標 u0–u1、樣式、窗洞與束柱從多高開始。 */
interface Bay {
  u: readonly [number, number];
  style: 'window' | 'relief' | 'lattice' | 'patched' | 'portal' | 'plain';
  base?: number;
  foot?: number;
  low?: number;
}

/** 四面牆的分格：每面都有神殿、晶格、修補三個時代。lattice 的數量再由破損度增減。 */
const FACADE: Record<ConnectorDir, readonly Bay[]> = {
  N: [
    { u: [-27, -17.1], style: 'window' },
    { u: [-17.1, -7.2], style: 'relief' },
    { u: [-7.2, 7.2], style: 'portal', base: 11 },
    { u: [7.2, 17.1], style: 'patched' },
    { u: [17.1, 27], style: 'lattice' },
  ],
  S: [
    { u: [-27, -17.1], style: 'patched', base: 9.5 },
    { u: [-17.1, -7.2], style: 'window', base: 9.5 },
    { u: [-7.2, 7.2], style: 'portal', base: 11 },
    { u: [7.2, 17.1], style: 'window', base: 9.5 },
    { u: [17.1, 27], style: 'relief', base: 9.5 },
  ],
  W: [
    { u: [-27, -16], style: 'lattice' },
    { u: [-16, -4], style: 'portal', base: 15, foot: 6 },
    { u: [-4, 6.3], style: 'relief', base: 6, foot: 6 },
    { u: [6.3, 16.4], style: 'window', base: 6, foot: 6 },
    { u: [16.4, 27], style: 'patched' },
  ],
  E: [
    { u: [-27, -17], style: 'window' },
    { u: [-17, -6.5], style: 'patched', base: 4, foot: 4 },
    { u: [-6.5, 4], style: 'window' },
    { u: [4, 16], style: 'portal', base: 9 },
    { u: [16, 27], style: 'lattice' },
  ],
};

/** 高處的破口先從這幾格開始（重損時依序加上）。 */
const LATTICE_ORDER: readonly [ConnectorDir, number][] = [['W', 0], ['E', 4], ['N', 4], ['S', 1], ['W', 3], ['E', 0], ['N', 0], ['S', 3]];

/** 沿面座標往構件的 +x 方向走是增加還是減少。 */
const SIDE: Record<ConnectorDir, 1 | -1> = { N: 1, S: -1, W: -1, E: 1 };

/** 換掉有碰撞的方塊的材質；null = 不畫（外面有構件蓋住）。id 以 prefix 開頭的都算。 */
function reskin(k: RoomKit, prefix: string, material: LevelMaterialId | null): void {
  let n = 0;
  for (const p of k.P) {
    if (!p.id?.startsWith(prefix) || p.flags?.noCollide) continue;
    if (material) p.material = material;
    else p.flags = { ...p.flags, noRender: true };
    n++;
  }
  if (n === 0) throw new Error(`天穹廣場：找不到方塊「${prefix}」`);
}

/** 拿掉沒有碰撞的舊裝飾（牆面浮雕、收邊、車燈……）；keep 回傳 true 的留下。 */
function strip(k: RoomKit, keep: (id: string, material: string) => boolean): void {
  const kept = k.P.filter((p) => !p.flags?.noCollide || keep(p.id ?? '', p.material));
  k.P.length = 0;
  k.P.push(...kept);
}

export function dressPlaza(k: RoomKit): void {
  const D = PLAZA_DAMAGE[PLAZA_CONFIG.damage] ?? PLAZA_DAMAGE.medium;
  const rng = new Rng(hashSeed('city-plaza:dress'));
  // 舊裝飾只留：水面與池底、綠籬、抓鉤點的碎晶、車身。
  strip(k, (id) => /^(pool-tile|pool-water|hedge|grapple|car)/.test(id));
  shellDress(k, D);
  gate(k, D);
  terraces(k, D);
  rails(k);
  bridge(k, D);
  astrolabe(k, D);
  ground(k, D, rng);
  covers(k);
  greenery(k, D, rng);
  signs(k);
}

// ── 外殼 ────────────────────────────────────────────────

function shellDress(k: RoomKit, D: PlazaDamageParams): void {
  for (const p of ['wall-', 'lintel-', 'sill-']) reskin(k, p, 'templeWall');
  reskin(k, 'cornice-', 'templeTrim');
  reskin(k, 'run-', 'templeRun');
  const lattice = new Set(LATTICE_ORDER.slice(0, D.lattice).map(([d, i]) => `${d}${i}`));
  for (const d of ['N', 'S', 'W', 'E'] as const) {
    FACADE[d].forEach((b, i) => {
      const last = i === FACADE[d].length - 1;
      let style = b.style;
      if (style !== 'portal') style = lattice.has(`${d}${i}`) ? 'lattice' : style === 'lattice' ? 'window' : style;
      k.onWall('bay', d, (b.u[0] + b.u[1]) / 2, 0, {
        style,
        width: b.u[1] - b.u[0],
        height: 28.4,
        base: b.base ?? 0,
        foot: b.foot ?? 0,
        // 相鄰兩格共用一根束柱。
        shafts: last ? 'both' : SIDE[d] > 0 ? 'left' : 'right',
        low: b.low ?? 0.34,
        ruin: D.facade,
      });
    });
  }
  // 四個門：主路線（南北）的晶紋整條亮，支線只亮中段。
  for (const c of k.connectors) {
    const main = c.spec === 'gate';
    k.onWall('portal', c.dir, c.dir === 'N' || c.dir === 'S' ? c.pos[0] : c.pos[2], c.pos[1], { width: c.width, height: c.height, live: main ? 1 : 0.4, ruin: D.facade });
  }
  // 牆頂：西側最高（連續拱），南側中等、東側最低（太陽從東南來），北側留給巨像。四面高低都不同，沒有一條平的天際線。
  const r = D.crown;
  k.crown('W', -27, -21, { height: 5, ruin: r });
  k.ruin('arcade', [-27.5, k.H, -3], { length: 34, height: 13, bays: 4, depth: 1.1, ruin: r, open: 0.68 }, { yaw: 90 });
  k.crown('W', 14, 21, { height: 7, ruin: Math.min(1, r + 0.2), type: 'slab' });
  k.ruin('gatehead', [-24.6, k.H, 24.6], { size: 6.4, height: 14, open: 7, ruin: r }, { yaw: 180 });
  k.ruin('arcade', [-9, k.H, 27.5], { length: 22, height: 8.5, bays: 3, depth: 1, ruin: Math.min(1, r + 0.1), open: 0.7 }, { yaw: 180 });
  k.crown('S', 3, 9, { height: 4, ruin: r });
  k.crown('E', -27, -14, { height: 6.5, ruin: r });
  k.crown('E', -14, 4, { type: 'merlon', height: 2.6, ruin: r });
  k.crown('N', -27, -17.5, { height: 7, ruin: r });
  k.crown('N', 18.5, 27, { height: 9, ruin: r, type: 'slab' });
  k.crown('N', -9, 9, { type: 'rebar', height: 1.8, ruin: r });
  // 東南角跨在兩面牆之間的斷拱：太陽從拱洞射進來，照在中央的星盤上。
  k.arch([18.6, k.H, 18.6], { span: 21, leg: 4.5, thick: 1.8, depth: 2, state: 'broken', gap: 34, stones: 15 }, { yaw: 45, beam: { length: 42, strength: 1.5 } });
}

// ── 巨門 ────────────────────────────────────────────────

function gate(k: RoomKit, D: PlazaDamageParams): void {
  for (const [id, x, face] of [['tower-w', -13, -1], ['tower-e', 13, 1]] as const) {
    reskin(k, `${id}-crown`, 'templeTrim');
    reskin(k, id, 'templeWall');
    reskin(k, `${id}-crown`, 'templeTrim');
    // 四面：朝廣場與背面是壁龕，外側素面；內側可跑牆，只有很淺的束柱。
    for (const [yaw, dx, dz, style] of [[0, 0, 3, 'window'], [180, 0, -3, 'plain'], [90 * face, 3 * face, 0, 'plain'], [-90 * face, -3 * face, 0, 'plain']] as const) {
      const inside = yaw === -90 * face && dz === 0;
      k.ruin('bay', [x + dx, 0, -15 + dz], { style, width: 5, height: 21.1, base: 11.5, depth: 0.3, low: inside ? 0.18 : 0.3, ruin: D.facade }, { yaw });
    }
    // 22 m 以上：四面開拱的鐘樓，總高 38 m。塔頂還是站得上去，所以底下是空的。
    k.ruin('gatehead', [x, 22, -15], { size: 6.5, height: id === 'tower-w' ? 17 : 15, open: 8, ruin: D.crown }, { yaw: face > 0 ? 0 : 180, overhang: 22 });
  }
  // 兩座塔之間的斷拱：巨像的畫框；第二道光從這裡打在北門。
  k.arch([0, 30.6, -15], { span: 19.4, leg: 0, thick: 2, depth: 3.2, state: 'broken', gap: 62, stones: 17 }, { beam: { length: 44, strength: 1.2 } });
}

// ── 高台 ────────────────────────────────────────────────

function terraces(k: RoomKit, D: PlazaDamageParams): void {
  reskin(k, 'terrace-', 'templeDeck');
  reskin(k, 'ramp-', 'templeDeck');
  // 西高台：6 m 高的基壇。
  k.ruin('dado', [-16, 0, -6.6], { length: 30.8, height: 6, panels: 6, ruin: D.facade }, { yaw: 90 });
  k.ruin('dado', [-21.5, 0, 16], { length: 10.6, height: 6, panels: 2, ruin: D.facade }, { yaw: 0 });
  k.ruin('dado', [-21.5, 0, -22], { length: 10.6, height: 6, panels: 2, ruin: D.facade }, { yaw: 180 });
  // 東平台：樓板側緣與兩根短柱。
  k.ruin('dado', [16, 3.4, -13.5], { length: 16.8, height: 0.6, panels: 5, ruin: D.facade }, { yaw: -90 });
  k.ruin('dado', [21.5, 3.4, -2], { length: 10.8, height: 0.6, panels: 3, ruin: D.facade }, { yaw: 0 });
  for (const z of [-18, -11]) k.column([16.6, 0, z], { height: 3.4, dia: 0.6, taper: 0.05, patched: false });
  k.ruin('rampTrim', [-10, 0, 12], { width: 6, rise: 6, run: 12, ruin: D.facade }, { yaw: 90 });
  k.ruin('rampTrim', [12.5, 0, -6], { width: 5, rise: 4, run: 8, ruin: D.facade }, { yaw: -90 });
}

// ── 軌道與便橋 ──────────────────────────────────────────

function rails(k: RoomKit): void {
  reskin(k, 'rail-s-beam', 'templeTrim');
  reskin(k, 'rail-s-pylon', null);
  reskin(k, 'rail-high-beam', 'templeRail');
  for (const p of k.P) if (p.id?.startsWith('rail-s-pylon')) k.column([p.pos[0], 0, p.pos[2]], { height: 13, dia: 1.1, taper: 0.02, type: 'cluster' });
}

function bridge(k: RoomKit, D: PlazaDamageParams): void {
  reskin(k, 'sky-deck', 'templeGrate');
  reskin(k, 'sky-beam', 'templeRail');
  reskin(k, 'sky-rail', null);
  k.ruin('girder', [0, 12, -15], { length: 20, width: 3.2, up: 1.04, down: 0.6, ruin: D.facade });
  // 掛在桁架外側的破旗（朝南兩面、朝北一面）。
  for (const [x, z, yaw, w, l] of [[-6.6, -13.36, 0, 2.2, 5.5], [5.4, -13.36, 0, 1.7, 4.2], [-4.6, -16.64, 180, 2, 4.6]] as const) k.ruin('banner', [x, 11.9, z], { width: w, length: l, tear: D.cloth }, { yaw });
}

// ── 星盤環與水池 ────────────────────────────────────────

function astrolabe(k: RoomKit, D: PlazaDamageParams): void {
  const shard = k.P.find((p) => p.id === 'sculpture-shard')!;
  reskin(k, 'sculpture-shard', null);
  reskin(k, 'sculpture-base', 'ruinStoneSky');
  reskin(k, 'pool-rim', 'ruinStoneSky');
  k.ruin('ringShard', shard.pos, { radius: 12, arc: 67, live: true }, { rot: shard.rot, overhang: 3 });
  // 砸進來時震裂的底座與池底碎塊。
  k.ruin('rubble', [1.9, 0.02, 1.4], { radius: 1.6, height: 0.34, count: 9 });
  k.ruin('rubble', [-2.2, 0.02, -1.2], { radius: 1.4, height: 0.3, count: 7 });
  // 池緣：晶紋帶與磨損的階狀石邊，高度不變。
  for (const [x, z, len, yaw] of [[0, 6, 16, 0], [0, -6, 16, 180], [8, 0, 12, 90], [-8, 0, 12, -90]] as const) k.ruin('dado', [x, 0, z], { length: len, height: 0.6, panels: Math.round(len / 4), ruin: D.facade }, { yaw });
}

// ── 地面 ────────────────────────────────────────────────

function ground(k: RoomKit, D: PlazaDamageParams, rng: Rng): void {
  k.ruin('starFloor', [0, 0, 0], { radius: 20, inner: 10.3, damage: D.floor });
  // 從星盤往外放射的裂縫。
  for (let i = 0; i < D.cracks; i++) {
    const a = (i / D.cracks) * 360 + rng.range(-20, 20);
    const len = rng.range(7, 14);
    const r = 9.5 + len / 2;
    const rad = (a * Math.PI) / 180;
    k.ruin('crack', [Math.cos(rad) * r * 1.05, 0.02, -Math.sin(rad) * r], { length: len, width: rng.range(0.16, 0.34), branches: 3 }, { yaw: a });
  }
  // 碎石：沿牆腳與柱腳，走道中間只有幾塊（高度都 ≤ 0.15 m）。
  const spots: [number, number][] = [];
  for (let i = 0; i < D.rubble * 3 && spots.length < D.rubble; i++) {
    const edge = rng.float() < 0.7;
    const x = edge ? rng.sign() * rng.range(21, 26) : rng.range(-15, 15);
    const z = edge ? rng.range(-26, 26) : rng.sign() * rng.range(9, 25);
    const p: [number, number] = rng.float() < 0.5 || !edge ? [x, z] : [z, x];
    if (free(k, p, 1.9)) spots.push(p);
  }
  spots.forEach(([x, z], i) => k.ruin('rubble', [x, 0, z], { radius: rng.range(0.7, 1.5), height: 0.14, count: rng.int(5, 9) }, { minor: i % 2 === 1 }));
}

/** 這個地面點能不能放小東西：避開門口、生成點、掩體與高台。 */
function free(k: RoomKit, [x, z]: readonly [number, number], pad: number): boolean {
  if (k.connectors.some((c) => c.pos[1] < 1 && Math.abs(x - c.pos[0]) < 7 && Math.abs(z - c.pos[2]) < 7)) return false;
  if (k.enemySpawns.some((s) => s.pos[1] < 1 && Math.hypot(x - s.pos[0], z - s.pos[2]) < pad + 1.6)) return false;
  return !k.P.some((p) => p.type !== 'trimesh' && !p.flags?.noCollide && p.pos[1] + p.size[1] / 2 > 0.1 && p.pos[1] - p.size[1] / 2 < 1.5 && Math.abs(x - p.pos[0]) < p.size[0] / 2 + pad * 0.6 && Math.abs(z - p.pos[2]) < p.size[2] / 2 + pad * 0.6);
}

// ── 掩體 ────────────────────────────────────────────────

function covers(k: RoomKit): void {
  const styles: Record<string, string> = { 'cv-1': 'slab', 'cv-2': 'plinth', 'cv-3': 'plinth', 'cv-4': 'slab' };
  for (const [id, style] of Object.entries(styles)) {
    const p = k.P.find((q) => q.id === id)!;
    if (p.type !== 'box') continue;
    reskin(k, id, null);
    k.ruin('reliefBlock', [p.pos[0], p.pos[1] - p.size[1] / 2, p.pos[2]], { width: p.size[0], depth: p.size[2], height: p.size[1], style });
  }
  for (const id of ['pl-1', 'pl-2', 'pl-3']) {
    const p = k.P.find((q) => q.id === id)!;
    if (p.type !== 'box') continue;
    p.flags = { ...p.flags, noRender: true };
    k.ruin('reliefBlock', [p.pos[0], 0, p.pos[2]], { width: p.size[0], depth: p.size[2], height: p.size[1], style: 'basin' });
  }
  // 零星的鋼件（防撞柱、抓鉤點的吊桿）和便橋的鋼樑用同一個材質：少一次繪製。
  for (const p of k.P) if (p.material === 'cityTrim') p.material = 'templeRail';
  // 兩輛車：停了七十年，蒙塵、燈不亮。
  for (const p of k.P) if (p.id?.startsWith('car') && p.flags?.noCollide) p.material = 'templeWreck';
}

// ── 植被 ────────────────────────────────────────────────

function greenery(k: RoomKit, D: PlazaDamageParams, rng: Rng): void {
  // 垂藤：從高台與牆頂往下掛。
  const vines: [number, number, number, number, number, number][] = [
    [-15.98, 5.9, -18.5, 90, 4, 3.4], [-15.98, 5.9, 3.5, 90, 5, 3], [15.98, 3.9, -20, -90, 3, 2.2], [-26.98, 28.6, 21.5, 90, 6, 9], [26.98, 28.6, -22, -90, 6, 8],
    [-22, 28.6, 26.98, 180, 6, 8], [22, 28.6, -26.98, 0, 6, 9], [-26.98, 28.6, -21.5, 90, 7, 10], [21.5, 3.9, -1.98, 0, 5, 2.4],
  ];
  vines.slice(0, D.vines).forEach(([x, y, z, yaw, width, length], i) => k.ruin('vine', [x, y, z], { width, length, count: Math.round(width * 1.2) + 1, bloom: 0 }, { yaw, minor: i > 2 }));
  let n = 0;
  for (let i = 0; i < D.grass * 5 && n < D.grass; i++) {
    const side = rng.sign();
    const along = rng.range(-26, 26);
    const off = rng.range(24.5, 26.4);
    const p: [number, number] = rng.float() < 0.5 ? [side * off, along] : [along, side * off];
    if (!free(k, p, 1.3)) continue;
    k.ruin('grass', [p[0], 0, p[1]], { radius: rng.range(0.5, 1.1), height: rng.range(0.35, 0.6), count: 26 }, { minor: n % 3 !== 0 });
    n++;
  }
}

// ── 看板 ────────────────────────────────────────────────

/** 大看板全部拿掉（區域名稱由進入提示顯示）；只留一面破損的警示牌，字高 0.6 m。 */
function signs(k: RoomKit): void {
  k.labels.length = 0;
  k.sign('結構崩落', '小心落物', [26.85, 3.2, 3.4], -90, 0.6, SIGN.warn);
}
