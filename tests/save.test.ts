// M2-04：本機存檔——存讀往返、損毀改用備份、舊格式遷移、未知資料保留、較新格式保護、儲存不可用、節流、匯出匯入、刪除、大小。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import type { FrameInfo } from '@/core/Game';
import { GameStorage, type StorageBackend } from '@/core/Storage';
import type { DebugPanel } from '@/debug/DebugPanel';
import { Backpack } from '@/loot/Backpack';
import { ITEM_FORMAT, serializeItem, type ItemInstance } from '@/loot/ItemInstance';
import { createPityState } from '@/loot/LootTables';
import { generate } from '@/loot/WeaponGenerator';
import {
  CORRUPT_KEEP,
  READABLE_SAVE_FORMATS,
  SAVE_BACKUP_KEY,
  SAVE_CORRUPT_KEY,
  SAVE_FORMAT,
  SAVE_KEY,
  SaveSystem,
  createSaveData,
  decodeSaveString,
  encodeSaveString,
  formatPlayTime,
  loadoutParticipant,
  migrateItem,
  migrateSave,
  parseSave,
  saveNotice,
  serializeSave,
  setupSave,
  utf8Bytes,
  type SaveConfig,
  type SaveData,
  type SaveEvent,
  type SaveParticipant,
  type SaveWeapons,
} from '@/save';
import { menuStatus } from '@/ui/menu/menuStatus';
import { AMMO_CONFIG, AmmoPools } from '@/weapons/AmmoPools';
import type { WeaponDef } from '@/weapons/WeaponDef';
import { defaultLoadout } from '@/weapons/archetypes';

class FakeLocalStorage implements StorageBackend {
  data = new Map<string, string>();
  failGet = false;
  /** 寫入這些 key（含前綴）時丟 QuotaExceededError；'*' = 全部。 */
  failSetKeys = new Set<string>();
  get length() {
    return this.data.size;
  }
  key(i: number) {
    return [...this.data.keys()][i] ?? null;
  }
  getItem(k: string) {
    if (this.failGet) throw new DOMExceptionLike('SecurityError');
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (this.failSetKeys.has('*') || this.failSetKeys.has(k)) throw new DOMExceptionLike('QuotaExceededError');
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

class DOMExceptionLike extends Error {
  constructor(name: string) {
    super(name);
    this.name = name;
  }
}

const P = 'shardwake:';
const CFG: SaveConfig = { minInterval: 2, autosaveInterval: 60, warnBytes: 56 * 1024 };

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
});

function item(seed: number, extra: Partial<Parameters<typeof generate>[0]> = {}): ItemInstance {
  return { ...generate({ level: 12, seed, ...extra }), acquiredAt: 1_700_000_000_000 + seed };
}

function makeSystem(ls: FakeLocalStorage | null, opts: Partial<ConstructorParameters<typeof SaveSystem>[0]> = {}) {
  const storage = new GameStorage({ backend: () => ls });
  let now = 1_000_000;
  const save = new SaveSystem({ storage, now: () => now, gameVersion: '0.1.0', config: { ...CFG }, weaponSlots: 5, ...opts });
  return {
    save,
    storage,
    advance(ms: number) {
      now += ms;
    },
  };
}

/** 測試用的參與者：把固定內容寫進存檔。 */
function fillParticipant(fill: (d: SaveData) => void): SaveParticipant & { reads: string[] } {
  const reads: string[] = [];
  return {
    id: 'fill',
    reads,
    write: fill,
    read: (_d, cause) => void reads.push(cause),
  };
}

class FakeWeapons implements SaveWeapons {
  slots: ({ def: WeaponDef } | null)[] = defaultLoadout().map((def) => ({ def }));
  activeSlot = 0;
  equips = 0;
  equip(slot: number, def: WeaponDef | null) {
    this.equips++;
    this.slots[slot] = def ? { def } : null;
    return null;
  }
  selectSlot(slot: number) {
    if (!this.slots[slot] || slot === this.activeSlot) return false;
    this.activeSlot = slot;
    return true;
  }
}

function loadoutRig() {
  const weapons = new FakeWeapons();
  const backpack = new Backpack(weapons.slots.length);
  const ammo = new AmmoPools({ config: AMMO_CONFIG });
  const pity = createPityState();
  return { weapons, backpack, ammo, pity, participant: loadoutParticipant({ weapons, backpack, ammo, pity }) };
}

