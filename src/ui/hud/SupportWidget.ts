// HUD：手雷與超載（M5-02），左下角能力列的下一行。
// - 手雷：類型圖示、按鍵、數量格（含下一枚的充能進度）與類型名稱；瞄準中顯示「放開投擲・取消鍵」。
// - 超載：核心圖示、按鍵、充能量表；充滿時顯示「可用」並加粗框線，生效中量表改為剩餘時間並顯示秒數。
// 狀態以文字、形狀與填充表示，不只靠顏色。SupportFrame 是生效中的畫面邊框（靜態、不閃爍）與上方的大字提示。
import { t } from '@/i18n';
import type { GrenadeSystem } from '@/grenades/GrenadeSystem';
import type { OverdriveSystem } from '@/overdrive/OverdriveSystem';
import { ClassSlot, StyleSlot, TextSlot, VisibleSlot, h, scaleXSlot } from '@/ui/dom';
import type { HudFrame, HudWidget } from '@/ui/Hud';
import { chargePips } from '@/ui/hudMath';

export interface SupportWidgetOptions {
  grenades: GrenadeSystem;
  overdrive: OverdriveSystem;
  isActive: () => boolean;
  getKey: (action: 'grenade' | 'overdrive' | 'ads') => string;
}

interface Pip {
  fill: StyleSlot;
  full: ClassSlot;
}

const shortName = (name: string): string => name.replace(/手雷$|核心$/, '');

export class SupportWidget implements HudWidget {
  readonly id = 'support';
  readonly anchor = 'bottomLeft' as const;
  readonly order = 2;
  readonly root: HTMLElement;
  private readonly visible: VisibleSlot;
  private readonly gIcon: TextSlot;
  private readonly gKey: TextSlot;
  private readonly gName: TextSlot;
  private readonly gEmpty: ClassSlot;
  private readonly gDenied: ClassSlot;
  private readonly gAiming: ClassSlot;
  private readonly pipsEl: HTMLElement;
  private pips: Pip[] = [];
  private readonly values: number[] = [];
  private readonly oIcon: TextSlot;
  private readonly oKey: TextSlot;
  private readonly oText: TextSlot;
  private readonly oFill: StyleSlot;
  private readonly oReady: ClassSlot;
  private readonly oActive: ClassSlot;

  constructor(private readonly options: SupportWidgetOptions) {
    const gIcon = h('span', { class: 'sw-support-icon' });
    const gKey = h('span', { class: 'sw-support-key' });
    const gName = h('span', { class: 'sw-ability-label' });
    this.pipsEl = h('div', { class: 'sw-pips' });
    const grenade = h('div', { class: 'sw-ability sw-support-grenade' }, [gKey, gIcon, this.pipsEl, gName]);
    const oIcon = h('span', { class: 'sw-support-icon' });
    const oKey = h('span', { class: 'sw-support-key' });
    const oText = h('span', { class: 'sw-ability-label sw-support-state' });
    const fill = h('i', { class: 'sw-bar-fill' });
    const overdrive = h('div', { class: 'sw-ability sw-support-overdrive' }, [oKey, oIcon, h('div', { class: 'sw-bar-track sw-support-track' }, [fill]), oText]);
    this.root = h('div', { class: 'sw-abilities sw-support sw-hud-panel' }, [grenade, overdrive]);
    this.visible = new VisibleSlot(this.root);
    this.gIcon = new TextSlot(gIcon);
    this.gKey = new TextSlot(gKey);
    this.gName = new TextSlot(gName);
    this.gEmpty = new ClassSlot(grenade, 'is-empty');
    this.gDenied = new ClassSlot(grenade, 'is-denied');
    this.gAiming = new ClassSlot(grenade, 'is-aiming');
    this.oIcon = new TextSlot(oIcon);
    this.oKey = new TextSlot(oKey);
    this.oText = new TextSlot(oText);
    this.oFill = scaleXSlot(fill);
    this.oReady = new ClassSlot(overdrive, 'is-ready');
    this.oActive = new ClassSlot(overdrive, 'is-active');
  }

