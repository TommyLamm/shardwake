// 武器開火、命中與移動技的外觀（M7-18）：2 m 近處淡出、開鏡淨空、材質對照、加成不疊加、敵我子彈、傳說計數、
// 槍身顏色的疊加與還原、特效光源近似、移動連段、無障礙覆寫。
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { WEAPON_HIT_LOOK } from '@/fx/CombatFx';
import { FX_CONFIG, WEAPON_FX_STYLES } from '@/fx/FxConfig';
import { FxLightPool } from '@/fx/FxLightPool';
import { ropeShape, GRAPPLE_ROPE_CONFIG } from '@/fx/GrappleRope';
import { COMBO_MAX, ComboCounter } from '@/fx/MovementFx';
import { TRACER_NEAR_FADE, tracerShow } from '@/fx/Tracers';
import { TRACER_NEAR, pickBoost } from '@/fx/WeaponFx';
import { DECAL_STYLE, IMPACT_LOOKS, IMPACT_LOOK_IDS, MATERIAL_LOOK, SURFACE_LOOK, impactLookOf } from '@/fx/impactLooks';
import { crossLiquid, liquidSheets } from '@/fx/liquidSheets';
import { unconvertedBindings } from '@/fx/language/bindings';
import { ROLE_PALETTE } from '@/fx/language/VisualLanguage';
import { VFX_RECIPES } from '@/fx/recipes';
import { ConfigOverrides, flashOverrides, motionOverrides } from '@/ui/a11y/AccessibilityVisuals';
import { GUN_FX_CONFIG, muzzleClear } from '@/weapons/GunFx';
import { GUN_RELIC_CONFIG, RelicCounter } from '@/weapons/GunRelic';
import { VIEWMODEL_CONFIG } from '@/weapons/ViewmodelConfig';
import { ACCRETION_CONFIG, AfflictionTint } from '@/weapons/afflictionTint';
import { ENGRAVING_STEPS } from '@/weapons/overclockGlow';
import type { LevelPrimitive } from '@/world/LevelData';
import { LEVEL_MATERIALS } from '@/world/MaterialDefs';

const hue = (c: THREE.ColorRepresentation): { h: number; s: number; l: number } => new THREE.Color(c).getHSL({ h: 0, s: 0, l: 0 });

describe('彈道', () => {
  it('離槍口 2 m 內不顯示，之後很快完全顯示；遠端淡出', () => {
    expect(TRACER_NEAR).toBeGreaterThanOrEqual(2);
    for (const s of [0, 0.5, 1, 1.9, 2]) expect(tracerShow(s, TRACER_NEAR, 40), `${s} m`).toBe(0);
    expect(tracerShow(TRACER_NEAR + TRACER_NEAR_FADE, TRACER_NEAR, 0)).toBe(1);
    expect(tracerShow(10, TRACER_NEAR, 40)).toBe(1);
    expect(tracerShow(40, TRACER_NEAR, 40)).toBe(0);
  });

  it('九種武器的芯與外緣都不是訊號紅', () => {
    const red = hue(ROLE_PALETTE.colors.threat).h;
    for (const [id, s] of Object.entries(WEAPON_FX_STYLES)) {
      const c = hue(s.tracerColor);
      const d = Math.min(Math.abs(c.h - red), 1 - Math.abs(c.h - red));
      expect(c.s < 0.25 || d > 0.05, id).toBe(true);
    }
  });

  it('超載與充滿的加成只取一種', () => {
    const none = pickBoost(false, false);
    const over = pickBoost(true, false);
    expect(pickBoost(true, true)).toBe(over);
    expect(pickBoost(false, true)).not.toBe(none);
    expect(over.width).toBeGreaterThan(none.width);
  });

  it('屬於 M7-18 的綁定全部轉換完', () => {
    expect(unconvertedBindings().filter((b) => b.plan === 'M7-18').map((b) => b.id)).toEqual([]);
  });

  it('九種武器都有命中特效的大小', () => {
    for (const id of Object.keys(WEAPON_FX_STYLES)) if (id !== 'default') expect(WEAPON_HIT_LOOK[id]?.scale, id).toBeGreaterThan(0);
  });
});

