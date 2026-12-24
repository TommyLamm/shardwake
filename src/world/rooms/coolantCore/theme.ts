// 冷卻核心的房間主題「冰封陵寢」（M7-10）：通則在 dress/theme.ts，這裡只寫這一區的材質、構件種類、冰雪與長明燈；每間的主角、輪廓與地面在 looks.ts。
import type { LevelPrimitive, Vec3Tuple } from '@/world/LevelData';
import type { ConnectorDir, RoomKitConfig } from '@/world/rooms/RoomFormat';
import { CoolantKit } from '@/world/rooms/coolantCore/kit';
import { COOL_LOOKS, type CoolLook } from '@/world/rooms/coolantCore/looks';
import { DIRS, YAW, above, blocked, innerSpan, round, shallow, solidsIn, uOf, wallSpot, type Span3 } from '@/world/rooms/dress/space';
import { DRESS, dressTheme } from '@/world/rooms/dress/theme';
import type { RoomTheme } from '@/world/rooms/theme';

/** 散布與長明燈的數量。 */
const TOMB = {
  /** 每 100 m² 地面的碎石數。 */
  rubble: 0.7,
  /** 牆腳雪堆：每 100 m² 幾堆；高 ≤ 0.15 m 的貼地物不算凸出。 */
  drift: 1.5,
  driftHeight: 0.14,
  /** 長明燈的大小、高度與每間最多幾盞。 */
  lamp: 1.05,
  lampY: 2.2,
  lamps: 10,
  lampsMin: 5,
};

export function coolLookOf(k: CoolantKit): CoolLook {
  const key = k.id.replace(/^cool-/, '');
  const l = COOL_LOOKS[key];
  if (!l) throw new Error(`冷卻核心的房間「${k.id}」沒有外觀設定（looks.ts）`);
  return l;
}

/** 編寫工具：冷卻核心專屬房用（共用房型在 shared/themes.ts 套同一個主題）。 */
export function coolantKit(id: string, size: readonly [number, number, number], cfg?: RoomKitConfig): CoolantKit {
  return new CoolantKit(id, [...size], cfg, COOLANT_THEME);
}

const LIDS = ['effigy', 'plain'] as const;

/** 冷卻槽（槽體＋環頂）→ 冰棺柱：外形剛好是同一個圓柱。 */
function reliquaries(k: CoolantKit, look: CoolLook): void {
  for (const p of [...k.P]) {
    const crown = p.type === 'cylinder' && !p.flags?.noCollide ? k.P.find((q) => q.id === `${p.id}-crown` && q.type === 'cylinder') : undefined;
    if (!crown || crown.type !== 'cylinder' || p.type !== 'cylinder') continue;
    const y0 = p.pos[1] - p.size[1] / 2;
    const h = p.size[1] + crown.size[1];
    const r = crown.size[0] / 2 + 0.12;
    if (blocked(k, [p.pos[0] - r, y0, p.pos[2] - r], [p.pos[0] + r, y0 + h, p.pos[2] + r])) continue;
    p.flags = { ...p.flags, noRender: true };
    crown.flags = { ...crown.flags, noRender: true };
    const t = look.tanks?.[p.id ?? ''] ?? look.tanks?.['*'] ?? { content: 'figure' };
    k.ruin('reliquary', [p.pos[0], round(y0), p.pos[2]], { dia: p.size[0], height: round(h), cap: crown.size[1], flare: round((crown.size[0] - p.size[0]) / 2), content: t.content }, t.yaw ? { yaw: t.yaw } : {});
  }
}

/** 噴口的石造獸口（判定與週期在 vents 標記；閥門與冰霧由 VentSystem 畫）。 */
function maws(k: CoolantKit, solids: readonly Span3[]): void {
  for (const v of k.vents) {
    const [dx, dy, dz] = v.dir;
    if (dy > 0.5) k.ruin('maw', [v.pos[0], round(v.pos[1] - 0.1), v.pos[2]], { radius: v.radius, wall: false });
    else {
      // 噴嘴標記在牆面前 0.2–0.5 m：獸臉貼回後面的牆；可跑的牆面只凸出 0.18 m。
      const w = dx !== 0 ? 0 : 2;
      const back = -(dx + dz);
      let at = v.pos[w] + back * 0.18;
      for (const s of solids) {
        const face = back < 0 ? s.max[w] : s.min[w];
        if ([0, 1, 2].every((i) => i === w || (s.min[i as 0 | 1 | 2] < v.pos[i as 0 | 1 | 2] && s.max[i as 0 | 1 | 2] > v.pos[i as 0 | 1 | 2])) && Math.abs(face - v.pos[w]) < 0.7) at = face;
      }
      const run = k.wallRunSurfaces.some((r) => Math.abs(r.a[w] - at) < 0.2 && Math.abs(r.b[w] - at) < 0.2 && Math.min(r.a[2 - w]!, r.b[2 - w]!) < v.pos[2 - w]! + 1.5 && Math.max(r.a[2 - w]!, r.b[2 - w]!) > v.pos[2 - w]! - 1.5);
      const pos: [number, number, number] = [v.pos[0], v.pos[1], v.pos[2]];
      pos[w] = round(at);
      k.ruin('maw', pos, { radius: round(v.radius * 0.7), wall: true, depth: run ? 0.17 : 0.34 }, { yaw: dx > 0.5 ? 90 : dx < -0.5 ? -90 : dz < -0.5 ? 180 : 0 });
    }
  }
}

