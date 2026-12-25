// 熔爐工區的房間主題「鍛神祭壇」（M7-11）：通則在 dress/theme.ts，這裡只寫這一區的材質、構件種類、機關的外殼、灰燼與熔渣；每間的主角、輪廓與地面在 looks.ts。
// 顏色分工：牆是煤黑石，牆腳蒙著灰燼（敵人背後亮）；碰得到的熔融用 forgeMolten（白黃芯、橘紅外緣、黑色結殼），碰不到的用 molten 槽（暗紅）；鐵件是冷灰。
import type { LevelPrimitive, Vec3Tuple } from '@/world/LevelData';
import type { ConnectorDir, RoomKitConfig } from '@/world/rooms/RoomFormat';
import { ForgeKit } from '@/world/rooms/forgeWorks/kit';
import { FORGE_LOOKS, type ForgeLook } from '@/world/rooms/forgeWorks/looks';
import { DIRS, YAW, blocked, innerSpan, round, wallSpot } from '@/world/rooms/dress/space';
import { DRESS, dressTheme } from '@/world/rooms/dress/theme';
import type { RoomTheme } from '@/world/rooms/theme';

const ALTAR = {
  /** 每 100 m² 地面的碎石數。 */
  rubble: 0.6,
  /** 牆腳灰燼堆：每 100 m² 幾堆；高 ≤ 0.15 m 的貼地物不算凸出。 */
  ash: 1.3,
  ashHeight: 0.14,
  /** 渣堤的寬（m）；M7-19 的訊號紅邊界畫在內緣往外 0.12–0.3 m。 */
  rim: 0.55,
  /** 液壓機的石臂伸到 H 以上多少（m）。 */
  arm: 2.4,
};

/** 房間的設定；液壓機頂上不加塔頂。 */
export function forgeLookOf(k: ForgeKit): ForgeLook {
  const key = k.id.replace(/^forge-/, '');
  const l = FORGE_LOOKS[key];
  if (!l) throw new Error(`熔爐工區的房間「${k.id}」沒有外觀設定（looks.ts）`);
  return k.presses.length > 0 ? { pier: 'banded', ...l, bareTowers: [...(l.bareTowers ?? []), ...k.presses.map((p) => p.id)] } : { pier: 'banded', ...l };
}

/** 編寫工具：熔爐工區專屬房用（共用房型在 shared/themes.ts 套同一個主題）。 */
export function forgeKit(id: string, size: readonly [number, number, number], cfg?: RoomKitConfig): ForgeKit {
  return new ForgeKit(id, [...size], cfg, FORGE_THEME);
}

const LOW = ['anvil', 'ingots', 'trough'] as const;

/** 坩堝（槽體＋環頂）→ 石造爐體：外形剛好是同一個圓柱。 */
function vats(k: ForgeKit, look: ForgeLook): void {
  for (const p of [...k.P]) {
    const crown = p.type === 'cylinder' && !p.flags?.noCollide ? k.P.find((q) => q.id === `${p.id}-crown` && q.type === 'cylinder') : undefined;
    if (!crown || crown.type !== 'cylinder' || p.type !== 'cylinder') continue;
    const y0 = p.pos[1] - p.size[1] / 2;
    const h = p.size[1] + crown.size[1];
    const r = crown.size[0] / 2 + 0.12;
    if (blocked(k, [p.pos[0] - r, y0, p.pos[2] - r], [p.pos[0] + r, y0 + h, p.pos[2] + r])) continue;
    p.flags = { ...p.flags, noRender: true };
    crown.flags = { ...crown.flags, noRender: true };
    k.ruin('fireVat', [p.pos[0], round(y0), p.pos[2]], { dia: p.size[0], height: round(h), cap: crown.size[1], flare: round((crown.size[0] - p.size[0]) / 2), style: look.vats?.[p.id ?? ''] ?? look.vats?.['*'] ?? 'vat' });
  }
}

/** 液壓機的機座、環頂與吊桿 → 握著錘柄的石臂；會動的錘頭由 ForgeHazardVisuals 畫。 */
function presses(k: ForgeKit): void {
  for (const m of k.presses) {
    const body = k.P.find((p) => p.id === m.id);
    const rod = k.P.find((p) => p.id === `${m.id}-rod`);
    if (!body || body.type !== 'box') continue;
    const y0 = body.pos[1] - body.size[1] / 2;
    const top = rod && rod.type === 'box' ? rod.pos[1] + rod.size[1] / 2 : body.pos[1] + body.size[1] / 2;
    for (const p of [body, rod, k.P.find((q) => q.id === `${m.id}-crown`)]) if (p) p.flags = { ...p.flags, noRender: true };
    k.ruin('pressArm', [m.pos[0], round(y0), m.pos[2]], { width: round(body.size[0]), depth: round(body.size[2]), height: round(body.size[1]), arm: round(top > k.H - 2 ? k.H + ALTAR.arm - y0 : top - y0) }, { overhang: Math.max(3, y0) });
  }
}

