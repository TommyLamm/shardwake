// 背包畫面（M2-05；選單根畫面 'inventory'，遊戲以暫停原因 'inventory' 暫停時顯示）。
//
// 版面：左側武器欄（5 欄，點擊設為比較與裝備的目標欄）與模組欄（M2-06：護盾、推進器、抓鉤）；中間分類頁籤、排序、篩選與物品格子；
// 右側物品詳細（數值條 + 與目標欄武器的 ± 比較、元素、詞綴、怪癖）與操作（裝備、卸下、鎖定、標記垃圾、分解）；
// 下方一鍵分解所有垃圾與操作提示。
//
// 操作（全部可以只用滑鼠完成）：
// - 左鍵點格子：選取並與目標欄比較；雙擊格子：裝備到目標欄；右鍵點格子：標記／取消垃圾。
// - 模組（M2-06）：選取時與同一模組欄的模組比較，並預覽裝備後的最終數值（例如 Dash 充能 2 → 3）；雙擊裝備到自己的模組欄。
// - 點武器欄：設為目標欄並顯示該欄的武器。
// - 按住比較鍵（預設 Z）或按「詳細數值」：顯示爆發／持續 DPS 與各防禦層的擊殺時間。
// - 背包鍵（預設 Tab／I）或「關閉」：回到遊玩（重新鎖定滑鼠；瀏覽器拒絕時改顯示暫停選單，點擊即可繼續）。Esc：暫停選單。
//
// DOM 只在內容改變時更新：格子在背包版本、查詢、目標欄改變時重建；詳細在選取、版本、目標欄、詳細模式改變時重畫。
import { elementLine, icon } from '@/ui/icons';
import { ELEMENTS, ELEMENT_IDS } from '@/combat/DamagePipeline';
import type { GameStorage } from '@/core/Storage';
import { t } from '@/i18n';
import type { Action } from '@/input/Actions';
import type { Bindings } from '@/input/Bindings';
import {
  INVENTORY_CATEGORIES,
  INVENTORY_SORTS,
  MARK_FILTERS,
  defaultQuery,
  queryItems,
  sanitizeQuery,
  type Inventory,
  type InventoryCategory,
  type InventoryDenied,
  type InventoryQuery,
  type InventoryResult,
} from '@/inventory/Inventory';
import type { GearPreviewRow } from '@/gear/GearSystem';
import { moduleScore, summarizeModule, variantNumbers } from '@/gear/ModuleGenerator';
import { isModuleItem, isWeaponItem, type GearItem, type ModuleItem } from '@/gear/ModuleItem';
import { MODULE_SLOT_IDS, MODULE_TYPES, isModuleSlotId, moduleVariant, type ModuleSlotId } from '@/gear/ModuleTables';
import type { ItemInstance } from '@/loot/ItemInstance';
import { MANUFACTURERS } from '@/loot/tables/manufacturers';
import { RARITIES, RARITY_IDS, type RarityId } from '@/loot/tables/rarity';
import { ARCHETYPE_IDS, WEAPON_TYPES } from '@/loot/tables/weaponTypes';
import { ClassSlot, TextSlot, h } from '@/ui/dom';
import { CompareTable, RARITY_SHORT, rarityMark, rarityTextColor } from '@/ui/inventory/itemView';
import { ttkTargetsText } from '@/inventory/InventoryConfig';
import { detailCells, statCells, type ItemStats, type ItemStatsCache } from '@/ui/inventory/itemStats';
import { effectItems, moduleStatCells, previewCells } from '@/ui/inventory/moduleView';
import type { Menu, MenuScreen } from '@/ui/menu/Menu';
import { Tabs, button } from '@/ui/menu/parts';
import { readableTint } from '@/ui/readability';
import { AMMO_CONFIG, weaponPoolOf } from '@/weapons/AmmoPools';
import type { WeaponDef } from '@/weapons/WeaponDef';

/** 背包介面的偏好（shardwake:inventory:v1）。 */
export const INVENTORY_PREFS_KEY = 'inventory:v1';

interface Prefs {
  query: InventoryQuery;
  detail: boolean;
  /** 上次關閉背包的時間（之後取得的物品標「新」）。 */
  seenAt: number;
}

export interface InventoryScreenOptions {
  inventory: Inventory;
  bindings: Bindings;
  stats: ItemStatsCache;
  /** 偏好的儲存（排序、篩選、詳細模式、上次查看時間）；null = 不保存。 */
  storage?: GameStorage | null;
  /** 關閉背包並回到遊玩（重新鎖定滑鼠）。必須在使用者操作（按鍵、點擊）的事件中同步呼叫。 */
  close(): void;
  /** 改成一般暫停選單（Esc）。 */
  toPause(): void;
  /** 開啟技能樹（M5-01；省略時不顯示按鈕）。 */
  toSkills?(): void;
  now?: () => number;
  win?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  /** 模組換到 slot 後的最終數值預覽（M2-06；省略時不顯示預覽）。 */
  previewModule?: (slot: ModuleSlotId, item: ModuleItem | null) => GearPreviewRow[];
}

/** 選取：背包、武器欄或模組欄的物品（uid），武器欄的 M1 原型（slot:N），或空的模組欄（mod:<欄>）。 */
type Selection = string | null;

interface TileView {
  el: HTMLButtonElement;
  selected: ClassSlot;
}

interface SlotView {
  el: HTMLButtonElement;
  key: TextSlot;
  name: TextSlot;
  sub: TextSlot;
  mark: HTMLElement;
  target: ClassSlot;
  active: ClassSlot;
  selected: ClassSlot;
}

const DENIED_KEY: Record<InventoryDenied, 'inv.denied.missing' | 'inv.denied.locked' | 'inv.denied.equipped' | 'inv.denied.full' | 'inv.denied.slot' | 'inv.denied.invalid' | 'inv.denied.same'> = {
  missing: 'inv.denied.missing',
  locked: 'inv.denied.locked',
  equipped: 'inv.denied.equipped',
  full: 'inv.denied.full',
  slot: 'inv.denied.slot',
  invalid: 'inv.denied.invalid',
  same: 'inv.denied.same',
};

export class InventoryScreen implements MenuScreen {
  readonly id = 'inventory';
  private readonly inv: Inventory;
  private readonly now: () => number;
  private readonly win: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  private menu: Menu | null = null;
  private prefs: Prefs;
  private selection: Selection = null;
  /** 比較與裝備的目標武器欄。 */
  targetSlot = 0;
  private compareHeld = false;
  private confirm: { id: string; until: number } | null = null;
  private flash: { text: string; tone: 'good' | 'warn' | ''; until: number } | null = null;
  private seenAtOpen = 0;
  /** 開啟的時間（performance.now）：開啟背包的那個 keydown 不會再被當成關閉（事件目標是 window 時派送順序不固定）。 */
  private shownStamp = 0;
  /** 最近一次開啟（onShow 到第一次畫完）的耗時（ms；自動化測試讀取）。 */
  lastOpenMs = 0;
  /** 目前格子中顯示的物品（依排序與篩選；測試讀取）。 */
  visible: GearItem[] = [];

