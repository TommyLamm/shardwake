// 存檔相容（M5-08）：以「各版本當時的程式碼」寫出的存檔（tests/fixtures/saves/，由 scripts/make-save-fixtures.mjs 產生）測試目前版本。
// 樣本不是手寫的，格式與那個版本玩家的 localStorage 完全相同。數值平衡可以改，這裡只檢查玩家擁有的東西沒有遺失或改變。
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BossRecords } from '@/boss/records';
import { GameStorage, type StorageBackend } from '@/core/Storage';
import { EndgameProgress, endgameParticipant } from '@/endgame/EndgameProgress';
import { MODULE_SLOT_IDS } from '@/gear/ModuleTables';
import { hubParticipant } from '@/hub/HubSave';
import { Stash } from '@/hub/Stash';
import { Vendor } from '@/hub/Vendor';
import { Backpack } from '@/loot/Backpack';
import { createPityState } from '@/loot/LootTables';
import { toWeaponDef } from '@/loot/WeaponGenerator';
import { MissionProgress, missionsParticipant } from '@/missions/flow/progress';
import { decodeCloudSave, encodeCloudSave, progressHash } from '@/platform/cloudCodec';
import { Progression } from '@/progression/Progression';
import { progressionParticipant } from '@/progression/save';
import { LEGACY_UNLOCKED_TIERS, SAVE_BACKUP_KEY, SAVE_CORRUPT_KEY, SAVE_FORMAT, SAVE_KEY, SaveSystem, loadoutParticipant, parseSave, type SaveWeapons } from '@/save';
import { AmmoPools } from '@/weapons/AmmoPools';
import type { WeaponDef } from '@/weapons/WeaponDef';
import { defaultLoadout } from '@/weapons/archetypes';

type Json = Record<string, any>; // 樣本是任意 JSON
interface Fixture {
  version: string;
  commit: string;
  main: Json;
  backup: Json | null;
}

const VERSIONS = ['m2-04', 'm2-05', 'v0.2.0', 'v0.3.0', 'v0.4.0', 'm5-01', 'm5-02', 'm5-03', 'm5-05'];
/** 這個版本（含）之後才有的欄位。 */
const has = (version: string, since: string): boolean => VERSIONS.indexOf(version) >= VERSIONS.indexOf(since);
const cache = new Map<string, string>();
function fixture(name: string): Fixture {
  let text = cache.get(name);
  if (text === undefined) cache.set(name, (text = readFileSync(new URL(`./fixtures/saves/${name}.json`, import.meta.url), 'utf8')));
  return JSON.parse(text) as Fixture;
}

