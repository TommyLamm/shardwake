// 精英對玩家的效果（M3-03）：電磁脈衝——被帶「電磁脈衝」詞綴的精英的攻擊打到（player:damaged，source = 敵人 id）後，
// emp.duration 秒內 Dash 停止回充：在玩家數值（M2-06 的 StatAggregator）的 buff 層寫入來源 'elite:emp'（dashRechargeRate × 0），
// 時間到移除；重複命中延長。反射傷害與死亡爆炸不觸發；被無敵擋下（blocked）不觸發。重生、重新開始時清除。
import type { EnemyManager } from '@/ai/EnemyManager';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type GameSystem } from '@/core/Game';
import type { PlayerStats } from '@/stats/PlayerStats';
import { ELITE_BEHAVIOR, type EliteBehaviorConfig } from '@/elites/EliteAffixes';

export const EMP_SOURCE = 'elite:emp';

export interface EliteEffectsOptions {
  bus: EventBus<GameEvents>;
  manager: EnemyManager;
  stats: PlayerStats;
  config?: EliteBehaviorConfig;
}

export class EliteEffects implements GameSystem {
  readonly name = 'eliteEffects';
  readonly order = SystemOrder.combat;
  /** 電磁脈衝剩餘時間（s；HUD 讀取）。 */
  empRemaining = 0;
  /** 累計命中次數（監看、測試）。 */
  empHits = 0;
  private readonly config: EliteBehaviorConfig;
  private readonly offs: (() => void)[] = [];

  constructor(private readonly options: EliteEffectsOptions) {
    this.config = options.config ?? ELITE_BEHAVIOR;
    const bus = options.bus;
    this.offs.push(
      bus.on('player:damaged', (e) => {
        if (e.blocked) return;
        if (e.weaponId.endsWith(':reflect') || e.weaponId.endsWith(':volatile')) return;
        const en = options.manager.get(e.source);
        if (!en?.elite?.has('emp')) return;
        this.applyEmp(this.config.emp.duration, e.source);
        options.manager.onEliteEvent(en, 'emp', 'start');
      }),
      bus.on('player:revived', () => this.clear()),
      bus.on('level:unloaded', () => this.clear()),
    );
  }

  /** 套用電磁脈衝（重複命中延長到 max(剩餘, duration)）。 */
  applyEmp(duration: number, source: string): void {
    if (!(duration > 0)) return;
    if (this.empRemaining <= 0) this.options.stats.setSource(EMP_SOURCE, 'buff', [{ stat: 'dashRechargeRate', mul: 0 }]);
    this.empRemaining = Math.max(this.empRemaining, duration);
    this.empHits++;
    this.options.bus.emit('player:emp', { duration, source });
  }

  fixedUpdate(dt: number): void {
    if (this.empRemaining <= 0) return;
    this.empRemaining -= dt;
    if (this.empRemaining <= 0) this.clear();
  }

  clear(): void {
    this.empRemaining = 0;
    this.options.stats.removeSource(EMP_SOURCE);
  }

  dispose(): void {
    this.clear();
    for (const off of this.offs) off();
    this.offs.length = 0;
  }
}
