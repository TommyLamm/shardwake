// 工坊畫面（M5-03；選單根畫面 'workshop'）：選物品 → 選改造方式（重鑄、強化、注入）→ 看前後數值與費用 → 兩段確認。
// 規則與費用在 crafting/craft.ts；這裡只顯示與轉發。全部可以只用滑鼠或只用鍵盤（Tab／方向鍵＋Enter）完成。
import { ELEMENTS, type ElementId } from '@/combat/DamagePipeline';
import { ELEMENT_IDS, craftCount, craftOutcome, elementOf, elementSlot, rerollCandidates, type CraftRequest } from '@/crafting/craft';
import type { Workshop } from '@/crafting/setup';
import { MODULE_TABLES, moduleAffixText } from '@/gear/ModuleGenerator';
import { isModuleItem, isWeaponItem, type GearItem } from '@/gear/ModuleItem';
import { MODULE_SLOT_IDS } from '@/gear/ModuleTables';
import { t, type StringKey } from '@/i18n';
import type { Bindings } from '@/input/Bindings';
import type { Inventory } from '@/inventory/Inventory';
import { AFFIXES } from '@/loot/affixes/defs';
import { affixText, affixTierLabel } from '@/loot/affixes/roll';
import { summarizeItem } from '@/loot/WeaponGenerator';
import { TextSlot, h } from '@/ui/dom';
import { GearDetail, GearGrid, closeButton } from '@/ui/hub/gearView';
import { statCells, type CompareCell, type ItemStatsCache } from '@/ui/inventory/itemStats';
import { CompareTable } from '@/ui/inventory/itemView';
import { moduleStatCells } from '@/ui/inventory/moduleView';
import type { Menu, MenuScreen } from '@/ui/menu/Menu';
import { Tabs, button } from '@/ui/menu/parts';

export interface WorkshopScreenOptions {
  workshop: Workshop;
  inventory: Inventory;
  stats: ItemStatsCache;
  bindings: Bindings;
  close(): void;
  toPause(): void;
  /** 改造成功（錨點站的鐵砧噴火花；M7-13）。 */
  onCrafted?(): void;
  now?: () => number;
}

type Op = CraftRequest['op'];
type Step = 'one' | 'five' | 'max';
const OPS: readonly Op[] = ['reroll', 'enhance', 'infuse'];
const CONFIRM_MS = 4000;

/** 詞綴欄位的顯示文字（名稱［等級］說明）。 */
export function affixSlotText(item: Readonly<GearItem>, i: number): string {
  if (!item.affixes[i]?.id) return t('workshop.affixEmpty');
  if (!isWeaponItem(item)) return moduleAffixText((item as Extract<GearItem, { kind: 'module' }>).affixes[i]!, item.itemLevel);
  const s = item.affixes[i]!;
  const def = AFFIXES[s.id!];
  return def ? `${def.name}［${affixTierLabel(s)}］${affixText(s, item.archetype)}` : s.id!;
}

const candidateName = (item: Readonly<GearItem>, id: string): string =>
  item.kind === 'module' ? (MODULE_TABLES.affixes[id]?.text ?? id).replace(/\{\w+\}/g, '?') : (AFFIXES[id]?.name ?? id);

export class WorkshopScreen implements MenuScreen {
  readonly id = 'workshop';
  private readonly now: () => number;
  private uid: string | null = null;
  private op: Op = 'reroll';
  private slot = 0;
  private step: Step = 'one';
  private element: ElementId = ELEMENT_IDS[0]!;
  private confirm: { key: string; until: number } | null = null;
  private flash: { text: string; tone: 'good' | 'warn'; until: number } | null = null;
  private shownStamp = 0;
  private key = '';
  private built = false;

  private grid!: GearGrid;
  private detail!: GearDetail;
  private credits!: TextSlot;
  private shards!: TextSlot;
  private closeBtn!: HTMLButtonElement;
  private hint!: TextSlot;
  private flashText!: TextSlot;
  private flashEl!: HTMLElement;
  private desc!: TextSlot;
  private choices!: HTMLElement;
  private info!: TextSlot;
  private compare!: CompareTable;
  private cost!: TextSlot;
  private count!: TextSlot;
  private reason!: TextSlot;
  private go!: HTMLButtonElement;
  private tabs!: Tabs;

  constructor(private readonly o: WorkshopScreenOptions) {
    this.now = o.now ?? (() => performance.now());
  }

