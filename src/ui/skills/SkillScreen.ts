// 技能樹畫面（M5-01；選單根畫面 'skills'，暫停原因 'skills'）：N 或背包的「技能樹」開啟，開啟時與背包一樣暫停。
//
// - 樹狀圖：三條樹並排在同一張畫布上；滾輪以游標為中心縮放、拖曳移動（Pointer Events，跨來源 iframe 內可用）、
//   右下按鈕縮放與「全部顯示」。縮放 1 = 整張圖剛好放進檢視區，檢視區尺寸改變時（視窗、iframe、介面縮放）自動重新計算。
// - 操作：點節點選取、雙擊或詳細欄的按鈕習得；方向鍵在節點間移動、Enter／Space 習得、+／−／0 縮放；
//   再按技能樹鍵（或背包鍵）關閉並繼續，Esc 回到暫停選單（與背包相同）。
// - 詳細欄：說明、每個數值的目前與下一級（玩家數值的最終值，含裝備）、事件效果的目前與下一級、前置條件、習得按鈕。
// - 重置：兩次點擊確認；晶幣不足時說明需要多少、不執行。
import { icon } from '@/ui/icons';
import { hasKey, t, tDynamic, type StringKey } from '@/i18n';
import type { Bindings } from '@/input/Bindings';
import type { BuyBlock, Progression } from '@/progression/Progression';
import { previewSkill, type SkillStatRow } from '@/progression/SkillSystem';
import { spentIn } from '@/progression/Progression';
import { SKILL_TREE_IDS, nodePerkParams, skillNode, treeTotal, type SkillNodeDef, type SkillTreeId } from '@/progression/skills';
import type { PlayerStats } from '@/stats/PlayerStats';
import { TextSlot, h, svg } from '@/ui/dom';
import { closeButton, walletView } from '@/ui/hub/gearView';
import type { Menu, MenuScreen } from '@/ui/menu/Menu';
import { button } from '@/ui/menu/parts';

export interface SkillScreenOptions {
  progression: Progression;
  stats: PlayerStats;
  bindings: Bindings;
  credits(): number;
  /** 習得；回傳是否成功（成功時呼叫端已套用效果）。 */
  buy(id: string): boolean;
  /** 重置（扣晶幣、退回點數、套用）；回傳退回的點數，晶幣不足或沒有配點時為 null。 */
  respec(): number | null;
  close(): void;
  toPause(): void;
  now?: () => number;
}

/** 畫布座標（未縮放的 px）。bottom：最下面一列與縮放按鈕之間的空間（M5-02 起科技樹有第 6 列）。 */
export const SKILL_LAYOUT = { cellW: 124, cellH: 112, nodeW: 118, nodeH: 68, treeGap: 40, top: 58, pad: 14, bottom: 78 };
const COLS = 3;
export const ZOOM_MIN = 0.7;
export const ZOOM_MAX = 2.6;
const DRAG_THRESHOLD = 5;
const CONFIRM_MS = 4000;

const treeWidth = (): number => COLS * SKILL_LAYOUT.cellW;

/** 節點左上角的畫布座標。 */
export function nodePosition(n: Readonly<SkillNodeDef>): { x: number; y: number } {
  const L = SKILL_LAYOUT;
  const tree = SKILL_TREE_IDS.indexOf(n.tree);
  return {
    x: L.pad + tree * (treeWidth() + L.treeGap) + n.pos[0] * L.cellW + (L.cellW - L.nodeW) / 2,
    y: L.top + n.pos[1] * L.cellH,
  };
}

export function worldSize(nodes: readonly SkillNodeDef[]): { w: number; h: number } {
  const L = SKILL_LAYOUT;
  const rows = nodes.reduce((m, n) => Math.max(m, n.pos[1] + 1), 1);
  return { w: L.pad * 2 + SKILL_TREE_IDS.length * treeWidth() + (SKILL_TREE_IDS.length - 1) * L.treeGap, h: L.top + (rows - 1) * L.cellH + L.nodeH + L.bottom };
}

