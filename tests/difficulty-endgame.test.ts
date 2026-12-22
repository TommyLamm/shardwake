// M5-03：難度 1–10 與解鎖（新／舊存檔、重新整理）、深潛（繼續、撤離、失敗、重新整理、最深層數、獎金池不重複）、每週挑戰。
// 工坊與經濟的測試在 crafting.test.ts。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ENEMY_DIFFICULTY, difficultyLabel, difficultyTier } from '@/ai/difficulty';
import { GameStorage, type StorageBackend } from '@/core/Storage';
import { DELVE_MODIFIERS, DELVE_OBJECTIVES, ENDGAME_CONFIG } from '@/endgame/config';
import { Delve, delveLayer, delveModifiers, delveShards, layerCurve } from '@/endgame/Delve';
import { EndgameProgress, endgameParticipant } from '@/endgame/EndgameProgress';
import { bossMarkdown, bossTimeRows, delveMarkdown, difficultyMarkdown, difficultyRows } from '@/endgame/balance';
import { setupEndgame } from '@/endgame/setup';
import { WEEKLY_DIFFICULTY, weekIndex, weeklyChallenge } from '@/endgame/weekly';
import { DROP_CONFIG, dropRarityWeights, softDifficulty, weightShares } from '@/loot/LootTables';
import { RARITY_IDS } from '@/loot/tables/rarity';
import { MISSION_FLOW_CONFIG, MODIFIER_IDS, type MissionSelection } from '@/missions/flow/config';
import type { DebriefData, MissionRun } from '@/missions/flow/MissionFlow';
import { computeReward, estimateReward } from '@/missions/flow/rewards';
import { createSaveData, parseSave, serializeSave } from '@/save';
import { SaveSystem } from '@/save/SaveSystem';
import { LEGACY_UNLOCKED_TIERS } from '@/save/schema';

const TIERS = ENEMY_DIFFICULTY.tiers;
const sel = (difficulty: number, patch: Partial<MissionSelection> = {}): MissionSelection => ({ biome: 'skyCity', difficulty, objective: 'exterminate', modifiers: [], ...patch });

