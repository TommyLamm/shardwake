// 任務的經驗帳（M5-01）：擊毀與階段目標的經驗在任務中即時發放，完成時只補差額，所以每場的總經驗 = 任務終端預估與結算顯示的獎勵。
//
// - 擊毀：每個敵人 xpPerKill（任務獎勵的同一個設定），只算任務進行中由玩家擊毀的，同一個敵人只算一次，每場最多 killCap 次。
//   訓練場靶標、任務外的遭遇戰與生成的敵人沒有經驗。
// - 階段目標：完成主要目標 primaryXp、擊敗守門者 bossXp。
// - 完成：補 max(0, 獎勵 − 已即時發放)。獎勵已含每次擊毀的經驗與所有倍率，不會重複計算。
// - 失敗、放棄、重新開始：沒有完成獎勵（同 M4-05），已即時發放的保留。
// - 結算只處理一次（同一個 run 再結算回傳 0）。
import { MISSION_FLOW_CONFIG, type MissionFlowConfig } from '@/missions/flow/config';
import type { MissionResult } from '@/missions/flow/rewards';
import { PROGRESSION_CONFIG, type ProgressionConfig } from '@/progression/config';

export type MissionXpSource = 'kill' | 'objective' | 'mission';

export class MissionXpLedger {
  private run: object | null = null;
  private readonly kills = new Set<string>();
  private readonly stages = new Set<string>();
  private settled = false;
  /** 這一場已即時發放的經驗。 */
  live = 0;
  /** 這一場實際得到的經驗（含完成時的差額）。 */
  total = 0;

  /** grant：發放經驗，回傳實際發放量。 */
  constructor(
    private readonly grant: (amount: number, source: MissionXpSource) => number,
    private readonly cfg: Readonly<ProgressionConfig> = PROGRESSION_CONFIG,
    private readonly flow: Readonly<MissionFlowConfig> = MISSION_FLOW_CONFIG,
  ) {}

  /** 換到新的一場（同一個 run 物件不重設）。 */
  private enter(run: object): void {
    if (run === this.run) return;
    this.run = run;
    this.kills.clear();
    this.stages.clear();
    this.settled = false;
    this.live = 0;
    this.total = 0;
  }

  private give(amount: number, source: MissionXpSource): number {
    if (!Number.isFinite(amount) || amount <= 0) return 0;
    const n = this.grant(amount, source);
    this.total += n;
    return n;
  }

  kill(run: object, enemyId: string): number {
    this.enter(run);
    if (this.settled || this.kills.has(enemyId) || this.kills.size >= this.cfg.live.killCap) return 0;
    this.kills.add(enemyId);
    const n = this.give(this.flow.rewards.xpPerKill, 'kill');
    this.live += n;
    return n;
  }

  stage(run: object, stage: 'primary' | 'boss'): number {
    this.enter(run);
    if (this.settled || this.stages.has(stage)) return 0;
    this.stages.add(stage);
    const n = this.give(stage === 'primary' ? this.cfg.live.primaryXp : this.cfg.live.bossXp, 'objective');
    this.live += n;
    return n;
  }

  /** 結算；rewardXp 為任務獎勵的經驗（失敗與放棄為 0）。回傳這次補發的經驗。 */
  settle(run: object, result: MissionResult, rewardXp: number): number {
    this.enter(run);
    if (this.settled) return 0;
    this.settled = true;
    return result === 'success' ? this.give(rewardXp - this.live, 'mission') : 0;
  }
}