describe('開鏡淨空', () => {
  it('開鏡時中央 1.5° 內完全不畫，腰射不受影響', () => {
    expect(GUN_FX_CONFIG.clearDeg).toBeGreaterThanOrEqual(1.5);
    for (const ads of [0.15, 0.5, 1]) for (const deg of [0, 0.7, 1.5]) expect(muzzleClear(deg, ads), `${deg}° ads ${ads}`).toBe(0);
    expect(muzzleClear(GUN_FX_CONFIG.clearDeg + GUN_FX_CONFIG.clearFade, 1)).toBe(1);
    expect(muzzleClear(0, 0)).toBe(1);
  });
});

describe('命中外觀', () => {
  it('每個關卡材質與表面類型都有外觀，配方與彈孔都存在', () => {
    for (const id of Object.keys(LEVEL_MATERIALS)) expect(IMPACT_LOOK_IDS, id).toContain(MATERIAL_LOOK[id as keyof typeof MATERIAL_LOOK]);
    for (const l of Object.values(SURFACE_LOOK)) expect(IMPACT_LOOK_IDS).toContain(l);
    const used = new Set(Object.values(MATERIAL_LOOK));
    for (const id of IMPACT_LOOK_IDS) {
      const def = IMPACT_LOOKS[id];
      expect(used.has(id), id).toBe(true);
      expect(VFX_RECIPES.some((r) => r.id === def.recipe), def.recipe).toBe(true);
      if (def.decal) expect(DECAL_STYLE[def.decal]).toBeTypeOf('number');
    }
  });

  it('材質優先；沒有材質或不認識的材質退回表面類型', () => {
    expect(impactLookOf('templeWall', 'metal')).toBe('stone');
    expect(impactLookOf(null, 'metal')).toBe('metal');
    expect(impactLookOf('no-such-material', 'glass')).toBe('glass');
  });
});

describe('傳說武器的晶紋', () => {
  it('每把武器各自累積；全滿後的下一次擊殺爆散並歸零', () => {
    const c = new RelicCounter();
    for (let i = 0; i < ENGRAVING_STEPS; i++) expect(c.kill('a')).toBe(false);
    expect(c.full('a')).toBe(true);
    expect(c.count('b')).toBe(0);
    expect(c.kill('a')).toBe(true);
    expect(c.count('a')).toBe(0);
  });
});

