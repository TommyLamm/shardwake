// 存檔接線（M2-04）：把背包、武器欄、模組欄（M2-06）、晶幣、晶核碎片（M2-05）、備彈池與掉落保底接到 SaveSystem，決定何時寫入，
// 並提供 HUD 訊息、選單提示與調參面板「存檔」。main.ts 只呼叫 setupSave()。
//
// 寫入時機（節流見 SAVE_CONFIG.minInterval）：
// - 背包內容或武器欄的物品改變（拾取、裝備、換下、晶幣）→ 節流寫入；
// - 暫停、返回標題、離開關卡（level:unloaded）、切到背景（visibilitychange hidden）→ 立即寫入；
// - 遊玩中每 autosaveInterval 秒（遊玩時間、備彈）。
// 讀檔、匯入、刪除時：背包與晶幣取代為存檔內容；有物品的武器欄裝上該物品，其他欄位恢復 M1 原型武器。
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type GameSystem } from '@/core/Game';
import type { DebugPanel } from '@/debug/DebugPanel';
import { t } from '@/i18n';
import type { Backpack } from '@/loot/Backpack';
import type { ItemInstance } from '@/loot/ItemInstance';
import type { PityState } from '@/loot/LootTables';
import { toWeaponDef } from '@/loot/WeaponGenerator';
import { SAVE_KEY, emptyModules, type SaveData } from '@/save/schema';
import { SAVE_CONFIG, type SaveParticipant, type SaveStatus, type SaveSystem } from '@/save/SaveSystem';
import type { MessageOptions } from '@/ui/hudMath';
import { AMMO_POOL_IDS, type AmmoPools } from '@/weapons/AmmoPools';
import type { WeaponDef } from '@/weapons/WeaponDef';
import { defaultLoadout } from '@/weapons/archetypes';

/** 存檔需要的武器管理介面（WeaponManager 的子集，方便測試）。 */
export interface SaveWeapons {
  readonly slots: readonly ({ readonly def: Readonly<WeaponDef> } | null)[];
  readonly activeSlot: number;
  equip(slot: number, def: WeaponDef | null): unknown;
  selectSlot(slot: number): boolean;
}

export interface LoadoutParticipantOptions {
  backpack: Backpack;
  weapons: SaveWeapons;
  ammo: AmmoPools;
  pity: PityState;
  /** M1 原型武器（欄位沒有物品時裝上；預設 defaultLoadout()）。 */
  defaults?: () => (WeaponDef | null)[];
}

/** 背包、武器欄、晶幣、備彈與保底 ⇄ 存檔。 */
export function loadoutParticipant(o: LoadoutParticipantOptions): SaveParticipant {
  const { backpack, weapons, ammo, pity } = o;
  const defaults = o.defaults ?? defaultLoadout;
  return {
    id: 'loadout',
    write(data: SaveData): void {
      data.inventory = [...backpack.items];
      const slots = weapons.slots.length;
      const out: (ItemInstance | null)[] = [];
      for (let i = 0; i < slots; i++) out.push(backpack.equippedAt(i, weapons.slots[i]?.def.id));
      data.equipped.weapons = out;
      data.equipped.activeSlot = Math.max(0, weapons.activeSlot);
      data.equipped.modules = { ...backpack.modules };
      data.currencies.credits = backpack.credits;
      data.currencies.shards = backpack.shards;
      const amounts: Record<string, number> = { ...data.ammo };
      for (const id of AMMO_POOL_IDS) amounts[id] = Math.round(ammo.amounts[id]);
      data.ammo = amounts;
      data.loot.pity = pity.misses;
    },
    read(data: Readonly<SaveData>): void {
      const items = [...data.inventory];
      const equipped: (ItemInstance | null)[] = [];
      const defs = defaults();
      const slots = weapons.slots.length;
      for (let i = 0; i < slots; i++) {
        const item = data.equipped.weapons[i] ?? null;
        let def: WeaponDef | null = null;
        if (item) {
          try {
            def = toWeaponDef(item);
          } catch (err) {
            // 資料表無法產生這把武器：物品放回背包保留，欄位改用原型武器。
            console.warn(`[shardwake] 無法裝備存檔中的「${item.name}」，已放回背包`, err);
            items.push(item);
          }
        }
        if (def && item) {
          weapons.equip(i, def);
          equipped.push(item);
        } else {
          const proto = defs[i] ?? null;
          if ((weapons.slots[i]?.def.id ?? null) !== (proto?.id ?? null)) weapons.equip(i, proto);
          equipped.push(null);
        }
      }
      // 存檔的武器欄比目前多（之後的版本減少欄位數）：多出的物品放進背包。
      for (let i = slots; i < data.equipped.weapons.length; i++) {
        const item = data.equipped.weapons[i];
        if (item) items.push(item);
      }
      backpack.restore(items, equipped, data.currencies.credits ?? 0, data.currencies.shards ?? 0, data.equipped.modules ?? emptyModules());
      const active = data.equipped.activeSlot;
      if (active >= 0 && active < slots && weapons.slots[active] && active !== weapons.activeSlot) weapons.selectSlot(active);
      for (const id of AMMO_POOL_IDS) {
        const v = data.ammo[id];
        const cap = ammo.capacity(id);
        const start = ammo.config.pools[id].start;
        ammo.amounts[id] = Math.max(0, Math.min(cap, Math.round(typeof v === 'number' ? v : start)));
      }
      pity.misses = Math.max(0, Math.round(data.loot.pity));
    },
  };
}

