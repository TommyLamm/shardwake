// 錨點站介面的共用元件（M4-02）：沿用背包（M2-05）的格子樣式（.sw-inv-tile）、詳細面板與比較表。
// - GearGrid：一個可捲動的物品格子清單（分類頁籤、排序），點擊／雙擊／拖放回呼；只在內容改變時重建 DOM。
//   拖放用 HTML5 drag and drop（滑鼠即可完成）；拖曳資料是 uid 清單（多選時拖整組）。
// - GearDetail：物品詳細（稀有度、名稱、類型、比較目前裝備、數值條、詞綴、怪癖）與操作按鈕區。
import { elementLine, icon } from '@/ui/icons';
import { ELEMENTS } from '@/combat/DamagePipeline';
import { t } from '@/i18n';
import { INVENTORY_CATEGORIES, INVENTORY_SORTS, defaultQuery, queryItems, type Inventory, type InventoryCategory, type InventoryQuery } from '@/inventory/Inventory';
import { moduleScore, summarizeModule } from '@/gear/ModuleGenerator';
import { isModuleItem, isWeaponItem, type GearItem } from '@/gear/ModuleItem';
import { MODULE_TYPES } from '@/gear/ModuleTables';
import { MANUFACTURERS } from '@/loot/tables/manufacturers';
import { RARITIES } from '@/loot/tables/rarity';
import { WEAPON_TYPES } from '@/loot/tables/weaponTypes';
import { ClassSlot, TextSlot, h } from '@/ui/dom';
import { statCells, type ItemStatsCache } from '@/ui/inventory/itemStats';
import { CompareTable, RARITY_SHORT, rarityMark, rarityTextColor } from '@/ui/inventory/itemView';
import { effectItems, moduleStatCells } from '@/ui/inventory/moduleView';
import { Tabs, button } from '@/ui/menu/parts';
import { readableTint } from '@/ui/readability';

/** 拖放資料的 MIME 類型（同一頁內）。 */
export const GEAR_DRAG_TYPE = 'application/x-shardwake-gear';

export interface GearGridOptions {
  id: string;
  title: string;
  stats: ItemStatsCache;
  inventory: Inventory;
  /** 格子右下角的數值（例如價格）；省略時顯示 DPS／詞綴數。 */
  valueText?: (item: Readonly<GearItem>) => string;
  /** 價格買不起等：格子變暗。 */
  dimmed?: (item: Readonly<GearItem>) => boolean;
  emptyText: () => string;
  onSelect: (uid: string, e: MouseEvent) => void;
  onActivate: (uid: string) => void;
  /** 從別的格子拖進來（uids）。 */
  onDrop?: (uids: string[], from: string) => void;
  /** 拖曳開始時要帶的 uid（多選時整組）。 */
  dragSet?: (uid: string) => string[];
  /** 顯示分類頁籤與排序（預設 true）。 */
  tools?: boolean;
}

export class GearGrid {
  readonly root: HTMLElement;
  readonly grid: HTMLElement;
  readonly countText: TextSlot;
  private readonly empty: HTMLElement;
  private readonly tiles = new Map<string, { el: HTMLButtonElement; selected: ClassSlot }>();
  private query: InventoryQuery = defaultQuery();
  private key = '';
  private selKey = '';
  /** 目前顯示的物品（依排序與分類；測試讀取）。 */
  visible: GearItem[] = [];
  private dragFrom = '';

