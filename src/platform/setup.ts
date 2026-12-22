// 平台整合的組裝（M5-05）：SDK、排行榜回報、雲端存檔接到遊戲。main.ts 只呼叫 setupPlatform() 與 start()。
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type GameSystem } from '@/core/Game';
import type { GameStorage } from '@/core/Storage';
import { hasHashFlag } from '@/debug/DebugPanel';
import type { Endgame } from '@/endgame/setup';
import { t } from '@/i18n';
import { CloudSync } from '@/platform/CloudSync';
import { createSdkClient, type PlatformClient, type PlatformMode } from '@/platform/PlatformClient';
import { RankGuard, ScoreReporter, type DelveView } from '@/platform/ScoreReporter';
import type { SaveSystem } from '@/save/SaveSystem';
import { TextSlot, h } from '@/ui/dom';
import type { MessageOptions } from '@/ui/hudMath';
import type { Menu } from '@/ui/menu/Menu';
import { CLOUD_SCREEN, CloudScreen, CloudSection } from '@/ui/platform/CloudUi';

export interface PlatformSetupOptions {
  bus: EventBus<GameEvents>;
  save: SaveSystem;
  storage: GameStorage;
  /** 調參面板是否開著（用過就不列入排行榜）。 */
  panelOpen: boolean;
  /** 現在可以用另一份存檔取代進度（不在任務中、不在切換場景）。 */
  canApply: () => boolean;
  message: (text: string, opts?: MessageOptions) => void;
  client?: PlatformClient;
}

export function rankText(mode: PlatformMode | null, scoring: boolean, guard: RankGuard, r: Pick<ScoreReporter, 'state' | 'reported'>): string {
  if (mode === null) return t('rank.connecting');
  if (mode === 'guest') return t('rank.guest');
  if (mode === 'unavailable' || (mode === 'authenticated' && !scoring)) return t('rank.unavailable');
  if (guard.reason !== null) return t('rank.blocked');
  if (mode === 'preview') return t('rank.preview');
  switch (r.state) {
    case 'sending':
      return t('rank.sending');
    case 'retrying':
      return t('rank.retrying');
    case 'failed':
      return t('rank.failed');
    case 'signedOut':
      return t('rank.signedOut');
    default:
      return r.reported > 0 ? t('rank.saved', { n: r.reported }) : t('rank.idle');
  }
}

export function setupPlatform(o: PlatformSetupOptions) {
  const client = o.client ?? createSdkClient();
  const guard = new RankGuard();
  const checkHash = (): void => guard.checkHash(location.hash, hasHashFlag);
  checkHash();
  window.addEventListener('hashchange', checkHash);
  if (o.panelOpen) guard.block('調參面板');
  o.bus.on('debug:panel', ({ open }) => {
    if (open) guard.block('調參面板');
  });

  const scores = new ScoreReporter({ client, guard, onSaved: (n) => o.message(t('rank.savedMsg', { n }), { key: 'rank', tone: 'good', duration: 4 }) });
  const cloud = new CloudSync({ client, save: o.save, storage: o.storage, canApply: o.canApply });
  let mode: PlatformMode | null = null;
  let scoring = false;
  let menu: Menu | null = null;
  let endgame: Endgame | null = null;
  /** 選擇畫面自動打開一次；之後只從設定頁打開。 */
  let prompt = false;
  const section = new CloudSection(cloud, () => void menu?.open(CLOUD_SCREEN));
  const rankNote = new TextSlot(h('p', { class: 'sw-hub-term-note sw-rank-note' }));

  cloud.subscribe((e) => {
    if (e.type === 'loaded') o.message(t('cloud.loadedMsg'), { key: 'cloud', tone: 'good', duration: 4 });
    else if (e.type === 'choose') {
      prompt = true;
      if (!menu?.nav.isOpen) o.message(t('cloud.chooseMsg'), { key: 'cloud', tone: 'warn', duration: 6 });
    }
  });

  const view: DelveView = { state: 'none', current: null, deepest: 0 };
  const system: GameSystem = {
    name: 'platform',
    order: SystemOrder.ui,
    update(): void {
      if (endgame) {
        view.state = endgame.delve.state;
        view.current = endgame.delve.current;
        view.deepest = endgame.progress.deepest;
        scores.update(view);
      }
      cloud.tick();
      rankNote.set(rankText(mode, scoring, guard, scores));
      // 只在標題或暫停選單的根畫面打開，不打斷遊玩、背包、終端與結算。
      if (prompt && menu?.nav.atRoot && (menu.nav.root === 'title' || menu.nav.root === 'pause')) {
        prompt = false;
        if (cloud.state === 'choose') menu.open(CLOUD_SCREEN);
      }
    },
  };

  return {
    client,
    guard,
    scores,
    cloud,
    system,
    section,
    /** 任務終端深潛區的排行榜說明。 */
    rankNote: rankNote.el as HTMLElement,
    attachMenu(m: Menu): void {
      menu = m;
      m.register(new CloudScreen(cloud));
    },
    attachEndgame(e: Endgame): void {
      endgame = e;
    },
    /** 標題畫面出現後在背景連線；不等待、不丟例外。 */
    start(): void {
      if (!o.save.enabled) {
        // #demo、#cover：不連線。
        guard.block('不使用存檔的模式');
        mode = 'unavailable';
        return;
      }
      void client.ready().then((r) => {
        mode = r.mode;
        scoring = r.scoring;
        if (r.reason) console.info(`[shardwake] 平台：${r.reason}`);
      });
      void cloud.start().catch((err: unknown) => console.warn('[shardwake] 雲端存檔無法啟動', err));
    },
  };
}
