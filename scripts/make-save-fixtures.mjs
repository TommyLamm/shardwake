// 各版本的存檔樣本（M5-08 存檔相容測試）。
//
//   node scripts/make-save-fixtures.mjs                 重新產生全部樣本（tests/fixtures/saves/）
//   node scripts/make-save-fixtures.mjs --only v0.4.0   只處理一個版本
//   node scripts/make-save-fixtures.mjs --stats <檔案>  另外輸出每件武器在當時資料表下的傷害、射速、彈匣（檢查用，不提交）
//
// 做法：每個版本以 `git worktree add --detach` 取出當時的原始碼（系統暫存目錄，結束時 `git worktree remove`），用 Vite 載入
// 「那個版本自己的」SaveSystem、存檔參與者、背包、生成器、商人、任務紀錄等模組，照遊戲的操作順序玩一輪，再由那個版本寫出 localStorage 的內容。
// 不手寫任何存檔欄位；版本沒有的功能（模組不存在）自動跳過。時間與種子固定，重跑結果相同。
//
// 每個版本的樣本：
//   <版本>-fresh.json    剛開始玩：撿了幾件武器、裝備一把、一點晶幣
//   <版本>-rich.json     內容豐富：背包 58/60、各稀有度與元素、裝備中、鎖定／垃圾、模組、倉庫、商人、Boss、任務、技能、製作、終局（依版本）
//   <版本>-reopened.json 最新樣本（m5-05-rich）拿給那個舊版本開啟、多賺 100 晶幣後由舊版本寫回的結果
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(REPO, 'tests/fixtures/saves');
const VERSIONS = [
  { id: 'm2-04', commit: '81da741', label: 'M2-04 本機存檔' },
  { id: 'm2-05', commit: '470a36d', label: 'M2-05 背包' },
  { id: 'v0.2.0', commit: 'd43ae4b', label: 'v0.2.0（M2-06 裝備模組）' },
  { id: 'v0.3.0', commit: 'c54fe87', label: 'v0.3.0（M3-04 Boss 紀錄）' },
  { id: 'v0.4.0', commit: '1565455', label: 'v0.4.0（M4-05 任務流程）' },
  { id: 'm5-01', commit: 'b83d9ea', label: 'M5-01 等級與技能' },
  { id: 'm5-02', commit: '1ec811a', label: 'M5-02 手雷與超載' },
  { id: 'm5-03', commit: 'c1a388e', label: 'M5-03 終局與製作' },
];
/** 最新的樣本：也拿來給每個舊版本開啟。 */
const NEWEST = { id: 'm5-05', commit: '51894d4', label: 'M5-01～M5-07 合併後（main 51894d4）' };

const argv = process.argv.slice(2);
const arg = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : null);
const only = arg('--only');
const statsFile = arg('--stats');

const KEY = 'shardwake:save:v1';
const T0 = Date.UTC(2026, 11, 1, 12, 0, 0);
const ELEMENTS = ['arc', 'thermal', 'corrosive', 'cryo'];
const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'prototype'];
const seedOf = (i) => (Math.imul(i + 1, 0x9e3779b1) ^ 0x2c1b3c6d) >>> 0;

/** 載入某份原始碼的模組（不存在時 null）。套件一律用目前工作區的 node_modules。 */
async function openSource(root) {
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    resolve: { alias: { '@': join(root, 'src') } },
    define: { __APP_VERSION__: JSON.stringify('0.1.0') },
    plugins: [
      {
        name: 'repo-packages',
        enforce: 'pre',
        async resolveId(id, importer) {
          if (/^[./@\0]|^[a-z]:/i.test(id) && !/^@(dimforge|recast-navigation|tweakpane)\//.test(id)) return null;
          if (importer && importer.replaceAll('\\', '/').includes('/node_modules/')) return null;
          return this.resolve(id, join(REPO, 'src/main.ts'), { skipSelf: true });
        },
      },
    ],
  });
  return {
    load: async (path) => (existsSync(join(root, 'src', path)) ? server.ssrLoadModule(`/src/${path}`) : null),
    close: () => server.close(),
  };
}

/** 記憶體版 localStorage。 */
function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    get length() {
      return data.size;
    },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
  };
}

