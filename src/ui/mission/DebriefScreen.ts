// 任務結算畫面（M4-05；選單根畫面 'debrief'，暫停原因 'debrief'）與放棄任務的確認子畫面（'abandon'）。
// 結算顯示：結果、時間、擊毀、爆頭率、重生、守門者、拾取的武器與模組、經驗與晶幣（失敗與放棄沒有完成獎勵）。
// 按鈕：返回錨點站、再挑戰一次（同一個種子與選擇）。Esc 不關閉（結算一定要選一個去處）。
import { t, type StringKey } from '@/i18n';
import type { RarityId } from '@/loot/tables/rarity';
import { TextSlot, h } from '@/ui/dom';
import type { Menu, MenuScreen } from '@/ui/menu/Menu';
import { rarityMark } from '@/ui/inventory/itemView';
import { button, screenHeader } from '@/ui/menu/parts';
import { difficultyTier } from '@/ai/difficulty';
import type { EndgameOutcome } from '@/endgame/setup';
import { describeModifier } from '@/ui/mission/modifierText';
import type { DebriefData } from '@/missions/flow/MissionFlow';

/** 結算時的等級資訊（M5-01）。 */
export interface DebriefProgress {
  level: number;
  /** 這場任務開始時的等級。 */
  from: number;
  xp: number;
  need: number;
  atMax: boolean;
  points: number;
  /** 這場實際得到的經驗。 */
  gained: number;
  /** 技能樹的按鍵。 */
  key: string;
}

export interface DebriefScreenOptions {
  /** 等級與經驗（省略時不顯示）。 */
  progress?(): DebriefProgress | null;
  data(): DebriefData | null;
  difficultyName(i: number): string;
  /** 解鎖、深潛與每週挑戰（M5-03；省略時不顯示）。 */
  endgame?(): EndgameOutcome | null;
  /** 深潛：繼續下一層。 */
  continueDelve?(): void;
  toHub(): void;
  retry(): void;
}

export function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

const RARITY_CLASS: Record<string, string> = { common: 'r-common', uncommon: 'r-uncommon', rare: 'r-rare', epic: 'r-epic', legendary: 'r-legendary', prototype: 'r-prototype' };

export class DebriefScreen implements MenuScreen {
  readonly id = 'debrief';
  private root!: HTMLElement;
  private title!: TextSlot;
  private sub!: TextSlot;
  private reason!: TextSlot;
  private stats!: HTMLElement;
  private loot!: HTMLElement;
  private reward!: HTMLElement;
  private endgame!: HTMLElement;
  private hubBtn!: HTMLButtonElement;
  private retryBtn!: HTMLButtonElement;
  private continueBtn!: HTMLButtonElement;
  private stamp = '';

  constructor(private readonly o: DebriefScreenOptions) {}

  build(_menu: Menu): HTMLElement {
    this.title = new TextSlot(h('h2', { class: 'sw-screen-title sw-debrief-title' }));
    this.sub = new TextSlot(h('p', { class: 'sw-hub-term-note sw-num' }));
    this.reason = new TextSlot(h('p', { class: 'sw-debrief-reason' }));
    this.stats = h('dl', { class: 'sw-debrief-stats sw-num' });
    this.loot = h('div', { class: 'sw-debrief-loot' });
    this.reward = h('div', { class: 'sw-debrief-reward sw-num' });
    this.endgame = h('div', { class: 'sw-debrief-endgame sw-num' });
    this.continueBtn = button('', () => this.o.continueDelve?.(), { variant: 'ghost', sound: 'none', class: 'sw-debrief-continue' });
    this.hubBtn = button(t('debrief.toHub'), () => this.o.toHub(), { variant: 'primary', sound: 'none', autofocus: true, class: 'sw-debrief-hub' });
    this.retryBtn = button(t('debrief.retry'), () => this.o.retry(), { variant: 'ghost', sound: 'none', class: 'sw-debrief-retry' });
    this.root = h('section', { class: 'sw-panel sw-hub-term sw-debrief' }, [
      h('header', { class: 'sw-debrief-head' }, [this.title.el as HTMLElement, this.sub.el as HTMLElement, this.reason.el as HTMLElement]),
      this.stats,
      this.loot,
      this.reward,
      this.endgame,
      h('div', { class: 'sw-term-actions' }, [this.hubBtn, this.continueBtn, this.retryBtn]),
      h('p', { class: 'sw-hub-term-note', text: t('debrief.saved') }),
    ]);
    return this.root;
  }

