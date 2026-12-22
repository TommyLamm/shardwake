// 任務結算畫面（M4-05；選單根畫面 'debrief'，暫停原因 'debrief'）與放棄任務的確認子畫面（'abandon'）。
// 結算顯示：結果、時間、擊毀、爆頭率、重生、守門者、拾取的武器與模組、經驗與晶幣（失敗與放棄沒有完成獎勵）。
// 按鈕：返回錨點站、再挑戰一次（同一個種子與選擇）。Esc 不關閉（結算一定要選一個去處）。
import { t, type StringKey } from '@/i18n';
import type { RarityId } from '@/loot/tables/rarity';
import { TextSlot, h } from '@/ui/dom';
import type { Menu, MenuScreen } from '@/ui/menu/Menu';
import { rarityMark } from '@/ui/inventory/itemView';
import { button, screenHeader } from '@/ui/menu/parts';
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
  private stamp = '';

  constructor(private readonly o: DebriefScreenOptions) {}

  build(_menu: Menu): HTMLElement {
    this.title = new TextSlot(h('h2', { class: 'sw-screen-title sw-debrief-title' }));
    this.sub = new TextSlot(h('p', { class: 'sw-hub-term-note sw-num' }));
    this.reason = new TextSlot(h('p', { class: 'sw-debrief-reason' }));
    this.stats = h('dl', { class: 'sw-debrief-stats sw-num' });
    this.loot = h('div', { class: 'sw-debrief-loot' });
    this.reward = h('div', { class: 'sw-debrief-reward sw-num' });
    this.root = h('section', { class: 'sw-panel sw-hub-term sw-debrief' }, [
      h('header', { class: 'sw-debrief-head' }, [this.title.el as HTMLElement, this.sub.el as HTMLElement, this.reason.el as HTMLElement]),
      this.stats,
      this.loot,
      this.reward,
      h('div', { class: 'sw-term-actions' }, [
        button(t('debrief.toHub'), () => this.o.toHub(), { variant: 'primary', sound: 'none', autofocus: true, class: 'sw-debrief-hub' }),
        button(t('debrief.retry'), () => this.o.retry(), { variant: 'ghost', sound: 'none', class: 'sw-debrief-retry' }),
      ]),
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
        h('div', { class: 'sw-debrief-big' }, [h('span', { text: t('debrief.credits') }), h('strong', { class: 'sw-debrief-credits', text: `+${r.credits}` })]),
        h('p', { class: 'sw-hub-term-note', text: t('debrief.mult', { objective: r.objectiveMult.toFixed(2), difficulty: r.difficultyMult.toFixed(2), modifier: r.modifierMult.toFixed(2), life: r.lifeFactor.toFixed(2) }) }),
      );
    } else this.reward.replaceChildren(h('p', { class: 'sw-debrief-none', text: t('debrief.noReward') }));
    const p = this.o.progress?.() ?? null;
    if (!p) return;
    if (d.result !== 'success' && p.gained > 0) this.reward.append(h('p', { class: 'sw-debrief-kept', text: t('debrief.keptXp', { xp: p.gained }) }));
    const parts = [p.atMax ? t('debrief.levelMax', { level: p.level }) : t('debrief.level', { level: p.level, xp: p.xp, need: p.need })];
    if (p.level > p.from) parts.unshift(t('debrief.levelUp', { from: p.from, level: p.level }));
    if (p.points > 0) parts.push(t('debrief.skillPoints', { n: p.points, key: p.key }));
    this.reward.append(h('p', { class: `sw-debrief-level${p.level > p.from ? ' is-up' : ''}`, text: parts.join('・') }));
  }

  handleKey(e: KeyboardEvent): boolean {
    // Esc 不關閉結算（一定要選返回錨點站或再挑戰）；其他鍵交給按鈕焦點。
    return e.code === 'Escape' || e.key === 'Escape';
  }
}

export interface AbandonScreenOptions {
  confirm(): void;
}

/** 放棄任務的確認（暫停選單的子畫面）。 */
export class AbandonScreen implements MenuScreen {
  readonly id = 'abandon';
  constructor(private readonly o: AbandonScreenOptions) {}

  build(menu: Menu): HTMLElement {
    return h('section', { class: 'sw-panel sw-sub-screen sw-abandon' }, [
      screenHeader(t('abandon.title'), () => menu.back()),
      h('p', { class: 'sw-abandon-body', text: t('abandon.body') }),
      h('div', { class: 'sw-term-actions' }, [
        button(t('abandon.cancel'), () => menu.back(), { variant: 'primary', autofocus: true, sound: 'ui.back' }),
        button(t('abandon.confirm'), () => this.o.confirm(), { variant: 'danger', sound: 'none', class: 'sw-abandon-confirm' }),
      ]),
    ]);
  }
}
