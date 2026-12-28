// 任務終端畫面（M4-02；選單根畫面 'terminal'）：錨點站中央全息桌的終端。
// M4-05：任務選擇：生態區、難度階級、任務類型、修飾詞、種子（新種子／輸入）、預估獎勵、出發；保留「前往訓練室」。
// 選擇與種子存在任務紀錄（missions 存檔欄位），下次打開沿用。
import { t, type StringKey } from '@/i18n';
import type { Bindings } from '@/input/Bindings';
import { TextSlot, h } from '@/ui/dom';
import { closeButton } from '@/ui/hub/gearView';
import { modifierText, describeModifier } from '@/ui/mission/modifierText';
import { formatClock } from '@/ui/mission/DebriefScreen';
import type { Menu, MenuScreen } from '@/ui/menu/Menu';
import { button } from '@/ui/menu/parts';
import { MODIFIER_IDS, OBJECTIVE_KINDS, type MissionFlowConfig, type MissionSelection, type ModifierId } from '@/missions/flow/config';
import type { RewardBreakdown } from '@/missions/flow/rewards';
import { formatSeed, parseSeed } from '@/missions/generator/seed';
import { BIOME_IDS } from '@/world/rooms/biomes';

export interface TerminalRecord {
  completed: number;
  failed: number;
  abandoned: number;
  xp: number;
}

/** 終局區塊需要的資料與動作（endgame/setup.ts）。 */
export interface TerminalEndgame {
  /** 已解鎖的難度數。 */
  unlocked(): number;
  delveOpen(): boolean;
  /** 深潛開放需要的難度數。 */
  delveTiers(): number;
  delveRecord(): { deepest: number; deepestTier: number; dives: number; extracted: number };
  /** 以這個種子與難度下潛時的第 1 層。 */
  delveFirst(seed: number, difficulty: number): MissionSelection;
  departDelve(seed: number, difficulty: number): void;
  /** 排行榜的說明（M5-05；內容由 platform/setup.ts 更新）。 */
  rankNote?: HTMLElement;
  weekly(): { week: number; seed: number; selection: MissionSelection };
  weeklyRecord(): { week: number; bestTime: number; clears: number } | null;
  departWeekly(): void;
}

export interface TerminalScreenOptions {
  bindings: Bindings;
  /** 任務返回次數（顯示用）。 */
  missionReturns(): number;
  /** 難度階級的名稱。 */
  difficulties(): readonly string[];
  config(): MissionFlowConfig;
  selection(): MissionSelection;
  setSelection(sel: MissionSelection): void;
  seed(): number;
  nextSeed(): number;
  setSeed(seed: number): void;
  estimate(sel: MissionSelection): RewardBreakdown;
  /** 難度解鎖、深潛與每週挑戰（M5-03）。 */
  endgame: TerminalEndgame;
  record(): TerminalRecord;
  /** 出發（關閉畫面並開始切換關卡；在點擊事件中呼叫）。 */
  depart(seed: number, sel: MissionSelection): void;
  /** 前往訓練室。 */
  toTraining(): void;
  close(): void;
  toPause(): void;
}

function chip(label: string, onClick: () => void, extraClass = ''): HTMLButtonElement {
  return button(label, onClick, { variant: 'ghost', class: `sw-term-chip ${extraClass}`.trim() });
}

export class TerminalScreen implements MenuScreen {
  readonly id = 'terminal';
  private root: HTMLElement | null = null;
  private returns!: TextSlot;
  private record!: TextSlot;
  private closeBtn!: HTMLButtonElement;
  private shownStamp = 0;
  private sel!: MissionSelection;
  private diffRow!: HTMLElement;
  private readonly biomeBtns = new Map<string, HTMLButtonElement>();
  private readonly kindBtns = new Map<string, HTMLButtonElement>();
  private readonly modBtns = new Map<ModifierId, HTMLButtonElement>();
  private diffBtns: HTMLButtonElement[] = [];
  private kindDesc!: TextSlot;
  private modHint!: TextSlot;
  private flow!: TextSlot;
  private seedInput!: HTMLInputElement;
  private seedNote!: TextSlot;
  private rewardValue!: TextSlot;
  private rewardMult!: TextSlot;
  private departBtn!: HTMLButtonElement;
  private unlockNote!: TextSlot;
  private delveNote!: TextSlot;
  private delveBtn!: HTMLButtonElement;
  private delveRec = '';
  private weeklyNote!: TextSlot;
  private weeklyBtn!: HTMLButtonElement;

  constructor(private readonly o: TerminalScreenOptions) {}

