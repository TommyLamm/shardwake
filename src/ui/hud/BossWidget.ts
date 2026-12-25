// HUD：Boss 血條（M3-04，上方；M5-04 沿用）——名稱與難度、戰鬥時間、分層血條（機體｜裝甲｜護盾，右端的護盾先被打掉，
// 層與層之間的刻度就是階段門檻）、階段名稱與狀態（開場、轉換無敵、晶核循環、狂暴），以及攻擊預警橫幅（招式名稱 + 閃避提示）。
// 只讀 BossHudView（每畫面），值改變時才寫 DOM。
import { t } from '@/i18n';
import { ClassSlot, TextSlot, VisibleSlot, h } from '@/ui/dom';
import type { HudWidget } from '@/ui/Hud';

export interface BossHudView {
  readonly active: boolean;
  readonly name: string;
  readonly latin: string;
  /** 登場名稱下方的一行（M7-15；空字串 = 不顯示登場名稱）。 */
  readonly tagline: string;
  /** 目前狀態經過的秒數。 */
  readonly stageTime: number;
  readonly difficulty: string;
  /** 階段索引（0 起算）與階段數。 */
  readonly phase: number;
  readonly phases: number;
  readonly phaseName: string;
  readonly stage: 'idle' | 'intro' | 'fight' | 'transition' | 'dying' | 'dead';
  readonly shield: number;
  readonly maxShield: number;
  readonly armor: number;
  readonly maxArmor: number;
  readonly hull: number;
  readonly maxHull: number;
  readonly enraged: boolean;
  /** 晶核循環（沒有時 null）與這個狀態的剩餘秒數。 */
  readonly core: 'closed' | 'opening' | 'open' | 'closing' | null;
  readonly coreRemaining: number;
  /** 弱點是發射器（第一、二階段）。 */
  readonly weakEmitters: boolean;
  readonly time: number;
  readonly warning: { readonly active: boolean; readonly name: string; readonly hint: string; readonly color: number };
}

