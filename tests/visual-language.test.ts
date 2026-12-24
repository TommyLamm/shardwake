// 視覺語言（M7-01）：色差、色盲替換色、形狀備援、對照表的涵蓋範圍、時間語法。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALL_ENEMY_DEFS } from '@/ai/enemies/roster';
import { BIOME_BOSSES } from '@/boss/bosses';
import { ELEMENTS, LAYERS } from '@/combat/DamagePipeline';
import { defaultSettings } from '@/core/Settings';
import { ELITE_AFFIXES } from '@/elites/EliteAffixes';
import { bossResponse, enemyResponse, fxBindings, isConverted, targetColor, unconvertedBindings } from '@/fx/language/bindings';
import { colorPairs, okDistance } from '@/fx/language/color';
import { CVD_ROLE_COLORS } from '@/fx/language/palettes';
import { CVD_KINDS, validateRoles, validateVisualLanguage } from '@/fx/language/validate';
import { COLOR_ROLE_IDS, COLOR_RULES, COMBAT_ROLE_IDS, createTimeState, PRIORITIES, RESPONSE_IDS, ROLE_PALETTE, roleColor, roleHex, ROLES, threatEnvelope, TIMING, type ColorRole } from '@/fx/language/VisualLanguage';
import { GRENADE_TYPES } from '@/grenades/GrenadeConfig';
import { RARITIES } from '@/loot/tables/rarity';
import { OVERDRIVE_TYPES } from '@/overdrive/OverdriveConfig';
import { AccessibilityVisuals, ConfigOverrides, colorOverrides } from '@/ui/a11y/AccessibilityVisuals';

const base = Object.fromEntries(COLOR_ROLE_IDS.map((r) => [r, ROLES[r].color])) as Record<ColorRole, string>;

describe('戰鬥角色色', () => {
  it('兩兩色差 ≥ 12（OKLab × 100）；最接近的是電弧與護盾層', () => {
    const [closest] = colorPairs(base);
    expect(closest!.distance).toBeGreaterThanOrEqual(COLOR_RULES.minDistance);
    expect(closest).toMatchObject({ a: 'arc', b: 'shield' });
    expect(closest!.distance).toBeCloseTo(12.7, 1);
  });

  it('色差計算：相同為 0、黑白為 100、對稱', () => {
    expect(okDistance('#ff2438', '#ff2438')).toBe(0);
    expect(okDistance('#000000', '#ffffff')).toBeCloseTo(100, 1);
    expect(okDistance('#9a6cff', '#2f7dff')).toBeCloseTo(okDistance('#2f7dff', '#9a6cff'), 9);
  });

  it('色盲模擬下容易混淆的配對，形狀母題或邊框不同', () => {
    expect(validateRoles(base)).toEqual([]);
    // 確實有這種配對（所以形狀備援不是多餘的）。
    for (const kind of CVD_KINDS) expect(colorPairs(base, kind).filter((p) => p.distance < COLOR_RULES.cvdConfusable).length).toBeGreaterThan(0);
  });

  it('檢查抓得到太接近的顏色', () => {
    const bad = validateRoles({ ...base, shield: '#9a6cf0' });
    expect(bad.some((i) => i.level === 'error' && i.code === 'color' && i.message.includes('護盾層'))).toBe(true);
  });

  it('每個角色的形狀母題都不同；奇點用黑芯與己方的象牙白', () => {
    expect(new Set(COMBAT_ROLE_IDS.map((r) => ROLES[r].motif)).size).toBe(COMBAT_ROLE_IDS.length);
    expect(ROLES.void.core).toBeTruthy();
    expect(roleColor('void')).toBe(roleColor('aegis'));
    expect(roleHex('threat')).toBe(0xff2438);
  });
});

