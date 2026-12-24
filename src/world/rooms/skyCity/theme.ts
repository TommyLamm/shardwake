// 晴空市區的房間主題「天穹神殿」（M7-09）：通則（牆面分格、平台、掩體……）在 dress/theme.ts，四個生態區共用；
// 這裡只寫這一區的材質、構件種類與散布物，每間的主角、輪廓與地面在 looks.ts。
import type { LevelPrimitive } from '@/world/LevelData';
import type { RoomKitConfig } from '@/world/rooms/RoomFormat';
import { RoomKit } from '@/world/rooms/RoomKit';
import { DRESS, dressTheme } from '@/world/rooms/dress/theme';
import { SKY_LOOKS, type SkyLook } from '@/world/rooms/skyCity/looks';
import type { RoomTheme } from '@/world/rooms/theme';

/** 每 100 m² 地面的碎石與草叢數。 */
const SKY_SCATTER = { rubble: 1.1, grass: 1.1 };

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

const LOW = ['slab', 'plinth'] as const;

export const SKY_THEME: RoomTheme = dressTheme<RoomKit, SkyLook>({
  tune: DRESS,
  look: lookOf,
  // 坡道的鋪面（混凝土）不換。
  reskin: {
    cityFacade: 'templeWall',
    cityHall: 'templeWall',
    cityRunWall: 'templeRun',
    cityTerrace: 'templeDeck',
    cityGlass: 'templeGrate',
    cityPlanter: 'ruinStoneSky',
    trimStone: 'ruinStoneSky',
    cityTrim: 'templeRail',
  },
  // 水、綠籬、抓鉤點的碎晶、車身與飛船、車廂、玻璃頂。
  keep: /^(.*-(tile|water)$|hedge|grapple|car-\d|lander|carriage|roof-glass|skylight|track|supply|.*-glass$)/,
  relic(p, id) {
    // 車身、飛船、車廂：停了七十年，蒙塵、燈不亮。
    if (/^(car-|lander|carriage)/.test(id) && p.material !== 'cityGlass') p.material = 'templeWreck';
    else if (/^carriage/.test(id)) p.material = 'ruinShade';
    else if (/^track/.test(id)) p.material = p.material === 'trimBrass' ? 'trimBrass' : 'templeRail';
  },
  mats: { deck: 'templeDeck', grate: 'templeGrate', rail: 'templeRail', trim: 'templeTrim' },
  trimIds: /-(crown|cap)$|^arch-|^sky-beam|^truss|^roof-beam|^proscenium/,
  kinds: { portal: 'portal', bay: 'bay', pier: 'pier', dado: 'dado', rampTrim: 'rampTrim', girder: 'girder', balustrade: 'balustrade', gatehead: 'gatehead', arcade: 'arcade' },
  post: (k, p, h, look) => void k.column([p.pos[0], 0, p.pos[2]], { height: h, dia: p.size![0], taper: 0.03, patched: false, type: h > 8 ? 'cluster' : (look.column ?? 'fluted') }),
  block(k, p: LevelPrimitive, look) {
    const id = p.id ?? '';
    if (k.P.some((q) => q.id === `${id}-hedge`)) return { make: () => ['reliefBlock', { style: 'basin' }] };
    if (/^hi-/.test(id)) return { make: (n) => ['cabinet', { style: look.cabinets?.[n.high++ % look.cabinets.length] ?? (n.high++ % 2 ? 'crate' : 'shelf') }] };
    if (id === 'kiosk') return { always: true, make: () => ['cabinet', { style: 'crate' }] };
    if (p.material === 'cover' || /^supply/.test(id)) return { make: (n) => ['reliefBlock', { style: LOW[n.low++ % 2]! }] };
    return null;
  },
  scatter(k, look, rng, place, count) {
    place(count(SKY_SCATTER.rubble, look.rubble ?? 1), 1.7, 0.7, (x, z, i) => k.ruin('rubble', [x, 0, z], { radius: rng.range(0.6, 1.4), height: 0.14, count: rng.int(5, 9) }, { minor: i % 2 === 1 }));
    place(count(SKY_SCATTER.grass, look.grass ?? 1), 1.1, 0.85, (x, z, i) => k.ruin('grass', [x, 0, z], { radius: rng.range(0.5, 1.1), height: rng.range(0.35, 0.6), count: 24 }, { minor: i % 3 !== 0 }));
  },
  nature(k, look) {
    for (const [i, v] of (look.vines ?? []).entries()) k.onWall('vine', v.dir, v.u, v.y ?? k.H - 1.4, { width: v.width, length: v.length, count: Math.round(v.width * 1.2) + 1, bloom: 0 }, { minor: i > 1 });
  },
});
