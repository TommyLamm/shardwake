// M7-07 手雷與超載的畫面：外框 = 判定半徑、八種都已轉換、去飽和不改亮度、大量使用後資源回到基準、圖示與本體各不相同。
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaultPlayerHealthConfig } from '@/combat/PlayerHealth';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { DistortionField } from '@/fx/Distortion';
import { FxLightPool } from '@/fx/FxLightPool';
import { fxBindings } from '@/fx/language/bindings';
import { validateVisualLanguage } from '@/fx/language/validate';
import { GRENADE_RECIPES } from '@/fx/recipes/grenades';
import { OVERDRIVE_RECIPES } from '@/fx/recipes/overdrives';
import { GLSL_SLOW, SLOW_LOOK, SLOW_LOOK_CONFIG, slowFront, slowRecall } from '@/fx/slowLook';
import { SupportFx } from '@/fx/SupportFx';
import { GRENADE_MODELS } from '@/fx/supportModels';
import { frameRadius, type VfxLayer } from '@/fx/vfx/VfxRecipe';
import { VfxSystem } from '@/fx/vfx/VfxSystem';
import { generateModule } from '@/gear/ModuleGenerator';
import type { ModuleItem } from '@/gear/ModuleItem';
import { GRENADE_TYPES } from '@/grenades/GrenadeConfig';
import { GrenadeSystem } from '@/grenades/GrenadeSystem';
import { createInputFrame } from '@/input/InputFrame';
import { OVERDRIVE_TYPES } from '@/overdrive/OverdriveConfig';
import { OverdriveSystem } from '@/overdrive/OverdriveSystem';
import { Physics } from '@/physics/Physics';
import { defaultMovementConfig } from '@/player/MovementConfig';
import { createPlayerStats } from '@/stats/PlayerStats';
import { SUPPORT_ICONS } from '@/ui/supportIcons';
import { Ballistics } from '@/weapons/Ballistics';
import { defaultLoadout } from '@/weapons/archetypes';
import { WeaponModelFactory } from '@/weapons/WeaponModelFactory';
import { addWall } from './helpers/weaponSim';

const DT = 1 / 60;
const RECIPES = [...GRENADE_RECIPES, ...OVERDRIVE_RECIPES];
const layersOf = (id: string): VfxLayer[] => Object.values(RECIPES.find((r) => r.id === id)!.phases).flatMap((p) => [...(p?.layers ?? [])]);

beforeAll(async () => {
  await Physics.init();
});

/** 正式的手雷、超載與特效系統接在一起，只少了 GPU。 */
function rig() {
  const physics = new Physics();
  const bus = new EventBus<GameEvents>();
  addWall(physics, { x: 0, y: -0.5, z: 0 }, { x: 60, y: 0.5, z: 60 });
  physics.syncQueries();
  const stats = createPlayerStats({ movement: defaultMovementConfig(), health: defaultPlayerHealthConfig() });
  const eye = new THREE.Vector3(0, 1.65, 0);
  const feet = new THREE.Vector3();
  const frame = createInputFrame();
  frame.pitch = -0.2;
  const items: { grenade: ModuleItem | null; overdrive: ModuleItem | null } = { grenade: null, overdrive: null };
  const ballistics = new Ballistics({ physics, bus, getPlayerCenter: (out) => Object.assign(out, eye), applyPlayerImpulse: () => undefined, getSelfTarget: () => null });
  const grenades = new GrenadeSystem({ physics, ballistics, stats, bus, getFrame: () => frame, getPlayer: () => ({ eye, velocity: feet }), getItem: () => items.grenade });
  const overdrive = new OverdriveSystem({ physics, ballistics, stats, bus, getFrame: () => frame, getEye: () => eye, getItem: () => items.overdrive, weaponLevel: () => 1, grenadeLevel: () => 1, getSelf: () => null, setTimeScale: () => undefined });
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 500);
  camera.position.copy(eye);
  camera.updateMatrixWorld();
  const lights = new FxLightPool();
  const distortion = new DistortionField();
  const vfx = new VfxSystem({ camera, textures: { generateSheet: () => new Promise(() => undefined) }, lights, distortion, getBloomThreshold: () => 1 });
  vfx.textures.ready = true;
  vfx.register(RECIPES);
  const scene = new THREE.Scene();
  const fx = new SupportFx({ scene, grenades, overdrive, vfx, physics, findTargets: () => 0, camera, feet, muzzle: { muzzleWorld: (out) => out.copy(eye) }, getQuality: () => 'high', getBloomThreshold: () => 1, bus });
  const played: { id: string; radius: number | undefined }[] = [];
  const play = vfx.play.bind(vfx);
  vfx.play = (id, o) => {
    played.push({ id, radius: o?.radius });
    return play(id, o);
  };
  const step = (seconds: number, extra: () => void = () => undefined): void => {
    for (let i = Math.round(seconds / DT); i > 0; i--) {
      overdrive.step(DT / 2);
      grenades.step(DT / 2);
      overdrive.step(DT / 2);
      grenades.step(DT / 2);
      fx.render(1, { dt: DT, realDt: DT } as never);
      vfx.advance(DT);
      lights.update(DT);
      distortion.update(DT);
      extra();
    }
  };
  const equip = (slot: 'grenade' | 'overdrive', variant: string): void => void (items[slot] = generateModule({ level: 1, seed: 5, slot, variant, rarity: 'common' }));
  return { bus, grenades, overdrive, vfx, fx, lights, distortion, scene, played, step, equip };
}

