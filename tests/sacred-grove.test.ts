// M7-12 穹頂花園的聖林：29 間都有自己的主角與門框、看板 ≤ 1 面；走道的草 ≤ 0.15 m、牆邊 ≤ 0.35 m，站在草叢旁的蟎雷露出 ≥ 70%；
// 花苞朝彈射方向、平台外形和碰撞盒相同、孢子霧畫滿判定圈；葉片的三角形、著色器與擾動點有上限；空氣效果換關卡全部釋放。
// 放置規則與鏡像的格式檢查在 decor-rules.test.ts，機關的玩法在 dome-garden.test.ts。
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { gardenSpots, GardenAir, GARDEN_AIR_CONFIG } from '@/fx/GardenAir';
import { DEW_MAX_HEIGHT, GARDEN_AIR_RECIPES, GARDEN_SCALE } from '@/fx/recipes/gardenAir';
import type { VfxHandle } from '@/fx/vfx/VfxSystem';
import type { VineMarker } from '@/hazards/gardenHazards';
import { BUD_CONFIG, GardenHazardVisuals } from '@/hazards/GardenHazardVisuals';
import type { Mover } from '@/hazards/MoverSystem';
import { generateMission } from '@/missions/generator';
import { stageLevelData } from '@/tools/vfxLevel';
import { foliageMeshes, LeafPush } from '@/world/Foliage';
import { LEAF_CELLS } from '@/world/foliagePattern';
import { heatSources } from '@/world/HeatVolume';
import { validateLevelData, type DecorItem } from '@/world/LevelData';
import { LEVEL_MATERIALS } from '@/world/MaterialDefs';
import { buildOcclusionVolume } from '@/world/OcclusionVolume';
import { SURFACE_SHARED } from '@/world/SurfaceShader';
import { ALL_ROOM_IDS, buildBiomeRoom } from '@/world/rooms/biomeRooms';
import { GARDEN_LOOKS } from '@/world/rooms/domeGarden/looks';
import { ruinPiece } from '@/world/ruins/catalog';
import { SPRIG_SHAPES, SPRIG_STRIDE } from '@/world/ruins/mesh';
import { decorGlows, decorMatrix } from '@/world/ruins/RuinDecor';

const DOME = ALL_ROOM_IDS.filter((id) => id.startsWith('dome-'));
const rooms = DOME.map((id) => buildBiomeRoom(id));
const Q = { detail: 1, density: 1 } as const;
const key = (id: string): string => id.replace('dome-', '');

interface Blade {
  x: number;
  y: number;
  z: number;
  /** 半寬與高（圖集四周是空的，以 0.8 倍計算）。 */
  r: number;
  h: number;
}
/** 立著的草與花（tuft）：世界座標。 */
function blades(decor: readonly DecorItem[]): Blade[] {
  const out: Blade[] = [];
  const v = new THREE.Vector3();
  for (const d of decor) {
    if (d.kind !== 'meadow' && d.kind !== 'mossMound' && d.kind !== 'fungusBed') continue;
    const { sprigs } = ruinPiece(d, Q, 'domeGarden');
    if (!sprigs) continue;
    const m = decorMatrix(d);
    for (let i = 0; i < sprigs.length; i += SPRIG_STRIDE) {
      if (SPRIG_SHAPES[sprigs[i]!] !== 'tuft') continue;
      v.set(sprigs[i + 2]!, sprigs[i + 3]!, sprigs[i + 4]!).applyMatrix4(m);
      out.push({ x: v.x, y: v.y, z: v.z, r: sprigs[i + 9]! * 0.4, h: sprigs[i + 10]! * 0.9 });
    }
  }
  return out;
}

