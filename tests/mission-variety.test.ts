// M6-04 地圖變化：同一張地圖不重複房型、鏡像與共用房型真的會出現、天候與時段依種子固定且守亮度定標、
// 任務終端的下一個種子避開最近玩過的房型、完成後輪替生態區。
import { describe, expect, it } from 'vitest';
import { biomeLibrary, cloneGenConfig, generateMission, layoutMission, MISSION_GEN_CONFIG } from '@/missions/generator';
import { formatSeed } from '@/missions/generator/seed';
import { DEFAULT_SELECTION, cloneSelection } from '@/missions/flow/config';
import type { DebriefData } from '@/missions/flow/MissionFlow';
import { MissionProgress, nextBiome } from '@/missions/flow/progress';
import { leastRepeated, repetition, roomShape, VARIETY_CONFIG } from '@/missions/flow/variety';
import { LEVEL_MATERIALS, PATTERNS } from '@/world/MaterialDefs';
import { estimateLitLuminance, LIT_LIMIT, validateLookProfile } from '@/world/LookProfile';
import { BIOME_LOOKS, EPIC_LOOKS, missionLook } from '@/world/looks/variants';
import { biomeOf, BIOME_IDS } from '@/world/rooms/biomes';
import { baseRoomId, MIRROR_SUFFIX } from '@/world/rooms/mirror';

const SEEDS = 400;

describe('同一張地圖', () => {
  for (const b of BIOME_IDS) {
    it(`${b}：${SEEDS} 個種子都沒有重複的房型；29 種房型與鏡像都出現過；入口有三種`, () => {
      const lib = biomeLibrary(b);
      const seen = new Set<string>();
      const entries = new Set<string>();
      let mirrored = 0;
      for (let seed = 0; seed < SEEDS; seed++) {
        const L = layoutMission(seed, lib, MISSION_GEN_CONFIG);
        const bases = L.rooms.map((r) => baseRoomId(r.moduleId));
        expect(new Set(bases).size, `種子 ${seed}：${bases.join(' ')}`).toBe(bases.length);
        bases.forEach((x) => seen.add(x));
        entries.add(bases[0]!);
        mirrored += L.rooms.filter((r) => r.moduleId.endsWith(MIRROR_SUFFIX)).length;
      }
      expect(seen.size).toBe(29);
      expect(entries.size).toBe(3);
      expect(mirrored).toBeGreaterThan(SEEDS); // 平均每張不只一間鏡像
    });
  }

  it('擺不下時放寬上限：重試次數到了才允許同房型出現第二次', () => {
    const lib = biomeLibrary('skyCity');
    // 戰鬥區上限拉到超過小型戰鬥的房型數：不放寬就一定失敗。
    const cfg = { ...cloneGenConfig(), combatMin: 8, combatMax: 8, largeCombatChance: 0, minMinutes: 1, maxMinutes: 40 };
    expect(() => layoutMission(3, lib, { ...cfg, maxAttempts: 6 })).toThrow();
    const L = layoutMission(3, lib, { ...cfg, relaxRepeatsAfter: 6 });
    expect(L.attempt).toBeGreaterThanOrEqual(6);
    expect(L.combatZones).toBe(8);
  });
});

describe('天候與時段', () => {
  // 含史詩天候（M7-08）：規則相同。
  const all = [...Object.values(BIOME_LOOKS).flat(), ...Object.values(EPIC_LOOKS).map((e) => e.look)];

  it('每個生態區 3–4 種，第一種是基本款；id 不重複；不覆寫材質與圖樣、不開星點（切換不重新生成貼圖、不多編著色器）', () => {
    expect(Object.keys(BIOME_LOOKS)).toEqual([...BIOME_IDS]);
    for (const b of BIOME_IDS) {
      const list = BIOME_LOOKS[b]!;
      expect(list.length).toBeGreaterThanOrEqual(3);
      expect(list[0]!.id).toBe(biomeOf(b)!.look);
    }
    expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
    for (const p of all) {
      expect(p.materials, p.id).toEqual({});
      expect(p.patterns, p.id).toEqual({});
      expect(p.sky.starBrightness, p.id).toBe(0);
    }
  });

  it('都合法；受光最亮的底色 < Bloom 閾值 × 0.7；受光面不會暗到看不清楚（曝光後 ≥ 基本款的 45%）', () => {
    type Def = { kind?: string; color: number; pattern?: string };
    const grey = { color: 0xb0b0b0, metalness: 0 };
    for (const [biome, looks] of Object.entries(BIOME_LOOKS)) {
      const list = [...looks, EPIC_LOOKS[biome]!.look];
      const base = estimateLitLuminance(list[0]!, grey) * list[0]!.post.exposure;
      for (const p of list) {
        expect(validateLookProfile(p, { materials: LEVEL_MATERIALS, patterns: PATTERNS }), p.id).toEqual([]);
        for (const [id, def] of Object.entries(LEVEL_MATERIALS as unknown as Record<string, Def>)) {
          if ((def.kind ?? 'standard') !== 'standard') continue;
          const pat = def.pattern ? (PATTERNS as unknown as Record<string, { kind?: string; base?: number; variation?: number; colorA?: number }>)[def.pattern]! : null;
          const albedo = pat ? Math.min(1, (pat.base ?? 1) + (pat.variation ?? 0)) : 1;
          const lit = estimateLitLuminance(p, { ...def, color: pat?.kind === 'hazard' ? pat.colorA! : def.color, metalness: 0 }, albedo);
          expect(lit, `${p.id} ${id}`).toBeLessThan(p.post.bloomThreshold * LIT_LIMIT);
        }
        expect(estimateLitLuminance(p, grey) * p.post.exposure, p.id).toBeGreaterThan(base * 0.45);
      }
    }
  });

  it('依種子固定、每一種都會出現；寫進關卡資料；未登記的生態區沒有', () => {
    for (const b of BIOME_IDS) {
      const count = new Map<string, number>();
      for (let s = 0; s < 400; s++) {
        const id = missionLook(b, s)!;
        expect(missionLook(b, s)).toBe(id);
        count.set(id, (count.get(id) ?? 0) + 1);
      }
      expect(count.size).toBe(BIOME_LOOKS[b]!.length);
      for (const [id, n] of count) expect(n, id).toBeGreaterThan(400 / BIOME_LOOKS[b]!.length / 2);
      expect(generateMission(7, { biome: b }).data.look).toBe(missionLook(b, 7));
    }
    expect(missionLook('moon', 1)).toBeUndefined();
  });
});