describe('存檔格式（schema）', () => {
  it('key 以 shardwake: 開頭、帶版本，不碰設定的 key', () => {
    for (const k of [SAVE_KEY, SAVE_BACKUP_KEY, SAVE_CORRUPT_KEY]) expect(k).toMatch(/^save:v1(:|$)/);
    expect(SAVE_FORMAT).toBe(1);
    expect(READABLE_SAVE_FORMATS).toContain(SAVE_FORMAT);
  });

  it('序列化 → 解析往返一致', () => {
    const d = createSaveData(123, 5);
    d.inventory = [item(1), item(2, { rarity: 'legendary' }), item(3, { rarity: 'prototype' })];
    d.equipped.weapons[1] = item(4, { rarity: 'epic' });
    d.equipped.activeSlot = 1;
    d.currencies.credits = 4321;
    d.ammo = { normal: 100, special: 12, heavy: 0 };
    d.loot.pity = 7;
    d.profile.playTime = 3600.25;
    d.stats.weaponsLooted = 9;
    const json = JSON.parse(JSON.stringify(serializeSave(d, { savedAt: 5, gameVersion: '0.1.0' })));
    expect(json.format).toBe(SAVE_FORMAT);
    const r = parseSave(json);
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.migrated).toBe(false);
    expect(r.warnings).toEqual([]);
    expect(r.data.inventory).toEqual(d.inventory);
    expect(r.data.equipped).toEqual(d.equipped);
    expect(r.data.currencies).toEqual({ credits: 4321 });
    expect(r.data.ammo).toEqual(d.ammo);
    expect(r.data.loot.pity).toBe(7);
    expect(r.data.profile).toEqual({ createdAt: 123, playTime: 3600.3 });
    expect(r.data.stats.weaponsLooted).toBe(9);
    expect(r.meta).toEqual({ savedAt: 5, gameVersion: '0.1.0' });
  });

  it('結構損毀回傳 invalid，不丟例外', () => {
    expect(parseSave(null).kind).toBe('invalid');
    expect(parseSave([]).kind).toBe('invalid');
    expect(parseSave({ inventory: [] }).kind).toBe('invalid');
    expect(parseSave({ format: 1.5, inventory: [], equipped: { weapons: [] } }).kind).toBe('invalid');
    expect(parseSave({ format: 1, inventory: {}, equipped: { weapons: [] } }).kind).toBe('invalid');
    expect(parseSave({ format: 1, inventory: [], equipped: null }).kind).toBe('invalid');
    expect(parseSave({ format: 1, inventory: [], equipped: { weapons: [] }, profile: 'x' }).kind).toBe('invalid');
  });

  it('數值欄位不合法時修正並記錄警告（不判定為損毀）', () => {
    const r = parseSave({
      format: 1,
      inventory: [],
      equipped: { weapons: [null], activeSlot: -3 },
      currencies: { credits: -5, shards: 12.4 },
      ammo: { normal: 'x' },
      stats: 'bad',
      unlocks: ['a', 3],
      loot: { pity: Number.NaN },
    });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.data.currencies).toEqual({ credits: 0, shards: 12 });
    expect(r.data.ammo).toEqual({});
    expect(r.data.equipped.activeSlot).toBe(0);
    expect(r.data.unlocks).toEqual(['a']);
    expect(r.data.loot.pity).toBe(0);
    expect(r.warnings.length).toBeGreaterThanOrEqual(4);
  });

  it('保留不認得的欄位與無法解讀的物品（較新版本寫入的資料不會被刪掉）', () => {
    const future = { ...serializeItem(item(9)), archetype: 'gravityLance' };
    const futureFormat = { ...serializeItem(item(10)), format: ITEM_FORMAT + 1, newField: 1 };
    const raw = {
      format: 1,
      hubStorage: { slots: 30 },
      profile: { createdAt: 1, playTime: 2, nickname: 'ace' },
      inventory: [serializeItem(item(1)), future, futureFormat],
      equipped: { weapons: [null, { ...serializeItem(item(11)), rarity: 'mythic' }], activeSlot: 0, mods: { shield: 'x' } },
      currencies: { credits: 3, shards: 4 },
      progression: { level: 5, tree: { a: [1, 2] } },
    };
    const r = parseSave(raw);
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.data.inventory).toHaveLength(1);
    expect(r.data.equipped.weapons[1]).toBeNull();
    expect(r.data.preserved.items).toHaveLength(3);
    const out = JSON.parse(JSON.stringify(serializeSave(r.data, { savedAt: 1, gameVersion: 'x' })));
    expect(out.hubStorage).toEqual({ slots: 30 });
    expect(out.profile.nickname).toBe('ace');
    expect(out.equipped.mods).toEqual({ shield: 'x' });
    expect(out.currencies.shards).toBe(4);
    expect(out.progression).toEqual({ level: 5, tree: { a: [1, 2] } });
    expect(out.inventory).toHaveLength(4);
    expect(out.inventory).toContainEqual(future);
    expect(out.inventory).toContainEqual(futureFormat);
  });

  it('滿背包（60 件 + 5 欄）的存檔 < 64 KiB、層數 < 32（M5-05 雲端存檔上限）', () => {
    const d = createSaveData(0, 5);
    const rarities = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'prototype'] as const;
    for (let i = 0; i < 60; i++) d.inventory.push(item(100 + i, { rarity: rarities[i % 6] }));
    for (let i = 0; i < 5; i++) d.equipped.weapons[i] = item(200 + i, { rarity: 'legendary' });
    const json = JSON.stringify(serializeSave(d, { savedAt: Date.now(), gameVersion: '0.2.0' }));
    const bytes = utf8Bytes(json);
    expect(bytes).toBeLessThan(64 * 1024);
    const depth = (x: unknown): number => (typeof x === 'object' && x !== null ? 1 + Math.max(0, ...Object.values(x).map(depth)) : 0);
    expect(depth(JSON.parse(json))).toBeLessThan(32);
    expect(utf8Bytes('碎晶')).toBe(6);
    expect(utf8Bytes('a😀')).toBe(5);
  });
});

