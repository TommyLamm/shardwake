// M2-02 詞綴、元素與狀態效果：詞綴說明與效果的數值一致、互斥與抽取規則、防禦層倍率、狀態疊加上限、hook 行為、傷害數字顏色。
import { beforeAll, describe, expect, it } from 'vitest';
import { computeDamage, createDamageInfo, type Damageable, type DamageInfo, type DamageOutcome } from '@/combat/Damage';
import {
  applyLayers,
  createLayerResult,
  DAMAGE_TYPES,
  DefensePools,
  LAYER_MULTIPLIERS,
  layerMultiplier,
  perPelletChance,
  validateLayerMultipliers,
} from '@/combat/DamagePipeline';
import { addDotStack, MAX_STACKS_LIMIT, STATUS_CONFIG, StatusEffects, stepDotStacks, type StatusConfig } from '@/combat/StatusEffects';
import { DummyTarget } from '@/combat/targets/Targets';
import { TARGET_CONFIG, TRAINING_TARGET_LAYOUT } from '@/combat/targets/TargetConfig';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import {
  AFFIXES,
  AFFIX_CONFIG,
  AFFIX_IDS,
  affixAllowed,
  affixBaseValues,
  affixText,
  affixValues,
  AFFIX_PERKS,
  ARCHETYPE_ELEMENT_CHANCE,
  formatValue,
  itemAffixLines,
  perShotDamage,
  roundStep,
  tierWeight,
} from '@/loot/affixes';
import { ARCHETYPE_IDS, generate, MANUFACTURERS, NAME_ADJECTIVES, RARITIES, toWeaponDef, WEAPON_TYPES, type AffixSlot, type ArchetypeId } from '@/loot';
import { Physics } from '@/physics/Physics';
import { calibratedGlow, glowLuminance, GLOW_MIN } from '@/world/LookProfile';
import { TARGET_VISUAL_STYLE } from '@/combat/targets/TargetVisuals';
import { MATTER, roleHex, type CombatRole } from '@/fx/language/VisualLanguage';
import { ELEMENT_RECIPES } from '@/fx/recipes/elements';
import { LAYER_RECIPES } from '@/fx/recipes/layers';
import { FEEDBACK_CONFIG } from '@/ui/FeedbackConfig';
import { DamageNumberModel, damageNumberStyle, numberTint } from '@/ui/feedbackMath';
import { contrastOnWhite, HUD_PALETTE } from '@/ui/readability';
import { createLiveStats, hasPerk, type PerkActions, type PerkContext, type PerkPlayerState } from '@/weapons/perks';
import { cloneWeaponDef, validateWeaponDef, type WeaponDef } from '@/weapons/WeaponDef';
import { Ballistics } from '@/weapons/Ballistics';
import { createArchetype, defaultLoadout } from '@/weapons/archetypes';
import { addTargetBall, FakePlayer, TestTarget, WeaponSim } from './helpers/weaponSim';

beforeAll(async () => {
  await Physics.init();
});

const slot = (id: string, tier: number, roll: number, kind: AffixSlot['kind'] = 'normal'): AffixSlot => ({ kind, id, roll, tier });

/** 某原型的 WeaponDef（普通、沒有詞綴與怪癖），套用一個詞綴前後比較。 */
function defWith(arch: ArchetypeId, s: AffixSlot | null): WeaponDef {
  const item = generate({ level: 30, seed: 7, archetype: arch, rarity: 'common', manufacturer: 'cyros' });
  item.affixes = s ? [s] : [];
  return toWeaponDef(item);
}

const allowedArch = (id: string): ArchetypeId => ARCHETYPE_IDS.find((a) => affixAllowed(AFFIXES[id]!, a, WEAPON_TYPES[a]))!;

