// 遺跡構件的目錄（M7-04）：所有種類、預設參數，以及依參數與種子建出網格（有快取鍵，同一件只建一次）。
import { Rng, hashSeed } from '@/core/Rng';
import type { DecorItem, LightGap } from '@/world/LevelData';
import { ALTAR } from '@/world/ruins/altar';
import { ARENA } from '@/world/ruins/arena';
import { ARCHES } from '@/world/ruins/arches';
import { ASTROLABE } from '@/world/ruins/astrolabe';
import { COLOSSI } from '@/world/ruins/colossus';
import { COLUMNS } from '@/world/ruins/columns';
import { CROWNS } from '@/world/ruins/crowns';
import { CRYPT } from '@/world/ruins/crypt';
import { FORGE } from '@/world/ruins/forge';
import { FLORA } from '@/world/ruins/flora';
import { GROVE } from '@/world/ruins/grove';
import { GROVE_HEROES } from '@/world/ruins/groveHeroes';
import { GROUND } from '@/world/ruins/ground';
import type { RuinContext, RuinDef, RuinParams } from '@/world/ruins/kit';
import { LATTICE } from '@/world/ruins/lattice';
import { LEAF } from '@/world/ruins/leaf';
import { NATURE } from '@/world/ruins/nature';
import { REPAIR } from '@/world/ruins/repair';
import { SANCTUM } from '@/world/ruins/sanctum';
import { STAIRS } from '@/world/ruins/stairs';
import { STATION } from '@/world/ruins/station';
import { TEMPLE } from '@/world/ruins/temple';
import { TOMB } from '@/world/ruins/tomb';
import { TRIAL } from '@/world/ruins/trial';
import { RuinMesh, type BakedPart, type Box } from '@/world/ruins/mesh';
import { ruinTheme } from '@/world/ruins/themes';
import { VAULTS } from '@/world/ruins/vaults';
import { WALLS } from '@/world/ruins/walls';

export const RUINS: readonly RuinDef[] = [...ARCHES, ...COLUMNS, ...VAULTS, ...CROWNS, ...WALLS, ...STAIRS, ...GROUND, ...LATTICE, ...REPAIR, ...NATURE, ...TEMPLE, ...TOMB, ...CRYPT, ...ALTAR, ...FORGE, ...FLORA, ...GROVE, ...GROVE_HEROES, ...ASTROLABE, ...SANCTUM, ...STATION, ...TRIAL, ...ARENA, ...LEAF, ...COLOSSI];

const BY_KIND: ReadonlyMap<string, RuinDef> = new Map(RUINS.map((d) => [d.kind, d]));

export function ruinDef(kind: string): RuinDef {
  const d = BY_KIND.get(kind);
  if (!d) throw new Error(`未知的遺跡構件「${kind}」`);
  return d;
}

export const isRuinKind = (kind: string): boolean => BY_KIND.has(kind);

/** 預設 ⊕ 覆寫。 */
export function ruinParams(kind: string, params?: RuinParams): RuinParams {
  const d = ruinDef(kind);
  return params ? { ...d.defaults, ...params } : d.defaults;
}

export interface RuinQuality {
  /** statueDetail。 */
  detail: 0 | 1 | 2;
  /** decorDensity。 */
  density: number;
  /** 遠景專用（world/vista，直接呼叫 buildRuin，不進快取）：巨像的身體與星盤環分開建，眼縫改用發光的槽。 */
  part?: 'body' | 'ring';
}

export interface RuinPiece {
  key: string;
  kind: string;
  parts: BakedPart[];
  /** 網格的三角形數（不含葉片）。 */
  triangles: number;
  /** 葉片（M7-12）：資料與三角形數。 */
  sprigs: Float32Array | null;
  sprigTriangles: number;
  /** 落下的水與水花（M7-12；低畫質也畫）。 */
  water: Float32Array | null;
  waterTriangles: number;
  solids: readonly Box[];
}

type PieceSource = Pick<DecorItem, 'kind' | 'params' | 'seed' | 'theme' | 'mirror'>;