export const COOLANT_THEME: RoomTheme<CoolantKit> = dressTheme<CoolantKit, CoolLook>({
  tune: DRESS,
  look: coolLookOf,
  // 泵浦、冷卻槽、冷櫃直接用 cool* 材質，其餘是市區材質（輸出時才換）；坡道的鋪面不換。
  reskin: {
    cityFacade: 'tombWall', cityHall: 'tombWall', coolWall: 'tombWall', coolHall: 'tombWall',
    cityRunWall: 'tombRun', coolRunWall: 'tombRun',
    cityTerrace: 'tombDeck', coolDeck: 'tombDeck',
    cityGlass: 'tombGrate', coolGlass: 'tombGrate',
    cityPlanter: 'ruinStoneCool', coolCurb: 'ruinStoneCool',
    cityTrim: 'tombRail', coolTrim: 'tombRail', trimStone: 'tombRail',
    coolTank: 'tombTank',
  },
  keep: /^(ice-|grapple|car-\d|lander|carriage|track|supply)/,
  relic(p, id) {
    // 運輸艇凍了七十年：整艘結霜，燈不亮。
    if (/^lander/.test(id)) p.material = p.material === 'cityTrain' ? 'tombTank' : p.material === 'trimDark' ? 'tombDeep' : 'ruinShade';
    else if (/^track/.test(id)) p.material = p.material === 'trimBrass' ? 'trimBrass' : 'tombRail';
  },
  mats: { deck: 'tombDeck', grate: 'tombGrate', rail: 'tombRail', trim: 'tombTrim' },
  trimIds: /-(crown|cap)$|^arch-|^sky-beam|^truss|^roof-beam|^proscenium/,
  kinds: { portal: 'portal', bay: 'tombBay', pier: 'tombPier', dado: 'tombDado', rampTrim: 'rampTrim', girder: 'girder', balustrade: 'balustrade', gatehead: 'tombCap', arcade: 'arcade' },
  post: (k, p, h, look) => void k.ruin('organPost', [p.pos[0], round(p.pos[1] - h / 2), p.pos[2]], { height: round(h), dia: p.size![0], style: look.column ?? 'plain' }),
  block(k, p: LevelPrimitive, look) {
    const id = p.id ?? '';
    if (/^(hi|rack)-/.test(id)) return { make: (n) => ['nameRack', { style: (look.cabinets ?? ['stele', 'server'])[n.high++ % (look.cabinets?.length ?? 2)]! }] };
    if (/^(pump-|lo-|core$|console$|supply)/.test(id) || p.material === 'cover') return { make: (n) => ['coffin', { style: LIDS[n.low++ % 2]! }] };
    return null;
  },
  crown(k, d, s, [u0, u1], ruin) {
    if (s.kind !== 'pipes' && s.kind !== 'stelae' && s.kind !== 'ridge') return false;
    const w = (k.along(d) === 'x' ? k.hz : k.hx) - k.t / 2;
    const u = round((u0 + u1) / 2);
    const pos: Vec3Tuple = d === 'N' ? [u, k.H, -w] : d === 'S' ? [u, k.H, w] : d === 'W' ? [-w, k.H, u] : [w, k.H, u];
    k.ruin('tombCrown', pos, { type: s.kind, length: round(Math.abs(u1 - u0)), height: s.height, depth: k.t, ruin }, { yaw: YAW[d] });
    return true;
  },
  scatter(k, look, rng, place, count) {
    place(count(TOMB.rubble, look.rubble ?? 1), 1.7, 0.7, (x, z, i) => k.ruin('rubble', [x, 0, z], { radius: rng.range(0.6, 1.3), height: 0.14, count: rng.int(5, 9) }, { minor: i % 2 === 1 }));
  },
  nature(k, look, solids) {
    // 可以滑的冰：只有它有連續的淺色鑲邊與刮痕，外緣剛好是判定範圍。
    for (const z of k.iceZones) k.ruin('iceFloor', [z.pos[0], z.pos[1], z.pos[2]], { width: z.size[0], depth: z.size[2], wreck: look.wreck === z.id });
    maws(k, solids);
    reliquaries(k, look);
    for (const [i, f] of (look.falls ?? []).entries()) {
      const y = f.y ?? k.H - 1.6;
      k.onWall('iceFall', f.dir, f.u, y, { width: f.width, length: f.length, depth: f.depth ?? 0.5, free: false }, { minor: i > 1, overhang: Math.max(3, y - f.length - 0.5) });
    }
    // 牆腳雪堆。
    const area = (k.size[0] * k.size[2]) / 100;
    const want = Math.min(14, Math.round(area * TOMB.drift * (look.snow ?? 1)));
    let n = 0;
    for (let i = 0; i < want * 4 && n < want; i++) {
      const d = DIRS[i % 4] as ConnectorDir;
      const [lo, hi] = innerSpan(k, d);
      const L = 2.6 + ((i * 7) % 5) * 0.8;
      // 黃金比例的步進：均勻又不成排，不用亂數。
      const u = lo + L / 2 + 0.3 + (((i * 0.618034 + DIRS.indexOf(d) * 0.29) % 1) * (hi - lo - L - 0.6));
      if (!wallSpot(k, d, u, L / 2, 0, 1.2, solids)) continue;
      k.onWall('snow', d, round(u), 0, { length: L, depth: 1.1, height: TOMB.driftHeight, edge: 'drift' }, { minor: n % 3 === 2 });
      n++;
    }
    // 架在半空的管路與鋼樑底下掛著冰柱。
    for (const p of k.P) {
      if (p.type !== 'box' || p.rot || !/-beam$|^(arch|truss|roof-beam|sky-beam)-/.test(p.id ?? '')) continue;
      const x = p.size[0] > p.size[2];
      const L = Math.max(p.size[0], p.size[2]);
      const m = Math.min(4, Math.max(1, Math.floor(L / 9)));
      for (let i = 0; i < m; i++) {
        const q = L * ((i + 0.5) / m - 0.5) + (i % 2 ? 1 : -1.2);
        const at: Vec3Tuple = [p.pos[0] + (x ? q : 0), round(p.pos[1] - p.size[1] / 2 + 0.02), p.pos[2] + (x ? 0 : q)];
        if (k.grappleAnchors.some((g) => Math.hypot(g.pos[0] - at[0], g.pos[1] - at[1], g.pos[2] - at[2]) < 4.5)) continue;
        k.ruin('icicles', at, { length: Math.min(4.5, L * 0.6), drop: 1.1, count: 7 }, { ...(x ? {} : { yaw: 90 }), minor: i % 2 === 1 });
      }
    }
  },
  after(k, look) {
    // 長明燈：這一區唯一的暖色。每扇門旁一盞（路標的另一側），其餘由各間指定，一路標出主路線。
    const solids = solidsIn(k);
    let n = 0;
    const lamp = (d: ConnectorDir, u: number, y: number, size: number = TOMB.lamp): boolean => {
      const s = size * 0.7;
      if (n >= TOMB.lamps || !wallSpot(k, d, u, s, y - size * 0.35, y + size * 1.7, solids) || above(k, d, u - s, u + s) > y || shallow(k, d, u - s, u + s, y, y + size * 1.6, 0.36) < 0.36) return false;
      if (k.decor.some((q) => (q.kind === 'waymark' || q.kind === 'plaque') && Math.hypot(q.pos[0] - (d === 'N' || d === 'S' ? u : k.inner(d)), q.pos[2] - (d === 'N' || d === 'S' ? k.inner(d) : u)) < 1.9)) return false;
      k.onWall('tombLamp', d, round(u), round(y), { size });
      n++;
      return true;
    };
    for (const c of k.connectors) for (const s of [-1, 1]) if (lamp(c.dir, uOf(c) + s * (c.width / 2 + (c.spec === 'gate' ? 4.2 : 4.5)), c.pos[1] + TOMB.lampY)) break;
    for (const l of look.lamps ?? []) lamp(l.dir, l.u, l.y, l.size);
    // 還太暗的房間再沿牆補（黃金比例的步進，不用亂數）：每間至少 lampsMin 盞。
    for (const y of [TOMB.lampY, TOMB.lampY + 1.9, TOMB.lampY + 4.4]) for (let i = 0; i < 12 && n < TOMB.lampsMin; i++) {
      const d = DIRS[(i + 1) % 4]!;
      const [lo, hi] = innerSpan(k, d);
      lamp(d, lo + 1.4 + ((i * 0.618034 + 0.21) % 1) * (hi - lo - 2.8), y);
    }
  },
});