describe('詞綴資料與說明文字', () => {
  it('每個詞綴：名稱形容詞存在（原型專屬用原型名稱）、有效果、數值範圍與 step 合理', () => {
    expect(AFFIX_IDS.length).toBeGreaterThanOrEqual(30);
    for (const id of AFFIX_IDS) {
      const d = AFFIXES[id]!;
      if (d.category !== 'unique') expect(NAME_ADJECTIVES[d.nameKey], `${id} nameKey`).toBeDefined();
      expect(d.values.length, id).toBeGreaterThan(0);
      const placeholders = [...d.text.matchAll(/\{(\d+)\}/g)].map((m) => Number(m[1]));
      expect(Math.max(...placeholders, -1), `${id} 模板`).toBeLessThan(d.values.length);
      for (const v of d.values) {
        expect(v.step).toBeGreaterThan(0);
        for (let t = 0; t < 3; t++) expect(v.tiers[t]![0], id).toBeLessThanOrEqual(v.tiers[t]![1]);
      }
      if (d.effect.kind === 'perk') expect(hasPerk(d.effect.perk), d.effect.perk).toBe(true);
    }
  });

  it('數值取到 step；說明文字代入的就是效果用的數字', () => {
    expect(roundStep(1.2345, 0.05)).toBe(1.25);
    expect(roundStep(0.1 + 0.2, 0.1)).toBe(0.3);
    for (const id of AFFIX_IDS) {
      const d = AFFIXES[id]!;
      const arch = allowedArch(id);
      for (const tier of [1, 2, 3]) {
        for (const roll of [0, 0.37, 1]) {
          const s = slot(id, tier, roll);
          const v = affixValues(s, arch);
          const text = affixText(s, arch);
          expect(text, id).not.toMatch(/\{\d+\}/);
          for (let i = 0; i < v.length; i++) if (d.text.includes(`{${i}}`)) expect(text, `${id} {${i}}`).toContain(formatValue(v[i]!));
          const def = defWith(arch, s);
          expect(validateWeaponDef(def), `${id} T${tier}`).toEqual({ ok: true, errors: [] });
          const e = d.effect;
          if (e.kind === 'perk') {
            const ref = def.perks.find((p) => p.id === e.perk)!;
            expect(ref, id).toBeDefined();
            e.params.forEach((name, i) => expect(ref.params![name], `${id}.${name}`).toBe(v[i]));
          } else if (e.kind === 'element') {
            expect(def.element?.type).toBe(e.element);
            expect(def.element!.chance).toBeCloseTo(perPelletChance(v[0]! / 100, def.fire.pellets), 4);
            expect(def.element!.potency).toBe(v[1]);
          }
        }
      }
    }
  });

  it('數值詞綴的效果與說明一致（傷害、爆頭、彈匣、換彈、後座、操控、射程、穿透、追蹤）', () => {
    const base = defWith('assaultRifle', null);
    const v = (id: string, a: ArchetypeId = 'assaultRifle') => affixValues(slot(id, 3, 0.5), a)[0]!;
    const d = (id: string, a: ArchetypeId = 'assaultRifle') => defWith(a, slot(id, 3, 0.5));
    expect(d('stat.damage').damage.base).toBeCloseTo(base.damage.base * (1 + v('stat.damage') / 100), 2);
    expect(d('stat.crit').damage.critMult).toBeCloseTo(base.damage.critMult * (1 + v('stat.crit') / 100), 2);
    const magBase = base.ammo.type === 'mag' ? base.ammo.mag : 0;
    const magDef = d('stat.mag').ammo;
    expect(magDef.type === 'mag' ? magDef.mag : 0).toBe(Math.round(magBase * (1 + v('stat.mag') / 100)));
    const rl = d('stat.reload').ammo;
    if (rl.type === 'mag' && base.ammo.type === 'mag') expect(rl.reloadTactical).toBeCloseTo(base.ammo.reloadTactical * (1 - v('stat.reload') / 100), 2);
    expect(d('stat.stability').recoil.maxClimb).toBeCloseTo(base.recoil.maxClimb * (1 - v('stat.stability') / 100), 2);
    expect(d('stat.handling').handling.adsTime).toBeCloseTo(base.handling.adsTime * (1 - v('stat.handling') / 100), 2);
    expect(d('stat.range').damage.falloffEnd).toBeCloseTo(base.damage.falloffEnd * (1 + v('stat.range') / 100), 2);
    expect(d('behavior.pierce').damage.penetration).toBe(base.damage.penetration + v('behavior.pierce'));
    expect(d('behavior.homing', 'plasmaLauncher').projectile!.homing!.turnRate).toBe(v('behavior.homing', 'plasmaLauncher'));
    // 過熱式（光束）用過熱的說明，數值換到熱量。
    const heatText = affixText(slot('stat.mag', 1, 0), 'beamGun', true);
    expect(heatText).toContain('過熱前發數');
  });

  it('元素觸發機率乘原型倍率後取整（上限 100），霰彈換算成每顆彈丸', () => {
    const s = slot('element.thermal', 3, 1);
    const base = affixBaseValues(AFFIXES['element.thermal']!, 3, 1)[0]!;
    expect(affixValues(s, 'railSniper')[0]).toBe(Math.min(100, Math.round(base * ARCHETYPE_ELEMENT_CHANCE.railSniper)));
    expect(affixValues(s, 'beamGun')[0]).toBe(Math.round(base * ARCHETYPE_ELEMENT_CHANCE.beamGun));
    expect(perPelletChance(0.5, 1)).toBe(0.5);
    // 8 顆彈丸：每發（全部彈丸）至少觸發一次的機率 = 原機率。
    const p = perPelletChance(0.3, 8);
    expect(1 - Math.pow(1 - p, 8)).toBeCloseTo(0.3, 9);
  });

  it('物品說明文字：每個詞綴一行「名稱［等級］：說明」', () => {
    const item = generate({ level: 40, seed: 99, rarity: 'legendary' });
    const lines = itemAffixLines(item);
    expect(lines).toHaveLength(item.affixes.length);
    for (const l of lines) expect(l).toMatch(/^.+［(T[123]|傳說|專屬)］：.+$/);
  });
});