/** 用某個版本的模組組出「遊戲」：存檔系統 + 那個版本有的全部參與者。 */
async function openGame(src, initial) {
  const m = {
    storage: await src.load('core/Storage.ts'),
    save: await src.load('save/index.ts'),
    backpack: await src.load('loot/Backpack.ts'),
    gen: await src.load('loot/WeaponGenerator.ts'),
    pity: await src.load('loot/LootTables.ts'),
    ammo: await src.load('weapons/AmmoPools.ts'),
    arch: await src.load('weapons/archetypes.ts'),
    affix: await src.load('loot/affixes/index.ts'),
    inventory: await src.load('inventory/Inventory.ts'),
    module: await src.load('gear/ModuleGenerator.ts'),
    moduleTables: await src.load('gear/ModuleTables.ts'),
    records: await src.load('boss/records.ts'),
    gatekeeper: await src.load('boss/gatekeeper.ts'),
    stash: await src.load('hub/Stash.ts'),
    vendor: await src.load('hub/Vendor.ts'),
    hubSave: await src.load('hub/HubSave.ts'),
    missions: await src.load('missions/flow/progress.ts'),
    rewards: await src.load('missions/flow/rewards.ts'),
    seed: await src.load('missions/generator/seed.ts'),
    progression: await src.load('progression/Progression.ts'),
    progressionSave: await src.load('progression/save.ts'),
    skills: await src.load('progression/skills.ts'),
    endgame: await src.load('endgame/EndgameProgress.ts'),
    craft: await src.load('crafting/craft.ts'),
  };
  const local = memoryStorage(initial);
  let now = T0;
  const clock = () => now;
  const save = new m.save.SaveSystem({ storage: new m.storage.GameStorage({ backend: () => local }), now: clock, gameVersion: '0.1.0', weaponSlots: 5 });
  save.load();
  const weapons = {
    slots: m.arch.defaultLoadout().map((def) => (def ? { def } : null)),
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
  const backpack = new m.backpack.Backpack(weapons.slots.length);
  const ammo = new m.ammo.AmmoPools();
  const pity = m.pity.createPityState();
  save.register(m.save.loadoutParticipant({ backpack, weapons, ammo, pity }));
  const g = { m, local, save, weapons, backpack, ammo, pity, stats: save.data.stats, now: clock };
  if (m.inventory) g.inventory = new m.inventory.Inventory({ backpack, weapons, toDef: (it) => m.gen.toWeaponDef(it), defaults: () => m.arch.defaultLoadout() });
  if (m.records) {
    g.bosses = new m.records.BossRecords();
    save.register({ id: 'bosses', write: (d) => void (d.bosses = g.bosses.save()), read: (d) => g.bosses.load(d.bosses) });
  }
  if (m.hubSave) {
    g.stash = new m.stash.Stash();
    g.vendor = new m.vendor.Vendor({ now: clock });
    save.register(m.hubSave.hubParticipant(g.stash, g.vendor));
  }
  if (m.missions) {
    g.missions = new m.missions.MissionProgress();
    save.register(m.missions.missionsParticipant(g.missions));
  }
  if (m.progression) {
    g.progression = new m.progression.Progression();
    save.register(m.progressionSave.progressionParticipant(g.progression, () => g.missions?.xp ?? 0));
  }
  if (m.endgame) {
    g.endgame = new m.endgame.EndgameProgress();
    save.register(m.endgame.endgameParticipant(g.endgame));
  }
  /** 遊玩一段時間（秒）。 */
  g.play = (s) => {
    now += Math.round(s * 1000);
    save.data.profile.playTime += s;
  };
  g.stat = (id, n = 1) => {
    save.data.stats[id] = (save.data.stats[id] ?? 0) + n;
  };
  /** 拾取（與 LootSetup 相同：寫入取得時間、累計統計）。 */
  g.pickup = (item) => {
    g.play(7.3);
    item.acquiredAt = now;
    if (!backpack.add(item)) throw new Error('背包滿了');
    g.stat(item.kind === 'module' ? 'modulesLooted' : 'weaponsLooted');
    return item;
  };
  g.equip = (item, slot) => {
    if (g.inventory) {
      const r = g.inventory.equip(item.uid, slot);
      if (!r.ok) throw new Error(`裝備失敗：${r.reason}`);
      return;
    }
    // M2-04 沒有背包介面：與 LootSetup 的「裝備並換下」相同。
    const old = backpack.equippedAt(slot, weapons.slots[slot]?.def.id);
    backpack.remove(item.uid);
    weapons.equip(slot, m.gen.toWeaponDef(item));
    backpack.setEquipped(slot, item);
    if (old) backpack.add(old);
  };
  return g;
}

const elementOf = (item) => item.affixes.map((a) => a.id && ELEMENTS.find((e) => a.id.includes(e))).find(Boolean) ?? null;
const dump = (g) => {
  const parse = (k) => (g.local.data.has(k) ? JSON.parse(g.local.data.get(k)) : null);
  return { main: parse(KEY), backup: parse(`${KEY}:backup`) };
};

/** 剛開始玩。 */
function playFresh(g) {
  g.play(95);
  const items = [1, 2, 3].map((i) => g.pickup(g.m.gen.generate({ level: 8 + i, seed: seedOf(i), rarity: i === 3 ? 'uncommon' : 'common' })));
  g.equip(items[2], items[2].archetype === 'sniper' ? 3 : 0);
  g.stat('creditsEarned', g.backpack.addCredits(37));
  g.stat('chestsOpened');
  g.stat('targetsKilled', 12);
  if (g.vendor) g.vendor.refresh(0);
  if (g.missions) g.missions.currentSeed();
  g.pity.misses = 3;
  g.ammo.amounts.normal = Math.max(0, g.ammo.amounts.normal - 40);
  const r = g.save.save('pause');
  if (!r.ok || !r.persistent) throw new Error('寫入失敗');
}

/** 內容豐富。 */
function playRich(g) {
  playFresh(g);
  const { m, backpack } = g;
  const inv = g.inventory;
  g.play(5400);
  let n = 100;
  const seen = new Set();
  const weapon = (rarity, level) => {
    for (;;) {
      const it = m.gen.generate({ level, seed: seedOf(n++), rarity });
      if (!seen.has(it.uid)) return seen.add(it.uid), it;
    }
  };
  const elemental = (el, rarity) => {
    for (let i = 0; i < 5000; i++) {
      const it = weapon(rarity, 20);
      if (elementOf(it) === el) return it;
    }
    throw new Error(`找不到 ${el} 元素的武器`);
  };
  const lowest = (n2) => {
    const k = g.endgame ? 30 : 12;
    return Math.min(50, k + (n2 % 9));
  };

  // 晶幣先放一筆，讓後面的購買與製作付得起。
  g.stat('creditsEarned', backpack.addCredits(48_650));

  // 第一輪：分解與賣掉一些，得到碎片與買回清單。
  const chaff = Array.from({ length: 10 }, (_, i) => g.pickup(weapon(RARITIES[i % 3], 9)));
  if (inv) {
    for (const it of chaff.slice(0, 6)) if (!inv.setJunk(it.uid, true).ok) throw new Error('標記垃圾失敗');
    if (!inv.salvageJunk().ok) throw new Error('分解失敗');
  }
  if (g.vendor) {
    for (const it of chaff.slice(6)) if (!g.vendor.sell(it.uid, backpack).ok) throw new Error('賣出失敗');
  }

  // 裝備：四把有元素的武器（第 3 欄維持原型武器）。
  const slots = [0, 1, 3, 4];
  ELEMENTS.forEach((el, i) => g.equip(g.pickup(elemental(el, ['rare', 'epic', 'legendary', 'epic'][i])), slots[i]));
  g.weapons.selectSlot(3);

  // 模組：每一欄裝一個傳說或史詩；手雷與超載核心收集每一種類型。
  const slotIds = m.module ? [...(m.moduleTables.MODULE_SLOT_IDS ?? [])] : [];
  const moduleOf = (slot, rarity, variant) => {
    const it = m.module.generateModule({ level: 18, seed: seedOf(n++), slot, rarity, ...(variant ? { variant } : {}) });
    seen.add(it.uid);
    return it;
  };
  for (const [i, slot] of slotIds.entries()) {
    const it = g.pickup(moduleOf(slot, i % 2 ? 'epic' : 'legendary'));
    if (!inv.equipModule(it.uid).ok) throw new Error('裝備模組失敗');
  }

  // 倉庫：45 件（武器與模組）。
  if (g.stash) {
    const kept = Array.from({ length: 45 }, (_, i) => g.pickup(slotIds.length && i % 3 === 2 ? moduleOf(slotIds[i % slotIds.length], RARITIES[i % 5]) : weapon(RARITIES[i % 6], lowest(i))));
    inv.setLocked(kept[4].uid, true);
    const r = g.stash.deposit(kept.map((it) => it.uid), backpack);
    if (r.moved !== kept.length) throw new Error('存入倉庫失敗');
  }

  // 背包：58 件，各稀有度與元素都有。
  let i = 0;
  while (backpack.count < 58) {
    const it = i < 4 ? elemental(ELEMENTS[i], 'rare') : slotIds.length && i % 4 === 3 ? moduleOf(slotIds[(i >> 2) % slotIds.length], RARITIES[(i >> 2) % 5]) : weapon(RARITIES[i % 6], lowest(i));
    g.pickup(it);
    i++;
  }
  if (inv) {
    backpack.items.forEach((it, k) => {
      if (k % 7 === 2) inv.setLocked(it.uid, true);
      else if (k % 9 === 4) inv.setJunk(it.uid, true);
    });
    inv.setLocked(inv.slotItem(0).uid, true);
  }

  if (g.bosses) {
    const id = m.gatekeeper?.GATEKEEPER?.id ?? 'gatekeeper';
    g.bosses.attempt(id);
    g.bosses.attempt(id);
    g.bosses.victory(id, 143.27, 1, g.now());
    g.play(600);
    g.bosses.attempt(id);
    g.bosses.victory(id, 118.94, 2, g.now());
  }

  if (g.missions) {
    const sels = [
      { biome: 'skyCity', difficulty: 0, objective: 'exterminate', modifiers: [] },
      { biome: 'skyCity', difficulty: 1, objective: 'uplink', modifiers: ['lowGravity'] },
      { biome: 'skyCity', difficulty: 1, objective: 'cores', modifiers: [] },
      { biome: 'skyCity', difficulty: 2, objective: 'assassinate', modifiers: ['eliteSurge', 'timeLimit'] },
      { biome: 'skyCity', difficulty: 2, objective: 'boss', modifiers: ['shieldBoost'] },
      { biome: 'skyCity', difficulty: 3, objective: 'exterminate', modifiers: ['lowGravity', 'shieldBoost'] },
      { biome: 'skyCity', difficulty: 3, objective: 'boss', modifiers: [] },
    ];
    const results = ['success', 'success', 'failed', 'success', 'abandoned', 'success', 'success'];
    sels.forEach((selection, k) => {
      const seed = g.missions.currentSeed();
      const kills = 40 + k * 7;
      const time = 612.4 - k * 31.7;
      g.play(time);
      const result = results[k];
      const reward = m.rewards.computeReward(selection, { result, kills, respawnsUsed: k % 2, bossDefeated: result === 'success' });
      g.missions.setSelection(selection);
      g.missions.record({ result, reason: null, seedText: m.seed.formatSeed(seed), selection, stats: { time, kills }, reward, headshotRate: 0.3 });
      g.stat('creditsEarned', backpack.addCredits(reward.credits));
      g.stat('targetsKilled', kills);
      g.progression?.addXp(reward.xp);
      if (result === 'success') g.endgame?.complete(selection.difficulty);
      g.stat('missionReturns');
    });
    g.vendor.refresh(g.save.data.stats.missionReturns);
    const buy = g.vendor.stock.find((it) => g.vendor.priceOf(it) <= backpack.credits);
    if (!buy || !g.vendor.buy(buy.uid, backpack).ok) throw new Error('購買失敗');
  }

  if (g.progression) {
    g.progression.addXp(26_000);
    // 平均投入三條樹，留 2 點沒有用。
    for (let guard = 0; g.progression.pointsFree > 2 && guard < 200; guard++) {
      const free = m.skills.SKILL_NODES.filter((d) => g.progression.blockOf(d.id) === null);
      if (free.length === 0) break;
      g.progression.buy(free[guard % free.length].id);
    }
  }

  if (g.endgame) {
    g.endgame.unlock(6);
    g.endgame.recordDive();
    for (const layer of [1, 2, 3, 4, 5]) g.endgame.recordLayer(layer, 3);
    g.endgame.recordDelveEnd(true);
    g.endgame.recordDive();
    g.endgame.recordLayer(1, 4);
    g.endgame.recordDelveEnd(false);
    g.endgame.recordWeekly(2970, 287.46);
    g.endgame.recordWeekly(2970, 301.2);
  }

  if (m.craft) {
    backpack.addShards(4000);
    const cap = m.craft.enhanceCap(6);
    const done = { reroll: 0, enhance: 0, infuse: 0 };
    for (const it of [...backpack.items.slice(10), inv.slotItem(1), backpack.modules.shield]) {
      const reqs = [
        { op: 'reroll', slot: 0 },
        { op: 'enhance', levels: 1 },
        { op: 'infuse', element: 'cryo' },
      ];
      for (const req of reqs) if (done[req.op] < 4 && m.craft.craft(it, req, backpack, cap).ok) done[req.op]++;
    }
    if (Object.values(done).some((x) => x < 4)) throw new Error(`製作次數不足 ${JSON.stringify(done)}`);
  }

  g.stat('chestsOpened', 46);
  g.pity.misses = 11;
  g.ammo.amounts.normal = 214;
  g.ammo.amounts.heavy = 7;
  const r = g.save.save('level');
  if (!r.ok || !r.persistent) throw new Error('寫入失敗');
  // 確認樣本確實「豐富」：各稀有度、各元素、裝備中。
  const all = [...backpack.items.filter((it) => it.kind === 'weapon')];
  for (const rar of RARITIES) if (!all.some((it) => it.rarity === rar)) throw new Error(`沒有 ${rar}`);
  for (const el of ELEMENTS) if (!all.some((it) => elementOf(it) === el)) throw new Error(`背包沒有 ${el}`);
}

function write(name, meta, d) {
  // 存檔原文 = JSON.stringify(main)：鍵的順序照原本寫入的順序。
  writeFileSync(join(OUT, `${name}.json`), `${JSON.stringify({ ...meta, main: d.main, backup: d.backup })}\n`);
  const kib = (JSON.stringify(d.main).length / 1024).toFixed(1);
  console.log(`  ${name}: ${d.main.inventory.length} 件・晶幣 ${d.main.currencies.credits}・${kib} KiB・欄位 ${Object.keys(d.main).join(' ')}`);
}

mkdirSync(OUT, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'shardwake-saves-'));
const statsOut = {};
const git = (...a) => execFileSync('git', ['-C', REPO, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const captureStats = (g, id) => {
  const items = [...g.backpack.items, ...(g.stash?.items ?? []), ...g.backpack.equipped.filter(Boolean)].filter((it) => it.kind === 'weapon');
  statsOut[id] = Object.fromEntries(items.map((it) => {
    const s = g.m.gen.summarizeItem(it);
    return [it.uid, [s.damage, s.rpm, s.capacity, s.dps]];
  }));
};

const checkout = (v) => {
  const dir = join(tmp, v.id);
  git('worktree', 'add', '--detach', '--force', dir, v.commit);
  return dir;
};
const metaOf = (v, kind) => ({ version: v.id, commit: v.commit, label: v.label, kind });

/** 一個版本的 fresh 與 rich；回傳 rich。 */
async function sample(src, v) {
  let rich = null;
  for (const [kind, play] of [['fresh', playFresh], ['rich', playRich]]) {
    const g = await openGame(src, {});
    play(g);
    if (kind === 'rich') captureStats(g, v.id);
    rich = dump(g);
    write(`${v.id}-${kind}`, metaOf(v, kind), rich);
  }
  return rich;
}

/** 取出原始碼、執行、關閉並移除暫時工作區。 */
async function withVersion(v, run) {
  console.log(`${v.label} ${v.commit}`);
  const dir = checkout(v);
  try {
    const src = await openSource(dir);
    try {
      return await run(src);
    } finally {
      await src.close();
    }
  } finally {
    git('worktree', 'remove', '--force', dir);
  }
}

try {
  const newest = await withVersion(NEWEST, (src) => sample(src, NEWEST));
  for (const v of VERSIONS) {
    if (only && v.id !== only) continue;
    await withVersion(v, async (src) => {
      await sample(src, v);
      // 舊版本讀新版本的存檔：開啟 → 多賺 100 晶幣 → 寫回。
      const g = await openGame(src, { [KEY]: JSON.stringify(newest.main) });
      if (g.save.status.kind !== 'ok' || g.save.status.loadedFrom !== 'main') throw new Error(`舊版本無法讀取新存檔：${g.save.status.reason}`);
      g.play(60);
      g.backpack.addCredits(100);
      if (!g.save.save('level').persistent) throw new Error('寫入失敗');
      write(`${v.id}-reopened`, metaOf(v, 'reopened'), { main: dump(g).main, backup: null });
      // 格式號比舊版本新：必須進入保護模式且一個位元組都不改。
      const raw = JSON.stringify({ ...newest.main, format: 2 });
      const p = await openGame(src, { [KEY]: raw });
      p.backpack.addCredits(100);
      p.save.save('level');
      const kept = p.local.data.get(KEY) === raw;
      console.log(`  格式 2 的存檔：${p.save.status.kind}，內容${kept ? '沒有被改寫' : '被改寫了！'}`);
      if (p.save.status.kind !== 'protected' || !kept) throw new Error('舊版本沒有保護較新格式的存檔');
    });
  }
  if (statsFile) writeFileSync(statsFile, JSON.stringify(statsOut));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
