// 設定頁「手把」（M5-07）：連線狀態、靈敏度與曲線、瞄準輔助、震動、配置（預設配置 + 逐項改按鍵）。
import { ACCESSIBILITY_KEYS } from '@/core/accessibilitySettings';
import type { SettingsStore } from '@/core/Settings';
import { t } from '@/i18n';
import type { Action } from '@/input/Actions';
import type { GamepadReader, PadRumble } from '@/input/Gamepad';
import type { GamepadBindings } from '@/input/GamepadBindings';
import { PAD_ACTIONS, PAD_CONTINUOUS, PAD_LAYOUTS, type PadBinding, type PadGlyphs } from '@/input/GamepadConfig';
import type { PadCapture, PadNavigator } from '@/ui/a11y/PadNavigator';
import { sectionTitle, settingRow, type SettingRow } from '@/ui/a11y/settingRow';
import { ClassSlot, TextSlot, h } from '@/ui/dom';
import { button } from '@/ui/menu/parts';
import { actionName } from '@/ui/menu/rebind';
import type { StringKey } from '@/i18n/zh-TW';

export interface GamepadPageOptions {
  settings: SettingsStore;
  bindings: GamepadBindings;
  reader: GamepadReader;
  rumble: PadRumble;
  navigator: PadNavigator;
  glyphs: () => PadGlyphs;
}

interface Row {
  action: Action;
  text: TextSlot;
  capturing: ClassSlot;
  empty: ClassSlot;
  gesture: TextSlot;
}

export class GamepadPage {
  readonly id = 'gamepad';
  readonly root: HTMLElement;
  private readonly settingRows: SettingRow[] = [];
  private readonly rows: Row[] = [];
  private readonly layouts: { id: string; b: HTMLButtonElement; on: ClassSlot }[] = [];
  private readonly status = new TextSlot(h('p', { class: 'sw-pad-status', attrs: { role: 'status' } }));
  private readonly feedback = new TextSlot(h('p', { class: 'sw-a11y-status', attrs: { role: 'status' } }));
  private readonly sticks = new TextSlot(h('p', { class: 'sw-set-hint' }));
  private capturing: Action | null = null;

  constructor(private readonly o: GamepadPageOptions) {
    const add = (key: Parameters<typeof settingRow>[1], format?: Parameters<typeof settingRow>[2]): HTMLElement => {
      const r = settingRow(o.settings, key, format);
      this.settingRows.push(r);
      return r.el;
    };
    const layoutRow = h('div', { class: 'sw-choice sw-pad-layouts', attrs: { role: 'radiogroup' } });
    for (const l of PAD_LAYOUTS) {
      const b = button(t(`pad.layout.${l.id}` as StringKey), () => {
        o.bindings.setLayout(l.id);
        this.feedback.set(t('pad.layoutDone', { name: t(`pad.layout.${l.id}` as StringKey) }));
      }, { class: 'sw-choice-btn' });
      b.dataset.key = `layout:${l.id}`;
      layoutRow.append(b);
      this.layouts.push({ id: l.id, b, on: new ClassSlot(b, 'is-on') });
    }
    this.root = h('div', { class: 'sw-settings-page sw-pad-page', dataset: { page: this.id }, attrs: { role: 'tabpanel' } }, [
      this.status.el as HTMLElement,
      this.feedback.el as HTMLElement,
      sectionTitle(t('pad.section.layout')),
      layoutRow,
      this.sticks.el as HTMLElement,
      sectionTitle(t('pad.section.feel')),
      add('padSensitivityX', 'multiplier'),
      add('padSensitivityY', 'multiplier'),
      add('padCurve', 'decimal2'),
      add('padDeadzoneLeft', 'percent'),
      add('padDeadzoneRight', 'percent'),
      add('padInvertY'),
      sectionTitle(t('pad.section.assist')),
      add('aimAssist'),
      add('aimAssistStrength', 'percent'),
      sectionTitle(t('pad.section.device')),
      add('padRumble', 'percent'),
      h('div', { class: 'sw-a11y-actions' }, [
        button(t('pad.testRumble'), () => this.testRumble()),
        button(t('pad.reset'), () => {
          o.settings.reset(ACCESSIBILITY_KEYS.filter((k) => k.startsWith('pad') || k.startsWith('aim')));
          o.bindings.setLayout(PAD_LAYOUTS[0]!.id);
          this.feedback.set(t('pad.resetDone'));
        }, { variant: 'ghost' }),
      ]),
      add('padGlyphs'),
      sectionTitle(t('pad.section.buttons')),
      h('p', { class: 'sw-set-hint', text: t('pad.buttonsHint') }),
      h('div', { class: 'sw-binds' }, PAD_ACTIONS.map((a) => this.bindRow(a))),
    ]);
    o.settings.onChange(() => this.refresh());
    o.bindings.onChange(() => this.refresh());
    this.refresh();
  }

