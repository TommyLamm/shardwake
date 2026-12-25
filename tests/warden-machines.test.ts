// 監序機群的造型（M7-14）：外觀和受擊範圍一致、三級細節的三角形與 draw call、共用材質，以及狀態外觀不影響玩法。
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AI_CONFIG } from '@/ai/AiConfig';
import { EnemyManager } from '@/ai/EnemyManager';
import type { Enemy } from '@/ai/Enemy';
import { ENEMY_DETAIL, ENEMY_VISUAL_STYLE, EnemyVisuals } from '@/ai/EnemyVisuals';
import { ALL_ENEMY_DEFS } from '@/ai/enemies/roster';
import { NavWorld } from '@/ai/nav/NavMesh';
import { FlyGraph } from '@/ai/nav/FlyGraph';
import { boneOf, buildWarden } from '@/ai/warden/WardenMesh';
import { WardenRows, applyWardenShader } from '@/ai/warden/WardenShader';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { createDamageInfo } from '@/combat/Damage';
import { VFX_RECIPES } from '@/fx/recipes';
import { Physics, type Vec3Like } from '@/physics/Physics';
import { LevelManager } from '@/world/Level';
import { AI_TEST_AREA, TrainingGround, createTrainingGroundData } from '@/world/levels/TrainingGround';
import { wardenCoverage } from './helpers/wardenCoverage';

const v = (x: number, y: number, z: number): Vec3Like => ({ x, y, z });

describe('外觀和受擊範圍一致', () => {
  // 打得到的地方要看得到機體，看得到的機體要打得到（布與細飾件除外）。中、遠級一樣不能讓受擊範圍露出來。
  for (const def of ALL_ENEMY_DEFS) {
    it(`${def.name}（${def.id}）：各級細節都覆蓋受擊範圍 95% 以上；近看沒有超出 0.15 m 的立體部件`, () => {
      for (const level of [0, 1, 2, 3] as const) {
        const c = wardenCoverage(def, level);
        expect(c.covered, `第 ${level} 級 ${JSON.stringify(c.perHitbox)}`).toBeGreaterThanOrEqual(0.95);
        if (level > 1) continue;
        expect(c.worst, `第 ${level} 級最差的方向`).toBeGreaterThanOrEqual(0.9);
        expect(c.outside, `第 ${level} 級超出受擊範圍`).toEqual([]);
        expect(c.thick, `第 ${level} 級標成細飾件卻不細`).toEqual([]);
      }
    }, 20_000);
  }

  it('弱點部件就在弱點受擊範圍裡：中心在裡面，表面離它不超過 0.15 m', () => {
    for (const def of ALL_ENEMY_DEFS) {
      const crit = def.hitboxes.filter((h) => h.zone === 'crit');
      const weak = def.visual.parts.filter((p) => p.material === 'weak');
      expect(weak.length, def.id).toBeGreaterThan(0);
      for (const h of crit) {
        const d = Math.min(...weak.map((p) => Math.hypot(p.offset[0] - h.offset[0], p.offset[1] - h.offset[1], p.offset[2] - h.offset[2])));
        const reach = h.shape === 'ball' ? h.size[0] : Math.hypot(...h.size);
        expect(d, `${def.id} ${h.id}`).toBeLessThan(reach + 0.1);
      }
    }
  });
});

