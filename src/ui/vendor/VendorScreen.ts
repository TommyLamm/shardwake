// 軍需官畫面（M4-02；選單根畫面 'vendor'，在錨點站對軍需官按互動鍵時以暫停原因 'vendor' 暫停並顯示）。
//
// 版面：左＝商人（頁籤「庫存」「買回」）；中＝背包（賣出）；右＝物品詳細（與目前裝備比較）與操作；下＝提示、訊息、賣出所有垃圾。
// 操作（全部可以只用滑鼠完成）：
// - 點擊格子：查看；雙擊：買入／買回（商人那側）或賣出（背包那側；高稀有度要再按一次確認）。
// - 拖放：商人 → 背包 = 買入／買回；背包 → 商人 = 賣出（拖放是明確的動作，不再確認）。
// - 互動鍵、背包鍵或「關閉並繼續」：回到遊玩；Esc：暫停選單。
// 背包沿用 M2-05 的格子與詳細樣式；價格依 VENDOR_CONFIG（調參面板「錨點站/軍需官」）即時計算。
import { t } from '@/i18n';
import type { Action } from '@/input/Actions';
import type { Bindings } from '@/input/Bindings';
import type { GearItem } from '@/gear/ModuleItem';
import type { Inventory } from '@/inventory/Inventory';
import type { Vendor, VendorDenied, VendorResult } from '@/hub/Vendor';
import type { Backpack } from '@/loot/Backpack';
import { TextSlot, h } from '@/ui/dom';
import { GearDetail, GearGrid, closeButton, walletView } from '@/ui/hub/gearView';
import type { ItemStatsCache } from '@/ui/inventory/itemStats';
import type { Menu, MenuScreen } from '@/ui/menu/Menu';
import { Tabs, button } from '@/ui/menu/parts';

export interface VendorScreenOptions {
  vendor: Vendor;
  backpack: Backpack;
  inventory: Inventory;
  stats: ItemStatsCache;
  bindings: Bindings;
  /** 關閉並回到遊玩（重新鎖定滑鼠）。必須在使用者操作中同步呼叫。 */
  close(): void;
  /** 改成一般暫停選單（Esc）。 */
  toPause(): void;
  now?: () => number;
}

type Side = 'stock' | 'buyback' | 'backpack';

export class VendorScreen implements MenuScreen {
  readonly id = 'vendor';
  private readonly now: () => number;
  private mode: 'stock' | 'buyback' = 'stock';
  private sel: { side: Side; uid: string } | null = null;
  private confirm: { uid: string; until: number } | null = null;
  private flash: { text: string; tone: 'good' | 'warn' | ''; until: number } | null = null;
  private shownStamp = 0;
  /** 最近一次開啟的耗時（ms；自動化測試讀取）。 */
  lastOpenMs = 0;

  private root: HTMLElement | null = null;
  private vendorGrid!: GearGrid;
  private packGrid!: GearGrid;
  private detail!: GearDetail;
  private modeTabs!: Tabs;
  private refreshText!: TextSlot;
  private credits!: TextSlot;
  private closeBtn!: HTMLButtonElement;
  private junkBtn!: HTMLButtonElement;
  private flashEl!: HTMLElement;
  private flashText!: TextSlot;
  private hintText!: TextSlot;
  private actKey = '';
  private flashKey = '';

  constructor(private readonly o: VendorScreenOptions) {
    this.now = o.now ?? (() => performance.now());
  }