  // DOM
  private root: HTMLElement | null = null;
  private grid!: HTMLElement;
  private empty!: HTMLElement;
  private tabs!: Tabs;
  private sortSelect!: HTMLSelectElement;
  private typeSelect!: HTMLSelectElement;
  private elementSelect!: HTMLSelectElement;
  private markSelect!: HTMLSelectElement;
  private readonly rarityChips = new Map<RarityId, ClassSlot>();
  private readonly tiles = new Map<string, TileView>();
  private readonly slots: SlotView[] = [];
  private readonly moduleSlots = new Map<ModuleSlotId, SlotView>();
  private moduleSelect!: HTMLSelectElement;
  private typeField!: HTMLElement;
  private elementField!: HTMLElement;
  private moduleField!: HTMLElement;
  private dPreviewWrap!: HTMLElement;
  private dPreview!: CompareTable;
  private dPreviewTitle!: HTMLElement;
  private countText!: TextSlot;
  private fullSlot!: ClassSlot;
  private creditsText!: TextSlot;
  private shardsText!: TextSlot;
  private closeBtn!: HTMLButtonElement;
  private junkBtn!: HTMLButtonElement;
  private flashText!: TextSlot;
  private flashEl!: HTMLElement;
  private hintText!: TextSlot;
  // 詳細
  private detail!: HTMLElement;
  private detailEmpty!: HTMLElement;
  private dRarity!: HTMLElement;
  private dName!: HTMLElement;
  private dSub!: TextSlot;
  private dFlags!: TextSlot;
  private dCompare!: TextSlot;
  private dStats!: CompareTable;
  private dDetail!: CompareTable;
  private dDetailWrap!: HTMLElement;
  private dDetailNote!: TextSlot;
  private dElement!: HTMLElement;
  private dAmmo!: TextSlot;
  private dAffixes!: HTMLElement;
  private dQuirk!: HTMLElement;
  private dActions!: HTMLElement;
  private detailToggle!: HTMLButtonElement;

  private gridKey = '';
  private loadoutKey = '';
  private detailKey = '';
  private headKey = '';
  private flashKey = '';

  constructor(private readonly options: InventoryScreenOptions) {
    this.inv = options.inventory;
    this.now = options.now ?? (() => performance.now());
    this.win = options.win ?? window;
    this.prefs = this.loadPrefs();
  }

  // ── 偏好 ──────────────────────────────────────────────

  private loadPrefs(): Prefs {
    const raw = this.options.storage?.getJSON<Record<string, unknown>>(INVENTORY_PREFS_KEY) ?? null;
    const r = raw && typeof raw === 'object' ? raw : {};
    return {
      query: sanitizeQuery(r.query),
      detail: r.detail === true,
      seenAt: typeof r.seenAt === 'number' && Number.isFinite(r.seenAt) ? r.seenAt : 0,
    };
  }

  private savePrefs(): void {
    this.options.storage?.setJSON(INVENTORY_PREFS_KEY, this.prefs);
  }

  get query(): Readonly<InventoryQuery> {
    return this.prefs.query;
  }

  /** 設定查詢（部分欄位）；測試與介面使用。 */
  setQuery(patch: Partial<InventoryQuery>): void {
    this.prefs.query = sanitizeQuery({ ...this.prefs.query, ...patch });
    this.savePrefs();
    this.syncFilterControls();
  }

  get detailMode(): boolean {
    return this.prefs.detail || this.compareHeld;
  }

  get selectedUid(): string | null {
    return this.selection && !this.selection.startsWith('slot:') && !this.selection.startsWith('mod:') ? this.selection : null;
  }

  // ── MenuScreen ────────────────────────────────────────

