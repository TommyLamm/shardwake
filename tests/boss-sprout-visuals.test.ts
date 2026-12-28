// 萌芽主機的外觀（M7-16）：玩法不變、外觀與受擊體一致、預警等於判定（根列、花區、花粉、果實）、花瓣一層層枯落、神軀不擋視線、減少閃光、低畫質與預算。
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BossVisuals } from '@/boss/BossVisuals';
import { EnemyManager, type EnemyManagerOptions } from '@/ai/EnemyManager';
import type { BloomFieldAttack, RootLanesAttack, SummonAttack, VolleyAttack } from '@/boss/BossDef';
import { SPROUT_MIND } from '@/boss/sproutMind';
import type { BossVisualSettings } from '@/boss/visuals/BossBody';
import { FLOWER_SAFE, FORGE_STYLE, MAX_BEAM, MAX_FLOWER } from '@/boss/visuals/LightConstruct';
import { SPROUT_STAGE, type SproutBody } from '@/boss/visuals/sprout/SproutBody';
import { HUSKS, PETALS, ROOT_COUNT, ROOT_TIP } from '@/boss/visuals/sprout/SproutVisuals';
import { createDamageInfo } from '@/combat/Damage';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { BOLT_CORE, BOLT_STYLE } from '@/fx/PlasmaBolts';
import { Physics, type Vec3Like } from '@/physics/Physics';
import { BOSS_ARENA } from '@/world/levels/BossArena';
import { ruinPiece } from '@/world/ruins/catalog';
import { bossTrace } from './helpers/bossTrace';
import { CX, CZ, bossVisualRig, list, silhouette, stands, uniform } from './helpers/bossVisualRig';

const rig = (physics?: Physics, settings?: Partial<BossVisualSettings>) => bossVisualRig<SproutBody>(SPROUT_MIND, settings, physics);
const attack = (id: string) => SPROUT_MIND.attacks.find((a) => a.id === id)!;
const lanes = attack('rootLanes') as RootLanesAttack;
const field = attack('bloomField') as BloomFieldAttack;
const pollen = attack('pollen') as VolleyAttack;
const swarm = attack('swarm') as SummonAttack;
const [X0, Z0] = BOSS_ARENA.floorMin;
const [X1, Z1] = BOSS_ARENA.floorMax;

