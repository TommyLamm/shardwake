import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BossVisuals } from '@/boss/BossVisuals';
import { SPROUT_MIND } from '@/boss/sproutMind';
import type { SproutBody } from '@/boss/visuals/sprout/SproutBody';
import { createDamageInfo } from '@/combat/Damage';
import { Physics } from '@/physics/Physics';
import { bossTrace } from './helpers/bossTrace';
import { CX, CZ, bossVisualRig, silhouette } from './helpers/bossVisualRig';

const rig = (physics?: Physics) => bossVisualRig<SproutBody>(SPROUT_MIND, {}, physics);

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
      expect(petals.count).toBe(64);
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
