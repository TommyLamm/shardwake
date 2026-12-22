// 導航網格不得有落在實心方塊內部的可走區域（M5-08 自動試玩：最後一隻敵人困在高台裡，房間清不完）。
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { NavWorld } from '@/ai/nav/NavMesh';
import { primitiveTransform } from '@/world/LevelBuilder';
import type { LevelData } from '@/world/LevelData';
import { buildCoolantRooms } from '@/world/rooms/coolantCore';
import { buildGardenRooms } from '@/world/rooms/domeGarden';
import { buildForgeRooms } from '@/world/rooms/forgeWorks';
import { roomPreviewData } from '@/world/rooms/RoomFormat';
import { buildSkyCityRooms } from '@/world/rooms/skyCity';

const BIOMES = { skyCity: buildSkyCityRooms, coolantCore: buildCoolantRooms, forgeWorks: buildForgeRooms, domeGarden: buildGardenRooms };

const pos = new THREE.Vector3();
const quat = new THREE.Quaternion();
const p = new THREE.Vector3();

/** 導航三角形的重心落在實心方塊內部（離各面至少 margin）的清單。 */
function buriedTriangles(nav: NavWorld, data: Pick<LevelData, 'primitives'>, margin = 0.15): string[] {
  const geo = nav.debugGeometry()!;
  const out: string[] = [];
  const boxes = data.primitives.flatMap((b) => ((b.type === 'box' || b.type === 'cylinder') && !b.flags?.noCollide && !b.flags?.noNav ? [b] : []));
  const at = (i: number, k: number): number => geo.positions[geo.indices[i]! * 3 + k]!;
  for (let t = 0; t < geo.indices.length; t += 3) {
    const c = [0, 1, 2].map((k) => (at(t, k) + at(t + 1, k) + at(t + 2, k)) / 3);
    for (const b of boxes) {
      primitiveTransform(b, pos, quat);
      // 抬高 0.5 m：貼在方塊底面或地板上的可走面也算在內部。
      p.set(c[0]!, c[1]! + 0.5, c[2]!).sub(pos).applyQuaternion(quat.clone().invert());
      const inside = b.type === 'cylinder' ? Math.hypot(p.x, p.z) < b.size[0] / 2 - margin : Math.abs(p.x) < b.size[0] / 2 - margin && Math.abs(p.z) < b.size[2] / 2 - margin;
      if (inside && Math.abs(p.y) < b.size[1] / 2 - margin) {
        out.push(`${b.id ?? '?'}@${c.map((v) => v.toFixed(1)).join(',')}`);
        break;
      }
    }
  }
  return out;
}

describe('導航網格與實心方塊', () => {
  beforeAll(async () => {
    await NavWorld.init();
  });

  for (const [id, build] of Object.entries(BIOMES))
    it(`${id}：每個房間模組的實心方塊內部都沒有可走區域`, { timeout: 120_000 }, () => {
      const nav = new NavWorld();
      const bad: string[] = [];
      for (const m of build()) {
        const d = roomPreviewData(m);
        expect(nav.build(d).ok, m.id).toBe(true);
        const ids = new Set(buriedTriangles(nav, d).map((s) => s.split('@')[0]));
        if (ids.size > 0) bad.push(`${m.id}：${[...ids].slice(0, 6).join('、')}（${ids.size} 個方塊）`);
      }
      nav.dispose();
      expect(bad).toEqual([]);
    });
});
