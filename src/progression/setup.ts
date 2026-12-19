// 等級與技能的組裝（M5-01）：經驗來源（任務）→ Progression → 技能效果（SkillSystem）→ 存檔、HUD、事件與調參面板。
// main.ts 只呼叫 setupProgression()，把 xp 交給 setupMissionFlow，把 screen 的動作交給 SkillScreen。
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type Game } from '@/core/Game';
import type { DebugPanel } from '@/debug/DebugPanel';
import { t } from '@/i18n';
import type { DebriefData } from '@/missions/flow/MissionFlow';
import { LIVE_XP_PANEL, PROGRESSION_CONFIG, PROGRESSION_PANEL, RESPEC_PANEL, XP_CURVE_PANEL, xpToNext } from '@/progression/config';
import { MissionXpLedger } from '@/progression/MissionXp';
import { Progression, type ProgressionView, type XpGain } from '@/progression/Progression';
import { progressionParticipant } from '@/progression/save';
import { SKILL_NODES, nodesOfTree, validateSkillTrees, type SkillTreeId } from '@/progression/skills';
import { SkillSystem, type SkillTargets } from '@/progression/SkillSystem';
import type { SaveSystem } from '@/save/SaveSystem';
import type { DebriefProgress } from '@/ui/mission/DebriefScreen';
import type { Hud } from '@/ui/Hud';
import type { MessageOptions } from '@/ui/hudMath';
import { LevelWidget } from '@/ui/hud/LevelWidget';

export interface ProgressionSetupOptions extends SkillTargets {
  game: Game;
  bus: EventBus<GameEvents>;
  panel: DebugPanel;
  hud: Hud;
  save: SaveSystem;
  /** 目前的累計任務經驗（MissionProgress.xp）：存檔記號用。 */
  missionsXp(): number;
  credits: { readonly credits: number; spendCredits(n: number): boolean };
  message(text: string, opts?: MessageOptions): void;
  /** 技能樹的按鍵名稱。 */
  keyLabel(): string;
}