describe('育者與萌芽主機', () => {
  let physics: Physics;
  beforeAll(async () => {
    await Physics.init();
    physics = new Physics();
  });
  afterAll(() => physics.dispose());

  it.each([0, 1, 2])('階段索引 %i 的種莢、發射器和花心符合受擊體', (phase) => {
    const r = rig(physics);
    try {
      r.phase(phase);
      if (phase === 2) for (let i = 0; i < 200 && r.sys.boss.core !== 'open'; i++) r.run(0.1);
      r.run(0.5);
      const { missing, extra, worst, n } = silhouette(r.sys, r.body(), () => true);
      expect(missing, [...worst].join(' ')).toBe(0);
      expect(extra / n, [...worst].join(' ')).toBeLessThan(0.005);
    } finally {
      r.vis.dispose();
    }
  });

  it('預熱、神軀與葉脈動畫不改變攻擊序列或結算', () => {
    const base = bossTrace(SPROUT_MIND, 11, {}, 16);
    let vis: BossVisuals | undefined;
    const result = bossTrace(SPROUT_MIND, 11, {
      setup(sys) {
        vis = new BossVisuals(sys, { glowScale: 1 }, { viewer: () => ({ x: CX, y: 2, z: CZ }) });
        vis.warmup({ x: CX, y: 2, z: CZ });
        vis.endWarmup();
      },
      frame: (_sys, time, dt) => vis!.render(0.5, time, dt),
    }, 16);
    expect(result).toEqual(base);
    vis!.dispose();
  }, 60000);

  it('無傷害的白花只在花謝演出期間出現，離場後歸零', () => {
    const r = rig();
    try {
      r.phase(2);
      const petals = r.vis.root.getObjectByName('boss:petals') as THREE.InstancedMesh;
      expect(petals.visible).toBe(false);
      const hit = createDamageInfo();
      hit.amount = 1e9;
      expect(r.sys.boss.applyDamage(hit).killed).toBe(true);
      r.run(2);
      expect(r.sys.boss.state).toBe('dying');
      expect(petals.count).toBe(PETALS);
      expect(r.sys.sprout.bloom.busy).toBe(false);
      r.run(2);
      expect(petals.visible).toBe(false);
      expect(petals.count).toBe(0);
    } finally {
      r.vis.dispose();
    }
  });

  it('四種預警與攻擊期間所有變換和 uniform 有限', () => {
    for (const a of SPROUT_MIND.attacks) {
      const r = rig();
      r.phase(0);
      r.sys.startAttack(a);
      for (const t of [0.2, a.warn, 0.6]) {
        r.run(t);
        r.vis.root.updateMatrixWorld(true);
        r.vis.root.traverseVisible(o => {
          expect(o.matrixWorld.elements.every(Number.isFinite), o.name).toBe(true);
          if (o instanceof THREE.InstancedMesh) {
            expect(o.instanceMatrix.array.every(Number.isFinite), o.name).toBe(true);
          }
          if (o instanceof THREE.Mesh && o.material instanceof THREE.ShaderMaterial) {
            for (const [id, u] of Object.entries(o.material.uniforms)) {
              const list = Array.isArray(u.value) ? u.value : [u.value];
              for (const v of list) {
                if (typeof v === 'number') expect(Number.isFinite(v), id).toBe(true);
                else if (v?.isVector4 || v?.isVector3 || v?.isMatrix4) expect(v.toArray().every(Number.isFinite), id).toBe(true);
              }
            }
          }
        });
      }
      r.vis.dispose();
    }
  });
});