  build(menu: Menu): HTMLElement {
    this.menu = menu;
    // 標頭
    this.countText = new TextSlot(h('span', { class: 'sw-inv-count sw-num' }));
    this.fullSlot = new ClassSlot(this.countText.el, 'is-full');
    this.creditsText = new TextSlot(h('span', { class: 'sw-num' }));
    this.shardsText = new TextSlot(h('span', { class: 'sw-num' }));
    this.closeBtn = button(t('inv.close', { key: this.keyLabel('inventory') }), () => this.options.close(), {
      variant: 'primary',
      sound: 'none',
      class: 'sw-inv-close',
    });
    const head = h('header', { class: 'sw-inv-head' }, [
      h('h2', { class: 'sw-screen-title', text: t('inv.title') }),
      h('span', { class: 'sw-inv-cap' }, [h('span', { class: 'sw-inv-cap-label', text: t('inv.capacity') }), this.countText.el as HTMLElement]),
      h('span', { class: 'sw-inv-wallet' }, [
        h('span', { class: 'sw-inv-credits' }, [t('inv.credits'), ' ', this.creditsText.el as HTMLElement]),
        h('span', { class: 'sw-inv-shards' }, [t('inv.shards'), ' ', this.shardsText.el as HTMLElement]),
      ]),
      this.options.toSkills ? button(t('skills.open'), () => this.options.toSkills?.(), { variant: 'ghost', class: 'sw-inv-skills' }) : null,
      this.closeBtn,
    ]);

    // 左：武器欄與模組欄
    const loadout = h('aside', { class: 'sw-inv-loadout' }, [h('h3', { class: 'sw-inv-h', text: t('inv.weapons') })]);
    for (let i = 0; i < this.inv.slotCount; i++) loadout.append(this.buildSlot(i));
    loadout.append(h('h3', { class: 'sw-inv-h', text: t('inv.modules') }));
    for (const slot of MODULE_SLOT_IDS) loadout.append(this.buildModuleSlot(slot));
    loadout.append(h('p', { class: 'sw-inv-tip', text: t('inv.tip.slots') }));

    // 中：頁籤、排序與篩選、格子
    this.tabs = new Tabs(
      INVENTORY_CATEGORIES.map((c) => ({ id: c, label: t(`inv.cat.${c}`) })),
      (id) => this.setQuery({ category: id as InventoryCategory }),
      this.prefs.query.category,
    );
    this.sortSelect = this.makeSelect(
      INVENTORY_SORTS.map((s) => [s, t(`inv.sort.${s}`)]),
      (v) => this.setQuery({ sort: v as InventoryQuery['sort'] }),
      'sort',
    );
    this.typeSelect = this.makeSelect(
      [['all', t('inv.filter.allTypes')], ...ARCHETYPE_IDS.map((a) => [a, WEAPON_TYPES[a].name] as [string, string])],
      (v) => this.setQuery({ archetype: v as InventoryQuery['archetype'] }),
      'type',
    );
    this.elementSelect = this.makeSelect(
      [['all', t('inv.filter.allElements')], ['kinetic', t('inv.filter.kinetic')], ...ELEMENT_IDS.map((e) => [e, ELEMENTS[e].name] as [string, string])],
      (v) => this.setQuery({ element: v as InventoryQuery['element'] }),
      'element',
    );
    this.moduleSelect = this.makeSelect(
      [['all', t('inv.filter.allModules')], ...MODULE_SLOT_IDS.map((m) => [m, MODULE_TYPES[m].name] as [string, string])],
      (v) => this.setQuery({ moduleSlot: v as InventoryQuery['moduleSlot'] }),
      'module',
    );
    this.markSelect = this.makeSelect(
      MARK_FILTERS.map((m) => [m, t(`inv.mark.${m}`)]),
      (v) => this.setQuery({ mark: v as InventoryQuery['mark'] }),
      'mark',
    );
    const chips = h('div', { class: 'sw-inv-chips', attrs: { role: 'group', 'aria-label': t('inv.filter.rarity') } });
    for (const r of RARITY_IDS) {
      const chip = button('', () => this.toggleRarity(r), { class: 'sw-inv-chip', variant: 'ghost' });
      chip.dataset.rarity = r;
      chip.style.setProperty('--r', RARITIES[r].color);
      chip.title = t('inv.filter.rarityChip', { name: RARITIES[r].name });
      chip.append(rarityMark(r), h('span', { text: RARITIES[r].name }));
      chips.append(chip);
      this.rarityChips.set(r, new ClassSlot(chip, 'is-on'));
    }
    const reset = button(t('inv.filter.reset'), () => this.setQuery({ ...defaultQuery(), sort: this.prefs.query.sort, category: this.prefs.query.category }), {
      variant: 'ghost',
      class: 'sw-inv-reset',
    });
    const tools = h('div', { class: 'sw-inv-tools' }, [
      h('label', { class: 'sw-inv-field' }, [h('span', { text: t('inv.sort') }), this.sortSelect]),
      (this.typeField = h('label', { class: 'sw-inv-field' }, [h('span', { text: t('inv.filter.type') }), this.typeSelect])),
      (this.elementField = h('label', { class: 'sw-inv-field' }, [h('span', { text: t('inv.filter.element') }), this.elementSelect])),
      (this.moduleField = h('label', { class: 'sw-inv-field' }, [h('span', { text: t('inv.filter.module') }), this.moduleSelect])),
      h('label', { class: 'sw-inv-field' }, [h('span', { text: t('inv.filter.mark') }), this.markSelect]),
      chips,
      reset,
    ]);
    this.grid = h('div', { class: 'sw-inv-grid', attrs: { role: 'listbox', tabindex: '-1', 'aria-label': t('inv.title') }, dataset: { autofocus: '' } });
    this.grid.addEventListener('click', this.onGridClick);
    this.grid.addEventListener('dblclick', this.onGridDblClick);
    this.grid.addEventListener('contextmenu', this.onGridContext);
    this.empty = h('div', { class: 'sw-inv-empty' });
    const main = h('div', { class: 'sw-inv-main' }, [this.tabs.root, tools, h('div', { class: 'sw-inv-scroll' }, [this.grid, this.empty])]);

    // 右：物品詳細
    this.dRarity = h('div', { class: 'sw-inv-d-rarity sw-num' });
    this.dName = h('div', { class: 'sw-inv-d-name' });
    this.dSub = new TextSlot(h('div', { class: 'sw-inv-d-sub' }));
    this.dFlags = new TextSlot(h('div', { class: 'sw-inv-d-flags' }));
    this.dCompare = new TextSlot(h('div', { class: 'sw-inv-d-compare' }));
    this.dStats = new CompareTable('sw-cmp sw-inv-d-stats');
    this.dDetail = new CompareTable('sw-cmp sw-inv-d-detail');
    this.dPreview = new CompareTable('sw-cmp sw-inv-d-preview');
    this.dPreviewTitle = h('div', { class: 'sw-inv-h', text: t('inv.preview.title') });
    this.dPreviewWrap = h('div', { class: 'sw-inv-d-previewwrap' }, [this.dPreviewTitle, this.dPreview.root]);
    this.dDetailNote = new TextSlot(h('p', { class: 'sw-inv-d-note' }));
    this.dDetailWrap = h('div', { class: 'sw-inv-d-detailwrap' }, [
      h('div', { class: 'sw-inv-h', text: t('inv.detail.title') }),
      this.dDetail.root,
      this.dDetailNote.el as HTMLElement,
    ]);
    this.dElement = h('div', { class: 'sw-inv-d-element' });
    this.dAmmo = new TextSlot(h('div', { class: 'sw-inv-d-ammo' }));
    this.dAffixes = h('ul', { class: 'sw-inv-d-affixes' });
    this.dQuirk = h('div', { class: 'sw-inv-d-quirk' });
    this.dActions = h('div', { class: 'sw-inv-d-actions' });
    this.detailToggle = button('', () => {
      this.prefs.detail = !this.prefs.detail;
      this.savePrefs();
    }, { variant: 'ghost', class: 'sw-inv-detail-toggle' });
    this.detailEmpty = h('div', { class: 'sw-inv-d-empty', text: t('inv.detail.empty') });
    this.detail = h('div', { class: 'sw-inv-d-body' }, [
      h('div', { class: 'sw-item-head' }, [this.dRarity, this.dName, this.dSub.el as HTMLElement]),
      this.dFlags.el as HTMLElement,
      this.dCompare.el as HTMLElement,
      this.dStats.root,
      this.dPreviewWrap,
      this.detailToggle,
      this.dDetailWrap,
      this.dElement,
      this.dAmmo.el as HTMLElement,
      this.dAffixes,
      this.dQuirk,
    ]);
    const detail = h('aside', { class: 'sw-inv-detail' }, [this.detailEmpty, this.detail, this.dActions]);

    // 下：一鍵分解垃圾、提示、訊息
    this.junkBtn = button('', () => this.salvageJunk(), { class: 'sw-inv-junk-all', sound: 'none' });
    this.flashEl = h('span', { class: 'sw-inv-flash', attrs: { role: 'status' } });
    this.flashText = new TextSlot(this.flashEl);
    this.hintText = new TextSlot(h('span', { class: 'sw-inv-hint' }));
    const foot = h('footer', { class: 'sw-inv-foot' }, [this.hintText.el as HTMLElement, this.flashEl, this.junkBtn]);

    this.root = h('section', { class: 'sw-panel sw-inv' }, [head, h('div', { class: 'sw-inv-body' }, [loadout, main, detail]), foot]);
    this.syncFilterControls();
    return this.root;
  }

