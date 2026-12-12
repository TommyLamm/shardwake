// 倉庫畫面（M4-02；選單根畫面 'stash'，在錨點站對倉庫按互動鍵時以暫停原因 'stash' 暫停並顯示）。
//
// 版面：左＝背包；中＝倉庫（容量 STASH_CONFIG.capacity）；右＝物品詳細與操作；下＝批次按鈕、提示與訊息。
// 操作（全部可以只用滑鼠完成）：
// - 點擊格子：選取並查看（Ctrl／Shift＋點擊，或開啟「多選」：加入／移出選取；選取只在同一側）。
// - 雙擊：把這件（或包含它的整組選取）移到另一側；拖放：把拖曳的格子（多選時整組）移到另一側。
// - 批次：存入選取、取出選取、全部存入、全部取出（目的地滿了就停，訊息顯示搬了幾件）。
// - 互動鍵、背包鍵或「關閉並繼續」：回到遊玩；Esc：暫停選單。
import { t } from '@/i18n';
import type { Action } from '@/input/Actions';
import type { Bindings } from '@/input/Bindings';
import type { GearItem } from '@/gear/ModuleItem';
import type { Inventory } from '@/inventory/Inventory';
import type { Stash, TransferResult } from '@/hub/Stash';
import type { Backpack } from '@/loot/Backpack';
import { ClassSlot, TextSlot, h } from '@/ui/dom';
import { GearDetail, GearGrid, closeButton } from '@/ui/hub/gearView';
import type { ItemStatsCache } from '@/ui/inventory/itemStats';
import type { Menu, MenuScreen } from '@/ui/menu/Menu';
import { button } from '@/ui/menu/parts';

export interface StashScreenOptions {
  stash: Stash;
  backpack: Backpack;
  inventory: Inventory;
  stats: ItemStatsCache;
  bindings: Bindings;
  close(): void;
  toPause(): void;
  now?: () => number;
}

type Side = 'backpack' | 'stash';

export class StashScreen implements MenuScreen {
  readonly id = 'stash';
  private readonly now: () => number;
  private side: Side = 'backpack';
  /** 選取（同一側；依點選順序）。 */
  private readonly picked: string[] = [];
  /** 詳細顯示的物品（最後點選的）。 */
  private focus: string | null = null;
  multi = false;
  private flash: { text: string; tone: 'good' | 'warn' | ''; until: number } | null = null;
  private shownStamp = 0;
  lastOpenMs = 0;

  private root: HTMLElement | null = null;
  private packGrid!: GearGrid;
  private stashGrid!: GearGrid;
  private detail!: GearDetail;
  private closeBtn!: HTMLButtonElement;
  private depositBtn!: HTMLButtonElement;
  private withdrawBtn!: HTMLButtonElement;
  private depositAllBtn!: HTMLButtonElement;
  private withdrawAllBtn!: HTMLButtonElement;
  private multiBtn!: HTMLButtonElement;
  private multiOn!: ClassSlot;
  private clearBtn!: HTMLButtonElement;
  private flashEl!: HTMLElement;
  private flashText!: TextSlot;
  private hintText!: TextSlot;
  private flashKey = '';
  private actKey = '';

  constructor(private readonly o: StashScreenOptions) {
    this.now = o.now ?? (() => performance.now());
  }