describe('色盲替換色', () => {
  afterEach(() => expect(ROLE_PALETTE.colors).toEqual(base));

  it.each(CVD_KINDS)('%s：在自己的模擬下全部分得開，比預設色好', (kind) => {
    const min = colorPairs(CVD_ROLE_COLORS[kind], kind)[0]!.distance;
    expect(min).toBeGreaterThanOrEqual(11.5);
    expect(min).toBeGreaterThan(colorPairs(base, kind)[0]!.distance);
  });

  it('跟著色盲模式套用與還原', () => {
    const o = new ConfigOverrides();
    o.apply(colorOverrides('deutan'));
    expect(ROLE_PALETTE.colors).toEqual(CVD_ROLE_COLORS.deutan);
    expect(roleColor('threat')).toBe(CVD_ROLE_COLORS.deutan.threat);
    o.apply([]);
  });

  it('切換模式時版本遞增（GPU 上的顏色據此重新上傳）', () => {
    vi.stubGlobal('document', {});
    const el = () => ({ dataset: {}, style: { setProperty: () => {}, removeProperty: () => {} } }) as unknown as HTMLElement;
    const root = el();
    const a11y = new AccessibilityVisuals({ root, hudRoot: root, menuRoot: root, relayout: () => {}, onRarityColors: () => {} });
    const v = ROLE_PALETTE.version;
    a11y.apply({ ...defaultSettings(), colorBlindMode: 'protan' as const }, ['colorBlindMode']);
    expect(ROLE_PALETTE.version).toBe(v + 1);
    expect(roleColor('weak')).toBe(CVD_ROLE_COLORS.protan.weak);
    a11y.apply({ ...defaultSettings() }, ['colorBlindMode']);
    expect(ROLE_PALETTE.version).toBe(v + 2);
    vi.unstubAllGlobals();
  });
});