class MemoryBackend implements StorageBackend {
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

/** 一次「開啟遊戲」：同一個 backend 再呼叫一次就是重新整理。 */
function boot(ls: StorageBackend | null, now = 1_800_000_000_000) {
  let clock = 1000;
  const save = new SaveSystem({ storage: new GameStorage({ backend: () => ls }), now: () => (clock += 5000), gameVersion: '0.1.0', weaponSlots: 5 });
  save.load();
  const wallet = { shards: 0 };
  const messages: string[] = [];
  const time = { now };
  const endgame = setupEndgame({
    panel: { bindConfig: () => undefined, bindButtons: () => undefined } as never,
    save,
    addShards: (n) => void (wallet.shards += n),
    baseLevel: () => 10,
    message: (text) => void messages.push(text),
    now: () => time.now,
  });
  /** 任務結果（只含 settle 需要的欄位）。 */
  const settle = (seed: number, selection: MissionSelection, result: DebriefData['result'], credits = 1000, t = 300): boolean => {
    const dive = endgame.settle({ mission: { seed } } as unknown as MissionRun, { result, selection, reward: { credits }, stats: { time: t } } as unknown as DebriefData);
    save.request('mission');
    save.flush('mission');
    return dive;
  };
  return { save, endgame, wallet, messages, settle, time };
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());

describe('難度表', () => {
  it('共 10 階；原有 4 階的名稱、索引與數值不變', () => {
    expect(TIERS.length).toBe(10);
    expect(TIERS.slice(0, 4).map((t) => [t.name, t.health, t.damage, t.levelBonus, t.eliteChance, t.budget, t.pressure])).toEqual([
      ['標準', 1, 1, 0, 0.06, 1, 1],
      ['困難', 1.35, 1.2, 3, 0.12, 1.2, 1.15],
      ['專家', 1.8, 1.45, 6, 0.2, 1.4, 1.3],
      ['大師', 2.4, 1.75, 10, 0.3, 1.6, 1.45],
    ]);
    expect(new Set(TIERS.map((t) => t.name)).size).toBe(10);
    expect(difficultyLabel(0)).toBe('1 標準');
    expect(difficultyLabel(99)).toBe('10 終焉');
  });

  it('每一階都比前一階難、獎勵更高；最高階的掉落正好到物品等級上限', () => {
    expect(MISSION_FLOW_CONFIG.rewards.difficulty.length).toBe(TIERS.length);
    for (let i = 1; i < TIERS.length; i++) {
      const [a, b] = [TIERS[i - 1]!, TIERS[i]!];
      for (const k of ['health', 'damage', 'speed', 'levelBonus', 'eliteChance', 'budget', 'pressure'] as const) expect(b[k], `${b.name} ${k}`).toBeGreaterThan(a[k]);
      for (const k of ['reaction', 'spread'] as const) expect(b[k], `${b.name} ${k}`).toBeLessThan(a[k]);
      expect(MISSION_FLOW_CONFIG.rewards.difficulty[i]!).toBeGreaterThan(MISSION_FLOW_CONFIG.rewards.difficulty[i - 1]!);
    }
    expect(10 + TIERS.at(-1)!.levelBonus).toBe(50);
    // 同時敵人數的上限（效能）：最高階不超過 1.7 倍。
    expect(TIERS.at(-1)!.pressure).toBeLessThanOrEqual(1.7);
  });

  it('掉落品質隨難度提高；前 4 階的難度加成與原本相同', () => {
    for (const d of [0, 1, 2, 3]) expect(softDifficulty(d)).toBe(d);
    for (const src of Object.values(DROP_CONFIG.sources)) {
      let last = -1;
      for (let d = 0; d < TIERS.length; d++) {
        const s = weightShares(dropRarityWeights(src, d, 0));
        const high = s.epic + s.legendary + s.prototype;
        expect(RARITY_IDS.reduce((a, r) => a + s[r], 0)).toBeCloseTo(1, 6);
        expect(high).toBeGreaterThanOrEqual(last);
        last = high;
      }
    }
  });

  it('平衡：同級裝備的擊殺時間逐階變長但不超過 1.6 倍；沒換裝備時明顯較難', () => {
    const rows = difficultyRows();
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i]!.onLevel).toBeGreaterThan(rows[i - 1]!.onLevel);
      expect(rows[i]!.onLevel).toBeLessThan(1.6);
      expect(rows[i]!.underLevel).toBeGreaterThan(rows[i]!.onLevel * 1.15);
      expect(rows[i]!.underLevel).toBeLessThan(2.5);
    }
  });
});

describe('Boss 通關時間（模型）', () => {
  it('同級裝備：難度 10 不超過 8.5 分鐘、不超過難度 4 的 1.3 倍；深潛極限不超過 12.5 分鐘', () => {
    const rows = bossTimeRows();
    for (const r of rows) {
      expect(r.onLevel).toBeLessThan(8.5);
      expect(r.delveMax).toBeLessThan(12.5);
      expect(r.under).toBeLessThan(12.5);
      expect(r.skilled).toBeLessThan(r.onLevel);
    }
    expect(rows[9]!.onLevel / rows[3]!.onLevel).toBeLessThan(1.3);
  });

  it('深潛：守門者的血量增加得比一般敵人少', () => {
    for (const n of [2, 10, 1000]) expect(delveLayer(1, 9, n).bossHealth).toBeLessThan(delveLayer(1, 9, n).health);
    expect(delveLayer(1, 9, 1e9).bossHealth).toBeLessThanOrEqual(1.5);
  });
});

