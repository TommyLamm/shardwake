// HUD 右下（武器面板上方）：三種備彈池（普通、特殊、重型）與晶幣（M2-03）。
// 目前武器使用的池子高亮；訓練場無限備彈時顯示 ∞。每個池子一條細的填滿條（transform: scaleX）。
import { t } from '@/i18n';
import { ClassSlot, TextSlot, h, scaleXSlot, type StyleSlot } from '@/ui/dom';
import type { HudFrame, HudWidget } from '@/ui/Hud';
import { AMMO_POOL_IDS, type AmmoPoolId, type AmmoPools } from '@/weapons/AmmoPools';

export interface AmmoWidgetOptions {
  pools: AmmoPools;
  /** 目前武器使用的池子（過熱武器、沒有武器時 null）。 */
  getActivePool: () => AmmoPoolId | null;
  getCredits: () => number;
}

interface PoolEls {
  value: TextSlot;
  fill: StyleSlot;
  active: ClassSlot;
}

export class AmmoWidget implements HudWidget {
  readonly id = 'ammoPools';
  readonly anchor = 'bottomRight' as const;
  readonly order = -1;
  readonly root: HTMLElement;
  private readonly els = new Map<AmmoPoolId, PoolEls>();
  private readonly credits: TextSlot;

  constructor(private readonly options: AmmoWidgetOptions) {
    const rows: HTMLElement[] = [];
    for (const id of AMMO_POOL_IDS) {
      const def = options.pools.config.pools[id];
      const value = h('span', { class: 'sw-pool-value sw-num' });
      const fill = h('i', { class: 'sw-bar-fill' });
      const row = h('div', { class: 'sw-pool', dataset: { pool: id } }, [
        h('span', { class: 'sw-pool-swatch', attrs: { style: `background:${def.color}` } }),
        h('span', { class: 'sw-pool-name', text: def.name }),
        value,
        h('div', { class: 'sw-bar-track sw-pool-track' }, [fill]),
      ]);
      rows.push(row);
      this.els.set(id, { value: new TextSlot(value), fill: scaleXSlot(fill), active: new ClassSlot(row, 'is-active') });
    }
    const creditsEl = h('span', { class: 'sw-credits-value sw-num' });
    rows.push(h('div', { class: 'sw-credits' }, [h('span', { class: 'sw-pool-name', text: t('hud.ammo.credits') }), creditsEl]));
    this.credits = new TextSlot(creditsEl);
    this.root = h('div', { class: 'sw-pools sw-hud-panel' }, rows);
  }

  update(_frame: Readonly<HudFrame>): void {
    const pools = this.options.pools;
    const infinite = pools.infinite;
    const active = this.options.getActivePool();
    for (const id of AMMO_POOL_IDS) {
      const e = this.els.get(id)!;
      e.value.set(infinite ? t('hud.infinite') : String(Math.floor(pools.amounts[id])));
      e.fill.set(infinite ? 1 : pools.fraction(id));
      e.active.set(id === active);
    }
    this.credits.set(String(this.options.getCredits()));
  }
}