  onShow(): void {
    this.stamp = '';
    this.render();
  }

  update(): void {
    this.render();
  }

  private render(): void {
    const d = this.o.data();
    const stamp = d ? `${d.result}|${d.seedText}|${d.stats.time}|${d.reward.xp}` : 'none';
    if (stamp === this.stamp) return;
    this.stamp = stamp;
    if (!d) {
      this.title.set('');
      return;
    }
    this.root.dataset.result = d.result;
    this.renderEndgame();
    this.title.set(t(`debrief.title.${d.result}` as StringKey));
    this.sub.set(
      t('debrief.sub', {
        biome: t(`terminal.mission.biome.${d.selection.biome}` as StringKey),
        kind: t(`mission.kind.${d.selection.objective}` as StringKey),
        difficulty: this.o.difficultyName(d.selection.difficulty),
        seed: d.seedText,
      }),
    );
    this.reason.set(d.reason ? t(`debrief.reason.${d.reason}` as StringKey) : '');
    const s = d.stats;
    const row = (k: StringKey, v: string): HTMLElement[] => [h('dt', { text: t(k) }), h('dd', { text: v })];
    this.stats.replaceChildren(
      ...row('debrief.time', formatClock(s.time)),
      ...row('debrief.kills', String(s.kills)),
      ...row('debrief.headshots', `${Math.round(d.headshotRate * 100)}%`),
      ...row('debrief.respawns', String(s.respawnsUsed)),
      ...row(`mission.boss.${d.selection.biome}` as StringKey, s.bossDefeated ? t('debrief.bossDown', { time: formatClock(s.bossTime) }) : t('debrief.bossNot')),
    );
    const items = s.pickups.slice(0, 12).map((p) => h('li', { class: `sw-debrief-item ${p.rarity ? (RARITY_CLASS[p.rarity] ?? '') : ''}`.trim() }, [p.rarity ? rarityMark(p.rarity as RarityId) : null, p.name]));
    this.loot.replaceChildren(
      h('p', { class: 'sw-term-label', text: t('debrief.loot', { n: s.pickups.length, credits: s.credits }) }),
      items.length > 0 ? h('ul', { class: 'sw-debrief-items' }, items) : h('p', { class: 'sw-hub-term-note', text: t('debrief.lootNone') }),
    );
    if (d.result === 'success') {
      const r = d.reward;
      this.reward.replaceChildren(
        h('div', { class: 'sw-debrief-big' }, [h('span', { text: t('debrief.xp') }), h('strong', { class: 'sw-debrief-xp', text: `+${r.xp}` })]),
        h('div', { class: 'sw-debrief-big' }, [h('span', { text: t(this.o.endgame?.()?.delve ? 'debrief.banked' : 'debrief.credits') }), h('strong', { class: 'sw-debrief-credits', text: `+${r.credits}` })]),
        h('p', { class: 'sw-hub-term-note', text: t('debrief.mult', { objective: r.objectiveMult.toFixed(2), difficulty: r.difficultyMult.toFixed(2), modifier: r.modifierMult.toFixed(2), life: r.lifeFactor.toFixed(2) }) + (r.depthMult !== undefined && r.depthMult !== 1 ? t('debrief.multDepth', { v: r.depthMult.toFixed(2) }) : '') }),
      );
    } else this.reward.replaceChildren(h('p', { class: 'sw-debrief-none', text: t('debrief.noReward') }));
    const p = this.o.progress?.() ?? null;
    if (!p) return;
    if (d.result !== 'success' && p.gained > 0) this.reward.append(h('p', { class: 'sw-debrief-kept', text: t('debrief.keptXp', { xp: p.gained }) }));
    const parts = [p.atMax ? t('debrief.levelMax', { level: p.level }) : t('debrief.level', { level: p.level, xp: p.xp, need: p.need })];
    if (p.level > p.from) parts.unshift(t('debrief.levelUp', { from: p.from, level: p.level }));
    if (p.points > 0) parts.push(t('debrief.skillPoints', { n: p.points }));
    this.reward.append(h('p', { class: `sw-debrief-level${p.level > p.from ? ' is-up' : ''}`, text: parts.join('・') }));
  }

