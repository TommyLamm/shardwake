// 孢子霧（M5-04c）：站在霧裡逐漸累積，累積滿才開始受傷，離開後消退。累積時腳邊出現進度圈（和敵人的地面預警同一種語言）。
// 霧只傷害玩家；時間緩流（timeScale）讓累積與消退一起變慢。外觀（貼地的低矮薄霧，不遮預警）在 GardenHazardVisuals.ts。
import type { DamageInfo, Damageable } from '@/combat/Damage';
import { createDamageInfo } from '@/combat/Damage';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type GameSystem } from '@/core/Game';
import type { ParamSpec } from '@/debug/DebugPanel';
import { drawExposure, drawSpore } from '@/fx/threat/adapters/hazards';
import type { ThreatSystem } from '@/fx/threat/ThreatSystem';
import type { SporeCloud } from '@/hazards/gardenHazards';
import type { Vec3Like } from '@/physics/Physics';

export interface SporeConfig {
  enabled: boolean;
  /** 從 0 累積到滿、從滿消退到 0 的時間（s）。 */
  fill: number;
  decay: number;
  /** 累積滿之後的傷害間隔（s）與每次傷害。 */
  tick: number;
  damage: number;
}

export const SPORE_CONFIG: SporeConfig = { enabled: true, fill: 2.6, decay: 1.8, tick: 0.5, damage: 7 };

export const SPORE_PANEL: Partial<Record<keyof SporeConfig, ParamSpec>> = {
  enabled: { label: '啟用' },
  fill: { label: '累積時間 s', min: 1, max: 10, step: 0.1 },
  decay: { label: '消退時間 s', min: 0.2, max: 10, step: 0.1 },
  tick: { label: '傷害間隔 s', min: 0.1, max: 2, step: 0.05 },
  damage: { label: '每次傷害', min: 0, max: 100, step: 1 },
};

export interface SporePlayer {
  readonly feet: Readonly<Vec3Like>;
  readonly radius: number;
  readonly height: number;
  readonly target: Damageable | null;
}

export function inSpores(c: Readonly<SporeCloud>, p: Pick<SporePlayer, 'feet'>): boolean {
  const dy = p.feet.y - c.pos[1];
  return dy >= -0.5 && dy < c.height && Math.hypot(p.feet.x - c.pos[0], p.feet.z - c.pos[2]) < c.radius;
}

export interface SporeSystemOptions {
  bus?: EventBus<GameEvents>;
  getPlayer: () => SporePlayer | null;
  /** 'enter' = 開始累積、'full' = 累積滿。 */
  onStage?: (stage: 'enter' | 'full', at: Readonly<Vec3Like>) => void;
  config?: SporeConfig;
}

export class SporeSystem implements GameSystem {
  readonly name = 'spores';
  readonly order = SystemOrder.ai + 7;
  readonly config: SporeConfig;
  timeScale = 1;
  /** 累積量 0–1。 */
  exposure = 0;
  inside = false;
  readonly stats = { hits: 0 };
  clouds: readonly SporeCloud[] = [];
  private tickTimer = 0;
  private readonly info: DamageInfo = createDamageInfo();
  private readonly at: Vec3Like = { x: 0, y: 0, z: 0 };

  constructor(private readonly o: SporeSystemOptions) {
    this.config = o.config ?? SPORE_CONFIG;
  }

  setClouds(list: readonly SporeCloud[]): void {
    this.clouds = list;
    this.reset();
  }

  /** 重生、換關卡：歸零。 */
  reset(): void {
    this.exposure = 0;
    this.inside = false;
    this.tickTimer = 0;
  }

  fixedUpdate(realDt: number): void {
    if (this.clouds.length === 0) return;
    const dt = realDt * this.timeScale;
    if (!(dt > 0)) return;
    const p = this.o.getPlayer();
    let inside = false;
    if (p && this.config.enabled && p.target?.alive) for (const c of this.clouds) if (inSpores(c, p)) inside = true;
    if (p) {
      this.at.x = p.feet.x;
      this.at.y = p.feet.y;
      this.at.z = p.feet.z;
    }
    if (inside && !this.inside && this.exposure < 0.05) this.o.onStage?.('enter', this.at);
    this.inside = inside;
    if (!inside || !p) {
      this.exposure = Math.max(0, this.exposure - dt / Math.max(0.05, this.config.decay));
      this.tickTimer = 0;
      return;
    }
    const was = this.exposure;
    this.exposure = Math.min(1, was + dt / Math.max(0.05, this.config.fill));
    if (this.exposure < 1) return;
    if (was < 1) this.o.onStage?.('full', this.at);
    this.tickTimer -= dt;
    if (this.tickTimer > 0) return;
    this.tickTimer = this.config.tick;
    this.hit(p);
  }

  private hit(p: SporePlayer): void {
    const target = p.target;
    if (!target || !(this.config.damage > 0)) return;
    const i = this.info;
    i.amount = this.config.damage;
    i.isCrit = false;
    i.point.x = p.feet.x;
    i.point.y = p.feet.y + p.height * 0.5;
    i.point.z = p.feet.z;
    i.dir.x = 0;
    i.dir.y = 1;
    i.dir.z = 0;
    i.normal.x = 0;
    i.normal.y = -1;
    i.normal.z = 0;
    i.source = 'spores';
    i.weaponId = 'hazard:spores';
    i.isKill = false;
    i.target = target;
    i.zone = 'body';
    i.kind = 'splash';
    i.shotId = 0;
    i.distance = 1;
    i.element = 'corrosive';
    i.layer = null;
    const out = target.applyDamage(i);
    i.isKill = out.killed;
    if (out.dealt > 0) this.stats.hits++;
    this.o.bus?.emit('combat:damage', i);
  }

  /** 霧的邊線與腳邊的累積進度圈（EnemyManager.telegraphHooks）。 */
  telegraph(tg: ThreatSystem): void {
    if (!this.config.enabled) return;
    for (const c of this.clouds) drawSpore(tg, c, this.inside && Math.hypot(this.at.x - c.pos[0], this.at.z - c.pos[2]) < c.radius);
    if (this.exposure > 0.02) drawExposure(tg, this.at, this.exposure, Math.max(0.05, this.config.fill));
  }
}