  build(_menu: Menu): HTMLElement {
    this.credits = new TextSlot(h('span', { class: 'sw-num' }));
    this.shards = new TextSlot(h('span', { class: 'sw-num' }));
    this.closeBtn = closeButton('', () => this.o.close());
    this.grid = new GearGrid({
      id: 'workshop',
      title: t('workshop.items'),
      stats: this.o.stats,
      inventory: this.o.inventory,
      emptyText: () => t('workshop.empty'),
      valueText: (it) => (this.o.inventory.isEquipped(it.uid) ? t('workshop.equipped') : ''),
      onSelect: (uid) => this.select(uid),
      onActivate: (uid) => this.select(uid),
    });
    // 手把：移到格子上不選取，按確定才選；否則從左側走到右側操作區時，經過的格子會換掉選好的裝備。
    this.grid.root.addEventListener('sw-pad-focus', (e) => e.preventDefault());
    this.detail = new GearDetail(this.o.stats, this.o.inventory, t('workshop.pick'));
    this.compare = new CompareTable('sw-cmp sw-ws-compare');
    this.tabs = new Tabs(
      OPS.map((op) => ({ id: op, label: t(`workshop.op.${op}` as StringKey) })),
      (id) => this.setOp(id as Op),
      this.op,
    );
    this.desc = new TextSlot(h('p', { class: 'sw-hub-term-note' }));
    this.choices = h('div', { class: 'sw-ws-choices', attrs: { role: 'radiogroup' } });
    this.info = new TextSlot(h('p', { class: 'sw-ws-info' }));
    this.cost = new TextSlot(h('p', { class: 'sw-ws-cost sw-num' }));
    this.count = new TextSlot(h('p', { class: 'sw-hub-term-note sw-num' }));
    this.reason = new TextSlot(h('p', { class: 'sw-ws-reason', attrs: { role: 'status' } }));
    this.go = button('', () => void this.apply(), { variant: 'primary', sound: 'none', class: 'sw-ws-go' });
    this.flashEl = h('span', { class: 'sw-inv-flash', attrs: { role: 'status' } });
    this.flashText = new TextSlot(this.flashEl);
    this.hint = new TextSlot(h('span', { class: 'sw-inv-hint' }));
    const panel = h('div', { class: 'sw-hub-col sw-ws-panel' }, [
      this.tabs.root,
      h('div', { class: 'sw-ws-scroll' }, [this.desc.el as HTMLElement, this.choices, this.info.el as HTMLElement, this.compare.root]),
      h('div', { class: 'sw-ws-foot' }, [this.cost.el as HTMLElement, this.count.el as HTMLElement, this.reason.el as HTMLElement, this.go]),
    ]);
    this.built = true;
    return h('section', { class: 'sw-panel sw-inv sw-hub sw-workshop' }, [
      h('header', { class: 'sw-inv-head' }, [
        h('h2', { class: 'sw-screen-title', text: t('workshop.title') }),
        h('span', { class: 'sw-hub-sub', text: t('workshop.note') }),
        h('span', { class: 'sw-inv-wallet' }, [
          h('span', { class: 'sw-inv-credits' }, [t('inv.credits'), ' ', this.credits.el as HTMLElement]),
          h('span', { class: 'sw-inv-shards' }, [t('inv.shards'), ' ', this.shards.el as HTMLElement]),
        ]),
        this.closeBtn,
      ]),
      h('div', { class: 'sw-hub-body' }, [this.grid.root, panel, this.detail.root]),
      h('footer', { class: 'sw-inv-foot sw-hub-foot' }, [this.hint.el as HTMLElement, this.flashEl]),
    ]);
  }

  onShow(): void {
    this.shownStamp = typeof performance !== 'undefined' ? performance.now() : 0;
    this.o.stats.clear();
    this.confirm = this.flash = null;
    this.refreshAll();
    const key = this.o.bindings.menuLabelFor('interact') || t('menu.clickClose');
    this.closeBtn.textContent = t('inv.close', { key });
    this.hint.set(t('workshop.hint', { close: key }));
    if (!this.selected) this.uid = this.items()[0]?.uid ?? null;
    this.render();
  }

  update(): void {
    if (this.built) this.render();
  }

  // ── 操作（公開給自動化測試）────────────────────────────

  select(uid: string): void {
    if (uid === this.uid) return;
    this.uid = uid;
    this.slot = 0;
    this.confirm = null;
  }

  setOp(op: Op): void {
    this.op = op;
    this.confirm = null;
    if (this.tabs.current !== op) this.tabs.select(op);
  }

  get selected(): GearItem | null {
    return this.uid ? this.o.inventory.find(this.uid) : null;
  }

  /** 目前的要求（強化依上限計算級數）。 */
  request(item: Readonly<GearItem>): CraftRequest {
    if (this.op === 'reroll') return { op: 'reroll', slot: Math.min(this.slot, Math.max(0, item.affixes.length - 1)) };
    if (this.op === 'infuse') return { op: 'infuse', element: this.element };
    const left = Math.max(1, this.o.workshop.cap() - item.itemLevel);
    return { op: 'enhance', levels: this.step === 'one' ? 1 : this.step === 'five' ? Math.min(5, left) : left };
  }

