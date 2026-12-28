// 設定頁「存檔」（M2-04）：存檔狀態、內容摘要、立即存檔、匯出／匯入存檔字串、刪除存檔（二次確認）、匯出損毀或較新版本的原始資料。
// 嵌入平台的 sandbox iframe 不允許下載檔案與彈出視窗，所以匯出與匯入都用文字欄位（剪貼簿可用時同時複製）。
import { t } from '@/i18n';
import { formatClock, formatDateTime, formatPlayTime, saveFailureHint } from '@/save/SaveBinding';
import { SAVE_FORMAT } from '@/save/schema';
import type { SaveSystem } from '@/save/SaveSystem';
import { TextSlot, VisibleSlot, h } from '@/ui/dom';
import { button } from '@/ui/menu/parts';

export interface SavePageOptions {
  save: SaveSystem;
  /** 背包摘要（容量等 M2-05 改由 Inventory 提供）。 */
  summary: () => { count: number; capacity: number; credits: number };
  /** 二次確認的有效時間（秒）。 */
  confirmWindow?: number;
  /** 雲端存檔的區塊（M5-05；省略時不顯示）。 */
  cloud?: { readonly root: HTMLElement; onShow(): void; update(realDt: number): void };
}

/** 二次確認按鈕：第一次點擊進入確認狀態（文字改為確認提示），時間內再點一次才執行。 */
class ConfirmButton {
  readonly el: HTMLButtonElement;
  private readonly text: TextSlot;
  private remaining = 0;

  constructor(
    private readonly label: string,
    private readonly confirmLabel: (seconds: number) => string,
    private readonly window: number,
    private readonly action: () => void,
    variant: 'default' | 'danger',
    /** 進入確認狀態前的檢查（回傳 false 不進入）。 */
    private readonly precheck: () => boolean = () => true,
  ) {
    this.el = button(label, () => this.click(), { variant, class: 'sw-save-confirm' });
    this.text = new TextSlot(this.el);
  }

  get armed(): boolean {
    return this.remaining > 0;
  }

  private click(): void {
    if (this.remaining > 0) {
      this.reset();
      this.action();
      return;
    }
    if (!this.precheck()) return;
    this.remaining = this.window;
    this.el.classList.add('is-armed');
    this.text.set(this.confirmLabel(Math.ceil(this.remaining)));
  }

  update(realDt: number): void {
    if (this.remaining <= 0) return;
    this.remaining -= realDt;
    if (this.remaining <= 0) this.reset();
    else this.text.set(this.confirmLabel(Math.ceil(this.remaining)));
  }

  reset(): void {
    this.remaining = 0;
    this.el.classList.remove('is-armed');
    this.text.set(this.label);
  }
}

export class SavePage {
  readonly id = 'save';
  readonly root: HTMLElement;
  private readonly status: TextSlot;
  private readonly statusEl: HTMLElement;
  private readonly summary: TextSlot;
  private readonly details: TextSlot;
  private readonly flashText: TextSlot;
  private readonly field: HTMLTextAreaElement;
  private readonly importBtn: ConfirmButton;
  private readonly deleteBtn: ConfirmButton;
  private readonly rawBtn: HTMLButtonElement;
  private readonly rawVisible: VisibleSlot;
  private readonly clearBtn: HTMLButtonElement;
  private readonly clearVisible: VisibleSlot;
  private flashTimer = 0;
  private acc = Number.POSITIVE_INFINITY;

  constructor(private readonly options: SavePageOptions) {
    const win = options.confirmWindow ?? 4;
    this.statusEl = h('p', { class: 'sw-save-status', attrs: { role: 'status' } });
    this.status = new TextSlot(this.statusEl);
    const summaryEl = h('p', { class: 'sw-save-summary sw-num' });
    this.summary = new TextSlot(summaryEl);
    const detailsEl = h('p', { class: 'sw-save-details' });
    this.details = new TextSlot(detailsEl);
    const flashEl = h('p', { class: 'sw-save-flash', attrs: { 'aria-live': 'polite' } });
    this.flashText = new TextSlot(flashEl);
    const fieldId = 'sw-save-field';
    this.field = h('textarea', {
      class: 'sw-save-field',
      attrs: { id: fieldId, rows: '4', spellcheck: 'false', autocomplete: 'off', placeholder: t('save.placeholder') },
    });
    this.importBtn = new ConfirmButton(t('save.import'), (s) => t('save.importConfirm', { seconds: s }), win, () => this.doImport(), 'default', () => {
      if (this.field.value.trim()) return true;
      this.flash(t('save.importEmpty'));
      return false;
    });
    this.deleteBtn = new ConfirmButton(t('save.delete'), (s) => t('save.deleteConfirm', { seconds: s }), win, () => this.doDelete(), 'danger');
    this.rawBtn = button(t('save.exportRaw'), () => this.doExportRaw(), { variant: 'ghost' });
    this.rawVisible = new VisibleSlot(this.rawBtn);
    this.clearBtn = button(t('save.clearCorrupt'), () => this.doClearCorrupt(), { variant: 'ghost' });
    this.clearVisible = new VisibleSlot(this.clearBtn);
    this.root = h('div', { class: 'sw-settings-page sw-save-page', dataset: { page: 'save' }, attrs: { role: 'tabpanel' } }, [
      this.statusEl,
      summaryEl,
      detailsEl,
      options.cloud?.root ?? null,
      h('div', { class: 'sw-save-actions' }, [
        button(t('save.saveNow'), () => this.doSave(), { variant: 'primary' }),
        button(t('save.export'), () => void this.doExport()),
        this.importBtn.el,
        this.deleteBtn.el,
      ]),
      h('label', { class: 'sw-set-label', text: t('save.fieldLabel'), attrs: { for: fieldId } }),
      this.field,
      flashEl,
      h('div', { class: 'sw-save-actions' }, [this.rawBtn, this.clearBtn]),
      h('p', { class: 'sw-set-hint sw-save-hint', text: t('save.hint') }),
    ]);
    this.refresh();
  }