  update(_frame: Readonly<HudFrame>): void {
    const on = this.options.isActive();
    this.visible.set(on);
    if (!on) return;
    const g = this.options.grenades;
    const type = g.type;
    const max = g.maxCharges;
    const values = chargePips(g.charges, max, g.progress, this.values);
    if (this.pips.length !== values.length) this.buildPips(values.length);
    for (let i = 0; i < values.length; i++) {
      this.pips[i]!.fill.set(values[i]!);
      this.pips[i]!.full.set(values[i]! >= 1);
    }
    this.gIcon.set(type.icon);
    this.gKey.set(this.options.getKey('grenade'));
    this.gName.set(g.aiming ? t('hud.grenade.aim', { key: this.options.getKey('ads') }) : shortName(type.name));
    this.gEmpty.set(g.charges < 1);
    this.gDenied.set(g.time - g.deniedAt < 0.35);
    this.gAiming.set(g.aiming);
    const o = this.options.overdrive;
    const shown = o.active ? o.current : o.type;
    this.oIcon.set(shown.icon);
    this.oKey.set(this.options.getKey('overdrive'));
    this.oFill.set(o.active ? o.remaining / Math.max(1e-3, o.duration) : o.charge);
    this.oText.set(o.active ? `${o.remaining.toFixed(1)}s` : o.ready ? t('hud.overdrive.ready') : `${Math.floor(o.charge * 100)}%`);
    this.oReady.set(o.ready);
    this.oActive.set(o.active);
  }

  private buildPips(n: number): void {
    this.pips = [];
    this.pipsEl.replaceChildren();
    for (let i = 0; i < n; i++) {
      const fill = h('i', { class: 'sw-pip-fill' });
      const root = h('span', { class: 'sw-pip' }, [fill]);
      this.pipsEl.append(root);
      this.pips.push({ fill: new StyleSlot(fill, 'transform', (v) => `scaleY(${v.toFixed(3)})`, 0.002), full: new ClassSlot(root, 'is-full') });
    }
  }
}

const LABEL = { slow: 'hud.overdrive.slow', rate: 'hud.overdrive.rate', strike: 'hud.overdrive.strike' } as const;

/** 超載生效中的提示：畫面邊框（每種核心的線條樣式不同）與準星上方的名稱、剩餘時間。 */
export class OverdriveBanner implements HudWidget {
  readonly id = 'overdriveBanner';
  readonly anchor = 'center' as const;
  readonly order = 5;
  readonly root: HTMLElement;
  private readonly visible: VisibleSlot;
  private readonly frameVisible: VisibleSlot;
  private readonly text: TextSlot;
  private readonly frameEl: HTMLElement;
  private shown = '';

  constructor(
    container: HTMLElement,
    private readonly overdrive: OverdriveSystem,
  ) {
    this.root = h('div', { class: 'sw-overdrive-banner sw-hud-panel' });
    this.frameEl = h('div', { class: 'sw-overdrive-frame' });
    container.append(this.frameEl);
    this.visible = new VisibleSlot(this.root);
    this.frameVisible = new VisibleSlot(this.frameEl);
    this.text = new TextSlot(this.root);
    this.visible.set(false);
    this.frameVisible.set(false);
  }

  update(_frame: Readonly<HudFrame>): void {
    const o = this.overdrive;
    this.visible.set(o.active);
    this.frameVisible.set(o.active);
    if (!o.active) return;
    const c = o.current;
    if (this.shown !== c.id) {
      this.shown = c.id;
      this.frameEl.dataset.kind = c.kind;
    }
    this.text.set(`${c.icon} ${t(LABEL[c.kind])} ${o.remaining.toFixed(1)}`);
  }

  dispose(): void {
    this.frameEl.remove();
  }
}