describe('難度解鎖', () => {
  it('新存檔只有難度 1；完成最高的已解鎖難度才解鎖下一級，失敗與低難度不解鎖', () => {
    const p = new EndgameProgress();
    expect(p.unlocked).toBe(1);
    expect(p.complete(0)).toBe(1);
    expect(p.complete(0)).toBeNull();
    // 除錯路由完成未解鎖的難度不會跳級。
    expect(p.complete(7)).toBeNull();
    expect(p.unlocked).toBe(2);
    for (let i = 1; i < 9; i++) expect(p.complete(i)).toBe(i + 1);
    expect(p.unlocked).toBe(10);
    expect(p.complete(9)).toBeNull();

    const b = boot(new MemoryBackend());
    b.settle(1, sel(0), 'failed');
    b.settle(1, sel(0), 'abandoned');
    expect(b.endgame.progress.unlocked).toBe(1);
    b.settle(1, sel(0), 'success');
    expect(b.endgame.progress.unlocked).toBe(2);
    expect(b.endgame.outcome().unlocked).toBe(1);
    expect(b.messages.at(-1)).toContain('難度 2');
  });

  it('選到未解鎖的難度安全退回最高的已解鎖難度', () => {
    const p = new EndgameProgress();
    p.unlock(3);
    expect(p.clampSelection(sel(9, { modifiers: ['timeLimit'] }))).toEqual(sel(2, { modifiers: ['timeLimit'] }));
    for (const [x, y] of [[-5, 0], [NaN, 0], [Infinity, 0], [1.4, 1], [2, 2]] as const) expect(p.clampDifficulty(x)).toBe(y);
  });

  it('新存檔還沒出過任務就重新整理：仍然只有難度 1（不會被當成舊存檔）', () => {
    const ls = new MemoryBackend();
    const a = boot(ls);
    a.save.request('test');
    a.save.flush('test');
    expect(ls.data.size).toBeGreaterThan(0);
    expect(boot(ls).endgame.progress.unlocked).toBe(1);
    // 完全沒有寫過存檔也一樣。
    expect(boot(new MemoryBackend()).endgame.progress.unlocked).toBe(1);
  });

  it('舊存檔（沒有 endgame 欄位）保留難度 1–4；解鎖第 5 級後重新整理仍在', () => {
    const ls = new MemoryBackend();
    const a = boot(ls);
    a.save.request('test');
    a.save.flush('test');
    for (const [k, v] of [...ls.data]) {
      if (!v.includes('"endgame"')) continue;
      const o = JSON.parse(v);
      delete o.endgame;
      ls.data.set(k, JSON.stringify(o));
    }
    const b = boot(ls);
    expect(b.endgame.progress.unlocked).toBe(LEGACY_UNLOCKED_TIERS);
    expect(b.endgame.delveOpen()).toBe(true);
    b.settle(1, sel(3), 'success');
    expect(b.endgame.progress.unlocked).toBe(5);
    expect(boot(ls).endgame.progress.unlocked).toBe(5);
  });

  it('儲存不可用時仍可解鎖與下潛（只在記憶體）', () => {
    const b = boot(null);
    b.settle(1, sel(0), 'success');
    expect(b.endgame.progress.unlocked).toBe(2);
  });
});

describe('存檔 endgame 欄位', () => {
  const round = (raw: unknown) => {
    const p = parseSave(raw);
    expect(p.kind).toBe('ok');
    if (p.kind !== 'ok') throw new Error('parse');
    return p;
  };
  const base = () => JSON.parse(JSON.stringify(serializeSave(createSaveData(1, 5), { savedAt: 1, gameVersion: '0.1.0' }))) as Record<string, any>;

  it('往返：解鎖、深潛紀錄、每週挑戰一致，格式仍是 1', () => {
    const p = new EndgameProgress();
    p.unlock(6);
    p.recordDive();
    p.recordLayer(7, 4);
    p.recordDelveEnd(true);
    p.recordWeekly(2900, 321.5);
    const d = createSaveData(1, 5);
    endgameParticipant(p).write(d);
    const json = JSON.parse(JSON.stringify(serializeSave(d, { savedAt: 1, gameVersion: '0.1.0' })));
    expect(json.format).toBe(1);
    const q = new EndgameProgress();
    endgameParticipant(q).read(round(json).data, 'load');
    expect(q.snapshot()).toEqual(p.snapshot());
  });

  it('不認得的欄位、比目前多的難度數與更大的層數原樣保留', () => {
    const json = base();
    json.endgame = { unlocked: 14, future: { a: [1] }, delve: { deepest: 99999, deepestTier: 12, relic: 'x' }, weekly: { week: 3, bestTime: 10, clears: 1, ghost: true } };
    const r = round(json);
    const p = new EndgameProgress();
    endgameParticipant(p).read(r.data, 'load');
    expect(p.unlocked).toBe(10);
    endgameParticipant(p).write(r.data);
    const back = serializeSave(r.data, { savedAt: 2, gameVersion: '0.1.0' }) as Record<string, any>;
    expect(back.endgame).toMatchObject({ unlocked: 14, future: { a: [1] }, delve: { deepest: 99999, deepestTier: 12, relic: 'x' }, weekly: { week: 3, ghost: true } });
  });

  it('壞的數值安全退回，不會整份存檔讀不出來', () => {
    for (const bad of [{ unlocked: -3 }, { unlocked: 'x' }, { unlocked: 2.5, delve: 7, weekly: 'no' }, [1, 2], 'text', 5, null]) {
      const json = base();
      json.endgame = bad;
      const p = new EndgameProgress();
      endgameParticipant(p).read(round(json).data, 'load');
      expect(p.unlocked).toBeGreaterThanOrEqual(1);
      expect(p.unlocked).toBeLessThanOrEqual(4);
      expect(Number.isFinite(p.deepest)).toBe(true);
    }
  });
});

