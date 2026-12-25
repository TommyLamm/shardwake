// 錨點站的裝飾（M7-13）：原本是持環者神殿的觀星室，人搬進來住。全部是 DecorItem（無碰撞、不進導航、不耗遊戲亂數）。
// - 石造（窗櫺、迴廊石拱、柱、壁龕、星圖地面、石盤）是古老的；貨架、置物櫃、工具牆、帆布棚、燈串、吊床是近年搬進來的。
// - 生活物件集中在牆邊與迴廊；大廳地面只有貼平的星圖與聖路。
// - 整站合併成一批（room 0）：大廳兩側開放，站在哪裡都看得到兩翼，分批剔除不到東西，只會多一倍的繪製次數。
import type { DecorItem, Vec3Tuple } from '@/world/LevelData';
import type { RuinParams } from '@/world/ruins/kit';

/** 四個壁龕（Boss 紀念物）：石台頂面中央的牆面位置與朝向；順序 = 市區、冷卻、熔爐、花園。 */
export const HUB_RELICS: readonly { biome: 'skyCity' | 'coolantCore' | 'forgeWorks' | 'domeGarden'; pos: Vec3Tuple; yaw: number }[] = [
  { biome: 'skyCity', pos: [-15.98, 7.76, 4.75], yaw: 90 },
  { biome: 'coolantCore', pos: [15.98, 7.76, 4.75], yaw: -90 },
  { biome: 'forgeWorks', pos: [-15.98, 7.76, -8.25], yaw: 90 },
  { biome: 'domeGarden', pos: [15.98, 7.76, -8.25], yaw: -90 },
];
export const RELIC_NICHE = { width: 2.8, height: 4.4, sill: 0.9 } as const;

/** 倉庫的神龕（碰撞是 Hub.ts 的 locker-0…8）：牆面位置。 */
export const HUB_STASH_NICHE = { width: 2.2, height: 3.6, depth: 1.4 } as const;
export const HUB_STASH_NICHES: readonly Vec3Tuple[] = Array.from({ length: 9 }, (_, i): Vec3Tuple => [-34, 0, 11.6 + i * 2.4 + 1.1]);

/** 工作台與鐵砧的面（重鑄的火花從這裡噴出來）。 */
export const HUB_BENCH: Vec3Tuple = [29, 0.95, 32.4];
export const HUB_ANVIL: Vec3Tuple = [HUB_BENCH[0], HUB_BENCH[1] + 0.6, HUB_BENCH[2]];

/** 月台的門洞（南牆；碰撞仍是整面牆）。 */
export const HUB_DOCK_GATE = { half: 4, height: 7 } as const;

type Extra = Partial<Omit<DecorItem, 'kind' | 'pos' | 'params'>>;

