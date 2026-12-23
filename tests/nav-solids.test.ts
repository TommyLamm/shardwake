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

  // 12 m 高天橋兩端的高台只有抓鉤上得去，也沒有跳下的連結：那裡的生成點本來就是孤島（玩家可以勾上去或從下面打）。
  const ISLANDS = new Set(['city-canyon', 'cool-ravine', 'forge-casting', 'dome-valley']);

  it('每個敵人生成點都走得到房間入口（M5-08：育苗棚架步道上的掩體把北段切斷，最後一隻哨兵下不來）', { timeout: 120_000 }, () => {
    const nav = new NavWorld();
    const bad: string[] = [];
    const reaches = (a: readonly number[], b: readonly number[]): boolean => {
      const from = { x: 0, y: 0, z: 0 };
      const to = { x: 0, y: 0, z: 0 };
      if (!nav.closestPoint({ x: a[0]!, y: a[1]!, z: a[2]! }, from) || !nav.closestPoint({ x: b[0]!, y: b[1]!, z: b[2]! }, to)) return false;
      const path: { x: number; y: number; z: number }[] = [];
      const end = path[nav.findPath(from, to, path) - 1];
      return !!end && Math.hypot(end.x - to.x, end.z - to.z) < 1 && Math.abs(end.y - to.y) < 1;
    };
    for (const build of Object.values(BIOMES))
      for (const m of build()) {
        const d = roomPreviewData(m);
        expect(nav.build(d).ok, m.id).toBe(true);
        const door = d.checkpoints[0]!.pos;
        for (const s of m.enemySpawns) {
          if (ISLANDS.has(m.id) && s.pos[1] === 12) continue;
          // 只要求下得來：3～4 m 的走道是單向跳下，敵人會自己下來找玩家。
          if (!reaches(s.pos, door)) bad.push(`${m.id} ${s.pos.join(',')}`);
        }
      }
    nav.dispose();
    expect(bad).toEqual([]);
  });

  it('跳下連結的落點正上方沒有實心方塊（M5-08：玻璃峽谷的連結落在 6 m 平台底下，走這條路的人會停在平台上）', () => {
    const bad: string[] = [];
    let drops = 0;
    for (const build of Object.values(BIOMES))
      for (const m of build()) {
        const d = roomPreviewData(m);
        for (const l of d.navLinks ?? []) {
          const [hi, lo] = l.start[1] >= l.end[1] ? [l.start, l.end] : [l.end, l.start];
          if (l.bidirectional || hi[1] - lo[1] < 1) continue;
          drops++;
          const over = d.primitives.find((b) => {
            if ((b.type !== 'box' && b.type !== 'cylinder') || b.flags?.noCollide) return false;
            primitiveTransform(b, pos, quat);
            const inv = quat.clone().invert();
            for (let y = lo[1] + 0.5; y < hi[1] + 1; y += 0.1) {
              p.set(lo[0], y, lo[2]).sub(pos).applyQuaternion(inv);
              if (Math.abs(p.x) < b.size[0] / 2 && Math.abs(p.y) < b.size[1] / 2 && Math.abs(p.z) < b.size[2] / 2) return true;
            }
            return false;
          });
          if (over) bad.push(`${m.id} ${l.id}：${over.id}`);
        }
      }
    expect(drops).toBeGreaterThan(20);
    expect(bad).toEqual([]);
  });
});