describe('深潛的層', () => {
  it('倍率嚴格遞增並收斂；極高層數仍是有限值', () => {
    const c = ENDGAME_CONFIG.delve;
    let last = delveLayer(5, 3, 1);
    expect([last.health, last.damage, last.reward]).toEqual([1, 1, 1]);
    for (let n = 2; n <= 200; n++) {
      const l = delveLayer(5, 3, n);
      expect(l.health).toBeGreaterThan(last.health);
      expect(l.damage).toBeGreaterThan(last.damage);
      expect(l.reward).toBeGreaterThan(last.reward);
      last = l;
    }
    for (const n of [1e3, 1e6, 1e9, Number.MAX_SAFE_INTEGER]) {
      const l = delveLayer(5, 9, n);
      expect(l.health).toBeLessThanOrEqual(1 + c.healthGain);
      expect(l.damage).toBeLessThanOrEqual(1 + c.damageGain);
      expect(l.reward).toBeLessThanOrEqual(1 + c.rewardGain);
      expect(Number.isSafeInteger(delveShards(50, n))).toBe(true);
    }
    for (const n of [NaN, -4, 0, Infinity]) expect(Number.isFinite(delveLayer(5, 0, n).health)).toBe(true);
    expect(layerCurve(11, 2, 10)).toBeCloseTo(2, 6);
  });

  it('同一個下潛種子與層數 → 完全相同；每層的地圖種子不同', () => {
    for (const seed of [1, 77, 0xffffffff]) for (const n of [1, 2, 9]) expect(delveLayer(seed, 4, n)).toEqual(delveLayer(seed, 4, n));
    expect(new Set(Array.from({ length: 50 }, (_, i) => delveLayer(9, 0, i + 1).seed)).size).toBe(50);
  });

  it('第 2 層起每層加入新修飾詞，不重複、有上限、沒有限時；目標都是現有的 5 種', () => {
    for (let root = 0; root < 40; root++) {
      for (let n = 1; n < 30; n++) {
        const m = delveModifiers(root, n);
        expect(m.length).toBe(Math.min(ENDGAME_CONFIG.delve.maxModifiers, n - 1));
        expect(new Set(m).size).toBe(m.length);
        expect(m).not.toContain('timeLimit');
        if (n > 1) expect(delveModifiers(root, n - 1)).not.toContain(m.at(-1));
        expect(DELVE_OBJECTIVES).toContain(delveLayer(root, 0, n).selection.objective);
      }
    }
    // 任務終端的 4 個修飾詞不含深潛專用的。
    expect(MODIFIER_IDS).toEqual(['lowGravity', 'eliteSurge', 'shieldBoost', 'timeLimit']);
    expect(DELVE_MODIFIERS).toContain('frenzy');
  });

  it('層數倍率進入任務獎勵；一般任務的獎勵不變', () => {
    const e = estimateReward(sel(2), 30);
    const input = { result: 'success', kills: 30, respawnsUsed: 0, bossDefeated: true } as const;
    const one = computeReward(sel(2), input);
    const deep = computeReward(sel(2), { ...input, depthMult: 2 });
    expect(e.depthMult ?? 1).toBe(1);
    expect(deep.xp / one.xp).toBeCloseTo(2, 1);
    expect(deep.credits / one.credits).toBeCloseTo(2, 1);
  });
});