  onShow(): void {
    const t0 = this.now();
    this.shownStamp = typeof performance !== 'undefined' ? performance.now() : 0;
    this.options.stats.clear();
    this.seenAtOpen = this.prefs.seenAt;
    this.targetSlot = Math.max(0, Math.min(this.inv.slotCount - 1, this.inv.activeSlot));
    this.compareHeld = false;
    this.confirm = null;
    this.flash = null;
    this.gridKey = this.loadoutKey = this.detailKey = this.headKey = this.flashKey = '';
    // 選取：保留上次的選取（還在背包裡時），否則選第一件。
    if (this.selection && !this.selection.startsWith('slot:') && !this.inv.find(this.selection)) this.selection = null;
    this.closeBtn.textContent = t('inv.close', { key: this.keyLabel('inventory') });
    this.hintText.set(this.keyLabel('compare') ? t('inv.hint', { compare: this.keyLabel('compare'), close: this.keyLabel('inventory') }) : t('inv.hintNoCompare'));
    this.syncFilterControls();
    this.win.addEventListener('keyup', this.onKeyUp as EventListener, { capture: true });
    this.win.addEventListener('blur', this.onBlur);
    this.render();
    if (!this.selection && this.visible[0]) {
      this.selection = this.visible[0].uid;
      this.render();
    }
    this.lastOpenMs = this.now() - t0;
  }

  /** 預熱：用目前的背包內容畫一次（Menu.prewarm 在隱藏狀態下強制版面計算）；不加監聽、不改偏好。 */
  prewarm(): void {
    if (!this.root) return;
    this.gridKey = this.loadoutKey = this.detailKey = this.headKey = this.flashKey = '';
    this.render();
    // 下次開啟會重新建立內容（清快取、重新比較）。
    this.gridKey = this.loadoutKey = this.detailKey = this.headKey = this.flashKey = '';
  }

  onHide(): void {
    this.win.removeEventListener('keyup', this.onKeyUp as EventListener, { capture: true });
    this.win.removeEventListener('blur', this.onBlur);
    this.compareHeld = false;
    this.prefs.seenAt = Date.now();
    this.savePrefs();
  }

  update(): void {
    if (!this.root) return;
    this.render();
  }

  handleKey(e: KeyboardEvent): boolean {
    const actions = this.options.bindings.actionsFor(e.code);
    // 開啟背包的同一個按鍵事件：吃掉，不要馬上又關閉。
    if (e.timeStamp > 0 && e.timeStamp <= this.shownStamp) return actions.includes('inventory');
    if (actions.includes('compare')) {
      this.compareHeld = true;
      return true;
    }
    if (actions.includes('inventory')) {
      if (!e.repeat) this.options.close();
      return true;
    }
    if (e.code === 'Escape' || e.key === 'Escape' || actions.includes('pause')) {
      if (!e.repeat) this.options.toPause();
      return true;
    }
    return false;
  }

  backdropAction(): void {
    this.options.close();
  }

