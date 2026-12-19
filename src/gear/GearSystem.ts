// 裝備模組系統（M2-06）：把模組欄裡的模組套用到玩家數值，並執行模組詞綴的事件效果。
//
// - 每個固定步比對模組欄（getModules，通常是 Backpack.modules）；某欄的模組改變時，
//   以 StatAggregator.setSource(`gear:<欄>`, 'gear', 修正) 整組換掉該欄的修正，重建該欄的 perk 實例（舊的先 reset）。
//   能力（Abilities.stat）、護盾（PlayerHealth）、移動速度與武器傷害倍率都讀玩家數值的最終值，所以換模組後立即生效。
// - 事件效果（GearPerks）：護盾被打破（player:damaged 的 shieldBroken）、Dash、抓鉤發射與脫鉤、擊毀目標、每步。
// - 技能（M5-01）的事件效果沿用同一套 hook：setExtraPerks() 設定一組不屬於模組欄的 perk，與模組詞綴一起觸發、一起重設。
// - 暫時效果寫入玩家數值的 buff 層（來源 `gearbuff:<id>`），到期移除；死亡、換關卡、卸下模組時清除。
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type GameSystem } from '@/core/Game';
import { GEAR_PERKS, type GearBuffs, type GearHost, type GearPerkContext, type GearPerkHooks } from '@/gear/GearPerks';
import type { ModuleItem } from '@/gear/ModuleItem';
import { MODULE_SLOT_IDS, moduleSlotRecord, type ModuleSlotId } from '@/gear/ModuleTables';
import { MODULE_TABLES, moduleEffects, type ModuleTables } from '@/gear/ModuleGenerator';
import type { Vec3Like } from '@/physics/Physics';
import { PLAYER_STAT_INFO, type PlayerStatId, type PlayerStats } from '@/stats/PlayerStats';
import type { StatMod } from '@/stats/StatAggregator';

export type ModuleSlots = Readonly<Record<ModuleSlotId, ModuleItem | null>>;

export interface GearSystemOptions {
  stats: PlayerStats;
  getModules: () => ModuleSlots;
  host: GearHost;
  bus?: EventBus<GameEvents> | undefined;
  tables?: ModuleTables;
}

interface SlotState {
  uid: string | null;
  hooks: { key: string; hooks: GearPerkHooks }[];
}

interface Buff {
  until: number;
}

/** 不屬於模組欄的 perk（M5-01 技能）：key 為實例 id（暫時效果的來源 id 用）。 */
export interface ExtraPerkRef {
  key: string;
  id: string;
  params: Readonly<Record<string, number>>;
}

/** 某模組欄在玩家數值中的來源 id。 */
export const gearSource = (slot: ModuleSlotId): string => `gear:${slot}`;

export class GearSystem implements GameSystem {
  readonly name = 'gear';
  readonly order = SystemOrder.combat + 1;
  readonly stats: PlayerStats;
  /** 模擬時間（s）。 */
  time = 0;
  /** 套用次數（測試、面板）。 */
  applied = 0;
  /** 最近觸發的效果（測試、面板）。 */
  readonly triggered: string[] = [];
  private readonly slots: Record<ModuleSlotId, SlotState>;
  private extra: { key: string; hooks: GearPerkHooks }[] = [];
  private readonly buffs = new Map<string, Buff>();
  private readonly offs: (() => void)[] = [];
  private readonly tables: ModuleTables;
  private readonly buffApi: GearBuffs;
  private readonly ctx: { time: number; host: GearHost; buff: GearBuffs; key: string; notify(perk: string): void };

