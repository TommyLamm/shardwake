import { describe, expect, it } from 'vitest';
import { ARENA_DRESSES, arenaDecor } from '@/boss/visuals/ArenaDress';
import { generateMission } from '@/missions/generator';
import { BOSS_ARENA, bossArenaPrimitives } from '@/world/levels/BossArena';
import type { RoomModule } from '@/world/rooms/RoomFormat';
import { ruinPiece } from '@/world/ruins/catalog';
import { decorClashes, validateDecor } from '@/world/ruins/rules';

const A = BOSS_ARENA;
/** 把競技場包成一間「房間」，套用和房間相同的放置規則。 */
function arenaRoom(biome: string): RoomModule {
  const [x0, z0] = A.wallMin;
  const [x1, z1] = A.wallMax;
  const anchors = [...A.pylons.map(([x, z], i) => ({ id: `柱頂 ${i}`, pos: [x, 12.2, z] })), ...A.platforms.map(([x, z], i) => ({ id: `高台 ${i}`, pos: [x + Math.sign(x - A.center[0]) * 2.4, 14, z + Math.sign(z - A.center[1]) * 2.4] }))];
  return {
    id: `arena-${biome}`, biome, size: [x1 - x0, A.wallHeight, z1 - z0], primitives: bossArenaPrimitives({ wallBottom: -10, pitFloor: true }), decor: arenaDecor(biome),
    connectors: [], enemySpawns: [], lootSpots: [], killVolumes: [], zones: [], labels: [], grappleAnchors: anchors,
    spawnPoints: [{ id: 'spawn', pos: A.spawn.pos, yaw: A.spawn.yaw }], checkpoints: [],
    wallRunSurfaces: [
      { a: [x0, 0, z0], b: [x1, 0, z0], height: A.wallHeight }, { a: [x0, 0, z1], b: [x1, 0, z1], height: A.wallHeight }, { a: [x1, 0, z0], b: [x1, 0, z1], height: A.wallHeight },
      { a: [x0, 0, z0], b: [x0, 0, A.entranceZ[0]], height: A.wallHeight }, { a: [x0, 0, A.entranceZ[1]], b: [x0, 0, z1], height: A.wallHeight },
    ],
  } as unknown as RoomModule;
}

describe('競技場的外觀（M7-15）', () => {
  it.each(Object.keys(ARENA_DRESSES))('%s：符合構件的放置規則（終端、撤離點、入口與抓鉤點淨空）', (biome) => {
    expect(validateDecor(arenaRoom(biome), { points: [{ id: '終端', pos: A.terminal.pos }, { id: '撤離點', pos: [A.floorMin[0] + 5, 0, A.center[1]] }] })).toEqual([]);
  });

  it.each(Object.keys(ARENA_DRESSES))('%s：任務地圖裡自成一批，不碰到其他房間；三角形在預算內', (biome) => {
    const m = generateMission(7, { biome });
    const n = m.layout.rooms.length;
    const mine = m.data.decor!.filter((d) => d.room === n);
    expect(mine.length).toBe(arenaDecor(biome).length);
    const boxes = m.layout.rooms.map((r) => r.bounds);
    expect(mine.filter((d) => decorClashes(d, boxes)).map((d) => d.kind)).toEqual([]);
    const tri = (detail: 0 | 1 | 2, density: number): number => mine.reduce((s, d) => s + ruinPiece(d, { detail, density }, biome).triangles, 0);
    expect(tri(1, 1)).toBeLessThan(60_000);
    expect(tri(2, 2)).toBeLessThan(180_000);
  });

  it('舊的發光條與標線都移除了；坑緣是斷續的刻線', () => {
    const p = bossArenaPrimitives();
    expect(p.filter((x) => /^glow-|^boss-ring/.test(x.id ?? ''))).toEqual([]);
    const edge = p.filter((x) => /^boss-edge/.test(x.id ?? ''));
    expect(edge.length).toBeGreaterThan(60);
    expect(edge.every((x) => x.flags?.noCollide && x.material === 'arenaEdge')).toBe(true);
  });
});