  /** 按下製作：第一次要求確認，第二次執行。回傳是否完成製作。 */
  apply(): boolean {
    const item = this.selected;
    if (!item) return false;
    const req = this.request(item);
    const block = this.o.workshop.block(item, req);
    if (block) {
      this.say(t(`workshop.denied.${block}` as StringKey), 'warn');
      return false;
    }
    const key = this.confirmKey(item, req);
    if (this.confirm?.key !== key || this.now() >= this.confirm.until) {
      this.confirm = { key, until: this.now() + CONFIRM_MS };
      return false;
    }
    this.confirm = null;
    const level = item.itemLevel;
    const element = elementOf(item);
    const affix = req.op === 'reroll' ? affixSlotText(item, req.slot) : '';
    const r = this.o.workshop.craft(item.uid, req);
    if (!r.ok) {
      this.say(t(`workshop.denied.${r.reason}` as StringKey), 'warn');
      return false;
    }
    this.o.onCrafted?.();
    let from: string | number = level;
    let to: string | number = r.item.itemLevel;
    if (req.op === 'reroll') [from, to] = [affix, affixSlotText(r.item, req.slot)];
    else if (req.op === 'infuse') [from, to] = [element ? ELEMENTS[element].name : '', ELEMENTS[req.element].name];
    this.say(t(`workshop.done.${req.op}` as StringKey, { from, to }), 'good');
    this.refreshAll();
    return true;
  }

