// 「怎麼上高台」的提示（M5-08）：第三階段的晶核只能從高台打，HUD 只說「上高處」，自動試玩發現直接勾高台會撞到台底。
// 第一次進入晶核階段時說明一次路線；已經擊敗過任何一個 Boss 的玩家不再顯示。只是文字，不影響 Boss 行為與數值。
import type { BossDef } from '@/boss/BossDef';
import type { BossRecords } from '@/boss/records';
import { t } from '@/i18n';

export const HIGH_GROUND_TIP = {
  /** 顯示時間（s）。 */
  duration: 8,
};

export class HighGroundTip {
  private shown = false;

  constructor(
    private readonly records: Pick<BossRecords, 'records'>,
    /** 目前裝置的按鍵名稱（鍵盤或手把）。 */
    private readonly keyLabel: (action: 'grapple' | 'jump') => string,
  ) {}

  /** 進入階段 phase：需要提示時回傳文字，否則 null。每次開啟遊戲最多一次。 */
  phaseStarted(def: Pick<BossDef, 'phases'>, phase: number): string | null {
    if (this.shown || def.phases[phase]?.weak !== 'core') return null;
    if (Object.values(this.records.records).some((r) => r.kills > 0)) return null;
    this.shown = true;
    return t('boss.msg.highGround', { grapple: this.keyLabel('grapple'), jump: this.keyLabel('jump') });
  }
}
