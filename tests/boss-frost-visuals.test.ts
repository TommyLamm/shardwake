// 霜脈的外觀（M7-16）：玩法不變、外觀與受擊體一致、預警等於判定（霜環、永凍、落冰）、安全區保持乾燥、晶核看得到、減少閃光、低畫質與預算。
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { ruinPiece } from '@/world/ruins/catalog';
import { BossVisuals } from '@/boss/BossVisuals';
import { FROST_VEIN } from '@/boss/frostVein';
import { CORE_GUARD, FLOOR_STYLE } from '@/boss/visuals/LightConstruct';
import type { BossVisualSettings } from '@/boss/visuals/BossBody';
import { FROST_NEEDLES, FROST_STAGE, type FrostBody } from '@/boss/visuals/frost/FrostBody';
import { Physics, type Vec3Like } from '@/physics/Physics';
import { BOSS_ARENA } from '@/world/levels/BossArena';
import { bossTrace } from './helpers/bossTrace';
import { CX, CZ, bossVisualRig, list, painted, silhouette, stands, uniform } from './helpers/bossVisualRig';

const rig = (settings?: Partial<BossVisualSettings>, physics?: Physics) => bossVisualRig<FrostBody>(FROST_VEIN, settings, physics);
const attack = (id: string) => FROST_VEIN.attacks.find((a) => a.id === id)!;

let physics: Physics;
beforeAll(async () => {
  await Physics.init();
  physics = new Physics();
});

describe('霜脈：外觀不碰玩法', () => {
  it('有沒有外觀（含減少動態）跑同一場，每一步的玩法狀態相同', () => {
    const bare = bossTrace(FROST_VEIN, 11, {}, 16);
    const set = { quality: 'high' as const, reduceMotion: false, reduceFlash: false };
    let vis: BossVisuals | null = null;
    let frames = 0;
    const dressed = bossTrace(FROST_VEIN, 11, {
      setup: (sys) => {
        vis = new BossVisuals(sys, { glowScale: 1 }, { settings: () => set, viewer: () => ({ x: CX, y: 2, z: CZ }) });
        vis.warmup({ x: CX, y: 2, z: CZ });
        vis.endWarmup();
      },
      frame: (_sys, time, dt) => {
        if (++frames === 900) set.reduceMotion = true;
        vis!.render(0.5, time, dt);
        vis!.backdrop({ x: CX, y: 2, z: CZ }, { x: 0.8, y: 0.6, z: 0 }, 300, { x: 0, y: 0, z: 0 });
      },
    }, 16);
    expect(frames).toBeGreaterThan(3000);
    expect(dressed).toEqual(bare);
    vis!.dispose();
  }, 60_000);

  it.each([
    ['第一階段（發射器、閉眼）', 0, false],
    ['第三階段（晶核打開、睜眼）', 2, true],
  ] as const)('%s：輪廓與受擊體相差 ≤ 0.1 m', (_n, phase, open) => {
    const r = rig({}, physics);
    r.phase(phase);
    if (open) for (let i = 0; i < 200 && r.sys.boss.core !== 'open'; i++) r.run(0.1);
    r.run(0.5);
    const { n, extra, missing, worst } = silhouette(r.sys, r.body(), () => true);
    expect(missing, [...worst].join(' ')).toBe(0);
    expect(extra / n).toBeLessThan(0.005);
    r.vis.dispose();
  });
});

