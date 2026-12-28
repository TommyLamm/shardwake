// 特效工具箱（M7-06）：配方驗證、時間軸、環狀配置回收、預算刪減的順序、合併、時間緩流、無障礙替代、畫質差異、序列圖。
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PENDING_QUALITY_FIELDS, QUALITY_LEVELS, QUALITY_PRESETS } from '@/core/quality';
import { FxLightPool } from '@/fx/FxLightPool';
import { fxBindings } from '@/fx/language/bindings';
import { VFX_RECIPES } from '@/fx/recipes';
import { DEMO_RECIPES } from '@/fx/recipes/demo';
import { legacyLayers } from '@/fx/vfx/layers/legacy';
import { generateSheet, SHEET_IDS } from '@/fx/vfx/sheets';
import { VFX_BUDGET, VFX_HANDLES, VFX_SHEET_SIZE, VFX_TEXTURE_BUDGET_MIB } from '@/fx/vfx/VfxConfig';
import { pickSustained, planCuts, VfxDirector } from '@/fx/vfx/VfxDirector';
import { flattenLayer } from '@/fx/vfx/VfxPanel';
import { compileRecipe, frameRadius, validateRecipe, type RingLayer, type VfxRecipe } from '@/fx/vfx/VfxRecipe';
import { mergeCircle, VfxSystem, type VfxSystemOptions } from '@/fx/vfx/VfxSystem';
import { vfxTextureBytes } from '@/fx/vfx/VfxTextures';
import { WeaponFx } from '@/fx/WeaponFx';
import { LAYER_SAMPLES, VfxStress } from '@/tools/vfxLayerSamples';

const STEP = 1 / 60;
const at = (x = 0, z = 0): { x: number; y: number; z: number } => ({ x, y: 0, z });

/** 最短的合格配方；測試各自覆寫。 */
const recipe = (o: Partial<VfxRecipe> = {}): VfxRecipe => ({
  id: 'test.one',
  name: '測試',
  owner: 'player',
  element: 'aegis',
  priority: 'P2',
  radius: 'gameplay',
  phases: { burst: { layers: [{ ring: 'glyph', frame: true, r: 1, life: 0.3 }, { shard: 'stone', count: 10, sizeM: [0.1, 0.2], reach: [0.2, 1], life: 0.5, secondary: true }] } },
  ...o,
});

function system(recipes: readonly VfxRecipe[] = [recipe()], o: Partial<VfxSystemOptions> = {}): VfxSystem {
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 500);
  camera.position.set(0, 2, 12);
  camera.updateMatrixWorld();
  const vfx = new VfxSystem({ camera, textures: { generateSheet: () => new Promise(() => undefined) }, lights: new FxLightPool(), getBloomThreshold: () => 1, ...o });
  // 無頭測試沒有 GPU：當作序列圖已經好了。
  vfx.textures.ready = true;
  vfx.register(recipes);
  return vfx;
}

const run = (vfx: VfxSystem, seconds: number): void => {
  for (let i = Math.round(seconds / STEP); i > 0; i--) vfx.advance(STEP);
};
const total = (vfx: VfxSystem): number => Object.values(vfx.usage()).reduce((a, b) => a + b, 0);

describe('敵方預警掛在哪個場景（M7-19）', () => {
  const setup = () => {
    const vfx = system();
    const main = new THREE.Scene();
    const threats = new THREE.Mesh();
    const danger = new THREE.Group().add(new THREE.Mesh());
    vfx.adopt(threats);
    vfx.overlay(danger);
    return { vfx, main, threats, danger };
  };

  it('沒有特效時併入主場景，有特效時回到特效場景的最上層', () => {
    const { vfx, main, threats, danger } = setup();
    expect(vfx.active).toBe(true);
    vfx.lend(main, 1920, 1080);
    expect([threats.parent, danger.parent, vfx.active]).toEqual([main, main, false]);
    vfx.play('test.one', { pos: { x: 0, y: 0, z: 0 }, radius: 3 });
    vfx.lend(main, 1920, 1080);
    expect([threats.parent, danger.parent, vfx.active]).toEqual([vfx.scene, vfx.scene, true]);
    // Boss 的危險圖形在所有特效之上、小兵的預警之下。
    const top = Math.max(...vfx.scene.children.filter((m) => m.name.startsWith('vfx:')).map((m) => m.renderOrder));
    expect(danger.children[0]!.renderOrder).toBeGreaterThan(top);
    expect(danger.children[0]!.renderOrder).toBeLessThan(threats.renderOrder);
  });

  it('有世界效果（高畫質）時不併入；被移走的外觀不再畫', () => {
    const { vfx, main, threats, danger } = setup();
    vfx.lend(null);
    expect(threats.parent).toBe(vfx.scene);
    danger.removeFromParent();
    vfx.lend(main, 1920, 1080);
    expect(danger.parent).toBeNull();
  });
});

