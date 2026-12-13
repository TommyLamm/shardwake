// 任務關卡（M4-04）：generateMission 的結果包成可載入的 Level（M4-05 的任務流程使用）。
// 關卡 id = mission-<8 位十六進位種子>；SceneFlow 的目的地 'mission:<種子>'；網址 #mission=<種子> 開機直接進入。
import type { Vec3Like } from '@/physics/Physics';
import { DataLevel } from '@/world/Level';
import { generateMission, type Mission, type MissionParams, type PlacedRoom, type RoomEncounter } from '@/missions/generator';

export class MissionLevel extends DataLevel {
  readonly mission: Mission;

  constructor(mission: Mission) {
    super(mission.data);
    this.mission = mission;
  }

  /** 由種子產生任務並包成關卡（生成在載入畫面中完成）。 */
  static create(seed: number, params?: MissionParams): MissionLevel {
    return new MissionLevel(generateMission(seed, params));
  }

  /** p 所在的房間（房間的世界 AABB；不在任何房間內回傳 null）。 */
  roomAt(p: Readonly<Vec3Like>): PlacedRoom | null {
    for (const r of this.mission.layout.rooms) {
      const b = r.bounds;
      if (p.x >= b.min[0] && p.x <= b.max[0] && p.y >= b.min[1] - 1 && p.y <= b.max[1] && p.z >= b.min[2] && p.z <= b.max[2]) return r;
    }
    return null;
  }

  /** 房間的遭遇戰（沒有時 null）。 */
  encounterOf(room: number): RoomEncounter | null {
    return this.mission.content.encounters.find((e) => e.room === room) ?? null;
  }
}
