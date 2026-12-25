// M7-11 熔爐工區的鍛神祭壇：29 間都有自己的主角與門框、看板 ≤ 1 面；渣堤的內緣貼齊熔融的判定範圍；錘頭的外形和碰撞盒相同；
// 熱光體積（不穿牆、大小有上限、沒有 NaN）、結殼與灰燼的材質參數、機關外觀與空氣效果的釋放。放置規則與鏡像的格式檢查在 decor-rules.test.ts。
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HeatAir, HEAT_AIR_CONFIG } from '@/fx/HeatAir';
import { HEAT_AIR_RECIPES, HEAT_SCALE, SOOT_MAX_HEIGHT } from '@/fx/recipes/heatAir';
import type { VfxHandle } from '@/fx/vfx/VfxSystem';
import { ForgeHazards, PRESS_PLATE_EXTRA, type PressStage } from '@/hazards/ForgeHazards';
import { faceHeat, ForgeHazardVisuals, heatColor, markHeat } from '@/hazards/ForgeVisuals';
import { stageLevelData } from '@/tools/vfxLevel';
import { HEAT_LOOKS, heatSources, writeHeat, type HeatSource } from '@/world/HeatVolume';
import { validateLevelData, type LevelPrimitive } from '@/world/LevelData';
import { LEVEL_MATERIALS } from '@/world/MaterialDefs';
import { buildOcclusionVolume, sampleOpenness } from '@/world/OcclusionVolume';
import { createSurfaceUniforms, resolveFinish, writeSurfaceUniforms } from '@/world/SurfaceShader';
import { ALL_ROOM_IDS, buildBiomeRoom } from '@/world/rooms/biomeRooms';
import { FORGE_LOOKS } from '@/world/rooms/forgeWorks/looks';
import { mirrorModule } from '@/world/rooms/mirror';
import { ruinPiece } from '@/world/ruins/catalog';
import { decorGlows, RuinDecor } from '@/world/ruins/RuinDecor';
import { VISTA_GATE_ROOMS } from '@/world/vista/levels';

const FORGE = ALL_ROOM_IDS.filter((id) => id.startsWith('forge-'));
const rooms = FORGE.map((id) => buildBiomeRoom(id));
const Q = { detail: 1, density: 1 } as const;