/** 決定形狀的一切：相同就是同一份幾何。 */
export function pieceKey(d: PieceSource, q: RuinQuality, biome?: string): string {
  const p = ruinParams(d.kind, d.params);
  const theme = ruinTheme(d.theme ?? biome).id;
  const params = Object.keys(p).sort().map((k) => `${k}=${String(p[k])}`).join(',');
  return `${d.kind}|${params}|${d.seed ?? 0}|${theme}|${q.detail}|${Math.min(2, q.density)}|${d.mirror ? 'm' : ''}`;
}

/** 建一件（純函式；同樣的輸入結果相同）。 */
export function buildRuin(d: PieceSource, q: RuinQuality, biome?: string): RuinPiece {
  const def = ruinDef(d.kind);
  const theme = ruinTheme(d.theme ?? biome);
  const seed = d.seed ?? 0;
  const m = new RuinMesh();
  // 中畫質的重複牆面與站內家具省略小倒角，雕像、角色與遠景部件沿用原設定。
  m.plain = q.detail === 0 || (!q.part && q.density < 1 &&
    (theme.id === 'station' || /(?:Bay|Crown|Dado|Rack|Planter|Balustrade)$/.test(d.kind)));
  if (q.part) {
    m.eyeSlot = 'bandLive';
    m.bare = true;
  }
  const c: RuinContext = { rng: new Rng(hashSeed(`${d.kind}:${seed}`)), seed, biome: theme.id, warden: theme.warden, detail: q.detail, density: q.density, mirror: d.mirror === true, ...(q.part ? { part: q.part } : {}) };
  def.build(m, ruinParams(d.kind, d.params), c);
  const flip = (b: Box): Box => ({ min: [-b.max[0], b.min[1], b.min[2]], max: [-b.min[0], b.max[1], b.max[2]] });
  return { key: pieceKey(d, q, biome), kind: d.kind, parts: m.bake(d.mirror === true), triangles: m.triangles, sprigs: m.bakeSprigs(d.mirror === true), water: m.bakeWater(d.mirror === true), waterTriangles: m.waterTriangles, sprigTriangles: m.sprigTriangles, solids: d.mirror ? m.solids.map(flip) : m.solids };
}

/** 構件座標的範圍（含鏡像；不建網格）。 */
export function ruinBounds(d: Pick<DecorItem, 'kind' | 'params' | 'mirror'>): Box {
  const b = ruinDef(d.kind).bounds(ruinParams(d.kind, d.params));
  return d.mirror ? { min: [-b.max[0], b.min[1], b.min[2]], max: [-b.min[0], b.max[1], b.max[2]] } : b;
}

/** 構件座標的透光開口。 */
export function ruinGaps(d: Pick<DecorItem, 'kind' | 'params' | 'mirror'>): LightGap[] {
  const list = ruinDef(d.kind).gaps?.(ruinParams(d.kind, d.params)) ?? [];
  return d.mirror ? list.map((g) => ({ ...g, pos: [-g.pos[0], g.pos[1], g.pos[2]], ...(g.yaw ? { yaw: -g.yaw } : {}) })) : list;
}

// ── 快取 ────────────────────────────────────────────────

/** 最近用過的構件（換關卡、改畫質、遮蔽計算共用同一份結果）；超過總三角形數時丟掉最久沒用的。 */
const CACHE_TRIANGLES = 400_000;
const cache = new Map<string, RuinPiece>();
let cached = 0;

export function ruinPiece(d: PieceSource, q: RuinQuality, biome?: string): RuinPiece {
  const key = pieceKey(d, q, biome);
  let p = cache.get(key);
  if (p) {
    cache.delete(key);
    cache.set(key, p);
    return p;
  }
  p = buildRuin(d, q, biome);
  cache.set(key, p);
  cached += p.triangles;
  for (const [k, old] of cache) {
    if (cached <= CACHE_TRIANGLES || k === key) break;
    cache.delete(k);
    cached -= old.triangles;
  }
  return p;
}

export function clearRuinCache(): void {
  cache.clear();
  cached = 0;
}