describe('三級細節', () => {
  it('三角形數在預算內、一級比一級少；部件引用的骨頭都存在', () => {
    // 計畫的目標是近 3,500／中 1,200／遠 350／極致 9,000；中、遠級為了 40 m 外的輪廓多留一些，以實際效能為準（見計畫的實作紀錄）。
    for (const def of ALL_ENEMY_DEFS) {
      const t = ([0, 1, 2, 3] as const).map((l) => buildWarden(def.visual, l).triangles);
      expect(t[0], `${def.id} 極致`).toBeLessThanOrEqual(9400);
      expect(t[1], `${def.id} 近`).toBeLessThanOrEqual(4200);
      expect(t[2], `${def.id} 中`).toBeLessThanOrEqual(2000);
      expect(t[3], `${def.id} 遠`).toBeLessThanOrEqual(640);
      expect(t[0]! > t[1]! && t[1]! > t[2]! && t[2]! > t[3]!, def.id).toBe(true);
      for (const p of def.visual.parts) if (p.anim && p.anim !== 'none') expect(boneOf(p.anim), `${def.id} ${p.anim}`).toBeGreaterThan(0);
    }
  });

  it('幾何乾淨：沒有 NaN、法線有長度、索引在範圍內；布在最後面（低、中畫質截掉）', () => {
    for (const def of ALL_ENEMY_DEFS) for (const level of [0, 1, 2, 3] as const) {
      const g = buildWarden(def.visual, level);
      expect([...g.position].every(Number.isFinite), def.id).toBe(true);
      const n = g.normal;
      let short = 0;
      for (let i = 0; i < n.length; i += 4) if (Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) < 60) short++;
      expect(short, `${def.id} 第 ${level} 級沒有長度的法線`).toBe(0);
      const vertices = g.position.length / 3;
      expect(g.index.every((i) => i < vertices), def.id).toBe(true);
      expect(g.solidIndices).toBeLessThanOrEqual(g.index.length);
    }
  });

  it('全部種類共用一個材質與一個陰影材質；一種敵人最多 4 個網格；低、中畫質不畫布', () => {
    const vis = new EnemyVisuals({ glowScale: 1 });
    for (const def of ALL_ENEMY_DEFS) vis.register(def);
    const meshes: THREE.InstancedMesh[] = [];
    vis.root.traverse((o) => void ((o as THREE.InstancedMesh).isInstancedMesh && meshes.push(o as THREE.InstancedMesh)));
    for (const def of ALL_ENEMY_DEFS) {
      const own = meshes.filter((m) => m.name.startsWith(`enemy:${def.id}:`));
      expect(own.length, def.id).toBeLessThanOrEqual(4);
      expect(new Set(own.filter((m) => !m.name.endsWith(':shield')).map((m) => m.material)), def.id).toEqual(new Set([vis.lit]));
      expect(new Set(own.filter((m) => !m.name.endsWith(':shield')).map((m) => m.customDepthMaterial)).size, def.id).toBe(1);
    }
    for (const [name, d] of Object.entries(ENEMY_DETAIL)) {
      expect(d.mid, name).toBeLessThan(d.far);
      vis.setDetail(d);
      const m = meshes.find((x) => x.name === 'enemy:sentinel:1')!;
      expect(m.geometry.drawRange.count === Infinity, name).toBe(name === 'high' || name === 'ultra');
    }
    const key = (m: THREE.Material): string => {
      applyWardenShader(m as THREE.MeshStandardMaterial);
      return m.customProgramCacheKey();
    };
    expect(key(new THREE.MeshStandardMaterial())).toBe(key(new THREE.MeshStandardMaterial()));
    vis.dispose();
  });

  it('狀態貼圖：列用完歸還、可以重複使用；上傳整張（不登記分段）', () => {
    const rows = new WardenRows();
    const total = rows.available;
    expect(total).toBeGreaterThanOrEqual(48 + 24);
    const got = Array.from({ length: total }, () => rows.alloc());
    expect(new Set(got).size).toBe(total);
    expect(got).not.toContain(0);
    for (const r of got) rows.release(r);
    expect(rows.available).toBe(total);
    const before = rows.texture.version;
    rows.upload();
    expect(rows.texture.version).toBe(before + 1);
    // three 一段只更新一列，跨列的分段會讓整次上傳失敗。
    expect(rows.texture.updateRanges).toHaveLength(0);
    rows.dispose();
  });
});

describe('登場特效', () => {
  it('升起與落下都登記在 VFX_RECIPES，屬於敵方、沒有判定圈以外的字形', () => {
    for (const id of ['warden.rise', 'warden.descend']) {
      const r = VFX_RECIPES.find((x) => x.id === id);
      expect(r, id).toBeDefined();
      expect(r!.owner).toBe('enemy');
    }
  });
});