export function setupProgression(o: ProgressionSetupOptions) {
  const cfg = PROGRESSION_CONFIG;
  const errors = validateSkillTrees();
  if (errors.length > 0) console.error('[shardwake] 技能樹資料錯誤', errors);
  const progression = new Progression(cfg);
  const skills = new SkillSystem(progression, o);
  const widget = o.hud.add(new LevelWidget(progression, o.keyLabel));
  const evXp: GameEvents['progress:xp'] = { amount: 0, source: 'other' };

  const gain = (amount: number, source: GameEvents['progress:xp']['source']): XpGain => {
    const g = progression.addXp(amount);
    if (g.amount <= 0) return g;
    evXp.amount = g.amount;
    evXp.source = source;
    o.bus.emit('progress:xp', evXp);
    if (g.to > g.from) {
      const points = progression.pointsFree;
      o.bus.emit('progress:levelUp', { from: g.from, to: g.to, points });
      widget.celebrate();
      const n = (g.to - g.from) * Math.floor(cfg.pointsPerLevel);
      o.message(t('level.upPoints', { level: g.to, n, key: o.keyLabel() }), { key: 'level', tone: 'good', duration: 5 });
    }
    return g;
  };

  const ledger = new MissionXpLedger((amount, source) => gain(amount, source).amount, cfg);
  let runFrom = 1;
  let currentRun: object | null = null;
  const track = (run: object): void => {
    if (run === currentRun) return;
    currentRun = run;
    runFrom = progression.level;
  };

  o.save.register(
    progressionParticipant(progression, o.missionsXp, (parsed) => {
      skills.apply();
      o.bus.emit('progress:skills', { reason: 'load', id: '', points: progression.pointsFree });
      if (parsed.credited > 0) console.info(`[shardwake] 任務經驗 ${parsed.credited} 已換算成等級 ${progression.level}`);
    }),
  );
  skills.apply();
  let savedVersion = progression.version;

  const changed = (reason: 'buy' | 'respec', id: string): void => {
    skills.apply();
    o.bus.emit('progress:skills', { reason, id, points: progression.pointsFree });
    void o.save.flush('skills');
    savedVersion = progression.version;
  };
  const buy = (id: string): boolean => {
    if (!progression.buy(id)) return false;
    changed('buy', id);
    return true;
  };
  /** 重置：先確認有配點再扣晶幣；晶幣不足時不動作。free 為調參面板用。 */
  const respec = (free = false): number | null => {
    const spent = progression.pointsSpent;
    if (spent === 0) return null;
    if (!free && !o.credits.spendCredits(progression.respecCost)) return null;
    progression.respec();
    changed('respec', '');
    return spent;
  };

  // ── 調參面板「等級與技能」──
  o.panel.bindConfig('等級與技能', cfg, PROGRESSION_PANEL, { expanded: false });
  o.panel.bindConfig('等級與技能/經驗曲線', cfg.curve, XP_CURVE_PANEL, { expanded: false });
  o.panel.bindConfig('等級與技能/任務中經驗', cfg.live, LIVE_XP_PANEL, { expanded: false });
  o.panel.bindConfig('等級與技能/重置', cfg.respec, RESPEC_PANEL, { expanded: false });
  const monitor = { level: '', skills: '', source: '' };
  o.panel.bindConfig('等級與技能/監看', monitor, {
    level: { label: '等級', readonly: true },
    skills: { label: '技能', readonly: true },
    source: { label: '本場經驗', readonly: true },
  });
  const fillTree = (tree: SkillTreeId): void => {
    for (let changedAny = true; changedAny; ) {
      changedAny = false;
      for (const n of nodesOfTree(tree)) while (progression.buy(n.id)) changedAny = true;
    }
    changed('buy', tree);
  };
  o.panel.bindButtons('等級與技能', [
    { title: '經驗 +500', onClick: () => void gain(500, 'other') },
    { title: '升 1 級', onClick: () => void gain(Math.max(1, xpToNext(progression.level) - progression.xp), 'other') },
    { title: '點滿疾行', onClick: () => fillTree('swift') },
    { title: '點滿槍械', onClick: () => fillTree('guns') },
    { title: '點滿科技', onClick: () => fillTree('tech') },
    { title: '免費重置', onClick: () => void respec(true) },
  ]);

  o.game.addSystem({
    name: 'progression',
    order: SystemOrder.ui,
    update() {
      if (progression.version !== savedVersion) {
        savedVersion = progression.version;
        o.save.request('progression');
      }
      if (!o.panel.isOpen) return;
      monitor.level = `${progression.level}／${progression.maxLevel}・經驗 ${progression.xp}／${progression.need || '—'}`;
      monitor.skills = `已用 ${progression.pointsSpent}／${progression.pointsTotal} 點`;
      monitor.source = `即時 ${ledger.live}・合計 ${ledger.total}`;
    },
  });

  const view: ProgressionView = progression;
  return {
    /** 唯讀的等級資訊（M5-02 的手雷與超載、M5-03 的難度解鎖讀這個）。 */
    view,
    progression,
    skills,
    ledger,
    nodes: SKILL_NODES,
    /** 加經驗（M5-03 之後的其他來源也走這裡）。 */
    gain,
    buy,
    respec,
    /** 任務的經驗（setupMissionFlow 的 xp 選項）。 */
    xp: {
      kill: (run: object, enemyId: string): void => {
        track(run);
        ledger.kill(run, enemyId);
      },
      stage: (run: object, stage: 'primary' | 'boss'): void => {
        track(run);
        ledger.stage(run, stage);
      },
      settle: (run: object, data: Readonly<DebriefData>): void => {
        track(run);
        ledger.settle(run, data.result, data.reward.xp);
      },
    },
    /** 結算畫面的等級列。 */
    debrief: (): DebriefProgress => ({
      level: progression.level,
      from: runFrom,
      xp: progression.xp,
      need: progression.need,
      atMax: progression.atMax,
      points: progression.pointsFree,
      gained: ledger.total,
      key: o.keyLabel(),
    }),
  };
}

export type ProgressionHandles = ReturnType<typeof setupProgression>;