  build(_menu: Menu): HTMLElement {
    this.returns = new TextSlot(h('p', { class: 'sw-hub-term-note sw-num' }));
    this.record = new TextSlot(h('p', { class: 'sw-hub-term-note sw-num' }));
    this.closeBtn = closeButton(t('terminal.close', { key: this.o.bindings.menuLabelFor('interact') || t('menu.clickClose') }), () => this.o.close());
    this.diffRow = h('div', { class: 'sw-term-row' });
    const kindRow = h('div', { class: 'sw-term-row' });
    for (const k of OBJECTIVE_KINDS) {
      const b = chip(t(`mission.kind.${k}` as StringKey), () => this.patch({ objective: k }));
      b.dataset.kind = k;
      this.kindBtns.set(k, b);
      kindRow.append(b);
    }
    const modRow = h('div', { class: 'sw-term-row' });
    this.modHint = new TextSlot(h('p', { class: 'sw-hub-term-note' }));
    for (const m of MODIFIER_IDS) {
      const b = chip('', () => this.toggleMod(m), 'sw-term-mod');
      b.dataset.mod = m;
      this.modBtns.set(m, b);
      modRow.append(b);
    }
    this.kindDesc = new TextSlot(h('p', { class: 'sw-hub-term-note' }));
    this.flow = new TextSlot(h('p', { class: 'sw-hub-term-note' }));
    this.seedInput = h('input', { class: 'sw-term-seed sw-num', attrs: { type: 'text', maxlength: '9', spellcheck: 'false', autocomplete: 'off', 'aria-label': t('terminal.mission.seed') } });
    this.seedInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.applySeed();
      }
      e.stopPropagation();
    });
    this.seedNote = new TextSlot(h('span', { class: 'sw-hub-term-note sw-term-seed-note' }));
    this.rewardValue = new TextSlot(h('p', { class: 'sw-term-reward sw-num' }));
    this.rewardMult = new TextSlot(h('p', { class: 'sw-hub-term-note sw-num' }));
    this.departBtn = button(t('terminal.mission.depart'), () => this.depart(), { variant: 'primary', sound: 'none', class: 'sw-hub-term-go', autofocus: true });
    this.departBtn.dataset.action = 'depart';
    this.unlockNote = new TextSlot(h('p', { class: 'sw-hub-term-note sw-num' }));
    this.delveNote = new TextSlot(h('p', { class: 'sw-hub-term-note sw-num sw-term-delve-note' }));
    this.delveBtn = button('', () => this.departDelve(), { variant: 'ghost', sound: 'none', class: 'sw-term-delve' });
    this.weeklyNote = new TextSlot(h('p', { class: 'sw-hub-term-note sw-num sw-term-weekly-note' }));
    this.weeklyBtn = button(t('terminal.weekly.depart'), () => this.o.endgame.departWeekly(), { variant: 'ghost', sound: 'none', class: 'sw-term-weekly' });
    const biomeRow = h('div', { class: 'sw-term-row' });
    for (const id of BIOME_IDS) {
      const b = chip(t(`terminal.mission.biome.${id}` as StringKey), () => this.patch({ biome: id }));
      b.dataset.biome = id;
      this.biomeBtns.set(id, b);
      biomeRow.append(b);
    }
    const field = (label: StringKey, ...content: (HTMLElement | null)[]): HTMLElement =>
      h('div', { class: 'sw-term-field' }, [h('span', { class: 'sw-term-label', text: t(label) }), ...content]);
    this.root = h('section', { class: 'sw-panel sw-hub-term sw-term-mission' }, [
      h('header', { class: 'sw-inv-head' }, [h('h2', { class: 'sw-screen-title', text: t('terminal.mission.title') }), this.closeBtn]),
      h('div', { class: 'sw-hub-term-body' }, [
        field('terminal.mission.biome', biomeRow, h('span', { class: 'sw-hub-term-note', text: t('terminal.mission.biomeNote') })),
        field('terminal.mission.difficulty', this.diffRow, this.unlockNote.el as HTMLElement),
        field('terminal.mission.objective', kindRow, this.kindDesc.el as HTMLElement),
        field('terminal.mission.modifiers', modRow, this.modHint.el as HTMLElement),
        field(
          'terminal.mission.seed',
          h('div', { class: 'sw-term-row' }, [
            this.seedInput,
            button(t('terminal.mission.seedApply'), () => this.applySeed(), { variant: 'ghost', class: 'sw-term-chip' }),
            button(t('terminal.mission.seedNew'), () => this.rerollSeed(), { variant: 'ghost', class: 'sw-term-chip', title: t('terminal.mission.seedNew') }),
            this.seedNote.el as HTMLElement,
          ]),
        ),
        field('terminal.mission.reward', this.rewardValue.el as HTMLElement, this.rewardMult.el as HTMLElement),
        this.flow.el as HTMLElement,
        h('div', { class: 'sw-term-actions' }, [this.departBtn, button(t('terminal.mission.toTraining'), () => this.o.toTraining(), { variant: 'ghost', sound: 'none', class: 'sw-term-training' })]),
        field('terminal.delve', h('p', { class: 'sw-hub-term-note', text: t('terminal.delve.desc') }), this.delveNote.el as HTMLElement, this.o.endgame.rankNote ?? null, h('div', { class: 'sw-term-row' }, [this.delveBtn])),
        field('terminal.weekly', this.weeklyNote.el as HTMLElement, h('div', { class: 'sw-term-row' }, [this.weeklyBtn])),
        this.record.el as HTMLElement,
        this.returns.el as HTMLElement,
      ]),
    ]);
    return this.root;
  }

  onShow(): void {
    this.shownStamp = typeof performance !== 'undefined' ? performance.now() : 0;
    this.closeBtn.textContent = t('terminal.close', { key: this.o.bindings.menuLabelFor('interact') || t('menu.clickClose') });
    this.returns.set(t('terminal.mission.returns', { n: this.o.missionReturns() }));
    const r = this.o.record();
    this.record.set(t('terminal.mission.record', { completed: r.completed, failed: r.failed, abandoned: r.abandoned, xp: r.xp }));
    // 難度階級（調參面板可能改了名稱）。
    const names = this.o.difficulties();
    const unlocked = this.o.endgame.unlocked();
    this.diffBtns = names.map((n, i) => {
      const b = chip(`${i + 1} ${n}`, () => this.patch({ difficulty: i }));
      b.dataset.difficulty = String(i);
      if (i >= unlocked) {
        b.disabled = true;
        b.classList.add('is-locked');
        b.title = t('terminal.mission.locked', { n: i });
      }
      return b;
    });
    this.unlockNote.set(t('terminal.mission.unlockNote', { unlocked, total: names.length }));
    this.diffRow.replaceChildren(...this.diffBtns);
    this.sel = { ...this.o.selection(), modifiers: [...this.o.selection().modifiers] };
    // 存檔裡的選擇可能還沒解鎖（例如刪除存檔、換裝置）：退回最高的已解鎖難度。
    if (this.sel.difficulty >= unlocked) this.sel.difficulty = unlocked - 1;
    this.showEndgame(names.length);
    this.seedInput.value = formatSeed(this.o.seed());
    this.seedNote.set('');
    this.refresh();
  }

  update(): void {
    for (const b of this.modBtns.values()) {
      if (b.classList.contains('sw-pad-focus') || b === document.activeElement || b.matches(':hover')) {
        this.modHint.set(b.title);
        return;
      }
    }
    this.modHint.set('');
  }

  private patch(patch: Partial<MissionSelection>): void {
    this.sel = { ...this.sel, ...patch, modifiers: [...(patch.modifiers ?? this.sel.modifiers)] };
    this.o.setSelection(this.sel);
    this.refresh();
  }

  private toggleMod(m: ModifierId): void {
    const has = this.sel.modifiers.includes(m);
    this.patch({ modifiers: has ? this.sel.modifiers.filter((x) => x !== m) : [...this.sel.modifiers, m] });
  }

  private applySeed(): boolean {
    const s = parseSeed(this.seedInput.value);
    if (s === null) {
      this.seedNote.set(t('terminal.mission.seedInvalid'));
      return false;
    }
    this.o.setSeed(s);
    this.seedInput.value = formatSeed(s);
    this.seedNote.set('');
    this.refresh();
    return true;
  }

  private rerollSeed(): void {
    this.seedInput.value = formatSeed(this.o.nextSeed());
    this.seedNote.set('');
    this.refresh();
  }

  private depart(): void {
    // 輸入框改過但沒按「使用」：出發時套用（格式錯就不出發）。
    if (this.seedInput.value.trim() !== formatSeed(this.o.seed()) && !this.applySeed()) return;
    this.o.depart(this.o.seed(), { ...this.sel, modifiers: [...this.sel.modifiers] });
  }

  /** 深潛與每週挑戰的說明（打開畫面時更新）。 */
  private showEndgame(total: number): void {
    const e = this.o.endgame;
    const need = e.delveTiers();
    const r = e.delveRecord();
    const rec = r.deepest > 0 ? t('terminal.delve.record', { deepest: r.deepest, tier: r.deepestTier + 1, dives: r.dives, extracted: r.extracted }) : t('terminal.delve.recordNone');
    this.delveRec = e.delveOpen() ? rec : t('terminal.delve.locked', { n: Math.min(need, total), prev: Math.max(1, need - 1) });
    this.delveBtn.disabled = !e.delveOpen();
    const w = e.weekly();
    const best = e.weeklyRecord();
    const open = w.selection.difficulty < e.unlocked();
    const info = t('terminal.weekly.info', {
      biome: t(`terminal.mission.biome.${w.selection.biome}` as StringKey),
      n: w.selection.difficulty + 1,
      objective: t(`mission.kind.${w.selection.objective}` as StringKey),
      modifiers: w.selection.modifiers.map(describeModifier).join('、'),
      seed: formatSeed(w.seed),
    });
    const state = !open
      ? t('terminal.weekly.locked', { n: w.selection.difficulty + 1 })
      : best && best.week === w.week && best.clears > 0
        ? t('terminal.weekly.best', { time: formatClock(best.bestTime), n: best.clears })
        : t('terminal.weekly.none');
    this.weeklyNote.set(`${info}\n${state}`);
    this.weeklyBtn.disabled = !open;
  }

  /** 深潛說明的第二行：目前種子的第 1 層（開放後才顯示）。 */
  private showDelveFirst(): void {
    const e = this.o.endgame;
    if (!e.delveOpen()) return this.delveNote.set(this.delveRec);
    const s = e.delveFirst(this.o.seed(), this.sel.difficulty);
    this.delveNote.set(`${this.delveRec}\n${t('terminal.delve.first', { biome: t(`terminal.mission.biome.${s.biome}` as StringKey), objective: t(`mission.kind.${s.objective}` as StringKey) })}`);
  }

  private departDelve(): void {
    if (this.seedInput.value.trim() !== formatSeed(this.o.seed()) && !this.applySeed()) return;
    this.o.endgame.departDelve(this.o.seed(), this.sel.difficulty);
  }

  private refresh(): void {
    const cfg = this.o.config();
    const s = this.sel;
    this.diffBtns.forEach((b, i) => {
      b.classList.toggle('is-active', i === s.difficulty);
      b.setAttribute('aria-pressed', String(i === s.difficulty));
    });
    for (const [id, b] of this.biomeBtns) {
      b.classList.toggle('is-active', id === s.biome);
      b.setAttribute('aria-pressed', String(id === s.biome));
    }
    this.delveBtn.textContent = t('terminal.delve.depart', { n: s.difficulty + 1 });
    this.showDelveFirst();
    for (const [k, b] of this.kindBtns) {
      b.classList.toggle('is-active', k === s.objective);
      b.setAttribute('aria-pressed', String(k === s.objective));
    }
    const mc = cfg.modifiers;
    for (const [m, b] of this.modBtns) {
      const on = s.modifiers.includes(m);
      b.textContent = `${t(`mission.mod.${m}` as StringKey)} ${t('mission.modBonus', { pct: Math.round(mc[m].rewardBonus * 100) })}`;
      b.title = modifierText(m, mc);
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    }
    const boss = t(`mission.boss.${s.biome}` as StringKey);
    this.kindDesc.set(t(`mission.kindDesc.${s.objective}` as StringKey, { boss }));
    this.flow.set(t('terminal.mission.flow', { objective: t(`mission.kind.${s.objective}` as StringKey), respawns: Math.round(cfg.respawns), boss }));
    const est = this.o.estimate(s);
    this.rewardValue.set(t('terminal.mission.rewardValue', { xp: est.xp, credits: est.credits }));
    this.rewardMult.set(t('terminal.mission.rewardMult', { objective: est.objectiveMult.toFixed(2), difficulty: est.difficultyMult.toFixed(2), modifier: est.modifierMult.toFixed(2) }));
  }

  handleKey(e: KeyboardEvent): boolean {
    if (e.target instanceof HTMLInputElement) return false;
    const actions = this.o.bindings.actionsFor(e.code);
    if (e.timeStamp > 0 && e.timeStamp <= this.shownStamp) return actions.includes('interact');
    if (actions.includes('interact') || actions.includes('inventory')) {
      if (!e.repeat) this.o.close();
      return true;
    }
    if (e.code === 'Escape' || e.key === 'Escape' || actions.includes('pause')) {
      if (!e.repeat) this.o.toPause();
      return true;
    }
    return false;
  }

  backdropAction(): void {
    this.o.close();
  }
}