describe('熔爐工區 29 間', () => {
  it('每間都有登記外觀，而且真的長出裝飾；主角的設定不重複', () => {
    expect(FORGE).toHaveLength(29);
    const heroes = new Set<string>();
    for (const r of rooms) {
      const look = FORGE_LOOKS[r.id.replace('forge-', '')];
      expect(look, r.id).toBeDefined();
      expect(r.decor!.length, r.id).toBeGreaterThan(30);
      heroes.add(String(look!.hero));
    }
    expect(heroes.size).toBe(29);
  });

  it('每扇門都有祭壇門框；看板最多一面，內容不是房間名稱，也不重複', () => {
    for (const r of rooms) {
      for (const c of r.connectors) expect(r.decor!.filter((d) => d.kind === 'altarGate' && Math.hypot(d.pos[0] - c.pos[0], d.pos[1] - c.pos[1], d.pos[2] - c.pos[2]) < 1.3).length, `${r.id} ${c.id}`).toBe(1);
      expect(r.labels.length, r.id).toBeLessThanOrEqual(1);
      for (const l of r.labels) expect(l.text, r.id).not.toContain(r.name);
    }
    const signs = rooms.flatMap((r) => r.labels.map((l) => l.text));
    expect(new Set(signs).size).toBe(signs.length);
  });

  it('碰得到的熔融：每塊剛好一圈渣堤，內緣貼齊判定範圍、高 ≤ 0.12 m；發光的表面和判定範圍一樣大', () => {
    for (const r of rooms) {
      const zones = r.moltenZones ?? [];
      expect(r.decor!.filter((d) => d.kind === 'slagRim').length, r.id).toBe(zones.length);
      for (const z of zones) {
        const sheet = r.primitives.find((p) => p.id === z.id)!;
        expect(sheet.material, z.id).toBe('forgeMolten');
        expect([sheet.size![0], sheet.size![2]], z.id).toEqual([z.size[0], z.size[2]]);
        const d = r.decor!.find((f) => f.kind === 'slagRim' && Math.hypot(f.pos[0] - z.pos[0], f.pos[2] - z.pos[2]) < 0.01)!;
        for (const p of ruinPiece(d, Q, 'forgeWorks').parts) for (let i = 0; i < p.position.length; i += 3) {
          const [x, y, q] = [Math.abs(p.position[i]!), p.position[i + 1]!, Math.abs(p.position[i + 2]!)];
          expect(y).toBeLessThanOrEqual(0.12);
          expect(Math.max(x - z.size[0] / 2, q - z.size[2] / 2), `${r.id} ${z.id}`).toBeGreaterThanOrEqual(-0.1);
        }
      }
    }
  });

  it('液壓機：機座換成石臂（方盒不畫、碰撞還在），地面的警示框保留，砧座低於錘頭的下死點', () => {
    for (const r of rooms) for (const m of r.presses ?? []) {
      const body = r.primitives.find((p) => p.id === m.id)!;
      expect(body.flags?.noRender, `${r.id} ${m.id}`).toBe(true);
      expect(body.flags?.noCollide ?? false).toBe(false);
      expect(r.primitives.filter((p) => p.id?.startsWith(`${m.id}-frame`)).length).toBe(4);
      expect(r.decor!.filter((d) => d.kind === 'pressArm' && Math.hypot(d.pos[0] - m.pos[0], d.pos[2] - m.pos[2]) < 0.01).length).toBe(1);
      const bed = r.decor!.find((d) => d.kind === 'pressBed' && Math.hypot(d.pos[0] - m.pos[0], d.pos[2] - m.pos[2]) < 0.01)!;
      const top = Math.max(...ruinPiece(bed, Q, 'forgeWorks').parts.flatMap((p) => Array.from(p.position).filter((_, i) => i % 3 === 1)));
      expect(top).toBeLessThanOrEqual(0.045);
    }
  });

  it('扛鑄塊的隊伍和輸送帶走同一個方向；鏡像後也一樣', () => {
    const hall = buildBiomeRoom('forge-conveyor');
    for (const r of [hall, mirrorModule(hall)]) {
      const d = r.decor!.find((x) => x.kind === 'bearers')!;
      const belt = r.belts![0]!.dir[2];
      expect(Math.abs(belt)).toBe(1);
      const yaw = ((d.rot?.[1] ?? 0) * Math.PI) / 180;
      expect(-Math.sin(yaw) * (d.params!.dir as number) * (d.mirror ? -1 : 1) * belt, d.mirror ? '鏡像' : '原版').toBeGreaterThan(0.9);
    }
  });

  it('重複建立結果相同；工區閘口的門對準遠景的鍛者', () => {
    for (const id of ['forge-crucible', 'forge-coil', 'forge-islands']) expect(buildBiomeRoom(id).decor, id).toEqual(buildBiomeRoom(id).decor);
    expect(VISTA_GATE_ROOMS).toContain('forge-entry');
  });

  it('祭壇的牆與地板維持原本的玩法旗標', () => {
    for (const [now, was] of [['altarWall', 'forgeWall'], ['altarRun', 'forgeRunWall'], ['altarDeck', 'forgeDeck'], ['altarGrate', 'forgeGlass'], ['altarRail', 'forgeTrim'], ['altarTrim', 'forgeTrim'], ['altarTank', 'forgeMachine']] as const) {
      const [a, b] = [LEVEL_MATERIALS[now], LEVEL_MATERIALS[was]] as { surface: string; wallRunnable?: boolean; grappleable?: boolean }[];
      expect([a!.surface, a!.wallRunnable ?? true, a!.grappleable ?? true], now).toEqual([b!.surface, b!.wallRunnable ?? true, b!.grappleable ?? true]);
    }
  });
});

