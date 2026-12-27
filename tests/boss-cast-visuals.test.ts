// 鑄核巨像的外觀（M7-16）：玩法不變、外觀與受擊體一致、預警等於判定（澆道、鍛擊、震波、柱影安全區）、巨手與裝飾不搶預警、減少閃光、低畫質與預算。
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { HammerfallAttack, HeatBurstAttack, PourLanesAttack } from '@/boss/BossDef';
import { BossVisuals } from '@/boss/BossVisuals';
import { CAST_COLOSSUS } from '@/boss/castColossus';
import { BLAZE_MARGIN, FLOOR_STYLE, FORGE_STYLE } from '@/boss/visuals/LightConstruct';
import type { BossVisualSettings } from '@/boss/visuals/BossBody';
import { CAST_STAGE, type CastBody } from '@/boss/visuals/cast/CastBody';
import { blazeDepth, blazeShade, pylonCorners } from '@/boss/visuals/cast/forgeParts';
import { Physics, type Vec3Like } from '@/physics/Physics';
import { buildLevel } from '@/world/LevelBuilder';
import type { LevelData } from '@/world/LevelData';
import { BOSS_ARENA, bossArenaPrimitives } from '@/world/levels/BossArena';
import { ruinPiece } from '@/world/ruins/catalog';
import { bossTrace } from './helpers/bossTrace';
import { CX, CZ, bossVisualRig, list, painted, silhouette, stands, uniform } from './helpers/bossVisualRig';

const rig = (settings?: Partial<BossVisualSettings>, physics?: Physics) => bossVisualRig<CastBody>(CAST_COLOSSUS, settings, physics);
const attack = (id: string) => CAST_COLOSSUS.attacks.find((a) => a.id === id)!;
const pour = attack('pourLanes') as PourLanesAttack;
const hammer = attack('hammerfall') as HammerfallAttack;
const burst = attack('heatBurst') as HeatBurstAttack;
const [X0, Z0] = BOSS_ARENA.floorMin;
const [X1, Z1] = BOSS_ARENA.floorMax;

let physics: Physics;
beforeAll(async () => {
  await Physics.init();
  physics = new Physics();
});