describe('萌芽主機：預警範圍和判定相差 ≤ 0.1 m', () => {
  it('根列：兩個軸、每一拍，畫的列 = 判定的列；裂到邊的瞬間就是竄出；根刺全部在自己那一組列裡', () => {
    const r = rig();
    r.phase(0);
    const f = r.sys.sprout.roots;
    const thorns = r.vis.root.getObjectByName('boss:roots') as THREE.InstancedMesh;
    const m4 = new THREE.Matrix4();
    const seen = new Set<number>();
    let [hot, tips, spikes] = [0, 0, 0];
    for (let n = 0; n < 40 && seen.size < 2; n++) {
      r.sys.startAttack(lanes);
      seen.add(f.axis);
      const last: Record<number, number> = {};
      r.run(lanes.warn + lanes.interval * 4 + 1, () => {
        if (!f.busy) return;
        const m = r.body().light.forge!;
        expect(m.visible).toBe(true);
        expect(uniform(m, 'uParam').w).toBe(FORGE_STYLE.root);
        const it = list(m, 'uItem');
        const u = uniform(m, 'uFloor');
        expect(u.toArray()).toEqual([X0, Z0, X1, Z1]);
        expect([it[0]!.x, it[0]!.y, it[0]!.z]).toEqual([lanes.laneWidth, f.laneCount, f.axis]);
        // 和著色器同一個算法：點在第幾列。
        for (let i = 0; i < 40; i++) {
          const [x, z] = [X0 + 0.1 + ((i * 7.31) % (X1 - X0 - 0.2)), Z0 + 0.1 + ((i * 11.7) % (Z1 - Z0 - 0.2))];
          const c = it[0]!.z < 0.5 ? x - u.x : z - u.y;
          expect(Math.min(it[0]!.y - 1, Math.max(0, Math.floor(c / it[0]!.x)))).toBe(f.laneAt(x, z));
        }
        for (const p of [0, 1]) {
          const [mode, k] = p === 0 ? [it[1]!.x, it[1]!.y] : [it[1]!.z, it[1]!.w];
          expect(mode).toBe(f.upParity === p ? 2 : f.warnParity === p ? 1 : 0);
          if (mode === 1) expect(k).toBeCloseTo(f.warnProgress, 6);
          if (mode === 2 && last[p] !== undefined && last[p]! >= 0) {
            expect(last[p]!).toBeGreaterThan(0.97);
            hot++;
          }
          last[p] = mode === 1 ? k : -1;
        }
        // 根刺：竄出的只在 upParity 的列；預警的列只露出不到半公尺的尖端，而且後半段才有。
        for (let i = 0; i < thorns.count; i++) {
          thorns.getMatrixAt(i, m4);
          const e = m4.elements;
          const h = Math.hypot(e[4]!, e[5]!, e[6]!);
          if (h < 1e-6) continue;
          const lane = f.laneAt(e[12]!, e[14]!);
          expect(lane).toBeGreaterThanOrEqual(0);
          if (f.upParity >= 0 && lane % 2 === f.upParity) spikes++;
          else {
            expect(lane % 2).toBe(f.warnParity);
            expect(f.warnProgress).toBeGreaterThan(ROOT_TIP.from);
            expect(h).toBeLessThanOrEqual(ROOT_TIP.height + 1e-6);
            tips++;
          }
        }
      });
    }
    expect([...seen].sort()).toEqual([0, 1]);
    expect(hot).toBeGreaterThanOrEqual(8);
    expect(tips).toBeGreaterThan(1000);
    expect(spikes).toBeGreaterThan(1000);
    r.vis.dispose();
  });

  it('花區：每朵花的位置、半徑、長大的比例 = 判定；長滿的瞬間就是綻放；象牙白虛線不畫進隔壁的花', () => {
    const r = rig();
    r.phase(1);
    r.sys.startAttack(field);
    const f = r.sys.sprout.bloom;
    const petals = r.vis.root.getObjectByName('boss:petals') as THREE.InstancedMesh;
    const m4 = new THREE.Matrix4();
    const last = new Map<object, number>();
    let [frames, burst] = [0, 0];
    r.run(field.warn + field.interval * field.waves + 1, () => {
      const m = r.body().light.flowers!;
      expect(m.visible).toBe(f.blooms.length > 0);
      if (f.blooms.length === 0) return;
      frames++;
      expect(f.blooms.length).toBeLessThanOrEqual(MAX_FLOWER);
      expect(petals.count).toBe(f.blooms.length);
      expect(uniform(m, 'uParam').x).toBe(field.radius);
      const at = [...list(m, 'uItem').slice(0, MAX_BEAM), ...list(m, 'uItemB')];
      for (let i = 0; i < MAX_FLOWER; i++) {
        const b = f.blooms[i];
        const v = at[i]!;
        if (!b) {
          expect(v.z).toBeLessThan(0);
          continue;
        }
        expect([v.x, v.y]).toEqual([b.pos.x, b.pos.z]);
        expect(v.z).toBeCloseTo(b.burst ? 1 : 1 - b.left / field.grow, 6);
        expect(v.w >= 0).toBe(b.burst);
        if (b.burst && last.get(b)! >= 0) {
          expect(last.get(b)!).toBeGreaterThan(0.97);
          burst++;
        }
        last.set(b, b.burst ? -1 : v.z);
        // 立體的花瓣不超出判定的圓。
        petals.getMatrixAt(i, m4);
        expect(Math.hypot(m4.elements[0]!, m4.elements[2]!)).toBeLessThanOrEqual(field.radius + 0.001);
      }
    });
    expect(frames).toBeGreaterThan(200);
    expect(burst).toBeGreaterThan(20);
    expect((FLOWER_SAFE + 0.16) * 2).toBeLessThan(field.gap);
    r.vis.dispose();
  });

  it('狂暴時兩批花同時在場也畫得下', () => {
    const n = field.count + SPROUT_MIND.enrage.extraMissiles;
    expect(n * Math.ceil((field.grow + 0.35) / field.interval)).toBeLessThanOrEqual(MAX_FLOWER);
    expect(n * 2).toBeLessThanOrEqual(PETALS);
  });

  it('花粉：圓的花粉球，最寬處 = 判定的直徑，殘影比尖刺短', () => {
    const seen: number[][] = [];
    const m = new EnemyManager({ bus: new EventBus<GameEvents>(), nav: null, getPlayer: () => null, visuals: { bolts: { add: (...a: unknown[]) => void seen.push([a[2] as number, a[3] as number, a[8] as number]) } } } as unknown as EnemyManagerOptions);
    m.registerDart('a', pollen.radius, true);
    m.registerDart('b', pollen.radius);
    for (const weaponId of ['a', 'b']) (m as unknown as { addBolt: (b: unknown) => void }).addBolt({ weaponId });
    expect(seen.map((v) => v[2])).toEqual([BOLT_STYLE.pollen, BOLT_STYLE.dart]);
    for (const v of seen) expect(v[0]! * BOLT_CORE).toBeCloseTo(pollen.radius, 9);
    expect(seen[0]![1]!).toBeLessThan(seen[1]![1]! * 0.5);
  });

  it('召喚：每個召喚點一扇門、一顆果實；前段閉著，熟了才裂開', () => {
    const r = rig();
    r.phase(0);
    r.sys.startAttack(swarm);
    const husks = r.body().flora.husks;
    const m4 = new THREE.Matrix4();
    /** 果瓣尖端離果實中線多遠。 */
    const spread = (): number => {
      husks.getMatrixAt(0, m4);
      const p = r.sys.summon!.points[0]!;
      const v = new THREE.Vector3(0, 1, 0).applyMatrix4(m4);
      return Math.hypot(v.x - p.x, v.z - p.z);
    };
    r.run(swarm.warn * 0.38);
    expect(r.played.filter((x) => x === 'boss.sprout.pod').length).toBe(r.sys.summon!.points.length);
    expect(husks.count).toBe(6 * r.sys.summon!.points.length);
    expect(spread()).toBeLessThan(0.15);
    r.run(swarm.warn * 0.56);
    expect(spread()).toBeGreaterThan(1.5);
    r.run(0.5);
    expect(husks.count).toBe(0);
    r.vis.dispose();
  });
});