/** 從 eye 看站在 at 的蟎雷（半徑 0.35、高 0.55 m）：沒被草遮住的比例。一株草的面片約有一半是空的。 */
function mineVisible(list: readonly Blade[], at: readonly [number, number, number], eye: readonly [number, number, number]): number {
  const [dx, dz] = [at[0] - eye[0], at[2] - eye[2]];
  const L = Math.hypot(dx, dz);
  const [sx, sz] = [-dz / L, dx / L];
  let sum = 0;
  for (let i = 0; i < 5; i++) for (let j = 0; j < 6; j++) {
    const s = (i / 4) * 0.6 - 0.3;
    const p = [at[0] + sx * s, at[1] + ((j + 0.5) / 6) * 0.55, at[2] + sz * s] as const;
    let clear = 1;
    for (const b of list) {
      const t = ((b.x - eye[0]) * dx + (b.z - eye[2]) * dz) / (L * L);
      if (t <= 0 || t >= 1 - 0.3 / L) continue;
      const y = eye[1] + (p[1] - eye[1]) * t;
      if (y > b.y + b.h || y < b.y) continue;
      if (Math.hypot(eye[0] + (p[0] - eye[0]) * t - b.x, eye[2] + (p[2] - eye[2]) * t - b.z) < b.r) clear *= 0.55;
    }
    sum += clear;
  }
  return sum / 30;
}

describe('穹頂花園 29 間', () => {
  it('每間都有登記外觀，而且真的長出裝飾；主角的設定不重複', () => {
    expect(DOME).toHaveLength(29);
    const heroes = new Set<string>();
    for (const r of rooms) {
      expect(GARDEN_LOOKS[key(r.id)], r.id).toBeDefined();
      expect(r.decor!.length, r.id).toBeGreaterThan(30);
      heroes.add(String(GARDEN_LOOKS[key(r.id)]!.hero));
    }
    expect(heroes.size).toBe(29);
  });

  it('每扇門都有樹拱門框；看板最多一面，內容不是房間名稱，也不重複', () => {
    for (const r of rooms) {
      for (const c of r.connectors) expect(r.decor!.filter((d) => d.kind === 'groveGate' && Math.hypot(d.pos[0] - c.pos[0], d.pos[1] - c.pos[1], d.pos[2] - c.pos[2]) < 1.3).length, `${r.id} ${c.id}`).toBe(1);
      expect(r.labels.length, r.id).toBeLessThanOrEqual(1);
      for (const l of r.labels) expect(l.text, r.id).not.toContain(r.name);
    }
    const signs = rooms.flatMap((r) => r.labels.map((l) => l.text));
    expect(new Set(signs).size).toBe(signs.length);
  });

  it('大樹穹頂的主角是嵌著臉的巨樹；重複建立結果相同', () => {
    const grove = buildBiomeRoom('dome-grove');
    expect(grove.decor!.filter((d) => d.kind === 'worldTree')).toHaveLength(1);
    for (const id of ['dome-grove', 'dome-coil', 'dome-islands']) expect(buildBiomeRoom(id).decor, id).toEqual(buildBiomeRoom(id).decor);
  });

  it('聖林的牆與地板維持原本的玩法旗標', () => {
    for (const [now, was] of [['groveWall', 'gardenWall'], ['groveRun', 'gardenRunWall'], ['groveDeck', 'gardenDeck'], ['groveGrate', 'gardenGlass'], ['groveRail', 'gardenTrim'], ['groveTrim', 'gardenTrim'], ['groveBark', 'gardenBark']] as const) {
      const [a, b] = [LEVEL_MATERIALS[now], LEVEL_MATERIALS[was]] as { surface: string; wallRunnable?: boolean; grappleable?: boolean }[];
      expect([a!.surface, a!.wallRunnable ?? true, a!.grappleable ?? true], now).toEqual([b!.surface, b!.wallRunnable ?? true, b!.grappleable ?? true]);
    }
  });
});

