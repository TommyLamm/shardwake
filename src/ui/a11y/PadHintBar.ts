// 選單底部的手把按鍵提示（M5-07）：只在使用手把且選單開啟時顯示。
import { t } from '@/i18n';
import type { GamepadBindings } from '@/input/GamepadBindings';
import { padButtonName, type PadGlyphs } from '@/input/GamepadConfig';
import { TextSlot, h } from '@/ui/dom';

export class PadHintBar {
  readonly root = h('div', { class: 'sw-pad-hints', hidden: true, attrs: { 'aria-hidden': 'true' } });
  private readonly text = new TextSlot(this.root);

  constructor(
    container: HTMLElement,
    private readonly bindings: GamepadBindings,
    private readonly glyphs: () => PadGlyphs,
  ) {
    container.append(this.root);
  }

  /** items：背包畫面，額外顯示標記垃圾與詳細數值。 */
  update(visible: boolean, items = false): void {
    if (this.root.hidden === visible) this.root.hidden = !visible;
    if (!visible) return;
    const ui = this.bindings.layout.ui;
    const g = this.glyphs();
    const name = (list: readonly number[]): string => padButtonName(list[0]!, g);
    const parts = [t('pad.hint.confirm', { key: name(ui.confirm) }), t('pad.hint.back', { key: name(ui.back) })];
    if (items && ui.secondary.length) parts.push(t('pad.hint.secondary', { key: name(ui.secondary) }));
    const tabs = [...ui.prevTab, ...ui.nextTab].map((b) => padButtonName(b, g));
    if (tabs.length) parts.push(t('pad.hint.tabs', { key: tabs.join('／') }));
    if (items && ui.compare.length) parts.push(t('pad.hint.compare', { key: name(ui.compare) }));
    this.text.set(parts.join('　'));
  }
}
