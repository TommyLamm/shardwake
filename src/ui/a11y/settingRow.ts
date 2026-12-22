// 「手把」「無障礙」頁籤的設定列（M5-07）：外觀與 SettingsScreen 相同（同一組 CSS），控制項只有按鈕與滑桿，手把可以直接操作。
// 選項文字可以用 option.<欄位>.<值> 覆寫（例如「自動」在畫質與按鍵圖示是不同意思）。
import type { Settings, SettingsKey, SettingsStore } from '@/core/Settings';
import { t, tDynamic } from '@/i18n';
import { ClassSlot, TextSlot, h } from '@/ui/dom';
import { button } from '@/ui/menu/parts';
import { formatSettingValue, optionLabel, snapToStep, specOf, type ValueFormat } from '@/ui/menu/settingsPages';

export interface SettingRow {
  el: HTMLElement;
  refresh(): void;
}

let uid = 0;

export function settingRow(store: SettingsStore, key: SettingsKey, format?: ValueFormat): SettingRow {
  const spec = specOf(key);
  const id = `sw-a11y-${key}-${uid++}`;
  const control = h('div', { class: 'sw-set-control' });
  const set = (v: unknown): void => {
    store.update({ [key]: v } as Partial<Settings>);
  };
  let refresh: () => void;
  if (spec.type === 'boolean') {
    const b = button('', () => set(!store.get(key)), { class: 'sw-toggle' });
    b.id = id;
    const text = new TextSlot(b);
    const on = new ClassSlot(b, 'is-on');
    control.append(b);
    refresh = () => {
      const v = Boolean(store.get(key));
      text.set(v ? t('settings.on') : t('settings.off'));
      on.set(v);
      b.setAttribute('aria-pressed', String(v));
    };
  } else if (spec.type === 'enum') {
    const group = h('div', { class: 'sw-choice', attrs: { role: 'radiogroup', id } });
    const items = spec.options.map((opt) => {
      const b = button(tDynamic(`option.${key}.${opt}`, optionLabel(key, opt)), () => set(opt), { class: 'sw-choice-btn' });
      b.setAttribute('role', 'radio');
      b.dataset.key = `${key}:${opt}`;
      group.append(b);
      return { opt, b, on: new ClassSlot(b, 'is-on') };
    });
    control.append(group);
    refresh = () => {
      const v = String(store.get(key));
      for (const x of items) {
        x.on.set(x.opt === v);
        x.b.setAttribute('aria-checked', String(x.opt === v));
      }
    };
  } else {
    const range = h('input', { class: 'sw-range', attrs: { type: 'range', min: String(spec.min), max: String(spec.max), step: String(spec.step), id } });
    const value = new TextSlot(h('span', { class: 'sw-set-extra sw-num sw-a11y-value' }));
    range.addEventListener('input', () => set(snapToStep(key, Number(range.value))));
    control.append(range, value.el as HTMLElement);
    refresh = () => {
      const v = Number(store.get(key));
      if (Number(range.value) !== v) range.value = String(v);
      value.set(formatSettingValue(key, v, format));
    };
  }
  const el = h('div', { class: 'sw-set-row', dataset: { key } }, [
    h('div', { class: 'sw-set-text' }, [
      h('label', { class: 'sw-set-label', text: tDynamic(`setting.${key}`, spec.label), attrs: { for: id } }),
      h('span', { class: 'sw-set-hint', text: tDynamic(`settingHint.${key}`, '') }),
    ]),
    control,
  ]);
  refresh();
  return { el, refresh };
}

/** 小標題。 */
export function sectionTitle(text: string): HTMLElement {
  return h('h3', { class: 'sw-a11y-section', text });
}