export const FORGE_THEME: RoomTheme<ForgeKit> = dressTheme<ForgeKit, ForgeLook>({
  tune: DRESS,
  look: forgeLookOf,
  // 機台、坩堝、模具架直接用 forge* 材質，其餘是市區材質（輸出時才換）；坡道的鋪面不換。
  reskin: {
    cityFacade: 'altarWall', cityHall: 'altarWall', forgeWall: 'altarWall', forgeHall: 'altarWall',
    cityRunWall: 'altarRun', forgeRunWall: 'altarRun',
    cityTerrace: 'altarDeck', forgeDeck: 'altarDeck',
    cityGlass: 'altarGrate', forgeGlass: 'altarGrate',
    cityPlanter: 'ruinStoneForge', forgeCurb: 'ruinStoneForge',
    cityTrim: 'altarRail', forgeTrim: 'altarRail', trimStone: 'altarRail',
    forgeMachine: 'altarTank',
  },
  keep: /^(molten-|belt-|press-.*-frame|grapple|car-\d|ship|lander|carriage|track|supply)/,
  relic(p, id) {
    // 白色機台只留在晶格層，而且燻黑；輸送帶的護條換成暗鋼（箭頭齒紋才是最亮的）。
    if (/^belt-.*-rail/.test(id)) p.material = 'altarRail';
    else if (/^(ship|lander)/.test(id)) p.material = p.material === 'trimDark' || p.material === 'cityTrim' || p.material === 'forgeTrim' ? 'altarRail' : p.material === 'cityAccent' || p.material === 'forgeAccent' ? 'altarRust' : 'altarTank';
    else if (/^track/.test(id)) p.material = p.material === 'trimBrass' ? 'trimBrass' : 'altarRail';
  },
  mats: { deck: 'altarDeck', grate: 'altarGrate', rail: 'altarRail', trim: 'altarTrim' },
  trimIds: /-(crown|cap)$|^arch-|^sky-beam|^truss|^roof-beam|^proscenium/,
  kinds: { portal: 'altarGate', bay: 'altarBay', pier: 'altarPier', dado: 'altarDado', rampTrim: 'rampTrim', girder: 'girder', balustrade: 'balustrade', gatehead: 'altarCap', arcade: 'arcade' },
  post: (k, p, h, look) => void k.ruin('altarPost', [p.pos[0], round(p.pos[1] - h / 2), p.pos[2]], { height: round(h), dia: p.size![0], style: h > 9 ? 'chain' : look.column ?? 'plain' }),
  block(k, p: LevelPrimitive, look) {
    const id = p.id ?? '';
    const h = p.type === 'box' ? p.size[1] : 0;
    if (/^(hi|mold)-/.test(id)) return { make: (n) => ['moldRack', { style: (look.cabinets ?? ['mold', 'blades'])[n.high++ % (look.cabinets?.length ?? 2)]! }] };
    if (h < 2 && (/^(lo-|machine-|core$|console$|supply)/.test(id) || p.material === 'cover')) {
      if (p.type !== 'box') return null;
      // 離生成點太近的掩體只換材質，不加外框。
      const [x, y, z] = p.size.map((v) => v / 2 + 0.11) as [number, number, number];
      if (blocked(k, [p.pos[0] - x, p.pos[1] - y, p.pos[2] - z], [p.pos[0] + x, p.pos[1] + y, p.pos[2] + z])) return null;
      return { make: (n) => ['anvilBlock', { style: LOW[n.low++ % LOW.length]! }] };
    }
    return null;
  },
  crown(k, d, s, [u0, u1], ruin) {
    if (s.kind !== 'flues' && s.kind !== 'anvils' && s.kind !== 'blades') return false;
    const w = (k.along(d) === 'x' ? k.hz : k.hx) - k.t / 2;
    const u = round((u0 + u1) / 2);
    const pos: Vec3Tuple = d === 'N' ? [u, k.H, -w] : d === 'S' ? [u, k.H, w] : d === 'W' ? [-w, k.H, u] : [w, k.H, u];
    k.ruin('altarCrown', pos, { type: s.kind, length: round(Math.abs(u1 - u0)), height: s.height, depth: k.t, ruin }, { yaw: YAW[d] });
    return true;
  },
  scatter(k, look, rng, place, count) {
    place(count(ALTAR.rubble, look.rubble ?? 1), 1.7, 0.7, (x, z, i) => k.ruin('rubble', [x, 0, z], { radius: rng.range(0.6, 1.3), height: 0.14, count: rng.int(5, 9) }, { minor: i % 2 === 1 }));
  },
  nature(k, look, solids) {
    // 碰得到的熔融：渣堤的內緣剛好是判定範圍。
    for (const z of k.moltenZones) k.ruin('slagRim', [z.pos[0], z.pos[1], z.pos[2]], { width: round(z.size[0]), depth: round(z.size[2]), rim: ALTAR.rim });
    // 錘下的砧座。
    for (const p of k.presses) k.ruin('pressBed', [p.pos[0], p.pos[1], p.pos[2]], { width: p.size[0], depth: p.size[2] });
    vats(k, look);
    presses(k);
    for (const [i, f] of (look.falls ?? []).entries()) {
      const y = f.y ?? k.H - 1.6;
      k.onWall('lavaFall', f.dir, f.u, y, { width: f.width, length: f.length, depth: f.depth ?? 0.5, live: f.live ?? false }, { minor: i > 0, overhang: Math.max(3, y - f.length - 0.5) });
    }
    // 牆腳的灰燼堆。
    const area = (k.size[0] * k.size[2]) / 100;
    const want = Math.min(12, Math.round(area * ALTAR.ash * (look.ash ?? 1)));
    let n = 0;
    for (let i = 0; i < want * 4 && n < want; i++) {
      const d = DIRS[i % 4] as ConnectorDir;
      const [lo, hi] = innerSpan(k, d);
      const L = 2.6 + ((i * 7) % 5) * 0.8;
      // 黃金比例的步進：均勻又不成排，不用亂數。
      const u = lo + L / 2 + 0.3 + (((i * 0.618034 + DIRS.indexOf(d) * 0.29) % 1) * (hi - lo - L - 0.6));
      if (!wallSpot(k, d, u, L / 2, 0, 1.2, solids)) continue;
      k.onWall('ashDrift', d, round(u), 0, { length: L, depth: 1.1, height: ALTAR.ashHeight }, { minor: n % 3 === 2 });
      n++;
    }
  },
});
