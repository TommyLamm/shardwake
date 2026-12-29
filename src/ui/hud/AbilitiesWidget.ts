// HUD 左下（生命條下方）：Dash、噴射、抓鉤各一個圖示，外圍一圈晶紋刻度依充能／燃料／冷卻的比例亮起（M7-20）；Dash 另有充能格。讀 player.abilities.state（M1-07）。
// 能力被關閉（調參面板「移動/能力開關」）時隱藏對應元件；燃料滿且一段時間沒用時淡出噴射。
import { t } from '@/i18n';
import type { AbilityState } from '@/player/Abilities';
import { ClassSlot, StyleSlot, TextSlot, VisibleSlot, h } from '@/ui/dom';
import type { HudFrame, HudWidget } from '@/ui/Hud';
import { GlyphRing, ringIcon } from '@/ui/icons';
import { HUD_CONFIG, type HudAbilityConfig } from '@/ui/HudConfig';
import type { HudLayout } from '@/ui/hudMath';
import { chargePips, cooldownProgress } from '@/ui/hudMath';

export interface AbilitiesWidgetOptions {
  getAbilities: () => Readonly<AbilityState> | null;
  /** 抓鉤按鍵的顯示名稱。 */
  getGrappleKey: () => string;
  config?: HudAbilityConfig;
}

interface Pip {
  root: HTMLElement;
  fill: StyleSlot;
  full: ClassSlot;
}

export class AbilitiesWidget implements HudWidget {
  readonly id = 'abilities';
  readonly anchor = 'bottomLeft' as const;
  readonly order = 1;
  readonly root: HTMLElement;
  private readonly cfg: HudAbilityConfig;
  private readonly dashBox: HTMLElement;
  private readonly dashVisible: VisibleSlot;
  private readonly pipsEl: HTMLElement;
  private pips: Pip[] = [];
  private readonly pipValues: number[] = [];
  private readonly jetVisible: VisibleSlot;
  private readonly dashRing = new GlyphRing();
  private readonly dashReady: ClassSlot;
  private readonly jetRing = new GlyphRing(16);
  private readonly jetActive: ClassSlot;
  private readonly jetFaded: ClassSlot;
  private readonly grappleVisible: VisibleSlot;
  private readonly grappleRing = new GlyphRing();
  private readonly grappleReady: ClassSlot;
  private readonly grappleActive: ClassSlot;
  private readonly grappleKey: TextSlot;
  private jetIdle = 0;

  constructor(private readonly options: AbilitiesWidgetOptions) {
    this.cfg = options.config ?? HUD_CONFIG.abilities;
    this.pipsEl = h('div', { class: 'sw-pips' });
    this.dashBox = h('div', { class: 'sw-ability sw-ability-dash' }, [ringIcon(this.dashRing, 'ui.dash'), h('span', { class: 'sw-ability-label', text: t('hud.dash') }), this.pipsEl]);
    this.dashVisible = new VisibleSlot(this.dashBox);
    this.dashReady = new ClassSlot(this.dashBox, 'is-ready');

    const jetBox = h('div', { class: 'sw-ability sw-ability-jet' }, [
      ringIcon(this.jetRing, 'ui.jet'),
      h('span', { class: 'sw-ability-label', text: t('hud.jet') }),
    ]);
    this.jetVisible = new VisibleSlot(jetBox);
    this.jetActive = new ClassSlot(jetBox, 'is-active');
    this.jetFaded = new ClassSlot(jetBox, 'is-faded');

    const keyEl = h('span', { class: 'sw-support-key' });
    const grappleBox = h('div', { class: 'sw-ability sw-ability-grapple' }, [
      ringIcon(this.grappleRing, 'ui.grapple'),
      keyEl,
      h('span', { class: 'sw-ability-label', text: t('hud.grapple') }),
    ]);
    this.grappleVisible = new VisibleSlot(grappleBox);
    this.grappleReady = new ClassSlot(grappleBox, 'is-ready');
    this.grappleActive = new ClassSlot(grappleBox, 'is-active');
    this.grappleKey = new TextSlot(keyEl);

    this.root = h('div', { class: 'sw-abilities sw-hud-panel' }, [this.dashBox, jetBox, grappleBox]);
  }

  layout(l: Readonly<HudLayout>): void {
    this.root.style.setProperty('--sw-gring-size', `${(this.cfg.ringRadius * 2 * l.scale).toFixed(1)}px`);
  }

  update(frame: Readonly<HudFrame>): void {
    const a = this.options.getAbilities();
    if (!a) return;
    // Dash
    this.dashVisible.set(a.dash.enabled);
    if (a.dash.enabled) {
      const values = chargePips(a.dash.charges, a.dash.maxCharges, a.dash.rechargeProgress, this.pipValues);
      if (this.pips.length !== values.length) this.buildPips(values.length);
      for (let i = 0; i < values.length; i++) {
        const p = this.pips[i]!;
        p.fill.set(values[i]!);
        p.full.set(values[i]! >= 1);
      }
      const full = a.dash.charges >= a.dash.maxCharges;
      this.dashRing.set(full ? 1 : a.dash.rechargeProgress);
      this.dashReady.set(a.dash.charges >= 1);
    }
    // 噴射
    const jet = a.jet;
    this.jetVisible.set(jet.enabled);
    if (jet.enabled) {
      this.jetRing.set(jet.fraction);
      this.jetActive.set(jet.active);
      const full = jet.fraction >= 0.999 && !jet.active;
      this.jetIdle = full ? this.jetIdle + frame.dt : 0;
      this.jetFaded.set(this.cfg.jetHideDelay > 0 && full && this.jetIdle >= this.cfg.jetHideDelay);
    }
    // 抓鉤
    const g = a.grapple;
    this.grappleVisible.set(g.enabled);
    if (g.enabled) {
      const active = g.phase !== 'idle';
      const progress = active ? 1 : cooldownProgress(g.cooldown, g.cooldownTotal);
      this.grappleRing.set(progress);
      this.grappleReady.set(g.ready);
      this.grappleActive.set(active);
      this.grappleKey.set(this.options.getGrappleKey());
    }
  }

  private buildPips(n: number): void {
    this.pips = [];
    this.pipsEl.replaceChildren();
    for (let i = 0; i < n; i++) {
      const fill = h('i', { class: 'sw-pip-fill' });
      const root = h('span', { class: 'sw-pip' }, [fill]);
      this.pipsEl.append(root);
      this.pips.push({ root, fill: new StyleSlot(fill, 'transform', (v) => `scaleY(${v.toFixed(3)})`, 0.002), full: new ClassSlot(root, 'is-full') });
    }
  }
}