describe('萌芽主機：演出', () => {
  it('花瓣一層層枯落：每進一個階段少一層，第三階段快死時掉最後一層；飄落的苞片會清空', () => {
    const r = rig();
    const shed = (): number => (r.body() as unknown as { shed: number }).shed;
    r.phase(0);
    expect(shed()).toBe(0);
    let peak = 0;
    for (const want of [15, 255]) {
      r.sys.boss.forcePhaseClear();
      r.run(SPROUT_MIND.transition.duration + 0.2, () => void (peak = Math.max(peak, r.body().flora.husks.count)));
      expect(shed()).toBe(want);
    }
    expect(peak).toBeGreaterThanOrEqual(8);
    expect(r.played.filter((x) => x === 'boss.sprout.shed').length).toBe(2);
    r.run(2);
    expect(r.body().flora.husks.count).toBe(0);
    const hit = createDamageInfo();
    hit.amount = 500;
    for (let i = 0; i < 400 && r.sys.boss.fraction >= 0.25; i++) r.sys.boss.applyDamage(hit);
    r.run(0.1);
    expect(r.sys.boss.state).toBe('fight');
    expect(shed()).toBe(4095);
    r.vis.dispose();
  });

  it('登場：先一片嫩葉，0.5 秒後整座場地同時長滿；花苞由地面升起，3 秒時和受擊體會合', () => {
    const r = rig();
    r.sys.start();
    r.run(0.4);
    const petals = r.vis.root.getObjectByName('boss:petals') as THREE.InstancedMesh;
    expect(petals.count).toBe(1);
    r.run(0.6);
    expect(petals.count).toBe(PETALS);
    const m4 = new THREE.Matrix4();
    const y = (): number => {
      r.body().tower.mesh.getMatrixAt(0, m4);
      return m4.elements[13]!;
    };
    expect(y()).toBeLessThan(BOSS_ARENA.floorY + 1);
    r.run(2.1);
    expect(Math.abs(y() - r.sys.boss.position.y)).toBeLessThan(0.3);
    expect(r.played.filter((x) => x === 'boss.sprout.rise').length).toBe(1);
    r.vis.dispose();
  });

  it('死亡：種子飄走、花瓣掉光、育者的手離開牆頂；果瓣的上限放得下', () => {
    expect(SPROUT_STAGE.seeds + 12).toBeLessThanOrEqual(HUSKS);
    const r = rig();
    r.phase(2);
    r.run(2);
    const hand = (): THREE.Vector3 => new THREE.Vector3().setFromMatrixPosition(r.body().titan.bone('handL'));
    const from = hand();
    r.sys.boss.setState('dying');
    r.run(2.4);
    expect(r.body().flora.husks.count).toBeGreaterThan(30);
    expect((r.body() as unknown as { shed: number }).shed).toBe(4095);
    expect(r.played.filter((x) => x === 'boss.sprout.seeds').length).toBe(1);
    r.run(SPROUT_MIND.death.duration);
    expect(hand().distanceTo(from)).toBeGreaterThan(3);
    r.vis.dispose();
  });
});