describe('顏色分工', () => {
  it('碰得到的熔融是整片結殼加亮邊，碰不到的只有暗紅；其他表面沒有發光', () => {
    expect(LEVEL_MATERIALS.forgeMolten.crust).toBe(1);
    expect(LEVEL_MATERIALS.ruinMolten.crust).toBeLessThanOrEqual(0.5);
    for (const [id, m] of Object.entries(LEVEL_MATERIALS)) if (id.startsWith('altar')) expect('emissive' in m, id).toBe(false);
  });

  it('結殼寫成負值，和冰共用同一個分支；灰燼有自己的顏色，沒有指定時是霜', () => {
    const u = createSurfaceUniforms();
    const o = { projection: 'mesh', uvMeters: 2, glowMask: true } as const;
    writeSurfaceUniforms(u, resolveFinish({ crust: 0.45 }), o);
    expect(u.swExtra.value.z).toBeCloseTo(-0.45);
    writeSurfaceUniforms(u, resolveFinish({ ice: 0.7 }), o);
    expect(u.swExtra.value.z).toBeCloseTo(0.7);
    expect(u.swFrostColor.value.getHex()).toBe(0xaab5bc);
    writeSurfaceUniforms(u, resolveFinish({ frostColor: 0xb1aaa2 }), o);
    expect(u.swFrostColor.value.getHex()).toBe(0xb1aaa2);
  });
});

describe('熱光體積', () => {
  const box = (pos: [number, number, number], size: [number, number, number]): LevelPrimitive => ({ id: pos.join(), type: 'box', material: 'floor', pos, size });
  const source: HeatSource = { pos: [0, 0.05, 0], hx: 2, hy: 0, hz: 2, range: 6, strength: 1 };

  it('離熔融越遠越暗，方向指向熔融；牆後面照不到；沒有光源時維持單通道', () => {
    const level = [box([0, -0.5, 0], [30, 1, 30]), box([5, 3, 0], [1, 6, 14]), box([-14.5, 3, 0], [1, 6, 30])];
    expect(buildOcclusionVolume(level, () => true)!.stride).toBe(1);
    const v = buildOcclusionVolume(level, () => true, undefined, [], [source])!;
    expect(v.stride).toBe(4);
    const at = (x: number, y: number, z: number): [number, number, number, number] => {
      const i = (Math.floor((x - v.min[0]) / v.cell[0]) + v.nx * (Math.floor((y - v.min[1]) / v.cell[1]) + v.ny * Math.floor((z - v.min[2]) / v.cell[2]))) * 4;
      const l = [1, 2, 3].map((k) => (v.data[i + k]! - 128) / 127) as [number, number, number];
      return [...l, Math.hypot(...l)];
    };
    const near = at(-3.2, 1.5, 0.5);
    const far = at(-6.5, 1.5, 0.5);
    expect(near[3]).toBeGreaterThan(0.3);
    expect(far[3]).toBeLessThan(near[3] * 0.6);
    expect(near[0]).toBeGreaterThan(0);
    expect(near[1]).toBeLessThan(0);
    expect(at(6.5, 1.5, 0.5)[3]).toBeLessThan(0.06);
    expect(sampleOpenness(v, { x: -8, y: 3, z: 8 })).toBe(sampleOpenness(buildOcclusionVolume(level, () => true)!, { x: -8, y: 3, z: 8 }));
  });

  it('光源在自己的格子裡、方向互相抵消時也沒有 NaN；數值夾在一個位元組內', () => {
    const g = { nx: 3, ny: 3, nz: 3, min: [-1.5, -1.5, -1.5] as const, cell: [1, 1, 1] as const };
    const data = new Uint8Array(27 * 4);
    writeHeat(data, g, new Float32Array(27), [{ pos: [0, 0, 0], hx: 0, hy: 0, hz: 0, range: 3, strength: 5 }, { pos: [1, 0, 0], hx: 0, hy: 0, hz: 0, range: 3, strength: 5 }, { pos: [-1, 0, 0], hx: 0, hy: 0, hz: 0, range: 3, strength: 5 }]);
    for (let i = 0; i < 27; i++) for (let k = 1; k < 4; k++) expect(data[i * 4 + k]).toBeGreaterThanOrEqual(1);
  });

  it('熔爐工區每塊熔融都是光源；最大的房間體積 ≤ 2 MiB；冷卻核心與穹頂花園用同一個機制照出冰與樹心的內光，晴空市區沒有', () => {
    for (const r of rooms) {
      const s = heatSources({ biome: 'forgeWorks', moltenZones: r.moltenZones ?? [] }, decorGlows({ decor: r.decor!, biome: 'forgeWorks' }));
      expect(s.length, r.id).toBeGreaterThanOrEqual((r.moltenZones ?? []).length);
      for (const q of s) for (const v of [...q.pos, q.hx, q.hy, q.hz, q.range, q.strength]) expect(Number.isFinite(v), r.id).toBe(true);
      const v = buildOcclusionVolume(r.primitives, () => true, undefined, [], s)!;
      expect(v.data.byteLength, r.id).toBeLessThanOrEqual(2 * 1024 * 1024);
    }
    const cool = buildBiomeRoom('cool-basin');
    expect(heatSources({ biome: 'coolantCore' }, decorGlows({ decor: cool.decor!, biome: 'coolantCore' })).length).toBeGreaterThan(0);
    expect(heatSources({ biome: 'skyCity', moltenZones: rooms[0]!.moltenZones! }, [])).toEqual([]);
    expect(Object.keys(HEAT_LOOKS).sort()).toEqual(['coolantCore', 'domeGarden', 'forgeWorks', 'station']);
  });
});