  constructor(private readonly o: GearGridOptions) {
    this.countText = new TextSlot(h('span', { class: 'sw-hub-count sw-num' }));
    const head = h('div', { class: 'sw-hub-colhead' }, [h('h3', { class: 'sw-inv-h', text: o.title }), this.countText.el as HTMLElement]);
    const children: HTMLElement[] = [head];
    if (o.tools !== false) {
      const tabs = new Tabs(
        INVENTORY_CATEGORIES.map((c) => ({ id: c, label: t(`inv.cat.${c}`) })),
        (id) => {
          this.query.category = id as InventoryCategory;
          this.key = '';
        },
        'all',
      );
      const sort = h('select', { class: 'sw-inv-select', attrs: { 'aria-label': t('inv.sort'), name: `${o.id}-sort` } });
      for (const s of INVENTORY_SORTS) sort.append(h('option', { text: t(`inv.sort.${s}`), attrs: { value: s } }));
      sort.value = this.query.sort;
      sort.addEventListener('change', () => {
        this.query.sort = sort.value as InventoryQuery['sort'];
        this.key = '';
      });
      children.push(h('div', { class: 'sw-hub-tools' }, [tabs.root, h('label', { class: 'sw-inv-field' }, [h('span', { text: t('inv.sort') }), sort])]));
    }
    this.grid = h('div', { class: 'sw-inv-grid sw-hub-grid', attrs: { role: 'listbox', tabindex: '-1', 'aria-label': o.title }, dataset: { grid: o.id } });
    this.empty = h('div', { class: 'sw-inv-empty' });
    const scroll = h('div', { class: 'sw-inv-scroll sw-hub-scroll', dataset: { drop: o.id } }, [this.grid, this.empty]);
    children.push(scroll);
    this.root = h('div', { class: 'sw-hub-col', dataset: { col: o.id } }, children);
    this.grid.addEventListener('click', (e) => {
      const uid = this.tileUid(e);
      if (uid) o.onSelect(uid, e);
    });
    this.grid.addEventListener('dblclick', (e) => {
      const uid = this.tileUid(e);
      if (uid) o.onActivate(uid);
    });
    // 拖放：格子可拖；整個捲動區都是放置區。
    this.grid.addEventListener('dragstart', (e) => {
      const uid = this.tileUid(e);
      if (!uid || !e.dataTransfer) return;
      const set = o.dragSet?.(uid) ?? [uid];
      e.dataTransfer.setData(GEAR_DRAG_TYPE, JSON.stringify({ from: o.id, uids: set }));
      e.dataTransfer.setData('text/plain', set.join(','));
      e.dataTransfer.effectAllowed = 'move';
      this.dragFrom = o.id;
    });
    this.grid.addEventListener('dragend', () => {
      this.dragFrom = '';
    });
    if (o.onDrop) {
      const over = (e: DragEvent): void => {
        if (!e.dataTransfer?.types.includes(GEAR_DRAG_TYPE) || this.dragFrom === o.id) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        scroll.classList.add('is-dropping');
      };
      scroll.addEventListener('dragenter', over);
      scroll.addEventListener('dragover', over);
      scroll.addEventListener('dragleave', (e) => {
        if (!scroll.contains(e.relatedTarget as Node | null)) scroll.classList.remove('is-dropping');
      });
      scroll.addEventListener('drop', (e) => {
        scroll.classList.remove('is-dropping');
        const raw = e.dataTransfer?.getData(GEAR_DRAG_TYPE);
        if (!raw) return;
        e.preventDefault();
        try {
          const data = JSON.parse(raw) as { from?: unknown; uids?: unknown };
          if (data.from === o.id || !Array.isArray(data.uids)) return;
          o.onDrop?.(data.uids.filter((u): u is string => typeof u === 'string'), String(data.from));
        } catch {
          // 不是本頁的拖放資料：忽略。
        }
      });
    }
  }

  private tileUid(e: Event): string | null {
    const tile = (e.target as Element | null)?.closest<HTMLElement>('.sw-inv-tile');
    return tile && this.grid.contains(tile) ? (tile.dataset.uid ?? null) : null;
  }

  /** 內容版本改變時（或 force）重建格子；選取只更新 class。 */
  render(items: readonly GearItem[], version: string, selected: ReadonlySet<string>, count: string, force = false): void {
    const key = `${version}|${this.query.category}|${this.query.sort}`;
    if (force || key !== this.key) {
      this.key = key;
      this.selKey = '';
      this.build(items);
    }
    this.countText.set(count);
    const sk = [...selected].join(',');
    if (sk !== this.selKey) {
      this.selKey = sk;
      for (const [uid, v] of this.tiles) v.selected.set(selected.has(uid));
    }
  }

  invalidate(): void {
    this.key = '';
  }