describe('鑄核巨像：外觀不碰玩法', () => {
  it('有沒有外觀（含減少動態）跑同一場，每一步的玩法狀態相同', () => {
    const bare = bossTrace(CAST_COLOSSUS, 5, {}, 16);
    const set = { quality: 'high' as const, reduceMotion: false, reduceFlash: false };
    let vis: BossVisuals | null = null;
    let frames = 0;
    const dressed = bossTrace(CAST_COLOSSUS, 5, {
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
    ['第一階段（鎖鏈、爐柵、發射器）', 0, false],
    ['第二階段（鎖鏈已斷）', 1, false],
    ['第三階段（爐膛敞開、晶核打開）', 2, true],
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

describe('鑄核巨像：預警範圍和判定相差 ≤ 0.1 m', () => {
  it('澆道：兩個軸、每一拍，畫的道 = 判定的道；填滿的瞬間就是生效', () => {
    const r = rig();
    r.phase(0);
    const seen = new Set<string>();
    let hot = 0;
    for (let n = 0; n < 40 && seen.size < 2; n++) {
      r.sys.startAttack(pour);
      const f = r.sys.pour;
      seen.add(f.axis);
      const last: Record<number, number> = {};
      r.run(pour.warn + pour.interval * 4 + 1, () => {
        if (!f.busy) return;
        const m = r.body().light.forge!;
        expect(m.visible).toBe(true);
        expect(uniform(m, 'uParam').w).toBe(FORGE_STYLE.pour);
        const it = list(m, 'uItem');
        const u = uniform(m, 'uFloor');
        expect([it[0]!.x, it[0]!.y, it[0]!.z]).toEqual([pour.laneWidth, f.laneCount, f.axis === 'x' ? 0 : 1]);
        // 和著色器同一個算法：點在第幾道、那一組道目前的狀態。
        for (let i = 0; i < 40; i++) {
          const [x, z] = [X0 + 0.1 + ((i * 7.31) % (X1 - X0 - 0.2)), Z0 + 0.1 + ((i * 11.7) % (Z1 - Z0 - 0.2))];
          const c = it[0]!.z < 0.5 ? x - u.x : z - u.y;
          const k = Math.min(it[0]!.y - 1, Math.max(0, Math.floor(c / it[0]!.x)));
          expect(k).toBe(f.laneAt(x, z));
        }
        for (const p of [0, 1]) {
          const v = f.view(p);
          const [mode, k] = p === 0 ? [it[1]!.x, it[1]!.y] : [it[1]!.z, it[1]!.w];
          expect(mode).toBe({ off: 0, warn: 1, hot: 2 }[v.mode]);
          expect(k).toBeCloseTo(v.progress, 6);
          if (mode === 2 && last[p] !== undefined && last[p]! >= 0) {
            // 變成熔流的前一格已經漲滿。
            expect(last[p]!).toBeGreaterThan(0.97);
            hot++;
          }
          last[p] = mode === 1 ? k : -1;
        }
      });
    }
    expect([...seen].sort()).toEqual(['x', 'z']);
    expect(hot).toBeGreaterThanOrEqual(8);
    r.vis.dispose();
  });

  it('鍛擊：圓與環的位置、半徑 = 判定；圈內沒有任何一點畫成危險；低牆的高度 = 要跳過的高度', () => {
    const r = rig();
    r.phase(0);
    r.sys.startAttack(hammer);
    const h = r.sys.hammer;
    let [core, ring, wall] = [0, 0, 0];
    r.run(hammer.warn + hammer.setInterval * 3, () => {
      if (h.stage !== 'active') return;
      const L = r.body().light;
      const on = list(L.spots, 'uItemB').findIndex((v) => v.y > 0);
      if (h.progress('core') >= 0) {
        if (h.setTime < 0.1) return;
        const s = list(L.spots, 'uItem')[on]!;
        expect([s.x, s.z, s.w]).toEqual([h.pos.x, h.pos.z, hammer.radius]);
        expect(list(L.spots, 'uItemB')[on]!.x).toBeCloseTo(h.progress('core'), 6);
        core++;
      } else if (h.progress('ring') >= 0) {
        expect(on).toBe(-1);
        const u = uniform(L.floor, 'uParam');
        expect([u.x, u.w]).toEqual([0, FLOOR_STYLE.quake]);
        if (ring++ % 25 === 0) for (let x = X0 + 0.05; x < X1; x += 0.43) for (let z = Z0 + 0.05; z < Z1; z += 0.47) {
          const d = Math.hypot(x - h.pos.x, z - h.pos.z);
          if (Math.min(Math.abs(d - hammer.radius), Math.abs(d - hammer.ringRadius)) < 0.01) continue;
          expect(painted(L.floor, x, z)).toBe(d > hammer.radius && d < hammer.ringRadius);
        }
        const w = uniform(L.waves!, 'uParam');
        expect(w.x).toBe(hammer.ringHeight);
        expect(list(L.waves!, 'uItem')[0]!.x).toBe(hammer.radius);
      } else if (L.waves!.visible) {
        wall++;
        expect(list(L.waves!, 'uItem')[0]!.x).toBeLessThanOrEqual(hammer.ringRadius);
      }
    });
    expect(core).toBeGreaterThan(100);
    expect(ring).toBeGreaterThan(100);
    expect(wall).toBeGreaterThan(10);
    r.vis.dispose();
  });

  it('爆燃：四根柱子各取 200 點，畫面的陰影和 covered() 不一致 ≤ 2%，而且畫成安全的地方一定有掩體', () => {
    const ph = new Physics();
    const build = buildLevel({ version: 1, id: 'cast-arena', name: 'x', primitives: bossArenaPrimitives({ wallBottom: -10, pitFloor: true }), spawnPoints: [{ id: 'a', pos: BOSS_ARENA.spawn.pos, yaw: 0 }], checkpoints: [], killVolumes: [], zones: [], labels: [], grappleAnchors: [], wallRunSurfaces: [] } as unknown as LevelData, { physics: ph, skipLabels: true });
    ph.step(1 / 120);
    const r = rig();
    r.phase(1);
    r.sys.startAttack(burst);
    r.run(0.5);
    const f = r.sys.burst;
    const corners = pylonCorners(BOSS_ARENA.center);
    const shade = [0, 1, 2, 3].map(() => new THREE.Vector4());
    const ray = (o: Readonly<Vec3Like>, d: Readonly<Vec3Like>, l: number): number | null => ph.raycast(o, d, l)?.distance ?? null;
    let seed = 9;
    const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let [n, off, wrong, safe] = [0, 0, 0, 0];
    // 機體飄移範圍內的幾個位置（半徑 0–5 m、高 6–7 m）。
    for (const [dx, y, dz] of [[f.origin.x - CX, f.origin.y, f.origin.z - CZ], [5, 6, 0], [-3, 7, 4], [0, 6.5, -5]] as const) {
      f.origin.x = CX + dx;
      f.origin.y = y;
      f.origin.z = CZ + dz;
      blazeShade(corners, f.origin.x, f.origin.z, shade);
      for (const [px, pz] of BOSS_ARENA.pylons) for (let i = 0; i < 200; i++) {
        // 柱子附近 11 m 內的地板。
        const [x, z] = [px + (rnd() * 2 - 1) * 11, pz + (rnd() * 2 - 1) * 11];
        if (x < X0 + 0.35 || x > X1 - 0.35 || z < Z0 + 0.35 || z > Z1 - 0.35) continue;
        // 柱子裡面站不進去。
        const [u, v] = [Math.abs((x - px) * Math.SQRT1_2 + (z - pz) * Math.SQRT1_2), Math.abs((x - px) * Math.SQRT1_2 - (z - pz) * Math.SQRT1_2)];
        const along = (px - CX) * (pz - CZ) > 0 ? v : u;
        const across = (px - CX) * (pz - CZ) > 0 ? u : v;
        if (along < BOSS_ARENA.pylonSize[0] / 2 + 0.35 && across < BOSS_ARENA.pylonSize[2] / 2 + 0.35) continue;
        const real = f.covered({ feet: { x, y: 0, z }, height: 1.8 }, ray);
        const drawn = blazeDepth(shade, f.origin.x, f.origin.z, x, z, BLAZE_MARGIN) > 0;
        n++;
        if (real) safe++;
        if (real !== drawn) off++;
        if (drawn && !real) wrong++;
      }
    }
    expect(n).toBeGreaterThan(1500);
    expect(safe).toBeGreaterThan(300);
    expect(wrong).toBe(0);
    expect(off / n).toBeLessThanOrEqual(0.02);
    // 畫面用的就是這一組輪廓點與內縮。
    r.run(1 / 60);
    const m = r.body().light.forge!;
    const it = list(m, 'uItem');
    blazeShade(corners, f.origin.x, f.origin.z, shade);
    shade.forEach((s, i) => expect(Math.max(...it[i]!.toArray().map((v, k) => Math.abs(v - s.getComponent(k))))).toBeLessThan(0.02));
    expect(uniform(m, 'uParam').z).toBe(BLAZE_MARGIN);
    expect(uniform(m, 'uParam').w).toBe(FORGE_STYLE.blaze);
    build.dispose();
    r.vis.dispose();
  });
});

describe('鑄核巨像：看得清楚', () => {
  it('神軀不在玩家與場內任何目標之間', () => {
    const at = stands();
    const d = new THREE.Vector3();
    const n: Vec3Like = { x: 0, y: 0, z: 0 };
    let [rays, sky] = [0, 0];
    for (const [phase, id] of [[0, 'pourLanes'], [0, 'hammerfall'], [1, 'heatBurst'], [1, 'guards'], [2, 'slagVolley'], [2, 'hammerfall']] as const) {
      const r = rig();
      r.phase(phase);
      r.sys.startAttack(attack(id));
      for (let k = 0; k < 4; k++) {
        r.run(0.7);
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

  it('巨手：平常淡、暗熔金、收在機體兩側；只停在有預警的圓上方，那時才轉紅；砸下後讓開', () => {
    const r = rig();
    r.phase(0);
    const b = r.body();
    r.run(3);
    for (const i of [0, 1]) {
      expect(b.handAlpha[i]!).toBeLessThanOrEqual(CAST_STAGE.handAlpha + 0.01);
      expect(b.handHot[i]!).toBeLessThan(0.01);
      const d = b.hands[i]!.at.distanceTo(r.sys.boss.position as THREE.Vector3);
      expect(d).toBeGreaterThan(4);
      expect(d).toBeLessThan(9);
    }
    // 其他攻擊：手只是裝飾，不轉紅。
    for (const id of ['pourLanes', 'heatBurst', 'slagVolley']) {
      if (id === 'heatBurst') r.phase(0);
      r.sys.startAttack(attack(id));
      let hot = 0;
      r.run(3, () => void (hot = Math.max(hot, ...b.handHot)));
      expect(hot, id).toBeLessThan(0.02);
      r.run(9);
    }
    r.sys.startAttack(hammer);
    const h = r.sys.hammer;
    const used = new Set<number>();
    let [over, clear] = [0, 0];
    r.run(hammer.warn + hammer.setInterval * hammer.sets - 0.05, () => {
      for (const i of [0, 1]) {
        const hand = b.hands[i]!;
        const near = Math.hypot(hand.at.x - h.pos.x, hand.at.z - h.pos.z);
        if (b.handHot[i]! > 0.3) expect(h.stage).toBe('active');
        if (h.stage !== 'active') continue;
        const k = h.progress('core');
        if (k > 0.6 && h.set % 2 === i) {
          expect(near).toBeLessThan(1.5);
          used.add(i);
          over++;
        }
        // 震波的後半：手不留在圓上方。
        if (h.progress('ring') > 0.8 && b.handAlpha[i]! > 0.1) {
          expect(near < hammer.radius && hand.at.y < h.pos.y + 6).toBe(false);
          clear++;
        }
      }
    });
    expect([...used].sort()).toEqual([0, 1]);
    expect(over).toBeGreaterThan(40);
    expect(clear).toBeGreaterThan(10);
    r.vis.dispose();
  });

  it('柵後的眼（訊號紅）平常幾乎不亮；只有從爐心打出來的爆燃與熔珠才全亮', () => {
    const r = rig();
    r.phase(1);
    const spy: number[] = [];
    let watch = '';
    const b = r.body() as unknown as { stateFrame: (glow: number, wind: number) => void };
    const real = b.stateFrame.bind(b);
    b.stateFrame = (g, w) => {
      if (watch === (r.body().rig.attack ?? '')) spy.push(w);
      real(g, w);
    };
    r.run(12);
    expect(spy.length).toBeGreaterThan(50);
    expect(Math.max(...spy)).toBeLessThan(0.1);
    for (const [id, lo, hi] of [['pourLanes', 0.2, 0.35], ['heatBurst', 0.9, 1], ['slagVolley', 0.9, 1]] as const) {
      spy.length = 0;
      r.sys['clearAttacks']();
      watch = attack(id).kind;
      r.sys.startAttack(attack(id));
      r.run(attack(id).warn * 0.97);
      expect(Math.max(...spy), id).toBeGreaterThan(lo);
      expect(Math.max(...spy), id).toBeLessThanOrEqual(hi);
      r.run(12);
    }
    r.vis.dispose();
  });
});

describe('鑄核巨像：演出與預算', () => {
  it('四根鎖鏈依序斷、落定一次；二階段鎖鏈崩斷、三階段爐柵熔掉；死亡後掉在地上、神軀留著', () => {
    const r = rig();
    r.sys.start();
    r.run(CAST_COLOSSUS.intro.duration + 0.1);
    const count = (id: string): number => r.played.filter((x) => x === id).length;
    expect(count('boss.cast.link')).toBe(4);
    expect(count('boss.cast.land')).toBe(1);
    const parts = (): number[] => {
      const b = r.body() as unknown as { chains: number; grate: number };
      return [b.chains, b.grate];
    };
    const seen: number[][] = [];
    for (let i = 0; i < 3; i++) {
      r.run(0.5);
      seen.push(parts());
      if (i === 2) break;
      r.sys.boss.forcePhaseClear();
      r.run(CAST_COLOSSUS.transition.duration + 0.1);
    }
    expect(seen).toEqual([[1, 1], [0, 1], [0, 0]]);
    expect([count('boss.cast.chains'), count('boss.cast.breach')]).toEqual([1, 1]);
    r.sys.boss.setState('dying');
    const m = new THREE.Matrix4();
    r.run(2.75);
    r.body().tower.mesh.getMatrixAt(0, m);
    expect(m.elements[13]!).toBeLessThan(BOSS_ARENA.floorY + 3);
    r.run(CAST_COLOSSUS.death.duration - 2);
    expect(count('boss.cast.fall')).toBe(1);
    expect(r.body().tower.mesh.visible).toBe(false);
    expect(r.body().titan.root.visible).toBe(true);
    r.vis.dispose();
  });

  it('低畫質：戰鬥中神軀是靜態的剪影', () => {
    const moved = (quality: 'low' | 'high'): boolean => {
      const r = rig({ quality });
      r.phase(0);
      r.sys.startAttack(hammer);
      r.run(0.2);
      const a = r.body().titan.bone('handR').elements.join();
      r.run(1);
      const b = r.body().titan.bone('handR').elements.join();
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
    for (const a of CAST_COLOSSUS.attacks) {
      r.sys.startAttack(a);
      r.run(5, () => {
        let n = 0;
        b.light.root.traverseVisible((o) => {
          if (!(o as THREE.Mesh).isMesh) return;
          n++;
          src.add(((o as THREE.Mesh).material as THREE.ShaderMaterial).fragmentShader);
          // 每個 uniform 都是有限的數（少傳一個參數就會整片變黑）。
          for (const k of ['uParam', 'uFloor']) for (const x of uniform(o as THREE.Mesh, k).toArray()) expect(Number.isFinite(x), `${o.name} ${k}`).toBe(true);
        });
        peak = Math.max(peak, n);
      });
    }
    expect(peak).toBeGreaterThan(2);
    expect(peak).toBeLessThanOrEqual(12);
    expect(src.size).toBe(1);
    r.vis.dispose();
  });

  it('鐵砧柱的面凸出 ≤ 0.03 m（要能跑牆）；鑄鐵地面的導槽在每條澆道的正中央', () => {
    const [w, h, d] = BOSS_ARENA.pylonSize;
    for (const detail of [0, 1, 2] as const) {
      const p = ruinPiece({ kind: 'arenaPylon', seed: 3, params: { width: w, height: h, depth: d, style: 'anvil' } }, { detail, density: 1 }, 'forgeWorks');
      let [out, points] = [0, 0];
      for (const part of p.parts) for (let i = 0; i < part.position.length; i += 3) {
        const [x, y, z] = [part.position[i]!, part.position[i + 1]!, part.position[i + 2]!];
        if (Math.abs(x) > w / 2 - 0.4 || y < 0.85 || y > h - 1.2) continue;
        points++;
        out = Math.max(out, Math.abs(z) - d / 2);
      }
      expect(points).toBeGreaterThan(50);
      expect(out).toBeLessThanOrEqual(0.031);
    }
    // 地板 48 m = 8 條整數的道，中心對稱，兩個方向、任何轉向都對得上。
    expect((X1 - X0) % pour.laneWidth).toBe(0);
    expect((Z1 - Z0) % pour.laneWidth).toBe(0);
  });
});