describe('配方驗證', () => {
  it('全部配方合格，id 不重複，而且登記在對照表', () => {
    expect(VFX_RECIPES.flatMap((r) => validateRecipe(r))).toEqual([]);
    expect(new Set(VFX_RECIPES.map((r) => r.id)).size).toBe(VFX_RECIPES.length);
    const known = new Set(fxBindings().map((b) => b.id));
    expect(VFX_RECIPES.filter((r) => !known.has(r.id)).map((r) => r.id)).toEqual([]);
  });

  const ring = (o: Partial<RingLayer>): RingLayer => ({ ring: 'glyph', frame: true, r: 1, life: 0.3, ...o });
  const burst = (...layers: VfxRecipe['phases']['burst'] extends infer P ? (P extends { layers: infer L } ? (L extends readonly (infer X)[] ? X[] : never) : never) : never): VfxRecipe['phases'] => ({ burst: { layers } });

  it.each<[string, Partial<VfxRecipe>, string]>([
    ['沒有邊框', { phases: burst({ ground: 'fill', r: 1, life: 1 }) }, '邊框'],
    ['邊框比判定大', { phases: burst(ring({ r: 1.2 })) }, '等於判定範圍'],
    ['己方用敵方的尖齒', { phases: burst(ring({ ring: 'teeth' })) }, '尖齒'],
    ['己方用 P0', { priority: 'P0' }, 'P0 只給敵方'],
    ['敵方判定不是 P0', { owner: 'enemy', element: 'threat', phases: burst(ring({ ring: 'teeth' })) }, '必須是 P0'],
    ['太亮', { priority: 'P3', phases: burst(ring({ glow: 50 })) }, 'glow'],
    ['數量太多', { phases: burst(ring({}), { shard: 'stone', count: 500, sizeM: [0.1, 0.2], reach: [0, 1], life: 1 }) }, '數量'],
    ['一層兩種', { phases: burst({ ...ring({}), ground: 'fill' } as never) }, '只能有一種'],
    ['hold 沒有收尾', { duration: 'hold' }, 'end'],
    ['id 格式', { id: 'boom' }, 'id'],
    ['沒有爆發', { phases: {} }, 'burst'],
  ])('擋下：%s', (_n, o, message) => {
    const issues = validateRecipe(recipe(o));
    expect(issues.some((m) => m.includes(message)), issues.join('\n')).toBe(true);
  });

  it('示範配方的外框與判定範圍相差 ≤ 0.1 m', () => {
    for (const r of DEMO_RECIPES) for (const radius of [2, 4.5, 8]) expect(Math.abs(frameRadius(r, radius)! - radius), r.id).toBeLessThanOrEqual(0.1);
  });

  it('面板攤平的欄位直接改到圖層', () => {
    const l = { shard: 'ice' as const, count: 4, sizeM: [0.1, 0.4] as [number, number], reach: [0, 1] as [number, number], life: 1 };
    let changed = 0;
    const { values, schema } = flattenLayer(l, () => changed++);
    expect(Object.keys(schema)).toEqual(['count', 'sizeM0', 'sizeM1', 'reach0', 'reach1', 'life']);
    values.sizeM1 = 0.7;
    values.count = 9;
    expect([l.sizeM, l.count, changed]).toEqual([[0.1, 0.7], 9, 2]);
  });
});

