// 雲端存檔與排行榜的介面（M5-05）：設定頁「存檔」裡的雲端區塊、選擇保留哪一份進度的畫面、任務終端的排行榜說明。
// 狀態與規則都在 platform/；這裡只顯示與轉送點擊。平台沒有提供玩家名稱或生涯資料給遊戲，所以不顯示任何個人資料；
// 所有文字以 textContent 寫入。
import { t, type StringKey } from '@/i18n';
import type { CloudResult, CloudState, CloudSync } from '@/platform/CloudSync';
import type { SaveSummary } from '@/platform/cloudCodec';
import { formatClock, formatDateTime, formatPlayTime } from '@/save/SaveBinding';
import { TextSlot, VisibleSlot, h } from '@/ui/dom';
import type { Menu, MenuScreen } from '@/ui/menu/Menu';
import { button, screenHeader } from '@/ui/menu/parts';

export const CLOUD_SCREEN = 'cloud';

export function cloudStatusText(sync: Pick<CloudSync, 'state' | 'lastSyncedAt' | 'willRetry' | 'uploadBytes'>): string {
  const s = sync.state;
  if (s === 'synced') return t('cloud.state.synced', { time: sync.lastSyncedAt !== null ? formatClock(sync.lastSyncedAt) : '' });
  if (s === 'failed') return t(sync.willRetry ? 'cloud.state.failedRetry' : 'cloud.state.failed');
  if (s === 'tooLarge') return t('cloud.state.tooLarge', { size: (sync.uploadBytes / 1024).toFixed(0) });
  return t(`cloud.state.${s}` as StringKey);
}

export function resultText(r: CloudResult): string {
  return r.ok ? '' : t(`cloud.error.${r.error ?? 'none'}` as StringKey);
}

const WARN: ReadonlySet<CloudState> = new Set(['failed', 'choose', 'deferred', 'blocked', 'tooLarge', 'signedOut']);
const CONFIRM_SECONDS = 4;

/** 設定頁「存檔」的雲端區塊。 */
export class CloudSection {
  readonly root: HTMLElement;
  private readonly status: TextSlot;
  private readonly flash: TextSlot;
  private readonly retryVisible: VisibleSlot;
  private readonly chooseVisible: VisibleSlot;
  private readonly restoreText: TextSlot;
  private readonly restoreVisible: VisibleSlot;
  private acc = Number.POSITIVE_INFINITY;
  private armed = 0;
  private flashFor = 0;

  constructor(
    private readonly sync: CloudSync,
    openChoice: () => void,
  ) {
    const statusEl = h('p', { class: 'sw-cloud-status', attrs: { role: 'status' } });
    this.status = new TextSlot(statusEl);
    const flashEl = h('p', { class: 'sw-save-flash', attrs: { 'aria-live': 'polite' } });
    this.flash = new TextSlot(flashEl);
    const retry = button(t('cloud.retry'), () => {
      sync.retry();
      this.refresh();
    }, { variant: 'ghost', class: 'sw-cloud-retry' });
    const choose = button(t('cloud.openChoice'), openChoice, { variant: 'primary', class: 'sw-cloud-choose' });
    const restore = button(t('cloud.restore'), () => this.restore(), { variant: 'ghost', class: 'sw-cloud-restore' });
    this.retryVisible = new VisibleSlot(retry);
    this.chooseVisible = new VisibleSlot(choose);
    this.restoreText = new TextSlot(restore);
    this.restoreVisible = new VisibleSlot(restore);
    this.root = h('div', { class: 'sw-cloud' }, [statusEl, h('div', { class: 'sw-save-actions' }, [choose, retry, restore]), flashEl]);
  }

  onShow(): void {
    this.acc = Number.POSITIVE_INFINITY;
    this.armed = 0;
  }

  update(realDt: number): void {
    if (this.armed > 0) this.armed -= realDt;
    if (this.flashFor > 0 && (this.flashFor -= realDt) <= 0) this.flash.set('');
    this.acc += realDt;
    if (this.acc < 0.25) return;
    this.acc = 0;
    this.refresh();
  }

  private refresh(): void {
    const s = this.sync.state;
    this.status.set(cloudStatusText(this.sync));
    (this.status.el as HTMLElement).dataset.state = s;
    this.status.el.classList.toggle('is-warn', WARN.has(s));
    this.retryVisible.set(s === 'failed' || s === 'blocked');
    this.chooseVisible.set(s === 'choose' || s === 'deferred');
    const has = this.sync.backups().length > 0;
    this.restoreVisible.set(has);
    if (has && this.armed <= 0) this.restoreText.set(t('cloud.restore'));
  }