describe('遷移（migrations）', () => {
  const v1 = {
    format: 1,
    profile: { createdAt: 10, playTime: 20 },
    inventory: [serializeItem(item(1))],
    equipped: { weapons: [null, null], activeSlot: 0 },
    currencies: { credits: 50 },
  };
  // 假想的格式 2：晶幣改成 wallet.credits（示範遷移框架）。
  const toV2 = (s: Record<string, unknown>) => {
    const c = s.currencies as { credits: number };
    s.wallet = { credits: c.credits * 2 };
    return s;
  };

  it('舊格式逐版升級到目前格式', () => {
    const m = migrateSave(v1, 1, 2, { 1: toV2 });
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    expect(m.value.format).toBe(2);
    expect(m.value.wallet).toEqual({ credits: 100 });
    // 原物件不被修改。
    expect((v1 as Record<string, unknown>).wallet).toBeUndefined();
  });

  it('parseSave 讀舊格式時遷移並標記 migrated；缺少步驟或遷移丟例外時為 invalid', () => {
    const r = parseSave(v1, { format: 2, migrations: { 1: toV2 } });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.migrated).toBe(true);
    expect(r.format).toBe(1);
    expect(r.data.preserved.fields.wallet).toEqual({ credits: 100 });
    expect(parseSave(v1, { format: 2, migrations: {} }).kind).toBe('invalid');
    expect(
      parseSave(v1, {
        format: 2,
        migrations: {
          1: () => {
            throw new Error('壞掉');
          },
        },
      }).kind,
    ).toBe('invalid');
  });

  it('物品遷移：逐版升級；格式較新或缺少步驟時回傳 null（原樣保留）', () => {
    const raw = { ...serializeItem(item(1)), format: 1 };
    const up = migrateItem(raw, { 1: (it) => ({ ...it, durability: 1 }) }, 2) as Record<string, unknown>;
    expect(up.format).toBe(2);
    expect(up.durability).toBe(1);
    expect(migrateItem({ ...raw, format: 3 }, {}, 2)).toBeNull();
    expect(migrateItem(raw, {}, 2)).toBeNull();
    expect(migrateItem(raw)).toBe(raw);
  });

  it('SaveSystem 讀到舊格式：遷移後寫回新格式，舊內容移到備份', () => {
    const ls = new FakeLocalStorage();
    ls.data.set(P + SAVE_KEY, JSON.stringify(v1));
    const { save } = makeSystem(ls, { parse: { format: 2, migrations: { 1: toV2 } } });
    const e = save.load();
    expect(e.migratedFrom).toBe(1);
    expect(save.status.migratedFrom).toBe(1);
    expect(save.status.dirty).toBe(true);
    save.update(0.016, false);
    const main = JSON.parse(ls.data.get(P + SAVE_KEY)!);
    expect(main.format).toBe(2);
    expect(main.wallet).toEqual({ credits: 100 });
    expect(JSON.parse(ls.data.get(P + SAVE_BACKUP_KEY)!).format).toBe(1);
  });
});