describe('深潛流程', () => {
  const legacy = (ls: StorageBackend = new MemoryBackend()) => {
    const b = boot(ls);
    b.endgame.progress.unlock(4);
    return b;
  };

  it('未開放時不能開始；開放後難度夾在已解鎖的範圍', () => {
    const b = boot(new MemoryBackend());
    expect(b.endgame.startDelve(1, 0)).toBeNull();
    b.endgame.progress.unlock(3);
    expect(b.endgame.startDelve(1, 0)).toBeNull();
    b.endgame.progress.unlock(4);
    expect(b.endgame.startDelve(1, 9)!.selection.difficulty).toBe(3);
  });

  it('兩層後撤離：獎金池累積、只發放一次，最深層數為 2', () => {
    const b = legacy();
    const l1 = b.endgame.startDelve(42, 3)!;
    expect(b.settle(l1.seed, l1.selection, 'success', 1000)).toBe(true);
    // 同一層重複結算不會再加（例如重複的事件）。
    expect(b.settle(l1.seed, l1.selection, 'success', 1000)).toBe(false);
    expect(b.wallet.shards).toBe(0);
    const o1 = b.endgame.outcome();
    expect(o1.delve).toBeNull(); // 第二次結算不是進行中的層
    const l2 = b.endgame.delve.next()!;
    expect(l2.layer).toBe(2);
    expect(b.settle(l2.seed, l2.selection, 'success', 1500)).toBe(true);
    const o2 = b.endgame.outcome().delve!;
    expect(o2).toMatchObject({ layer: 2, best: true, deepest: 2 });
    expect(o2.bank).toEqual({ credits: 2500, shards: delveShards(20, 1) + delveShards(20, 2) });
    expect(o2.next!.layer).toBe(3);
    const bank = b.endgame.extractDelve()!;
    expect(bank).toEqual(o2.bank);
    expect(b.wallet.shards).toBe(bank.shards);
    expect(b.endgame.extractDelve()).toBeNull();
    expect(b.wallet.shards).toBe(bank.shards);
    expect(b.endgame.progress.delve).toMatchObject({ deepest: 2, deepestTier: 3, dives: 1, extracted: 1, lost: 0 });
  });

  it('失敗與放棄：失去整個獎金池、不能再撤離，最深層數保留', () => {
    for (const result of ['failed', 'abandoned'] as const) {
      const b = legacy();
      const l1 = b.endgame.startDelve(7, 0)!;
      b.settle(l1.seed, l1.selection, 'success', 800);
      const l2 = b.endgame.delve.next()!;
      b.settle(l2.seed, l2.selection, result, 0);
      expect(b.endgame.outcome().delve).toMatchObject({ layer: 2, gained: null, lost: { credits: 800, shards: delveShards(10, 1) }, next: null });
      expect(b.endgame.extractDelve()).toBeNull();
      expect(b.endgame.delve.next()).toBeNull();
      expect(b.wallet.shards).toBe(0);
      expect(b.endgame.progress.delve).toMatchObject({ deepest: 1, dives: 1, extracted: 0, lost: 1 });
      // 重新下潛：從第 1 層、獎金池歸零。
      expect(b.endgame.restartDelve()!.layer).toBe(1);
      expect(b.endgame.delve.bank).toEqual({ credits: 0, shards: 0 });
    }
  });

  it('選擇中重新整理：獎金池失去、沒有進行中的深潛，但最深層數已經存檔', () => {
    const ls = new MemoryBackend();
    const a = legacy(ls);
    const l1 = a.endgame.startDelve(7, 2)!;
    a.settle(l1.seed, l1.selection, 'success', 800);
    const b = boot(ls);
    expect(b.endgame.delve.state).toBe('none');
    expect(b.endgame.extractDelve()).toBeNull();
    expect(b.endgame.progress.delve).toMatchObject({ deepest: 1, deepestTier: 2, dives: 1 });
  });

  it('離開深潛的地圖（回錨點站、除錯路由）會結束深潛；一般任務不受影響', () => {
    const b = legacy();
    const l1 = b.endgame.startDelve(7, 2)!;
    b.endgame.levelLoaded(l1.seed);
    expect(b.endgame.delve.state).toBe('layer');
    b.endgame.levelLoaded(null);
    expect(b.endgame.delve.state).toBe('none');
    expect(b.endgame.progress.delve.lost).toBe(1);
    expect(b.settle(123, sel(0), 'success')).toBe(false);
    expect(b.endgame.outcome().delve).toBeNull();
  });

  it('最深紀錄：較深才更新；同層數時較高難度更新', () => {
    const p = new EndgameProgress();
    expect(p.recordLayer(3, 1)).toBe(true);
    expect(p.recordLayer(2, 9)).toBe(false);
    expect(p.recordLayer(3, 1)).toBe(false);
    expect(p.recordLayer(3, 4)).toBe(true);
    expect(p.delve).toMatchObject({ deepest: 3, deepestTier: 4 });
  });

  it('Delve：不在進行中時所有動作都不動作', () => {
    const d = new Delve();
    expect(d.completeLayer(100, 10)).toBeNull();
    expect(d.next()).toBeNull();
    expect(d.peekNext()).toBeNull();
    expect(d.extract()).toBeNull();
    expect(d.fail()).toBe(false);
  });
});