describe('時間軸', () => {
  const phased = recipe({
    warn: 0.5,
    duration: 1,
    phases: {
      omen: { layers: [{ ring: 'glyph', frame: true, r: 1, life: 'hold' }] },
      burst: { layers: [{ shard: 'stone', count: 5, sizeM: [0.1, 0.2], reach: [0, 1], life: 0.3 }] },
      linger: { at: 0.4, layers: [{ ground: 'scorch', r: 0.5, life: 0.5 }] },
      end: { layers: [{ ring: 'line', r: 1, life: 0.2 }] },
    },
  });

  it('預兆 → 爆發 → 殘留 → 結束，之後槽位全部釋放', () => {
    const vfx = system([phased]);
    const h = vfx.play('test.one', { pos: at(), radius: 4 });
    run(vfx, 0.3);
    expect(vfx.usage()).toMatchObject({ ring: 1, shard: 0, ground: 0 });
    run(vfx, 0.3);
    expect(vfx.usage()).toMatchObject({ shard: 5, ground: 0 });
    run(vfx, 0.5);
    expect(vfx.usage()).toMatchObject({ shard: 0, ground: 1 });
    run(vfx, 0.5);
    expect(vfx.usage()).toMatchObject({ ring: 1 });
    run(vfx, 0.5);
    expect(h.alive).toBe(false);
    expect(total(vfx)).toBe(0);
    expect(vfx.active).toBe(false);
  });

  it('呼叫端可以覆寫預兆的秒數；預兆中 stop 就不會爆發', () => {
    const vfx = system([phased]);
    const h = vfx.play('test.one', { pos: at(), radius: 4, warn: 2 });
    run(vfx, 1);
    expect(vfx.usage().shard).toBe(0);
    h.stop();
    run(vfx, 3);
    expect(vfx.usage().shard).toBe(0);
    expect(h.alive).toBe(false);
  });

  it('不受更新率影響：30 與 144 fps 生成相同的實例', () => {
    const shot = (fps: number): number[] => {
      const vfx = system([phased]);
      vfx.play('test.one', { pos: at(), radius: 4, seed: 3 });
      for (let i = 0; i < fps; i++) vfx.advance(1 / fps);
      return [...vfx.pools.shard.back.attrs.array('aRef').slice(0, 20), ...vfx.pools.shard.back.attrs.array('aA').slice(0, 20)];
    };
    expect(shot(30)).toEqual(shot(144));
  });

  it('hold 持續到 stop；stop(true) 立刻消失', () => {
    const vfx = system(DEMO_RECIPES);
    const h = vfx.play('demo.mist', { pos: at(), radius: 6 });
    run(vfx, 8);
    expect(h.alive).toBe(true);
    h.stop(true);
    expect(h.alive).toBe(false);
    run(vfx, STEP);
    expect(total(vfx)).toBe(0);
    // 舊的句柄不影響之後使用同一個位置的特效。
    const next = vfx.play('demo.mist', { pos: at(), radius: 6 });
    h.stop(true);
    h.move(at(9));
    expect(next.alive).toBe(true);
  });

  it('gameplay 半徑沒有傳入時直接報錯', () => {
    const vfx = system();
    expect(() => vfx.play('test.one', { pos: at() })).toThrow('radius');
    expect(() => vfx.play('nope.x', { pos: at() })).toThrow('nope.x');
  });
});

