// 任務內容填入（M4-04）：依房間預算放遭遇戰、寶箱與補給，加上需要抓鉤或跑牆才到得了的隱藏區（獎勵較好）。
//
// - 遭遇戰：戰鬥區、精英房，以及有預算的過場房間（機率）。從 M3-03 的遭遇戰資料表依強度挑一場當範本，
//   預算 = 模組預算 × 倍率 × 越接近 Boss 越高的加成；範本的生成點群組換成房間有的群組（validateEncounter 檢查）。
//   精英房用「精英獵殺」類的中強度範本，最後一波強制精英，獎勵改成精英來源。
// - 寶箱：模組標記的寶物點（chest／cache 依機率，寶物房一律放；secret = 模組本身的隱藏點，一律放、獎勵較好）。
// - 隱藏區：模組庫預先算好的隱藏平台候選（抓鉤點下方、附近可站立的表面都低 ≥ 7 m），每張地圖挑 hiddenMin–Max 個，
//   產生平台幾何（不進導航網格）與一個隱藏寶箱。
// - 可破壞物：專案目前沒有可破壞物系統（M1–M4-03 都沒有），本計畫不生成（實作紀錄）。
// 寶箱總數不超過 maxChests（M2-03 的寶箱系統上限 16），超過時依優先序（隱藏 > 寶物房 > 其他）保留。
import { Rng } from '@/core/Rng';
import { validateEncounter, type EncounterDef, type EncounterIntensity } from '@/encounters/EncounterDef';
import { ENCOUNTERS } from '@/encounters/encounters';
import { waveShares } from '@/encounters/budget';
import type { SpawnArea } from '@/encounters/spawnPoints';
import type { DropSource } from '@/loot/LootTables';
import type { LevelPrimitive, Vec3Tuple } from '@/world/LevelData';
import { roomSpawnArea, transformPoint, transformPrimitive } from '@/world/rooms/RoomFormat';
import type { MissionGenConfig } from '@/missions/generator/config';
import type { HiddenCandidate, LibraryRoom, RoomLibrary } from '@/missions/generator/library';
import type { MissionLayout, PlacedRoom } from '@/missions/generator/layout';

export type ChestTier = 'chest' | 'cache' | 'secret';

export interface MissionChest {
  id: string;
  room: number;
  /** 腳底位置（世界座標）。 */
  pos: Vec3Tuple;
  /** 正面朝向（度；0 = 朝 +Z）。 */
  yaw: number;
  tier: ChestTier;
  /** 掉落來源、擲幾次、等級加成（隱藏區較好）。 */
  source: DropSource;
  rolls: number;
  levelBonus: number;
  /** 隱藏寶箱：所在的隱藏區 id（模組本身的隱藏點是寶物點 id）。 */
  secret?: string;
  /** 到達方式（隱藏寶箱）。 */
  access?: readonly string[];
  /** 只能開一次（M2-03 寶箱系統的欄位；任務地圖的寶箱一律 true）。 */
  once: true;
}

export interface HiddenArea {
  id: string;
  room: number;
  /** 平台頂面中心（世界座標）與半寬。 */
  pos: Vec3Tuple;
  half: number;
  /** 用來到達的抓鉤點（世界座標）。 */
  anchor: Vec3Tuple;
  /** 離附近可站立表面的最小高差（m）。 */
  rise: number;
  /** 平台幾何（世界座標；不進導航網格）。 */
  primitives: LevelPrimitive[];
}

export interface RoomEncounter {
  room: number;
  def: EncounterDef;
  /** 範本 id。 */
  template: string;
  elite: boolean;
  /** planEncounter 的種子。 */
  seed: number;
  /** 房間的遭遇戰區域（世界座標的生成點群組）。 */
  area: SpawnArea;
}

export interface MissionContent {
  encounters: RoomEncounter[];
  chests: MissionChest[];
  hidden: HiddenArea[];
  /** 全部遭遇戰的預算（威脅值）。 */
  totalBudget: number;
  /** 因為寶箱上限沒有放的寶箱數。 */
  droppedChests: number;
}

const INTENSITY_WEIGHTS: Record<'transit' | 'smallCombat' | 'largeCombat', Record<EncounterIntensity, number>> = {
  transit: { low: 1, mid: 0, high: 0 },
  smallCombat: { low: 0.45, mid: 0.55, high: 0 },
  largeCombat: { low: 0, mid: 0.5, high: 0.5 },
};

function pickTemplate(rng: Rng, weights: Record<EncounterIntensity, number>, progress: number): EncounterDef {
  // 越接近 Boss，高強度的權重越高。
  const w = { low: weights.low * (1 - 0.5 * progress), mid: weights.mid, high: weights.high * (1 + progress) };
  const intensity = rng.weighted(['low', 'mid', 'high'] as EncounterIntensity[], [w.low, w.mid, w.high]) ?? 'mid';
  const pool = ENCOUNTERS.filter((e) => e.intensity === intensity && e.id !== 'elite-hunt');
  return rng.pick(pool.length > 0 ? pool : ENCOUNTERS)!;
}