describe('詞綴抽取', () => {
  const items = Array.from({ length: 2500 }, (_, i) => generate({ level: 1 + (i % 50), seed: 5000 + i }));

  it('互斥：同一件物品每個群組最多一個；元素最多一個；欄位種類正確；符合原型限制', () => {
    for (const it of items) {
      const groups = it.affixes.filter((a) => a.id).map((a) => AFFIXES[a.id!]!.group);
      expect(new Set(groups).size, it.uid).toBe(groups.length);
      expect(it.affixes.filter((a) => a.id && AFFIXES[a.id]!.category === 'element').length).toBeLessThanOrEqual(1);
      for (const a of it.affixes) {
        const d = AFFIXES[a.id!]!;
        expect(d, it.uid).toBeDefined();
        if (a.kind === 'legendary') expect(d.category).toBe('legendary');
        if (a.kind === 'normal') expect(['stat', 'element', 'behavior', 'mobility']).toContain(d.category);
        if (a.kind === 'unique') expect(d.category).toBe('unique');
        expect(affixAllowed(d, it.archetype, WEAPON_TYPES[it.archetype]), `${a.id} on ${it.archetype}`).toBe(true);
      }
    }
  });

  it('等級：物品等級未達門檻不會出現 T2／T3；稀有度提高高等級權重', () => {
    for (const it of items) {
      for (const a of it.affixes) {
        if (a.kind !== 'normal') continue;
        if (it.itemLevel < AFFIX_CONFIG.tierLevels[1]) expect(a.tier).toBe(1);
        else if (it.itemLevel < AFFIX_CONFIG.tierLevels[2]) expect(a.tier).toBeLessThanOrEqual(2);
      }
    }
    expect(tierWeight(3, 5, 'legendary')).toBe(0);
    expect(tierWeight(3, 40, 'legendary')).toBeGreaterThan(tierWeight(3, 40, 'common'));
  });

  it('同種子同條件 → 同樣的詞綴與名稱；欄位數依稀有度', () => {
    for (let i = 0; i < 50; i++) {
      const a = generate({ level: 30, seed: 777 + i });
      const b = generate({ level: 30, seed: 777 + i });
      expect(b.affixes).toEqual(a.affixes);
      expect(b.name).toBe(a.name);
      const r = RARITIES[a.rarity];
      if (a.rarity !== 'prototype') expect(a.affixes).toHaveLength(r.affixSlots + r.legendarySlots);
    }
  });

  it('廠商：PULSE 的元素比例最高、UMBRA 的機動系比例高於平均', () => {
    const share = (maker: string, pred: (id: string) => boolean): number => {
      const list = items.filter((it) => it.manufacturer === maker && it.affixes.some((a) => a.kind === 'normal'));
      return list.filter((it) => it.affixes.some((a) => a.id && pred(a.id))).length / Math.max(1, list.length);
    };
    const isEl = (id: string) => AFFIXES[id]!.category === 'element';
    const isMob = (id: string) => AFFIXES[id]!.category === 'mobility';
    expect(share('pulse', isEl)).toBeGreaterThan(MANUFACTURERS.pulse.elementChance * 0.85);
    expect(share('pulse', isEl)).toBeGreaterThan(share('anvilcore', isEl));
    expect(share('umbra', isMob)).toBeGreaterThan(share('cyros', isMob));
  });

  it('名稱形容詞來自詞綴（傳說詞綴優先）', () => {
    const it = items.find((x) => x.rarity === 'legendary')!;
    const leg = it.affixes.find((a) => a.kind === 'legendary')!;
    const adj = NAME_ADJECTIVES[AFFIXES[leg.id!]!.nameKey]!;
    expect(adj.some((w) => it.name.includes(w))).toBe(true);
  });
});