describe('每週挑戰', () => {
  const MON = Date.UTC(2026, 11, 21); // 2026-12-21 是星期一

  it('UTC 週一 00:00 換週；同一週的任務固定，不同週不同', () => {
    expect(new Date(MON).getUTCDay()).toBe(1);
    expect(weekIndex(MON)).toBe(weekIndex(MON - 1) + 1);
    expect(weekIndex(MON + 7 * 86_400_000 - 1)).toBe(weekIndex(MON));
    expect(weeklyChallenge(MON)).toEqual(weeklyChallenge(MON + 6 * 86_400_000));
    expect(weeklyChallenge(MON).seed).not.toBe(weeklyChallenge(MON - 1).seed);
    expect(weeklyChallenge(MON).endsAt).toBe(MON + 7 * 86_400_000);
    for (const bad of [NaN, -1, Infinity]) expect(Number.isFinite(weeklyChallenge(bad).seed)).toBe(true);
    for (let i = 0; i < 60; i++) {
      const w = weeklyChallenge(MON + i * 7 * 86_400_000);
      expect(w.selection.objective).not.toBe('boss');
      expect(new Set(w.selection.modifiers).size).toBe(2);
      expect(w.selection.difficulty).toBe(WEEKLY_DIFFICULTY);
    }
  });

  it('需要先解鎖；只有完成才記錄，保留最佳時間，換週後重新計', () => {
    const ls = new MemoryBackend();
    const b = boot(ls, MON);
    expect(b.endgame.startWeekly()).toBeNull();
    b.endgame.progress.unlock(3);
    const run = (time: number, result: DebriefData['result'] = 'success') => {
      const w = b.endgame.startWeekly()!;
      b.settle(w.seed, w.selection, result, 100, time);
      return b.endgame.outcome().weekly;
    };
    expect(run(400, 'failed')).toBeNull();
    expect(b.endgame.progress.weekly).toBeNull();
    expect(run(400)).toEqual({ best: true, bestTime: 400 });
    expect(run(500)).toEqual({ best: false, bestTime: 400 });
    expect(run(350)).toEqual({ best: true, bestTime: 350 });
    expect(boot(ls, MON).endgame.progress.weekly).toMatchObject({ bestTime: 350, clears: 3 });
    b.time.now = MON + 7 * 86_400_000;
    expect(run(600)).toEqual({ best: true, bestTime: 600 });
    expect(b.endgame.progress.weekly).toMatchObject({ week: weekIndex(MON) + 1, clears: 1 });
  });
});

it('計畫文件的難度表與深潛表和程式一致', () => {
  const doc = readFileSync(join(process.cwd(), 'docs/plans/M5-03-difficulty-endgame.md'), 'utf8').replace(/\r\n/g, '\n');
  expect(doc).toContain(difficultyMarkdown());
  expect(doc).toContain(delveMarkdown());
  expect(doc).toContain(bossMarkdown());
  expect(difficultyTier(9)!.name).toBe('終焉');
});