describe('既有特效的對照表', () => {
  const list = fxBindings();
  const byId = new Map(list.map((b) => [b.id, b]));

  it('沒有錯誤；尚未轉換與稀有度同色只是警告', () => {
    const issues = validateVisualLanguage(list);
    expect(issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(issues.filter((i) => i.code === 'unconverted').length).toBe(unconvertedBindings(list).length);
  });

  it('strict（M7-20 起）把尚未轉換當成錯誤', () => {
    const b = { ...list[0]!, current: 0x123456 };
    expect(validateVisualLanguage([b], true).some((i) => i.level === 'error' && i.code === 'unconverted')).toBe(true);
    expect(isConverted({ ...b, current: targetColor(b) })).toBe(true);
    expect(validateVisualLanguage([{ ...b, current: targetColor(b) }], true)).toEqual([]);
  });

  it('稀有度的顏色出現在戰鬥特效時抓得到', () => {
    const legend = Number.parseInt(RARITIES.legendary.color.slice(1), 16);
    expect(validateVisualLanguage([{ ...list[0]!, current: legend }]).some((i) => i.code === 'rarity')).toBe(true);
  });

  it('所有手雷、超載、元素、防禦層、詞綴都在表裡', () => {
    for (const id of Object.keys(GRENADE_TYPES)) expect(byId.get(`grenade.${id}`)?.response, id).toBe('leave');
    for (const id of Object.keys(OVERDRIVE_TYPES)) expect(byId.has(`overdrive.${id}`), id).toBe(true);
    for (const id of Object.keys(ELEMENTS)) expect(byId.get(`element.${id}`)?.role, id).toBe(id);
    for (const id of Object.keys(LAYERS)) expect(byId.has(`layer.${id}`), id).toBe(true);
    for (const id of Object.keys(ELITE_AFFIXES)) expect(byId.has(`elite.${id}`), id).toBe(true);
  });

  it('每一種敵人攻擊與 Boss 攻擊都是 P0，有角色與應對形狀', () => {
    for (const d of ALL_ENEMY_DEFS)
      for (const a of d.attacks) {
        const b = byId.get(`enemy.${d.id}.${a.id}`);
        expect(b, `${d.id}.${a.id}`).toMatchObject({ owner: 'enemy', priority: 'P0' });
        expect(RESPONSE_IDS).toContain(b!.response);
      }
    for (const boss of Object.values(BIOME_BOSSES))
      for (const a of boss.attacks) {
        const b = byId.get(`boss.${boss.id}.${a.id}`);
        expect(b, `${boss.id}.${a.id}`).toMatchObject({ owner: 'enemy', priority: 'P0' });
        expect(RESPONSE_IDS).toContain(b!.response);
      }
  });

  it('應對形狀符合現有玩法', () => {
    const attack = (enemy: string, id: string) => ALL_ENEMY_DEFS.find((d) => d.id === enemy)!.attacks.find((a) => a.id === id)!;
    expect(enemyResponse(attack('longsight', 'rail'))).toBe('sight');
    expect(enemyResponse(attack('bulwark', 'quake'))).toBe('jump');
    expect(enemyResponse(attack('hound', 'pounce'))).toBe('leave');
    expect(enemyResponse(attack('stinger', 'dive'))).toBe('lane');
    expect(bossResponse({ id: 'arcZones', kind: 'arcZones' })).toEqual(['air']);
    expect(bossResponse({ id: 'permafrost', kind: 'arcZones' })).toEqual(['gap']);
    expect(bossResponse({ id: 'hammerfall', kind: 'hammerfall' })).toEqual(['leave', 'jump']);
  });

  it('會傷到玩家的機關都有應對形狀；抓得到漏填', () => {
    const hazards = list.filter((b) => b.owner === 'environment');
    // 機關本身五種；其餘是噴口的配方（M7-10）。
    expect(hazards.filter((b) => b.group === 'hazard').length).toBe(5);
    expect(hazards.every((b) => b.response !== null)).toBe(true);
    expect(validateVisualLanguage([{ ...hazards[0]!, response: null }]).some((i) => i.code === 'response')).toBe(true);
  });
});

describe('時間語法', () => {
  const s = createTimeState();

  it('外框 0.1 s 內出現；填滿的比例就是剩餘時間；最後 20% 是臨界', () => {
    expect(threatEnvelope(0.05, 1, 0, false, s)).toMatchObject({ phase: 'omen', frame: 0.5, fill: 0.05, brightness: 1 });
    expect(threatEnvelope(0.5, 1, 0, false, s)).toMatchObject({ phase: 'omen', frame: 1, fill: 0.5 });
    expect(threatEnvelope(0.85, 1, 0, false, s)).toMatchObject({ phase: 'critical', brightness: TIMING.criticalBrightness, frameScale: 1 });
  });

  it('減少閃光：臨界改成邊框加粗，亮度不跳', () => {
    expect(threatEnvelope(0.85, 1, 0, true, s)).toMatchObject({ phase: 'critical', brightness: 1, frameScale: TIMING.criticalFrameScale });
    expect(threatEnvelope(1.01, 1, 0, true, s).brightness).toBe(1);
  });

  it('生效最亮不超過 0.12 s；結束後立刻失去邊框，0.3 s 內降到一半以下', () => {
    expect(threatEnvelope(1.05, 1, 0, false, s)).toMatchObject({ phase: 'burst', frame: 1, fill: 1 });
    const after = threatEnvelope(1 + TIMING.burstPeak + 0.01, 1, 0, false, s);
    expect(after).toMatchObject({ phase: 'linger', frame: 0 });
    expect(threatEnvelope(1 + TIMING.burstPeak + TIMING.burstHalf, 1, 0, false, s).brightness).toBeLessThanOrEqual(0.5);
  });

  it('持續型攻擊在作用期間保留邊框', () => {
    expect(threatEnvelope(2.5, 1, 2, false, s)).toMatchObject({ phase: 'burst', frame: 1 });
    expect(threatEnvelope(3.1, 1, 2, false, s)).toMatchObject({ phase: 'linger', frame: 0 });
  });

  it('優先級：危險畫在最上面且不可刪減；氣氛不泛光', () => {
    expect(PRIORITIES.P0.renderOrder).toBeGreaterThan(PRIORITIES.P1.renderOrder);
    expect(PRIORITIES.P1.renderOrder).toBeGreaterThan(PRIORITIES.P2.renderOrder);
    expect(PRIORITIES.P0.cutOrder).toBeNull();
    expect(PRIORITIES.P3.glow).toBeLessThan(1);
  });
});
