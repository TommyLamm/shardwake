// 任務版面 + 內容 → 可載入的 LevelData（M4-04）。
// - 每間房：模組的基本體（加上沒用到的連接點的封牆、Boss 大門的封口）→ placeRoom（id 加上 r<序號>- 前綴）；
//   出生點只保留入口的（改名 start，放在第一個）；檢查點、區域、看板、導航連結照搬；列車路線跟著變換。
// - 隱藏平台的幾何（content）。
// - 整張地圖下方一個 killVolume（最低的房間地面 − killDepth）。
// - M4-05：Boss 大門外接上 M3-04 的競技場（world/levels/BossArena.ts 的 missionArena；坑裡另一個 killVolume）。
// - 生態區：biome 欄位與整張地圖範圍（含 Boss 預留空間）的遠景。
import type { Checkpoint, DecorItem, KillVolume, LevelData, LevelLabel, LevelPrimitive, LightGap, NavLink, SpawnPoint, Vec3Tuple, Zone } from '@/world/LevelData';
import {
  ROOM_KIT_CONFIG,
  connectorSeal,
  placeRoom,
  transformPoint,
  type RoomKitConfig,
  type TrainLine,
} from '@/world/rooms/RoomFormat';
import { biomeOf } from '@/world/rooms/biomes';
import { decorClashes } from '@/world/ruins/rules';
import { transformIce, transformVent, type IceZone, type VentMarker } from '@/hazards/roomHazards';
import { collectForgeHazards, type BeltZone, type MoltenZone, type PressMarker } from '@/hazards/forgeMarkers';
import { GardenHazardCollector, type MoverMarker, type SporeCloud, type VineMarker } from '@/hazards/gardenHazards';
import type { MissionContent } from '@/missions/generator/content';
import type { MissionLayout } from '@/missions/generator/layout';
import type { MissionArena } from '@/world/levels/BossArena';
import type { RoomLibrary } from '@/missions/generator/library';

export interface MissionLevelData extends LevelData {
  biome: string;
  trainLines: TrainLine[];
  /** M5-04a：結冰地面與液氮噴口（世界座標；沒有的生態區省略）。 */
  iceZones?: IceZone[];
  vents?: VentMarker[];
  /** M5-04b：熔融地面、輸送帶與液壓機。 */
  moltenZones?: MoltenZone[];
  belts?: BeltZone[];
  presses?: PressMarker[];
  /** M5-04c：彈射藤蔓、孢子霧、移動平台（世界座標；沒有的生態區省略）。 */
  vines?: readonly VineMarker[];
  sporeClouds?: readonly SporeCloud[];
  movers?: readonly MoverMarker[];
}

export interface AssembleOptions {
  id: string;
  name: string;
  kit?: RoomKitConfig;
  /** 加上生態區遠景（預設 true）。 */
  backdrop?: boolean;
  /** M4-05：接在 Boss 大門外的競技場（省略 = M4-04 的鐵捲門封住大門）。 */
  arena?: MissionArena | null;
}