/** 方向鍵的下一個節點：該方向上最近的（主軸距離 + 2 × 橫向偏移）；沒有時回傳原節點。 */
export function neighbourOf(nodes: readonly SkillNodeDef[], id: string, dx: number, dy: number): string {
  const cur = nodes.find((n) => n.id === id);
  if (!cur) return nodes[0]?.id ?? id;
  const a = nodePosition(cur);
  let best = id;
  let score = Infinity;
  for (const n of nodes) {
    if (n === cur) continue;
    const b = nodePosition(n);
    const along = (b.x - a.x) * dx + (b.y - a.y) * dy;
    if (along <= 1) continue;
    const s = along + 2 * Math.abs((b.x - a.x) * dy + (b.y - a.y) * dx);
    if (s < score) {
      score = s;
      best = n.id;
    }
  }
  return best;
}

/** 檢視（縮放與位移）：縮放以某一點為中心、內容不會完全拖出檢視區。純計算，可無頭測試。 */
export class SkillView {
  zoom = 1;
  x = 0;
  y = 0;
  private vw = 0;
  private vh = 0;

  constructor(
    private readonly w: number,
    private readonly hgt: number,
  ) {}

  /** 整張圖放進檢視區的比例。 */
  get fit(): number {
    return this.vw > 0 && this.vh > 0 ? Math.min(this.vw / this.w, this.vh / this.hgt) : 1;
  }

  get scale(): number {
    return this.fit * this.zoom;
  }

  /** 檢視區尺寸改變：維持縮放與畫面中心。 */
  resize(vw: number, vh: number): boolean {
    if (!(vw > 0) || !(vh > 0) || (vw === this.vw && vh === this.vh)) return false;
    const first = this.vw === 0;
    const s0 = this.scale;
    const cx = (this.vw / 2 - this.x) / s0;
    const cy = (this.vh / 2 - this.y) / s0;
    this.vw = vw;
    this.vh = vh;
    if (first) this.reset();
    else {
      this.x = vw / 2 - cx * this.scale;
      this.y = vh / 2 - cy * this.scale;
      this.clamp();
    }
    return true;
  }

  reset(): void {
    this.zoom = 1;
    this.x = (this.vw - this.w * this.scale) / 2;
    this.y = (this.vh - this.hgt * this.scale) / 2;
  }

  pan(dx: number, dy: number): void {
    this.x += dx;
    this.y += dy;
    this.clamp();
  }

  /** 以檢視區的 (px, py) 為中心縮放。 */
  zoomAt(factor: number, px = this.vw / 2, py = this.vh / 2): void {
    const s0 = this.scale;
    this.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, this.zoom * factor));
    const k = this.scale / s0;
    this.x = px - (px - this.x) * k;
    this.y = py - (py - this.y) * k;
    this.clamp();
  }

  /** 讓畫布上的矩形進入檢視區（鍵盤移動選取時）。 */
  reveal(x: number, y: number, w: number, hh: number, margin = 24): void {
    const s = this.scale;
    const l = this.x + x * s;
    const r = l + w * s;
    const tp = this.y + y * s;
    const b = tp + hh * s;
    if (l < margin) this.x += margin - l;
    else if (r > this.vw - margin) this.x -= r - (this.vw - margin);
    if (tp < margin) this.y += margin - tp;
    else if (b > this.vh - margin) this.y -= b - (this.vh - margin);
    this.clamp();
  }

  /** 檢視區中心一定在內容範圍內。 */
  private clamp(): void {
    const cw = this.w * this.scale;
    const ch = this.hgt * this.scale;
    this.x = Math.max(this.vw / 2 - cw, Math.min(this.vw / 2, this.x));
    this.y = Math.max(this.vh / 2 - ch, Math.min(this.vh / 2, this.y));
  }
}

/** 數值顯示：倍率加 ×，最多兩位小數。 */
export function formatSkillStat(v: number, unit: string): string {
  const n = Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
  if (unit === '×') return `×${n}`;
  return unit === '' ? n : `${n} ${unit}`;
}

