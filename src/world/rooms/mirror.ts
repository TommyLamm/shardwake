// 房間模組的鏡像（M6-04）：左右對調（x → −x）的副本。牆、門、標記、機關、導航連結與裝飾網格一起鏡射，看板的字不反轉。
// 鏡像沿用同一套驗證規則；生成器把它當成同一個房型（baseRoomId），同一張地圖不會同時出現原版與鏡像。
import type { DecorItem, LevelPrimitive, Vec3Tuple } from '@/world/LevelData';
import type { ConnectorDir, RoomModule } from '@/world/rooms/RoomFormat';

export const MIRROR_SUFFIX = '~m';

export function mirrorId(id: string): string {
  return `${id}${MIRROR_SUFFIX}`;
}

/** 鏡像 id → 原本的模組 id（不是鏡像時原樣回傳）。 */
export function baseRoomId(id: string): string {
  return id.endsWith(MIRROR_SUFFIX) ? id.slice(0, -MIRROR_SUFFIX.length) : id;
}

const flip = (p: Vec3Tuple): Vec3Tuple => [p[0] === 0 ? 0 : -p[0], p[1], p[2]];
const neg = (v: number): number => (v === 0 ? 0 : -v);
const flipDir = (d: ConnectorDir): ConnectorDir => (d === 'E' ? 'W' : d === 'W' ? 'E' : d);
/** 看板上的方向箭頭跟著對調。 */
const flipArrows = (s: string): string => s.replace(/[←→]/g, (c) => (c === '←' ? '→' : '←'));

function flipX(v: readonly number[]): number[] {
  const out = [...v];
  for (let i = 0; i < out.length; i += 3) out[i] = neg(out[i]!);
  return out;
}

/** 鏡射的旋轉：繞 X 不變，繞 Y、Z 反向（對任何歐拉順序都成立）。 */
export function mirrorPrimitive(p: LevelPrimitive): LevelPrimitive {
  const out = { ...p, pos: flip(p.pos), ...(p.rot ? { rot: [p.rot[0], neg(p.rot[1]), neg(p.rot[2])] as Vec3Tuple } : {}) } as LevelPrimitive;
  if (p.type === 'trimesh' && out.type === 'trimesh') {
    out.vertices = flipX(p.vertices);
    if (p.normals) out.normals = flipX(p.normals);
    // 三角形的繞行方向反過來，正面才會朝外。
    const ix = [...p.indices];
    for (let i = 0; i < ix.length; i += 3) [ix[i + 1], ix[i + 2]] = [ix[i + 2]!, ix[i + 1]!];
    out.indices = ix;
  }
  return out;
}

/** 鏡射遺跡構件（M7-04）：位置與旋轉同上，形狀由 mirror 旗標左右對調（RuinDecor 會讓字形維持正向）。 */
export function mirrorDecor(d: DecorItem): DecorItem {
  const { mirror, ...rest } = d;
  return { ...rest, pos: flip(d.pos), ...(d.rot ? { rot: [d.rot[0], neg(d.rot[1]), neg(d.rot[2])] as Vec3Tuple } : {}), ...(mirror ? {} : { mirror: true }) };
}

export function mirrorModule(m: RoomModule): RoomModule {
  const at = <T extends { pos: Vec3Tuple }>(list: readonly T[]): T[] => list.map((x) => ({ ...x, pos: flip(x.pos) }));
  const facing = <T extends { pos: Vec3Tuple; yaw: number }>(list: readonly T[]): T[] => list.map((x) => ({ ...x, pos: flip(x.pos), yaw: neg(x.yaw) }));
  const out: RoomModule = {
    ...m,
    id: mirrorId(m.id),
    primitives: m.primitives.map(mirrorPrimitive),
    connectors: m.connectors.map((c) => ({ ...c, pos: flip(c.pos), dir: flipDir(c.dir) })),
    spawnPoints: facing(m.spawnPoints),
    checkpoints: facing(m.checkpoints),
    killVolumes: at(m.killVolumes),
    zones: m.zones.map((z) => ({ ...z, pos: flip(z.pos), ...(z.spawn ? { spawn: { pos: flip(z.spawn.pos), yaw: neg(z.spawn.yaw) } } : {}) })),
    labels: facing(m.labels).map((l) => ({ ...l, text: flipArrows(l.text), ...(l.sub ? { sub: flipArrows(l.sub) } : {}) })),
    navLinks: (m.navLinks ?? []).map((l) => ({ ...l, start: flip(l.start), end: flip(l.end) })),
    enemySpawns: at(m.enemySpawns),
    coverPoints: facing(m.coverPoints),
    lootSpots: at(m.lootSpots),
    grappleAnchors: at(m.grappleAnchors),
    wallRunSurfaces: m.wallRunSurfaces.map((w) => ({ ...w, a: flip(w.a), b: flip(w.b) })),
  };
  if (m.lightGaps) out.lightGaps = at(m.lightGaps).map((g) => ({ ...g, ...(g.yaw ? { yaw: neg(g.yaw) } : {}) }));
  if (m.decor) out.decor = m.decor.map(mirrorDecor);
  if (m.trainLines) out.trainLines = m.trainLines.map((t) => ({ ...t, a: flip(t.a), b: flip(t.b) }));
  if (m.iceZones) out.iceZones = at(m.iceZones);
  if (m.vents) out.vents = at(m.vents).map((v) => ({ ...v, dir: flip(v.dir) }));
  if (m.moltenZones) out.moltenZones = at(m.moltenZones);
  if (m.belts) out.belts = at(m.belts).map((b) => ({ ...b, dir: flip(b.dir) }));
  if (m.presses) out.presses = at(m.presses);
  if (m.vines) out.vines = at(m.vines).map((v) => ({ ...v, target: flip(v.target) }));
  if (m.sporeClouds) out.sporeClouds = at(m.sporeClouds);
  if (m.movers) out.movers = m.movers.map((v) => ({ ...v, from: flip(v.from), to: flip(v.to) }));
  return out;
}
