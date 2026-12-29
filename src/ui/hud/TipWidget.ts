// 新手提示（M7-20）：畫面下方一行字與應對形狀的圖示。內容與時機在 onboarding/ResponseTips.ts。
import { t } from '@/i18n';
import type { ResponseId } from '@/fx/language/VisualLanguage';
import { TextSlot, VisibleSlot, h } from '@/ui/dom';
import type { HudWidget } from '@/ui/Hud';
import { IconView } from '@/ui/icons';

export class TipWidget implements HudWidget {
  readonly id = 'tips';
  readonly anchor = 'bottomCenter' as const;
  readonly order = -5;
  readonly root: HTMLElement;
  private readonly visible: VisibleSlot;
  private readonly icon: IconView;
  private readonly text: TextSlot;

  constructor(private readonly showing: () => ResponseId | null) {
    const iconEl = h('span', { class: 'sw-tip-icon' });
    const text = h('span');
    this.root = h('div', { class: 'sw-tip', attrs: { role: 'status' } }, [iconEl, text]);
    this.visible = new VisibleSlot(this.root);
    this.icon = new IconView(iconEl);
    this.text = new TextSlot(text);
    this.visible.set(false);
  }

  update(): void {
    const id = this.showing();
    this.visible.set(id !== null);
    if (!id) return;
    this.icon.set(`act.${id}`);
    this.text.set(t(`tip.${id}`));
  }
}