const nodeName = (id: string): string => tDynamic(`skill.${id}.name`);

interface NodeView {
  def: SkillNodeDef;
  el: HTMLButtonElement;
  rank: TextSlot;
  state: string;
}

interface LineView {
  el: SVGElement;
  from: string;
  to: string;
  on: boolean;
}

/** 前置條件：打勾或打叉的圖示加文字。 */
const reqItem = (met: boolean, text: string): HTMLElement => h('li', { class: met ? 'is-met' : 'is-unmet' }, [icon(met ? 'ui.check' : 'ui.cross', met ? '已達成' : '未達成'), ` ${text}`]);

export class SkillScreen implements MenuScreen {
  readonly id = 'skills';
  readonly view: SkillView;
  private readonly nodes: readonly SkillNodeDef[];
  private readonly now: () => number;
  private root: HTMLElement | null = null;
  private viewport!: HTMLElement;
  private world!: HTMLElement;
  private level!: TextSlot;
  private points!: TextSlot;
  private credits!: TextSlot;
  private closeBtn!: HTMLButtonElement;
  /** 說明欄的內容（隨選取重建）；習得按鈕固定不重建：點擊時若把按鈕移出 DOM，選單會當成點到面板外而關閉畫面。 */
  private detail!: HTMLElement;
  private buyBtn!: HTMLButtonElement;
  private respecBtn!: HTMLButtonElement;
  private flash!: TextSlot;
  private readonly treeCounts = new Map<SkillTreeId, TextSlot>();
  private readonly views = new Map<string, NodeView>();
  private readonly lines: LineView[] = [];
  private observer: ResizeObserver | null = null;
  private selected: string;
  private shownStamp = 0;
  private stamp = '';
  private detailStamp = '';
  private confirmUntil = 0;
  private flashUntil = 0;
  private drag: { id: number; x: number; y: number; moved: boolean } | null = null;
  private suppressClick = false;
  private menu: Menu | null = null;

  constructor(private readonly o: SkillScreenOptions) {
    this.nodes = o.progression.nodes;
    this.now = o.now ?? (() => performance.now());
    this.selected = this.nodes[0]?.id ?? '';
    const size = worldSize(this.nodes);
    this.view = new SkillView(size.w, size.h);
  }

  get selection(): string {
    return this.selected;
  }