  build(_menu: Menu): HTMLElement {
    const v = this.o.vendor;
    const wallet = walletView();
    this.credits = wallet.credits;
    this.refreshText = new TextSlot(h('span', { class: 'sw-hub-sub' }));
    this.closeBtn = closeButton(t('inv.close', { key: this.keyLabel('interact') }), () => this.o.close());
    const head = h('header', { class: 'sw-inv-head' }, [
      h('h2', { class: 'sw-screen-title', text: t('vendor.title') }),
      this.refreshText.el as HTMLElement,
      wallet.root,
      this.closeBtn,
    ]);
    this.modeTabs = new Tabs(
      [
        { id: 'stock', label: t('vendor.tab.stock') },
        { id: 'buyback', label: t('vendor.tab.buyback') },
      ],
      (id) => {
        this.mode = id as 'stock' | 'buyback';
        this.vendorGrid.invalidate();
        if (this.sel && this.sel.side !== 'backpack') this.sel = null;
      },
      'stock',
    );
    this.vendorGrid = new GearGrid({
      id: 'vendor',
      title: t('vendor.title'),
      stats: this.o.stats,
      inventory: this.o.inventory,
      valueText: (it) => t('vendor.price', { price: this.vendorPrice(it) }),
      dimmed: (it) => this.vendorPrice(it) > this.o.backpack.credits,
      emptyText: () => (this.mode === 'stock' ? t('vendor.empty.stock') : t('vendor.empty.buyback')),
      onSelect: (uid) => this.select(this.mode, uid),
      onActivate: (uid) => {
        this.select(this.mode, uid);
        this.acquire(uid);
      },
      onDrop: (uids) => {
        for (const uid of uids) if (!this.sellNow(uid)) break;
      },
    });
    this.vendorGrid.root.insertBefore(this.modeTabs.root, this.vendorGrid.root.children[1] ?? null);
    this.packGrid = new GearGrid({
      id: 'backpack',
      title: t('vendor.backpack'),
      stats: this.o.stats,
      inventory: this.o.inventory,
      valueText: (it) => t('vendor.price', { price: v.sellValue(it) }),
      emptyText: () => t('vendor.empty.backpack'),
      onSelect: (uid) => this.select('backpack', uid),
      onActivate: (uid) => {
        this.select('backpack', uid);
        this.sellSelected();
      },
      onDrop: (uids) => {
        for (const uid of uids) if (!this.acquire(uid)) break;
      },
    });
    this.detail = new GearDetail(this.o.stats, this.o.inventory, t('inv.detail.empty'));
    this.junkBtn = button('', () => this.sellJunk(), { class: 'sw-inv-junk-all', sound: 'none' });
    this.flashEl = h('span', { class: 'sw-inv-flash', attrs: { role: 'status' } });
    this.flashText = new TextSlot(this.flashEl);
    this.hintText = new TextSlot(h('span', { class: 'sw-inv-hint' }));
    const foot = h('footer', { class: 'sw-inv-foot' }, [this.hintText.el as HTMLElement, this.flashEl, this.junkBtn]);
    this.root = h('section', { class: 'sw-panel sw-inv sw-hub sw-vendor' }, [
      head,
      h('div', { class: 'sw-hub-body' }, [this.vendorGrid.root, this.packGrid.root, this.detail.root]),
      foot,
    ]);
    return this.root;
  }

  onShow(): void {
    const t0 = this.now();
    this.shownStamp = typeof performance !== 'undefined' ? performance.now() : 0;
    this.o.stats.clear();
    this.confirm = null;
    this.flash = null;
    this.flashKey = this.actKey = '';
    this.vendorGrid.invalidate();
    this.packGrid.invalidate();
    this.detail.invalidate();
    this.closeBtn.textContent = t('inv.close', { key: this.keyLabel('interact') });
    this.hintText.set(t('vendor.hint', { close: this.keyLabel('interact') }));
    if (this.sel && !this.find(this.sel.side, this.sel.uid)) this.sel = null;
    this.render();
    if (!this.sel && this.vendorGrid.visible[0]) {
      this.sel = { side: this.mode, uid: this.vendorGrid.visible[0].uid };
      this.render();
    }
    this.lastOpenMs = this.now() - t0;
  }

