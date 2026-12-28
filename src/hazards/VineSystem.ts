// 彈射藤蔓（M5-04c）：玩家站上藤蔓墊就以固定的飛行時間彈到標示的落點（初速依腳底位置與目前重力計算，踩在墊子哪裡、低重力修飾詞下都落在同一點）。
// 彈射後保留空中控制，並重設二段跳與 Dash。墊子、落點圈與弧線的標記是房間幾何（GardenKit.vine）。
// 玩家自己的動作不受時間緩流影響，所以這個系統沒有 timeScale。
import { SystemOrder, type GameSystem } from '@/core/Game';
import type { ParamSpec } from '@/debug/DebugPanel';
import { launchVelocity, type VineMarker } from '@/hazards/gardenHazards';
import type { Vec3Like } from '@/physics/Physics';

export interface VineConfig {
  enabled: boolean;
  /** 同一個墊子再次彈射的間隔（s；避免彈射的那一步重複觸發）。 */
  rearm: number;
  /** 腳底離墊面多高以內算踩到（m）。 */
  height: number;
}

export const VINE_CONFIG: VineConfig = { enabled: true, rearm: 0.4, height: 0.25 };

export const VINE_PANEL: Partial<Record<keyof VineConfig, ParamSpec>> = {
  enabled: { label: '啟用' },
  rearm: { label: '再次觸發間隔 s', min: 0.1, max: 3, step: 0.05 },
  height: { label: '觸發高度 m', min: 0.05, max: 1, step: 0.05 },
};

export interface VinePlayer {
  readonly position: Readonly<Vec3Like>;
  readonly grounded: boolean;
  readonly gravityScale: number;
  readonly config: { readonly gravity: number };
  launch(v: Readonly<Vec3Like>): void;
}

export interface VineSystemOptions {
  getPlayer: () => VinePlayer | null;
  onLaunch?: (at: Readonly<Vec3Like>) => void;
  config?: VineConfig;
}

export class VineSystem implements GameSystem {
  readonly name = 'vines';
  /** 在玩家之前：這一步踩著墊子（上一步的地面探測）就在這一步彈出。 */
  readonly order = SystemOrder.player - 4;
  readonly config: VineConfig;
  readonly stats = { launches: 0 };
  /** 最近一次彈射的墊子。 */
  last: VineMarker | null = null;
  /** 目前關卡的彈射墊（用 setVines 換）。 */
  vines: readonly VineMarker[] = [];
  private rearm = 0;
  private readonly v: Vec3Like = { x: 0, y: 0, z: 0 };

  constructor(private readonly o: VineSystemOptions) {
    this.config = o.config ?? VINE_CONFIG;
  }

  get count(): number {
    return this.vines.length;
  }

  setVines(list: readonly VineMarker[]): void {
    this.vines = list;
    this.rearm = 0;
    this.last = null;
  }

  fixedUpdate(dt: number): void {
    if (this.vines.length === 0) return;
    if (this.rearm > 0) this.rearm -= dt;
    if (!this.config.enabled || this.rearm > 0) return;
    const p = this.o.getPlayer();
    if (!p || !p.grounded) return;
    for (const m of this.vines) {
      if (Math.abs(p.position.y - m.pos[1]) > this.config.height || Math.hypot(p.position.x - m.pos[0], p.position.z - m.pos[2]) > m.radius) continue;
      p.launch(launchVelocity(p.position, m.target, m.time, p.config.gravity * p.gravityScale, this.v));
      this.rearm = this.config.rearm;
      this.last = m;
      this.stats.launches++;
      this.o.onLaunch?.(p.position);
      return;
    }
  }
}