  private build(items: readonly GearItem[]): void {
    const stats = this.o.stats;
    this.visible = queryItems(items, this.query, {
      elementOf: (it) => stats.ofItem(it).summary.element,
      dpsOf: (it) => stats.ofItem(it).estimate.sustainedDps,
    });
    this.tiles.clear();
    const frag: HTMLElement[] = [];
    const inv = this.o.inventory;
    const active = inv.slotItem(inv.activeSlot);
    const activeDps = active ? stats.ofItem(active).estimate.sustainedDps : (stats.of(null, inv.slotDef(inv.activeSlot))?.estimate.sustainedDps ?? 0);
    for (const it of this.visible) {
      const r = RARITIES[it.rarity];
      let better: 'up' | 'down' | 'same' = 'same';
      let typeText: string;
      let valueText: string;
      if (isWeaponItem(it)) {
        const dps = stats.ofItem(it).estimate.sustainedDps;
        better = activeDps > 0 ? (dps > activeDps * 1.005 ? 'up' : dps < activeDps * 0.995 ? 'down' : 'same') : 'same';
        typeText = WEAPON_TYPES[it.archetype].name;
        valueText = `${Math.round(dps)}`;
      } else {
        const eq = inv.moduleAt(it.slot);
        const mine = moduleScore(it);
        const theirs = eq ? moduleScore(eq) : -1;
        better = mine > theirs + 1e-6 ? 'up' : mine < theirs - 1e-6 ? 'down' : 'same';
        typeText = MODULE_TYPES[it.slot].name;
        valueText = t('inv.tile.affixes', { count: it.affixes.filter((a) => a.id).length });
      }
      if (this.o.valueText) valueText = this.o.valueText(it);
      const el = h('button', {
        class: `sw-inv-tile${isModuleItem(it) ? ' is-module' : ''}${this.o.dimmed?.(it) ? ' is-dim' : ''}`,
        attrs: { type: 'button', role: 'option', title: `${r.name} · ${it.name}`, draggable: 'true' },
        dataset: { uid: it.uid, rarity: it.rarity, cmp: better, kind: it.kind },
      });
      el.style.setProperty('--r', r.color);
      el.style.setProperty('--rt', rarityTextColor(it.rarity));
      el.dataset.sound = 'none';
      const flags: HTMLElement[] = [];
      if (it.locked) flags.push(h('span', { class: 'sw-inv-flag is-lock', text: t('inv.flag.locked') }));
      if (it.junk) flags.push(h('span', { class: 'sw-inv-flag is-junk', text: t('inv.flag.junk') }));
      el.append(
        h('span', { class: 'sw-inv-tile-top' }, [
          rarityMark(it.rarity),
          h('span', { class: 'sw-inv-tile-r', text: RARITY_SHORT[it.rarity] }),
          h('span', { class: 'sw-inv-tile-lv sw-num', text: `Lv${it.itemLevel}` }),
        ]),
        h('span', { class: 'sw-inv-tile-name', text: it.name }),
        h('span', { class: 'sw-inv-tile-type' }, [isModuleItem(it) ? null : icon(`gun.${it.archetype}`), typeText]),
        h('span', { class: `sw-inv-tile-dps sw-num${this.o.valueText ? ' is-price' : ''}` }, [
          valueText,
          h('span', { class: 'sw-inv-tile-cmp' }, better === 'up' ? [icon('ui.up', '較好')] : better === 'down' ? [icon('ui.down', '較差')] : []),
        ]),
      );
      if (flags.length) el.append(h('span', { class: 'sw-inv-tile-flags' }, flags));
      this.tiles.set(it.uid, { el, selected: new ClassSlot(el, 'is-selected') });
      frag.push(el);
    }
    this.grid.replaceChildren(...frag);
    const empty = items.length === 0 ? this.o.emptyText() : this.visible.length === 0 ? t('inv.empty.filtered') : '';
    this.empty.textContent = empty;
    this.empty.hidden = empty === '';
  }
}

export class GearDetail {
  readonly root: HTMLElement;
  readonly actions: HTMLElement;
  private readonly body: HTMLElement;
  private readonly emptyEl: HTMLElement;
  private readonly rarity: HTMLElement;
  private readonly name: HTMLElement;
  private readonly sub: TextSlot;
  private readonly flags: TextSlot;
  private readonly compare: TextSlot;
  private readonly price: TextSlot;
  private readonly stats: CompareTable;
  private readonly element: HTMLElement;
  private readonly affixes: HTMLElement;
  private readonly quirk: HTMLElement;
  private key = '';

  constructor(
    private readonly statsCache: ItemStatsCache,
    private readonly inventory: Inventory,
    emptyText: string,
  ) {
    this.rarity = h('div', { class: 'sw-inv-d-rarity sw-num' });
    this.name = h('div', { class: 'sw-inv-d-name' });
    this.sub = new TextSlot(h('div', { class: 'sw-inv-d-sub' }));
    this.flags = new TextSlot(h('div', { class: 'sw-inv-d-flags' }));
    this.price = new TextSlot(h('div', { class: 'sw-hub-d-price sw-num' }));
    this.compare = new TextSlot(h('div', { class: 'sw-inv-d-compare' }));
    this.stats = new CompareTable('sw-cmp sw-inv-d-stats');
    this.element = h('div', { class: 'sw-inv-d-element' });
    this.affixes = h('ul', { class: 'sw-inv-d-affixes' });
    this.quirk = h('div', { class: 'sw-inv-d-quirk' });
    this.emptyEl = h('div', { class: 'sw-inv-d-empty', text: emptyText });
    this.body = h('div', { class: 'sw-inv-d-body' }, [
      h('div', { class: 'sw-item-head' }, [this.rarity, this.name, this.sub.el as HTMLElement]),
      this.flags.el as HTMLElement,
      this.price.el as HTMLElement,
      this.compare.el as HTMLElement,
      this.stats.root,
      this.element,
      this.affixes,
      this.quirk,
    ]);
    this.actions = h('div', { class: 'sw-inv-d-actions' });
    this.root = h('aside', { class: 'sw-inv-detail sw-hub-detail' }, [this.emptyEl, this.body, this.actions]);
  }

