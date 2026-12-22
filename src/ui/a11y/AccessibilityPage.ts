// 設定頁「無障礙」（M5-07）：舒適預設、色盲模式（含稀有度與狀態色的範例）、字體與 HUD、減少閃光、所有按住動作的切換、單手鍵盤配置。
import { ACCESSIBILITY_KEYS, COMFORT_PRESET, HOLD_MODE_KEYS } from '@/core/accessibilitySettings';
import type { SettingsKey, SettingsStore } from '@/core/Settings';
import { t } from '@/i18n';
import type { Bindings } from '@/input/Bindings';
import { applyKeyboardPreset, RIGHT_HAND_KEYS } from '@/input/keyboardPresets';
import { RARITIES, RARITY_IDS } from '@/loot/tables/rarity';
import { settingRow, sectionTitle, type SettingRow } from '@/ui/a11y/settingRow';
import { TextSlot, h } from '@/ui/dom';
import { rarityMark } from '@/ui/inventory/itemView';
import { button } from '@/ui/menu/parts';

const COMFORT_KEYS = Object.keys(COMFORT_PRESET) as (keyof typeof COMFORT_PRESET)[];

export class AccessibilityPage {
  readonly id = 'accessibility';
  readonly root: HTMLElement;
  private readonly rows: SettingRow[] = [];
  private readonly status: TextSlot;
  private readonly sample: HTMLElement;
  private readonly keysBtn: HTMLButtonElement;
  private armed = 0;

  constructor(private readonly o: { settings: SettingsStore; bindings: Bindings }) {
    const { settings } = o;
    const add = (...args: Parameters<typeof settingRow> extends [unknown, ...infer R] ? R : never): HTMLElement => {
      const r = settingRow(settings, ...args);
      this.rows.push(r);
      return r.el;
    };
    this.status = new TextSlot(h('p', { class: 'sw-a11y-status', attrs: { role: 'status' } }));
    this.sample = h('div', { class: 'sw-a11y-sample', attrs: { 'aria-hidden': 'true' } });
    this.keysBtn = button(t('a11y.oneHand.apply'), () => this.applyKeys());
    const holds = [...Object.values(HOLD_MODE_KEYS)] as SettingsKey[];
    this.root = h('div', { class: 'sw-settings-page sw-a11y-page', dataset: { page: this.id }, attrs: { role: 'tabpanel' } }, [
      h('div', { class: 'sw-a11y-actions' }, [
        button(t('a11y.comfort.apply'), () => this.comfort(true), { variant: 'primary', class: 'sw-a11y-comfort' }),
        button(t('a11y.comfort.restore'), () => this.comfort(false)),
        button(t('a11y.reset'), () => {
          settings.reset(ACCESSIBILITY_KEYS.filter((k) => !k.startsWith('pad') && !k.startsWith('aim')));
          this.say(t('a11y.resetDone'));
        }, { variant: 'ghost' }),
      ]),
      h('p', { class: 'sw-set-hint', text: t('a11y.comfort.hint') }),
      this.status.el as HTMLElement,
      sectionTitle(t('a11y.section.vision')),
      add('colorBlindMode'),
      this.sample,
      add('lootShapes'),
      add('fontScale', 'percent'),
      add('hudScale', 'percent'),
      add('hudPlateOpacity', 'percent'),
      sectionTitle(t('a11y.section.motion')),
      add('reduceFlashes'),
      add('reduceMotion'),
      sectionTitle(t('a11y.section.hold')),
      ...holds.map((k) => add(k)),
      sectionTitle(t('a11y.section.oneHand')),
      h('p', { class: 'sw-set-hint', text: t('a11y.oneHand.hint') }),
      h('div', { class: 'sw-a11y-actions' }, [this.keysBtn]),
    ]);
    settings.onChange(() => this.refresh());
    this.refresh();
  }

  onShow(): void {
    this.status.set('');
    this.armed = 0;
    this.keysBtn.textContent = t('a11y.oneHand.apply');
    this.refresh();
  }

  update(realDt: number): void {
    if (this.armed <= 0) return;
    this.armed -= realDt;
    if (this.armed <= 0) this.keysBtn.textContent = t('a11y.oneHand.apply');
  }

  private refresh(): void {
    for (const r of this.rows) r.refresh();
    this.sample.replaceChildren(
      ...RARITY_IDS.map((id) => {
        const el = h('span', { class: 'sw-a11y-chip' }, [rarityMark(id), RARITIES[id].name]);
        el.style.setProperty('--r', RARITIES[id].color);
        return el;
      }),
    );
  }

  private comfort(on: boolean): void {
    if (on) this.o.settings.update({ ...COMFORT_PRESET });
    else this.o.settings.reset(COMFORT_KEYS);
    this.say(t(on ? 'a11y.comfort.done' : 'a11y.comfort.restored'));
  }

  /** 二次確認：會覆寫玩家改過的按鍵（可在「按鍵配置」恢復預設）。 */
  private applyKeys(): void {
    if (this.armed <= 0) {
      this.armed = 4;
      this.keysBtn.textContent = t('a11y.oneHand.confirm');
      return;
    }
    this.armed = 0;
    this.keysBtn.textContent = t('a11y.oneHand.apply');
    applyKeyboardPreset(this.o.bindings, RIGHT_HAND_KEYS);
    this.say(t('a11y.oneHand.done'));
  }

  private say(text: string): void {
    this.status.set(text);
  }
}