describe('防禦層與元素倍率', () => {
  it('倍率表：電弧對護盾 ×2、熱能對機體 ×1.5、腐蝕對裝甲 ×2；表格合法', () => {
    expect(LAYER_MULTIPLIERS.arc.shield).toBe(2);
    expect(LAYER_MULTIPLIERS.thermal.hull).toBe(1.5);
    expect(LAYER_MULTIPLIERS.corrosive.armor).toBe(2);
    expect(validateLayerMultipliers(LAYER_MULTIPLIERS)).toEqual([]);
    expect(validateLayerMultipliers({ kinetic: { shield: -1 } }).length).toBeGreaterThan(0);
    for (const t of DAMAGE_TYPES) expect(layerMultiplier(t, 'armor', 0.24)).toBeCloseTo(LAYER_MULTIPLIERS[t].armor + 0.24, 9);
  });

  it('分段套用：打穿護盾後剩下的原始傷害換到下一層', () => {
    const pools = new DefensePools(100, 50);
    const r = applyLayers(pools, 80, 'arc', 0, LAYER_MULTIPLIERS, createLayerResult());
    // 電弧 80 × 2 = 160 > 100：護盾用掉 50 原始傷害；剩 30 打裝甲 × 0.75 = 22.5（裝甲 50 → 27.5）。
    expect(r.layer).toBe('shield');
    expect(r.broke).toBe('shield');
    expect(r.shield).toBe(100);
    expect(r.armor).toBeCloseTo(22.5, 9);
    expect(r.hull).toBe(0);
    expect(pools.shield).toBe(0);
    expect(pools.armor).toBeCloseTo(27.5, 9);
    const r2 = applyLayers(pools, 100, 'corrosive', 0, LAYER_MULTIPLIERS, createLayerResult());
    // 腐蝕 × 2：27.5 裝甲用掉 13.75，剩 86.25 打機體 × 0.9。
    expect(r2.broke).toBe('armor');
    expect(r2.hull).toBeCloseTo(86.25 * 0.9, 9);
    expect(r2.amount).toBeCloseTo(27.5 + 86.25 * 0.9, 9);
    // 沒有防禦層：只有機體倍率。
    expect(applyLayers(null, 100, 'thermal').hull).toBeCloseTo(150, 9);
    expect(applyLayers(null, 100, 'kinetic').amount).toBe(100);
  });

  it('防禦層假人：打穿護盾發事件；未受傷後回滿；擊殺重置後回滿', () => {
    const t = new DummyTarget('d', { x: 0, y: 0, z: 0 }, 0, { ...TARGET_CONFIG.dummy }, TARGET_CONFIG.flash, null);
    t.defense = new DefensePools(300, 0);
    const broken: string[] = [];
    t.onLayerBroken = (_t, layer) => broken.push(layer);
    const info = createDamageInfo();
    info.amount = 100;
    info.element = 'arc';
    info.target = t;
    let out: DamageOutcome = t.applyDamage(info);
    expect(out.layer).toBe('shield');
    expect(out.amount).toBe(200);
    expect(t.life.health).toBe(1000);
    out = t.applyDamage(info);
    expect(broken).toEqual(['shield']);
    expect(out.amount).toBeCloseTo(100 + 50 * 0.9, 9);
    expect(t.life.health).toBeCloseTo(1000 - 45, 9);
    for (let i = 0; i < 120 * 3; i++) t.step(1 / 120);
    expect(t.defense.shield).toBe(300);
    expect(TRAINING_TARGET_LAYOUT.defenseDummies?.map((d) => d.layers)).toEqual(['shield', 'armor', 'layered']);
  });

  it('傷害計算：詞綴倍率 × 易傷、爆頭加成、凍結爆頭；沒有時與 M1 相同', () => {
    const base = { base: 100, distance: 10, falloffStart: 20, falloffEnd: 40, minMult: 0.5, critMult: 2, zone: 'crit' as const };
    expect(computeDamage(base).amount).toBe(200);
    const b = computeDamage({ ...base, damageMult: 1.2, vulnerability: 1.25, critBonus: 0.5, frozenCritMult: 1.5 });
    expect(b.bonus).toBeCloseTo(1.5, 9);
    expect(b.crit).toBeCloseTo(2 * 1.5 * 1.5, 9);
    expect(b.amount).toBeCloseTo(100 * 4.5 * 1.5, 9);
  });
});

/** 測試用目標：只有生命。 */
class Dummy implements Damageable {
  health = 1e9;
  status = null;
  readonly taken: DamageInfo[] = [];
  constructor(
    readonly id: string,
    readonly pos = { x: 0, y: 1, z: 0 },
  ) {}
  get alive(): boolean {
    return this.health > 0;
  }
  getCenter(out: { x: number; y: number; z: number }) {
    out.x = this.pos.x;
    out.y = this.pos.y;
    out.z = this.pos.z;
    return out;
  }
  applyDamage(info: Readonly<DamageInfo>): DamageOutcome {
    this.taken.push({ ...info });
    this.health -= info.amount;
    return { dealt: info.amount, killed: this.health <= 0, amount: info.amount, layer: 'hull' };
  }
}

const cfgCopy = (): StatusConfig => structuredClone(STATUS_CONFIG);