export function hubDecor(): DecorItem[] {
  const D: DecorItem[] = [];
  let seed = 100;
  const add = (kind: string, pos: Vec3Tuple, params: RuinParams = {}, yaw = 0, o: Extra = {}): void => {
    D.push({ kind, params, pos, rot: [0, yaw, 0], seed: seed++, theme: 'station', room: 0, ...o });
  };
  /** 從 a 拉到 b 的燈串。 */
  const bulbs = (a: Vec3Tuple, b: Vec3Tuple, sag: number, count: number): void => {
    const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    add('bulbString', a, { length: Math.round(Math.hypot(dx, dz) * 100) / 100, dy: Math.round(dy * 100) / 100, sag, count }, (Math.atan2(-dz, dx) * 180) / Math.PI);
  };

  // ── 石造層 ──
  add('windowTracery', [0, 0.9, -36], { width: 68, height: 14.6 }, 0, { rot: [-15, 0, 0] });
  add('starFloor', [0, 0, -4.5], { radius: 6, inner: 2.7, damage: 0.18 });
  add('starTable', [0, 0, -4.5], { radius: 2.4, height: 1.05 });
  add('wayFloor', [0, 0, 13.4], { width: 5, length: 22, damage: 0.3 });
  for (const s of [-1, 1] as const) {
    const x = s * 12.6;
    for (const z of [-11, -1, 9, 19]) add('column', [x, 0, z], { type: 'fluted', height: 4.6, dia: 0.86, taper: 0.08, patched: false }, s * 90, { seed: 11 });
    for (const z of [-6, 4, 14]) add('segArch', [x, 4.6, z], { span: 9.3 }, 90, { seed: 12 });
    add('segArch', [x, 4.6, -14.7], { span: 6.5, rise: 0.6 }, 90, { seed: 13 });
  }
  add('girder', [0, 5, -16.3], { length: 24, width: 3.44, up: 0.02, down: 0.75, ruin: 0 }, 0);
  for (const r of HUB_RELICS) add('relicNiche', r.pos, RELIC_NICHE, r.yaw);
  // 觀景台：側牆的星圖、吊著的渾天儀、窗台上的火盆。
  add('starChart', [-34, 7.6, -27], { radius: 3.8, depth: 0.3, live: true }, 90);
  add('starChart', [34, 7.6, -27], { radius: 3.8, depth: 0.3, live: false }, -90);
  add('armillary', [23, 9.4, -27], { radius: 2.7, hang: 2.6 }, 20, { overhang: 5 });
  for (const x of [-30, -18, 18, 30]) add('pedestal', [x, 1.35, -35.8], { height: 0.42, width: 0.6, top: 'brazier' });

  // 捷徑牆：互動色的刻線（往北跑）。
  for (const s of [-1, 1] as const) add('carveLine', [s * 9.59, 2.3, 25.5], { length: 12.6, width: 1, step: 2.1, dir: s }, -s * 90);

  // ── 抵達區：斷裂的月台與抓鉤艇（門外；門洞有格柵與整面的碰撞擋著）──
  add('portal', [0, 0, 34], { width: HUB_DOCK_GATE.half * 2, height: HUB_DOCK_GATE.height, live: 0.5, ruin: 0.3 }, 180);
  add('grille', [0, 0, 33.84], { width: 8, height: 7 }, 180);
  add('dock', [0, -0.02, 34.6], { width: 15, length: 10 });
  add('skiff', [0.4, -0.3, 40], { length: 7.4 }, 18);
  bulbs([-3.8, 6.4, 34.9], [3.8, 6.2, 36.4], 0.7, 9);

  // ── 迴廊：吊燈、燈串與住人的痕跡 ──
  for (const s of [-1, 1] as const) for (const z of [-6, 4, 14]) add('lantern', [s * 12.6, 4.22, z], { drop: 0.35, size: 0.56 }, 0, { seed: 21 });
  bulbs([-15.6, 10.2, 1.5], [15.6, 9.5, 8], 2, 26);
  bulbs([15.6, 9.5, 8], [-15.6, 9.9, 14.5], 2, 26);
  bulbs([-15.6, 9.9, 14.5], [15.6, 9.5, 21], 2, 26);
  add('hammock', [15.95, 7.35, 17.75], { length: 3.4, sag: 0.62 }, -90);
  for (let i = 0; i < 4; i++) add('kidDrawing', [15.97, i % 2 ? 8.95 : 8.75, 15.9 + i * 1.24], { who: i, width: 0.96 }, -90);
  add('washLine', [-15.45, 8.5, 17.75], { length: 5.2, count: 6 }, 90);
  for (const [x, z, k] of [[-15.55, 10.3, 0.9], [-15.6, 11.3, 0.62], [15.6, 11.5, 0.8], [15.55, 20.6, 1], [15.6, 21.5, 0.66], [-15.55, -11.8, 0.85], [15.55, -12.4, 0.95], [-15.6, 20.9, 0.75]] as const) add('potPlant', [x, 5, z], { size: k, leaves: 14 }, 0, { minor: true });
  bulbs([15.7, 7.8, 14.9], [15.7, 7.8, 20.6], 0.35, 8);
  bulbs([-15.7, 9.2, 20.6], [-15.7, 9.2, 14.9], 0.35, 8);

  // ── 西翼北：軍需官 ──
  for (const i of [0, 1, 3]) add('gunRack', [-34, 0, -15 + i * 4.2 + 1.7], { width: 3.4, height: 4.2, depth: 1.4, front: 1.6 }, 90);
  add('statueHead', [-34, 0, -15 + 2 * 4.2 + 1.7], { size: 2.95, depth: 1.6 }, 90);
  add('awning', [-23.1, 3.05, -4], { width: 12.2, depth: 3.7, rise: 0.8, pole: 1.9, rope: 2.6 }, 90);
  for (const z of [-7.6, -0.4]) add('lantern', [-24.6, 3.0, z], { drop: 0.3, size: 0.5 });
  for (const [x, z, s, h] of [[-28.5, -15.5, 1.6, 1.6], [-26.6, -16, 1.2, 1.2], [-28.4, -13.4, 1.2, 1.2], [-30.2, 6.2, 1.6, 1.6], [-28.2, 6.6, 1.4, 1]] as const) add('timberCrate', [x, 0, z], { width: s, depth: s, height: h });
  add('timberCrate', [-28.4, 1.2, -13.4], { width: 1.2, depth: 1.2, height: 1.2 });
  bulbs([-33.6, 6.1, -14], [-17, 6.1, -14], 0.9, 14);
  bulbs([-33.6, 6.1, 4.6], [-17, 6.1, 5.4], 0.9, 14);

  // ── 西翼南：倉庫 ──
  for (const p of HUB_STASH_NICHES) add('stashNiche', p, HUB_STASH_NICHE, 90, { seed: 31 });
  add('timberCrate', [-30.6, 0, 32.2], { width: 2, depth: 2.4, height: 1.2 });
  add('potPlant', [-27.9, 0.5, 27.2], { size: 0.66, leaves: 12 });
  add('kidDrawing', [-20.2, 2.1, 10.3], { who: 0, width: 1 });
  bulbs([-33.6, 6.2, 16.6], [-17, 6.2, 16.6], 0.8, 14);
  bulbs([-33.6, 6.2, 27.4], [-17, 6.2, 27.4], 0.8, 14);

  // ── 東翼北：站內靶場 ──
  add('sandbags', [25.5, 0, 6.6], { length: 14.8, rows: 4 });
  add('targetBoards', [25.5, 0, -17.4], { width: 15.4, height: 3 });
  add('sandbags', [25.5, 0, -17.28], { length: 15.6, rows: 2 });
  bulbs([17, 6.1, 4], [33.6, 6.1, 4], 0.8, 14);

  // ── 東翼南：工坊與訓練室大門 ──
  add('toolWall', [33.76, 0, 29], { width: 7.6, height: 3.8, foot: 1.35 }, -90);
  add('benchTop', HUB_BENCH, { length: 5.6 }, 180);
  add('portal', [34, 0, 16], { width: 7, height: 5, live: 1, ruin: 0.2 }, -90);
  bulbs([17, 6.2, 24.6], [33.6, 6.2, 24.6], 0.8, 14);
  return D;
}
