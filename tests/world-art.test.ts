// M6-03 場景美術：石材與裝甲板圖樣、立面、斜角盒、環境光遮蔽體積、裝飾網格，以及「場景裡沒有霓虹邊條」。
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Rng } from '@/core/Rng';
import { generateMission } from '@/missions/generator';
import { bevelBoxGeometry, flatTrimeshGeometry, primitiveLocalGeometry } from '@/world/LevelBuilder';
import type { LevelPrimitive } from '@/world/LevelData';
import { createHubData } from '@/world/levels/Hub';
import { createTrainingGroundData } from '@/world/levels/TrainingGround';
import { bossArenaPrimitives } from '@/world/levels/BossArena';
import { LEVEL_MATERIAL_TABLE, PATTERNS } from '@/world/MaterialDefs';
import { buildOcclusionVolume, OCCLUSION_CONFIG, type OcclusionVolume } from '@/world/OcclusionVolume';
import { leafBlob } from '@/world/rooms/domeGarden/plants';
import { crystalMesh, hullMesh, ringMesh, type PropMesh } from '@/world/rooms/props';
import { BIOME_IDS } from '@/world/rooms/biomes';
import { buildCoolantRooms } from '@/world/rooms/coolantCore';
import { buildGardenRooms } from '@/world/rooms/domeGarden';
import { buildForgeRooms } from '@/world/rooms/forgeWorks';
import { buildSkyCityRooms } from '@/world/rooms/skyCity';
import { generatePattern, hashBytes, type PatternSpec } from '@/world/Textures';

const SLABS = Object.entries(PATTERNS as Record<string, PatternSpec>).filter(([, p]) => p.kind === 'slab' || p.kind === 'facade');

describe('圖樣', () => {
  it('石材、裝甲板與立面：同種子相同、不同圖樣不同、左右與上下無縫', () => {
    const N = 64;
    const seen = new Set<string>();
    for (const [id, spec] of SLABS) {
      const a = generatePattern(spec, N, (spec as { tile?: number }).tile ?? 5);
      const b = generatePattern(spec, N, (spec as { tile?: number }).tile ?? 5);
      const h = String(hashBytes(a.albedo));
      expect(String(hashBytes(b.albedo)), id).toBe(h);
      expect(seen.has(h), `${id} 與其他圖樣相同`).toBe(false);
      seen.add(h);
      // 無縫：跨邊界的平均差不比內部相鄰列的平均差大太多。
      const diff = (get: (i: number, k: number) => number): number[] =>
        Array.from({ length: N }, (_, k) => {
          let d = 0;
          for (let i = 0; i < N; i++) d += Math.abs(get(i, k) - get(i, (k + 1) % N));
          return d / N;
        });
      const px = (x: number, y: number): number => a.albedo[(y * N + x) * 4]!;
      for (const row of [diff((i, k) => px(k, i)), diff((i, k) => px(i, k))]) {
        expect(row[N - 1]!, id).toBeLessThanOrEqual(Math.max(...row.slice(0, N - 1)) + 6);
      }
    }
    expect(SLABS.length).toBeGreaterThan(12);
  }, 30_000);
});

describe('幾何', () => {
  const centroidOut = (g: THREE.BufferGeometry): number => {
    const p = g.getAttribute('position');
    const idx = g.getIndex();
    const n = idx ? idx.count : p.count;
    const v = [0, 1, 2].map(() => new THREE.Vector3());
    let bad = 0;
    for (let i = 0; i < n; i += 3) {
      v.forEach((q, k) => q.fromBufferAttribute(p, idx ? idx.getX(i + k) : i + k));
      const c = v[0]!.clone().add(v[1]!).add(v[2]!).divideScalar(3);
      const nn = v[1]!.clone().sub(v[0]!).cross(v[2]!.clone().sub(v[0]!));
      if (nn.lengthSq() > 1e-12 && nn.dot(c) <= 0) bad++;
    }
    return bad;
  };

  it('斜角盒：外框與原本的盒子相同、三角形都朝外、法線是單位長', () => {
    for (const size of [[2, 1, 3], [10, 0.4, 0.4], [1, 1, 1]] as const) {
      const g = bevelBoxGeometry(size[0], size[1], size[2], 0.04);
      g.computeBoundingBox();
      const s = g.boundingBox!.getSize(new THREE.Vector3());
      expect([s.x, s.y, s.z].map((x) => +x.toFixed(5))).toEqual([...size]);
      expect(centroidOut(g)).toBe(0);
      const n = g.getAttribute('normal');
      for (let i = 0; i < n.count; i++) expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 3);
    }
  });

  it('斜角只影響外觀：關卡幾何開關斜角的包圍盒相同', () => {
    const p: LevelPrimitive = { type: 'box', material: 'wall', pos: [0, 0, 0], size: [4, 2, 1] };
    const box = (b: boolean): THREE.Box3 => {
      const g = primitiveLocalGeometry(p, b);
      g.computeBoundingBox();
      return g.boundingBox!;
    };
    expect(box(true).equals(box(false))).toBe(true);
    expect(primitiveLocalGeometry(p, true).getAttribute('position').count).toBeGreaterThan(primitiveLocalGeometry(p, false).getAttribute('position').count);
  });

  it('車身與碎晶朝外；圓環與葉叢帶單位法線；葉叢不超出半徑且可重現', () => {
    const tri = (m: PropMesh): THREE.BufferGeometry => flatTrimeshGeometry(m.vertices, m.indices, undefined, m.normals);
    expect(centroidOut(tri(hullMesh([[-2, 0.8, -0.5, 0.5], [0, 1, -0.6, 0.6], [2, 0.8, -0.5, 0.5]], 0.15)))).toBe(0);
    expect(centroidOut(tri(crystalMesh(0.2, 0.42)))).toBe(0);
    const ring = ringMesh(0.5, 0.06, 20, 6);
    const leaf = leafBlob(1, 2, 3, 0.8, 0.5, 0.6, new Rng(5));
    for (const m of [ring, leaf]) {
      expect(m.normals!.length).toBe(m.vertices.length);
      for (let i = 0; i < m.normals!.length; i += 3) expect(Math.hypot(m.normals![i]!, m.normals![i + 1]!, m.normals![i + 2]!)).toBeCloseTo(1, 1);
    }
    for (let i = 0; i < leaf.vertices.length; i += 3) {
      expect(Math.abs(leaf.vertices[i]! - 1)).toBeLessThanOrEqual(0.801);
      expect(Math.abs(leaf.vertices[i + 1]! - 2)).toBeLessThanOrEqual(0.501);
      expect(Math.abs(leaf.vertices[i + 2]! - 3)).toBeLessThanOrEqual(0.601);
    }
    expect(leafBlob(1, 2, 3, 0.8, 0.5, 0.6, new Rng(5))).toEqual(leaf);
  });
});