/** 範本 → 這個房間的遭遇戰（預算、生成點群組、精英）。 */
export function adaptEncounter(template: EncounterDef, id: string, name: string, budget: number, groups: readonly string[], rng: Rng, elites = 0): EncounterDef {
  // 正規化（每波都寫出比例與精英數）：調參面板「遭遇戰」建立時會把範本補上這兩個欄位，正規化後結果不受影響。
  const shares = waveShares(template.waves);
  const waves = template.waves.map((w, i) => {
    let spawnPoints = w.spawnPoints.filter((g) => groups.includes(g));
    if (w.spawnPoints.length > 0 && spawnPoints.length === 0) spawnPoints = rng.shuffle([...groups]).slice(0, Math.min(2, groups.length));
    const last = i === template.waves.length - 1;
    const wave = {
      ...w,
      composition: { ...(w.composition.members ? { members: w.composition.members.map((m) => [...m] as [string, number]) } : {}), ...(w.composition.pool ? { pool: w.composition.pool.map((m) => [...m] as [string, number]) } : {}) },
      spawnPoints,
      share: shares[i]!,
      elites: elites > 0 && last ? Math.max(w.elites ?? 0, elites) : (w.elites ?? 0),
    };
    return wave;
  });
  return {
    ...template,
    id,
    name,
    budget,
    waves,
    rewards: elites > 0 ? { source: 'elite', rolls: Math.max(1, template.rewards.rolls) + 1 } : { ...template.rewards },
  };
}

const round1 = (v: number): number => Math.round(v * 2) / 2;

/** 正面朝向房間中心的 yaw（度；0 = 朝 +Z）。 */
function yawToward(from: Vec3Tuple, to: readonly [number, number]): number {
  const dx = to[0] - from[0];
  const dz = to[1] - from[2];
  if (Math.abs(dx) + Math.abs(dz) < 1e-6) return 0;
  return Math.round((Math.atan2(dx, dz) * 180) / Math.PI);
}

/** 隱藏平台的幾何（local）：4 × 4 m 的薄平台（不進導航網格）、四邊的橘色發光條、底下的洋紅色信標。 */
export function hiddenPlatformPrimitives(c: HiddenCandidate, id: string): LevelPrimitive[] {
  const [x, top, z] = c.pos;
  const s = c.half * 2;
  const out: LevelPrimitive[] = [{ id, type: 'box', material: 'cityTerrace', pos: [x, top - 0.2, z], size: [s, 0.4, s], flags: { noNav: true } }];
  const glow = (n: string, pos: Vec3Tuple, size: Vec3Tuple): void => {
    out.push({ id: `${id}-${n}`, type: 'box', material: 'glowOrange', pos, size, flags: { noCollide: true } });
  };
  glow('n', [x, top - 0.12, z - c.half - 0.03], [s + 0.06, 0.08, 0.06]);
  glow('s', [x, top - 0.12, z + c.half + 0.03], [s + 0.06, 0.08, 0.06]);
  glow('w', [x - c.half - 0.03, top - 0.12, z], [0.06, 0.08, s + 0.06]);
  glow('e', [x + c.half + 0.03, top - 0.12, z], [0.06, 0.08, s + 0.06]);
  out.push({ id: `${id}-beacon`, type: 'cylinder', material: 'glowMagenta', pos: [x, top - 0.55, z], size: [0.5, 0.3, 0.5], segments: 12, flags: { noCollide: true } });
  return out;
}

function roomCenter(r: PlacedRoom): [number, number] {
  return [(r.bounds.min[0] + r.bounds.max[0]) / 2, (r.bounds.min[2] + r.bounds.max[2]) / 2];
}

const TIER_PRIORITY: Record<ChestTier, number> = { secret: 0, chest: 1, cache: 2 };

