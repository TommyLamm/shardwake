// 效能測試的結果卡與設定頁的那一列（M7-02）。數字只顯示在這裡，玩家自己決定要不要複製給別人。
import { BENCHMARK_CONFIG } from '@/benchmark/config';
import { advise, adviceText, formatReport, sceneCells, summaryLine, tableHeader, type BenchmarkResult } from '@/benchmark/report';
import { t } from '@/i18n';
import { TextSlot, h } from '@/ui/dom';
import type { Menu, MenuScreen } from '@/ui/menu/Menu';
import { button, screenHeader } from '@/ui/menu/parts';
import type { SettingsPageExtra } from '@/ui/menu/SettingsScreen';

export interface BenchmarkView {
  readonly result: BenchmarkResult | null;
  /** 不能開始的原因；可以開始時為 null。 */
  blocked(): string | null;
  /** 最近一次取消或失敗的說明。 */
  readonly notice: string;
  start(): void;
}

export class BenchmarkScreen implements MenuScreen {
  readonly id = 'benchmark';
  private body: HTMLElement | null = null;
  private shown: BenchmarkResult | null = null;
  private again: HTMLButtonElement | null = null;
  private readonly flash = new TextSlot(h('span', { class: 'sw-settings-status', attrs: { role: 'status' } }));
  private field: HTMLTextAreaElement | null = null;

  constructor(private readonly view: BenchmarkView) {}

  build(menu: Menu): HTMLElement {
    this.body = h('div', { class: 'sw-screen-body sw-bench-body' });
    this.again = button(t('bench.again'), () => this.view.start(), { variant: 'ghost' });
    return h('section', { class: 'sw-panel sw-sub-screen sw-bench-screen' }, [
      screenHeader(t('bench.title'), () => menu.back()),
      this.body,
      h('footer', { class: 'sw-screen-footer' }, [
        h('span', { text: t('bench.privacy') }),
        this.flash.el as HTMLElement,
        this.again,
        button(t('bench.copy'), () => void this.copy(), { variant: 'primary', autofocus: true }),
      ]),
    ]);
  }

  onShow(): void {
    this.flash.set('');
    this.render();
  }

  update(): void {
    if (this.view.result !== this.shown) this.render();
    if (this.again) this.again.disabled = this.view.blocked() !== null;
  }

  private render(): void {
    const r = this.view.result;
    this.shown = r;
    if (!this.body) return;
    if (!r) {
      this.field = null;
      this.body.replaceChildren(h('p', { text: t('bench.empty') }));
      return;
    }
    const a = advise(r, BENCHMARK_CONFIG);
    const advice = a ? adviceText(r, a) : null;
    const text = formatReport(r, advice);
    const lines = text.split('\n').length;
    this.field = h('textarea', { class: 'sw-save-field sw-bench-text', attrs: { readonly: 'true', rows: String(lines), spellcheck: 'false', 'aria-label': t('bench.copy') } });
    this.field.value = text;
    const notes = [t('bench.note.units'), ...(r.scenes.some((s) => s.sync) ? [t('bench.note.sync')] : []), ...(r.resized ? [t('bench.note.resized')] : [])];
    this.body.replaceChildren(
      h('p', { class: 'sw-bench-summary sw-num', text: summaryLine(r) }),
      h('p', { class: 'sw-bench-gpu', text: `GPU ${r.gpuName}` }),
      h('table', { class: 'sw-bench-table sw-num' }, [
        h('thead', {}, [h('tr', {}, tableHeader(r).map((c) => h('th', { text: c })))]),
        h(
          'tbody',
          {},
          r.scenes.map((s) => h('tr', { dataset: { scene: s.id } }, sceneCells(s).map((c) => h('td', { text: c })))),
        ),
      ]),
      ...(advice ? [h('p', { class: 'sw-bench-advice', text: advice })] : []),
      ...notes.map((n) => h('p', { class: 'sw-bench-note', text: n })),
      this.field,
    );
  }

  /** 剪貼簿不可用時（sandbox iframe 沒有權限）選取文字，讓玩家自己按 Ctrl+C。 */
  private async copy(): Promise<void> {
    const f = this.field;
    if (!f) return;
    f.focus({ preventScroll: true });
    f.select();
    let ok = false;
    try {
      await navigator.clipboard.writeText(f.value);
      ok = true;
    } catch {
      ok = false;
    }
    this.flash.set(t(ok ? 'bench.copied' : 'bench.selected'));
  }
}

/** 設定→畫面 的「效能測試」列：開始、看上次結果；不能開始時停用並寫明原因。 */
export function benchmarkRow(view: BenchmarkView, openResult: () => void): SettingsPageExtra {
  const hint = new TextSlot(h('span', { class: 'sw-set-hint' }));
  const start = button(t('bench.start'), () => view.start());
  const last = button(t('bench.viewResult'), openResult, { variant: 'ghost' });
  const root = h('div', { class: 'sw-set-row', dataset: { key: 'benchmark' } }, [
    h('div', { class: 'sw-set-text' }, [h('span', { class: 'sw-set-label', text: t('bench.setting') }), hint.el as HTMLElement]),
    h('div', { class: 'sw-set-control' }, [last, start]),
  ]);
  const refresh = (): void => {
    const why = view.blocked();
    start.disabled = why !== null;
    last.hidden = view.result === null;
    hint.set(why ?? (view.notice || t('bench.settingHint')));
  };
  refresh();
  return { page: 'display', root, update: refresh };
}