  onShow(): void {
    this.feedback.set('');
    this.refresh();
  }

  update(): void {
    const { reader } = this.o;
    const s = reader.status;
    if (s !== 'connected') this.status.set(t(`pad.status.${s}`));
    else {
      const name = reader.snapshot.id.replace(/\s*\(.*$/, '') || t('pad.unnamed');
      this.status.set(t(reader.snapshot.standard ? 'pad.status.connected' : 'pad.status.nonStandard', { name, n: reader.count }));
    }
    if (this.capturing && s !== 'connected') this.o.navigator.cancelCapture();
  }

  private bindRow(action: Action): HTMLElement {
    const slot = button('', () => this.capture(action), { class: 'sw-bind-slot sw-num', sound: 'none' });
    slot.dataset.key = `bind:${action}`;
    const gesture = button('', () => this.cycleGesture(action), { class: 'sw-bind-slot sw-num' });
    gesture.dataset.key = `gesture:${action}`;
    const clear = button(t('pad.clear'), () => void this.o.bindings.set(action, null), { variant: 'ghost', class: 'sw-pad-clear' });
    clear.dataset.key = `clear:${action}`;
    this.rows.push({ action, text: new TextSlot(slot), capturing: new ClassSlot(slot, 'is-capturing'), empty: new ClassSlot(slot, 'is-empty'), gesture: new TextSlot(gesture) });
    return h('div', { class: 'sw-bind-row sw-pad-row', dataset: { action } }, [h('span', { class: 'sw-bind-label', text: actionName(action) }), slot, gesture, clear]);
  }

  private capture(action: Action): void {
    if (this.o.reader.status !== 'connected') {
      this.feedback.set(t('pad.needPad'));
      return;
    }
    // 先結束上一次等待（會清掉 capturing），再開始這一次。
    this.o.navigator.capture((c) => this.captured(action, c));
    this.capturing = action;
    this.feedback.set(t('pad.capturing', { action: actionName(action) }));
    this.refresh();
  }

  private captured(action: Action, c: PadCapture | null): void {
    this.capturing = null;
    if (c) {
      const g = c.mod === undefined ? this.o.bindings.get(action)?.gesture : undefined;
      this.apply(action, { ...c, ...(g ? { gesture: g } : {}) });
    } else this.feedback.set('');
    this.refresh();
  }

  private cycleGesture(action: Action): void {
    const b = this.o.bindings.get(action);
    if (!b || b.mod !== undefined) return;
    const order = PAD_CONTINUOUS.has(action) ? (['press', 'hold'] as const) : (['press', 'tap', 'hold'] as const);
    const i = (order as readonly string[]).indexOf(b.gesture ?? 'press');
    this.apply(action, { button: b.button, gesture: order[(i + 1) % order.length]! });
  }

  private apply(action: Action, b: PadBinding): void {
    const replaced = this.o.bindings.set(action, b);
    const key = this.o.bindings.labelFor(action, this.o.glyphs()) ?? '—';
    this.feedback.set(
      replaced.length > 0
        ? t('pad.replaced', { action: actionName(action), key, others: replaced.map((a) => actionName(a)).join('、') })
        : t('pad.bound', { action: actionName(action), key }),
    );
  }

  private testRumble(): void {
    this.feedback.set(!this.o.rumble.supported ? t('pad.noRumble') : this.o.rumble.play('test') ? '' : t('pad.rumbleOff'));
  }

  private refresh(): void {
    for (const r of this.settingRows) r.refresh();
    const { bindings } = this.o;
    const glyphs = this.o.glyphs();
    for (const l of this.layouts) l.on.set(l.id === bindings.layout.id);
    this.sticks.set(t(`pad.sticks.${bindings.layout.sticks}`));
    for (const r of this.rows) {
      const b = bindings.get(r.action);
      const cap = this.capturing === r.action;
      r.capturing.set(cap);
      r.empty.set(!b && !cap);
      r.text.set(cap ? t('controls.capturing') : (bindings.labelFor(r.action, glyphs) ?? t('controls.unbound')));
      r.gesture.set(b ? (b.mod !== undefined ? t('pad.gesture.combo') : t(`pad.gesture.${b.gesture ?? 'press'}`)) : '—');
    }
  }
}