/** 版面 → 內容。只用 Rng（種子衍生）；與版面一樣可重現。 */
export function fillContent(layout: MissionLayout, lib: RoomLibrary, cfg: MissionGenConfig): MissionContent {
  const root = new Rng((layout.seed ^ 0xc0ffee11) >>> 0);
  const hiddenRng = root.fork();
  const encounters: RoomEncounter[] = [];
  const chests: (MissionChest & { priority: number })[] = [];
  const hidden: HiddenArea[] = [];
  let totalBudget = 0;
  const combatTotal = Math.max(1, layout.combatZones);
  const mainLen = Math.max(1, layout.mainPath.length - 1);
  const libOf = (r: PlacedRoom): LibraryRoom => lib.byId.get(r.moduleId)!;

  // 隱藏平台：挑房間（不含入口與前廳；每間最多一個）。
  const lo = Math.max(0, Math.min(cfg.hiddenMin, cfg.hiddenMax));
  const hi = Math.max(lo, cfg.hiddenMax);
  const wantHidden = hiddenRng.int(lo, hi);
  const hosts = hiddenRng.shuffle(layout.rooms.filter((r) => r.role !== 'entry' && r.role !== 'antechamber' && libOf(r).hidden.length > 0));
  for (const r of hosts.slice(0, wantHidden)) {
    const c = hiddenRng.pick(libOf(r).hidden)!;
    const id = `hidden-${hidden.length}`;
    const local = hiddenPlatformPrimitives(c, id);
    const t = r.transform;
    const anchor = libOf(r).module.grappleAnchors.find((g) => g.id === c.anchor)!;
    hidden.push({
      id,
      room: r.index,
      pos: transformPoint(c.pos, t),
      half: c.half,
      anchor: transformPoint(anchor.pos, t),
      rise: c.rise,
      primitives: local.map((p) => transformPrimitive(p, t, `r${r.index}-`)),
    });
  }

  for (const r of layout.rooms) {
    const rng = root.fork();
    const lr = libOf(r);
    const m = lr.module;
    const t = r.transform;
    const name = m.name;
    // 遭遇戰。
    const eliteRoom = r.role === 'branch' && r.branch === 'elite' && (r.kind === 'smallCombat' || r.kind === 'largeCombat');
    let template: EncounterDef | null = null;
    let budget = 0;
    let elites = 0;
    if (m.encounterBudget > 0 && lr.groups.length > 0) {
      if (r.role === 'combat') {
        const progress = combatTotal > 1 ? (r.combatIndex ?? 0) / (combatTotal - 1) : 1;
        template = pickTemplate(rng, INTENSITY_WEIGHTS[r.kind === 'largeCombat' ? 'largeCombat' : 'smallCombat'], progress);
        budget = m.encounterBudget * cfg.budgetScale * (1 + cfg.budgetRamp * progress);
      } else if (eliteRoom) {
        template = ENCOUNTERS.find((e) => e.id === 'elite-hunt') ?? pickTemplate(rng, INTENSITY_WEIGHTS.smallCombat, 0.5);
        budget = m.encounterBudget * cfg.budgetScale * cfg.eliteBudgetMult;
        elites = Math.max(0, Math.round(cfg.eliteBranchElites));
      } else if ((r.role === 'transit' || r.role === 'branch') && rng.chance(cfg.transitEncounterChance)) {
        const progress = Math.min(1, r.depth / mainLen);
        template = pickTemplate(rng, INTENSITY_WEIGHTS.transit, progress);
        budget = m.encounterBudget * cfg.budgetScale * (1 + cfg.budgetRamp * progress);
      }
    }
    if (template) {
      budget = Math.max(1, round1(budget));
      const def = adaptEncounter(template, `mission-r${r.index}`, `${template.name}・${name}`, budget, lr.groups, rng, elites);
      const errs = validateEncounter(def, lr.groups);
      if (errs.length === 0) {
        encounters.push({ room: r.index, def, template: template.id, elite: elites > 0, seed: rng.nextUint32(), area: roomSpawnArea(m, t, `r${r.index}`) });
        totalBudget += budget;
      }
    }
    // 寶箱與補給（模組的寶物點）。
    const center = roomCenter(r);
    const always = r.kind === 'loot';
    for (const spot of m.lootSpots) {
      const keep = spot.kind === 'secret' || always || rng.chance(spot.kind === 'chest' ? cfg.chestChance : cfg.cacheChance);
      if (!keep) continue;
      const pos = transformPoint(spot.pos, t);
      const tier: ChestTier = spot.kind;
      chests.push({
        id: `r${r.index}-${spot.id}`,
        room: r.index,
        pos,
        yaw: yawToward(pos, center),
        tier,
        source: 'chest',
        once: true,
        rolls: tier === 'secret' ? Math.max(1, Math.round(cfg.secretRewardMultiplier)) : 1,
        levelBonus: tier === 'secret' ? cfg.secretLevelBonus : 0,
        ...(tier === 'secret' ? { secret: spot.id, access: [...(spot.access ?? [])] } : {}),
        priority: TIER_PRIORITY[tier] + (always ? 0 : 0.5),
      });
    }
  }
  for (const h of hidden) {
    const r = layout.rooms[h.room]!;
    chests.push({
      id: `r${h.room}-${h.id}`,
      room: h.room,
      pos: h.pos,
      yaw: yawToward(h.pos, roomCenter(r)),
      tier: 'secret',
      source: 'chest',
      once: true,
      rolls: Math.max(1, Math.round(cfg.secretRewardMultiplier)),
      levelBonus: cfg.secretLevelBonus,
      secret: h.id,
      access: ['grapple', 'wallrun'],
      priority: TIER_PRIORITY.secret,
    });
  }
  // 上限：依優先序（穩定排序，同優先序保留房間順序）。
  const cap = Math.max(0, Math.min(16, Math.round(cfg.maxChests)));
  const order = chests.map((c, i) => ({ c, i })).sort((a, b) => a.c.priority - b.c.priority || a.i - b.i);
  const keep = new Set(order.slice(0, cap).map((o) => o.i));
  const kept = chests.filter((_, i) => keep.has(i)).map(({ priority: _p, ...c }) => c);
  return { encounters, chests: kept, hidden, totalBudget, droppedChests: chests.length - kept.length };
}
