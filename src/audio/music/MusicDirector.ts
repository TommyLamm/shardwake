// 音樂分層的決策（M5-06，純邏輯）：戰鬥強度（M3-03 的 encounter:intensity）與 Boss 狀態 → 探索／交戰／Boss。
// - 遲滯：強度 ≥ enter 立刻進入交戰；要 ≤ exit 持續 exitDelay 秒、且已經交戰 minCombat 秒才回到探索，
//   強度在兩個門檻之間來回不會切換。導演的喘息階段（強度降到接近 0）夠長時才會回到探索層。
// - 遭遇戰以外的敵人（刺殺目標、訓練無人機）沒有強度事件：發現玩家或開火時呼叫 alert()，維持 skirmishHold 秒的固定強度。
import type { MusicLayerConfig } from '@/audio/music/MusicConfig';

export type MusicState = 'explore' | 'combat' | 'boss';

export class MusicDirector {
  state: MusicState = 'explore';
  /** 目前的強度（遭遇戰強度與小規模戰鬥取大者，0..1）。 */
  intensity = 0;
  private encounter = 0;
  private skirmish = 0;
  private calm = 0;
  private combatTime = 0;
  private boss = false;

  constructor(readonly config: MusicLayerConfig) {}

  setIntensity(v: number): void {
    this.encounter = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
  }

  alert(): void {
    this.skirmish = this.config.skirmishHold;
  }

  setBoss(active: boolean): void {
    this.boss = active;
  }

  /** 換關卡、返回標題：立即回到探索（不等遲滯）。 */
  reset(): void {
    this.state = 'explore';
    this.intensity = this.encounter = this.skirmish = this.calm = this.combatTime = 0;
    this.boss = false;
  }

  /** 推進 dt 秒；狀態改變時回傳 true。 */
  update(dt: number): boolean {
    const c = this.config;
    const prev = this.state;
    this.skirmish = Math.max(0, this.skirmish - dt);
    this.intensity = Math.max(this.encounter, this.skirmish > 0 ? c.skirmish : 0);
    if (this.boss) {
      this.state = 'boss';
      this.calm = 0;
    } else {
      if (this.state === 'boss') {
        this.state = 'explore';
        this.calm = 0;
      }
      if (this.intensity >= c.enter) {
        if (this.state !== 'combat') this.combatTime = 0;
        this.state = 'combat';
      }
      if (this.state === 'combat') {
        this.combatTime += dt;
        this.calm = this.intensity <= Math.min(c.exit, c.enter) ? this.calm + dt : 0;
        if (this.calm > 0 && this.calm >= c.exitDelay && this.combatTime >= c.minCombat) this.state = 'explore';
      } else this.calm = 0;
    }
    return this.state !== prev;
  }

  /** 交戰層的音量（dB）：強度 enter → full 對應 combatQuietDb → 0。 */
  combatDb(): number {
    const c = this.config;
    const k = (this.intensity - c.enter) / Math.max(0.01, c.full - c.enter);
    return c.combatQuietDb * (1 - Math.min(1, Math.max(0, k)));
  }
}