describe('霜脈：預警範圍和判定相差 ≤ 0.1 m', () => {
  it('霜環：畫的半徑、高度、厚度就是判定值；預警時牆立在起始半徑', () => {
    const r = rig();
    r.phase(0);
    r.sys.startAttack(attack('frostRing'));
    let [warned, waves] = [0, 0];
    for (let k = 0; k < 90; k++) {
      r.run(0.1);
      const f = r.sys.rings;
      if (f.stage === 'idle') break;
      const m = r.body().light.waves!;
      expect(m.visible).toBe(true);
      const u = uniform(m, 'uParam');
      expect([u.x, u.y]).toEqual([f.height, f.thickness]);
      const it = list(m, 'uItem');
      if (f.stage === 'warn') {
        warned++;
        expect(it[0]!.x).toBe(f.innerRadius);
        expect(it[0]!.z).toBe(1);
        continue;
      }
      f.rings.forEach((w, i) => {
        const on = !w.done && w.radius >= 0;
        expect(it[i]!.z).toBe(on ? 1 : 0);
        if (!on) return;
        waves++;
        expect(Math.abs(it[i]!.x - w.radius)).toBeLessThanOrEqual(0.1);
      });
    }
    expect(warned).toBeGreaterThan(5);
    expect(waves).toBeGreaterThan(20);
    r.vis.dispose();
  });

  it('永凍：每種圖樣逐點比對，結冰的範圍 = 判定；安全區沒有任何一點結冰', () => {
    const r = rig();
    r.phase(1);
    const arcs = r.sys.arcs;
    const a = attack('permafrost') as { patterns: unknown[]; warn: number } & ReturnType<typeof attack>;
    const seen = new Set<unknown>();
    let safe = 0;
    for (let n = 0; n < 60 && seen.size < a.patterns.length; n++) {
      r.sys.startAttack(a);
      r.run(0.3);
      const floor = r.body().light.floor;
      expect(uniform(floor, 'uParam').w).toBe(FLOOR_STYLE.ice);
      if (!seen.has(arcs.pattern)) {
        seen.add(arcs.pattern);
        for (let x = CX - 25; x <= CX + 25; x += 0.37) for (let z = CZ - 25; z <= CZ + 25; z += 0.41) {
          const real = arcs.contains(x, z);
          if (!real) safe++;
          if (painted(floor, x, z) === real) continue;
          const near = [[0.1, 0], [-0.1, 0], [0, 0.1], [0, -0.1]].some(([p, q]) => arcs.contains(x + p!, z + q!) !== real);
          expect(near, `${x},${z}`).toBe(true);
        }
      }
      r.run(9);
    }
    expect(seen.size).toBe(a.patterns.length);
    expect(safe).toBeGreaterThan(5000);
    r.vis.dispose();
  }, 60_000);

  it('落冰：影子與紅齒圓的位置、半徑 = 判定；冰晶越接近落地越低，落地時尖端在地面', () => {
    const r = rig();
    r.phase(1);
    const a = attack('icefall') as { radius: number } & ReturnType<typeof attack>;
    r.sys.startAttack(a);
    const m = new THREE.Matrix4();
    const heights = new Map<unknown, number>();
    let [checked, last] = [0, Infinity];
    r.run(8, () => {
      const f = r.sys.icefall;
      const falling = f.drops.filter((d) => !d.landed);
      const spots = r.body().light.spots;
      const b = list(spots, 'uItemB');
      const on = list(spots, 'uItem').filter((_v, i) => b[i]!.y > 0);
      // 剛出現（還很淡）的不算。
      for (const d of falling.filter((x) => x.left < 0.9)) {
        const s = on.find((v) => Math.hypot(v.x - d.pos.x, v.z - d.pos.z) < 0.01);
        expect(s).toBeDefined();
        expect(s!.w).toBe(a.radius);
        checked++;
      }
      const ice = r.body().icicles;
      expect(ice.count).toBe(falling.length);
      falling.forEach((d, i) => {
        ice.getMatrixAt(i, m);
        const y = m.elements[13]! - d.pos.y;
        expect(Math.hypot(m.elements[12]! - d.pos.x, m.elements[14]! - d.pos.z)).toBeLessThan(1e-3);
        expect(y).toBeLessThanOrEqual((heights.get(d) ?? Infinity) + 1e-3);
        heights.set(d, y);
        if (d.left < 1 / 60) last = Math.min(last, y);
      });
    });
    expect(checked).toBeGreaterThan(60);
    expect(last).toBeLessThan(1.45 + FROST_STAGE.fallFrom * 0.05);
    expect(r.played.filter((x) => x === 'boss.frost.icicle').length).toBe(heights.size);
    r.vis.dispose();
  });
});