describe('狀態效果', () => {
  it('持續傷害的疊加上限：滿了取代最弱的一層，不會超過上限', () => {
    const list = Array.from({ length: MAX_STACKS_LIMIT }, () => ({ dps: 0, time: 0 }));
    let n = 0;
    for (let i = 0; i < 9; i++) n = addDotStack(list, n, 5, 10 + i, 3);
    expect(n).toBe(5);
    // 留下最強的 5 層（14–18）。
    expect(list.slice(0, 5).map((s) => s.dps).sort((a, b) => a - b)).toEqual([14, 15, 16, 17, 18]);
    const [dmg, m] = stepDotStacks(list, n, 3);
    expect(m).toBe(0);
    expect(dmg).toBeCloseTo((14 + 15 + 16 + 17 + 18) * 3, 9);
    expect(addDotStack(list, 0, 99, 1, 1)).toBe(1);
  });

  it('燃燒：總傷害 = 命中 × 比例 × 強度；疊加上限；腐蝕削弱裝甲', () => {
    const bus = new EventBus<GameEvents>();
    const fx = new StatusEffects({ bus, config: cfgCopy() });
    const t = new Dummy('a');
    for (let i = 0; i < 8; i++) fx.apply(t, 'thermal', 100, 1, 'player', 'w');
    const st = fx.peek(t)!;
    expect(st.burnCount).toBe(STATUS_CONFIG.burn.maxStacks);
    for (let i = 0; i < 120 * 4; i++) fx.step(1 / 120);
    const burn = t.taken.filter((d) => d.kind === 'status').reduce((s, d) => s + d.amount, 0);
    expect(burn).toBeCloseTo(100 * STATUS_CONFIG.burn.ratio * STATUS_CONFIG.burn.maxStacks, 6);
    expect(t.taken.every((d) => d.element === 'thermal' && d.source === 'player')).toBe(true);
    const u = new Dummy('b');
    for (let i = 0; i < 9; i++) fx.apply(u, 'corrosive', 100, 1, 'player', 'w');
    expect(fx.peek(u)!.armorShred).toBeCloseTo(STATUS_CONFIG.corrode.maxStacks * STATUS_CONFIG.corrode.shredPerStack, 9);
  });

  it('冷凍：累積緩速 → 滿了凍結（不能動、爆頭加成）→ 解凍後短暫免疫', () => {
    const c = cfgCopy();
    const fx = new StatusEffects({ config: c });
    const t = new Dummy('a');
    fx.apply(t, 'cryo', 100, 1, 'player', 'w');
    const st = fx.peek(t)!;
    fx.step(1 / 120);
    expect(st.speedMult).toBeCloseTo(1 - c.cryo.maxSlow * c.cryo.buildPerProc, 9);
    const procs = Math.ceil(1 / c.cryo.buildPerProc);
    for (let i = 1; i < procs; i++) fx.apply(t, 'cryo', 100, 1, 'player', 'w');
    fx.step(1 / 120);
    expect(st.frozen).toBe(true);
    expect(st.speedMult).toBe(0);
    for (let i = 0; i < 120 * (c.cryo.freezeTime + 0.1); i++) fx.step(1 / 120);
    expect(st.frozen).toBe(false);
    expect(st.immunity).toBeGreaterThan(0);
    fx.apply(t, 'cryo', 100, 1, 'player', 'w');
    expect(st.chill).toBe(0);
  });

  it('電弧：跳到最近的 2 個目標（不含來源），傷害 = 命中 × 比例 × 強度', () => {
    const bus = new EventBus<GameEvents>();
    const others = [new Dummy('b', { x: 2, y: 1, z: 0 }), new Dummy('c', { x: 4, y: 1, z: 0 }), new Dummy('d', { x: 6, y: 1, z: 0 })];
    const src = new Dummy('a');
    const arcs: string[] = [];
    bus.on('status:arc', (e) => arcs.push(e.targetId));
    const fx = new StatusEffects({
      bus,
      findNearby: (_c, _r, out) => {
        out.push(src, ...others);
        return out.length;
      },
    });
    fx.apply(src, 'arc', 100, 1.5, 'player', 'w', { x: 0, y: 1, z: 0 });
    fx.step(1 / 120);
    expect(arcs).toEqual(['b', 'c']);
    expect(others[0]!.taken[0]!.amount).toBeCloseTo(100 * STATUS_CONFIG.arc.ratio * 1.5, 9);
    expect(others[2]!.taken).toHaveLength(0);
    expect(src.taken).toHaveLength(0);
  });

  it('重打時重用目標物件，重新連結狀態且不保留前一場增益', () => {
    const fx = new StatusEffects({});
    const t: Damageable = new Dummy('reused');
    fx.applyMark(t, 1.16, 10);
    const first = t.status;
    fx.clearTarget(t);
    t.status = null;
    expect(fx.statusOf(t).vulnerability).toBe(1);
    fx.applyMark(t, 1.16, 10);
    expect(t.status).toBe(first);
    expect(fx.peek(t)?.vulnerability).toBeCloseTo(1.16);
  });

  it('弱點標記：易傷取較大值、有上限、到期恢復；觸發機率由獨立亂數決定（clear 後重來）', () => {
    const fx = new StatusEffects({ config: cfgCopy() });
    const t = new Dummy('a');
    fx.applyMark(t, 5, 1);
    const st = fx.peek(t)!;
    fx.step(1 / 120);
    expect(st.vulnerability).toBe(STATUS_CONFIG.mark.maxVulnerability);
    for (let i = 0; i < 130; i++) fx.step(1 / 120);
    expect(st.vulnerability).toBe(1);
    const info = createDamageInfo();
    info.target = t;
    const roll = () => Array.from({ length: 20 }, () => fx.onWeaponDamage(info, 10, { type: 'thermal', chance: 0.5, potency: 1 }));
    const a = roll();
    fx.clear();
    expect(roll()).toEqual(a);
  });
});