  onShow(): void {
    this.acc = Number.POSITIVE_INFINITY;
    this.importBtn.reset();
    this.deleteBtn.reset();
    this.options.cloud?.onShow();
  }

  update(realDt: number): void {
    this.importBtn.update(realDt);
    this.deleteBtn.update(realDt);
    this.options.cloud?.update(realDt);
    if (this.flashTimer > 0) {
      this.flashTimer -= realDt;
      if (this.flashTimer <= 0) this.flashText.set('');
    }
    this.acc += realDt;
    if (this.acc >= 0.25) {
      this.acc = 0;
      this.refresh();
    }
  }

  /** 狀態文字（自動化測試也讀）。 */
  get statusText(): string {
    return this.statusEl.textContent ?? '';
  }

  private refresh(): void {
    const save = this.options.save;
    const st = save.status;
    let text: string;
    switch (st.kind) {
      case 'ok':
        text = st.lastSavedAt !== null ? t('save.status.ok', { time: formatClock(st.lastSavedAt) }) : st.dirty ? t('save.status.pending') : t('save.status.okIdle');
        break;
      case 'memory':
        text = t('save.status.memory', { reason: saveFailureHint(st.reason) });
        break;
      case 'failed':
        text = t('save.status.failed', { reason: saveFailureHint(st.reason) });
        break;
      case 'protected':
        text = t('save.status.protected', { reason: st.reason });
        break;
      case 'disabled':
        text = t('save.status.disabled');
        break;
    }
    const extra: string[] = [];
    if (st.loadedFrom === 'backup') extra.push(t('save.loadedBackup'));
    if (st.migratedFrom !== null) extra.push(t('save.migrated', { from: st.migratedFrom }));
    this.status.set(extra.length ? `${text}　${extra.join('・')}` : text);
    this.statusEl.dataset.kind = st.kind;
    const sum = this.options.summary();
    this.summary.set(t('save.summary', { count: sum.count, capacity: sum.capacity, credits: sum.credits, time: formatPlayTime(save.data.profile.playTime) }));
    this.details.set(
      t('save.details', {
        created: formatDateTime(save.data.profile.createdAt),
        size: (st.bytes / 1024).toFixed(1),
        format: SAVE_FORMAT,
      }),
    );
    const hasRaw = st.kind === 'protected' || st.hasCorrupt;
    this.rawVisible.set(hasRaw);
    this.clearVisible.set(st.hasCorrupt);
  }

  private flash(text: string): void {
    this.flashText.set(text);
    this.flashTimer = 6;
  }

  private doSave(): void {
    const r = this.options.save.save('menu');
    this.flash(r.ok ? t('save.savedNow') : t('save.saveFailedNow', { reason: saveFailureHint(r.error ?? this.options.save.status.reason) }));
    this.refresh();
  }

  /** 把文字放進欄位並全選；剪貼簿可用時同時複製。 */
  private async putText(text: string, okKey: 'save.exportCopied' | 'save.exportRawDone'): Promise<void> {
    this.field.value = text;
    this.field.focus({ preventScroll: true });
    this.field.select();
    let copied = false;
    try {
      const clip = (navigator as Navigator & { clipboard?: Clipboard }).clipboard;
      if (clip?.writeText) {
        await clip.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }
    this.flash(okKey === 'save.exportRawDone' ? t('save.exportRawDone') : copied ? t('save.exportCopied') : t('save.exportSelected'));
  }

  private async doExport(): Promise<void> {
    await this.putText(this.options.save.exportString(), 'save.exportCopied');
  }

  private async doExportRaw(): Promise<void> {
    const raw = this.options.save.exportRawString();
    if (raw !== null) await this.putText(raw, 'save.exportRawDone');
  }

  private doImport(): void {
    const text = this.field.value.trim();
    if (!text) {
      this.flash(t('save.importEmpty'));
      return;
    }
    const r = this.options.save.importString(text);
    this.flash(r.ok ? t('save.importDone', { items: r.items }) : t('save.importFailed', { error: r.error }));
    if (r.ok) this.field.value = '';
    this.refresh();
  }

  private doDelete(): void {
    this.options.save.deleteSave();
    this.flash(t('save.deleteDone'));
    this.refresh();
  }

  private doClearCorrupt(): void {
    this.options.save.clearCorrupt();
    this.flash(t('save.clearCorruptDone'));
    this.refresh();
  }
}