  prewarm(): void {
    if (!this.root) return;
    this.render();
    this.vendorGrid.invalidate();
    this.packGrid.invalidate();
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

  get selection(): Readonly<{ side: Side; uid: string }> | null {
    return this.sel;
  }

  setMode(mode: 'stock' | 'buyback'): void {
    this.modeTabs?.select(mode);
    this.mode = mode;
  }

  select(side: Side, uid: string): void {
    if (this.sel?.uid !== uid) this.confirm = null;
    this.sel = { side, uid };
  }

  /** 買入或買回（依目前頁籤；uid 不在商人那側時忽略）。 */
  acquire(uid: string): boolean {
    const v = this.o.vendor;
    const fromBuyback = v.buyback.some((e) => e.item.uid === uid);
    const fromStock = v.stock.some((it) => it.uid === uid);
    if (!fromBuyback && !fromStock) return false;
    const r = fromStock ? v.buy(uid, this.o.backpack) : v.buyBack(uid, this.o.backpack);
    this.report(r, fromStock ? 'vendor.msg.bought' : 'vendor.msg.boughtBack');
    if (r.ok) this.sel = { side: 'backpack', uid };
    return r.ok;
  }

  /** 賣出目前選取的背包物品（高稀有度：第一次只要求確認）。 */
  sellSelected(): VendorResult | null {
    const sel = this.sel;
    if (!sel || sel.side !== 'backpack') return null;
    const item = this.o.backpack.items.find((it) => it.uid === sel.uid);
    if (!item) return null;
    if (!item.locked && this.o.vendor.needsConfirm(item) && !this.armed(item.uid)) {
      this.confirm = { uid: item.uid, until: this.now() + 4000 };
      this.actKey = '';
      return null;
    }
    this.confirm = null;
    const r = this.o.vendor.sell(item.uid, this.o.backpack);
    this.report(r, 'vendor.msg.sold');
    if (r.ok) this.selectNextPack();
    return r;
  }

  /** 拖放賣出（不確認）。 */
  sellNow(uid: string): boolean {
    const r = this.o.vendor.sell(uid, this.o.backpack);
    this.report(r, 'vendor.msg.sold');
    if (r.ok && this.sel?.uid === uid) this.selectNextPack();
    return r.ok;
  }

  sellJunk(): { count: number; credits: number } {
    const r = this.o.vendor.sellJunk(this.o.backpack);
    if (r.count > 0) this.say(t('vendor.msg.junk', { count: r.count, price: r.credits }), 'good');
    if (this.sel?.side === 'backpack' && !this.find('backpack', this.sel.uid)) this.sel = null;
    return r;
  }

  // ── 內部 ─────────────────────────────────────────────

  private selectNextPack(): void {
    const next = this.packGrid.visible.find((it) => it.uid !== this.sel?.uid && this.o.backpack.items.includes(it));
    this.sel = next ? { side: 'backpack', uid: next.uid } : null;
  }

  private vendorPrice(it: Readonly<GearItem>): number {
    const v = this.o.vendor;
    return this.mode === 'buyback' ? (v.buyback.find((e) => e.item.uid === it.uid)?.price ?? 0) : v.priceOf(it);
  }

  private find(side: Side, uid: string): GearItem | null {
    const v = this.o.vendor;
    if (side === 'stock') return v.stock.find((it) => it.uid === uid) ?? null;
    if (side === 'buyback') return v.buyback.find((e) => e.item.uid === uid)?.item ?? null;
    return this.o.backpack.items.find((it) => it.uid === uid) ?? null;
  }

  private armed(uid: string): boolean {
    return this.confirm !== null && this.confirm.uid === uid && this.now() < this.confirm.until;
  }

  private report(r: VendorResult, okKey: 'vendor.msg.bought' | 'vendor.msg.sold' | 'vendor.msg.boughtBack'): void {
    if (r.ok) this.say(t(okKey, { name: r.item.name, price: r.price }), 'good');
    else this.say(this.deniedText(r.reason), 'warn');
  }

  private deniedText(reason: VendorDenied): string {
    if (reason === 'full') return t('vendor.denied.full', { capacity: this.o.backpack.config.capacity });
    return t(`vendor.denied.${reason}`);
  }

  private say(text: string, tone: 'good' | 'warn' | '' = ''): void {
    this.flash = { text, tone, until: this.now() + 3500 };
  }

  private keyLabel(action: Action): string {
    return this.o.bindings.menuLabelFor(action) || t('menu.clickClose');
  }

  private render(): void {
    const v = this.o.vendor;
    const bp = this.o.backpack;
    if (this.sel && !this.find(this.sel.side, this.sel.uid)) this.sel = null;
    this.credits.set(String(bp.credits));
    this.refreshText.set(t('vendor.refresh', { n: Math.max(0, v.refreshIndex) + 1 }));
    const selected = new Set(this.sel ? [this.sel.uid] : []);
    const vendorItems = this.mode === 'stock' ? v.stock : v.buyback.map((e) => e.item);
    // 價格會因晶幣改變而變暗／變亮：版本包含晶幣。
    const ver = `${v.version}|${bp.credits}|${bp.version}|${this.mode}`;
    this.vendorGrid.render(vendorItems, ver, selected, `${vendorItems.length}`);
    this.packGrid.render(bp.items, `${bp.version}|${v.version}`, selected, `${bp.count}/${bp.config.capacity}`);
    // 詳細與操作。
    const sel = this.sel;
    const item = sel ? this.find(sel.side, sel.uid) : null;
    const price = !item || !sel ? 0 : sel.side === 'backpack' ? v.sellValue(item) : sel.side === 'stock' ? v.priceOf(item) : (v.buyback.find((e) => e.item.uid === item.uid)?.price ?? 0);
    this.detail.show(item, item ? t('vendor.price', { price }) : '', `${bp.version}|${v.version}|${this.o.inventory.activeSlot}`);
    const armed = item ? this.armed(item.uid) : false;
    const actKey = `${sel?.side}|${item?.uid}|${item?.locked}|${price}|${armed}|${bp.credits}|${bp.full}`;
    if (actKey !== this.actKey) {
      this.actKey = actKey;
      const acts: HTMLElement[] = [];
      if (item && sel) {
        if (sel.side === 'backpack') {
          const b = button(armed ? t('vendor.act.sellConfirm', { price }) : t('vendor.act.sell', { price }), () => this.sellSelected(), {
            variant: 'danger',
            sound: 'none',
            class: 'sw-hub-act-sell',
          });
          b.disabled = item.locked;
          if (item.locked) b.title = t('vendor.denied.locked');
          b.classList.toggle('is-armed', armed);
          acts.push(b);
        } else {
          const label = sel.side === 'stock' ? t('vendor.act.buy', { price }) : t('vendor.act.buyback', { price });
          const b = button(label, () => void this.acquire(item.uid), { variant: 'primary', sound: 'none', class: 'sw-hub-act-buy' });
          const block = sel.side === 'stock' ? v.buyBlock(item.uid, bp) : v.buybackBlock(item.uid, bp);
          b.disabled = block !== null;
          if (block) b.title = this.deniedText(block);
          acts.push(b);
        }
      }
      this.detail.setActions(acts);
    }
    // 賣出所有垃圾。
    const junk = bp.items.filter((it) => it.junk && !it.locked);
    const junkCredits = junk.reduce((s, it) => s + v.sellValue(it), 0);
    const jt = junk.length ? t('vendor.act.sellJunk', { count: junk.length, price: junkCredits }) : t('vendor.act.sellJunkNone');
    if (this.junkBtn.textContent !== jt) this.junkBtn.textContent = jt;
    this.junkBtn.disabled = junk.length === 0;
    // 訊息。
    const f = this.flash && this.now() < this.flash.until ? this.flash : null;
    const fk = f ? `${f.text}|${f.tone}` : '';
    if (fk !== this.flashKey) {
      this.flashKey = fk;
      this.flashText.set(f?.text ?? '');
      this.flashEl.dataset.tone = f?.tone ?? '';
    }
  }
}