/** 秒數 → m:ss.s。 */
export function formatBossTime(seconds: number): string {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`;
}

/** 登場名稱：登場第幾秒出現、停留幾秒。 */
export const BOSS_CARD = { at: 3.3, hold: 2.8 };

export class BossWidget implements HudWidget {
  readonly id = 'boss';
  readonly anchor = 'top' as const;
  readonly order = 0;
  readonly root: HTMLElement;
  private readonly visible: VisibleSlot;
  private readonly title: TextSlot;
  private readonly clock: TextSlot;
  private readonly phase: TextSlot;
  private readonly status: TextSlot;
  private readonly statusHot: ClassSlot;
  private readonly enraged: VisibleSlot;
  private readonly immune: ClassSlot;
  private readonly warnVisible: VisibleSlot;
  private readonly warnName: TextSlot;
  private readonly warnHint: TextSlot;
  private readonly warnEl: HTMLElement;
  private readonly segs: { el: HTMLElement; fill: HTMLElement; lastW: string; lastF: string }[] = [];
  private lastWarnColor = -1;
  private readonly card: VisibleSlot;
  private readonly cardName: TextSlot;
  private readonly cardLine: TextSlot;
  private cardLeft = 0;
  private lastStage: BossHudView['stage'] = 'idle';
  private lastTime = 0;

  constructor(private readonly getState: () => Readonly<BossHudView> | null) {
    const titleEl = h('div', { class: 'sw-boss-title' });
    const clockEl = h('div', { class: 'sw-boss-time sw-num' });
    const bar = h('div', { class: 'sw-boss-bar' });
    // 左到右：機體、裝甲、護盾（外層在右端，先被打掉）。
    for (const layer of ['hull', 'armor', 'shield'] as const) {
      const fill = h('div', { class: 'sw-boss-fill' });
      const el = h('div', { class: `sw-boss-seg is-${layer}` }, [fill]);
      bar.append(el);
      this.segs.push({ el, fill, lastW: '', lastF: '' });
    }
    const phaseEl = h('div', { class: 'sw-boss-phase' });
    const statusEl = h('div', { class: 'sw-boss-status' });
    const enragedEl = h('div', { class: 'sw-boss-enraged' }, [t('boss.hud.enraged')]);
    const warnName = h('div', { class: 'sw-boss-warn-name' });
    const warnHint = h('div', { class: 'sw-boss-warn-hint' });
    this.warnEl = h('div', { class: 'sw-boss-warn' }, [warnName, warnHint]);
    const cardName = h('div', { class: 'sw-boss-card-name' });
    const cardLine = h('div', { class: 'sw-boss-card-line' });
    const cardEl = h('div', { class: 'sw-boss-card' }, [cardName, cardLine]);
    this.root = h('div', { class: 'sw-boss sw-hud-panel' }, [
      h('div', { class: 'sw-boss-head' }, [titleEl, enragedEl, clockEl]),
      bar,
      h('div', { class: 'sw-boss-foot' }, [phaseEl, statusEl]),
      this.warnEl,
      cardEl,
    ]);
    this.card = new VisibleSlot(cardEl);
    this.cardName = new TextSlot(cardName);
    this.cardLine = new TextSlot(cardLine);
    cardEl.hidden = true;
    this.visible = new VisibleSlot(this.root);
    this.title = new TextSlot(titleEl);
    this.clock = new TextSlot(clockEl);
    this.phase = new TextSlot(phaseEl);
    this.status = new TextSlot(statusEl);
    this.statusHot = new ClassSlot(statusEl, 'is-hot');
    this.enraged = new VisibleSlot(enragedEl);
    this.immune = new ClassSlot(bar, 'is-immune');
    this.warnVisible = new VisibleSlot(this.warnEl);
    this.warnName = new TextSlot(warnName);
    this.warnHint = new TextSlot(warnHint);
    this.root.hidden = true;
    enragedEl.hidden = true;
    this.warnEl.hidden = true;
  }

  update(): void {
    const s = this.getState();
    const on = Boolean(s && s.active);
    this.visible.set(on);
    if (!s || !on) return;
    this.title.set(t('boss.hud.title', { name: s.name, latin: s.latin, difficulty: s.difficulty }));
    this.clock.set(formatBossTime(s.time));
    this.phase.set(t('boss.hud.phase', { phase: Math.min(s.phases, s.phase + 1), phases: s.phases, name: s.phaseName }));
    let status = '';
    let hot = false;
    if (s.stage === 'intro') status = t('boss.hud.intro');
    else if (s.stage === 'transition') status = t('boss.hud.transition');
    else if (s.stage === 'dying') status = t('boss.hud.dying');
    else if (s.core === 'closed') status = t('boss.hud.coreClosed', { time: Math.ceil(Math.max(0, s.coreRemaining)) });
    else if (s.core === 'opening') {
      status = t('boss.hud.coreOpening');
      hot = true;
    } else if (s.core === 'open') {
      status = t('boss.hud.coreOpen');
      hot = true;
    } else if (s.core === 'closing') status = t('boss.hud.coreClosing');
    else if (s.weakEmitters) status = t('boss.hud.weakEmitters');
    this.status.set(status);
    this.statusHot.set(hot);
    this.enraged.set(s.enraged);
    this.immune.set(s.stage === 'intro' || s.stage === 'transition');
    // 登場名稱：落定後出現，停留幾秒（跨進戰鬥狀態）。
    if (s.stage === 'intro' && s.stageTime >= BOSS_CARD.at && this.cardLeft <= 0 && this.lastStage !== 'fight' && s.tagline !== '') {
      this.cardLeft = BOSS_CARD.hold;
      this.cardName.set(s.name);
      this.cardLine.set(s.tagline);
    } else if (this.cardLeft > 0) this.cardLeft -= Math.max(0, s.time - this.lastTime);
    this.lastTime = s.time;
    this.lastStage = s.stage;
    this.card.set(this.cardLeft > 0);
    const total = Math.max(1e-6, s.maxShield + s.maxArmor + s.maxHull);
    const layers = [
      [s.hull, s.maxHull],
      [s.armor, s.maxArmor],
      [s.shield, s.maxShield],
    ] as const;
    layers.forEach(([v, max], i) => {
      const seg = this.segs[i]!;
      const w = `${((max / total) * 100).toFixed(2)}%`;
      if (w !== seg.lastW) {
        seg.lastW = w;
        seg.el.style.width = w;
        seg.el.hidden = max <= 0;
      }
      const f = `scaleX(${max > 0 ? Math.max(0, Math.min(1, v / max)).toFixed(3) : '0'})`;
      if (f !== seg.lastF) {
        seg.lastF = f;
        seg.fill.style.transform = f;
      }
    });
    const w = s.warning;
    this.warnVisible.set(w.active);
    if (w.active) {
      this.warnName.set(w.name);
      this.warnHint.set(w.hint);
      if (w.color !== this.lastWarnColor) {
        this.lastWarnColor = w.color;
        this.warnEl.style.setProperty('--c', `#${w.color.toString(16).padStart(6, '0')}`);
      }
    }
  }
}