describe('槍身顏色的疊加', () => {
  const setup = () => {
    const metal = new THREE.MeshStandardMaterial({ color: '#445566', emissive: '#112233', emissiveIntensity: 0.7, roughness: 0.41 });
    const barrel = new THREE.MeshStandardMaterial({ color: '#333333', roughness: 0.3 });
    barrel.userData.vmPart = 'barrel';
    const mats = [metal, barrel];
    const snap = () => mats.map((m) => [m.color.toArray(), m.emissive.toArray(), m.emissiveIntensity, m.roughness]);
    const bus = new EventBus<GameEvents>();
    const tint = new AfflictionTint(bus, new Map<string, THREE.Material>([['a', metal], ['b', barrel], ['glow', new THREE.MeshBasicMaterial()]]));
    const run = (sec: number, dt = 0.05): void => {
      for (let t = 0; t < sec; t += dt) tint.render(1, { dt } as never);
    };
    return { metal, barrel, snap, tint, run };
  };

  it('環境附著、中元素、槍管熱量同時作用，全部結束後與原本完全相同', () => {
    const { metal, barrel, snap, tint, run } = setup();
    const before = snap();
    tint.zone = 'frost';
    run(ACCRETION_CONFIG.full + 1);
    const frosted = metal.color.clone();
    expect(snap()).not.toEqual(before);
    tint.barrelHeat = 1;
    tint.hit('thermal');
    run(0.1);
    expect(barrel.emissive.r).toBeGreaterThan(0.8);
    expect(metal.emissive.r).toBeLessThan(0.5);
    // 元素先結束：附著與熱量都還在。
    run(5);
    expect(metal.color.toArray()).toEqual(frosted.toArray());
    expect(barrel.emissive.r).toBeGreaterThan(0.8);
    tint.barrelHeat = 0;
    tint.zone = null;
    run(ACCRETION_CONFIG.fade + 1);
    expect(snap()).toEqual(before);
    // 再來一輪不會累積誤差。
    tint.zone = 'pollen';
    run(ACCRETION_CONFIG.full + 1);
    tint.hit('cryo');
    run(1);
    tint.zone = null;
    run(ACCRETION_CONFIG.fade + 6);
    expect(snap()).toEqual(before);
  });

  it('短暫經過不留附著；換環境時先退掉舊的', () => {
    const { snap, tint, run } = setup();
    const before = snap();
    tint.zone = 'ash';
    run(ACCRETION_CONFIG.from - 1);
    tint.zone = null;
    run(0.1);
    expect(tint.stay).toBe(0);
    expect(snap()).toEqual(before);
    tint.zone = 'ash';
    run(ACCRETION_CONFIG.full + 1);
    tint.zone = 'frost';
    run(0.2);
    expect(tint.accretion).toBe('ash');
    run(ACCRETION_CONFIG.fade + 1);
    expect(tint.accretion).toBe('frost');
  });
});

describe('特效光源照在槍上', () => {
  it('只取最近兩個、不含自己的槍口光；沒有光時全為 0', () => {
    const pool = new FxLightPool(6);
    const c = new THREE.Color();
    const dir = new THREE.Vector3();
    const at = { x: 0, y: 0, z: 0 };
    expect(pool.nearby(at, c, dir)).toBe(0);
    expect(c.getHex()).toBe(0);
    pool.request(2, at, '#ffffff', 50, 1, { key: 'muzzle' });
    pool.request(1, { x: 2, y: 0, z: 0 }, new THREE.Color(1, 0, 0), 20, 1);
    pool.request(1, { x: 0, y: 3, z: 0 }, new THREE.Color(0, 1, 0), 20, 1);
    pool.request(1, { x: 0, y: 0, z: 9 }, new THREE.Color(0, 0, 1), 20, 1);
    pool.update(0.01);
    const k = pool.nearby(at, c, dir);
    expect(k).toBeGreaterThan(0);
    expect(c.r).toBeGreaterThan(c.g);
    expect(c.g).toBeGreaterThan(0);
    expect(c.b).toBe(0);
    expect(dir.x).toBeGreaterThan(dir.y);
    expect(dir.z).toBe(0);
    // 光就在槍上也是有限值。
    pool.clear();
    pool.request(1, at, '#ffffff', 20, 1);
    pool.update(0.01);
    expect(Number.isFinite(pool.nearby(at, c, dir) + dir.x + dir.y + dir.z)).toBe(true);
  });
});

describe('移動連段', () => {
  it('三招不同的動作成立，層數有上限；同一招不算也不打斷；停太久歸零', () => {
    const c = new ComboCounter();
    expect(c.use('slide', 0, 1)).toBe(0);
    expect(c.use('wallRun', 0.5, 1)).toBe(0);
    expect(c.use('wallRun', 0.8, 1)).toBe(0);
    expect(c.use('dash', 1.2, 1)).toBe(1);
    expect(c.use('doubleJump', 1.5, 1)).toBe(2);
    expect(c.use('dash', 1.8, 1)).toBe(3);
    expect(c.use('grapple', 2, 1)).toBe(COMBO_MAX);
    c.hold(4);
    expect(c.use('dash', 4.5, 1)).toBe(COMBO_MAX);
    expect(c.use('slide', 9, 1)).toBe(0);
  });
});