describe('時間緩流與回收', () => {
  it('敵方與環境跟世界的時間，己方不變', () => {
    const enemy = recipe({ id: 'test.enemy', owner: 'enemy', element: 'threat', priority: 'P0', phases: { burst: { layers: [{ ring: 'teeth', frame: true, r: 1, life: 0.3 }] } } });
    let scale = 1;
    const vfx = system([recipe(), enemy], { getWorldScale: () => scale });
    const mine = vfx.play('test.one', { pos: at(), radius: 3 });
    const his = vfx.play('test.enemy', { pos: at(5), radius: 3 });
    scale = 0.25;
    run(vfx, 0.4);
    expect(vfx.records[mine.slot]!.age).toBeCloseTo(0.4, 5);
    expect(vfx.records[his.slot]!.age).toBeCloseTo(0.1, 5);
  });

  it('跟隨目標；目標消失時結束並回收', () => {
    const vfx = system(DEMO_RECIPES);
    const target = { position: { x: 1, y: 0, z: 2 }, alive: true };
    const h = vfx.play('demo.glyphRing', { target, radius: 2, offset: { x: 0, y: 1, z: 0 } });
    target.position.x = 5;
    run(vfx, 1);
    expect(vfx.records[h.slot]!.pos.toArray()).toEqual([5, 1, 2]);
    target.alive = false;
    run(vfx, 4);
    expect(h.alive).toBe(false);
    expect(total(vfx)).toBe(0);
  });

  it('播放中換關卡 20 次：每次都全部釋放，句柄與槽位不累積', () => {
    const vfx = system(DEMO_RECIPES);
    for (let n = 0; n < 20; n++) {
      const list = DEMO_RECIPES.map((r, i) => vfx.play(r.id, { pos: at(i * 20), radius: 5 }));
      run(vfx, 0.7);
      expect(total(vfx)).toBeGreaterThan(50);
      vfx.clear();
      expect(total(vfx)).toBe(0);
      expect(vfx.records.filter((h) => h.live).length).toBe(0);
      expect(list.some((h) => h.alive)).toBe(false);
      expect(vfx.layers().every((l) => !l.back.mesh.visible && !l.front.mesh.visible)).toBe(true);
    }
  });

  it('環狀配置：大量播放不超過容量，過期的槽位會重複使用', () => {
    const vfx = system();
    for (let n = 0; n < 300; n++) {
      vfx.play('test.one', { pos: at(n * 30), radius: 3 });
      run(vfx, 0.05);
    }
    expect(vfx.pools.shard.overwritten).toBe(0);
    expect(vfx.pools.shard.back.used).toBeLessThan(250);
    run(vfx, 2);
    expect(total(vfx)).toBe(0);
  });

  it('句柄用完時取代不重要的，P0 不會被取代', () => {
    const p0 = recipe({ id: 'test.p0', owner: 'enemy', element: 'threat', priority: 'P0', duration: 'hold', phases: { burst: { layers: [{ ring: 'teeth', frame: true, r: 1, life: 'hold' }] }, end: { layers: [] } } });
    const p2 = recipe({ id: 'test.p2', duration: 'hold', merge: false, phases: { burst: { layers: [{ ring: 'glyph', frame: true, r: 1, life: 'hold' }] }, end: { layers: [] } } });
    const vfx = system([p0, p2]);
    const mine = Array.from({ length: VFX_HANDLES }, (_, i) => vfx.play('test.p2', { pos: at(i * 20), radius: 2 }));
    const his = Array.from({ length: VFX_HANDLES }, (_, i) => vfx.play('test.p0', { pos: at(i * 20), radius: 2 }));
    expect(mine.some((h) => h.alive)).toBe(false);
    expect(his.every((h) => h.alive)).toBe(true);
    expect(vfx.play('test.p2', { pos: at(), radius: 2 }).alive).toBe(false);
    expect(his.every((h) => h.alive)).toBe(true);
  });
});