describe('SaveSystem', () => {
  it('存讀往返：重新整理（新的 SaveSystem）後內容完全一致', () => {
    const ls = new FakeLocalStorage();
    const a = makeSystem(ls).save;
    a.load();
    const inv = [item(1), item(2, { rarity: 'legendary' })];
    const eq = item(3, { rarity: 'epic' });
    a.register(
      fillParticipant((d) => {
        d.inventory = inv;
        d.equipped.weapons[2] = eq;
        d.equipped.activeSlot = 2;
        d.currencies.credits = 77;
        d.loot.pity = 4;
      }),
    );
    const r = a.save('test');
    expect(r).toMatchObject({ ok: true, persistent: true });
    expect(a.status.kind).toBe('ok');
    expect([...ls.data.keys()].every((k) => k.startsWith(P))).toBe(true);

    const b = makeSystem(ls).save;
    const e = b.load();
    expect(e.source).toBe('main');
    expect(b.data.inventory).toEqual(inv);
    expect(b.data.equipped.weapons[2]).toEqual(eq);
    expect(b.data.equipped.activeSlot).toBe(2);
    expect(b.data.currencies.credits).toBe(77);
    expect(b.data.loot.pity).toBe(4);
  });

  it('每次寫入前把上一份存檔移到備份', () => {
    const ls = new FakeLocalStorage();
    const { save } = makeSystem(ls);
    save.load();
    let credits = 1;
    save.register(fillParticipant((d) => void (d.currencies.credits = credits)));
    save.save();
    expect(ls.data.has(P + SAVE_BACKUP_KEY)).toBe(false);
    credits = 2;
    save.save();
    expect(JSON.parse(ls.data.get(P + SAVE_BACKUP_KEY)!).currencies.credits).toBe(1);
    expect(JSON.parse(ls.data.get(P + SAVE_KEY)!).currencies.credits).toBe(2);
    credits = 3;
    save.save();
    expect(JSON.parse(ls.data.get(P + SAVE_BACKUP_KEY)!).currencies.credits).toBe(2);
  });

  it('主存檔損毀：改用備份，損毀資料保留供匯出，下一次存檔不覆蓋它', () => {
    const ls = new FakeLocalStorage();
    const a = makeSystem(ls).save;
    a.load();
    let credits = 10;
    a.register(fillParticipant((d) => void (d.currencies.credits = credits)));
    a.save();
    credits = 20;
    a.save();
    const good = ls.data.get(P + SAVE_KEY)!;
    ls.data.set(P + SAVE_KEY, good.slice(0, 40));

    const b = makeSystem(ls).save;
    const events: SaveEvent[] = [];
    b.subscribe((e) => void events.push(e));
    const e = b.load();
    expect(e.source).toBe('backup');
    expect(e.corrupt).toBe(true);
    expect(b.data.currencies.credits).toBe(10);
    expect(b.status.loadedFrom).toBe('backup');
    expect(b.status.hasCorrupt).toBe(true);
    const corrupt = JSON.parse(ls.data.get(P + SAVE_CORRUPT_KEY)!) as string[];
    expect(corrupt).toHaveLength(1);
    expect(JSON.parse(corrupt[0]!).main).toBe(good.slice(0, 40));
    // 從備份讀取後盡快寫回主存檔；損毀紀錄保留。
    expect(b.status.dirty).toBe(true);
    b.update(0.016, false);
    expect(parseSave(JSON.parse(ls.data.get(P + SAVE_KEY)!)).kind).toBe('ok');
    expect(ls.data.has(P + SAVE_CORRUPT_KEY)).toBe(true);
    expect(saveNotice(b.status)).toContain('備份');
    expect(decodeSaveString(b.exportRawString()!)).toBe(ls.data.get(P + SAVE_CORRUPT_KEY));
    b.clearCorrupt();
    expect(ls.data.has(P + SAVE_CORRUPT_KEY)).toBe(false);
  });

  it('主存檔與備份都損毀：以新存檔開始，兩份原始資料都保留（最多保留 CORRUPT_KEEP 筆紀錄）', () => {
    const ls = new FakeLocalStorage();
    for (let i = 0; i < CORRUPT_KEEP + 1; i++) {
      ls.data.set(P + SAVE_KEY, `{"format":1,"inv${i}`);
      ls.data.set(P + SAVE_BACKUP_KEY, 'not json');
      const { save } = makeSystem(ls);
      const e = save.load();
      expect(e.source).toBe('new');
      expect(e.corrupt).toBe(true);
      expect(save.data.inventory).toEqual([]);
      expect(save.status.kind).toBe('ok');
    }
    const corrupt = JSON.parse(ls.data.get(P + SAVE_CORRUPT_KEY)!) as string[];
    expect(corrupt).toHaveLength(CORRUPT_KEEP);
    const last = JSON.parse(corrupt[CORRUPT_KEEP - 1]!);
    expect(last.main).toBe(`{"format":1,"inv${CORRUPT_KEEP}`);
    expect(last.backup).toBe('not json');
    expect(last.errors).toHaveLength(2);
  });

  it('損毀資料無法另外保留時進入保護模式，不覆蓋主存檔', () => {
    const ls = new FakeLocalStorage();
    ls.data.set(P + SAVE_KEY, '{broken');
    ls.failSetKeys.add(P + SAVE_CORRUPT_KEY);
    const { save } = makeSystem(ls);
    save.load();
    expect(save.status.kind).toBe('protected');
    const r = save.save();
    expect(r.ok).toBe(false);
    expect(ls.data.get(P + SAVE_KEY)).toBe('{broken');
    expect(decodeSaveString(save.exportRawString()!)).toBe('{broken');
  });

  it('較新格式的存檔：保護模式，不讀取也不覆蓋；不能匯入；刪除存檔後解除', () => {
    const ls = new FakeLocalStorage();
    const newer = JSON.stringify({ format: SAVE_FORMAT + 1, inventory: [], equipped: { weapons: [] }, future: true });
    ls.data.set(P + SAVE_KEY, newer);
    const { save } = makeSystem(ls);
    save.load();
    expect(save.status.kind).toBe('protected');
    expect(save.status.newerFormat).toBe(SAVE_FORMAT + 1);
    expect(save.canPersist).toBe(false);
    save.request('pickup');
    save.update(5, true);
    expect(save.save().ok).toBe(false);
    expect(ls.data.get(P + SAVE_KEY)).toBe(newer);
    expect(ls.data.has(P + SAVE_BACKUP_KEY)).toBe(false);
    expect(decodeSaveString(save.exportRawString()!)).toBe(newer);
    const other = makeSystem(new FakeLocalStorage()).save;
    other.load();
    expect(save.importString(other.exportString()).ok).toBe(false);
    expect(menuStatus({ mode: 'title', needsRelock: false, lockError: null, lockCooldown: false, useLock: true, storagePersistent: true, saveNotice: saveNotice(save.status) }).notes.join()).toContain(
      '保護模式',
    );
    save.deleteSave();
    expect(save.status.kind).toBe('ok');
    expect(parseSave(JSON.parse(ls.data.get(P + SAVE_KEY)!)).kind).toBe('ok');
  });

  it('其他分頁（或較新版本）寫入較新格式後停止寫入', () => {
    const ls = new FakeLocalStorage();
    const { save } = makeSystem(ls);
    save.load();
    save.save();
    const newer = JSON.stringify({ format: SAVE_FORMAT + 1, inventory: [], equipped: { weapons: [] } });
    ls.data.set(P + SAVE_KEY, newer);
    const r = save.save('pickup');
    expect(r.ok).toBe(false);
    expect(save.status.kind).toBe('protected');
    expect(ls.data.get(P + SAVE_KEY)).toBe(newer);
  });

  it('其他分頁寫入同格式：舊內容移到備份後覆寫', () => {
    const ls = new FakeLocalStorage();
    const a = makeSystem(ls).save;
    a.load();
    a.save();
    const b = makeSystem(ls).save;
    b.load();
    b.register(fillParticipant((d) => void (d.currencies.credits = 99)));
    b.save();
    const fromB = ls.data.get(P + SAVE_KEY)!;
    a.register(fillParticipant((d) => void (d.currencies.credits = 5)));
    expect(a.save().ok).toBe(true);
    expect(ls.data.get(P + SAVE_BACKUP_KEY)).toBe(fromB);
    expect(JSON.parse(ls.data.get(P + SAVE_KEY)!).currencies.credits).toBe(5);
  });

  it('localStorage 不可用（丟 SecurityError）：照常運作，資料留在記憶體，狀態為 memory', () => {
    const ls = new FakeLocalStorage();
    ls.failGet = true;
    ls.failSetKeys.add('*');
    const { save, storage } = makeSystem(ls);
    expect(storage.hasBackend).toBe(false);
    const e = save.load();
    expect(e.source).toBe('new');
    expect(save.status.kind).toBe('memory');
    save.register(fillParticipant((d) => void (d.currencies.credits = 3)));
    const r = save.save();
    expect(r).toMatchObject({ ok: true, persistent: false });
    expect(save.status.kind).toBe('memory');
    expect(save.status.reason).not.toBe('');
    // 匯出、匯入、刪除都可以用。
    const exported = save.exportString();
    expect(save.importString(exported)).toMatchObject({ ok: true });
    save.deleteSave();
    expect(save.data.inventory).toEqual([]);
    // 完全沒有 localStorage。
    const none = makeSystem(null).save;
    expect(() => none.load()).not.toThrow();
    expect(none.save().ok).toBe(true);
    expect(none.status.kind).toBe('memory');
  });

  it('容量不足（寫入失敗）：提示一次、保持待寫入、之後恢復時寫入成功', () => {
    const ls = new FakeLocalStorage();
    const { save } = makeSystem(ls);
    save.load();
    const events: SaveEvent[] = [];
    save.subscribe((e) => void events.push(e));
    ls.failSetKeys.add(P + SAVE_KEY);
    save.request('pickup');
    save.update(0.1, true);
    expect(save.status.kind).toBe('failed');
    expect(save.status.dirty).toBe(true);
    save.update(3, true);
    expect(events.filter((e) => e.type === 'failed')).toHaveLength(1);
    expect(saveNotice(save.status)).toContain('存檔失敗');
    ls.failSetKeys.clear();
    save.update(3, true);
    expect(save.status.kind).toBe('ok');
    expect(save.status.dirty).toBe(false);
    expect(ls.data.has(P + SAVE_KEY)).toBe(true);
  });

  it('節流：request 後等 minInterval 才寫入；flush 立即寫入；遊玩中定時自動存檔並累計遊玩時間', () => {
    const ls = new FakeLocalStorage();
    const { save } = makeSystem(ls);
    save.load();
    save.save();
    const writes = () => save.status.writes;
    save.request('pickup');
    save.update(0.5, true);
    expect(writes()).toBe(1);
    save.update(1.6, true);
    expect(writes()).toBe(2);
    save.request('pickup');
    save.update(0.1, true);
    expect(writes()).toBe(2);
    expect(save.flush('pause')).not.toBeNull();
    expect(writes()).toBe(3);
    // 沒有變更也沒有遊玩時間時 flush 不寫。
    expect(save.flush('pause')).toBeNull();
    // 自動存檔。
    for (let i = 0; i < 61; i++) save.update(1, true);
    expect(writes()).toBe(4);
    expect(save.data.profile.playTime).toBeCloseTo(0.5 + 1.6 + 0.1 + 61, 5);
    // 非遊玩中不累計。
    save.update(10, false);
    expect(save.data.profile.playTime).toBeCloseTo(63.2, 5);
  });

  it('匯出 → 匯入往返；不合法的字串回報錯誤；也接受直接貼上的 JSON', () => {
    const a = makeSystem(new FakeLocalStorage()).save;
    a.load();
    const inv = [item(5), item(6, { rarity: 'prototype' })];
    a.register(
      fillParticipant((d) => {
        d.inventory = inv;
        d.currencies.credits = 12;
      }),
    );
    const s = a.exportString();
    expect(s.startsWith('SHARDWAKE-SAVE:')).toBe(true);
    expect(s).toMatch(/^[\x20-\x7e]+$/);

    const ls = new FakeLocalStorage();
    const b = makeSystem(ls).save;
    b.load();
    let credits = 1;
    b.register(fillParticipant((d) => void (d.currencies.credits = credits)));
    b.save();
    const p = fillParticipant(() => {});
    b.register(p, false);
    // 匯入時參與者會先寫入目前狀態（credits 不影響），再讀取匯入的資料。
    credits = 12;
    const r = b.importString(`  ${s.slice(0, 30)}\n${s.slice(30)}  `);
    expect(r).toEqual({ ok: true, items: 2 });
    expect(p.reads).toEqual(['import']);
    expect(b.data.inventory).toEqual(inv);
    expect(JSON.parse(ls.data.get(P + SAVE_BACKUP_KEY)!).currencies.credits).toBe(1);
    expect(b.importString('hello').ok).toBe(false);
    expect(b.importString('SHARDWAKE-SAVE:@@@').ok).toBe(false);
    expect(b.importString(encodeSaveString('{"format":1}')).ok).toBe(false);
    expect(b.importString(encodeSaveString(JSON.stringify({ format: 99, inventory: [], equipped: { weapons: [] } }))).ok).toBe(false);
    expect(b.importString(decodeSaveString(s)).ok).toBe(true);
    expect(decodeSaveString(encodeSaveString('碎晶 😀'))).toBe('碎晶 😀');
  });

  it('刪除存檔：移除主存檔、備份與損毀紀錄，以新存檔重新開始並寫入', () => {
    const ls = new FakeLocalStorage();
    ls.data.set(P + SAVE_CORRUPT_KEY, '[]');
    ls.data.set(P + 'settings:v1', '{"version":1,"values":{}}');
    const { save } = makeSystem(ls);
    save.load();
    let credits = 50;
    const p = fillParticipant((d) => void (d.currencies.credits = credits));
    save.register(p);
    save.save();
    credits = 60;
    save.save();
    credits = 0;
    save.deleteSave();
    expect(p.reads).toEqual(['load', 'delete']);
    expect(ls.data.has(P + SAVE_BACKUP_KEY)).toBe(false);
    expect(ls.data.has(P + SAVE_CORRUPT_KEY)).toBe(false);
    expect(JSON.parse(ls.data.get(P + SAVE_KEY)!).currencies.credits).toBe(0);
    expect(ls.data.get(P + 'settings:v1')).toBe('{"version":1,"values":{}}');
  });

  it('停用（#demo、#cover）：不讀也不寫', () => {
    const ls = new FakeLocalStorage();
    ls.data.set(P + SAVE_KEY, '{broken');
    const { save } = makeSystem(ls, { enabled: false });
    save.load();
    expect(save.status.kind).toBe('disabled');
    save.request('x');
    save.update(5, true);
    save.save();
    expect(ls.data.get(P + SAVE_KEY)).toBe('{broken');
    expect(ls.data.size).toBe(1);
  });
});

