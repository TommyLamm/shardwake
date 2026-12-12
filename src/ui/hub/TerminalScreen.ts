// 任務終端畫面（M4-02；選單根畫面 'terminal'）：錨點站中央全息桌的終端。M4-04 的任務生成器啟用前，顯示說明與
// 「前往訓練室」；之後的任務選擇沿用這個根畫面（內容換成任務清單）。
import { t } from '@/i18n';
import type { Bindings } from '@/input/Bindings';
import { TextSlot, h } from '@/ui/dom';
import { closeButton } from '@/ui/hub/gearView';
import type { Menu, MenuScreen } from '@/ui/menu/Menu';
import { button } from '@/ui/menu/parts';

export interface TerminalScreenOptions {
  bindings: Bindings;
  /** 任務返回次數（顯示用）。 */
  missionReturns(): number;
  /** 前往訓練室（關閉畫面並開始切換關卡；在點擊事件中呼叫）。 */
  toTraining(): void;
  close(): void;
  toPause(): void;
}

export class TerminalScreen implements MenuScreen {
  readonly id = 'terminal';
  private root: HTMLElement | null = null;
  private returns!: TextSlot;
  private closeBtn!: HTMLButtonElement;
  private shownStamp = 0;

  constructor(private readonly o: TerminalScreenOptions) {}

  build(_menu: Menu): HTMLElement {
    this.returns = new TextSlot(h('p', { class: 'sw-hub-term-note sw-num' }));
    this.closeBtn = closeButton(t('terminal.close', { key: this.o.bindings.labelFor('interact') }), () => this.o.close());
    this.root = h('section', { class: 'sw-panel sw-hub-term' }, [
      h('header', { class: 'sw-inv-head' }, [h('h2', { class: 'sw-screen-title', text: t('terminal.mission.title') }), this.closeBtn]),
      h('div', { class: 'sw-hub-term-body' }, [
        h('p', { text: t('terminal.mission.body1') }),
        h('p', { text: t('terminal.mission.body2') }),
        this.returns.el as HTMLElement,
        button(t('terminal.mission.toTraining'), () => this.o.toTraining(), { variant: 'primary', sound: 'none', class: 'sw-hub-term-go', autofocus: true }),
      ]),
    ]);
    return this.root;
  }

  onShow(): void {
    this.shownStamp = typeof performance !== 'undefined' ? performance.now() : 0;
    this.closeBtn.textContent = t('terminal.close', { key: this.o.bindings.labelFor('interact') });
    this.returns.set(t('terminal.mission.returns', { n: this.o.missionReturns() }));
  }

  handleKey(e: KeyboardEvent): boolean {
    const actions = this.o.bindings.actionsFor(e.code);
    if (e.timeStamp > 0 && e.timeStamp <= this.shownStamp) return actions.includes('interact');
    if (actions.includes('interact') || actions.includes('inventory')) {
      if (!e.repeat) this.o.close();
      return true;
    }
    if (e.code === 'Escape' || e.key === 'Escape' || actions.includes('pause')) {
      if (!e.repeat) this.o.toPause();
      return true;
    }
    return false;
  }

  backdropAction(): void {
    this.o.close();
  }
}