class FakeLocalStorage implements StorageBackend {
  data = new Map<string, string>();
  get length() {
    return this.data.size;
  }
  key(i: number) {
    return [...this.data.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

const P = 'shardwake:';
const NOW = Date.UTC(2026, 11, 23);
const storageOf = (main: string | null, backup: string | null = null): FakeLocalStorage => {
  const ls = new FakeLocalStorage();
  if (main !== null) ls.data.set(P + SAVE_KEY, main);
  if (backup !== null) ls.data.set(P + SAVE_BACKUP_KEY, backup);
  return ls;
};

/** 目前版本的存檔系統與全部參與者（與 main.ts 註冊的相同；武器用真正的資料表產生）。 */
function openGame(ls: FakeLocalStorage) {
  const save = new SaveSystem({ storage: new GameStorage({ backend: () => ls }), now: () => NOW, gameVersion: '0.1.0', weaponSlots: 5 });
  save.load();
  const weapons: SaveWeapons & { slots: ({ def: WeaponDef } | null)[]; activeSlot: number } = {
    slots: defaultLoadout().map((def) => ({ def })),
    activeSlot: 0,
    equip(slot, def) {
      this.slots[slot] = def ? { def } : null;
      return null;
    },
    selectSlot(slot) {
      this.activeSlot = slot;
      return true;
    },
  };
  const backpack = new Backpack(weapons.slots.length);
  const ammo = new AmmoPools();
  const pity = createPityState();
  const bosses = new BossRecords();
  const stash = new Stash();
  const vendor = new Vendor({ now: () => NOW });
  const missions = new MissionProgress();
  const progression = new Progression();
  const endgame = new EndgameProgress();
  save.register(loadoutParticipant({ backpack, weapons, ammo, pity }));
  save.register({ id: 'bosses', write: (d) => void (d.bosses = bosses.save()), read: (d) => bosses.load(d.bosses) });
  save.register(progressionParticipant(progression, () => missions.xp));
  save.register(endgameParticipant(endgame));
  save.register(hubParticipant(stash, vendor));
  save.register(missionsParticipant(missions));
  const written = (): Json => JSON.parse(ls.data.get(P + SAVE_KEY)!) as Json;
  return { ls, save, weapons, backpack, ammo, pity, bosses, stash, vendor, missions, progression, endgame, written };
}
type Rig = ReturnType<typeof openGame>;

/** 物品（去掉 format）逐件比對；順序也要相同。 */
const items = (raw: Json[] | undefined): Json[] => (raw ?? []).map(({ format: _f, ...it }) => it);
/** 不隨遊玩改變的內容（寫入時間與版本除外）。 */
const content = (s: Json): Json => {
  const { savedAt: _a, gameVersion: _b, ...rest } = s;
  return rest;
};

/** 玩家擁有的東西和存檔原文完全相同。 */
function expectSameProgress(g: Rig, raw: Json): void {
  expect(g.backpack.items).toEqual(items(raw.inventory));
  raw.equipped.weapons.forEach((w: Json | null, i: number) => {
    const { equipped } = g.backpack;
    if (w === null) {
      expect(equipped[i]).toBeNull();
      expect(g.weapons.slots[i]!.def.id).toBe(defaultLoadout()[i]!.id);
    } else {
      expect(equipped[i]).toEqual(items([w])[0]);
      expect(g.weapons.slots[i]!.def.id).toBe(w.uid);
    }
  });
  expect(g.weapons.activeSlot).toBe(raw.equipped.activeSlot);
  for (const slot of MODULE_SLOT_IDS) {
    const m = raw.equipped.modules?.[slot] ?? null;
    expect(g.backpack.modules[slot]).toEqual(m === null ? null : items([m])[0]);
  }
  expect(g.backpack.credits).toBe(raw.currencies.credits);
  expect(g.backpack.shards).toBe(raw.currencies.shards ?? 0);
  expect(g.ammo.amounts).toEqual(raw.ammo);
  expect(g.pity.misses).toBe(raw.loot.pity);
  expect(g.save.data.profile).toEqual(raw.profile);
  expect(g.save.data.stats).toMatchObject(raw.stats);
  expect(g.stash.items).toEqual(items(raw.stash));
  expect(g.vendor.stock).toEqual(items(raw.vendor?.stock));
  expect(g.vendor.buyback).toEqual((raw.vendor?.buyback ?? []).map((e: Json) => ({ item: items([e.item])[0], price: e.price })));
  expect(Object.fromEntries(Object.entries(g.bosses.records).map(([id, { extra: _x, ...r }]) => [id, r]))).toEqual(raw.bosses ?? {});
  for (const k of ['completed', 'failed', 'abandoned', 'xp', 'credits'] as const) expect(g.missions[k]).toBe(raw.missions?.[k] ?? 0);
  if (raw.missions) {
    expect(g.missions.bestTime).toBe(raw.missions.bestTime);
    expect(g.missions.selection).toEqual(raw.missions.selection);
    expect(g.missions.last).toEqual(raw.missions.last ?? null);
    expect(g.missions.currentSeed()).toBe(raw.missions.seed);
  }
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
});

describe('樣本', () => {
  it('豐富的樣本涵蓋該版本有的功能', () => {
    for (const v of VERSIONS) {
      const { main } = fixture(`${v}-rich`);
      expect(main.format, v).toBe(1);
      expect(main.inventory.length, v).toBeGreaterThanOrEqual(58);
      expect(new Set(main.inventory.map((it: Json) => it.rarity)).size, v).toBe(6);
      const affixes = JSON.stringify(main.inventory);
      for (const el of ['arc', 'thermal', 'corrosive', 'cryo']) expect(affixes, `${v} ${el}`).toContain(el);
      expect(main.equipped.weapons.filter(Boolean), v).toHaveLength(4);
      if (has(v, 'm2-05')) {
        expect(main.inventory.filter((it: Json) => it.locked).length, v).toBeGreaterThan(4);
        expect(main.inventory.filter((it: Json) => it.junk).length, v).toBeGreaterThan(3);
        expect(main.currencies.shards, v).toBeGreaterThan(0);
      }
      if (has(v, 'v0.2.0')) expect(main.inventory.some((it: Json) => it.kind === 'module') && main.equipped.modules.shield !== null, v).toBe(true);
      if (has(v, 'v0.3.0')) expect(main.bosses.gatekeeper.kills, v).toBe(2);
      if (has(v, 'v0.4.0')) expect([main.stash.length, main.vendor.buyback.length, main.missions.completed], v).toEqual([45, 4, 5]);
      if (has(v, 'm5-01')) expect(Object.keys(main.progression.skills).length, v).toBeGreaterThan(5);
      if (has(v, 'm5-02')) expect(main.equipped.modules.grenade !== null && main.equipped.modules.overdrive !== null, v).toBe(true);
      if (has(v, 'm5-03')) expect([main.endgame.unlocked, main.endgame.delve.deepest, main.inventory.some((it: Json) => it.crafts > 0)], v).toEqual([6, 5, true]);
    }
  });
});

describe.each(VERSIONS.flatMap((v) => [`${v}-fresh`, `${v}-rich`]))('升級：%s', (name) => {
  const v = name.replace(/-(fresh|rich)$/, '');
  const raw = (): string => JSON.stringify(fixture(name).main);

  it('讀入後物品、裝備、旗標、貨幣與紀錄完全不變，沒有任何修正或略過', () => {
    const { main } = fixture(name);
    const r = parseSave(main);
    if (r.kind !== 'ok') throw new Error(r.kind);
    expect(r.warnings).toEqual([]);
    const p = r.data.preserved;
    expect([Object.keys(p.fields), p.items, p.stash, p.buyback, Object.keys(p.modules), Object.keys(p.bosses)]).toEqual([[], [], [], [], [], []]);
    const g = openGame(storageOf(raw()));
    expect(g.save.status).toMatchObject({ kind: 'ok', loadedFrom: 'main', migratedFrom: null, hasCorrupt: false });
    expectSameProgress(g, main);
    // 每把武器都能用目前的資料表產生。
    for (const it of [...g.backpack.items, ...g.stash.items]) if (it.kind === 'weapon') expect(() => toWeaponDef(it)).not.toThrow();
  });

  it('舊版本沒有的欄位得到合理的預設值', () => {
    const { main } = fixture(name);
    const g = openGame(storageOf(raw()));
    if (!has(v, 'v0.2.0')) for (const s of MODULE_SLOT_IDS) expect(g.backpack.modules[s]).toBeNull();
    if (!has(v, 'm5-02')) expect([g.backpack.modules.grenade, g.backpack.modules.overdrive]).toEqual([null, null]);
    if (!has(v, 'v0.4.0')) expect([g.stash.count, g.vendor.refreshIndex, g.missions.empty]).toEqual([0, -1, true]);
    // M5-01 之前：任務經驗換算成等級，沒有任務紀錄的從 1 級開始。
    if (!has(v, 'm5-01')) {
      const total = main.missions?.xp ?? 0;
      const fresh = new Progression();
      fresh.addXp(total);
      expect([g.progression.level, g.progression.xp, g.progression.pointsSpent]).toEqual([fresh.level, fresh.xp, 0]);
      if (name === 'v0.4.0-rich') expect(g.progression.level).toBeGreaterThan(1);
    } else {
      expect(g.progression.snapshot()).toMatchObject({ level: main.progression.level, xp: main.progression.xp, ranks: main.progression.skills, unknown: {} });
    }
    // M5-03 之前：原本能選的難度 1–4 仍然可選。
    if (!has(v, 'm5-03')) expect([g.endgame.unlocked, g.endgame.deepest, g.endgame.weekly]).toEqual([LEGACY_UNLOCKED_TIERS, 0, null]);
    else expect([g.endgame.unlocked, g.endgame.deepest]).toEqual([main.endgame.unlocked, main.endgame.delve.deepest]);
  });

  it('再存一次再讀：內容相同，原文成為備份；第二次之後寫出的內容固定', () => {
    const { main } = fixture(name);
    const g = openGame(storageOf(raw()));
    expect(g.save.save('test').ok).toBe(true);
    expect(g.ls.data.get(P + SAVE_BACKUP_KEY)).toBe(raw());
    // 舊版本已有的欄位原樣寫回（progression 與 endgame 是新欄位時由升級補上）。
    const once = g.written();
    for (const [k, value] of Object.entries(content(main))) {
      if (k === 'progression' && !has(v, 'm5-01')) continue;
      // 統計與貨幣可能多出之後才有的項目（0）。
      if (k === 'stats' || k === 'currencies') expect(once[k]).toMatchObject(value);
      else if (k === 'equipped') expect(once.equipped).toMatchObject(value);
      else expect(once[k], k).toEqual(value);
    }
    const again = openGame(storageOf(g.ls.data.get(P + SAVE_KEY)!));
    expectSameProgress(again, main);
    again.save.save('test');
    expect(content(again.written())).toEqual(content(once));
  });

  it('匯出 → 在另一台裝置匯入：內容相同', () => {
    const { main } = fixture(name);
    const a = openGame(storageOf(raw()));
    const text = a.save.exportString();
    const b = openGame(new FakeLocalStorage());
    const r = b.save.importString(text);
    const worn = main.equipped.weapons.filter(Boolean).length + Object.values(main.equipped.modules ?? {}).filter(Boolean).length;
    expect(r).toEqual({ ok: true, items: main.inventory.length + worn + (main.stash?.length ?? 0) + (main.vendor?.buyback.length ?? 0) });
    expectSameProgress(b, main);
    a.save.save('test');
    expect(content(b.written())).toEqual(content(a.written()));
    // 舊版本自己匯出的字串（內容就是當時的存檔原文）也能匯入。
    const c = openGame(new FakeLocalStorage());
    expect(c.save.importString(`SHARDWAKE-SAVE:${btoa(String.fromCharCode(...new TextEncoder().encode(raw())))}`).ok).toBe(true);
    expectSameProgress(c, main);
  });

  it('主存檔損毀或截斷：改用備份，原始資料保留，下一次存檔不會蓋掉', () => {
    const text = raw();
    const backup = fixture(name).backup ?? fixture(name).main;
    for (const broken of [text.slice(0, Math.floor(text.length / 2)), text.slice(0, -1), text.replace('"inventory":[', '"inventory":{'), '', 'null', '\u0000'.repeat(64)]) {
      const g = openGame(storageOf(broken, JSON.stringify(backup)));
      expect(g.save.status).toMatchObject({ kind: 'ok', loadedFrom: 'backup', hasCorrupt: true });
      expectSameProgress(g, backup);
      g.save.save('test');
      expectSameProgress(openGame(storageOf(g.ls.data.get(P + SAVE_KEY)!)), backup);
      expect(JSON.parse((JSON.parse(g.ls.data.get(P + SAVE_CORRUPT_KEY)!) as string[])[0]!).main).toBe(broken);
    }
  });

  it('雲端編碼往返：解開後逐位元組相同，指紋不變，放得進 64 KiB', async () => {
    const g = openGame(storageOf(raw()));
    for (const json of [raw(), g.save.snapshotJson()]) {
      const e = await encodeCloudSave(json);
      if (!e.ok) throw new Error(`超過上限 ${e.bytes}`);
      expect(e.bytes).toBeLessThan(40 * 1024);
      // 平台以 JSON 保存。
      const d = await decodeCloudSave(JSON.parse(JSON.stringify(e.data)), SAVE_FORMAT);
      if (d.kind !== 'ok') throw new Error(d.kind);
      expect(d.json).toBe(json);
      expect(progressHash(d.json)).toBe(progressHash(json));
      const parsed = parseSave(JSON.parse(d.json));
      expect(parsed.kind === 'ok' && parsed.warnings).toEqual([]);
    }
  });
});

describe('舊版本開啟新版本的存檔後再回到目前版本', () => {
  const newest = fixture('m5-05-rich').main;
  const plain = (it: Json): Json => {
    const { format: _f, crafts: _c, ...rest } = it;
    return rest;
  };
  const byUid = (list: Json[]): Json[] => list.map(plain).sort((a, b) => (a.uid < b.uid ? -1 : 1));

  // 樣本：那個舊版本讀入 m5-05-rich、多賺 100 晶幣、寫回（格式都是 1，所以舊版本會讀取並寫入，不進保護模式）。
  it.each(VERSIONS.slice(0, -1))('%s：物品、裝備、紀錄都還在；只有改造次數（M5-03 之前）與認不得的商人庫存會消失', (v) => {
    const g = openGame(storageOf(JSON.stringify(fixture(`${v}-reopened`).main)));
    expect(g.save.status).toMatchObject({ kind: 'ok', loadedFrom: 'main' });
    expect(g.backpack.credits).toBe(newest.currencies.credits + 100);
    expect(g.backpack.shards).toBe(newest.currencies.shards);
    // 背包順序會變（舊版本認不得的模組移到末尾），內容不變。
    expect(byUid(g.backpack.items)).toEqual(byUid(newest.inventory));
    expect(g.backpack.equipped.map((it) => it && plain(it))).toEqual(newest.equipped.weapons.map((it: Json | null) => it && plain(it)));
    for (const s of MODULE_SLOT_IDS) expect(g.backpack.modules[s] && plain(g.backpack.modules[s]), s).toEqual(plain(newest.equipped.modules[s]));
    expect(byUid(g.stash.items)).toEqual(byUid(newest.stash));
    expect(byUid(g.vendor.buyback.map((e) => e.item))).toEqual(byUid(newest.vendor.buyback.map((e: Json) => e.item)));
    const stock = byUid(newest.vendor.stock).filter((it) => has(v, 'm5-02') || !has(v, 'v0.4.0') || it.variant === undefined);
    expect(byUid([...g.vendor.stock])).toEqual(stock);
    expect(g.bosses.records.gatekeeper).toMatchObject(newest.bosses.gatekeeper);
    expect(g.missions.snapshot()).toMatchObject({ completed: newest.missions.completed, xp: newest.missions.xp, seed: newest.missions.seed });
    expect(g.progression.snapshot()).toMatchObject({ level: newest.progression.level, xp: newest.progression.xp, ranks: newest.progression.skills });
    expect(g.endgame.snapshot()).toMatchObject({ unlocked: newest.endgame.unlocked, weekly: newest.endgame.weekly, delve: newest.endgame.delve });
    // 改造次數：認不得 crafts 的版本會丟掉（背包、倉庫、裝備中）；認不得整件物品的版本（手雷、超載核心）原樣保留。
    const crafted = (list: Json[]): number => list.filter((it) => it.crafts > 0).length;
    const before = crafted(newest.inventory);
    if (has(v, 'm5-03')) expect(crafted(g.backpack.items)).toBe(before);
    else expect(crafted(g.backpack.items)).toBeLessThan(before);
  });
});