describe('背包、武器欄、備彈與保底 ⇄ 存檔（loadoutParticipant）', () => {
  it('拾取與裝備後重新整理：背包、裝備、晶幣、備彈、保底完全一致', () => {
    const ls = new FakeLocalStorage();
    const s1 = makeSystem(ls).save;
    s1.load();
    const r1 = loadoutRig();
    s1.register(r1.participant);
    const picked = [item(1), item(2, { rarity: 'legendary' }), item(3, { archetype: 'beamGun' })];
    for (const it of picked) r1.backpack.add(it);
    const eq = item(4, { rarity: 'epic', archetype: 'shotgun' });
    r1.weapons.equip(2, { ...defaultLoadout()[2]!, id: eq.uid });
    r1.backpack.setEquipped(2, eq);
    r1.weapons.activeSlot = 2;
    r1.backpack.addCredits(345);
    r1.ammo.amounts.special = 20;
    r1.pity.misses = 9;
    s1.save();

    const s2 = makeSystem(ls).save;
    s2.load();
    const r2 = loadoutRig();
    s2.register(r2.participant);
    expect(r2.backpack.items).toEqual(r1.backpack.items);
    expect(r2.backpack.equipped).toEqual(r1.backpack.equipped);
    expect(r2.backpack.credits).toBe(345);
    expect(r2.weapons.slots[2]?.def.id).toBe(eq.uid);
    expect(r2.weapons.slots[0]?.def.id).toBe(defaultLoadout()[0]!.id);
    expect(r2.weapons.activeSlot).toBe(2);
    expect(r2.backpack.equippedAt(2, r2.weapons.slots[2]?.def.id)).toEqual(eq);
    expect(r2.ammo.amounts).toEqual({ normal: AMMO_CONFIG.pools.normal.start, special: 20, heavy: AMMO_CONFIG.pools.heavy.start });
    expect(r2.pity.misses).toBe(9);
  });

  it('生成器直接裝備（不經背包）的欄位不寫成物品；刪除存檔時欄位恢復原型武器', () => {
    const ls = new FakeLocalStorage();
    const s = makeSystem(ls).save;
    s.load();
    const r = loadoutRig();
    s.register(r.participant);
    const eq = item(4);
    r.weapons.equip(1, { ...defaultLoadout()[1]!, id: eq.uid });
    r.backpack.setEquipped(1, eq);
    r.weapons.equip(3, { ...defaultLoadout()[3]!, id: 'gen-direct' });
    s.save();
    expect(JSON.parse(ls.data.get(P + SAVE_KEY)!).equipped.weapons.map((w: { uid: string } | null) => w?.uid ?? null)).toEqual([null, eq.uid, null, null, null]);
    r.backpack.add(item(8));
    s.deleteSave();
    expect(r.backpack.count).toBe(0);
    expect(r.backpack.equipped.every((x) => x === null)).toBe(true);
    expect(r.weapons.slots.map((w) => w?.def.id)).toEqual(defaultLoadout().map((d) => d.id));
  });

  it('存檔的物品超過背包容量或武器欄比目前多：全部放進背包，不丟掉', () => {
    const d = createSaveData(0, 7);
    for (let i = 0; i < 62; i++) d.inventory.push(item(300 + i));
    d.equipped.weapons[6] = item(400);
    const r = loadoutRig();
    r.participant.read(d, 'load');
    expect(r.backpack.count).toBe(63);
    expect(r.backpack.full).toBe(true);
  });

  it('setupSave：背包內容或武器欄改變時節流寫入；暫停時立即寫入；統計累加', () => {
    const ls = new FakeLocalStorage();
    const { save } = makeSystem(ls);
    save.load();
    const bus = new EventBus<GameEvents>();
    const panel = { bindConfig: () => ({}), bindButtons: () => ({}), isOpen: false } as unknown as DebugPanel;
    const r = loadoutRig();
    const messages: string[] = [];
    const sys = setupSave({ save, bus, panel, ...r, isPlaying: () => true, message: (t) => void messages.push(t) });
    const frame = { realDt: 0.5 } as FrameInfo;
    sys.update!(0.5, frame);
    expect(ls.data.has(P + SAVE_KEY)).toBe(false);
    r.backpack.add(item(1));
    sys.update!(0.5, frame);
    expect(ls.data.has(P + SAVE_KEY)).toBe(true);
    const writes = save.status.writes;
    r.weapons.equip(0, { ...defaultLoadout()[0]!, id: 'x' });
    sys.update!(0.5, frame);
    expect(save.status.writes).toBe(writes);
    sys.update!(2, { realDt: 2 } as FrameInfo);
    expect(save.status.writes).toBe(writes + 1);
    bus.emit('loot:pickup', { kind: 'weapon', rarity: 'rare', name: 'x', amount: 1, equipped: false, pool: null });
    bus.emit('loot:pickup', { kind: 'credits', rarity: null, name: '', amount: 25, equipped: false, pool: null });
    bus.emit('chest:open', { id: 'c', position: { x: 0, y: 0, z: 0 } });
    r.backpack.addCredits(25);
    sys.update!(0.1, { realDt: 0.1 } as FrameInfo);
    bus.emit('game:mode', { from: 'playing', to: 'paused', reason: 'user' });
    const main = JSON.parse(ls.data.get(P + SAVE_KEY)!);
    expect(main.stats).toMatchObject({ weaponsLooted: 1, creditsEarned: 25, chestsOpened: 1 });
    expect(main.currencies.credits).toBe(25);
    // 寫入失敗時 HUD 提示。
    ls.failSetKeys.add(P + SAVE_KEY);
    r.backpack.add(item(2));
    sys.update!(3, { realDt: 3 } as FrameInfo);
    expect(messages.some((m) => m.includes('存檔失敗'))).toBe(true);
  });

  it('遊玩時間格式', () => {
    expect(formatPlayTime(0)).toBe('0:00:00');
    expect(formatPlayTime(3725.9)).toBe('1:02:05');
  });
});

describe('兩次寫入之間主存檔損毀', () => {
  it('覆寫前先把損毀內容保留到損毀紀錄', () => {
    const ls = new FakeLocalStorage();
    const { save } = makeSystem(ls);
    save.load();
    save.save();
    ls.data.set(P + SAVE_KEY, '{"format":1,"inv');
    expect(save.save().ok).toBe(true);
    expect(save.status.hasCorrupt).toBe(true);
    const rec = JSON.parse((JSON.parse(ls.data.get(P + SAVE_CORRUPT_KEY)!) as string[])[0]!);
    expect(rec.main).toBe('{"format":1,"inv');
    // 保留不了就不覆寫。
    const ls2 = new FakeLocalStorage();
    const b = makeSystem(ls2).save;
    b.load();
    b.save();
    ls2.data.set(P + SAVE_KEY, 'garbage');
    ls2.failSetKeys.add(P + SAVE_CORRUPT_KEY);
    expect(b.save().ok).toBe(false);
    expect(b.status.kind).toBe('protected');
    expect(ls2.data.get(P + SAVE_KEY)).toBe('garbage');
  });
});