describe('辨識度', () => {
  it('草高：走道 ≤ 0.15 m、牆邊 ≤ 0.35 m；跑牆面旁只有短草', () => {
    let tall = 0;
    for (const r of rooms) {
      for (const d of r.decor!) if (d.kind === 'meadow') {
        const h = Number(d.params?.height);
        expect(h, r.id).toBeLessThanOrEqual(0.35);
        if (h > 0.15) {
          tall++;
          for (const w of r.wallRunSurfaces) {
            const [x, z] = [Math.max(Math.min(w.a[0], w.b[0]) - d.pos[0], 0, d.pos[0] - Math.max(w.a[0], w.b[0])), Math.max(Math.min(w.a[2], w.b[2]) - d.pos[2], 0, d.pos[2] - Math.max(w.a[2], w.b[2]))];
            expect(Math.max(x, z), `${r.id} 跑牆面旁的高草`).toBeGreaterThan(0.6);
          }
        }
      }
      // 花台以外，最高的草尖離地 ≤ 0.36 m。
      for (const b of blades(r.decor!.filter((d) => d.pos[1] === 0))) expect(b.h, r.id).toBeLessThanOrEqual(0.36);
    }
    expect(tall).toBeGreaterThan(40);
  });

  it('蟎雷（高 0.55 m）在每一間的生成點與最高的草叢旁邊都露出 ≥ 70%', () => {
    let worst = 1;
    for (const r of rooms) {
      const list = blades(r.decor!);
      const spots: [number, number, number][] = r.enemySpawns.map((s) => [s.pos[0], s.pos[1], s.pos[2]]);
      // 草叢的房間中央那一側（玩家在的那一側）與左右兩側：緊貼著邊緣站。
      for (const d of r.decor!) if (d.kind === 'meadow' && Number(d.params?.height) > 0.15) {
        const a = Math.atan2(-d.pos[2], -d.pos[0]);
        const e = Number(d.params!.width) / 2 + 0.1;
        for (const s of [-1.2, 0, 1.2]) spots.push([d.pos[0] + Math.cos(a + s) * e, d.pos[1], d.pos[2] + Math.sin(a + s) * e]);
      }
      for (const at of spots) {
        const near = list.filter((b) => Math.abs(b.y - at[1]) < 1 && Math.hypot(b.x - at[0], b.z - at[2]) < 9);
        if (near.length === 0) continue;
        const a = Math.atan2(-at[2], -at[0]);
        for (const s of [-0.7, 0, 0.7]) for (const D of [4, 8]) {
          const seen = mineVisible(near, at, [at[0] + Math.cos(a + s) * D, at[1] + 1.65, at[2] + Math.sin(a + s) * D]);
          worst = Math.min(worst, seen);
          expect(seen, `${r.id} (${at.map((v) => v.toFixed(1)).join(', ')})`).toBeGreaterThanOrEqual(0.7);
        }
      }
    }
    expect(worst).toBeLessThan(1);
  }, 60000);

  it('花與發光的東西不用腐蝕的亮黃綠；葉色的飽和度低於腐蝕', () => {
    const hsl = { h: 0, s: 0, l: 0 };
    for (const [id, m] of Object.entries(LEVEL_MATERIALS)) if (id.startsWith('grove') && id !== 'groveSpring') {
      const d = m as { color: number; emissive?: number; growthColor?: number };
      for (const c of [d.color, d.growthColor, d.emissive]) if (c !== undefined) {
        new THREE.Color(c).getHSL(hsl);
        // 腐蝕 #9be21e：色相 0.23、飽和 0.77。
        expect(Math.abs(hsl.h - 0.23) < 0.08 && hsl.s > 0.4 && hsl.l > 0.3, `${id} ${c.toString(16)}`).toBe(false);
      }
    }
  });
});