/** 遊玩時間（秒）→ h:mm:ss。 */
export function formatPlayTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** 時間戳（ms）→ 本地時間 HH:MM:SS。 */
export function formatClock(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/** 時間戳（ms）→ 本地日期時間 YYYY-MM-DD HH:MM。 */
export function saveFailureHint(reason: string): string {
  return t(/quota|storage full|disk full/i.test(reason) ? 'save.error.quota' : 'save.error.write');
}

export function formatDateTime(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 選單（標題、暫停）下方的存檔提示；沒有時 null。「目前無法存檔」由既有的 note.storageUnavailable 顯示。 */
export function saveNotice(status: Readonly<SaveStatus>): string | null {
  switch (status.kind) {
    case 'protected':
      return t('note.saveProtected', { reason: status.reason });
    case 'failed':
      return t('note.saveFailed', { reason: saveFailureHint(status.reason) });
    default:
      if (status.loadedFrom === 'backup') return t('note.saveRestored');
      if (status.hasCorrupt) return t('note.saveCorrupt');
      return null;
  }
}

export interface SaveSetupOptions {
  save: SaveSystem;
  bus: EventBus<GameEvents>;
  panel: DebugPanel;
  backpack: Backpack;
  weapons: SaveWeapons;
  ammo: AmmoPools;
  pity: PityState;
  isPlaying: () => boolean;
  message: (text: string, opts?: MessageOptions) => void;
}

/** 接上存檔：註冊參與者並套用讀到的存檔、事件觸發寫入、HUD 訊息、調參面板。回傳要加入 Game 的系統。 */
export function setupSave(o: SaveSetupOptions): GameSystem & { readonly participant: SaveParticipant } {
  const { save, bus, backpack, weapons } = o;
  const participant = loadoutParticipant(o);
  save.register(participant);

  // 統計：直接累加在存檔資料上（匯入、刪除後 save.data 是新的物件，所以每次都從 save.data 取）。
  const stat = (id: string, n = 1): void => {
    const s = save.data.stats;
    s[id] = (s[id] ?? 0) + n;
  };
  bus.on('loot:pickup', (e) => {
    if (e.kind === 'weapon') stat('weaponsLooted');
    else if (e.kind === 'module') stat('modulesLooted');
    else if (e.kind === 'credits') stat('creditsEarned', e.amount);
  });
  bus.on('chest:open', () => stat('chestsOpened'));
  bus.on('target:killed', () => stat('targetsKilled'));

  // 立即寫入的時機。
  bus.on('game:mode', ({ to }) => {
    if (to === 'paused' || to === 'title') save.flush(to === 'paused' ? 'pause' : 'title');
  });
  bus.on('level:unloaded', () => save.flush('level'));
  bus.on('lifecycle:visibility', ({ hidden }) => {
    if (hidden) save.flush('hidden');
  });

  // HUD 訊息：狀態改變時提示一次。
  let lastKind = save.status.kind;
  save.subscribe((e) => {
    if (e.type === 'failed') o.message(t('hud.msg.saveFailed', { error: saveFailureHint(e.error) }), { key: 'save', tone: 'warn', duration: 5 });
    else if (e.type === 'status') {
      const k = e.status.kind;
      if (k === lastKind) return;
      if (k === 'protected') o.message(t('hud.msg.saveProtected'), { key: 'save', tone: 'warn', duration: 6 });
      else if (k === 'ok' && lastKind === 'failed') o.message(t('hud.msg.saveBack'), { key: 'save', tone: 'good', duration: 3 });
      lastKind = k;
    }
  });

  // 調參面板「存檔」（開發用）。
  const monitor = { status: '', source: '', size: '', content: '', time: '' };
  o.panel.bindConfig('存檔/狀態', monitor, {
    status: { label: '狀態', readonly: true },
    source: { label: '讀檔來源', readonly: true },
    size: { label: '大小／寫入', readonly: true },
    content: { label: '內容', readonly: true },
    time: { label: '遊玩／存檔', readonly: true },
  });
  o.panel.bindConfig('存檔/節流', SAVE_CONFIG, {
    minInterval: { label: '最短間隔 s', min: 0, max: 30, step: 0.5, description: '拾取、裝備等變更合併寫入的間隔' },
    autosaveInterval: { label: '自動存檔 s', min: 0, max: 600, step: 5, description: '遊玩中定時存檔（遊玩時間、備彈）；0 = 關閉' },
  });
  o.panel.bindButtons('存檔/操作', [
    { title: '立即存檔', onClick: () => void save.save('panel') },
    { title: '重新讀取（套用存檔內容）', onClick: () => void save.reload() },
    {
      title: '模擬主存檔損毀並重新讀取',
      onClick: () => {
        // 開發用：主存檔寫入不合法的 JSON，再讀取（應改用備份，損毀資料保留供匯出）。
        save.debugCorruptMain();
        save.reload();
      },
    },
    { title: '刪除存檔（不確認）', onClick: () => save.deleteSave() },
  ]);

  // 變更偵測：背包版本與武器欄的武器（M1 原型 ↔ 物品）。
  let lastVersion = backpack.version;
  const lastIds: (string | null)[] = weapons.slots.map((w) => w?.def.id ?? null);
  save.subscribe((e) => {
    if (e.type === 'replaced' || e.type === 'loaded') {
      lastVersion = backpack.version;
      for (let i = 0; i < weapons.slots.length; i++) lastIds[i] = weapons.slots[i]?.def.id ?? null;
    }
  });
  let acc = 0;
  return {
    name: 'save',
    order: SystemOrder.ui,
    participant,
    update(_dt, frame): void {
      if (backpack.version !== lastVersion) {
        lastVersion = backpack.version;
        save.request('backpack');
      }
      for (let i = 0; i < weapons.slots.length; i++) {
        const id = weapons.slots[i]?.def.id ?? null;
        if (id !== lastIds[i]) {
          lastIds[i] = id;
          save.request('equip');
        }
      }
      save.update(frame.realDt, o.isPlaying());
      if (!o.panel.isOpen) return;
      acc += frame.realDt;
      if (acc < 0.25) return;
      acc = 0;
      const st = save.status;
      monitor.status = `${st.kind}${st.reason ? `：${st.reason}` : ''}${st.dirty ? '（待寫入）' : ''}`;
      monitor.source = `${st.loadedFrom}${st.migratedFrom !== null ? `（自格式 ${st.migratedFrom} 遷移）` : ''}${st.hasCorrupt ? '・有損毀紀錄' : ''}・key shardwake:${SAVE_KEY}`;
      monitor.size = `${(st.bytes / 1024).toFixed(1)} KiB／${st.writes} 次`;
      monitor.content = `背包 ${backpack.count}/${backpack.config.capacity}・晶幣 ${backpack.credits}・碎片 ${backpack.shards}・保底 ${o.pity.misses}`;
      monitor.time = `${formatPlayTime(save.data.profile.playTime)}／${st.lastSavedAt ? formatClock(st.lastSavedAt) : '—'}`;
    },
  };
}