describe('詞綴 hook', () => {
  type Calls = { explode: number[]; shockwave: number[]; shield: number[]; dash: number; refill: number[]; refund: number; mark: number[] };
  function ctxOf(def: WeaponDef, player: Partial<PerkPlayerState> = {}, extra: Partial<{ time: number; ammo: number; mag: number; spin: number }> = {}) {
    const calls: Calls = { explode: [], shockwave: [], shield: [], dash: 0, refill: [], refund: 0, mark: [] };
    const actions: PerkActions = {
      explode: (_p, _r, dmg) => void calls.explode.push(dmg),
      ricochet: () => undefined,
      restoreShield: (a) => void calls.shield.push(a),
      grantDash: () => void calls.dash++,
      applyStatus: () => undefined,
      mark: (_t, v) => void calls.mark.push(v),
      shockwave: (_r, dmg) => void calls.shockwave.push(dmg),
    };
    const ctx = {
      def,
      ammo: extra.ammo ?? 10,
      mag: extra.mag ?? 30,
      time: extra.time ?? 0,
      heat: 0,
      spin: extra.spin ?? 0,
      player: { present: true, airborne: false, state: 'ground', speed: 0, ads: 0, steadyTime: 0, healthFraction: 1, shieldFraction: 1, ...player },
      actions,
      weapon: { refill: (f: number) => void calls.refill.push(f), refund: () => void calls.refund++ },
      random: () => 0,
    } as unknown as PerkContext;
    return { ctx, calls };
  }
  const def = defWith('assaultRifle', null);
  const hit = (over: Partial<DamageInfo> = {}): DamageInfo => ({ ...createDamageInfo(), amount: 50, kind: 'hitscan', target: new Dummy('x'), ...over });

  it('動能轉換：速度 8 m/s 起線性提高，20 m/s 達到最高', () => {
    const h = AFFIX_PERKS['affix.kinetic']!({ from: 8, to: 20, max: 30 });
    for (const [speed, mult] of [
      [0, 1],
      [8, 1],
      [14, 1.15],
      [20, 1.3],
      [30, 1.3],
    ] as const) {
      const { ctx } = ctxOf(def, { speed });
      const s = createLiveStats();
      h.modifyStats!(ctx, s);
      expect(s.damageMult, `${speed}`).toBeCloseTo(mult, 9);
    }
  });

  it('空中射手、跑牆專注：只在對應狀態生效', () => {
    const air = AFFIX_PERKS['affix.aerial']!({ spread: 50, damage: 15 });
    const s = createLiveStats();
    air.modifyStats!(ctxOf(def, { airborne: false }).ctx, s);
    expect(s.damageMult).toBe(1);
    air.modifyStats!(ctxOf(def, { airborne: true }).ctx, s);
    expect(s.spreadMult).toBeCloseTo(0.5, 9);
    expect(s.damageMult).toBeCloseTo(1.15, 9);
    const wall = AFFIX_PERKS['affix.wallFocus']!({ recoil: 50 });
    const w = createLiveStats();
    wall.modifyStats!(ctxOf(def, { state: 'wallRun' }).ctx, w);
    expect(w.adsTimeMult).toBe(0);
    expect(w.recoilMult).toBeCloseTo(0.5, 9);
  });

  it('衝刺充能、鉤擊、幻影步：計時內生效，過了就失效', () => {
    const dash = AFFIX_PERKS['affix.dashCharge']!({ duration: 3, pct: 25 });
    const grap = AFFIX_PERKS['affix.grapple']!({ duration: 2, pct: 40 });
    const phantom = AFFIX_PERKS['legendary.phantomStep']!({ duration: 2 });
    const a = ctxOf(def, {}, { time: 10 }).ctx;
    dash.onDash!(a);
    grap.onGrappleRelease!(a);
    phantom.onDash!(a);
    const s = createLiveStats();
    const at = (t: number) => ctxOf(def, {}, { time: t }).ctx;
    dash.modifyStats!(at(12.9), s);
    grap.modifyStats!(at(11.9), s);
    phantom.modifyStats!(at(11.9), s);
    expect(s.fireRateMult).toBeCloseTo(1.25, 9);
    expect(s.critBonus).toBeCloseTo(0.4, 9);
    expect(s.forceCrit).toBe(true);
    const late = createLiveStats();
    dash.modifyStats!(at(13.1), late);
    grap.modifyStats!(at(12.1), late);
    phantom.modifyStats!(at(12.1), late);
    expect(late).toEqual(createLiveStats());
  });

  it('滑鏟裝填有冷卻；擊殺回填；爆頭回盾每發一次；機率不耗彈', () => {
    const slide = AFFIX_PERKS['affix.slideReload']!({ pct: 30, cooldown: 1.5 });
    const { ctx, calls } = ctxOf(def, {}, { time: 0 });
    slide.onSlide!(ctx);
    slide.onSlide!({ ...ctx, time: 1 } as PerkContext);
    slide.onSlide!({ ...ctx, time: 1.6 } as PerkContext);
    expect(calls.refill).toEqual([0.3, 0.3]);
    AFFIX_PERKS['affix.killRefill']!({ pct: 20 }).onKill!(ctx, hit({ isKill: true }));
    expect(calls.refill.at(-1)).toBeCloseTo(0.2, 9);
    const cs = AFFIX_PERKS['affix.critShield']!({ amount: 10 });
    cs.onCrit!(ctx, hit({ shotId: 1 }));
    cs.onCrit!(ctx, hit({ shotId: 1 }));
    cs.onCrit!(ctx, hit({ shotId: 2 }));
    expect(calls.shield).toEqual([10, 10]);
    AFFIX_PERKS['affix.freeAmmo']!({ chance: 10 }).onFire!(ctx);
    expect(calls.refund).toBe(1);
  });

  it('爆裂彈每 N 發一次；落地震波需要足夠的下落速度；過熱放電在打空時', () => {
    const ex = AFFIX_PERKS['affix.explosive']!({ every: 3, radius: 2.5, pct: 60 });
    const { ctx, calls } = ctxOf(def);
    for (let i = 0; i < 6; i++) {
      ex.onFire!(ctx);
      ex.onHit!(ctx, hit());
    }
    expect(calls.explode).toEqual([30, 30]);
    const land = AFFIX_PERKS['affix.landingShock']!({ minSpeed: 14, radius: 5, pct: 200 });
    land.onLand!(ctx, 10);
    land.onLand!(ctx, 16);
    expect(calls.shockwave).toEqual([perShotDamage(def) * 2]);
    AFFIX_PERKS['legendary.overcharge']!({ radius: 6, pct: 50 }).onMagEmpty!(ctx);
    expect(calls.shockwave[1]).toBeCloseTo(perShotDamage(def) * 30 * 0.5, 9);
  });

  it('過載：持續開火射速逐漸提高，停火後歸零', () => {
    const od = AFFIX_PERKS['affix.overdrive']!({ ramp: 2, max: 30 });
    const d = cloneWeaponDef(def);
    let t = 0;
    for (; t < 3; t += 0.1) od.onFire!(ctxOf(d, {}, { time: t }).ctx);
    const s = createLiveStats();
    od.modifyStats!(ctxOf(d, {}, { time: t }).ctx, s);
    expect(s.fireRateMult).toBeCloseTo(1.3, 9);
    const idle = createLiveStats();
    od.modifyStats!(ctxOf(d, {}, { time: t + 2 }).ctx, idle);
    expect(idle.fireRateMult).toBe(1);
  });
});