describe('葉片', () => {
  it('整個任務的葉片面片 ≤ 40 萬個三角形；低細節不畫面片；每一片都沒有 NaN、格子在圖集裡', () => {
    for (const seed of [1, 7, 42]) {
      const { data } = generateMission(seed, { biome: 'domeGarden' });
      let n = 0;
      for (const d of data.decor!) n += ruinPiece(d, Q, 'domeGarden').sprigTriangles;
      expect(n, `${seed}`).toBeGreaterThan(20_000);
      expect(n, `${seed}`).toBeLessThanOrEqual(400_000);
    }
    const cells = Math.max(...Object.values(LEAF_CELLS));
    for (const r of rooms) for (const d of r.decor!) {
      const { sprigs } = ruinPiece(d, Q, 'domeGarden');
      expect(ruinPiece(d, { detail: 0, density: 0.3 }, 'domeGarden').sprigTriangles, d.kind).toBe(0);
      if (!sprigs) continue;
      for (let i = 0; i < sprigs.length; i += SPRIG_STRIDE) {
        expect(sprigs[i + 1]).toBeLessThanOrEqual(cells);
        for (let k = 0; k < SPRIG_STRIDE; k++) if (!Number.isFinite(sprigs[i + k])) throw new Error(`${r.id} ${d.kind}`);
        // 法線不能是零向量（正規化會變成 NaN）。
        expect(Math.hypot(sprigs[i + 5]!, sprigs[i + 6]!, sprigs[i + 7]!)).toBeGreaterThan(0.5);
      }
    }
  }, 60000);

  it('實例化：一批最多四個網格、共用同一個材質；矩陣沒有 NaN', () => {
    const grove = buildBiomeRoom('dome-grove');
    const list = grove.decor!.flatMap((d) => {
      const { sprigs } = ruinPiece(d, Q, 'domeGarden');
      return sprigs ? [{ sprigs, matrix: decorMatrix(d) }] : [];
    });
    const mat = new THREE.MeshBasicMaterial();
    const meshes = foliageMeshes(list, mat);
    expect(meshes.length).toBeLessThanOrEqual(4);
    for (const m of meshes) {
      expect(m.material).toBe(mat);
      for (const v of m.instanceMatrix.array) if (!Number.isFinite(v)) throw new Error('NaN');
      m.geometry.dispose();
      m.dispose();
    }
  });

  it('落下的水：高、低畫質都有水幕與水花；每一道都落在支撐面上、寬與長大於 0、沒有 NaN', () => {
    // 房間 → 水花應該在的高度（平台、水池底、坡道中間）。
    const want: Readonly<Record<string, readonly number[]>> = { 'dome-cascade': [6, 6, 0.06], 'dome-descent': [9, 6.9, 4.5], 'dome-court': [1.81] };
    for (const [id, floors] of Object.entries(want)) for (const q of [Q, { detail: 0, density: 0.3 } as const]) {
      const feet: number[] = [];
      let falls = 0;
      const list: { sprigs: Float32Array; matrix: THREE.Matrix4 }[] = [];
      for (const d of buildBiomeRoom(id).decor!) {
        const { water } = ruinPiece(d, q, 'domeGarden');
        if (!water) continue;
        const m = decorMatrix(d);
        list.push({ sprigs: water, matrix: m });
        for (let i = 0; i < water.length; i += SPRIG_STRIDE) {
          for (let k = 0; k < SPRIG_STRIDE; k++) if (!Number.isFinite(water[i + k])) throw new Error(`${id} ${d.kind}`);
          expect(Math.min(water[i + 9]!, water[i + 10]!), d.kind).toBeGreaterThan(0.05);
          const y = new THREE.Vector3(water[i + 2]!, water[i + 3]!, water[i + 4]!).applyMatrix4(m).y;
          if (SPRIG_SHAPES[water[i]!] === 'foam') feet.push(y);
          else falls++;
        }
      }
      expect(falls, id).toBeGreaterThanOrEqual(floors.length);
      expect(feet.length, id).toBe(floors.length);
      floors.forEach((f, i) => expect(Math.abs(feet[i]! - f), `${id} ${i}: ${feet[i]!.toFixed(2)}`).toBeLessThan(0.12));
      const meshes = foliageMeshes(list, new THREE.MeshBasicMaterial());
      expect(meshes).toHaveLength(2);
      for (const mesh of meshes) for (const v of mesh.instanceMatrix.array) if (!Number.isFinite(v)) throw new Error('NaN');
    }
  });

  it('擾動點固定 4 個：玩家一個、爆炸輪流用三個，慢慢彈回，清除後全部歸零', () => {
    const push = new LeafPush();
    const w = (): number[] => SURFACE_SHARED.swPush.value.map((p) => p.w);
    expect(w()).toHaveLength(4);
    for (let i = 0; i < 5; i++) push.burst(i, 0, 0, 3);
    push.update(0.1, { x: 0, y: 0, z: 0 });
    expect(w().every((v) => v > 0)).toBe(true);
    push.update(2, null);
    expect(w()).toEqual([0, 0, 0, 0]);
    push.burst(0, 0, 0, 100);
    expect(Math.max(...w())).toBeLessThanOrEqual(8);
    push.clear();
    expect(w()).toEqual([0, 0, 0, 0]);
  });
});

