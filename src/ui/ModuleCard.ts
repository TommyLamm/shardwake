// 模組物品卡（M2-06）：準星指向地上的模組時，在準星右側顯示稀有度、等級、名稱、模組欄、基礎數值（與同一模組欄的模組
// 比較）、裝備後的最終數值（例如 Dash 充能 2 → 3）與詞綴。樣式沿用武器的物品卡（.sw-card）；內容只在模組、
// 比較對象或修正版本改變時重畫。
import type { GearPreviewRow } from '@/gear/GearSystem';
import { moduleEffectLines, summarizeModule } from '@/gear/ModuleGenerator';
import type { ModuleItem } from '@/gear/ModuleItem';
import { MODULE_TYPES, type ModuleSlotId } from '@/gear/ModuleTables';
import { t } from '@/i18n';
import { RARITIES } from '@/loot/tables/rarity';
import { StyleSlot, TextSlot, VisibleSlot, h } from '@/ui/dom';
import { CompareTable, rarityMark } from '@/ui/inventory/itemView';
import { moduleStatCells, previewCells } from '@/ui/inventory/moduleView';
import type { HudFrame, HudWidget } from '@/ui/Hud';
import { readableTint } from '@/ui/readability';

export interface ModuleCardFocus {
  item: ModuleItem;
  distance: number;
  inRange: boolean;
}

export interface ModuleCardOptions {
  getFocus: () => ModuleCardFocus | null;
  /** 同一模組欄目前裝備的模組。 */
  getEquipped: (slot: ModuleSlotId) => ModuleItem | null;
  /** 換上後的最終數值（省略時不顯示）。 */
  preview?: (slot: ModuleSlotId, item: ModuleItem) => GearPreviewRow[];
  /** 修正的版本（StatAggregator.revision；改變時重畫預覽）。 */
  revision?: () => number;
  fadeNear?: number;
  fadeFar?: number;
}

export class ModuleCard implements HudWidget {
  readonly id = 'moduleCard';
  readonly anchor = 'center' as const;
  readonly order = 2;
  readonly root: HTMLElement;
  private readonly visible: VisibleSlot;
  private readonly opacity: StyleSlot;
  private readonly rarity: TextSlot;
  private readonly name: TextSlot;
  private readonly sub: TextSlot;
  private readonly compare: TextSlot;
  private readonly stats = new CompareTable('sw-cmp sw-card-detail sw-card-mstats');
  private readonly preview = new CompareTable('sw-cmp sw-card-detail sw-card-preview');
  private readonly previewVisible: VisibleSlot;
  private readonly affixList: HTMLElement;
  private readonly nameEl: HTMLElement;
  private readonly rarityEl: HTMLElement;
  /** 稀有度形狀標記（M5-07）。 */
  private readonly markEl: HTMLElement;
  private lastKey = '';
  /** 測試用：最後一次顯示的模組 uid。 */
  shownUid: string | null = null;

  constructor(private readonly options: ModuleCardOptions) {
    const rarityText = h('span');
    this.markEl = rarityMark('common');
    this.rarityEl = h('div', { class: 'sw-card-rarity sw-num' }, [this.markEl, rarityText]);
    this.nameEl = h('div', { class: 'sw-card-name' });
    const subEl = h('div', { class: 'sw-card-sub' });
    const previewWrap = h('div', { class: 'sw-card-previewwrap' }, [h('div', { class: 'sw-card-sub', text: t('inv.preview.title') }), this.preview.root]);
    this.affixList = h('ul', { class: 'sw-card-affixes' });
    const compareEl = h('div', { class: 'sw-card-compare' });
    this.root = h('div', { class: 'sw-card sw-card-module sw-hud-panel' }, [
      h('div', { class: 'sw-item-head' }, [this.rarityEl, this.nameEl, subEl]),
      this.stats.root,
      previewWrap,
      this.affixList,
      compareEl,
    ]);
    this.visible = new VisibleSlot(this.root);
    this.opacity = new StyleSlot(this.root, 'opacity', (v) => v.toFixed(2), 0.02);
    this.rarity = new TextSlot(rarityText);
    this.name = new TextSlot(this.nameEl);
    this.sub = new TextSlot(subEl);
    this.compare = new TextSlot(compareEl);
    this.previewVisible = new VisibleSlot(previewWrap);
    this.visible.set(false);
  }

  update(_frame: Readonly<HudFrame>): void {
    const f = this.options.getFocus();
    if (!f) {
      this.visible.set(false);
      this.shownUid = null;
      return;
    }
    this.visible.set(true);
    this.shownUid = f.item.uid;
    const near = this.options.fadeNear ?? 3.5;
    const far = this.options.fadeFar ?? 7.5;
    const a = f.distance <= near ? 1 : Math.max(0.35, 1 - (f.distance - near) / Math.max(0.1, far - near));
    this.opacity.set(f.inRange ? 1 : a);
    const eq = this.options.getEquipped(f.item.slot);
    const key = `${f.item.uid}|${eq?.uid ?? ''}|${this.options.revision?.() ?? 0}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.fill(f.item, eq);
  }

  private fill(item: ModuleItem, eq: ModuleItem | null): void {
    const r = RARITIES[item.rarity];
    const type = MODULE_TYPES[item.slot];
    const tint = readableTint(r.color);
    this.root.style.setProperty('--sw-card-rarity', r.color);
    this.nameEl.style.color = tint;
    this.rarityEl.style.color = tint;
    this.markEl.dataset.rarity = item.rarity;
    this.rarity.set(`${r.name} · ${t('loot.card.level', { level: item.itemLevel })}`);
    this.name.set(item.name);
    this.sub.set(`${type.name} · ${type.description}`);
    const summary = summarizeModule(item);
    this.stats.set(moduleStatCells(item, eq, summary));
    const rows = this.options.preview?.(item.slot, item) ?? [];
    this.previewVisible.set(rows.length > 0);
    if (rows.length) this.preview.set(previewCells(rows));
    this.affixList.replaceChildren(...moduleEffectLines(summary).map((line) => h('li', { text: line })));
    this.compare.set(eq ? t('loot.card.compare', { name: eq.name }) : t('loot.card.noModule', { slot: type.name }));
  }

  reset(): void {
    this.lastKey = '';
    this.visible.set(false);
  }
}