describe('預算與優先級', () => {
  const cuts = (budget: number, c = { vital: 1, p2Main: 1, p2Secondary: 1, p2Linger: 1, p3: 1 }): { level: number; cost: number } => planCuts(c, budget, { level: 0, cost: 0 });

  it('依序：P3 → P2 的次要圖層 → P2 的殘留 → 合併；夠了就停', () => {
    expect(cuts(4)).toEqual({ level: 0, cost: 4 });
    expect(cuts(3)).toEqual({ level: 1, cost: 3 });
    expect(cuts(2.5)).toEqual({ level: 2, cost: 2.5 });
    expect(cuts(2)).toEqual({ level: 3, cost: 1.75 });
    expect(cuts(0.5)).toMatchObject({ level: 4 });
  });

  it('P0、P1 永遠不減：再多也只刪別人的', () => {
    const d = new VfxDirector();
    for (let i = 0; i < 5; i++) {
      d.beginFrame();
      d.add('P0', 50, 10, true);
      d.add('P1', 50, 10, true);
      d.endFrame();
    }
    expect(d.level).toBe(4);
    for (const p of ['P0', 'P1'] as const) expect([d.allows(p), d.thin(p)]).toEqual([true, 1]);
    expect([d.allows('P2'), d.thin('P2'), d.allows('P3')]).toEqual([true, 0.5, false]);
    // 低於門檻後一次退一級。
    const levels: number[] = [];
    for (let i = 0; i < 4; i++) {
      d.beginFrame();
      d.endFrame();
      levels.push(d.level);
    }
    expect(levels).toEqual([3, 2, 1, 0]);
  });

  it('超支時：敵方預警完整留著，自己的殘留提早淡出', () => {
    const p0 = recipe({ id: 'test.p0', owner: 'enemy', element: 'threat', priority: 'P0', duration: 5, phases: { burst: { layers: [{ ring: 'teeth', frame: true, r: 1, life: 'hold' }] }, end: { layers: [] } } });
    const smoke = recipe({ id: 'test.smoke', merge: false, phases: { burst: { layers: [{ ring: 'glyph', frame: true, r: 1, life: 0.3 }] }, linger: { layers: [{ flipbook: 'smoke', count: 30, size: [1, 1], life: 5 }] } } });
    const vfx = system([p0, smoke]);
    const his = vfx.play('test.p0', { pos: at(0, 4), radius: 3 });
    const mine = Array.from({ length: 6 }, () => vfx.play('test.smoke', { pos: at(0, 4), radius: 4 }));
    run(vfx, 1.5);
    expect(vfx.director.stats.fadedEarly).toBeGreaterThan(0);
    expect(mine.some((h) => !h.alive || vfx.records[h.slot]!.fade < 0.9)).toBe(true);
    expect([his.alive, vfx.records[his.slot]!.fade]).toEqual([true, 1]);
  });

  it('合併：0.1 s 內、同一處的同一種爆炸合成一個，範圍包住兩個', () => {
    const vfx = system();
    const a = vfx.play('test.one', { pos: at(), radius: 4 });
    const b = vfx.play('test.one', { pos: at(1), radius: 4 });
    expect([b.slot, b.gen, vfx.director.stats.merged]).toEqual([a.slot, a.gen, 1]);
    expect(vfx.records[a.slot]!.radius).toBeCloseTo(4.5);
    expect(vfx.play('test.one', { pos: at(10), radius: 4 }).slot).not.toBe(a.slot);
    run(vfx, 0.15);
    expect(vfx.play('test.one', { pos: at(), radius: 4 }).slot).not.toBe(a.slot);
    expect(mergeCircle(at(), 5, at(1), 2, 0.35)).toMatchObject({ x: 0, radius: 5 });
    expect(mergeCircle(at(), 4, at(3), 4, 0.35)).toBeNull();
  });

  it('同一個目標最多兩種持續特效；比較重要的取代不重要的', () => {
    expect(pickSustained([{ id: 'a', priority: 'P2' }], { id: 'b', priority: 'P2' }, 2)).toBe(-1);
    const two = [{ id: 'a', priority: 'P2' as const }, { id: 'b', priority: 'P3' as const }];
    expect(pickSustained(two, { id: 'c', priority: 'P1' }, 2)).toBe(1);
    expect(pickSustained(two, { id: 'c', priority: 'P3' }, 2)).toBe(-2);
    const make = (id: string): VfxRecipe => recipe({ id, sustained: true, radius: 1, duration: 'hold', phases: { burst: { layers: [{ shell: 'sphere', r: 1, life: 'hold' }] }, end: { layers: [] } } });
    const vfx = system([make('s.a'), make('s.b'), make('s.c')]);
    const target = { position: at() };
    const [a, b, c] = ['s.a', 's.b', 's.c'].map((id) => vfx.play(id, { target }));
    expect([a!.alive, b!.alive, c!.alive, c!.suppressed]).toEqual([true, true, false, true]);
    expect(vfx.play('s.c', { target: { position: at(3) } }).alive).toBe(true);
  });
});

describe('畫質與無障礙', () => {
  it('particleScale 已經接上：四種畫質的粒子數都不同', () => {
    expect(PENDING_QUALITY_FIELDS).toEqual({});
    const count = QUALITY_LEVELS.map((q) => {
      const c = compileRecipe(DEMO_RECIPES[0]!, { quality: q, particleScale: QUALITY_PRESETS[q].particleScale, reduceFlash: false, reduceMotion: false });
      return Object.values(c.phases).flat().reduce((a, l) => a + (l.kind === 'shard' || l.kind === 'flipbook' ? l.count : 0), 0);
    });
    expect([...count].sort((a, b) => a - b)).toEqual(count);
    expect(new Set(count).size).toBe(QUALITY_LEVELS.length);
  });

  it('預算隨畫質改變', () => {
    const vfx = system();
    for (const q of QUALITY_LEVELS) {
      vfx.setContext({ quality: q });
      expect(vfx.director.budget).toBe(VFX_BUDGET[q]);
    }
  });

  it.each(DEMO_RECIPES.map((r) => [r.id, r] as const))('%s：減少閃光與減少動態仍有邊框與四個階段的內容', (_id, r) => {
    const base = { quality: 'high' as const, particleScale: 1, reduceFlash: false, reduceMotion: false };
    const kinds = (o: object): string[] => Object.values(compileRecipe(r, { ...base, ...o }).phases).flat().map((l) => l.kind);
    const flash = compileRecipe(r, { ...base, reduceFlash: true });
    expect(Object.values(flash.phases).flat().filter((l) => l.layer.flash)).toEqual([]);
    expect(kinds({ reduceMotion: true })).not.toContain('distort');
    for (const o of [{ reduceFlash: true }, { reduceMotion: true }, { reduceFlash: true, reduceMotion: true }]) {
      const c = compileRecipe(r, { ...base, ...o });
      expect(c.phases.omen.some((l) => 'frame' in l.layer && l.layer.frame)).toBe(true);
      expect(c.phases.burst.length).toBeGreaterThan(1);
      expect(c.phases.linger.length + c.phases.end.length).toBeGreaterThan(0);
    }
  });
});