  build(_menu: Menu): HTMLElement {
    this.closeBtn = closeButton(t('inv.close', { key: this.keyLabel('interact') }), () => this.o.close());
    const head = h('header', { class: 'sw-inv-head' }, [
      h('h2', { class: 'sw-screen-title', text: t('stash.title') }),
      h('span', { class: 'sw-hub-sub', text: t('stash.equippedNote') }),
      this.closeBtn,
    ]);
    this.packGrid = new GearGrid({
      id: 'backpack',
      title: t('stash.backpack'),
      stats: this.o.stats,
      inventory: this.o.inventory,
      emptyText: () => t('stash.empty.backpack'),
      onSelect: (uid, e) => this.click('backpack', uid, e.ctrlKey || e.metaKey || e.shiftKey),
      onActivate: (uid) => this.transfer('backpack', this.groupOf('backpack', uid)),
      onDrop: (uids) => void this.transfer('stash', uids),
      dragSet: (uid) => this.groupOf('backpack', uid),
    });
    this.stashGrid = new GearGrid({
      id: 'stash',
      title: t('stash.stash'),
      stats: this.o.stats,
      inventory: this.o.inventory,
      emptyText: () => t('stash.empty.stash'),
      onSelect: (uid, e) => this.click('stash', uid, e.ctrlKey || e.metaKey || e.shiftKey),
      onActivate: (uid) => this.transfer('stash', this.groupOf('stash', uid)),
      onDrop: (uids) => void this.transfer('backpack', uids),
      dragSet: (uid) => this.groupOf('stash', uid),
    });
    this.detail = new GearDetail(this.o.stats, this.o.inventory, t('inv.detail.empty'));
    this.depositBtn = button('', () => void this.transfer('backpack', [...this.picked]), { variant: 'primary', sound: 'none', class: 'sw-hub-act-deposit' });
    this.withdrawBtn = button('', () => void this.transfer('stash', [...this.picked]), { variant: 'primary', sound: 'none', class: 'sw-hub-act-withdraw' });
    this.depositAllBtn = button(t('stash.act.depositAll'), () => void this.depositAll(), { sound: 'none', class: 'sw-hub-act-depositall' });
    this.withdrawAllBtn = button(t('stash.act.withdrawAll'), () => void this.withdrawAll(), { sound: 'none', class: 'sw-hub-act-withdrawall' });
    this.multiBtn = button(t('stash.act.multi'), () => this.setMulti(!this.multi), { variant: 'ghost', class: 'sw-hub-multi' });
    this.multiOn = new ClassSlot(this.multiBtn, 'is-on');
    this.clearBtn = button(t('stash.act.clear'), () => this.clearPick(), { variant: 'ghost', class: 'sw-hub-clear' });
    this.flashEl = h('span', { class: 'sw-inv-flash', attrs: { role: 'status' } });
    this.flashText = new TextSlot(this.flashEl);
    this.hintText = new TextSlot(h('span', { class: 'sw-inv-hint' }));
    const batch = h('div', { class: 'sw-hub-batch' }, [this.multiBtn, this.clearBtn, this.depositBtn, this.withdrawBtn, this.depositAllBtn, this.withdrawAllBtn]);
    const foot = h('footer', { class: 'sw-inv-foot sw-hub-foot' }, [batch, this.hintText.el as HTMLElement, this.flashEl]);
    this.root = h('section', { class: 'sw-panel sw-inv sw-hub sw-stash' }, [
      head,
      h('div', { class: 'sw-hub-body' }, [this.packGrid.root, this.stashGrid.root, this.detail.root]),
      foot,
    ]);
    return this.root;
  }

  onShow(): void {
    const t0 = this.now();
    this.shownStamp = typeof performance !== 'undefined' ? performance.now() : 0;
    this.o.stats.clear();
    this.flash = null;
    this.flashKey = this.actKey = '';
    this.packGrid.invalidate();
    this.stashGrid.invalidate();
    this.detail.invalidate();
    this.closeBtn.textContent = t('inv.close', { key: this.keyLabel('interact') });
    this.hintText.set(t('stash.hint', { close: this.keyLabel('interact') }));
    this.prune();
    this.render();
    this.lastOpenMs = this.now() - t0;
  }

  prewarm(): void {
    if (!this.root) return;
    this.render();
    this.packGrid.invalidate();
    this.stashGrid.invalidate();
    this.detail.invalidate();
  }

  update(): void {
    if (this.root) this.render();
  }