describe('範圍', () => {
  it('五種手雷與軌道打擊：播放時傳進遊戲的半徑，外框就是那個半徑（差 ≤ 0.1 m）', () => {
    const r = rig();
    const blasts: { type: string; radius: number }[] = [];
    r.bus.on('weapon:explosion', (e) => blasts.push({ type: e.weaponId, radius: e.radius }));
    const check = (id: string, truth: number): void => {
      const p = r.played.find((x) => x.id === id);
      expect(p, id).toBeTruthy();
      expect(Math.abs(frameRadius(RECIPES.find((x) => x.id === id)!, p!.radius!)! - truth), id).toBeLessThanOrEqual(0.1);
    };
    for (const g of Object.values(GRENADE_TYPES)) {
      r.equip('grenade', g.id);
      r.grenades.refill();
      r.grenades.throwNow();
      r.step(5);
      expect(blasts.at(-1)!.type).toBe(`grenade:${g.id}`);
      check(g.field ? 'grenade.singularity.collapse' : `grenade.${g.id}`, blasts.at(-1)!.radius);
      if (g.field) check('grenade.singularity', g.field.radius);
    }
    r.equip('overdrive', 'orbital');
    r.overdrive.addCharge(1);
    expect(r.overdrive.activate()).toBe(true);
    r.step(4);
    const k = OVERDRIVE_TYPES.orbital!.strike!;
    check('overdrive.orbital', k.spread + k.blastRadius);
    check('overdrive.orbital.shell', k.blastRadius);
    expect(r.played.filter((x) => x.id === 'overdrive.orbital.shell')).toHaveLength(k.shells);
    expect(r.played.filter((x) => x.id === 'overdrive.orbital.next')).toHaveLength(k.shells);
  });

  it('軌道打擊的標記：環內不填色，紅色斷續線畫在同一個邊界', () => {
    const layers = layersOf('overdrive.orbital');
    expect(layers.some((l) => 'ground' in l || 'shell' in l)).toBe(false);
    expect(layers.find((l) => 'ring' in l && l.ring === 'dash')).toMatchObject({ role: 'threat', r: 1 });
  });
});

describe('視覺語言', () => {
  it('八個技能與陪襯都已轉換，驗證通過；電弧是電弧色、超載是象牙白', () => {
    const list = fxBindings().filter((b) => b.plan === 'M7-07');
    expect(list.filter((b) => b.group !== 'part')).toHaveLength(8);
    expect(validateVisualLanguage(list, true)).toEqual([]);
    expect(list.find((b) => b.id === 'grenade.arc')!.role).toBe('arc');
    expect(list.filter((b) => b.group === 'overdrive').every((b) => b.role === 'aegis')).toBe(true);
  });

  it('只有奇點往內流動', () => {
    const inward = RECIPES.filter((r) => layersOf(r.id).some((l) => ('shard' in l && l.pull) || ('flipbook' in l && (l.out ?? 0) < 0))).map((r) => r.id);
    expect(inward).toEqual(['grenade.singularity']);
  });

  it('每次最多一盞光（軌道打擊兩盞），扭曲只用在碎裂、奇點、黏性與軌道打擊', () => {
    for (const r of RECIPES) expect(layersOf(r.id).filter((l) => 'light' in l).length, r.id).toBeLessThanOrEqual(1);
    const bent = RECIPES.filter((r) => layersOf(r.id).some((l) => 'distort' in l)).map((r) => r.id);
    expect(bent.every((id) => /frag|singularity|sticky|orbital/.test(id))).toBe(true);
  });

  it('八個圖示的外形都不同，手雷的本體也各不相同', () => {
    const ids = [...Object.values(GRENADE_TYPES), ...Object.values(OVERDRIVE_TYPES)].map((x) => x.icon);
    expect(new Set(ids).size).toBe(8);
    expect(new Set(ids.map((id) => SUPPORT_ICONS[id].map((p) => p.d).join())).size).toBe(8);
    const counts = Object.values(GRENADE_MODELS).map((f) => {
      const m = f();
      return m.body.getAttribute('position').count + m.glow.getAttribute('position').count;
    });
    expect(new Set(counts).size).toBe(counts.length);
  });
});

