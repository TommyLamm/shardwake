// M2-01 物品模型與武器生成器：可重現、稀有度分佈、WeaponDef 驗證、序列化、資料表。
import { describe, expect, it } from 'vitest';
import {
  ARCHETYPE_IDS,
  ITEM_FORMAT,
  LOOT_CONFIG,
  MANUFACTURERS,
  MANUFACTURER_IDS,
  RARITIES,
  RARITY_IDS,
  STAT_IDS,
  UNIQUES,
  WEAPON_TYPES,
  dominantStat,
  generate,
  levelScale,
  parseItem,
  pickWeighted,
  quirkOf,
  rarityShares,
  serializeItem,
  summarizeItem,
  toWeaponDef,
  validateSerializedItem,
  type RarityId,
} from '@/loot';
import { magSize, validateWeaponDef } from '@/weapons/WeaponDef';

describe('武器生成器：可重現', () => {
  it('同一種子、同條件產生完全相同的物品與 WeaponDef', () => {
    for (let s = 0; s < 200; s++) {
      const a = generate({ level: 12, seed: s * 7919 + 13 });
      const b = generate({ level: 12, seed: s * 7919 + 13 });
      expect(a).toEqual(b);
      expect(toWeaponDef(a)).toEqual(toWeaponDef(b));
    }
    // 不同種子通常不同。
    const uids = new Set(Array.from({ length: 500 }, (_, i) => generate({ level: 1, seed: i }).uid));
    expect(uids.size).toBe(500);
  });

  it('指定條件不改變其他欄位的擲骰值；指定的條件一定生效', () => {
    const free = generate({ level: 20, seed: 4242 });
    const forced = generate({ level: 20, seed: 4242, rarity: 'epic', archetype: 'beamGun', manufacturer: 'umbra' });
    expect(forced.rarity).toBe('epic');
    expect(forced.archetype).toBe('beamGun');
    expect(forced.manufacturer).toBe('umbra');
    expect(forced.rolls.quirk).toBe(free.rolls.quirk);
    // 擲骰下限：史詩 ≥ 0.45。
    for (const s of STAT_IDS) expect(forced.rolls[s]).toBeGreaterThanOrEqual(RARITIES.epic.rollFloor);
  });

  it('等級夾在 1–50；傷害依 1.07^(等級 − 1) 成長', () => {
    expect(generate({ level: 0, seed: 1 }).itemLevel).toBe(1);
    expect(generate({ level: 99, seed: 1 }).itemLevel).toBe(50);
    expect(levelScale(1)).toBe(1);
    expect(levelScale(11)).toBeCloseTo(1.07 ** 10, 12);
    const a = toWeaponDef(generate({ level: 1, seed: 77, archetype: 'assaultRifle' }));
    const b = toWeaponDef(generate({ level: 30, seed: 77, archetype: 'assaultRifle' }));
    expect(b.damage.base / a.damage.base).toBeCloseTo(LOOT_CONFIG.damageGrowth ** 29, 2);
  });
});

describe('武器生成器：分佈', () => {
  it('驗收：1 萬次生成的稀有度分佈符合權重（±2%）', () => {
    const counts = Object.fromEntries(RARITY_IDS.map((r) => [r, 0])) as Record<RarityId, number>;
    const N = 10000;
    for (let i = 0; i < N; i++) counts[generate({ level: 10, seed: i }).rarity]++;
    const shares = rarityShares();
    for (const r of RARITY_IDS) expect(Math.abs(counts[r] / N - shares[r]), r).toBeLessThan(0.02);
    expect(shares.common).toBeCloseTo(0.55, 9);
    expect(shares.prototype).toBeCloseTo(0.002, 9);
  });

  it('原型與廠商大致平均；原型稀有度一定是原型武器（或在沒有符合條件時降為傳說）', () => {
    const arch = new Map<string, number>();
    const maker = new Map<string, number>();
    for (let i = 0; i < 9000; i++) {
      const it = generate({ level: 5, seed: 100000 + i });
      arch.set(it.archetype, (arch.get(it.archetype) ?? 0) + 1);
      maker.set(it.manufacturer, (maker.get(it.manufacturer) ?? 0) + 1);
    }
    for (const a of ARCHETYPE_IDS) expect(arch.get(a)! / 9000).toBeGreaterThan(0.08);
    for (const m of MANUFACTURER_IDS) expect(maker.get(m)! / 9000).toBeGreaterThan(0.16);
    for (let i = 0; i < 50; i++) {
      const p = generate({ level: 5, seed: i, rarity: 'prototype' });
      expect(p.rarity).toBe('prototype');
      const u = UNIQUES[p.uniqueId!]!;
      expect([p.archetype, p.manufacturer, p.name]).toEqual([u.archetype, u.manufacturer, u.name]);
      expect(p.affixes).toEqual([{ kind: 'unique', id: u.affix, roll: 1, tier: 3 }]);
    }
    const fallback = generate({ level: 5, seed: 3, rarity: 'prototype', archetype: 'shotgun' });
    expect(fallback.rarity).toBe('legendary');
    expect(fallback.uniqueId).toBeUndefined();
  });

  it('pickWeighted 依權重（權重 0 不選）', () => {
    expect(pickWeighted(['a', 'b'], (x) => (x === 'a' ? 0 : 1), 0)).toBe('b');
    expect(pickWeighted(['a', 'b'], () => 1, 0.49)).toBe('a');
    expect(pickWeighted(['a', 'b'], () => 1, 0.51)).toBe('b');
    expect(pickWeighted(['a'], () => 0, 0.5)).toBeUndefined();
  });
});

