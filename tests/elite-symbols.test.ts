// M7-20 精英象徵物：幾何朝外、從正面看不擋住弱點、三角形數有上限；反射護盾以外的詞綴都有掛在身上的東西。
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ALL_ENEMY_DEFS } from '@/ai/enemies/roster';
import { affixAllowed, ELITE_AFFIX_IDS, ELITE_BEHAVIOR, eliteEligible } from '@/elites/EliteAffixes';
import { eliteGeometries, symbolParts, type EliteShape } from '@/elites/eliteShapes';
import { fallbackSlots } from '@/elites/EliteVisuals';
import { Ordnance } from '@/ai/Ordnance';
import type { Damageable } from '@/combat/Damage';
import { HostileBolts } from '@/combat/HostileBolts';
import { EnemyThreats } from '@/fx/threat/adapters/enemies';
import { inShape, type ShapeDraw } from '@/fx/threat/ThreatShapes';
import { ThreatSystem } from '@/fx/threat/ThreatSystem';
import { checkThreatCoverage, COVERAGE_LIMIT, samples } from './helpers/threatCoverage';

const geometries = eliteGeometries();
const SHAPES = Object.keys(geometries) as EliteShape[];

/** 有號體積：封閉的網格朝外時為正。 */
function volume(g: THREE.BufferGeometry): number {
  const p = g.getAttribute('position');
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let v = 0;
  for (let i = 0; i < p.count; i += 3) v += a.fromBufferAttribute(p, i).dot(b.fromBufferAttribute(p, i + 1).cross(c.fromBufferAttribute(p, i + 2))) / 6;
  return v;
}

describe('精英象徵物', () => {
  it('每一件都有輪廓與發光、面朝外、三角形數在上限內', () => {
    for (const k of SHAPES) {
      const g = geometries[k];
      expect(g.glow, k).not.toBeNull();
      let n = 0;
      for (const part of [g.lit, g.glow]) {
        if (!part) continue;
        n += part.getAttribute('position').count / 3;
        expect(volume(part), k).toBeGreaterThan(0);
        for (const v of part.getAttribute('position').array) expect(Number.isFinite(v)).toBe(true);
      }
      expect(n, k).toBeLessThanOrEqual(1500);
    }
  });

  it('從正面 ±35°、玩家站著與跳起來的眼睛高度看（飛行的從下方與齊高看），弱點不會被擋住', () => {
    const ray = new THREE.Raycaster();
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const blocked: string[] = [];
    for (const def of ALL_ENEMY_DEFS) {
      if (!eliteEligible(def)) continue;
      for (const id of ELITE_AFFIX_IDS) {
        if (!affixAllowed(id, def)) continue;
        const group = new THREE.Group();
        for (const part of symbolParts(def, id, def.visual.slots ?? fallbackSlots(def))) {
          if (part.shape === 'shardL' || part.shape === 'shardR') continue; // 狂暴後才出現，位置在完整面具旁邊
          for (const g of [geometries[part.shape].lit, geometries[part.shape].glow]) {
            if (!g) continue;
            const m = new THREE.Mesh(g, mat);
            m.position.set(...part.at);
            m.scale.set(...part.scale);
            group.add(m);
          }
        }
        group.updateMatrixWorld(true);
        for (const h of def.hitboxes) {
          if (h.zone !== 'crit') continue;
          const to = new THREE.Vector3(...h.offset);
          // 弱點在背後的（守陵者的核心）從背後看。
          const back = h.offset[2] > 0.5 ? Math.PI : 0;
          for (const deg of [-35, -15, 0, 15, 35]) for (const eye of def.locomotion === 'flying' ? [-1.4, 0.1] : [1.62, 2.8]) {
            const a = back + (deg * Math.PI) / 180;
            const from = new THREE.Vector3(to.x + Math.sin(a) * 12, eye, to.z - Math.cos(a) * 12);
            ray.set(from, to.clone().sub(from).normalize());
            ray.far = from.distanceTo(to);
            const n = ray.intersectObject(group, true).length;
            if (n) blocked.push(`${def.id}／${id}／${h.id}／${deg}°／${eye}`);
          }
        }
      }
    }
    expect(blocked).toEqual([]);
  });
});

describe('死亡爆炸的預警（ordnance → ThreatSystem）', () => {
  it('畫出來的圓 = 爆炸判定（2,000 點）', () => {
    const player = { feet: { x: 0, y: 0, z: 9 }, center: { x: 0, y: 0.9, z: 9 }, radius: 0.35, velocity: { x: 0, y: 0, z: 0 }, target: { alive: true, applyDamage: () => ({ dealt: 1, killed: false }) } as unknown as Damageable };
    const ordnance = new Ordnance({ getPlayer: () => player });
    const c = ELITE_BEHAVIOR.volatile;
    ordnance.launch({ source: 'e', weaponId: 'sentinel:volatile', from: { x: 0, y: 1, z: 0 }, to: { x: 0, y: 0, z: 0 }, flightTime: 0.12, fuse: c.fuse, damage: c.damage, radius: c.radius, edgeMult: c.edgeMult, color: 0xffffff, size: 0.18, trail: 0.5 });
    for (let i = 0; i < 40; i++) ordnance.step(1 / 120);
    const tg = new ThreatSystem();
    tg.begin(0, player);
    new EnemyThreats().draw(tg, { enemies: [], bolts: new HostileBolts({ getPlayerCapsule: () => null } as unknown as ConstructorParameters<typeof HostileBolts>[0]), ordnance, physics: null, player }, 1);
    let shape: ShapeDraw | null = null;
    tg.each((t) => {
      if (t.main && t.draw.role === 'threat') shape = { ...t.draw };
    });
    tg.end();
    expect(shape).not.toBeNull();
    const s = shape! as ShapeDraw;
    expect(s.glyph).toBe('leave');
    expect(tg.sightings[0]?.id).toBe('leave');
    let shell: unknown = null;
    ordnance.pool.forEachActive((q) => (shell ??= q));
    const o = ordnance as unknown as { detonate(q: unknown): void; stats: { hitPlayer: number } };
    const r = checkThreatCoverage('volatile', samples(0, 0, s.a * 1.3, s.a * 1.3), (x, z) => {
      Object.assign(player.feet, { x, z });
      Object.assign(player.center, { x, z });
      const n = o.stats.hitPlayer;
      o.detonate(shell);
      return o.stats.hitPlayer > n;
    }, (x, z) => inShape(s, x, z));
    expect(r.hits).toBeGreaterThan(50);
    expect(r.missing).toBe(0);
    expect(r.extra / r.points).toBeLessThanOrEqual(COVERAGE_LIMIT);
  });
});