describe('超頻的刻線', () => {
  it('第一人稱的槍：刻線併進發光條的網格（uv.x = 9），擺設用的槍沒有', () => {
    const f = new WeaponModelFactory();
    const engraved = (arms: boolean): number => {
      const m = f.create(defaultLoadout()[0]!.model, { detail: 'full', arms });
      let n = 0;
      m.root.traverse((x) => {
        if (!(x instanceof THREE.Mesh) || x.name !== 'vm:static:glow') return;
        const uv = (x.geometry as THREE.BufferGeometry).getAttribute('uv');
        for (let i = 0; i < uv.count; i++) if (uv.getX(i) === 9) n++;
      });
      m.dispose();
      return n;
    };
    expect(engraved(true)).toBeGreaterThan(200);
    expect(engraved(false)).toBe(0);
  });
});

describe('時間緩流的去飽和', () => {
  it('暖灰的亮度與原色相同', () => {
    const m = /SLOW_WARM = vec3\( ([\d.]+), ([\d.]+), ([\d.]+) \)/.exec(GLSL_SLOW)!;
    expect(0.2126 * +m[1]! + 0.7152 * +m[2]! + 0.0722 * +m[3]!).toBeCloseTo(1, 2);
  });

  it('波前先到 40 m 再掃過遠景，結束時收回到 0', () => {
    expect(slowFront(0)).toBe(0);
    expect(slowFront(SLOW_LOOK_CONFIG.open)).toBeGreaterThanOrEqual(SLOW_LOOK_CONFIG.radius);
    expect(slowFront(1.6)).toBeGreaterThan(500);
    expect(slowRecall(SLOW_LOOK_CONFIG.close)).toBe(0);
  });

  it('啟動時開、結束後與清場後歸零', () => {
    const r = rig();
    r.equip('overdrive', 'timeslow');
    r.overdrive.addCharge(1);
    r.overdrive.activate();
    r.step(1);
    expect(SLOW_LOOK.uSlow.value.x).toBeGreaterThan(0.5);
    r.step(4.5);
    expect(SLOW_LOOK.uSlow.value.x).toBe(0);
    r.overdrive.addCharge(1);
    r.overdrive.activate();
    r.step(0.5);
    r.overdrive.reset();
    r.fx.clear();
    expect(SLOW_LOOK.uSlow.value.x).toBe(0);
  });
});

describe('資源', () => {
  it('連續丟 100 顆手雷、開 20 次超載：槽位、光源、扭曲與物件都回到基準，沒有新的物件', () => {
    const r = rig();
    const objects = (): number => {
      let n = 0;
      r.scene.traverse(() => n++);
      return n;
    };
    const base = objects();
    const types = Object.keys(GRENADE_TYPES);
    const cores = Object.keys(OVERDRIVE_TYPES);
    let peak = 0;
    let runs = 0;
    for (let i = 0; i < 100; i++) {
      r.equip('grenade', types[i % types.length]!);
      r.grenades.refill();
      r.grenades.throwNow();
      if (!r.overdrive.active && runs < 20) {
        r.equip('overdrive', cores[runs++ % cores.length]!);
        r.overdrive.addCharge(1);
        r.overdrive.activate();
      }
      r.step(1.6, () => (peak = Math.max(peak, r.vfx.stats.live)));
    }
    while (runs < 20 || r.overdrive.active) {
      if (!r.overdrive.active) {
        r.equip('overdrive', cores[runs++ % cores.length]!);
        r.overdrive.addCharge(1);
        r.overdrive.activate();
      }
      r.step(1);
    }
    expect(peak).toBeGreaterThan(3);
    expect(r.grenades.stats.thrown).toBe(100);
    r.step(12);
    expect(r.vfx.stats.live).toBe(0);
    expect(Object.values(r.vfx.usage()).reduce((a, b) => a + b, 0)).toBe(0);
    expect(r.lights.active).toBe(0);
    expect(r.distortion.update(DT)).toBe(0);
    expect(objects()).toBe(base);
    r.fx.dispose();
    expect(r.scene.children).toHaveLength(0);
  }, 60000);
});

afterAll(() => {
  SLOW_LOOK.uSlow.value.x = SLOW_LOOK.uSlowFlat.value = 0;
});