export function assembleMission(layout: MissionLayout, content: MissionContent, lib: RoomLibrary, o: AssembleOptions): MissionLevelData {
  const kit = o.kit ?? ROOM_KIT_CONFIG;
  const primitives: LevelPrimitive[] = [];
  const spawnPoints: SpawnPoint[] = [];
  const checkpoints: Checkpoint[] = [];
  const zones: Zone[] = [];
  const labels: LevelLabel[] = [];
  const navLinks: NavLink[] = [];
  const trainLines: TrainLine[] = [];
  const lightGaps: LightGap[] = [];
  const decor: DecorItem[] = [];
  const iceZones: IceZone[] = [];
  const vents: VentMarker[] = [];
  const forge = { moltenZones: [] as MoltenZone[], belts: [] as BeltZone[], presses: [] as PressMarker[] };
  const garden = new GardenHazardCollector();
  const sealedBy = new Map<number, string[]>();
  for (const s of layout.sealed) (sealedBy.get(s.room) ?? sealedBy.set(s.room, []).get(s.room)!).push(s.connector);
  let lowest = Infinity;
  for (const r of layout.rooms) {
    const m = lib.byId.get(r.moduleId)!.module;
    const prefix = `r${r.index}-`;
    const extra: LevelPrimitive[] = [];
    for (const cid of sealedBy.get(r.index) ?? []) {
      const c = m.connectors.find((x) => x.id === cid)!;
      extra.push(...connectorSeal(c, kit, 'seal-'));
    }
    if (layout.bossDoor.room === r.index && !o.arena) {
      const c = m.connectors.find((x) => x.id === layout.bossDoor.connector)!;
      extra.push(...connectorSeal(c, kit, 'bossdoor-'));
    }
    const placed = placeRoom({ ...m, primitives: [...m.primitives, ...extra] }, r.transform, prefix);
    primitives.push(...placed.primitives);
    if (r.role === 'entry') {
      const s = placed.spawnPoints[0];
      if (s) spawnPoints.unshift({ ...s, id: 'start' });
    } else spawnPoints.push(...placed.spawnPoints);
    checkpoints.push(...placed.checkpoints);
    zones.push(...placed.zones);
    labels.push(...placed.labels);
    navLinks.push(...(placed.navLinks ?? []));
    lightGaps.push(...(placed.lightGaps ?? []));
    // M7-04：伸進別間房（或 Boss 競技場預留的空間）的構件略過；相鄰關係在這裡才知道。
    if (placed.decor) {
      const others = [...layout.rooms.filter((q) => q !== r).map((q) => q.bounds), layout.bossReserve];
      for (const d of placed.decor) if (!decorClashes(d, others)) decor.push({ ...d, room: r.index });
    }
    for (const tl of m.trainLines ?? []) trainLines.push({ ...tl, id: `${prefix}${tl.id}`, a: transformPoint(tl.a, r.transform), b: transformPoint(tl.b, r.transform) });
    for (const z of m.iceZones ?? []) iceZones.push(transformIce(z, r.transform, prefix));
    for (const v of m.vents ?? []) vents.push(transformVent(v, r.transform, prefix));
    collectForgeHazards(m, r.transform, prefix, forge);
    garden.add(m, r.transform, prefix);
    lowest = Math.min(lowest, r.transform.pos[1] + Math.min(0, ...m.floorLevels));
  }
  for (const h of content.hidden) primitives.push(...h.primitives);
  // M4-05：Boss 競技場（大門的鐵門改成執行期的閘門，由任務流程開關）。
  const arena = o.arena ?? null;
  if (arena) {
    primitives.push(...arena.primitives);
    checkpoints.push(arena.checkpoint);
    zones.push(arena.zone);
  }
  // Boss 大門前的區域（M4-05 的 Boss 房在這裡接上）。
  const door = layout.bossDoor.world;
  zones.push({
    id: 'boss-door',
    name: 'Boss 大門',
    pos: [door.pos[0], door.pos[1] + door.height / 2, door.pos[2]],
    size: door.dir === 'N' || door.dir === 'S' ? [door.width, door.height, 4] : [4, door.height, door.width],
    event: 'mission:bossDoor',
  });
  const b = layout.bounds;
  const kill: KillVolume = {
    id: 'mission-void',
    pos: [(b.min[0] + b.max[0]) / 2, lowest - kit.killDepth - 30, (b.min[2] + b.max[2]) / 2],
    size: [b.max[0] - b.min[0] + 400, 60, b.max[2] - b.min[2] + 400],
  };
  const data: MissionLevelData = {
    id: o.id,
    name: o.name,
    version: 1,
    biome: lib.biome,
    primitives,
    spawnPoints,
    checkpoints,
    killVolumes: arena ? [kill, arena.killVolume] : [kill],
    zones,
    labels,
    navLinks,
    trainLines,
  };
  if (lightGaps.length > 0) data.lightGaps = lightGaps;
  if (decor.length > 0) data.decor = decor;
  if (iceZones.length > 0) data.iceZones = iceZones;
  if (vents.length > 0) data.vents = vents;
  if (forge.moltenZones.length > 0) data.moltenZones = forge.moltenZones;
  if (forge.belts.length > 0) data.belts = forge.belts;
  if (forge.presses.length > 0) data.presses = forge.presses;
  garden.write(data);
  const biome = biomeOf(lib.biome);
  if (biome && o.backdrop !== false) {
    // M7-05：遠景地標對準樣板房間（天穹廣場）；沒有這間房時對準地圖中央。
    const hero = layout.rooms.find((r) => r.moduleId.startsWith('city-plaza'));
    const focus: Vec3Tuple | undefined = hero && [(hero.bounds.min[0] + hero.bounds.max[0]) / 2, hero.bounds.min[1], (hero.bounds.min[2] + hero.bounds.max[2]) / 2];
    const bd = biome.backdrop({ min: [b.min[0], b.min[2]], max: [b.max[0], b.max[2]], ...(focus ? { focus } : {}) });
    data.primitives = [...primitives, ...bd.primitives];
    data.labels = [...labels, ...bd.labels];
    data.trainLines = [...trainLines, ...bd.trainLines];
    if (bd.decor && bd.decor.length > 0) data.decor = [...decor, ...bd.decor];
  }
  return data;
}
