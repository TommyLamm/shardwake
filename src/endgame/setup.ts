// 終局的組裝（M5-03）：難度解鎖、深潛、每週挑戰接到任務流程與存檔。setupMissionFlow 只呼叫這裡，任務本身的規則不變。
import { difficultyTier } from '@/ai/difficulty';
import type { DebugPanel } from '@/debug/DebugPanel';
import { DELVE_PANEL, ENDGAME_CONFIG } from '@/endgame/config';
import { Delve, type DelveBank, type DelveLayer } from '@/endgame/Delve';
import { EndgameProgress, endgameParticipant } from '@/endgame/EndgameProgress';
import { weeklyChallenge, type WeeklyChallenge } from '@/endgame/weekly';
import { t } from '@/i18n';
import type { DebriefData, MissionRun } from '@/missions/flow/MissionFlow';
import type { SaveSystem } from '@/save/SaveSystem';
import type { MessageOptions } from '@/ui/hudMath';

/** 結算畫面的終局資訊（一般任務為 null 或只有解鎖）。 */
export interface EndgameOutcome {
  /** 新解鎖的難度索引。 */
  unlocked: number | null;
  delve: {
    layer: number;
    /** 這一層放進獎金池的量（失敗時為 null）。 */
    gained: DelveBank | null;
    bank: DelveBank;
    lost: DelveBank;
    best: boolean;
    deepest: number;
    next: DelveLayer | null;
  } | null;
  weekly: { best: boolean; bestTime: number } | null;
}

export interface EndgameSetupOptions {
  panel: DebugPanel;
  save: SaveSystem;
  addShards(n: number): void;
  /** 掉落的基準等級（獎金池碎片用）。 */
  baseLevel(): number;
  message(text: string, opts?: MessageOptions): void;
  /** 時鐘（ms；每週挑戰用，測試注入）。 */
  now?(): number;
}

const NONE: EndgameOutcome = { unlocked: null, delve: null, weekly: null };

export function setupEndgame(o: EndgameSetupOptions) {
  const cfg = ENDGAME_CONFIG;
  const now = o.now ?? (() => Date.now());
  const progress = new EndgameProgress();
  const delve = new Delve(cfg.delve);
  o.save.register(endgameParticipant(progress));
  let savedVersion = progress.version;
  let outcome: EndgameOutcome = NONE;
  let weekly: WeeklyChallenge | null = null;

  const delveOpen = (): boolean => progress.unlocked >= Math.round(cfg.delve.unlockTiers);
  const layerOf = (run: MissionRun): DelveLayer | null => (delve.current && delve.current.seed === run.mission.seed && delve.state !== 'none' ? delve.current : null);
  const isWeekly = (run: MissionRun): boolean => weekly !== null && weekly.seed === run.mission.seed;

  o.panel.bindConfig('終局/深潛', cfg.delve, DELVE_PANEL, { expanded: false });
  o.panel.bindButtons('終局', [
    { title: '解鎖下一級難度', onClick: () => progress.unlock(progress.unlocked + 1) },
    { title: '解鎖全部難度', onClick: () => progress.unlock(99) },
    { title: '只留難度 1', onClick: () => progress.unlock(1) },
  ]);

  return {
    progress,
    delve,
    config: cfg,
    delveOpen,
    layerOf,
    /** HUD 標題前綴。 */
    runLabel: (run: MissionRun): string => {
      const l = layerOf(run);
      if (l) return t('delve.layer', { n: l.layer });
      return isWeekly(run) ? t('weekly.title') : '';
    },
    weekly: (): WeeklyChallenge => weeklyChallenge(now()),
    weeklyOpen: (): boolean => progress.isUnlocked(weeklyChallenge(now()).selection.difficulty),
    startWeekly: (): WeeklyChallenge | null => {
      const w = weeklyChallenge(now());
      if (!progress.isUnlocked(w.selection.difficulty)) return null;
      delve.clear();
      weekly = w;
      return w;
    },
    startDelve: (seed: number, difficulty: number): DelveLayer | null => {
      if (!delveOpen()) return null;
      weekly = null;
      progress.recordDive();
      return delve.start(seed, progress.clampDifficulty(difficulty));
    },
    /** 重新開始：深潛（進行中或已失敗）從第 1 層再來；不是深潛時 null。 */
    restartDelve: (): DelveLayer | null => {
      if (delve.state !== 'layer' && delve.state !== 'over') return null;
      progress.recordDive();
      return delve.start(delve.rootSeed, delve.difficulty);
    },
    /** 一般任務出發：清掉深潛與每週挑戰。 */
    reset: (): void => {
      delve.clear();
      weekly = null;
      outcome = NONE;
    },
    /** 關卡載入：不是深潛的那一層（回錨點站、訓練場、除錯路由）→ 結束深潛。 */
    levelLoaded: (seed: number | null): void => {
      if (delve.state !== 'none' && (seed === null || delve.current?.seed !== seed)) {
        if (delve.state === 'layer') progress.recordDelveEnd(false);
        delve.clear();
      }
      if (weekly && weekly.seed !== seed) weekly = null;
    },
    /** 任務結果：解鎖、深潛的層、每週挑戰。回傳是否為深潛（晶幣不直接發放）。 */
    settle: (run: MissionRun, data: Readonly<DebriefData>): boolean => {
      const success = data.result === 'success';
      const unlocked = success ? progress.complete(data.selection.difficulty) : null;
      outcome = { unlocked, delve: null, weekly: null };
      if (unlocked !== null) o.message(t('endgame.msg.unlocked', { n: unlocked + 1, name: difficultyTier(unlocked)?.name ?? '' }), { key: 'unlock', tone: 'good', duration: 5 });
      if (success && isWeekly(run)) {
        const best = progress.recordWeekly(weekly!.week, data.stats.time);
        outcome.weekly = { best, bestTime: progress.weekly?.bestTime ?? data.stats.time };
      }
      if (!delve.isLayer(run.mission.seed)) return false;
      const layer = delve.current!.layer;
      if (success) {
        const gained = delve.completeLayer(data.reward.credits, o.baseLevel() + (difficultyTier(data.selection.difficulty)?.levelBonus ?? 0));
        const best = progress.recordLayer(layer, data.selection.difficulty);
        outcome.delve = { layer, gained, bank: { ...delve.bank }, lost: { credits: 0, shards: 0 }, best, deepest: progress.deepest, next: delve.peekNext() };
      } else {
        delve.fail();
        progress.recordDelveEnd(false);
        outcome.delve = { layer, gained: null, bank: { credits: 0, shards: 0 }, lost: { ...delve.lost }, best: false, deepest: progress.deepest, next: null };
      }
      return true;
    },
    /** 撤離：碎片直接入帳，晶幣由任務流程發放。 */
    extractDelve: (): DelveBank | null => {
      const bank = delve.extract();
      if (!bank) return null;
      progress.recordDelveEnd(true);
      o.addShards(bank.shards);
      o.message(t('delve.msg.extracted', { credits: bank.credits, shards: bank.shards }), { key: 'delve', tone: 'good', duration: 5 });
      return bank;
    },
    outcome: (): EndgameOutcome => outcome,
    /** 每畫面：進度改變時觸發存檔。 */
    update: (): void => {
      if (progress.version === savedVersion) return;
      savedVersion = progress.version;
      o.save.request('endgame');
    },
  };
}

export type Endgame = ReturnType<typeof setupEndgame>;
