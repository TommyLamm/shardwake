// HUD 左下（M5-01）：等級、經驗條與可用技能點（護盾與生命條上方）。升級時閃一下。值改變時才寫 DOM。
import { t } from '@/i18n';
import type { ProgressionView } from '@/progression/Progression';
import { TextSlot, VisibleSlot, h, scaleXSlot, type StyleSlot } from '@/ui/dom';
import type { HudWidget } from '@/ui/Hud';

export class LevelWidget implements HudWidget {
  readonly id = 'level';
  readonly anchor = 'bottomLeft' as const;
  readonly order = -1;
  readonly root: HTMLElement;
  private readonly level: TextSlot;
  private readonly fill: StyleSlot;
  private readonly points: TextSlot;
  private readonly pointsVisible: VisibleSlot;

  constructor(
    private readonly view: ProgressionView,
    /** 技能樹的按鍵名稱。 */
    private readonly key: () => string,
  ) {
    const levelEl = h('span', { class: 'sw-level-num sw-num' });
    const fillEl = h('i');
    const pointsEl = h('span', { class: 'sw-level-points' });
    this.root = h('div', { class: 'sw-level sw-hud-panel' }, [levelEl, h('div', { class: 'sw-level-track' }, [fillEl]), pointsEl]);
    this.level = new TextSlot(levelEl);
    this.fill = scaleXSlot(fillEl);
    this.points = new TextSlot(pointsEl);
    this.pointsVisible = new VisibleSlot(pointsEl);
    this.root.addEventListener('animationend', () => this.root.classList.remove('is-up'));
  }

  /** 升級演出：整列閃一下。 */
  celebrate(): void {
    this.root.classList.remove('is-up');
    // 重新觸發動畫（同一畫面內連續升級）。
    void this.root.offsetWidth;
    this.root.classList.add('is-up');
  }

  update(): void {
    const v = this.view;
    this.level.set(v.atMax ? `${t('level.hud', { level: v.level })}・${t('level.max')}` : t('level.hud', { level: v.level }));
    this.fill.set(v.fraction);
    const free = v.pointsFree;
    this.pointsVisible.set(free > 0);
    if (free > 0) this.points.set(t('level.points', { n: free, key: this.key() }));
  }
}