describe('武器生成器：WeaponDef', () => {
  it('驗收：所有生成結果都通過 WeaponDef 驗證（隨機 3000 把 + 9 原型 × 5 廠商 × 6 稀有度 × 等級 1／50）', () => {
    const bad: string[] = [];
    const check = (seed: number, opts: Parameters<typeof generate>[0]): void => {
      const item = generate(opts);
      const r = validateWeaponDef(toWeaponDef(item));
      if (!r.ok) bad.push(`${seed} ${item.archetype}/${item.manufacturer}/${item.rarity}: ${r.errors.join('；')}`);
    };
    for (let i = 0; i < 3000; i++) check(i, { level: 1 + (i % 50), seed: i * 2654435761 });
    let s = 0;
    for (const archetype of ARCHETYPE_IDS)
      for (const manufacturer of MANUFACTURER_IDS)
        for (const rarity of RARITY_IDS)
          for (const level of [1, 50]) check(s, { level, seed: s++, archetype, manufacturer, rarity });
    expect(bad).toEqual([]);
  });

  it('詞綴欄位依稀有度保留空位（M2-02 填入）', () => {
    for (const r of RARITY_IDS) {
      if (r === 'prototype') continue;
      const it = generate({ level: 1, seed: 5, rarity: r });
      const d = RARITIES[r];
      expect(it.affixes.filter((a) => a.kind === 'normal')).toHaveLength(d.affixSlots);
      expect(it.affixes.filter((a) => a.kind === 'legendary')).toHaveLength(d.legendarySlots);
      expect(it.affixes.every((a) => a.id !== null && a.roll >= 0 && a.roll <= 1 && a.tier >= 1 && a.tier <= 3)).toBe(true);
    }
    expect([0, 1, 2, 3, 3].map((n, i) => RARITIES[RARITY_IDS[i]!].affixSlots)).toEqual([0, 1, 2, 3, 3]);
    expect(RARITIES.legendary.legendarySlots).toBe(1);
  });

  it('數值落在原型的範圍內；廠商傾向與特色機制', () => {
    for (const archetype of ARCHETYPE_IDS) {
      const t = WEAPON_TYPES[archetype];
      const lo = toWeaponDef({ ...generate({ level: 1, seed: 1, archetype, manufacturer: 'cyros', rarity: 'common' }), rolls: zeroRolls() });
      const hi = toWeaponDef({ ...generate({ level: 1, seed: 1, archetype, manufacturer: 'cyros', rarity: 'common' }), rolls: oneRolls() });
      expect(lo.damage.base).toBeCloseTo(t.ranges.damage[0], 1);
      expect(hi.damage.base).toBeCloseTo(t.ranges.damage[1], 1);
      expect(magSize(hi)).toBeGreaterThanOrEqual(magSize(lo));
      expect(hi.spread.hip).toBeLessThan(lo.spread.hip);
      expect(hi.recoil.maxClimb).toBeLessThan(lo.recoil.maxClimb);
      expect(hi.model.frame).toBe(t.template.model.frame);
    }
    const base = (manufacturer: (typeof MANUFACTURER_IDS)[number]) =>
      toWeaponDef({ ...generate({ level: 1, seed: 9, archetype: 'assaultRifle', manufacturer, rarity: 'common' }), rolls: halfRolls() });
    const cy = base('cyros');
    const an = base('anvilcore');
    const pu = base('pulse');
    const sc = base('scrapworks');
    const um = base('umbra');
    expect(cy.damage.critMult).toBeGreaterThan(an.damage.critMult);
    expect(cy.handling.adsTime).toBeLessThan(an.handling.adsTime);
    expect(an.damage.base).toBeGreaterThan(cy.damage.base);
    expect(an.fire.rpm).toBeLessThan(cy.fire.rpm);
    expect(an.damage.penetration).toBe(1);
    expect(pu.ammo.type).toBe('heat');
    expect(pu.model.vents).toBe(true);
    expect(pu.audio.reload).toBe('vent');
    expect(sc.ammo.type === 'mag' && cy.ammo.type === 'mag' && sc.ammo.mag > cy.ammo.mag).toBe(true);
    expect(quirkOf(generate({ level: 1, seed: 9, manufacturer: 'scrapworks' }))).not.toBeNull();
    expect(quirkOf(generate({ level: 1, seed: 9, manufacturer: 'cyros' }))).toBeNull();
    expect(um.spread.airMult).toBeLessThan(cy.spread.airMult);
    expect(um.handling.adsMoveSpeedMult).toBeGreaterThan(cy.handling.adsMoveSpeedMult);
    // 槍模：廠商風格、稀有度色與細節。
    const leg = toWeaponDef(generate({ level: 1, seed: 2, rarity: 'legendary', manufacturer: 'anvilcore' }));
    expect(leg.model).toMatchObject({ manufacturer: 'anvilcore', rarity: 'legendary', colors: { glow: RARITIES.legendary.color } });
    expect(leg.model.colors.body).toBe(MANUFACTURERS.anvilcore.colors.body);
  });

  it('名稱：廠商簡稱「形容詞」原型簡稱；原型武器有專屬名稱', () => {
    const it = generate({ level: 1, seed: 31, archetype: 'shotgun', manufacturer: 'anvilcore', rarity: 'rare' });
    expect(it.name).toMatch(/^鐵砧「.+」霰彈槍$/);
    expect(dominantStat({ ...zeroRolls(), range: 0.9 })).toBe('range');
    const p = generate({ level: 1, seed: 31, rarity: 'prototype' });
    expect(Object.values(UNIQUES).map((u) => u.name)).toContain(p.name);
    expect(summarizeItem(it).dps).toBeGreaterThan(0);
  });
});

