// M7-05 遠景神像：位置換算（world/vista，M7-08 起）與鳥群、碎石（LandmarkLife.ts）。
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import type { LevelData } from '@/world/LevelData';
import { LANDMARK_LIFE, LandmarkLife } from '@/world/rooms/LandmarkLife';
import { mainDecor, roomVista } from '@/world/vista/levels';
import { VISTA_CONFIG, vistaMain } from '@/world/vista/spec';
import { PLAZA_LANDMARK } from '@/world/rooms/skyCity/plazaConfig';
import { ruinPiece } from '@/world/ruins/catalog';

const spec = roomVista({ id: 'city-plaza', size: [56, 24, 56], biome: 'skyCity' }, []);

describe('遠景神像的位置（廣場）', () => {
  it('對準巨門：正北偏東，視角大小與高度照 PLAZA_LANDMARK', () => {
    const m = vistaMain(spec)!;
    expect(m.heading).toBe(0);
    expect(m.pos[2]).toBeCloseTo(-m.distance, 6);
    expect(m.pos[0] / m.distance).toBeCloseTo(VISTA_CONFIG.gateShift / PLAZA_LANDMARK.distance, 6);
    expect(m.height / (m.distance + VISTA_CONFIG.viewBack)).toBeCloseTo(PLAZA_LANDMARK.size / (PLAZA_LANDMARK.distance + VISTA_CONFIG.viewBack), 6);
    expect(m.pos[1] / m.scale).toBeCloseTo(PLAZA_LANDMARK.base, 6);
  });

  it('只有一尊、標記 far；三角形在遠景可接受的範圍', () => {
    const list = mainDecor(spec);
    expect(list).toHaveLength(1);
    expect(list.every((d) => d.far)).toBe(true);
    expect(list.reduce((n, d) => n + ruinPiece(d, { detail: 1, density: 1 }, 'skyCity').triangles, 0)).toBeLessThan(9000);
  });
});

describe('鳥群與碎石', () => {
  const make = (data: Partial<LevelData> | null, still = false) => {
    const scene = new THREE.Scene();
    const plays: string[] = [];
    const state = { still, data };
    const life = new LandmarkLife({
      scene,
      bus: new EventBus<GameEvents>(),
      getLevel: () => state.data as LevelData | null,
      material: () => new THREE.MeshBasicMaterial(),
      audio: { play: (id) => plays.push(id) > 0 },
      reduceMotion: () => state.still,
    });
    life.attach();
    return { scene, life, plays, state };
  };
  const data = { id: 't', decor: mainDecor(spec) };

  it('沒有神像的關卡什麼都不加；有的話一個實例化網格、40 隻以內', () => {
    expect(make({ id: 'x', decor: [] }).scene.children).toHaveLength(0);
    const { scene, life } = make(data);
    expect(scene.children).toHaveLength(2);
    expect(life.stats.birds).toBeGreaterThan(0);
    expect(life.stats.birds).toBeLessThanOrEqual(40);
    life.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('60–120 秒掉一次碎石，掉完就不畫', () => {
    const { scene, life, plays } = make(data);
    const rocks = scene.getObjectByName('landmark:rocks')!;
    expect(rocks.visible).toBe(false);
    let t = 0;
    while (life.stats.falls === 0 && t < 200) {
      life.update(0.1);
      t += 0.1;
    }
    expect(t).toBeLessThanOrEqual(LANDMARK_LIFE.fallMax + 1);
    expect(plays).toEqual(['amb.city.fall']);
    expect(rocks.visible).toBe(true);
    for (let i = 0; i < 80; i++) life.update(0.1);
    expect(rocks.visible).toBe(false);
    for (let i = 0; i < 1300 && life.stats.falls === 1; i++) life.update(0.1);
    expect(life.stats.falls).toBe(2);
  });

  it('減少動態：鳥群與碎石都不畫，聲音照常', () => {
    const { scene, life, plays } = make(data, true);
    life.drop();
    life.update(0.1);
    expect(scene.children.every((c) => !c.visible)).toBe(true);
    expect(plays).toHaveLength(1);
  });
});
