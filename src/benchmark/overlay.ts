// 效能測試中的畫面（M7-02）：下方一條進度文字，不蓋住場景。測試期間隱藏游標、擋下所有按鍵與點擊，Esc 取消。
import type { BenchmarkProgress } from '@/benchmark/BenchmarkRunner';
import { t } from '@/i18n';
import type { StringKey } from '@/i18n/zh-TW';
import { TextSlot, h } from '@/ui/dom';

export class BenchmarkOverlay {
  readonly root: HTMLElement;
  private readonly title: TextSlot;
  private readonly status: TextSlot;

  constructor(
    container: HTMLElement,
    private readonly onCancel: () => void,
  ) {
    this.title = new TextSlot(h('strong'));
    this.status = new TextSlot(h('span', { class: 'sw-num' }));
    this.root = h('div', { class: 'sw-bench-overlay', hidden: true }, [
      h('div', { class: 'sw-bench-bar', attrs: { role: 'status' } }, [
        this.title.el as HTMLElement,
        this.status.el as HTMLElement,
        h('span', { class: 'sw-bench-cancel', text: t('bench.overlay.cancel') }),
      ]),
    ]);
    container.append(this.root);
  }

  show(on: boolean): void {
    this.root.hidden = !on;
    const method = on ? 'addEventListener' : 'removeEventListener';
    // capture：比選單與輸入系統先收到。
    window[method]('keydown', this.block, { capture: true });
    window[method]('keyup', this.block, { capture: true });
    document[method]('fullscreenchange', this.onCancel);
  }

  progress(p: Readonly<BenchmarkProgress>): void {
    this.title.set(p.index > 0 ? t('bench.overlay.title', { index: p.index, total: p.total, scene: p.scene }) : t('bench.title'));
    this.status.set(t(`bench.overlay.${p.stage}` as StringKey, { seconds: Math.ceil(p.seconds) }));
  }

  private readonly block = (e: Event): void => {
    const k = e as KeyboardEvent;
    if (k.type === 'keydown' && (k.code === 'Escape' || k.key === 'Escape')) this.onCancel();
    // F5、F11、F12 等瀏覽器功能不擋預設行為，只是不送進遊戲。
    e.stopImmediatePropagation();
  };
}
