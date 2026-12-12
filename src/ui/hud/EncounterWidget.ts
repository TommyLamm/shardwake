// HUD：遭遇戰（M3-03，上方）——名稱與難度、第幾波與剩餘敵人、導演的節奏（增壓／高峰／喘息）與戰鬥強度條。
// 只讀 EncounterSystem.hud（每個固定步更新），值改變時才寫 DOM。
import { t } from '@/i18n';
import { ClassSlot, TextSlot, VisibleSlot, h } from '@/ui/dom';
import type { HudWidget } from '@/ui/Hud';

export interface EncounterHudView {
  readonly active: boolean;
  readonly name: string;
  readonly difficulty: string;
  readonly wave: number;
  readonly waves: number;
  readonly remaining: number;
  readonly phase: 'idle' | 'build' | 'peak' | 'relax';
  readonly intensity: number;
}

export class EncounterWidget implements HudWidget {
  readonly id = 'encounter';
  readonly anchor = 'top' as const;
  readonly order = 1;
  readonly root: HTMLElement;
  private readonly visible: VisibleSlot;
  private readonly title: TextSlot;
  private readonly wave: TextSlot;
  private readonly phase: TextSlot;
  private readonly relax: ClassSlot;
  private readonly peak: ClassSlot;
  private readonly bar: HTMLElement;
  private lastBar = '';

  constructor(private readonly getState: () => Readonly<EncounterHudView> | null) {
    const titleEl = h('div', { class: 'sw-encounter-title' });
    const waveEl = h('div', { class: 'sw-encounter-wave sw-num' });
    const phaseEl = h('div', { class: 'sw-encounter-phase' });
    this.bar = h('div');
    this.root = h('div', { class: 'sw-encounter sw-hud-panel' }, [titleEl, waveEl, phaseEl, h('div', { class: 'sw-encounter-meter' }, [this.bar])]);
    this.visible = new VisibleSlot(this.root);
    this.title = new TextSlot(titleEl);
    this.wave = new TextSlot(waveEl);
    this.phase = new TextSlot(phaseEl);
    this.relax = new ClassSlot(phaseEl, 'is-relax');
    this.peak = new ClassSlot(phaseEl, 'is-peak');
    this.root.hidden = true;
  }

  update(): void {
    const s = this.getState();
    const on = Boolean(s && s.active);
    this.visible.set(on);
    if (!s || !on) return;
    this.title.set(t('encounter.hud.title', { name: s.name, difficulty: s.difficulty }));
    this.wave.set(s.wave > 0 ? t('encounter.hud.wave', { wave: s.wave, waves: s.waves, remaining: s.remaining }) : t('encounter.hud.waiting', { remaining: s.remaining }));
    const ph = s.phase === 'idle' ? 'build' : s.phase;
    this.phase.set(t(`encounter.phase.${ph}`));
    this.relax.set(ph === 'relax');
    this.peak.set(ph === 'peak');
    const b = `scaleX(${Math.max(0, Math.min(1, s.intensity)).toFixed(2)})`;
    if (b !== this.lastBar) {
      this.lastBar = b;
      this.bar.style.transform = b;
    }
  }
}