  constructor(private readonly options: GearSystemOptions) {
    this.stats = options.stats;
    this.tables = options.tables ?? MODULE_TABLES;
    this.slots = moduleSlotRecord(() => ({ uid: null, hooks: [] }));
    this.buffApi = {
      set: (id, mods, duration) => this.setBuff(id, mods, duration),
      clear: (id) => this.clearBuff(id),
      active: (id) => this.buffs.has(id),
    };
    this.ctx = {
      time: 0,
      host: options.host,
      buff: this.buffApi,
      key: '',
      notify: (perk) => this.notify(perk),
    };
    const bus = options.bus;
    if (bus) {
      this.offs.push(
        bus.on('player:damaged', (e) => {
          if (e.shieldBroken && !e.blocked) this.fire('onShieldBreak');
        }),
        bus.on('player:dash', () => this.fire('onDash')),
        bus.on('player:grappleFire', (e) => this.fireGrapple(e.origin, e.dir)),
        bus.on('player:grappleRelease', (e) => this.fireRelease(e.reason)),
        bus.on('target:killed', () => this.fire('onKill')),
        bus.on('player:grenade', (e) => {
          if (e.phase === 'throw' && !e.extra) this.fire('onGrenadeThrow');
        }),
        bus.on('player:overdrive', (e) => {
          if (e.phase === 'start') this.fire('onOverdriveStart');
          else if (e.phase === 'end') this.fireOverdriveEnd(e.natural);
        }),
        bus.on('player:died', () => this.resetEffects()),
        bus.on('level:unloaded', () => this.resetEffects()),
      );
    }
    this.sync();
  }

  /** 目前套用中的模組 uid（測試、面板）。 */
  equippedUid(slot: ModuleSlotId): string | null {
    return this.slots[slot].uid;
  }

  /** 比對模組欄並套用改變（force：資料表被調整後全部重新套用）。回傳改變的欄位數。 */
  sync(force = false): number {
    const modules = this.options.getModules();
    let n = 0;
    for (const slot of MODULE_SLOT_IDS) {
      const item = modules[slot] ?? null;
      const uid = item?.uid ?? null;
      const st = this.slots[slot];
      if (!force && st.uid === uid) continue;
      this.apply(slot, item);
      n++;
    }
    return n;
  }

  private apply(slot: ModuleSlotId, item: ModuleItem | null): void {
    const st = this.slots[slot];
    for (const h of st.hooks) this.callReset(h.key, h.hooks);
    st.hooks = [];
    st.uid = item?.uid ?? null;
    this.options.bus?.emit('gear:equip', { slot, uid: st.uid, name: item?.name ?? '' });
    if (!item) {
      this.stats.setSource(gearSource(slot), 'gear', []);
      this.applied++;
      return;
    }
    const fx = moduleEffects(item, this.tables);
    this.stats.setSource(gearSource(slot), 'gear', fx.mods);
    fx.perks.forEach((ref, i) => {
      const factory = GEAR_PERKS[ref.id];
      if (!factory) return;
      st.hooks.push({ key: `${slot}:${i}:${ref.id}`, hooks: factory(ref.params) });
    });
    this.applied++;
  }

  /** 取代不屬於模組欄的 perk（M5-01 技能）；舊的先重設（清掉它們的暫時效果）。不認得的 id 略過。 */
  setExtraPerks(refs: readonly ExtraPerkRef[]): void {
    for (const h of this.extra) this.callReset(h.key, h.hooks);
    this.extra = [];
    for (const r of refs) {
      const factory = GEAR_PERKS[r.id];
      if (factory) this.extra.push({ key: r.key, hooks: factory(r.params) });
    }
  }

  private context(key: string): GearPerkContext {
    this.ctx.time = this.time;
    this.ctx.key = key;
    return this.ctx;
  }

  private callReset(key: string, hooks: GearPerkHooks): void {
    hooks.reset?.(this.context(key));
  }

  private fire(hook: 'onShieldBreak' | 'onDash' | 'onKill' | 'onGrenadeThrow' | 'onOverdriveStart'): void {
    for (const slot of MODULE_SLOT_IDS) for (const h of this.slots[slot].hooks) h.hooks[hook]?.(this.context(h.key));
    for (const h of this.extra) h.hooks[hook]?.(this.context(h.key));
  }

  private fireGrapple(origin: Readonly<Vec3Like>, dir: Readonly<Vec3Like>): void {
    for (const slot of MODULE_SLOT_IDS) for (const h of this.slots[slot].hooks) h.hooks.onGrappleFire?.(this.context(h.key), origin, dir);
    for (const h of this.extra) h.hooks.onGrappleFire?.(this.context(h.key), origin, dir);
  }

  private fireRelease(reason: string): void {
    for (const slot of MODULE_SLOT_IDS) for (const h of this.slots[slot].hooks) h.hooks.onGrappleRelease?.(this.context(h.key), reason);
    for (const h of this.extra) h.hooks.onGrappleRelease?.(this.context(h.key), reason);
  }