  dispose(): void {
    this.win.removeEventListener('keyup', this.onKeyUp as EventListener, { capture: true });
    this.win.removeEventListener('blur', this.onBlur);
  }

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (this.options.bindings.actionsFor(e.code).includes('compare')) this.compareHeld = false;
  };

  private readonly onBlur = (): void => {
    this.compareHeld = false;
  };

  // ── 操作（公開給自動化測試）────────────────────────────

  /** 選取物品（uid）或武器欄的原型（slot:N）。 */
  select(sel: Selection): void {
    if (sel !== this.selection) this.confirm = null;
    this.selection = sel;
  }

  /** 設定目標武器欄。 */
  setTarget(slot: number): void {
    if (slot < 0 || slot >= this.inv.slotCount) return;
    this.targetSlot = slot;
  }

  /** 選取的物品裝備到目標欄（模組：裝備到自己的模組欄）。 */
  equipSelected(slot = this.targetSlot): InventoryResult | null {
    const uid = this.selectedUid;
    if (!uid) return null;
    const item = this.inv.find(uid);
    if (isModuleItem(item)) {
      const r = this.inv.equipModule(uid);
      if (r.ok) {
        this.menu?.sound('ui.confirm');
        this.say(t('inv.msg.equippedModule', { name: item.name, slot: MODULE_TYPES[item.slot].name }), 'good');
      } else this.denied(r);
      return r;
    }
    const r = this.inv.equip(uid, slot);
    if (r.ok) {
      this.menu?.sound('ui.confirm');
      this.say(t('inv.msg.equipped', { name: item?.name ?? '', slot: slot + 1 }), 'good');
    } else this.denied(r);
    return r;
  }

  unequipSlot(slot: number): InventoryResult {
    const item = this.inv.slotItem(slot);
    const r = this.inv.unequip(slot);
    if (r.ok) {
      this.say(t('inv.msg.unequipped', { name: item?.name ?? '', slot: slot + 1 }), 'good');
      if (item) this.selection = item.uid;
    } else this.denied(r);
    return r;
  }

  /** 卸下模組欄的模組（放回背包）。 */
  unequipModuleSlot(slot: ModuleSlotId): InventoryResult {
    const item = this.inv.moduleAt(slot);
    const r = this.inv.unequipModule(slot);
    if (r.ok) {
      this.say(t('inv.msg.unequippedModule', { name: item?.name ?? '', slot: MODULE_TYPES[slot].name }), 'good');
      if (item) this.selection = item.uid;
    } else this.denied(r);
    return r;
  }

  toggleLock(uid: string | null = this.selectedUid): InventoryResult | null {
    if (!uid) return null;
    const r = this.inv.toggleLock(uid);
    if (!r.ok) this.denied(r);
    this.confirm = null;
    return r;
  }

  toggleJunk(uid: string | null = this.selectedUid): InventoryResult | null {
    if (!uid) return null;
    const r = this.inv.toggleJunk(uid);
    if (!r.ok) this.denied(r);
    this.confirm = null;
    return r;
  }

  /** 分解選取的物品（需要確認時第一次只進入確認狀態，回傳 null）。 */
  salvageSelected(): InventoryResult | null {
    const uid = this.selectedUid;
    if (!uid) return null;
    const item = this.inv.find(uid);
    if (!item) return null;
    const block = this.inv.salvageBlock(uid);
    if (block) {
      const r: InventoryResult = { ok: false, reason: block };
      this.denied(r);
      return r;
    }
    const id = `salvage:${uid}`;
    if (this.inv.needsConfirm(item) && !this.armed(id)) {
      this.confirm = { id, until: this.now() + this.inv.config.confirmWindow * 1000 };
      return null;
    }
    // 分解後選取同一位置的下一件（連續整理）。
    const idx = this.visible.findIndex((it) => it.uid === uid);
    const r = this.inv.salvage(uid);
    this.confirm = null;
    if (r.ok) {
      this.menu?.sound('ui.confirm');
      this.say(t('inv.msg.salvaged', { name: item.name, shards: r.shards ?? 0 }), 'good');
      const next = this.visible.filter((it) => it.uid !== uid)[Math.max(0, idx)] ?? null;
      this.selection = next ? next.uid : null;
    } else this.denied(r);
    return r;
  }

  /** 一鍵分解所有垃圾（第一次只進入確認狀態，回傳 null）。 */
  salvageJunk(): InventoryResult | null {
    const junk = this.inv.junkItems();
    if (junk.length === 0) {
      this.say(t('inv.msg.noJunk'), 'warn');
      return null;
    }
    if (!this.armed('junk')) {
      this.confirm = { id: 'junk', until: this.now() + this.inv.config.confirmWindow * 1000 };
      return null;
    }
    const r = this.inv.salvageJunk();
    this.confirm = null;
    if (r.ok) {
      this.menu?.sound('ui.confirm');
      this.say(t('inv.msg.salvagedJunk', { count: r.count ?? 0, shards: r.shards ?? 0 }), 'good');
      if (this.selectedUid && !this.inv.find(this.selectedUid)) this.selection = null;
    } else this.denied(r);
    return r;
  }

  private toggleRarity(r: RarityId): void {
    const set = new Set(this.prefs.query.rarities);
    if (set.has(r)) set.delete(r);
    else set.add(r);
    this.setQuery({ rarities: RARITY_IDS.filter((id) => set.has(id)) });
  }

  private armed(id: string): boolean {
    return this.confirm !== null && this.confirm.id === id && this.now() < this.confirm.until;
  }

  private say(text: string, tone: 'good' | 'warn' | '' = ''): void {
    this.flash = { text, tone, until: this.now() + 3500 };
  }

  private denied(r: InventoryResult): void {
    if (!r.ok) {
      this.say(t(DENIED_KEY[r.reason], { capacity: this.inv.capacity }), 'warn');
      this.menu?.sound('ui.back');
    }
  }

  private keyLabel(action: Action): string {
    if (action === 'inventory') return this.options.bindings.menuLabelFor(action) || t('menu.clickClose');
    if (action === 'compare') return this.options.bindings.menuLabelFor(action);
    return this.options.bindings.labelFor(action);
  }

  // ── DOM 事件 ──────────────────────────────────────────

  private tileUid(e: Event): string | null {
    const tile = (e.target as Element | null)?.closest<HTMLElement>('.sw-inv-tile');
    return tile?.dataset.uid ?? null;
  }

  private readonly onGridClick = (e: MouseEvent): void => {
    const uid = this.tileUid(e);
    if (uid) this.select(uid);
  };

  private readonly onGridDblClick = (e: MouseEvent): void => {
    const uid = this.tileUid(e);
    if (!uid) return;
    this.select(uid);
    this.equipSelected();
  };

  private readonly onGridContext = (e: MouseEvent): void => {
    e.preventDefault();
    const uid = this.tileUid(e);
    if (!uid) return;
    this.select(uid);
    this.toggleJunk(uid);
  };

  // ── 建立 DOM ──────────────────────────────────────────

  private makeSelect(options: [string, string][], onChange: (v: string) => void, name: string): HTMLSelectElement {
    const el = h('select', { class: 'sw-select sw-inv-select', dataset: { filter: name } });
    for (const [value, label] of options) el.append(h('option', { text: label, attrs: { value } }));
    el.addEventListener('change', () => onChange(el.value));
    return el;
  }

  private buildSlot(i: number): HTMLElement {
    const key = new TextSlot(h('span', { class: 'sw-inv-slot-key sw-num' }));
    const mark = h('span', { class: 'sw-inv-slot-mark' });
    const name = new TextSlot(h('span', { class: 'sw-inv-slot-name' }));
    const sub = new TextSlot(h('span', { class: 'sw-inv-slot-sub' }));
    const el = button('', () => {
      this.setTarget(i);
      const item = this.inv.slotItem(i);
      this.select(item ? item.uid : `slot:${i}`);
    }, { class: 'sw-inv-slot', variant: 'ghost' });
    el.dataset.slot = String(i);
    el.append(key.el as HTMLElement, mark, name.el as HTMLElement, sub.el as HTMLElement);
    this.slots.push({
      el,
      key,
      name,
      sub,
      mark,
      target: new ClassSlot(el, 'is-target'),
      active: new ClassSlot(el, 'is-active-slot'),
      selected: new ClassSlot(el, 'is-selected'),
    });
    return el;
  }

  private buildModuleSlot(slot: ModuleSlotId): HTMLElement {
    const key = new TextSlot(h('span', { class: 'sw-inv-slot-key' }));
    const mark = h('span', { class: 'sw-inv-slot-mark' });
    const name = new TextSlot(h('span', { class: 'sw-inv-slot-name' }));
    const sub = new TextSlot(h('span', { class: 'sw-inv-slot-sub' }));
    const el = button('', () => {
      const item = this.inv.moduleAt(slot);
      this.select(item ? item.uid : `mod:${slot}`);
    }, { class: 'sw-inv-slot sw-inv-mslot', variant: 'ghost' });
    el.dataset.module = slot;
    el.append(key.el as HTMLElement, mark, name.el as HTMLElement, sub.el as HTMLElement);
    this.moduleSlots.set(slot, {
      el,
      key,
      name,
      sub,
      mark,
      target: new ClassSlot(el, 'is-target'),
      active: new ClassSlot(el, 'is-active-slot'),
      selected: new ClassSlot(el, 'is-selected'),
    });
    return el;
  }

  private syncFilterControls(): void {
    if (!this.root) return;
    const q = this.prefs.query;
    this.tabs.select(q.category);
    this.sortSelect.value = q.sort;
    this.typeSelect.value = q.archetype;
    this.elementSelect.value = q.element;
    this.markSelect.value = q.mark;
    this.moduleSelect.value = q.moduleSlot;
    // 模組頁不顯示武器的類型與元素篩選；武器頁不顯示模組欄篩選。
    this.typeField.hidden = q.category === 'module';
    this.elementField.hidden = q.category === 'module';
    this.moduleField.hidden = q.category === 'weapon';
    for (const [r, slot] of this.rarityChips) slot.set(q.rarities.includes(r));
  }

  // ── 繪製（只在內容改變時寫 DOM）──────────────────────────

  private render(): void {
    const inv = this.inv;
    const now = this.now();
    if (this.confirm && now >= this.confirm.until) this.confirm = null;
    if (this.flash && now >= this.flash.until) this.flash = null;
    const q = this.prefs.query;
    const qKey = `${q.category}|${q.sort}|${q.rarities.join(',')}|${q.archetype}|${q.element}|${q.mark}|${q.moduleSlot}`;
    const targetStats = this.targetStats();
    const targetDps = targetStats ? targetStats.estimate.sustainedDps : 0;
    const slotIds =
      Array.from({ length: inv.slotCount }, (_, i) => inv.slotDef(i)?.id ?? '-').join(',') +
      '|' +
      MODULE_SLOT_IDS.map((m) => inv.moduleAt(m)?.uid ?? '-').join(',');

    // 標頭
    const headKey = `${inv.version}|${inv.capacity}`;
    if (headKey !== this.headKey) {
      this.headKey = headKey;
      this.countText.set(`${inv.count} / ${inv.capacity}`);
      this.fullSlot.set(inv.full);
      this.creditsText.set(String(inv.credits));
      this.shardsText.set(String(inv.shards));
    }

    // 格子
    const gridKey = `${inv.version}|${qKey}|${this.targetSlot}|${slotIds}`;
    if (gridKey !== this.gridKey) {
      this.gridKey = gridKey;
      this.renderGrid(targetDps);
    }
    const sel = this.selection;
    for (const [uid, tile] of this.tiles) tile.selected.set(uid === sel);

    // 武器欄
    const loadoutKey = `${inv.version}|${slotIds}|${this.targetSlot}|${inv.activeSlot}|${sel ?? ''}`;
    if (loadoutKey !== this.loadoutKey) {
      this.loadoutKey = loadoutKey;
      this.renderLoadout();
    }

    // 詳細
    const confirmId = this.confirm?.id ?? '';
    const detailKey = `${inv.version}|${sel ?? ''}|${this.targetSlot}|${slotIds}|${this.detailMode}|${confirmId}`;
    if (detailKey !== this.detailKey) {
      this.detailKey = detailKey;
      this.renderDetail();
    }

    // 下方
    const flashKey = `${inv.version}|${this.flash?.text ?? ''}|${confirmId}`;
    if (flashKey !== this.flashKey) {
      this.flashKey = flashKey;
      this.flashText.set(this.flash?.text ?? '');
      this.flashEl.dataset.tone = this.flash?.tone ?? '';
      const junk = inv.junkItems();
      let shards = 0;
      for (const it of junk) shards += inv.salvageValue(it);
      this.junkBtn.textContent = this.armed('junk')
        ? t('inv.salvageJunkConfirm', { count: junk.length, shards })
        : t('inv.salvageJunk', { count: junk.length, shards });
      this.junkBtn.disabled = junk.length === 0;
      this.junkBtn.classList.toggle('is-armed', this.armed('junk'));
    }
  }

  private targetStats(): ItemStats | null {
    return this.options.stats.of(this.inv.slotItem(this.targetSlot), this.inv.slotDef(this.targetSlot));
  }

  private renderGrid(targetDps: number): void {
    const inv = this.inv;
    const q = this.prefs.query;
    const stats = this.options.stats;
    this.visible = queryItems(inv.items, q, {
      elementOf: (it) => stats.ofItem(it).summary.element,
      dpsOf: (it) => stats.ofItem(it).estimate.sustainedDps,
    });
    this.tiles.clear();
    const frag: HTMLElement[] = [];
    for (const it of this.visible) {
      const r = RARITIES[it.rarity];
      let better: 'up' | 'down' | 'same' = 'same';
      let typeText: string;
      let valueText: string;
      if (isWeaponItem(it)) {
        const dps = stats.ofItem(it).estimate.sustainedDps;
        better = targetDps > 0 ? (dps > targetDps * 1.005 ? 'up' : dps < targetDps * 0.995 ? 'down' : 'same') : 'same';
        typeText = WEAPON_TYPES[it.archetype].name;
        valueText = `${Math.round(dps)}`;
      } else {
        // 模組：與同一模組欄的模組比較分數（基礎擲骰平均 + 詞綴數）。
        const eq = inv.moduleAt(it.slot);
        const mine = moduleScore(it);
        const theirs = eq ? moduleScore(eq) : -1;
        better = mine > theirs + 1e-6 ? 'up' : mine < theirs - 1e-6 ? 'down' : 'same';
        typeText = MODULE_TYPES[it.slot].name;
        valueText = t('inv.tile.affixes', { count: it.affixes.filter((a) => a.id).length });
      }
      const el = h('button', {
        class: `sw-inv-tile${isModuleItem(it) ? ' is-module' : ''}`,
        attrs: { type: 'button', role: 'option', title: `${r.name} · ${it.name}` },
        dataset: { uid: it.uid, rarity: it.rarity, cmp: better, kind: it.kind },
      });
      el.style.setProperty('--r', r.color);
      el.style.setProperty('--rt', rarityTextColor(it.rarity));
      el.dataset.sound = 'none';
      const flags: HTMLElement[] = [];
      if (it.locked) flags.push(h('span', { class: 'sw-inv-flag is-lock', text: t('inv.flag.locked') }));
      if (it.junk) flags.push(h('span', { class: 'sw-inv-flag is-junk', text: t('inv.flag.junk') }));
      if (it.acquiredAt > this.seenAtOpen) flags.push(h('span', { class: 'sw-inv-flag is-new', text: t('inv.flag.new') }));
      el.append(
        h('span', { class: 'sw-inv-tile-top' }, [
          rarityMark(it.rarity),
          h('span', { class: 'sw-inv-tile-r', text: RARITY_SHORT[it.rarity] }),
          h('span', { class: 'sw-inv-tile-lv sw-num', text: `Lv${it.itemLevel}` }),
        ]),
        h('span', { class: 'sw-inv-tile-name', text: it.name }),
        h('span', { class: 'sw-inv-tile-type' }, [isModuleItem(it) ? null : icon(`gun.${it.archetype}`), typeText]),
        h('span', { class: 'sw-inv-tile-dps sw-num' }, [
          valueText,
          h('span', { class: 'sw-inv-tile-cmp' }, better === 'up' ? [icon('ui.up', '較好')] : better === 'down' ? [icon('ui.down', '較差')] : []),
        ]),
      );
      if (flags.length) el.append(h('span', { class: 'sw-inv-tile-flags' }, flags));
      this.tiles.set(it.uid, { el, selected: new ClassSlot(el, 'is-selected') });
      frag.push(el);
    }
    this.grid.replaceChildren(...frag);
    const anyModule = inv.items.some((it) => isModuleItem(it));
    const empty =
      q.category === 'module' && !anyModule
        ? t('inv.empty.modules')
        : inv.count === 0
          ? t('inv.empty.none')
          : this.visible.length === 0
            ? t('inv.empty.filtered')
            : '';
    this.empty.textContent = empty;
    this.empty.hidden = empty === '';
  }

  private renderLoadout(): void {
    const inv = this.inv;
    for (let i = 0; i < this.slots.length; i++) {
      const v = this.slots[i]!;
      const item = inv.slotItem(i);
      const def = inv.slotDef(i);
      v.key.set(this.keyLabel(`weapon${i + 1}` as Action));
      v.target.set(i === this.targetSlot);
      v.active.set(i === inv.activeSlot);
      v.selected.set(this.selection === (item ? item.uid : `slot:${i}`));
      v.mark.replaceChildren(item ? rarityMark(item.rarity) : h('span', { class: 'sw-inv-proto', text: t('inv.proto') }));
      if (item) {
        v.el.style.setProperty('--r', RARITIES[item.rarity].color);
        v.el.style.setProperty('--rt', rarityTextColor(item.rarity));
        v.el.dataset.rarity = item.rarity;
        v.name.set(item.name);
        v.sub.set(`${RARITIES[item.rarity].name} · ${WEAPON_TYPES[item.archetype].name} · Lv${item.itemLevel}`);
      } else {
        v.el.style.removeProperty('--r');
        v.el.style.removeProperty('--rt');
        delete v.el.dataset.rarity;
        v.name.set(def ? def.name : t('inv.emptySlot'));
        v.sub.set(def ? t('inv.protoSub') : '');
      }
      v.el.title = i === inv.activeSlot ? t('inv.slotActive') : '';
    }
    for (const [slot, v] of this.moduleSlots) {
      const item = inv.moduleAt(slot);
      v.key.set(t(`inv.module.short.${slot}`));
      v.selected.set(this.selection === (item ? item.uid : `mod:${slot}`));
      v.mark.replaceChildren(item ? rarityMark(item.rarity) : h('span', { class: 'sw-inv-proto', text: '—' }));
      if (item) {
        v.el.style.setProperty('--r', RARITIES[item.rarity].color);
        v.el.style.setProperty('--rt', rarityTextColor(item.rarity));
        v.el.dataset.rarity = item.rarity;
        v.name.set(item.name);
        v.sub.set(`${RARITIES[item.rarity].name} · Lv${item.itemLevel}`);
      } else {
        v.el.style.removeProperty('--r');
        v.el.style.removeProperty('--rt');
        delete v.el.dataset.rarity;
        v.name.set(MODULE_TYPES[slot].name);
        const standard = moduleVariant(slot, null);
        v.sub.set(standard ? t('inv.module.standard', { name: standard.name }) : t('inv.module.empty'));
      }
    }
  }

  private renderDetail(): void {
    const inv = this.inv;
    const sel = this.selection;
    let item: ItemInstance | null = null;
    let def: Readonly<WeaponDef> | null = null;
    let slot = -1;
    this.dPreviewWrap.hidden = true;
    if (sel?.startsWith('mod:')) {
      const m = sel.slice(4);
      if (isModuleSlotId(m)) return this.renderModuleDetail(inv.moduleAt(m), m);
    } else if (sel?.startsWith('slot:')) {
      slot = Number(sel.slice(5));
      def = inv.slotDef(slot);
      if (inv.slotItem(slot)) def = null; // 欄位已換成物品：選取失效
    } else if (sel) {
      const found = inv.find(sel);
      if (isModuleItem(found)) return this.renderModuleDetail(found, found.slot);
      item = isWeaponItem(found) ? found : null;
      if (item) slot = inv.slotOf(item.uid);
    }
    this.dStats.root.hidden = false;
    this.detailToggle.hidden = false;
    (this.dAmmo.el as HTMLElement).hidden = false;
    const stats = this.options.stats.of(item, def);
    this.detail.hidden = !stats;
    this.detailEmpty.hidden = Boolean(stats);
    this.dActions.replaceChildren();
    if (!stats) return;
    const s = stats.summary;
    // 標題
    const rarity = item ? RARITIES[item.rarity] : null;
    const tint = item ? rarityTextColor(item.rarity) : 'var(--sw-text)';
    this.dRarity.style.color = tint;
    this.dName.style.color = tint;
    this.dRarity.replaceChildren(
      ...(item && rarity ? [rarityMark(item.rarity), ` ${rarity.name} · Lv ${item.itemLevel}`] : [t('inv.protoTitle')]),
    );
    this.dName.textContent = item ? item.name : (def?.name ?? '');
    this.detail.style.setProperty('--r', item ? RARITIES[item.rarity].color : '#9a9487');
    const type = item ? WEAPON_TYPES[item.archetype].name : (WEAPON_TYPES[stats.def.archetype as keyof typeof WEAPON_TYPES]?.name ?? stats.def.archetype);
    this.dSub.set(item ? `${type} · ${MANUFACTURERS[item.manufacturer].name}` : type);
    const flags: string[] = [];
    if (slot >= 0) flags.push(t('inv.inSlot', { slot: slot + 1 }));
    if (item?.locked) flags.push(t('inv.flag.locked'));
    if (item?.junk) flags.push(t('inv.flag.junk'));
    this.dFlags.set(flags.join(' · '));
    // 比較對象：目標欄（本身就是目標欄時不比較）。
    const target = slot === this.targetSlot ? null : this.targetStats();
    const targetName = inv.slotDef(this.targetSlot)?.name ?? t('inv.emptySlot');
    this.dCompare.set(
      slot === this.targetSlot ? t('inv.compare.self', { slot: this.targetSlot + 1 }) : t('inv.compare.vs', { slot: this.targetSlot + 1, name: targetName }),
    );
    this.dStats.set(statCells(s, target ? target.summary : null));
    const detailOn = this.detailMode;
    this.dDetailWrap.hidden = !detailOn;
    if (detailOn) {
      this.dDetail.set(detailCells(stats.estimate, target ? target.estimate : null, inv.config));
      this.dDetailNote.set(t('inv.detail.note', { targets: ttkTargetsText(inv.config.ttkTargets) }));
    }
    const compare = this.keyLabel('compare');
    this.detailToggle.textContent = this.prefs.detail ? t('inv.detail.hide') : compare ? t('inv.detail.show', { key: compare }) : t('inv.detail.button');
    this.detailToggle.classList.toggle('is-on', this.prefs.detail);
    // 元素、備彈、詞綴、怪癖
    if (s.element) {
      const e = ELEMENTS[s.element];
      this.dElement.replaceChildren(`${t('loot.card.element')}：`, ...elementLine(s.element, e.name, `${e.status}：${e.statusText}`));
      this.dElement.style.color = readableTint(e.color);
    }
    this.dElement.hidden = !s.element;
    const pool = weaponPoolOf(stats.def);
    this.dAmmo.set(pool ? `${t('loot.card.ammo')}：${AMMO_CONFIG.pools[pool].name}` : t('loot.card.noAmmo'));
    this.dAffixes.replaceChildren(...s.affixes.map((line) => h('li', { text: line })));
    this.dAffixes.hidden = s.affixes.length === 0;
    this.dQuirk.textContent = s.quirk ? t('loot.card.quirk', { name: s.quirk }) : '';
    this.dQuirk.hidden = !s.quirk;

    // 操作
    const acts: HTMLElement[] = [];
    if (item && slot < 0) {
      acts.push(
        button(t('inv.act.equip', { slot: this.targetSlot + 1 }), () => this.equipSelected(), { variant: 'primary', sound: 'none', class: 'sw-inv-act-equip' }),
      );
    } else if (item && slot >= 0) {
      if (slot !== this.targetSlot)
        acts.push(button(t('inv.act.move', { slot: this.targetSlot + 1 }), () => this.equipSelected(), { variant: 'primary', sound: 'none', class: 'sw-inv-act-equip' }));
      const unequip = button(t('inv.act.unequip'), () => this.unequipSlot(slot), { class: 'sw-inv-act-unequip' });
      unequip.disabled = inv.full;
      if (inv.full) unequip.title = t('inv.denied.full', { capacity: inv.capacity });
      acts.push(unequip);
    }
    if (item) {
      const uid = item.uid;
      acts.push(button(item.locked ? t('inv.act.unlock') : t('inv.act.lock'), () => this.toggleLock(uid), { class: 'sw-inv-act-lock' }));
      if (slot < 0) {
        const junk = button(item.junk ? t('inv.act.unjunk') : t('inv.act.junk'), () => this.toggleJunk(uid), { class: 'sw-inv-act-junk' });
        junk.disabled = item.locked;
        acts.push(junk);
        const shards = inv.salvageValue(item);
        const armed = this.armed(`salvage:${uid}`);
        const sv = button(armed ? t('inv.act.salvageConfirm', { shards }) : t('inv.act.salvage', { shards }), () => this.salvageSelected(), {
          variant: 'danger',
          sound: 'none',
          class: 'sw-inv-act-salvage',
        });
        sv.disabled = item.locked;
        if (item.locked) sv.title = t('inv.denied.locked');
        sv.classList.toggle('is-armed', armed);
        acts.push(sv);
      }
    } else if (def) {
      acts.push(h('p', { class: 'sw-inv-tip', text: t('inv.protoTip') }));
    }
    this.dActions.replaceChildren(...acts);
  }

  /** 模組的詳細：基礎數值（與同一模組欄的模組比較）、裝備後的最終數值、詞綴與操作。item 為 null 時是空的模組欄。 */
  private renderModuleDetail(item: ModuleItem | null, mslot: ModuleSlotId): void {
    const inv = this.inv;
    const type = MODULE_TYPES[mslot];
    const equipped = inv.moduleAt(mslot);
    const inSlot = Boolean(item && equipped && equipped.uid === item.uid);
    this.detail.hidden = false;
    this.detailEmpty.hidden = true;
    this.dDetailWrap.hidden = true;
    this.detailToggle.hidden = true;
    this.dElement.hidden = true;
    this.dQuirk.hidden = true;
    (this.dAmmo.el as HTMLElement).hidden = true;
    const tint = item ? rarityTextColor(item.rarity) : 'var(--sw-text)';
    this.dRarity.style.color = tint;
    this.dName.style.color = tint;
    this.dRarity.replaceChildren(...(item ? [rarityMark(item.rarity), ` ${RARITIES[item.rarity].name} · Lv ${item.itemLevel}`] : [t('inv.module.emptyTitle')]));
    this.dName.textContent = item ? item.name : type.name;
    this.detail.style.setProperty('--r', item ? RARITIES[item.rarity].color : '#9a9487');
    this.dSub.set(`${type.name} · ${type.description}`);
    const flags: string[] = [];
    if (inSlot) flags.push(t('inv.inModuleSlot', { slot: type.name }));
    if (item?.locked) flags.push(t('inv.flag.locked'));
    if (item?.junk) flags.push(t('inv.flag.junk'));
    this.dFlags.set(flags.join(' · '));
    if (!item) {
      const standard = moduleVariant(mslot, null);
      this.dCompare.set(
        standard
          ? `${t('inv.module.standard', { name: standard.name })}（${variantNumbers(mslot, standard.id, 1)}）。${t('inv.module.emptyTip', { slot: type.name })}`
          : t('inv.module.emptyTip', { slot: type.name }),
      );
      this.dStats.root.hidden = true;
      this.dAffixes.hidden = true;
      this.dActions.replaceChildren();
      return;
    }
    const other = inSlot ? null : equipped;
    this.dCompare.set(inSlot ? t('inv.compare.moduleSelf') : other ? t('inv.compare.module', { name: other.name }) : t('inv.compare.moduleNone', { slot: type.name }));
    const summary = summarizeModule(item);
    this.dStats.root.hidden = false;
    this.dStats.set(moduleStatCells(item, other, summary));
    // 裝備後的最終數值（裝備中的模組：卸下後的變化）。
    const preview = this.options.previewModule?.(mslot, inSlot ? null : item) ?? [];
    this.dPreviewWrap.hidden = preview.length === 0;
    if (preview.length) {
      this.dPreviewTitle.textContent = inSlot ? t('inv.preview.unequip') : t('inv.preview.title');
      this.dPreview.set(previewCells(preview));
    }
    this.dAffixes.replaceChildren(...effectItems(summary));
    this.dAffixes.hidden = !summary.variant && summary.affixes.length === 0;
    // 操作
    const acts: HTMLElement[] = [];
    const uid = item.uid;
    if (!inSlot) {
      acts.push(button(t('inv.act.equipModule', { slot: type.name }), () => this.equipSelected(), { variant: 'primary', sound: 'none', class: 'sw-inv-act-equip' }));
    } else {
      const unequip = button(t('inv.act.unequip'), () => this.unequipModuleSlot(mslot), { class: 'sw-inv-act-unequip' });
      unequip.disabled = inv.full;
      if (inv.full) unequip.title = t('inv.denied.full', { capacity: inv.capacity });
      acts.push(unequip);
    }
    acts.push(button(item.locked ? t('inv.act.unlock') : t('inv.act.lock'), () => this.toggleLock(uid), { class: 'sw-inv-act-lock' }));
    if (!inSlot) {
      const junk = button(item.junk ? t('inv.act.unjunk') : t('inv.act.junk'), () => this.toggleJunk(uid), { class: 'sw-inv-act-junk' });
      junk.disabled = item.locked;
      acts.push(junk);
      const shards = inv.salvageValue(item);
      const armed = this.armed(`salvage:${uid}`);
      const sv = button(armed ? t('inv.act.salvageConfirm', { shards }) : t('inv.act.salvage', { shards }), () => this.salvageSelected(), {
        variant: 'danger',
        sound: 'none',
        class: 'sw-inv-act-salvage',
      });
      sv.disabled = item.locked;
      if (item.locked) sv.title = t('inv.denied.locked');
      sv.classList.toggle('is-armed', armed);
      acts.push(sv);
    }
    this.dActions.replaceChildren(...acts);
  }
}
