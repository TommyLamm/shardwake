// 互動提示（M2-03）：準星下方的按鍵框 + 動作文字（點按「拾取」、長按「裝備」），長按時按鍵框外圈的進度環填滿。
// 超出可互動距離時改成「靠近一點」並變淡。讀 InteractionSystem.state。
import { t } from '@/i18n';
import type { InteractionState } from '@/interaction';
import { ClassSlot, StyleSlot, TextSlot, VisibleSlot, h, svg } from '@/ui/dom';
import type { HudFrame, HudWidget } from '@/ui/Hud';
import { ringDashOffset } from '@/ui/hudMath';

export interface InteractPromptOptions {
  getState: () => Readonly<InteractionState>;
  /** 互動鍵的顯示名稱。 */
  getKey: () => string;
}

const R = 15;
const CIRC = 2 * Math.PI * R;

export class InteractPromptWidget implements HudWidget {
  readonly id = 'interactPrompt';
  readonly anchor = 'center' as const;
  readonly order = 1;
  readonly root: HTMLElement;
  private readonly visible: VisibleSlot;
  private readonly key: TextSlot;
  private readonly press: TextSlot;
  private readonly hold: TextSlot;
  private readonly holdVisible: VisibleSlot;
  private readonly far: ClassSlot;
  private readonly ring: StyleSlot;
  private readonly holding: ClassSlot;

  constructor(private readonly options: InteractPromptOptions) {
    const ringSvg = svg('svg', { class: 'sw-prompt-ring', viewBox: '0 0 36 36' });
    const track = svg('circle', { cx: '18', cy: '18', r: String(R), class: 'sw-prompt-ring-track' });
    const fill = svg('circle', {
      cx: '18',
      cy: '18',
      r: String(R),
      class: 'sw-prompt-ring-fill',
      'stroke-dasharray': CIRC.toFixed(2),
      'stroke-dashoffset': CIRC.toFixed(2),
    });
    ringSvg.append(track, fill);
    const keyEl = h('span', { class: 'sw-prompt-key sw-num' });
    const pressEl = h('span', { class: 'sw-prompt-press' });
    const holdEl = h('span', { class: 'sw-prompt-hold' });
    this.root = h('div', { class: 'sw-prompt' }, [h('div', { class: 'sw-prompt-cap' }, [ringSvg, keyEl]), h('div', { class: 'sw-prompt-text' }, [pressEl, holdEl])]);
    this.visible = new VisibleSlot(this.root);
    this.key = new TextSlot(keyEl);
    this.press = new TextSlot(pressEl);
    this.hold = new TextSlot(holdEl);
    this.holdVisible = new VisibleSlot(holdEl);
    this.far = new ClassSlot(this.root, 'is-far');
    this.holding = new ClassSlot(this.root, 'is-holding');
    this.ring = new StyleSlot(fill, 'stroke-dashoffset', (v) => v.toFixed(2), 0.05);
    this.visible.set(false);
  }

  update(_frame: Readonly<HudFrame>): void {
    const s = this.options.getState();
    const f = s.focused;
    if (!f) {
      this.visible.set(false);
      return;
    }
    this.visible.set(true);
    const key = this.options.getKey();
    this.key.set(key);
    this.far.set(!s.inRange);
    if (!s.inRange) {
      this.press.set(t('loot.tooFar'));
      this.holdVisible.set(false);
      this.ring.set(CIRC);
      this.holding.set(false);
      return;
    }
    const p = f.prompt();
    this.press.set(p.press);
    this.holdVisible.set(Boolean(p.hold));
    if (p.hold) this.hold.set(`${t('loot.holdKey', { key })}：${p.hold}`);
    this.holding.set(s.holding);
    this.ring.set(ringDashOffset(s.holdProgress, CIRC));
  }

  reset(): void {
    this.visible.set(false);
  }
}