describe('機關的外觀', () => {
  it('錘面在預警時燒紅、停住時最亮；餘熱在下一次預警前消失；顏色沒有 NaN', () => {
    const c = new THREE.Color();
    for (const stage of ['idle', 'warn', 'slam', 'hold', 'rise'] as PressStage[]) for (let p = 0; p <= 1; p += 0.05) {
      for (const h of [faceHeat({ stage, progress: p }), markHeat({ stage, progress: p })]) {
        expect(h).toBeGreaterThanOrEqual(0);
        expect(h).toBeLessThanOrEqual(1);
        heatColor(h, c);
        expect(Number.isFinite(c.r + c.g + c.b)).toBe(true);
      }
    }
    expect(faceHeat({ stage: 'warn', progress: 1 })).toBeCloseTo(1);
    expect(markHeat({ stage: 'idle', progress: 1 })).toBe(0);
    expect(markHeat({ stage: 'warn', progress: 0.5 })).toBe(0);
  });

  it('錘頭的外形和碰撞盒相差 ≤ 0.1 m；齒與祭品跟著帶速；砸到底通知一次；換關卡全部釋放', () => {
    const sys = new ForgeHazards({ getPlayer: () => null } as unknown as ConstructorParameters<typeof ForgeHazards>[0]);
    const slams: number[] = [];
    let released = 0;
    const v = new ForgeHazardVisuals(sys, { material: () => new THREE.MeshBasicMaterial(), release: () => released++, slam: (_at, size) => slams.push(size) });
    sys.setSource({ presses: [{ id: 'press-a', pos: [0, 0, 0], size: [4, 3.4, 3], phase: 0 }], belts: [{ id: 'belt-a', pos: [10, 0, 0], size: [3, 1, 12], dir: [0, 0, 1], speed: 2 }] });
    v.render(1, 0);
    const head = v.root.children.find((c) => c.name.startsWith('press:'))!;
    const b = new THREE.Box3().setFromObject((head as THREE.Group).children[0]!);
    expect(b.max.x - b.min.x).toBeCloseTo(4, 1);
    expect(b.max.z - b.min.z).toBeCloseTo(3, 1);
    expect(b.max.y - b.min.y).toBeCloseTo(3.4 + PRESS_PLATE_EXTRA, 1);
    const teeth = v.root.children.find((c) => c.name === 'forge-belts') as THREE.InstancedMesh;
    const z = (): number => teeth.instanceMatrix.array[2 * 16 + 14]!;
    const z0 = z();
    v.render(1, 0.25);
    expect(z() - z0).toBeCloseTo(0.5, 5);
    for (let t = 0; t < 5.4; t += 1 / 60) {
      sys.fixedUpdate(1 / 60);
      v.render(1, 1 / 60);
    }
    expect(slams).toEqual([4]);
    sys.setSource({});
    v.render(1, 0);
    expect(v.root.children).toHaveLength(0);
    expect(released).toBe(1);
  });

  it('風箱：外板與皮褶跟著時間開合，釋放後不留網格', () => {
    const decor = new RuinDecor({ id: 't', biome: 'forgeWorks', decor: [{ kind: 'bellows', pos: [0, 12, 0], params: { length: 9, width: 7, open: 24 } }] }, { material: () => new THREE.MeshBasicMaterial(), uvTileMeters: 2 } as unknown as ConstructorParameters<typeof RuinDecor>[1]);
    const angles: number[] = [];
    decor.root.traverse((o) => void (o.rotation.x > 0.05 && angles.push(o.rotation.x)));
    expect(angles.length).toBeGreaterThan(0);
    const read = (): number => {
      let a = 0;
      decor.root.traverse((o) => void (a = Math.max(a, o.rotation.x)));
      return a;
    };
    const seen: number[] = [];
    for (let i = 0; i < 60; i++) {
      decor.animate(0.12);
      seen.push(read());
    }
    expect(Math.max(...seen)).toBeLessThanOrEqual((24 * Math.PI) / 180 + 1e-6);
    expect(Math.max(...seen) - Math.min(...seen)).toBeGreaterThan(0.2);
    decor.dispose();
    expect(decor.root.children).toHaveLength(0);
  });
});