  private restore(): void {
    const b = this.sync.latestBackup();
    if (b && this.armed <= 0) {
      this.armed = CONFIRM_SECONDS;
      const s = b.summary;
      this.restoreText.set(t('cloud.restoreConfirm', { summary: t('cloud.summary', { level: s.level, time: formatPlayTime(s.playTime), deepest: s.deepest }), seconds: CONFIRM_SECONDS }));
      return;
    }
    this.armed = 0;
    const r = this.sync.restoreBackup();
    this.flash.set(r.ok ? t('cloud.restoreDone') : resultText(r));
    this.flashFor = 6;
    this.refresh();
  }
}

/** 選擇要保留哪一份進度（選單子畫面 'cloud'）。返回或 Esc = 之後再說。 */
export class CloudScreen implements MenuScreen {
  readonly id = CLOUD_SCREEN;
  private menu: Menu | null = null;
  private title!: HTMLElement;
  private body!: TextSlot;
  private table!: HTMLElement;
  private error!: TextSlot;
  private localBtn!: HTMLButtonElement;
  private cloudBtn!: HTMLButtonElement;

  constructor(private readonly sync: CloudSync) {}

  build(menu: Menu): HTMLElement {
    this.menu = menu;
    this.body = new TextSlot(h('p', { class: 'sw-cloud-body' }));
    this.table = h('div', { class: 'sw-cloud-table', attrs: { role: 'table' } });
    this.error = new TextSlot(h('p', { class: 'sw-save-flash sw-cloud-error', attrs: { role: 'alert' } }));
    this.localBtn = button('', () => this.pick('local'), { class: 'sw-cloud-keep-local' });
    this.cloudBtn = button(t('cloud.choice.keepCloud'), () => this.pick('cloud'), { class: 'sw-cloud-keep-cloud' });
    const header = screenHeader('', () => menu.back());
    this.title = header.querySelector('.sw-screen-title') as HTMLElement;
    return h('section', { class: 'sw-panel sw-sub-screen sw-cloud-screen' }, [
      header,
      h('div', { class: 'sw-screen-body' }, [this.body.el as HTMLElement, this.table, this.error.el as HTMLElement]),
      h('div', { class: 'sw-term-actions' }, [this.cloudBtn, this.localBtn, button(t('cloud.choice.later'), () => this.pick('later'), { variant: 'ghost', class: 'sw-cloud-later', autofocus: true })]),
    ]);
  }

  onShow(): void {
    this.error.set('');
    this.render();
  }

  onHide(): void {
    if (this.sync.state === 'choose') this.sync.resolve('later');
  }

  update(): void {
    // 選擇已經不存在（例如登入失效）：關閉畫面。
    if (!this.sync.choice) this.menu?.back();
  }

  private pick(p: 'local' | 'cloud' | 'later'): void {
    const r = this.sync.resolve(p);
    if (r.ok) this.menu?.back();
    else this.error.set(resultText(r));
  }

  private render(): void {
    const c = this.sync.refreshChoice();
    if (!c) return;
    this.title.textContent = t(`cloud.choice.title.${c.kind}`);
    this.body.set(t(`cloud.choice.body.${c.kind}`));
    this.localBtn.textContent = t(c.kind === 'upload' ? 'cloud.choice.upload' : c.kind === 'corrupt' ? 'cloud.choice.replace' : 'cloud.choice.keepLocal');
    this.cloudBtn.hidden = c.cloud === null;
    const rows: [StringKey, (s: SaveSummary) => string][] = [
      ['cloud.choice.level', (s) => String(s.level)],
      ['cloud.choice.playTime', (s) => formatPlayTime(s.playTime)],
      ['cloud.choice.deepest', (s) => (s.deepest > 0 ? t('cloud.choice.layers', { n: s.deepest }) : t('cloud.choice.none'))],
      ['cloud.choice.items', (s) => t('cloud.choice.count', { n: s.items })],
      ['cloud.choice.savedAt', (s) => (s.savedAt !== null ? formatDateTime(s.savedAt) : t('cloud.choice.none'))],
    ];
    const cell = (text: string, cls = ''): HTMLElement => h('span', { class: cls, text, attrs: { role: 'cell' } });
    const row = (cells: HTMLElement[]): HTMLElement => h('div', { class: 'sw-cloud-row sw-num', attrs: { role: 'row' } }, cells);
    const missing = t(c.kind === 'corrupt' ? 'cloud.choice.unreadable' : 'cloud.choice.empty');
    this.table.replaceChildren(
      row([cell(''), cell(t('cloud.choice.local'), 'is-head'), cell(t('cloud.choice.cloud'), 'is-head')]),
      ...rows.map(([k, f], i) => row([cell(t(k), 'is-label'), cell(f(c.local)), cell(c.cloud ? f(c.cloud) : i === 0 ? missing : t('cloud.choice.none'))])),
    );
  }
}