describe('任務之間', () => {
  const roomsOf = (b: string, s: number): readonly string[] => layoutMission(s, biomeLibrary(b), MISSION_GEN_CONFIG).rooms.map((r) => roomShape(r.moduleId));
  const debrief = (p: MissionProgress, result: 'success' | 'failed'): DebriefData =>
    ({ result, seedText: formatSeed(p.currentSeed()), selection: cloneSelection(p.selection), reward: { xp: 0, credits: 0 }, stats: { time: 600, kills: 0 } }) as unknown as DebriefData;

  it('房型：鏡像算同一種、共用骨架在四個生態區算同一種、手工房間各自一種', () => {
    expect(roomShape('city-spire~m')).toBe(roomShape('cool-spire'));
    expect(roomShape('dome-coil')).toBe(roomShape('forge-coil~m'));
    expect(roomShape('city-plaza~m')).toBe('city-plaza');
    expect(roomShape('cool-gallery')).toBe('cool-gallery');
  });

  it('重複程度：越近的任務權重越高、入口加權；選最少的，同分取前面', () => {
    expect(repetition(['a', 'b'], [])).toBe(0);
    expect(repetition(['a', 'b'], [['x', 'b']])).toBe(1);
    expect(repetition(['a', 'b'], [['x'], ['x', 'b']])).toBe(0.5);
    expect(repetition(['a', 'b'], [['a', 'y']])).toBe(VARIETY_CONFIG.entryWeight);
    expect(leastRepeated([['a'], ['b'], ['c']], (x) => x, [['a'], ['b']])).toEqual(['c']);
    expect(leastRepeated([['d'], ['c']], (x) => x, [['a']])).toEqual(['d']);
  });

  it('連玩 24 場（完成就出發下一場）：生態區輪替、和上一場相同的房型平均 < 15%', () => {
    const p = new MissionProgress();
    p.roomsOf = roomsOf;
    let prev: readonly string[] = [];
    let share = 0;
    const biomes: string[] = [];
    for (let i = 0; i < 24; i++) {
      const rooms = roomsOf(p.selection.biome, p.currentSeed());
      if (i > 0) share += rooms.filter((r) => prev.includes(r)).length / rooms.length;
      prev = rooms;
      biomes.push(p.selection.biome);
      p.record(debrief(p, 'success'));
    }
    expect(biomes.slice(0, 5)).toEqual([...BIOME_IDS, BIOME_IDS[0]]);
    expect(share / 23).toBeLessThan(0.15);
  });

  it('失敗時留在同一區；不是從終端出發的種子（每週挑戰、網址）完成時不輪替；沒有接上生成器時種子照順序取', () => {
    const p = new MissionProgress();
    p.currentSeed();
    p.record(debrief(p, 'failed'));
    expect(p.selection.biome).toBe(DEFAULT_SELECTION.biome);
    const other = { ...debrief(p, 'success'), seedText: '0000-0001' };
    p.record(other);
    expect(p.selection.biome).toBe(DEFAULT_SELECTION.biome);
    const a = new MissionProgress();
    const b = new MissionProgress();
    b.roomsOf = roomsOf; // 還沒有最近的紀錄：結果相同
    expect([a.currentSeed(), a.nextSeed()]).toEqual([b.currentSeed(), b.nextSeed()]);
    expect(nextBiome('不存在')).toBe(BIOME_IDS[0]);
  });
});