  handleKey(e: KeyboardEvent): boolean {
    const actions = this.o.bindings.actionsFor(e.code);
    if (e.timeStamp > 0 && e.timeStamp <= this.shownStamp) return actions.includes('interact') || actions.includes('inventory');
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

  // ── 操作（公開給自動化測試）────────────────────────────

  get selection(): { side: Side; uids: readonly string[] } {
    return { side: this.side, uids: this.picked };
  }

  setMulti(on: boolean): void {
    this.multi = on;
    if (!on && this.picked.length > 1) {
      const keep = this.focus && this.picked.includes(this.focus) ? this.focus : this.picked[this.picked.length - 1]!;
      this.picked.length = 0;
      this.picked.push(keep);
    }
  }

  /** 點選：一般 = 只選這件；多選（或 additive）= 加入／移出。換一側時重新開始。 */
  click(side: Side, uid: string, additive = false): void {
    if (side !== this.side) {
      this.side = side;
      this.picked.length = 0;
    }
    if (this.multi || additive) {
      const i = this.picked.indexOf(uid);
      if (i >= 0) this.picked.splice(i, 1);
      else this.picked.push(uid);
    } else {
      this.picked.length = 0;
      this.picked.push(uid);
    }
    this.focus = uid;
  }

  clearPick(): void {
    this.picked.length = 0;
  }

  /** from 這一側的 uids 移到另一側。 */
  transfer(from: Side, uids: readonly string[]): TransferResult {
    const s = this.o.stash;
    const bp = this.o.backpack;
    const r = from === 'backpack' ? s.deposit(uids, bp) : s.withdraw(uids, bp);
    this.reportTransfer(from === 'backpack' ? 'deposit' : 'withdraw', r);
    this.prune();
    return r;
  }

  depositAll(): TransferResult {
    const r = this.o.stash.depositAll(this.o.backpack);
    this.reportTransfer('deposit', r);
    this.prune();
    return r;
  }

  withdrawAll(): TransferResult {
    const r = this.o.stash.withdrawAll(this.o.backpack);
    this.reportTransfer('withdraw', r);
    this.prune();
    return r;
  }

  // ── 內部 ─────────────────────────────────────────────

  /** 雙擊或拖曳的對象：這件屬於目前的選取時整組，否則只有這件。 */
  private groupOf(side: Side, uid: string): string[] {
    return side === this.side && this.picked.includes(uid) && this.picked.length > 1 ? [...this.picked] : [uid];
  }

  private list(side: Side): readonly GearItem[] {
    return side === 'stash' ? this.o.stash.items : this.o.backpack.items;
  }

  /** 移走的物品從選取中移除。 */
  private prune(): void {
    const ids = new Set(this.list(this.side).map((it) => it.uid));
    for (let i = this.picked.length - 1; i >= 0; i--) if (!ids.has(this.picked[i]!)) this.picked.splice(i, 1);
    if (this.focus && !this.findAny(this.focus)) this.focus = null;
  }

  private findAny(uid: string): GearItem | null {
    return this.o.backpack.items.find((it) => it.uid === uid) ?? this.o.stash.items.find((it) => it.uid === uid) ?? null;
  }

  private reportTransfer(kind: 'deposit' | 'withdraw', r: TransferResult): void {
    if (r.full) {
      const msg =
        kind === 'deposit'
          ? t('stash.msg.stashFull', { capacity: this.o.stash.capacity })
          : t('stash.msg.backpackFull', { capacity: this.o.backpack.config.capacity });
      this.say(r.moved > 0 ? `${t(`stash.msg.${kind}`, { count: r.moved })}・${msg}` : msg, 'warn');
    } else if (r.moved > 0) this.say(t(`stash.msg.${kind}`, { count: r.moved }), 'good');
  }

  private say(text: string, tone: 'good' | 'warn' | '' = ''): void {
    this.flash = { text, tone, until: this.now() + 3500 };
  }

  private keyLabel(action: Action): string {
    return this.o.bindings.labelFor(action);
  }

  private render(): void {
    const s = this.o.stash;
    const bp = this.o.backpack;
    const selected = new Set(this.picked);
    this.packGrid.render(bp.items, `${bp.version}|${s.version}`, this.side === 'backpack' ? selected : new Set(), `${bp.count}/${bp.config.capacity}`);
    this.stashGrid.render(s.items, `${s.version}|${bp.version}`, this.side === 'stash' ? selected : new Set(), `${s.count}/${s.capacity}`);
    const item = this.focus ? this.findAny(this.focus) : null;
    this.detail.show(item, '', `${bp.version}|${s.version}|${this.o.inventory.activeSlot}`);
    // 批次按鈕。
    const n = this.picked.length;
    const ak = `${this.side}|${n}|${bp.count}|${s.count}|${bp.full}|${s.full}|${this.multi}|${item?.uid ?? ''}|${s.version}|${bp.version}`;
    if (ak !== this.actKey) {
      this.actKey = ak;
      this.depositBtn.textContent = t('stash.act.deposit', { count: this.side === 'backpack' ? n : 0 });
      this.withdrawBtn.textContent = t('stash.act.withdraw', { count: this.side === 'stash' ? n : 0 });
      this.depositBtn.disabled = this.side !== 'backpack' || n === 0 || s.full;
      this.withdrawBtn.disabled = this.side !== 'stash' || n === 0 || bp.full;
      this.depositAllBtn.disabled = bp.count === 0 || s.full;
      this.withdrawAllBtn.disabled = s.count === 0 || bp.full;
      this.clearBtn.disabled = n === 0;
      this.multiOn.set(this.multi);
      // 詳細下方的單件操作：移到另一側。
      const acts: HTMLElement[] = [];
      if (item && this.focus) {
        const inPack = bp.items.some((it) => it.uid === item.uid);
        const uid = item.uid;
        const b = button(inPack ? t('stash.act.deposit', { count: 1 }) : t('stash.act.withdraw', { count: 1 }), () => void this.transfer(inPack ? 'backpack' : 'stash', [uid]), {
          sound: 'none',
          class: 'sw-hub-act-move',
        });
        b.disabled = inPack ? s.full : bp.full;
        acts.push(b);
      }
      this.detail.setActions(acts);
    }
    const f = this.flash && this.now() < this.flash.until ? this.flash : null;
    const fk = f ? `${f.text}|${f.tone}` : '';
    if (fk !== this.flashKey) {
      this.flashKey = fk;
      this.flashText.set(f?.text ?? '');
      this.flashEl.dataset.tone = f?.tone ?? '';
    }
  }
}