describe('霜脈：看得清楚', () => {
  it('神軀不在玩家與場內任何目標之間', () => {
    const at = stands();
    const d = new THREE.Vector3();
    const n: Vec3Like = { x: 0, y: 0, z: 0 };
    let [rays, sky] = [0, 0];
    for (const [phase, id] of [[0, 'frostRing'], [1, 'permafrost'], [1, 'icefall'], [1, 'guards'], [2, 'shardVolley']] as const) {
      const r = rig();
      r.phase(phase);
      r.sys.startAttack(attack(id));
      for (let k = 0; k < 3; k++) {
        r.run(0.8);
        const all = [...at.map((p) => p.clone().setY(p.y - 0.8)), ...BOSS_ARENA.pylons.map(([x, z]) => new THREE.Vector3(x, BOSS_ARENA.pylonSize[1] + 1, z)), new THREE.Vector3().copy(r.sys.boss.position as THREE.Vector3)];
        for (const o of at) {
          for (const t of all) {
            const l = d.subVectors(t, o).length();
            if (l < 0.5) continue;
            rays++;
            expect(r.vis.backdrop(o, d.divideScalar(l), l, n), id).toBeNull();
          }
          if (r.vis.backdrop(o, d.set(1, 0.5, 0).normalize(), 400, n) !== null) sky++;
        }
      }
      r.vis.dispose();
    }
    expect(rays).toBeGreaterThan(50_000);
    expect(sky).toBeGreaterThan(50);
  }, 60_000);

  it('準星對著晶核時冰針讓開（和光環同一個 CORE_GUARD），冠往外倒', () => {
    const r = rig();
    r.phase(2);
    const rest = r.body().poses[0].tilt;
    let open = 0;
    r.run(30, () => {
      const L = r.body().light;
      for (const m of L.needles) {
        const core = uniform(m, 'uCore');
        const c = r.sys.boss.coreCenter({ x: 0, y: 0, z: 0 });
        expect(Math.hypot(core.x - c.x, core.y - c.y, core.z - c.z)).toBeLessThan(0.35);
      }
      if (r.sys.boss.core === 'open') open = Math.max(open, r.body().poses[0].tilt);
    });
    expect(open).toBeGreaterThan(rest + 1);
    expect(CORE_GUARD.cap).toBeLessThanOrEqual(0.2);
    r.vis.dispose();
  });

  it('平常是淡冰藍；只有散射整排轉紅，其他攻擊的冰針只是變亮', () => {
    const r = rig();
    r.phase(0);
    const [crown, row] = r.body().poses;
    // 兩次攻擊之間會完全退回冰藍。
    let [hot, calm] = [Infinity, Infinity];
    r.run(16, () => {
      hot = Math.min(hot, crown.hot + row.hot);
      calm = Math.min(calm, row.alpha);
    });
    expect(hot).toBeLessThan(0.02);
    for (const id of ['frostRing', 'permafrost', 'icefall']) {
      r.sys.startAttack(attack(id));
      let [peak, seen] = [0, 0];
      r.run(attack(id).warn * 0.9, () => {
        peak = Math.max(peak, row.hot, crown.hot);
        seen = Math.max(seen, row.alpha);
      });
      expect(peak, id).toBeLessThanOrEqual(0.2);
      expect(seen, id).toBeGreaterThan(calm * 1.8);
      r.run(9);
    }
    r.sys.startAttack(attack('shardVolley'));
    r.run(attack('shardVolley').warn * 0.9);
    expect(row.hot).toBeGreaterThan(0.6);
    expect(FROST_STAGE.rageHot).toBeLessThanOrEqual(0.12);
    r.vis.dispose();
  });
});