describe('無障礙', () => {
  it('減少閃光：每種武器的槍口、電漿照明、槍身受光都變暗，還原後相同', () => {
    const all = () => JSON.stringify([WEAPON_FX_STYLES, FX_CONFIG, VIEWMODEL_CONFIG]);
    const before = all();
    const styles = structuredClone(WEAPON_FX_STYLES);
    const [bolt, gun] = [FX_CONFIG.boltLight, VIEWMODEL_CONFIG.fxLightScale];
    const o = new ConfigOverrides();
    o.apply(flashOverrides());
    for (const [id, s] of Object.entries(WEAPON_FX_STYLES)) {
      expect(s.flashIntensity, id).toBeLessThan(styles[id]!.flashIntensity * 0.5);
      if (s.tracerKind === 'rail') expect(s.tracerIntensity, id).toBeLessThan(styles[id]!.tracerIntensity);
    }
    expect(FX_CONFIG.boltLight).toBeLessThan(bolt);
    expect(VIEWMODEL_CONFIG.fxLightScale).toBeLessThan(gun);
    o.restore();
    expect(all()).toBe(before);
  });

  it('減少動態：不拋殼、原型碎晶不甩動、繩索幾乎不晃，還原後相同', () => {
    const all = () => JSON.stringify([GUN_FX_CONFIG, GUN_RELIC_CONFIG, GRAPPLE_ROPE_CONFIG]);
    const before = all();
    const shape = { amplitude: 0, waves: 0, phase: 0 };
    const wave = ropeShape('flying', 0, GRAPPLE_ROPE_CONFIG, shape).amplitude;
    const o = new ConfigOverrides();
    o.apply(motionOverrides());
    expect(GUN_FX_CONFIG.casings).toBe(0);
    expect(GUN_RELIC_CONFIG.shotSpin).toBe(0);
    expect(ropeShape('flying', 0, GRAPPLE_ROPE_CONFIG, shape).amplitude).toBeLessThan(wave * 0.3);
    o.restore();
    expect(all()).toBe(before);
  });
});

describe('沒有碰撞的液面', () => {
  const box = (material: string, pos: [number, number, number], size: [number, number, number], rot?: [number, number, number], noCollide = true): LevelPrimitive => ({ type: 'box', material, pos, size, ...(rot ? { rot } : {}), flags: { noCollide } });
  it('打在水面底下的地板換成水，彈著點移到水面；側邊、斜板、有碰撞的不算', () => {
    const sheets = liquidSheets([
      box('cityWater', [0, 0.35, 0], [4, 0.04, 10]),
      box('forgeMolten', [20, 0.02, 0], [2, 0.03, 8], [0, 90, 0]),
      box('cityWater', [40, 3, 0], [4, 6, 0.1]),
      box('cityWater', [50, 0.35, 0], [4, 0.04, 4], [0, 0, 20]),
      box('coolIce', [60, 0, 0], [4, 0.2, 4], undefined, false),
      box('cityPaving', [70, 0, 0], [4, 0.1, 4]),
    ]);
    expect(sheets.map((s) => s.material)).toEqual(['cityWater', 'forgeMolten']);
    expect(sheets[1]!.x1 - sheets[1]!.x0).toBe(8);
    const out = { x: 0, y: 0, z: 0 };
    expect(crossLiquid(sheets, { x: 0, y: 1.6, z: 4 }, { x: 0, y: 0, z: 0 }, out)?.material).toBe('cityWater');
    expect(out.y).toBeCloseTo(0.37, 5);
    expect(out.z).toBeCloseTo(4 * (0.37 / 1.6), 5);
    expect(crossLiquid(sheets, { x: 0, y: 1.6, z: 0 }, { x: 5, y: 0, z: 0 }, out)).toBeNull();
    // 從下往上、或水平射擊都不會換。
    expect(crossLiquid(sheets, { x: 0, y: -2, z: 0 }, { x: 0, y: 0, z: 0 }, out)).toBeNull();
    expect(crossLiquid(sheets, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, out)).toBeNull();
  });
});