describe('狀態外觀（不影響玩法）', () => {
  let physics: Physics;
  let levels: LevelManager;
  let nav: NavWorld;
  async function world(): Promise<void> {
    physics = new Physics({ bus: new EventBus<GameEvents>() });
    levels = new LevelManager({ physics, scene: new THREE.Scene(), bus: new EventBus<GameEvents>() });
    await levels.load(new TrainingGround());
    nav = new NavWorld();
    nav.build(createTrainingGroundData());
  }
  function end(): void {
    nav.dispose();
    levels.dispose();
    physics.dispose();
  }
  beforeAll(async () => {
    await Physics.init();
    await NavWorld.init();
    await world();
  });
  afterAll(end);

  function make(visuals: EnemyVisuals | null) {
    const graph = new FlyGraph();
    graph.build(physics, AI_TEST_AREA.min, AI_TEST_AREA.max, 0);
    const player = { feet: v(48, 0, 2), center: v(48, 0.9, 2), eye: v(48, 1.6, 2), height: 1.8, radius: 0.4 };
    if (visuals) for (const d of ALL_ENEMY_DEFS) visuals.register(d);
    return new EnemyManager({ physics, bus: new EventBus<GameEvents>(), nav, flyGraph: graph, visuals, getPlayer: () => player, getPlayerVelocity: () => v(0, 0, 0), config: AI_CONFIG, seed: 77 });
  }
  const at = (i: number): Vec3Like => v(40 + (i % 5) * 4, ALL_ENEMY_DEFS[i]!.locomotion === 'flying' ? 3 : 0, -8 - Math.floor(i / 5) * 4);
  function hit(e: Enemy, amount: number): void {
    const info = createDamageInfo();
    info.amount = amount;
    info.source = 'player';
    info.weaponId = 'test';
    info.distance = 10;
    Object.assign(info.point, e.position);
    Object.assign(info.dir, v(0, 0, -1));
    e.applyDamage(info);
  }

  it('有外觀和沒有外觀，同一個種子跑出完全相同的戰鬥（外觀用自己的亂數）', async () => {
    // 每一輪都用全新的世界（同一個世界重跑，物理查詢的順序本來就不同）。
    const play = async (visuals: EnemyVisuals | null): Promise<string> => {
      end();
      await world();
      const m = make(visuals);
      const list = ALL_ENEMY_DEFS.map((d, i) => m.spawn(d, at(i))).filter((e): e is Enemy => e !== null);
      expect(list.length).toBeGreaterThan(8);
      const log: string[] = [];
      for (let i = 0; i < 480; i++) {
        m.fixedUpdate(1 / 120);
        physics.step(1 / 120);
        if (i % 40 === 20) for (const e of list) if (e.alive) hit(e, 18);
        if (visuals && i % 2 === 0) visuals.render(m.enemies, 0.5, i / 120, v(48, 1.6, 2), AI_CONFIG.animLodDistance);
        if (i % 60 === 59) log.push(list.map((e) => [e.position.x, e.position.y, e.position.z, e.yaw, e.hull, e.attacks.phase].join(',')).join('|'));
      }
      m.dispose();
      return log.join('\n');
    };
    const vis = new EnemyVisuals({ glowScale: 1 });
    const a = await play(null);
    expect(await play(null) === a, '對照：沒有外觀的兩輪要相同').toBe(true);
    const b = await play(vis);
    expect(vis.stats.shed).toBeGreaterThan(0);
    expect(vis.stats.shattered).toBeGreaterThan(0);
    expect(b === a, '有外觀的一輪和沒有外觀的不同').toBe(true);
    vis.dispose();
  }, 60_000);

  it('受擊掉甲片：每隻最多 3 片；死亡後 2–3 秒內殘骸與碎片全部清掉，狀態列歸還', () => {
    const vis = new EnemyVisuals({ glowScale: 1 });
    const m = make(vis);
    const def = ALL_ENEMY_DEFS.find((d) => d.id === 'sentinel')!;
    const e = m.spawn(def, v(44, 0, -8))!;
    expect(e).not.toBeNull();
    let t = 0;
    const cam = v(44, 1.6, 0);
    const frame = (dt = 1 / 60): void => vis.render(m.enemies, 1, (t += dt), cam, AI_CONFIG.animLodDistance);
    const free = vis.rows.available;
    frame();
    expect(vis.rows.available).toBe(free - 1);
    const hullStep = def.defense.hull * ENEMY_VISUAL_STYLE.shedDamage;
    for (let i = 0; i < 12; i++) vis.hurt(e, e.position, hullStep * 1.01);
    expect(vis.stats.shed).toBe(ENEMY_VISUAL_STYLE.shedMax);
    expect(ENEMY_VISUAL_STYLE.shedMax).toBeLessThanOrEqual(3);
    for (let i = 0; i < 50 && e.alive; i++) hit(e, 5000);
    expect(e.alive).toBe(false);
    expect(vis.stats.shattered).toBe(1);
    frame();
    expect(vis.debrisCount).toBeGreaterThan(8);
    const start = t;
    while (vis.debrisCount > 0 && t - start < 10) frame();
    expect(t - start).toBeGreaterThan(2);
    expect(t - start).toBeLessThan(3);
    expect(vis.rows.available).toBe(free);
    m.dispose();
    vis.dispose();
  });

  it('升起中的石像只是外觀：借用的列當個畫面就還；敵人消失後不留狀態', () => {
    const vis = new EnemyVisuals({ glowScale: 1 });
    const m = make(vis);
    const free = vis.rows.available;
    let t = 0;
    for (let i = 0; i < 30; i++) {
      for (const d of ALL_ENEMY_DEFS) vis.rise(d, v(44, 0, -8), i / 30, 0);
      vis.render(m.enemies, 1, (t += 1 / 60), v(44, 1.6, 0), AI_CONFIG.animLodDistance);
      expect(vis.rows.available).toBe(free);
    }
    expect(m.enemies).toHaveLength(0);
    m.dispose();
    vis.dispose();
  });
});