describe('可讀性與定標', () => {
  it('新的傷害數字顏色在純白背景（隔著深色描邊）對比度 ≥ 4.5:1', () => {
    const n = FEEDBACK_CONFIG.numbers;
    for (const c of [n.colorShield, n.colorArmor, n.colorArc, n.colorThermal, n.colorCorrosive, n.colorCryo]) {
      const r = contrastOnWhite(c, HUD_PALETTE.outline.rgb, HUD_PALETTE.outline.alpha);
      expect(r, `${c} = ${r.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('傷害數字顏色：擊殺 > 元素 > 護盾／裝甲 > 爆頭；不同顏色種類不合併', () => {
    const cfg = FEEDBACK_CONFIG.numbers;
    expect(numberTint('thermal', 'shield')).toBe('thermal');
    expect(numberTint(null, 'armor')).toBe('armor');
    expect(numberTint(null, 'hull')).toBeNull();
    const m = new DamageNumberModel(8);
    const key = {};
    const a = m.add(cfg, 0, key, 10, true, false, 0, 0, 0, true, 'shield');
    const b = m.add(cfg, 0.05, key, 10, true, false, 0, 0, 0, true, null);
    expect(a).not.toBe(b);
    expect(damageNumberStyle(cfg, a, 0.1, 5).color).toBe(cfg.colorShield);
    expect(damageNumberStyle(cfg, b, 0.1, 5).color).toBe(cfg.colorCrit);
    const k = m.add(cfg, 0.1, {}, 10, false, true, 0, 0, 0, true, 'arc');
    expect(damageNumberStyle(cfg, k, 0.1, 5).color).toBe(cfg.colorKill);
    const s = m.add(cfg, 0.1, {}, 10, false, false, 0, 0, 0, true, 'thermal', true);
    expect(damageNumberStyle(cfg, s, 0.1, 5).scale).toBeLessThan(damageNumberStyle(cfg, a, 0.1, 5).scale);
  });

  it(`元素特效與防禦層的發光亮度 ≥ Bloom 閾值 × ${GLOW_MIN}`, () => {
    const need = 0.8 * GLOW_MIN;
    const pairs: [number, number][] = [
      [TARGET_VISUAL_STYLE.shieldGlow, TARGET_VISUAL_STYLE.shieldGlowIntensity],
      [TARGET_VISUAL_STYLE.armorGlow, TARGET_VISUAL_STYLE.armorGlowIntensity],
      [TARGET_VISUAL_STYLE.hullGlow, TARGET_VISUAL_STYLE.hullGlowIntensity],
    ];
    // 命中配方（M7-17 取代 StatusFx）：每一種至少有一個圖層夠亮；glow 是 Bloom 閾值的倍數。
    for (const id of ['element.thermal.hit', 'element.corrosive.hit', 'element.cryo.hit', 'element.arc.hit', 'layer.shield', 'layer.armor']) {
      const r = [...ELEMENT_RECIPES, ...LAYER_RECIPES].find((x) => x.id === id)!;
      const best = r.phases.burst!.layers.reduce((m, l) => Math.max(m, l.role === undefined || l.role === r.element ? (l.glow ?? 0) : 0), 0);
      const c = roleHex(r.element as CombatRole);
      pairs.push([c, calibratedGlow(c, best)]);
    }
    for (const [c, i] of pairs) expect(glowLuminance(c, i), c.toString(16)).toBeGreaterThanOrEqual(need);
    expect(glowLuminance(0x4fa8ff, calibratedGlow(0x4fa8ff))).toBeCloseTo(1.76, 6);
    // 暗部（黑煙）是真的暗色：在亮背景前靠暗部分辨。
    expect(glowLuminance(Number.parseInt(MATTER.soot.slice(1), 16), 1)).toBeLessThan(0.05);
  });
});

describe('執行期整合（WeaponManager + Ballistics + StatusEffects）', () => {
  function setup(def: WeaponDef, opts: { speed?: number; withStatus?: boolean } = {}) {
    const physics = new Physics();
    const bus = new EventBus<GameEvents>();
    const status = new StatusEffects({ bus });
    const bal = new Ballistics({
      physics,
      bus,
      onWeaponDamage: (info, raw, el) => void status.onWeaponDamage(info, raw, el),
      statusConfig: status.config,
    });
    const target = new TestTarget('t', { x: 0, y: 1.65, z: -10 });
    addTargetBall(physics, target, target.center, 0.5);
    const player = new FakePlayer();
    player.state.speed = opts.speed ?? 0;
    const loadout = defaultLoadout();
    loadout[0] = def;
    const sim = new WeaponSim({ loadout, ballistics: bal, bus, player });
    return { sim, status, target, bus };
  }
  const rifle = (): WeaponDef => {
    const d = cloneWeaponDef(createArchetype('assault_rifle')!);
    d.spread = { ...d.spread, hip: 0, ads: 0, moveAdd: 0, airAdd: 0 } as WeaponDef['spread'];
    return d;
  };

  it('元素武器：命中帶元素，觸發燃燒，持續傷害由 StatusEffects 結算', () => {
    const d = rifle();
    d.element = { type: 'thermal', chance: 1, potency: 1 };
    const { sim, status, target } = setup(d);
    sim.input.tap('fire');
    sim.step();
    const hit = target.hits[0]!;
    expect(hit.element).toBe('thermal');
    expect(status.peek(target)?.burnCount).toBe(1);
    for (let i = 0; i < 120 * 4; i++) status.step(1 / 120);
    const dot = target.hits.filter((h) => h.kind === 'status').reduce((s, h) => s + h.amount, 0);
    expect(dot).toBeCloseTo(hit.amount * STATUS_CONFIG.burn.ratio, 6);
  });

  it('動能轉換：移動速度 20 m/s 時傷害 ×1.3；同樣的輸入結果可重現', () => {
    const d = rifle();
    d.perks = [{ id: 'affix.kinetic', params: { from: 8, to: 20, max: 30 } }];
    const shoot = (speed: number) => {
      const { sim, target } = setup(cloneWeaponDef(d), { speed });
      sim.input.tap('fire');
      sim.step(2);
      return target.hits.map((h) => h.amount);
    };
    const still = shoot(0);
    const fast = shoot(20);
    expect(fast[0]).toBeCloseTo(still[0]! * 1.3, 6);
    expect(shoot(20)).toEqual(fast);
  });

  it('爆裂彈：命中後在命中點爆炸（範圍傷害、不傷害自己）', () => {
    const d = rifle();
    d.perks = [{ id: 'affix.explosive', params: { every: 1, radius: 2.5, pct: 50 } }];
    const { sim, target } = setup(d);
    sim.input.tap('fire');
    sim.step(2);
    expect(sim.count('weapon:explosion')).toBe(1);
    const kinds = target.hits.map((h) => h.kind);
    expect(kinds).toEqual(['hitscan', 'splash']);
  });

  it('連帶爆炸用防禦層與易傷之前的傷害換算：元素倍率與弱點標記不重複計算（M5-08）', () => {
    // 回傳 [直擊, 爆炸] 進入目標 applyDamage 時的傷害；layerMult 模擬防禦層（例如熱能打機體 ×1.5、電弧打護盾 ×2）。
    const run = (perk: WeaponDef['perks'][number], layerMult: number, vulnerability: number) => {
      const d = rifle();
      d.perks = [perk];
      const { sim, target } = setup(d);
      const plain = target.applyDamage.bind(target);
      target.applyDamage = (info) => ({ ...plain(info), amount: info.amount * layerMult });
      if (vulnerability !== 1) (target as Damageable).status = { vulnerability, armorShred: 0, frozen: false, speedMult: 1 };
      sim.input.tap('fire');
      sim.step(2);
      return target.hits.map((h) => h.amount);
    };
    const explosive = { id: 'affix.explosive', params: { every: 1, radius: 2.5, pct: 50 } };
    const base = run(explosive, 1, 1);
    expect(base).toHaveLength(2);
    for (const mult of [0.75, 1.5, 2]) expect(run(explosive, mult, 1)[1]).toBeCloseTo(base[1]!, 9);
    // 標記的目標：直擊與爆炸各乘一次。
    const marked = run(explosive, 2, 1.25);
    expect(marked[0]).toBeCloseTo(base[0]! * 1.25, 9);
    expect(marked[1]).toBeCloseTo(base[1]! * 1.25, 9);
  });

  it('標記的目標：燃燒的總量只乘一次易傷（M5-08）', () => {
    const d = rifle();
    d.element = { type: 'thermal', chance: 1, potency: 1 };
    const { sim, status, target } = setup(d);
    status.applyMark(target, 1.25, 60);
    sim.input.tap('fire');
    sim.step();
    const hit = target.hits[0]!;
    for (let i = 0; i < 120 * 4; i++) status.step(1 / 120);
    const dot = target.hits.filter((h) => h.kind === 'status').reduce((s, h) => s + h.amount, 0);
    expect(dot).toBeCloseTo(hit.amount * STATUS_CONFIG.burn.ratio, 6);
  });
});