describe('萌芽主機：看得清楚與預算', () => {
  it('神軀不在玩家與場內任何目標之間', () => {
    const at = stands();
    const d = new THREE.Vector3();
    const n: Vec3Like = { x: 0, y: 0, z: 0 };
    let [rays, sky] = [0, 0];
    for (const [phase, id] of [[0, 'rootLanes'], [0, 'swarm'], [1, 'bloomField'], [2, 'pollen']] as const) {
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
          if (r.vis.backdrop(o, d.set(1, 0.6, 0).normalize(), 400, n) !== null) sky++;
        }
      }
      r.vis.dispose();
    }
    expect(rays).toBeGreaterThan(30_000);
    expect(sky).toBeGreaterThan(30);
  }, 60_000);

  it('四面牆頂都有指尖，而且都高過牆', () => {
    const r = rig();
    r.phase(0);
    r.vis.root.updateMatrixWorld(true);
    const mesh = r.body().titan.root.children.find((o) => (o as THREE.Mesh).isMesh) as THREE.Mesh;
    const p = mesh.geometry.getAttribute('position');
    // 牆內側（半邊 30 m 以內）、頭以前的頂點 = 伸進牆頂的手指；沿 x 的兩面與沿 z 的兩面各要有。
    const side = { l: 0, r: 0, front: 0, back: 0 };
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      if (Math.abs(x) > 29.5 || Math.abs(z) > 29.5) continue;
      expect(y).toBeGreaterThan(16);
      if (x > 20 && Math.abs(z) < 20) side.l++;
      if (x < -20 && Math.abs(z) < 20) side.r++;
      if (z > 25) side.front++;
      if (z < -25 && Math.abs(x) > 12) side.back++;
    }
    for (const [k, v] of Object.entries(side)) expect(v, k).toBeGreaterThan(20);
    r.vis.dispose();
  });

  it('減少閃光：根列與花區的亮度一格一格之間不跳，也不超過平常的上限', () => {
    for (const a of [lanes, field]) {
      const measure = (reduceFlash: boolean): number => {
        const r = rig(undefined, { reduceFlash });
        r.phase(1);
        r.sys.startAttack(a);
        let peak = 0;
        r.run(a.warn + a.interval * 2, () => {
          const m = a === lanes ? r.body().light.forge! : r.body().light.flowers!;
          if (!m.visible) return;
          const u = uniform(m, 'uParam');
          peak = Math.max(peak, a === lanes ? Math.max(u.x, u.y) : u.y);
        });
        r.vis.dispose();
        return peak;
      };
      const [calm, full] = [measure(true), measure(false)];
      expect(calm).toBeGreaterThan(0.3);
      expect(calm).toBeLessThanOrEqual(full);
      expect(full).toBeLessThanOrEqual(SPROUT_STAGE.floorBright);
    }
  });

  it('低畫質：戰鬥中神軀是靜態的剪影，根刺較少', () => {
    const moved = (quality: 'low' | 'high'): boolean => {
      const r = rig(undefined, { quality });
      r.phase(0);
      r.sys.startAttack(lanes);
      r.run(0.2);
      const a = r.body().titan.bone('handR').elements.join();
      r.run(1);
      const b = r.body().titan.bone('handR').elements.join();
      r.vis.dispose();
      return a !== b;
    };
    expect(moved('low')).toBe(false);
    expect(moved('high')).toBe(true);
    expect(ROOT_COUNT.low).toBeLessThan(ROOT_COUNT.high);
  });

  it('預算：神軀 1 個、光構 ≤ 12 個 draw call，全部同一支著色器；花、根、果瓣各 1 個', () => {
    const r = rig();
    r.phase(1);
    const b = r.body();
    let meshes = 0;
    b.titan.root.traverse((o) => void ((o as THREE.Mesh).isMesh && meshes++));
    expect(meshes).toBe(1);
    expect(b.titan.triangles).toBeLessThanOrEqual(120_000);
    let peak = 0;
    const src = new Set<string>();
    for (const a of SPROUT_MIND.attacks) {
      r.sys.startAttack(a);
      r.run(5, () => {
        let n = 0;
        b.light.root.traverseVisible((o) => {
          if (!(o as THREE.Mesh).isMesh) return;
          n++;
          src.add(((o as THREE.Mesh).material as THREE.ShaderMaterial).fragmentShader);
          for (const k of ['uParam', 'uFloor']) for (const x of uniform(o as THREE.Mesh, k).toArray()) expect(Number.isFinite(x), `${o.name} ${k}`).toBe(true);
        });
        peak = Math.max(peak, n);
        for (const v of b.flora.husks.instanceColor!.array) if (!Number.isFinite(v)) throw new Error('husk color');
      });
    }
    expect(peak).toBeGreaterThan(2);
    expect(peak).toBeLessThanOrEqual(12);
    expect(src.size).toBe(1);
    expect(b.flora.root.children.length).toBe(3);
    r.vis.dispose();
  });

  it('樹樁柱的面凸出 ≤ 0.03 m（要能跑牆）；穿破星圖的根 ≤ 4 cm，不出地板', () => {
    const [w, h, d] = BOSS_ARENA.pylonSize;
    for (const detail of [0, 1, 2] as const) {
      const p = ruinPiece({ kind: 'arenaPylon', seed: 3, params: { width: w, height: h, depth: d, style: 'stump' } }, { detail, density: 1 }, 'domeGarden');
      let [out, points] = [0, 0];
      for (const part of p.parts) for (let i = 0; i < part.position.length; i += 3) {
        const [x, y, z] = [part.position[i]!, part.position[i + 1]!, part.position[i + 2]!];
        if (Math.abs(x) > w / 2 - 0.4 || y < 0.85 || y > h - 0.6) continue;
        points++;
        out = Math.max(out, Math.abs(z) - d / 2);
      }
      expect(points).toBeGreaterThan(50);
      expect(out).toBeLessThanOrEqual(0.031);
      const floor = ruinPiece({ kind: 'arenaFloor', seed: 3 }, { detail, density: 1 }, 'domeGarden');
      let [top, reach] = [0, 0];
      for (const part of floor.parts) for (let i = 0; i < part.position.length; i += 3) {
        top = Math.max(top, part.position[i + 1]!);
        reach = Math.max(reach, Math.abs(part.position[i]!), Math.abs(part.position[i + 2]!));
      }
      expect(top).toBeLessThanOrEqual(0.0405);
      expect(reach).toBeLessThanOrEqual((X1 - X0) / 2 + 0.01);
    }
  });
});