describe('環境光遮蔽體積', () => {
  const at = (v: OcclusionVolume, x: number, y: number, z: number): number => {
    const i = [x, y, z].map((p, k) => Math.floor((p - v.min[k]!) / v.cell[k]!));
    return v.data[i[0]! + v.nx * (i[1]! + v.ny * i[2]!)]! / 255;
  };
  const box = (pos: [number, number, number], size: [number, number, number], flags?: LevelPrimitive['flags']): LevelPrimitive => ({ type: 'box', material: 'wall', pos, size, ...(flags ? { flags } : {}) });

  it('空地開闊、牆角較暗、有頂的房間內最暗；裝飾不算；格數有上限', () => {
    const floor = box([0, -0.5, 0], [60, 1, 60]);
    const wall = box([-20, 5, 0], [1, 10, 60]);
    const wall2 = box([0, 5, -20], [40, 10, 1]);
    const room = [box([15, 6.5, 15], [14, 1, 14]), box([8, 3, 15], [1, 7, 14]), box([22, 3, 15], [1, 7, 14]), box([15, 3, 8], [14, 7, 1])];
    const v = buildOcclusionVolume([floor, wall, wall2, ...room], () => true)!;
    const open = at(v, 0, 2.5, 5);
    const corner = at(v, -18, 1.5, -18);
    const inside = at(v, 15, 2.5, 12);
    expect(open).toBeGreaterThan(0.8);
    expect(corner).toBeLessThan(open - 0.1);
    expect(inside).toBeLessThan(corner - 0.1);
    expect(v.nx * v.ny * v.nz).toBeLessThanOrEqual(OCCLUSION_CONFIG.maxCells);
    const deco = buildOcclusionVolume([floor, wall, wall2, ...room, box([0, 5, 5], [6, 1, 6], { noCollide: true })], () => true)!;
    expect(hashBytes(deco.data)).toBe(hashBytes(v.data));
    expect(buildOcclusionVolume([], () => true)).toBeNull();
  });

  it('任務大地圖也在格數上限內，一秒內算完', () => {
    const d = generateMission(7, { biome: 'forgeWorks' }).data;
    const t = performance.now();
    const v = buildOcclusionVolume(d.primitives, (m) => LEVEL_MATERIAL_TABLE[m]?.kind !== 'glass')!;
    expect(performance.now() - t).toBeLessThan(1000);
    expect(v.nx * v.ny * v.nz).toBeLessThanOrEqual(OCCLUSION_CONFIG.maxCells);
  });
});

describe('美術規則', () => {
  it('關卡、房間、任務地圖與 Boss 場都不用青色與洋紅的發光條', () => {
    const neon = (list: readonly LevelPrimitive[]): string[] => list.filter((p) => p.material === 'glowCyan' || p.material === 'glowMagenta').map((p) => p.id ?? '?');
    expect(neon(createHubData().primitives)).toEqual([]);
    expect(neon(createTrainingGroundData().primitives)).toEqual([]);
    expect(neon(bossArenaPrimitives())).toEqual([]);
    for (const room of [...buildSkyCityRooms(), ...buildCoolantRooms(), ...buildForgeRooms(), ...buildGardenRooms()]) expect(neon(room.primitives), room.id).toEqual([]);
    for (const biome of BIOME_IDS) expect(neon(generateMission(3, { biome }).data.primitives), biome).toEqual([]);
  });

  it('裝飾網格（車身、葉叢、碎晶）都沒有碰撞；有碰撞的綠籬與抓鉤點不畫出方塊', () => {
    for (const biome of BIOME_IDS) {
      for (const p of generateMission(2, { biome }).data.primitives) {
        if (/hedge$/.test(p.id ?? '') && p.type === 'box') expect(p.flags?.noRender, p.id).toBe(true);
        if (p.material === 'grapple' && p.type === 'box') expect(p.flags?.noRender, p.id).toBe(true);
        if (/(car|prop|hedge|grapple-(core|ring))-\d+$/.test(p.id ?? '')) expect(p.flags?.noCollide, p.id).toBe(true);
      }
    }
  });
});