describe('霜脈：演出與預算', () => {
  it('落定、碎冠、終結的特效各一次；前兩階段閉眼、第三階段睜眼；冠一階段比一階段短少', () => {
    const r = rig();
    r.sys.start();
    r.run(FROST_VEIN.intro.duration + 0.1);
    expect(r.played.filter((x) => x === 'boss.frost.creep').length).toBe(5);
    expect(r.played.filter((x) => x === 'boss.frost.land').length).toBe(1);
    const eye = (): number => (r.body() as unknown as { lids: number }).lids;
    const lit: number[] = [];
    for (let i = 0; i < 3; i++) {
      r.run(1);
      lit.push(r.body().poses[0].lit);
      expect(eye()).toBe(i < 2 ? 0 : 1);
      if (i === 2) break;
      r.sys.boss.forcePhaseClear();
      r.run(FROST_VEIN.transition.duration + 0.1);
    }
    expect(lit).toEqual([20, 15, 10]);
    expect(r.played.filter((x) => x === 'boss.frost.shatter').length).toBe(2);
    r.sys.boss.setState('dying');
    r.run(FROST_VEIN.death.duration + 1);
    expect(r.played.filter((x) => x === 'boss.frost.fall').length).toBe(1);
    expect(eye()).toBe(0);
    expect(r.body().tower.mesh.visible).toBe(false);
    expect(r.body().titan.root.visible).toBe(true);
    r.vis.dispose();
  });

  it('減少閃光：霜環預警的最後不變亮', () => {
    const swing = (reduceFlash: boolean): number => {
      const r = rig({ reduceFlash });
      r.phase(0);
      const a = attack('frostRing');
      r.sys.startAttack(a);
      r.run(0.3);
      const v: number[] = [];
      r.run(a.warn - 0.35, () => v.push(uniform(r.body().light.waves!, 'uParam').w));
      r.vis.dispose();
      return Math.max(...v) - Math.min(...v);
    };
    expect(swing(false)).toBeGreaterThan(0.1);
    expect(swing(true)).toBeLessThan(1e-6);
  });

  it('低畫質：戰鬥中神軀是靜態的剪影', () => {
    const moved = (quality: 'low' | 'high'): boolean => {
      const r = rig({ quality });
      r.phase(0);
      r.sys.startAttack(attack('frostRing'));
      r.run(0.2);
      const a = r.body().titan.bone('handL').elements.join();
      r.run(1);
      const b = r.body().titan.bone('handL').elements.join();
      r.vis.dispose();
      return a !== b;
    };
    expect(moved('low')).toBe(false);
    expect(moved('high')).toBe(true);
  });

  it('預算：神軀 1 個、光構 ≤ 12 個 draw call，全部同一支著色器', () => {
    const r = rig();
    r.phase(1);
    const b = r.body();
    let meshes = 0;
    b.titan.root.traverse((o) => void ((o as THREE.Mesh).isMesh && meshes++));
    expect(meshes).toBe(1);
    expect(b.titan.triangles).toBeLessThanOrEqual(120_000);
    let peak = 0;
    const src = new Set<string>();
    for (const id of ['frostRing', 'permafrost', 'icefall', 'shardVolley', 'guards']) {
      r.sys.startAttack(attack(id));
      r.run(5, () => {
        let n = 0;
        b.light.root.traverseVisible((o) => {
          if (!(o as THREE.Mesh).isMesh) return;
          n++;
          src.add(((o as THREE.Mesh).material as THREE.ShaderMaterial).fragmentShader);
        });
        peak = Math.max(peak, n);
      });
    }
    expect(peak).toBeGreaterThan(2);
    expect(peak).toBeLessThanOrEqual(12);
    expect(src.size).toBe(1);
    expect(FROST_NEEDLES.map((x) => x.count)).toEqual([20, 18]);
    r.vis.dispose();
  });

  it('石棺柱的棺面凸出 ≤ 0.03 m（要能跑牆）；邊框之內沒有別的東西', () => {
    const [w, h, d] = BOSS_ARENA.pylonSize;
    for (const detail of [0, 1, 2] as const) {
      const p = ruinPiece({ kind: 'arenaPylon', seed: 3, params: { width: w, height: h, depth: d, style: 'casket' } }, { detail, density: 1 }, 'coolantCore');
      let out = 0;
      let points = 0;
      for (const part of p.parts) for (let i = 0; i < part.position.length; i += 3) {
        const [x, y, z] = [part.position[i]!, part.position[i + 1]!, part.position[i + 2]!];
        if (Math.abs(x) > w / 2 - 0.4 || y < 0.85 || y > h - 1.2) continue;
        points++;
        out = Math.max(out, Math.abs(z) - d / 2);
      }
      expect(points).toBeGreaterThan(50);
      expect(out).toBeLessThanOrEqual(0.031);
    }
  });
});
