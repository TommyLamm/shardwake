// 場景切換的載入畫面（M4-02）：全畫面遮罩、目的地名稱、進度條、目前階段與一則提示。DOM 建立一次、重複使用；
// 淡入淡出用 CSS transition（TRAVEL_CONFIG.fadeIn／fadeOut）。<html> 的 data-sw-loading（none／shown）供自動化測試。
import { t, type StringKey } from '@/i18n';
import { TextSlot, h } from '@/ui/dom';

const TIPS: readonly StringKey[] = ['travel.tip.1', 'travel.tip.2', 'travel.tip.3', 'travel.tip.4', 'travel.tip.5', 'travel.tip.6'];

export class LoadingScreen {
  readonly root: HTMLElement;
  private readonly title: TextSlot;
  private readonly stageText: TextSlot;
  private readonly tip: TextSlot;
  private readonly fill: HTMLElement;
  private tipIndex = 0;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  /** 目前進度（0–1）。 */
  progress = 0;
  shown = false;

  constructor(container: HTMLElement) {
    this.title = new TextSlot(h('div', { class: 'sw-load-title' }));
    this.stageText = new TextSlot(h('div', { class: 'sw-load-stage' }));
    this.tip = new TextSlot(h('p', { class: 'sw-load-tip' }));
    this.fill = h('span', { class: 'sw-load-fill' });
    this.root = h(
      'div',
      { class: 'sw-load', hidden: true, attrs: { role: 'status', 'aria-live': 'polite' } },
      [
        h('div', { class: 'sw-load-panel' }, [
          this.title.el as HTMLElement,
          h('div', { class: 'sw-load-bar', attrs: { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' } }, [this.fill]),
          this.stageText.el as HTMLElement,
          this.tip.el as HTMLElement,
        ]),
      ],
    );
    container.append(this.root);
    if (typeof document !== 'undefined') document.documentElement.dataset.swLoading = 'none';
  }

  show(destination: string, fadeIn: number): void {
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.hideTimer = null;
    this.shown = true;
    this.title.set(t('travel.title', { name: destination }));
    this.tipIndex = (this.tipIndex + 1) % TIPS.length;
    this.tip.set(t(TIPS[this.tipIndex]!));
    this.root.style.setProperty('--sw-load-fade', `${Math.max(0, fadeIn)}s`);
    this.root.hidden = false;
    // 下一個畫面再加上 is-on，transition 才會生效。
    void this.root.offsetHeight;
    this.root.classList.add('is-on');
    this.set(0, '');
    document.documentElement.dataset.swLoading = 'shown';
  }

  set(progress: number, stage: string): void {
    this.progress = Math.max(0, Math.min(1, progress));
    this.fill.style.transform = `scaleX(${this.progress.toFixed(3)})`;
    this.fill.parentElement?.setAttribute('aria-valuenow', String(Math.round(this.progress * 100)));
    this.stageText.set(stage);
  }

  hide(fadeOut: number): void {
    if (!this.shown) return;
    this.shown = false;
    this.root.style.setProperty('--sw-load-fade', `${Math.max(0, fadeOut)}s`);
    this.root.classList.remove('is-on');
    document.documentElement.dataset.swLoading = 'none';
    this.hideTimer = setTimeout(() => {
      this.hideTimer = null;
      if (!this.shown) this.root.hidden = true;
    }, Math.max(0, fadeOut) * 1000 + 30);
  }

  dispose(): void {
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.root.remove();
  }
}