describe('成本', () => {
  it('不消耗遊戲與全域的亂數', () => {
    const original = Math.random;
    let calls = 0;
    Math.random = () => (calls++, original());
    try {
      const vfx = system(DEMO_RECIPES);
      calls = 0; // three 建立物件時用來產生 uuid。
      for (const r of DEMO_RECIPES) vfx.play(r.id, { pos: at(), radius: 5 });
      run(vfx, 2);
      expect(calls).toBe(0);
    } finally {
      Math.random = original;
    }
  });

  it('沒有特效時每畫面什麼都不做', () => {
    const vfx = system(DEMO_RECIPES);
    vfx.play('demo.shatter', { pos: at(), radius: 5 });
    run(vfx, 8);
    expect(vfx.active).toBe(false);
    const version = vfx.records.map((h) => h.gen).join();
    run(vfx, 1);
    expect([vfx.stats.cpuMs, vfx.stats.live, vfx.records.map((h) => h.gen).join()]).toEqual([0, 0, version]);
  });

  it('壓力測試維持 20 個，停止後全部釋放', () => {
    const vfx = system(DEMO_RECIPES);
    const s = new VfxStress(vfx, 20);
    for (let i = 0; i < 600; i++) {
      s.step(STEP);
      vfx.advance(STEP);
    }
    expect(s.active).toBe(20);
    s.stop();
    vfx.clear();
    expect(total(vfx)).toBe(0);
  });

  it('圖層樣品都編譯得出來，播放後看得到實例', () => {
    const vfx = system(LAYER_SAMPLES.map((s) => s.recipe));
    for (const s of LAYER_SAMPLES) {
      vfx.play(s.recipe.id, { pos: at() });
      run(vfx, s.t);
      expect(total(vfx), s.name).toBeGreaterThan(0);
      vfx.clear();
    }
  });

  it('舊特效包成圖層池：數量、開關與清除', () => {
    const fx = new WeaponFx({ scene: new THREE.Scene() });
    const layers = legacyLayers(fx);
    expect(layers.map((l) => l.live())).toEqual([0, 0, 0, 0]);
    fx.spawnExplosion(at(), { x: 0, y: 1, z: 0 }, 3);
    fx.spawnTracer(at(), at(10));
    fx.advance(STEP);
    expect(layers.every((l) => l.live() > 0 && l.live() <= l.capacity)).toBe(true);
    layers[3]!.enabled = false;
    expect(layers.map((l) => l.enabled)).toEqual([true, true, true, false]);
    for (const l of layers) l.clear();
    expect(layers.map((l) => l.live())).toEqual([0, 0, 0, 0]);
  });
});

describe('序列圖', () => {
  it('貼圖總量在預算內：高 ≤ 24 MiB、極致 ≤ 64 MiB', () => {
    for (const q of QUALITY_LEVELS) expect(vfxTextureBytes(VFX_SHEET_SIZE[q]) / 1048576, q).toBeLessThanOrEqual(VFX_TEXTURE_BUDGET_MIB[q]);
  });

  it.each(SHEET_IDS.map((s) => [s] as const))('%s：可重現、有明暗、邊緣透明', (sheet) => {
    const job = { sheet, size: 256, from: 24, count: 1 };
    const a = generateSheet(job);
    expect(generateSheet(job)).toEqual(a);
    const px = 32;
    let edge = 0;
    let max = 0;
    const lit = new Set<number>();
    for (let y = 0; y < px; y++)
      for (let x = 0; x < px; x++) {
        const o = (y * px + x) * 4;
        const alpha = a[o + 3]!;
        max = Math.max(max, alpha);
        if (x === 0 || y === 0 || x === px - 1 || y === px - 1) edge = Math.max(edge, alpha);
        if (alpha > 80) lit.add(a[o]! >> 4);
      }
    expect(max).toBeGreaterThan(90);
    expect(edge).toBeLessThan(24);
    expect(lit.size).toBeGreaterThan(2);
  });
});