  build(menu: Menu): HTMLElement {
    this.menu = menu;
    this.level = new TextSlot(h('span', { class: 'sw-skills-level sw-num' }));
    this.points = new TextSlot(h('strong', { class: 'sw-skills-points sw-num' }));
    const wallet = walletView();
    this.credits = wallet.credits;
    this.closeBtn = closeButton('', () => this.o.close());
    const head = h('header', { class: 'sw-inv-head' }, [
      h('h2', { class: 'sw-screen-title', text: t('skills.title') }),
      this.level.el as HTMLElement,
      h('span', { class: 'sw-skills-free' }, [t('skills.points'), ' ', this.points.el as HTMLElement]),
      wallet.root,
      this.closeBtn,
    ]);

    const size = worldSize(this.nodes);
    this.world = h('div', { class: 'sw-skills-world' });
    this.world.style.width = `${size.w}px`;
    this.world.style.height = `${size.h}px`;
    this.buildWorld(size);
    const zoom = h('div', { class: 'sw-skills-zoom' }, [
      button('−', () => this.zoomBy(1 / 1.25), { variant: 'ghost', title: t('skills.zoomOut') }),
      button(t('skills.zoomReset'), () => this.resetView(), { variant: 'ghost', class: 'sw-skills-fit' }),
      button('+', () => this.zoomBy(1.25), { variant: 'ghost', title: t('skills.zoomIn') }),
    ]);
    this.viewport = h('div', { class: 'sw-skills-view' }, [this.world, zoom]);
    this.bindPointer();
    this.detail = h('div', { class: 'sw-skills-d-body' });
    this.buyBtn = button('', () => this.buy(this.selected), { variant: 'primary', sound: 'none', class: 'sw-skills-buy' });
    this.respecBtn = button('', () => this.respec(), { variant: 'danger', sound: 'none', class: 'sw-skills-respec' });
    const flashEl = h('span', { class: 'sw-inv-flash', attrs: { role: 'status' } });
    this.flash = new TextSlot(flashEl);
    this.root = h('section', { class: 'sw-panel sw-inv sw-skills' }, [
      head,
      h('div', { class: 'sw-skills-body' }, [this.viewport, h('aside', { class: 'sw-skills-detail' }, [this.detail, this.buyBtn])]),
      h('footer', { class: 'sw-inv-foot' }, [h('span', { class: 'sw-inv-hint', text: t('skills.hint') }), flashEl, this.respecBtn]),
    ]);
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => this.measure());
      this.observer.observe(this.viewport);
    }
    return this.root;
  }

  private buildWorld(size: { w: number; h: number }): void {
    const L = SKILL_LAYOUT;
    const canvas = svg('svg', { class: 'sw-skills-lines', width: String(size.w), height: String(size.h), viewBox: `0 0 ${size.w} ${size.h}`, 'aria-hidden': 'true' });
    this.world.append(canvas as unknown as Node);
    SKILL_TREE_IDS.forEach((tree, i) => {
      const count = new TextSlot(h('span', { class: 'sw-skills-treecount sw-num' }));
      this.treeCounts.set(tree, count);
      const el = h('div', { class: 'sw-skills-tree', dataset: { tree } }, [h('span', { class: 'sw-skills-treename', text: t(`skills.tree.${tree}` as StringKey) }), count.el as HTMLElement]);
      el.style.left = `${L.pad + i * (treeWidth() + L.treeGap)}px`;
      el.style.width = `${treeWidth()}px`;
      this.world.append(el);
    });
    for (const n of this.nodes) {
      const p = nodePosition(n);
      for (const r of n.requires) {
        const from = this.nodes.find((x) => x.id === r);
        if (!from) continue;
        const q = nodePosition(from);
        const x1 = q.x + L.nodeW / 2;
        const y1 = q.y + L.nodeH;
        const x2 = p.x + L.nodeW / 2;
        const my = (y1 + p.y) / 2;
        const el = svg('path', { d: `M${x1} ${y1}V${my}H${x2}V${p.y}`, class: 'sw-skills-line' });
        el.dataset.tree = n.tree;
        canvas.append(el);
        this.lines.push({ el, from: r, to: n.id, on: false });
      }
      const rank = new TextSlot(h('span', { class: 'sw-skill-rank sw-num' }));
      const el = h('button', {
        class: `sw-skill${n.capstone ? ' is-capstone' : ''}`,
        attrs: { type: 'button' },
        dataset: { skill: n.id, tree: n.tree },
      }, [h('span', { class: 'sw-skill-name', text: nodeName(n.id) }), rank.el as HTMLElement]);
      el.style.left = `${p.x}px`;
      el.style.top = `${p.y}px`;
      el.style.width = `${L.nodeW}px`;
      el.style.height = `${L.nodeH}px`;
      el.addEventListener('click', () => this.select(n.id));
      el.addEventListener('dblclick', () => this.buy(n.id));
      // M5-07：手把焦點移到節點時選取並捲進畫面（節點在可拖曳的畫布上，不能用一般捲動）。
      el.addEventListener('sw-pad-focus', (e) => {
        e.preventDefault();
        this.select(n.id, true);
      });
      this.world.append(el);
      this.views.set(n.id, { def: n, el, rank, state: '' });
    }
  }

  // ── 拖曳與縮放 ─────────────────────────────────────────

  private bindPointer(): void {
    const v = this.viewport;
    v.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.button !== 1) return;
      this.suppressClick = false;
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    });
    v.addEventListener('pointermove', (e) => {
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      // 在 iframe 外放開按鍵時收不到 pointerup：沒有按鍵就結束拖曳。
      if (e.buttons === 0) return this.endDrag(e.pointerId);
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.moved) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
        d.moved = true;
        v.classList.add('is-dragging');
        // 超過門檻才擷取指標，單純點擊仍送到節點。
        try {
          v.setPointerCapture(e.pointerId);
        } catch {
          // 指標已經失效：照常以 pointermove 拖曳。
        }
      }
      d.x = e.clientX;
      d.y = e.clientY;
      this.view.pan(dx, dy);
      this.applyView();
    });
    const end = (e: PointerEvent): void => this.endDrag(e.pointerId);
    v.addEventListener('pointerup', end);
    v.addEventListener('pointercancel', end);
    v.addEventListener('click', (e) => {
      if (!this.suppressClick) return;
      this.suppressClick = false;
      e.stopPropagation();
      e.preventDefault();
    }, { capture: true });
    v.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = v.getBoundingClientRect();
      const step = e.deltaMode === 0 ? e.deltaY / 100 : Math.sign(e.deltaY);
      this.view.zoomAt(Math.pow(1.15, -Math.max(-3, Math.min(3, step))), e.clientX - r.left, e.clientY - r.top);
      this.applyView();
    }, { passive: false });
  }

  private endDrag(id: number): void {
    const d = this.drag;
    if (!d || d.id !== id) return;
    this.drag = null;
    this.suppressClick = d.moved;
    this.viewport.classList.remove('is-dragging');
  }

  private zoomBy(f: number): void {
    this.view.zoomAt(f);
    this.applyView();
  }

  private resetView(): void {
    this.view.reset();
    this.applyView();
  }

  private measure(): void {
    if (!this.root || this.root.hidden) return;
    if (this.view.resize(this.viewport.clientWidth, this.viewport.clientHeight)) this.applyView();
  }

  private applyView(): void {
    const v = this.view;
    this.world.style.transform = `translate(${v.x.toFixed(1)}px, ${v.y.toFixed(1)}px) scale(${v.scale.toFixed(4)})`;
  }

  // ── 顯示 ───────────────────────────────────────────────

  onShow(): void {
    this.shownStamp = this.now();
    this.confirmUntil = 0;
    this.flashUntil = 0;
    this.closeBtn.textContent = t('skills.close', { key: this.o.bindings.menuLabelFor('skills') || t('menu.clickClose') });
    this.stamp = '';
    this.detailStamp = '';
    this.measure();
    this.render();
    for (const v of this.views.values()) delete v.el.dataset.autofocus;
    const cur = this.views.get(this.selected);
    if (cur) cur.el.dataset.autofocus = '';
  }

  onHide(): void {
    this.drag = null;
    this.suppressClick = false;
    this.viewport.classList.remove('is-dragging');
  }

  update(): void {
    const now = this.now();
    if (this.confirmUntil > 0 && now >= this.confirmUntil) {
      this.confirmUntil = 0;
      this.stamp = '';
    }
    if (this.flashUntil > 0 && now >= this.flashUntil) {
      this.flashUntil = 0;
      this.flash.set('');
    }
    this.render();
  }

  private render(): void {
    const p = this.o.progression;
    const stamp = `${p.version}|${this.o.stats.revision}|${this.o.credits()}|${this.confirmUntil}|${this.selected}`;
    if (stamp === this.stamp) return;
    this.stamp = stamp;
    this.level.set(p.atMax ? t('skills.levelMax', { level: p.level }) : t('skills.level', { level: p.level, xp: p.xp, need: p.need }));
    this.points.set(String(p.pointsFree));
    this.credits.set(String(this.o.credits()));
    for (const tree of SKILL_TREE_IDS) this.treeCounts.get(tree)!.set(t('skills.treePoints', { n: spentIn(p.ranks, tree, this.nodes), total: treeTotal(tree, this.nodes) }));
    for (const v of this.views.values()) {
      const rank = p.rankOf(v.def.id);
      const block = p.blockOf(v.def.id);
      v.rank.set(`${rank}/${v.def.maxRank}`);
      const state = `${rank >= v.def.maxRank ? 'max' : rank > 0 ? 'owned' : block === 'requires' || block === 'treePoints' ? 'locked' : 'open'}${block === null ? ' can' : ''}${v.def.id === this.selected ? ' sel' : ''}`;
      if (state === v.state) continue;
      v.state = state;
      v.el.dataset.state = state.split(' ')[0]!;
      v.el.classList.toggle('is-buyable', block === null);
      v.el.classList.toggle('is-selected', v.def.id === this.selected);
      v.el.setAttribute('aria-label', `${nodeName(v.def.id)}，${t('skills.rank', { rank, max: v.def.maxRank })}`);
    }
    for (const l of this.lines) {
      const on = p.rankOf(l.from) > 0;
      if (on === l.on) continue;
      l.on = on;
      l.el.classList.toggle('is-on', on);
    }
    this.respecBtn.textContent = this.confirmUntil > 0 ? t('skills.respecConfirm', { cost: p.respecCost }) : t('skills.respec', { cost: p.respecCost });
    this.respecBtn.disabled = p.pointsSpent === 0;
    this.respecBtn.classList.toggle('is-confirm', this.confirmUntil > 0);
    this.renderDetail();
  }

  private blockText(block: BuyBlock | null, rank: number): string {
    if (block === null) return rank > 0 ? t('skills.upgrade') : t('skills.buy');
    return t(`skills.block.${block}` as StringKey);
  }

  private renderDetail(): void {
    const p = this.o.progression;
    const def = skillNode(this.selected) ?? this.nodes.find((n) => n.id === this.selected);
    if (!def) return;
    const rank = p.rankOf(def.id);
    const block = p.blockOf(def.id);
    const stamp = `${def.id}|${rank}|${block}|${p.version}|${this.o.stats.revision}`;
    if (stamp === this.detailStamp) return;
    this.detailStamp = stamp;

    const tree = t(`skills.tree.${def.tree}` as StringKey);
    const children: HTMLElement[] = [
      h('p', { class: 'sw-skills-d-tree', dataset: { tree: def.tree }, text: def.capstone ? `${tree}・${t('skills.capstone')}` : tree }),
      h('h3', { class: 'sw-skills-d-name', text: nodeName(def.id) }),
      h('p', { class: 'sw-skills-d-rank sw-num', text: t('skills.rank', { rank, max: def.maxRank }) }),
    ];
    const descKey = `skill.${def.id}.desc`;
    const desc = (r: number): string => (hasKey(descKey) ? t(descKey, nodePerkParams(def, r)) : '');
    if (def.perk) {
      if (rank > 0 && rank < def.maxRank) {
        children.push(h('p', { class: 'sw-skills-d-label', text: t('skills.now') }), h('p', { class: 'sw-skills-d-desc', text: desc(rank) }));
        children.push(h('p', { class: 'sw-skills-d-label is-next', text: t('skills.next') }), h('p', { class: 'sw-skills-d-desc', text: desc(rank + 1) }));
      } else children.push(h('p', { class: 'sw-skills-d-desc', text: desc(Math.max(1, rank)) }));
    } else children.push(h('p', { class: 'sw-skills-d-desc', text: desc(1) }));
    const rows = previewSkill(this.o.stats, def, rank);
    if (rows.length > 0) children.push(h('dl', { class: 'sw-skills-d-stats sw-num' }, rows.flatMap((r) => this.statRow(r, rank >= def.maxRank))));
    if (def.requires.length > 0 || def.treePoints !== undefined) {
      const req: HTMLElement[] = def.requires.map((r) => reqItem(p.rankOf(r) > 0, t('skills.req.node', { name: nodeName(r) })));
      if (def.treePoints !== undefined) {
        const n = spentIn(p.ranks, def.tree, this.nodes) - rank;
        req.push(reqItem(n >= def.treePoints, t('skills.req.treePoints', { tree, n, need: def.treePoints })));
      }
      children.push(h('p', { class: 'sw-skills-d-label', text: t('skills.requires') }), h('ul', { class: 'sw-skills-d-req' }, req));
    }
    this.detail.replaceChildren(...children);
    this.buyBtn.textContent = this.blockText(block, rank);
    // 停用的按鈕會失去焦點：先把焦點交回節點，鍵盤操作不中斷。
    if (block !== null && document.activeElement === this.buyBtn) this.views.get(def.id)?.el.focus({ preventScroll: true });
    this.buyBtn.disabled = block !== null;
  }

  private statRow(r: SkillStatRow, maxed: boolean): HTMLElement[] {
    const now = formatSkillStat(r.now, r.unit);
    const dd = h('dd', {}, [h('span', { text: now })]);
    if (!maxed) dd.append(h('span', { class: 'sw-skills-d-arrow', text: '→' }), h('strong', { class: 'sw-skills-d-next', text: formatSkillStat(r.next, r.unit) }));
    return [h('dt', { text: r.label }), dd];
  }

  // ── 動作 ───────────────────────────────────────────────

  select(id: string, focus = false): void {
    const v = this.views.get(id);
    if (!v) return;
    this.selected = id;
    this.render();
    if (!focus) return;
    const p = nodePosition(v.def);
    this.view.reveal(p.x, p.y, SKILL_LAYOUT.nodeW, SKILL_LAYOUT.nodeH);
    this.applyView();
    v.el.focus({ preventScroll: true });
  }

  buy(id: string): boolean {
    this.selected = id;
    this.confirmUntil = 0;
    const block = this.o.progression.blockOf(id);
    const ok = block === null && this.o.buy(id);
    if (ok) this.say(t('skills.bought', { name: nodeName(id) }));
    else this.say(this.blockText(block ?? 'unknown', 0));
    this.menu?.sound(ok ? 'ui.confirm' : 'ui.back');
    this.render();
    return ok;
  }

  respec(): boolean {
    const p = this.o.progression;
    const credits = this.o.credits();
    if (p.pointsSpent === 0) this.say(t('skills.respecNone'));
    else if (credits < p.respecCost) this.say(t('skills.respecPoor', { cost: p.respecCost, credits }));
    else if (this.confirmUntil <= 0) {
      this.confirmUntil = this.now() + CONFIRM_MS;
      this.menu?.sound('ui.click');
      this.render();
      return false;
    } else {
      this.confirmUntil = 0;
      const n = this.o.respec();
      if (n !== null) {
        this.say(t('skills.respecDone', { n }));
        this.menu?.sound('ui.confirm');
        this.render();
        return true;
      }
    }
    this.confirmUntil = 0;
    this.menu?.sound('ui.back');
    this.render();
    return false;
  }

  private say(text: string): void {
    this.flash.set(text);
    this.flashUntil = this.now() + 3500;
  }

  handleKey(e: KeyboardEvent): boolean {
    const actions = this.o.bindings.actionsFor(e.code);
    // 開啟畫面的同一個按鍵事件：吃掉，不要馬上又關閉。
    if (e.timeStamp > 0 && e.timeStamp <= this.shownStamp) return actions.includes('skills');
    const dir = ARROWS[e.key];
    if (dir) {
      this.select(neighbourOf(this.nodes, this.selected, dir[0], dir[1]), true);
      return true;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      const el = e.target instanceof HTMLElement ? e.target.closest<HTMLElement>('button') : null;
      // 焦點在其他按鈕（關閉、重置、縮放）：交給瀏覽器的按鈕行為。
      if (el && el.dataset.skill === undefined) return false;
      if (!e.repeat) this.buy(this.selected);
      return true;
    }
    if (e.key === '+' || e.key === '=') return (this.zoomBy(1.25), true);
    if (e.key === '-') return (this.zoomBy(1 / 1.25), true);
    if (e.key === '0') return (this.resetView(), true);
    if (actions.includes('skills') || actions.includes('inventory')) {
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

  dispose(): void {
    this.observer?.disconnect();
    this.observer = null;
  }
}

const ARROWS: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