  /** 解鎖、每週挑戰與深潛（獎金池、下一層的條件、繼續或撤離）。 */
  private renderEndgame(): void {
    const e = this.o.endgame?.() ?? null;
    const lines: HTMLElement[] = [];
    const line = (text: string, cls = ''): void => void lines.push(h('p', { class: `sw-debrief-eg ${cls}`.trim(), text }));
    if (e?.unlocked != null) line(t('debrief.unlocked', { n: e.unlocked + 1, name: difficultyTier(e.unlocked)?.name ?? '' }), 'is-good');
    if (e?.weekly) line(t(e.weekly.best ? 'debrief.weeklyBest' : 'debrief.weekly', { time: formatClock(e.weekly.bestTime) }), 'is-good');
    const d = e?.delve ?? null;
    if (d) {
      line(t('debrief.delve.title', { layer: d.layer }), 'is-head');
      if (d.next) {
        if (d.best) line(t('debrief.delve.best', { n: d.deepest }), 'is-good');
        line(t('debrief.delve.bank', d.bank as unknown as Record<string, number>), 'is-bank');
        const n = d.next;
        const mods = n.selection.modifiers.map(describeModifier).join('、') || t('debrief.delve.none');
        line(t('debrief.delve.next', { biome: t(`terminal.mission.biome.${n.selection.biome}` as StringKey), objective: t(`mission.kind.${n.selection.objective}` as StringKey), health: n.health.toFixed(2), boss: t(`mission.boss.${n.selection.biome}` as StringKey), bossHealth: n.bossHealth.toFixed(2), damage: n.damage.toFixed(2), reward: n.reward.toFixed(2), modifiers: mods }));
        line(t('debrief.delve.risk'), 'is-warn');
      } else line(t('debrief.delve.lost', d.lost as unknown as Record<string, number>), 'is-warn');
    }
    this.endgame.replaceChildren(...lines);
    this.endgame.hidden = lines.length === 0;
    const choice = Boolean(d?.next);
    this.hubBtn.textContent = t(choice ? 'debrief.delve.extract' : 'debrief.toHub');
    this.continueBtn.hidden = !choice;
    this.continueBtn.textContent = t('debrief.delve.continue', { n: (d?.layer ?? 0) + 1 });
    this.retryBtn.hidden = choice;
    this.retryBtn.textContent = t(d ? 'debrief.delve.retry' : 'debrief.retry');
  }

  handleKey(e: KeyboardEvent): boolean {
    // Esc 不關閉結算（一定要選返回錨點站或再挑戰）；其他鍵交給按鈕焦點。
    return e.code === 'Escape' || e.key === 'Escape';
  }
}

export interface AbandonScreenOptions {
  label(): string;
  cancel(): void;
  confirm(): void;
}

/** 放棄任務的確認（暫停選單的子畫面）。 */
export class AbandonScreen implements MenuScreen {
  readonly id = 'abandon';
  private confirmBtn!: HTMLButtonElement;
  constructor(private readonly o: AbandonScreenOptions) {}

  onShow(): void {
    this.confirmBtn.textContent = this.o.label();
  }

  onHide(): void {
    this.o.cancel();
  }

  build(menu: Menu): HTMLElement {
    return h('section', { class: 'sw-panel sw-sub-screen sw-abandon' }, [
      screenHeader(t('abandon.title'), () => menu.back()),
      h('p', { class: 'sw-abandon-body', text: t('abandon.body') }),
      h('div', { class: 'sw-term-actions' }, [
        button(t('abandon.cancel'), () => menu.back(), { variant: 'primary', autofocus: true, sound: 'ui.back' }),
        (this.confirmBtn = button(t('abandon.confirm'), () => this.o.confirm(), { variant: 'danger', sound: 'none', class: 'sw-abandon-confirm' })),
      ]),
    ]);
  }
}