describe('機關的外觀', () => {
  const vine: VineMarker = { id: 'vine-a', pos: [2, 0, 3], radius: 1.1, target: [12, 4, 3], time: 1 };
  const make = (): { scene: THREE.Scene; v: GardenHazardVisuals } => {
    const scene = new THREE.Scene();
    return { scene, v: new GardenHazardVisuals(scene, () => new THREE.MeshBasicMaterial()) };
  };
  const matrix = (scene: THREE.Scene, name: string): THREE.Matrix4 => {
    const m = new THREE.Matrix4();
    (scene.getObjectByName(name) as THREE.InstancedMesh).getMatrixAt(0, m);
    return m;
  };

  it('花苞朝著彈射的方向；靠近時收緊，彈射時往彈道甩出再彈回；花瓣剛好蓋住觸發圈', () => {
    const { scene, v } = make();
    v.rebuild('t', [], [], [vine]);
    const rest = matrix(scene, 'garden:buds');
    const f = new THREE.Vector3(0, 0, 1).transformDirection(rest);
    expect(f.x).toBeCloseTo(1, 3);
    const mesh = scene.getObjectByName('garden:buds') as THREE.InstancedMesh;
    const box = new THREE.Box3();
    for (const o of scene.getObjectByName('garden-hazards')!.children) {
      const g = (o as THREE.InstancedMesh).geometry;
      g.computeBoundingBox();
      box.union(g.boundingBox!.clone().applyMatrix4(rest));
    }
    expect(mesh).toBeDefined();
    expect(box.max.x - vine.pos[0]).toBeGreaterThan(vine.radius * 0.9);
    const lean = (): number => matrix(scene, 'garden:buds').elements[4]!;
    const wide = (): number => Math.hypot(...matrix(scene, 'garden:buds').elements.slice(8, 11));
    const w0 = wide();
    for (let i = 0; i < 60; i++) v.update(1, i / 60, 1 / 60, { x: 2, y: 0, z: 5 });
    expect(wide()).toBeLessThan(w0 * 0.9);
    expect(lean()).toBeLessThan(0);
    v.launch('vine-a');
    let far = 0;
    for (let t = 0; t < BUD_CONFIG.fling; t += 1 / 60) {
      v.update(1, t, 1 / 60, null);
      far = Math.max(far, lean());
    }
    expect(far).toBeGreaterThan(0.8);
    for (let i = 0; i < 120; i++) v.update(1, i / 60, 1 / 60, null);
    expect(wide()).toBeCloseTo(w0, 2);
    v.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('移動平台：石板的長寬與頂面和碰撞盒相差 ≤ 0.05 m，沿路徑插值；換關卡全部釋放', () => {
    const { scene, v } = make();
    const at = { x: 1, y: 5, z: 0 };
    const mover = { marker: { id: 'm', from: [0, 5, 0], to: [2, 5, 0], size: [3, 0.4, 3], travel: 2, dwell: 1, phase: 0 }, previous: { x: 0, y: 5, z: 0 }, current: at, delta: at, velocity: at } as unknown as Mover;
    v.rebuild('t', [], [mover]);
    v.update(0.5, 0);
    const stone = scene.getObjectByName('garden:movers') as THREE.InstancedMesh;
    stone.geometry.computeBoundingBox();
    const b = stone.geometry.boundingBox!.clone().applyMatrix4(matrix(scene, 'garden:movers'));
    expect(b.max.y).toBeCloseTo(5, 1);
    expect(b.max.x - b.min.x).toBeCloseTo(3, 1);
    expect(b.max.z - b.min.z).toBeCloseTo(3, 1);
    expect((b.max.x + b.min.x) / 2).toBeCloseTo(0.5, 2);
    v.rebuild('t', [], []);
    expect(scene.getObjectByName('garden-hazards')!.children).toHaveLength(0);
    v.dispose();
  });

  it('孢子霧：地面的圈、霧與菌叢都對齊判定範圍（差 ≤ 0.13 m）', () => {
    const { scene, v } = make();
    let beds = 0;
    for (const r of rooms) for (const c of r.sporeClouds ?? []) {
      const rim = r.primitives.find((p) => p.id === `${c.id}-rim`)!;
      expect(rim.size![0] / 2, c.id).toBeCloseTo(c.radius, 3);
      v.rebuild('t', [c], []);
      expect(matrix(scene, 'garden:mist').elements[0]! / 2).toBeCloseTo(c.radius, 3);
      const bed = r.decor!.find((d) => d.kind === 'fungusBed' && Math.hypot(d.pos[0] - c.pos[0], d.pos[2] - c.pos[2]) < 0.01);
      if (!bed) continue;
      beds++;
      expect(c.radius - Number(bed.params!.radius)).toBeLessThanOrEqual(0.13);
      expect(Number(bed.params!.radius)).toBeLessThanOrEqual(c.radius);
    }
    expect(beds).toBeGreaterThan(8);
    v.dispose();
  });
});

describe('光、空氣與展示台', () => {
  afterEach(() => new LeafPush().clear());

  it('樹心、種子燈與樹脂照亮旁邊：最大的房間體積 ≤ 2 MiB、沒有 NaN；發光面片不超過 Bloom 閾值', () => {
    let lit = 0;
    for (const r of rooms) {
      const s = heatSources({ biome: 'domeGarden' }, decorGlows({ decor: r.decor!, biome: 'domeGarden' }));
      if (s.length > 0) lit++;
      for (const q of s) for (const v of [...q.pos, q.hx, q.hy, q.hz, q.range, q.strength]) expect(Number.isFinite(v), r.id).toBe(true);
      const v = buildOcclusionVolume(r.primitives, () => true, undefined, [], s)!;
      expect(v.data.byteLength, r.id).toBeLessThanOrEqual(2 * 1024 * 1024);
    }
    expect(lit).toBeGreaterThan(5);
  });

  it('花粉、飛蟲與濕霧都是 P3，低畫質不畫；濕霧的頂端 ≤ 0.6 m', () => {
    for (const r of GARDEN_AIR_RECIPES.filter((q) => q.id.startsWith('air.'))) {
      expect(r.priority, r.id).toBe('P3');
      for (const p of Object.values(r.phases)) for (const l of p!.layers) expect(l.min ?? 'low', r.id).not.toBe('low');
    }
    const dew = GARDEN_AIR_RECIPES.find((r) => r.id === 'air.dew')!;
    for (const p of Object.values(dew.phases)) for (const l of p!.layers) if ('flipbook' in l) expect((l.size[1] * 1.2 + (l.height?.[1] ?? 0) + (l.rise ?? 0)) * GARDEN_SCALE).toBeLessThanOrEqual(DEW_MAX_HEIGHT);
  });

  it('只跟著最近的幾株植物，換關卡全部停掉；其他生態區不啟用', () => {
    let alive = 0;
    const air = new GardenAir({
      play: () => {
        alive++;
        let on = true;
        return { get alive() { return on; }, stop: () => { if (on) alive--; on = false; } } as unknown as VfxHandle;
      },
      feet: () => ({ x: 0, y: 0, z: 0 }),
      config: { ...GARDEN_AIR_CONFIG, spots: 3 },
    });
    const { decor } = buildBiomeRoom('dome-grove');
    expect(gardenSpots(decor!).length).toBeGreaterThan(3);
    air.setLevel(decor!);
    for (let i = 0; i < 10; i++) air.render(1, { dt: 0.5 });
    expect([air.count, alive]).toEqual([3, 3]);
    air.setLevel(null);
    for (let i = 0; i < 10; i++) air.render(1, { dt: 0.5 });
    expect([air.count, alive]).toEqual([0, 0]);
    air.burst({ x: 0, y: 0, z: 0 }, 4);
    expect(SURFACE_SHARED.swPush.value.every((p) => p.w === 0)).toBe(true);
  });

  it('展示台的花園背景：關卡資料合法，特效的後方與旁邊都有孢子霧與植物', () => {
    const d = stageLevelData('garden');
    expect(validateLevelData(d, Object.keys(LEVEL_MATERIALS))).toEqual([]);
    expect((d as { sporeClouds?: unknown[] }).sporeClouds).toHaveLength(2);
    expect(d.decor!.length).toBeGreaterThan(4);
  });
});