  handleKey(e: KeyboardEvent): boolean {
    if (e.target instanceof HTMLSelectElement) return false;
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

  // ── 內部 ─────────────────────────────────────────────

  private refreshAll(): void {
    this.key = '';
    this.grid.invalidate();
    this.detail.invalidate();
  }

  /** 裝備中（武器欄、模組欄）在前，接著是背包。 */
  private items(): GearItem[] {
    const inv = this.o.inventory;
    const out: GearItem[] = [];
    for (let i = 0; i < inv.slotCount; i++) {
      const it = inv.slotItem(i);
      if (it) out.push(it);
    }
    for (const s of MODULE_SLOT_IDS) {
      const m = inv.moduleAt(s);
      if (m) out.push(m);
    }
    return [...out, ...inv.items];
  }

  private confirmKey(item: Readonly<GearItem>, req: Readonly<CraftRequest>): string {
    return `${item.uid}|${JSON.stringify(req)}|${craftCount(item)}|${item.itemLevel}`;
  }

  private say(text: string, tone: 'good' | 'warn'): void {
    this.flash = { text, tone, until: this.now() + 5000 };
  }

  private choice(id: string, label: string, on: boolean, pick: () => void, disabled = false, title = ''): HTMLButtonElement {
    // 不在點擊當下重畫（下一個畫面的 update 才換）：按鈕先離開 DOM 的話，Menu 會把這次點擊當成點背景而關閉畫面。
    const click = (): void => {
      pick();
      this.confirm = null;
    };
    const b = button(label, click, { variant: 'ghost', class: `sw-term-chip sw-ws-choice${on ? ' is-active' : ''}` });
    b.setAttribute('role', 'radio');
    // 重畫後手把導覽靠 dataset 找回同一個選項（focusKey）。
    b.dataset.choice = id;
    b.setAttribute('aria-checked', String(on));
    b.disabled = disabled;
    if (title) b.title = title;
    return b;
  }

  private render(): void {
    const inv = this.o.inventory;
    const now = this.now();
    if (this.confirm && now >= this.confirm.until) this.confirm = null;
    this.credits.set(String(inv.credits));
    this.shards.set(String(inv.shards));
    const items = this.items();
    this.grid.render(items, String(inv.version), new Set(this.uid ? [this.uid] : []), String(items.length));
    const item = this.selected;
    this.detail.show(item, '', `${inv.version}|${inv.activeSlot}`);
    const f = this.flash && now < this.flash.until ? this.flash : null;
    this.flashText.set(f?.text ?? '');
    if (this.flashEl.dataset.tone !== (f?.tone ?? '')) this.flashEl.dataset.tone = f?.tone ?? '';
    const key = `${this.uid}|${inv.version}|${this.op}|${this.slot}|${this.step}|${this.element}|${this.confirm?.key ?? ''}|${this.o.workshop.cap()}`;
    if (key === this.key) return;
    this.key = key;
    this.renderOp(item);
  }

  private renderOp(item: GearItem | null): void {
    const ws = this.o.workshop;
    const cap = ws.cap();
    const opName = t(`workshop.op.${this.op}` as StringKey);
    this.desc.set(t(`workshop.desc.${this.op}` as StringKey, { cap }));
    if (!item) {
      this.choices.replaceChildren();
      this.compare.set([]);
      this.info.set(t('workshop.pick'));
      for (const s of [this.cost, this.count, this.reason]) s.set('');
      this.go.textContent = opName;
      this.go.disabled = true;
      this.detail.setActions([]);
      return;
    }
    const cur = elementOf(item);
    if (this.op === 'infuse' && cur === this.element) this.element = ELEMENT_IDS.find((e) => e !== cur)!;
    // 重畫會換掉選項按鈕：保留鍵盤焦點的位置。
    const focus = [...this.choices.children].indexOf(document.activeElement as Element);
    const req = this.request(item);
    const list = this.buildChoices(item, req, cap - item.itemLevel, cur);
    this.choices.classList.toggle('is-list', this.op === 'reroll');
    this.choices.replaceChildren(...list);
    if (focus >= 0) list[Math.min(focus, list.length - 1)]?.focus();

    const block = ws.block(item, req);
    // 鎖定與餘額不足仍顯示預覽與費用；不支援的操作只顯示理由。
    const possible = block === null || block === 'credits' || block === 'shards' || block === 'locked';
    const { info, cells } = possible ? this.preview(item, req, cur) : { info: '', cells: [] };
    this.info.set(info);
    this.compare.set(cells);
    const cost = ws.cost(item, req);
    this.cost.set(possible ? t('workshop.cost', { credits: cost.credits, shards: cost.shards }) : '');
    const n = craftCount(item);
    this.count.set(n > 0 && this.op !== 'enhance' ? t('workshop.count', { n }) : '');
    this.reason.set(block === 'cap' && item.itemLevel > cap ? t('workshop.overCap', { cap }) : block ? t(`workshop.denied.${block}` as StringKey) : '');
    const armed = this.confirm?.key === this.confirmKey(item, req);
    this.go.textContent = armed ? t('workshop.confirm') : opName;
    this.go.classList.toggle('is-armed', armed);
    this.go.disabled = block !== null;
    const uid = item.uid;
    this.detail.setActions([button(item.locked ? t('workshop.unlock') : t('workshop.lock'), () => void this.o.inventory.toggleLock(uid), { variant: 'ghost', class: 'sw-ws-lock' })]);
  }

  private buildChoices(item: Readonly<GearItem>, req: Readonly<CraftRequest>, left: number, cur: ElementId | null): HTMLButtonElement[] {
    if (req.op === 'reroll') return item.affixes.map((_, i) => this.choice(String(i), t('workshop.affix', { n: i + 1, text: affixSlotText(item, i) }), req.slot === i, () => (this.slot = i)));
    if (req.op === 'infuse')
      return ELEMENT_IDS.map((id) => this.choice(id, ELEMENTS[id].name, cur !== null && id === this.element, () => (this.element = id), cur === null || id === cur, `${ELEMENTS[id].status}：${ELEMENTS[id].statusText}`));
    const steps: [Step, string][] = [['one', t('workshop.levels', { n: 1 })]];
    if (left > 1) steps.push(['five', t('workshop.levels', { n: Math.min(5, left) })]);
    if (left > 5) steps.push(['max', t('workshop.levelsMax', { n: left })]);
    if (!steps.some(([s]) => s === this.step)) this.step = 'one';
    return left > 0 ? steps.map(([s, label]) => this.choice(s, label, s === this.step, () => (this.step = s))) : [];
  }

  /** 製作前後的說明與數值。重鑄只列出可能的詞綴，不透露結果。 */
  private preview(item: Readonly<GearItem>, req: Readonly<CraftRequest>, cur: ElementId | null): { info: string; cells: CompareCell[] } {
    if (req.op === 'reroll') {
      const c = rerollCandidates(item, req.slot);
      return { info: t('workshop.candidates', { n: c.length, list: c.map((a) => candidateName(item, a.id)).join('、') }), cells: [] };
    }
    const out = craftOutcome(item, req);
    if (req.op === 'enhance') {
      const cells = isWeaponItem(item) && isWeaponItem(out) ? statCells(summarizeItem(out), summarizeItem(item)) : isModuleItem(item) && isModuleItem(out) ? moduleStatCells(out, item) : [];
      return { info: t('workshop.preview', { from: item.itemLevel, to: out.itemLevel }), cells };
    }
    const i = elementSlot(item);
    return {
      info: `${t('workshop.elementNow', { from: cur ? ELEMENTS[cur].name : '', to: ELEMENTS[req.element].name })}\n${affixSlotText(item, i)}\n→ ${affixSlotText(out, i)}`,
      cells: [],
    };
  }
}
