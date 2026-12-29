// 目標導引（M7-20）：玩家一陣子沒有往目標前進、附近又沒有敵人時，在地上畫一條往目標的淡晶紋線（MissionVisuals.showGuide）。
// 只算時機與路線：路線取自導航網格，用路徑長度判斷有沒有前進（直線距離在繞路時會誤判）。純外觀，不改任務流程。
import type { Vec3Like } from '@/physics/Physics';
import type { ConfigSchema } from '@/debug/DebugPanel';

export interface GuideConfig {
  /** 多久沒有前進就提示（s）；路徑縮短這麼多（m）算前進。 */
  idle: number;
  progress: number;
  /** 這個範圍內有活著的敵人時不提示（m）；離目標這麼近時也不提示（m）。 */
  enemyRange: number;
  arrive: number;
  /** 多久查一次路徑（s）。 */
  interval: number;
}
export const GUIDE_CONFIG: GuideConfig = { idle: 8, progress: 1.5, enemyRange: 30, arrive: 7, interval: 4 };
export const GUIDE_PANEL: ConfigSchema<GuideConfig> = {
  idle: { label: '沒前進多久 s', min: 2, max: 30, step: 1 },
  progress: { label: '算前進 m', min: 0.5, max: 10, step: 0.5 },
  enemyRange: { label: '附近敵人 m', min: 5, max: 60, step: 1 },
  arrive: { label: '離目標不提示 m', min: 2, max: 20, step: 1 },
  interval: { label: '查路徑間隔 s', min: 0.25, max: 5, step: 0.25 },
};

export interface GuideHost {
  /** 目前最近的目標（沒有時 null）。 */
  goal(from: Readonly<Vec3Like>): Readonly<Vec3Like> | null;
  findPath(from: Readonly<Vec3Like>, to: Readonly<Vec3Like>, out: Vec3Like[]): number;
  enemyNear(p: Readonly<Vec3Like>, range: number): boolean;
  show(points: readonly Readonly<Vec3Like>[], n: number): void;
}

export class ObjectiveGuide {
  private readonly path: Vec3Like[] = [];
  private readonly last: Vec3Like = { x: 0, y: 0, z: 0 };
  private hasGoal = false;
  private best = Infinity;
  private idle = 0;
  private timer = 0;
  /** 提示過幾次（測試與除錯）。 */
  shows = 0;

  constructor(
    private readonly host: GuideHost,
    readonly config: GuideConfig = GUIDE_CONFIG,
  ) {}

  reset(): void {
    this.hasGoal = false;
    this.best = Infinity;
    this.idle = 0;
    this.timer = 0;
  }

  update(dt: number, player: Readonly<Vec3Like>, active: boolean): void {
    if (!active) {
      this.reset();
      return;
    }
    this.idle += dt;
    this.timer -= dt;
    if (this.timer > 0) return;
    const c = this.config;
    this.timer = c.interval;
    const goal = this.host.goal(player);
    if (!goal || this.host.enemyNear(player, c.enemyRange)) {
      this.reset();
      this.timer = 1;
      return;
    }
    const moved = Math.hypot(goal.x - this.last.x, goal.y - this.last.y, goal.z - this.last.z) > 1;
    if (!this.hasGoal || moved) {
      this.hasGoal = true;
      this.last.x = goal.x;
      this.last.y = goal.y;
      this.last.z = goal.z;
      this.best = Infinity;
      this.idle = 0;
    }
    const n = this.host.findPath(player, goal, this.path);
    if (n < 2) return;
    let len = 0;
    for (let i = 1; i < n; i++) {
      const a = this.path[i - 1]!;
      const b = this.path[i]!;
      len += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    }
    if (len < c.arrive || len < this.best - c.progress) {
      this.best = len;
      this.idle = 0;
      return;
    }
    if (this.idle < c.idle) return;
    this.idle = 0;
    this.best = len;
    this.shows++;
    this.host.show(this.path, n);
  }
}