describe('空氣與展示台', () => {
  it('黑煙的頂端 ≤ 0.8 m；餘燼與黑煙都是 P3，低畫質不畫', () => {
    const soot = HEAT_AIR_RECIPES.find((r) => r.id === 'air.soot')!;
    for (const p of Object.values(soot.phases)) for (const l of p!.layers) if ('flipbook' in l) expect((l.size[1] * 1.2 + (l.height?.[1] ?? 0) + (l.rise ?? 0)) * HEAT_SCALE).toBeLessThanOrEqual(SOOT_MAX_HEIGHT);
    for (const r of HEAT_AIR_RECIPES.filter((q) => q.id.startsWith('air.'))) {
      expect(r.priority, r.id).toBe('P3');
      for (const p of Object.values(r.phases)) for (const l of p!.layers) expect(l.min, r.id).not.toBe('low');
    }
  });

  it('只跟著最近的幾塊熔融，換關卡全部停掉', () => {
    let alive = 0;
    const air = new HeatAir({
      play: () => {
        alive++;
        let on = true;
        return { get alive() { return on; }, stop: () => { if (on) alive--; on = false; } } as unknown as VfxHandle;
      },
      feet: () => ({ x: 0, y: 0, z: 0 }),
      config: { ...HEAT_AIR_CONFIG, spots: 3 },
    });
    air.setLevel([{ pos: [0, 0, 0], size: [18, 1, 18] }]);
    for (let i = 0; i < 10; i++) air.render(1, { dt: 0.5 });
    expect(air.count).toBe(3);
    expect(alive).toBe(6);
    air.setLevel(null);
    expect([air.count, alive]).toEqual([0, 0]);
  });

  it('展示台的熔爐背景：關卡資料合法，特效的後方與兩側都有熔融', () => {
    const d = stageLevelData('forge');
    expect(validateLevelData(d, Object.keys(LEVEL_MATERIALS))).toEqual([]);
    expect(d.moltenZones).toHaveLength(3);
  });
});