  /** 顯示物品（null = 空）；key 相同時不重畫（數值、比較只依物品與目前裝備）。priceText 顯示在名稱下方。 */
  show(item: Readonly<GearItem> | null, priceText: string, key: string): void {
    const k = `${item?.uid ?? ''}|${item?.locked}|${item?.junk}|${priceText}|${key}`;
    if (k === this.key) return;
    this.key = k;
    this.body.hidden = !item;
    this.emptyEl.hidden = Boolean(item);
    if (!item) return;
    const tint = rarityTextColor(item.rarity);
    const r = RARITIES[item.rarity];
    this.rarity.style.color = tint;
    this.name.style.color = tint;
    this.rarity.replaceChildren(rarityMark(item.rarity), ` ${r.name} · Lv ${item.itemLevel}`);
    this.name.textContent = item.name;
    this.body.style.setProperty('--r', r.color);
    const flags: string[] = [];
    if (item.locked) flags.push(t('inv.flag.locked'));
    if (item.junk) flags.push(t('inv.flag.junk'));
    this.flags.set(flags.join(' · '));
    this.price.set(priceText);
    const inv = this.inventory;
    if (isWeaponItem(item)) {
      const s = this.statsCache.ofItem(item).summary;
      this.sub.set(`${WEAPON_TYPES[item.archetype].name} · ${MANUFACTURERS[item.manufacturer].name}`);
      const slot = inv.activeSlot;
      const target = this.statsCache.of(inv.slotItem(slot), inv.slotDef(slot));
      this.compare.set(t('inv.compare.vs', { slot: slot + 1, name: inv.slotDef(slot)?.name ?? t('inv.emptySlot') }));
      this.stats.set(statCells(s, target ? target.summary : null));
      if (s.element) {
        const e = ELEMENTS[s.element];
        this.element.replaceChildren(`${t('loot.card.element')}：`, ...elementLine(s.element, e.name, `${e.status}：${e.statusText}`));
        this.element.style.color = readableTint(e.color);
      }
      this.element.hidden = !s.element;
      this.affixes.replaceChildren(...s.affixes.map((line) => h('li', { text: line })));
      this.affixes.hidden = s.affixes.length === 0;
      this.quirk.textContent = s.quirk ? t('loot.card.quirk', { name: s.quirk }) : '';
      this.quirk.hidden = !s.quirk;
    } else if (isModuleItem(item)) {
      const type = MODULE_TYPES[item.slot];
      this.sub.set(`${type.name} · ${type.description}`);
      const other = inv.moduleAt(item.slot);
      const same = other?.uid === item.uid;
      this.compare.set(same ? t('inv.compare.moduleSelf') : other ? t('inv.compare.module', { name: other.name }) : t('inv.compare.moduleNone', { slot: type.name }));
      const summary = summarizeModule(item);
      this.stats.set(moduleStatCells(item, same ? null : other, summary));
      this.element.hidden = true;
      this.quirk.hidden = true;
      this.affixes.replaceChildren(...effectItems(summary));
      this.affixes.hidden = !summary.variant && summary.affixes.length === 0;
    }
  }

  setActions(buttons: readonly HTMLElement[]): void {
    this.actions.replaceChildren(...buttons);
  }

  invalidate(): void {
    this.key = '';
  }
}

/** 標頭的晶幣與容量：每畫面比較，改變時才寫。 */
export function walletView(): { root: HTMLElement; credits: TextSlot } {
  const credits = new TextSlot(h('span', { class: 'sw-num' }));
  const root = h('span', { class: 'sw-inv-wallet' }, [h('span', { class: 'sw-inv-credits' }, [t('inv.credits'), ' ', credits.el as HTMLElement])]);
  return { root, credits };
}

/** 關閉按鈕（主要按鈕、不出聲；關閉音效由模式切換播放）。 */
export function closeButton(label: string, onClick: () => void): HTMLButtonElement {
  return button(label, () => onClick(), { variant: 'primary', sound: 'none', class: 'sw-inv-close' });
}
