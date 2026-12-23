// 撤離點站得住（M5-08）：以真正的物理與關卡碰撞站在撤離點上，沒有被卡住、推開或掉下去；附近沒有會移動玩家的機關。
// 起因：60 分鐘記憶體測試有一次在穹頂花園等不到結算畫面（docs/plans/M5-08-release-v1.md）。
import { beforeAll, describe, expect, it } from 'vitest';
import { MISSION_FLOW_CONFIG } from '@/missions/flow/config';
import { generateMission } from '@/missions/generator';
import { Physics } from '@/physics/Physics';
import type { Vec3Tuple } from '@/world/LevelData';
import { MovementSim } from './helpers/movementSim';

beforeAll(async () => {
  await Physics.init();
});

describe('撤離點', () => {
  it('四個生態區各 10 個種子：站滿撤離時間不會離開範圍，附近沒有藤蔓、輸送帶、移動平台等機關', () => {
    const { extractHold, debriefDelay, extractRadius } = MISSION_FLOW_CONFIG;
    for (const biome of ['skyCity', 'coolantCore', 'forgeWorks', 'domeGarden']) {
      for (let i = 1; i <= 10; i++) {
        const where = `${biome} 種子 ${i}`;
        const m = generateMission(Math.imul(i, 2654435761) >>> 0, { biome });
        const d = m.data;
        const e = m.arena!.extract;
        const near = (p: Vec3Tuple): boolean => Math.hypot(p[0] - e[0], p[2] - e[2]) < extractRadius + 5 && Math.abs(p[1] - e[1]) < 5;
        const hazards = [...(d.vines ?? []), ...(d.belts ?? []), ...(d.presses ?? []), ...(d.vents ?? []), ...(d.moltenZones ?? []), ...(d.sporeClouds ?? [])];
        expect(hazards.filter((h) => near(h.pos)), where).toEqual([]);
        expect((d.movers ?? []).filter((h) => near(h.from) || near(h.to)), where).toEqual([]);
        const primitives = d.primitives.filter((p) => !p.flags?.noCollide && (p.type === 'trimesh' || (Math.abs(p.pos[0] - e[0]) < 20 + p.size[0] && Math.abs(p.pos[2] - e[2]) < 20 + p.size[2])));
        const sim = new MovementSim({ primitives, spawn: { pos: [e[0], e[1] + 0.1, e[2]] }, killVolumes: d.killVolumes, checkpoints: d.checkpoints });
        for (let s = 0; s < (extractHold + debriefDelay) * 120; s++) sim.step();
        const p = sim.player.position;
        expect(Math.hypot(p.x - e[0], p.z - e[2]), where).toBeLessThan(0.1);
        expect(Math.abs(p.y - e[1]), where).toBeLessThan(0.2);
        sim.dispose();
      }
    }
  });
});