describe('ItemInstance 序列化', () => {
  it('帶 format 版本；讀回相同；不合法的欄位指出錯誤', () => {
    const item = generate({ level: 33, seed: 123456, rarity: 'legendary' });
    const s = serializeItem(item);
    expect(s.format).toBe(ITEM_FORMAT);
    const json = JSON.parse(JSON.stringify(s)) as unknown;
    expect(validateSerializedItem(json)).toEqual([]);
    expect(parseItem(json)).toEqual(item);
    const p = generate({ level: 3, seed: 8, rarity: 'prototype' });
    expect(parseItem(JSON.parse(JSON.stringify(serializeItem(p))))).toEqual(p);
    expect(parseItem({ ...s, format: 99 })).toBeNull();
    expect(validateSerializedItem({ ...s, rolls: { ...s.rolls, damage: 2 } }).join()).toContain('rolls.damage');
    expect(validateSerializedItem({ ...s, archetype: 'x' }).join()).toContain('archetype');
    expect(validateSerializedItem(null)).toHaveLength(1);
    // 存的是擲骰值，不是最終數值：序列化後很小（M2-02 起含詞綴 id 與等級）。
    expect(JSON.stringify(s).length).toBeLessThan(800);
  });
});

function zeroRolls() {
  return { damage: 0, fireRate: 0, capacity: 0, reload: 0, handling: 0, accuracy: 0, stability: 0, range: 0, quirk: 0 };
}
function oneRolls() {
  return { damage: 1, fireRate: 1, capacity: 1, reload: 1, handling: 1, accuracy: 1, stability: 1, range: 1, quirk: 0 };
}
function halfRolls() {
  return { damage: 0.5, fireRate: 0.5, capacity: 0.5, reload: 0.5, handling: 0.5, accuracy: 0.5, stability: 0.5, range: 0.5, quirk: 0 };
}

describe('生成器面板：批次統計', () => {
  it('batchStats 的計數加總正確、稀有度誤差小（1000 把 ±5%）', async () => {
    const { batchStats } = await import('@/loot/LootPanel');
    const st = batchStats(1000, { level: 10 }, 12345);
    const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
    expect(sum(st.rarity)).toBe(1000);
    expect(sum(st.archetype)).toBe(1000);
    expect(sum(st.manufacturer)).toBe(1000);
    expect(st.maxRarityError).toBeLessThan(0.05);
    const forced = batchStats(200, { level: 10, rarity: 'epic', archetype: 'smg' }, 1);
    expect(forced.rarity.epic).toBe(200);
    expect(forced.archetype.smg).toBe(200);
  });
});