  private fireOverdriveEnd(natural: boolean): void {
    for (const slot of MODULE_SLOT_IDS) for (const h of this.slots[slot].hooks) h.hooks.onOverdriveEnd?.(this.context(h.key), natural);
    for (const h of this.extra) h.hooks.onOverdriveEnd?.(this.context(h.key), natural);
  }

  private notify(perk: string): void {
    this.triggered.push(perk);
    if (this.triggered.length > 16) this.triggered.shift();
    this.options.bus?.emit('gear:perk', { id: perk });
  }

  // ── 暫時效果 ───────────────────────────────────────────

  private setBuff(id: string, mods: readonly StatMod<PlayerStatId>[], duration: number): void {
    const until = duration === Infinity ? Infinity : this.time + Math.max(0, duration);
    const prev = this.buffs.get(id);
    this.buffs.set(id, { until: prev ? Math.max(prev.until, until) : until });
    this.stats.setSource(`gearbuff:${id}`, 'buff', mods);
  }

  private clearBuff(id: string): void {
    if (!this.buffs.delete(id)) return;
    this.stats.removeSource(`gearbuff:${id}`);
  }

  /** 進行中的暫時效果 id（測試、面板）。 */
  get activeBuffs(): string[] {
    return [...this.buffs.keys()];
  }

  /** 清掉所有暫時效果並重設 perk（死亡、換關卡）。 */
  resetEffects(): void {
    for (const slot of MODULE_SLOT_IDS) for (const h of this.slots[slot].hooks) this.callReset(h.key, h.hooks);
    for (const h of this.extra) this.callReset(h.key, h.hooks);
    for (const id of [...this.buffs.keys()]) this.clearBuff(id);
  }

  // ── GameSystem ─────────────────────────────────────────

  fixedUpdate(dt: number): void {
    this.step(dt);
  }

  step(dt: number): void {
    if (!(dt > 0)) return;
    this.time += dt;
    this.sync();
    for (const slot of MODULE_SLOT_IDS) for (const h of this.slots[slot].hooks) h.hooks.step?.(this.context(h.key), dt);
    for (const h of this.extra) h.hooks.step?.(this.context(h.key), dt);
    // 迭代中刪除 Map 的項目是安全的（不配置暫存陣列，熱迴圈不產生垃圾）。
    if (this.buffs.size > 0) for (const [id, b] of this.buffs) if (this.time >= b.until) this.clearBuff(id);
  }

  dispose(): void {
    for (const off of this.offs.splice(0)) off();
    this.resetEffects();
    for (const slot of MODULE_SLOT_IDS) this.stats.removeSource(gearSource(slot));
  }
}

/** 「裝備後」預覽的一列：某個玩家數值的目前最終值與換上模組後的最終值。 */
export interface GearPreviewRow {
  stat: PlayerStatId;
  label: string;
  unit: string;
  now: number;
  next: number;
  lowerBetter: boolean;
}

/**
 * 把 slot 欄換成 item（null = 卸下）時，受影響的玩家數值（目前模組與新模組修正到的數值，依 PLAYER_STAT_IDS 順序）。
 * 不改變目前的修正（StatAggregator.preview）。
 */
export function previewModuleSwap(
  stats: PlayerStats,
  slot: ModuleSlotId,
  item: Readonly<ModuleItem> | null,
  tables: Readonly<ModuleTables> = MODULE_TABLES,
): GearPreviewRow[] {
  const source = gearSource(slot);
  const current = stats.modsOf(source);
  const next = item ? moduleEffects(item, tables).mods : [];
  const touched = new Set<PlayerStatId>([...current.map((m) => m.stat), ...next.map((m) => m.stat)]);
  const rows: GearPreviewRow[] = [];
  for (const key of stats.keys) {
    if (!touched.has(key)) continue;
    const info = PLAYER_STAT_INFO[key];
    rows.push({
      stat: key,
      label: info.label,
      unit: info.unit,
      now: stats.get(key),
      next: stats.preview(key, { [source]: next.length ? { layer: 'gear', mods: next } : null }),
      lowerBetter: info.lowerBetter === true,
    });
  }
  return rows;
}
