// M7-03 渲染升級：管線順序、高度霧的可讀性限制、特效光源池、遠距陰影相機、光束標記、扭曲、環境貼圖的混合、著色器改寫。
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PENDING_QUALITY_FIELDS, QUALITY_LEVELS, QUALITY_PRESETS } from '@/core/quality';
import { DistortionField, DISTORTION_CAPACITY } from '@/fx/Distortion';
import { DISTORTION_SOURCES, bindDistortionSources, heatCells } from '@/fx/distortionSources';
import { FxLightPool, FX_LIGHT_MAX_DISTANCE } from '@/fx/FxLightPool';
import { beamPlanes, LightBeams, MAX_BEAM_PLANES } from '@/fx/LightBeams';
import { describePasses } from '@/fx/PostFX';
import { envProbeSize } from '@/fx/RenderFx';
import { RENDER_FX_CONFIG } from '@/fx/RenderFxConfig';
import { renderTargetBytes } from '@/fx/renderTargets';
import { ATMOSPHERE_CONFIG, ATMOSPHERE_UNIFORM, Atmosphere, capFog, expFogAmount, heightFogAmount, totalFogAmount } from '@/world/Atmosphere';
import { largestArea, levelShare, probeHeight, probeWeight } from '@/world/EnvProbes';
import { cloudPixels, fitSunCamera } from '@/world/FarShadow';
import { validateLevelData, type LevelData, type LightGap } from '@/world/LevelData';
import { LOOK_PROFILES } from '@/world/LookProfile';
import { BIOME_LOOKS, EPIC_LOOKS } from '@/world/looks/variants';
import { PATTERNS } from '@/world/MaterialDefs';
import { generatePacked } from '@/world/Textures';
import { patchLights } from '@/world/SurfaceShader';

const LOOKS = [...new Map([...Object.values(LOOK_PROFILES), ...Object.values(BIOME_LOOKS).flat(), ...Object.values(EPIC_LOOKS).map((e) => e.look)].map((p) => [p.id, p])).values()];

describe('管線', () => {
  it('順序：主場景 → 世界效果 → 槍模 → 亮度探針 → 合成 → SMAA；低、中沒有世界效果', () => {
    expect(describePasses(QUALITY_PRESETS.ultra)).toEqual([
      'render',
      'world(contactAo+raymarch+reflection+distortion)',
      'viewmodel*',
      'probe',
      'effects(chromaticAberration+bloom+flare+toneMapping+grade+vignette)',
      'smaa',
    ]);
    for (const q of ['low', 'medium'] as const) expect(describePasses(QUALITY_PRESETS[q]).join(), q).not.toMatch(/world|flare/);
  });

  it('M7-03 的畫質欄位都已經有程式讀取', () => {
    expect(Object.values(PENDING_QUALITY_FIELDS)).not.toContain('M7-03');
    expect(QUALITY_LEVELS.map((l) => envProbeSize(QUALITY_PRESETS[l]))).toEqual([0, 0, 128, 256]);
  });

  it('扭曲的偏移上限不超過畫面寬的 1.2%，遮蔽強度不超過 0.6', () => {
    expect(RENDER_FX_CONFIG.distortionMax).toBeLessThanOrEqual(0.012);
    expect(RENDER_FX_CONFIG.aoStrength).toBeLessThanOrEqual(0.6);
  });
});

describe('大氣', () => {
  it('每個色調檔：30 m 內高度霧造成的對比下降 ≤ 15%', () => {
    expect(LOOKS.length).toBeGreaterThan(8);
    for (const p of LOOKS)
      for (const y of [p.atmosphere.fogBase, 0, 1.6, p.atmosphere.fogTop]) expect(heightFogAmount(p.atmosphere, y, y, 30), `${p.id} y=${y}`).toBeLessThanOrEqual(0.15);
  });

  it('霧量隨距離增加、隨高度減少，且不超過上限', () => {
    const a = LOOK_PROFILES.skyCity!.atmosphere;
    expect(heightFogAmount(a, 0, 0, a.fogStart)).toBe(0);
    expect(heightFogAmount(a, 0, 0, 120)).toBeGreaterThan(heightFogAmount(a, 0, 0, 60));
    expect(heightFogAmount(a, 0, 0, 120)).toBeGreaterThan(heightFogAmount(a, 40, 40, 120));
    expect(heightFogAmount({ ...a, fogDensity: 0.05 }, 0, 0, 5000)).toBeLessThanOrEqual(ATMOSPHERE_CONFIG.fogMax + 1e-9);
    expect(totalFogAmount({ fogDensity: 0.004 }, a, 60)).toBeGreaterThan(expFogAmount(0.004, 60));
  });

  it('關閉高度霧（低）時：密度 0、敵人的霧量上限不生效；中以上開啟', () => {
    const sun = { sunAzimuth: 30, sunElevation: 40, sunColor: 0xffffff };
    const at = new Atmosphere({ camera: new THREE.PerspectiveCamera(), sun });
    at.applyQuality({ volumetric: 'off' });
    expect([ATMOSPHERE_UNIFORM[2], ATMOSPHERE_UNIFORM[11]]).toEqual([0, 1]);
    at.applyQuality({ volumetric: 'height' as 'off' });
    expect(ATMOSPHERE_UNIFORM[2]).toBeGreaterThan(0);
    expect(ATMOSPHERE_UNIFORM[11]).toBeCloseTo(ATMOSPHERE_CONFIG.fogCap);
    expect(ATMOSPHERE_CONFIG.fogCap).toBeLessThanOrEqual(0.4);
    // 敵人與敵方預警只吃一部分高度霧，40 m 的剪影才留得住（著色器只在有上限的材質讀這一格）。
    expect(ATMOSPHERE_UNIFORM[16]).toBeCloseTo(ATMOSPHERE_CONFIG.fogObject);
    expect(ATMOSPHERE_CONFIG.fogObject).toBeLessThanOrEqual(0.3);
    expect(at.sunDir.length()).toBeCloseTo(1);
    at.applyQuality({ volumetric: 'off' });
  });

  it('室內：光束加強、霧降低', () => {
    let open = 0;
    const at = new Atmosphere({ camera: new THREE.PerspectiveCamera(), sun: { sunAzimuth: 0, sunElevation: 40, sunColor: 0xffffff }, openness: () => open });
    at.render(0, { dt: 0.016 } as never);
    expect(at.indoor).toBe(1);
    const inside = at.beamStrength;
    open = 1;
    at.resetIndoor();
    at.render(0, { dt: 0.016 } as never);
    expect(at.indoor).toBe(0);
    expect(inside).toBeGreaterThan(at.beamStrength);
  });

  it('three 的霧著色器帶有高度霧，所有內建材質共用同一份資料；capFog 只加定義', () => {
    expect(THREE.ShaderChunk.fog_fragment).toContain('swHeightFog');
    expect(THREE.ShaderLib.standard.uniforms.swAtmo!.value).toBe(ATMOSPHERE_UNIFORM);
    expect(THREE.UniformsUtils.clone(THREE.ShaderLib.basic.uniforms).swAtmo!.value).toBe(ATMOSPHERE_UNIFORM);
    expect(capFog(new THREE.MeshBasicMaterial()).defines!.SW_FOG_CAP).toBeTruthy();
  });
});

describe('特效光源池', () => {
  const at = { x: 0, y: 0, z: 0 };

  it('低、中兩個固定位置：只服務槍口與爆炸', () => {
    const p = new FxLightPool(2);
    expect(p.request(2, at, 0xffffff, 5, 0.1, { key: 'muzzle' })).toBe(p.lights[0]);
    expect(p.request(1, at, 0xffffff, 5, 0.1, { key: 'explosion' })).toBe(p.lights[1]);
    expect(p.request(0, at, 0xffffff, 5, 1)).toBeNull();
  });

  it('滿了時取代最不重要的；最後一個空位留給 P0；距離夾在 14 m', () => {
    const p = new FxLightPool(4);
    for (let i = 0; i < 3; i++) expect(p.request(3, at, 0xffffff, 5, 1, { distance: 99 })).not.toBeNull();
    expect(p.lights[0]!.distance).toBe(FX_LIGHT_MAX_DISTANCE);
    p.request(2, at, 0xffffff, 5, 1);
    expect(p.active).toBe(3);
    expect(p.request(0, at, 0xffffff, 5, 1)).not.toBeNull();
    expect(p.active).toBe(4);
    // P0 不會被一般特效取代。
    for (let i = 0; i < 6; i++) p.request(1, at, 0xffffff, 5, 1);
    p.update(0.01);
    expect(p.request(3, at, 0xffffff, 5, 1)).toBeNull();
  });

  it('同一個 key 沿用同一個光；時間到熄滅但仍在場景中（光源數不變）', () => {
    const p = new FxLightPool(4);
    const a = p.request(2, at, 0xffffff, 5, 0.1, { key: 'muzzle' });
    expect(p.request(2, at, 0xffffff, 5, 0.1, { key: 'muzzle' })).toBe(a);
    p.update(0.05);
    expect(a!.intensity).toBeCloseTo(2.5);
    p.update(0.1);
    expect(a!.intensity).toBe(0);
    expect(p.root.children).toHaveLength(4);
    expect([p.setCount(8), p.setCount(8), p.count]).toEqual([true, false, 8]);
  });
});

describe('遠距陰影與雲影', () => {
  it('太陽相機剛好包住關卡的八個角', () => {
    const cam = new THREE.OrthographicCamera();
    const box = new THREE.Box3(new THREE.Vector3(-60, -4, -200), new THREE.Vector3(40, 30, 20));
    for (const dir of [new THREE.Vector3(0.4, -0.7, 0.3).normalize(), new THREE.Vector3(0, -1, 0)]) {
      const texel = fitSunCamera(cam, [box], dir, 2048);
      expect(texel).toBeGreaterThan(0);
      expect(texel).toBeLessThan(0.16);
      const m = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      for (let i = 0; i < 8; i++) {
        const p = new THREE.Vector3(i & 1 ? 40 : -60, i & 2 ? 30 : -4, i & 4 ? 20 : -200).applyMatrix4(m);
        expect(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z))).toBeLessThanOrEqual(1);
      }
    }
  });

  it('雲圖：可重現、左右上下接得起來', () => {
    const n = 64;
    const a = cloudPixels(n);
    expect(a).toEqual(cloudPixels(n));
    let step = 0;
    let seam = 0;
    for (let y = 0; y < n; y++) {
      for (let x = 1; x < n; x++) step = Math.max(step, Math.abs(a[y * n + x]! - a[y * n + x - 1]!));
      seam = Math.max(seam, Math.abs(a[y * n]! - a[y * n + n - 1]!));
    }
    expect(seam).toBeLessThanOrEqual(step + 1);
  });

  it('燈光迴圈的改寫：遠距陰影只在方向光裡，沒照到的點光源跳過', () => {
    const out = patchLights(THREE.ShaderChunk.lights_fragment_begin);
    expect(out).toContain('swSunFx');
    const guard = out.indexOf('if ( any( notEqual( pointLight.color, vec3( 0.0 ) ) ) ) {');
    expect(guard).toBeGreaterThan(out.indexOf('pointLight = pointLights[ i ]'));
    expect(out.indexOf('getPointLightInfo(')).toBeGreaterThan(guard);
    expect(out).toMatch(/if \( directLight\.visible \) \{ RE_Direct[^}]+\}\s*\}\s*\}\s*#pragma unroll_loop_end/);
    expect(out.match(/if \( directLight\.visible \) \{ RE_Direct/g)).toHaveLength(1);
    expect((out.match(/\{/g) ?? []).length).toBe((out.match(/\}/g) ?? []).length);
    expect(() => patchLights('void main() {}')).toThrow();
  });
});

describe('光束標記', () => {
  const gap = (over: Partial<LightGap> = {}): LightGap => ({ pos: [0, 8, 0], size: [2, 2], ...over });

  it('關卡資料驗證開口的尺寸', () => {
    const base: LevelData = { id: 't', name: 't', version: 1, primitives: [], spawnPoints: [{ id: 's', pos: [0, 0, 0], yaw: 0 }], checkpoints: [], killVolumes: [], zones: [], labels: [] };
    const errors = (g: LightGap): string[] => validateLevelData({ ...base, lightGaps: [g] }).filter((e) => e.includes('lightGaps'));
    expect(errors(gap())).toEqual([]);
    expect(errors(gap({ size: [0, 2] }))).not.toEqual([]);
    expect(errors(gap({ length: -1 }))).not.toEqual([]);
  });

  it('依大小放 2–4 片；超過容量的略過', () => {
    expect([1, 3, 8].map((s) => beamPlanes({ size: [s, 1] }))).toEqual([2, 3, 4]);
    const b = new LightBeams();
    b.setGaps([gap(), gap({ size: [6, 6] })]);
    expect(b.count).toBe(7);
    b.setGaps(Array.from({ length: 200 }, () => gap()));
    expect(b.count).toBeLessThanOrEqual(MAX_BEAM_PLANES);
    b.setGaps([]);
    expect(b.mesh.geometry.instanceCount).toBe(0);
  });
});

describe('扭曲', () => {
  it('衝擊環到時間自己結束；沒有來源時數量為 0；超過容量略過', () => {
    const f = new DistortionField();
    f.pulse({ x: 0, y: 0, z: 0 }, 5, 1, 0.4);
    expect(f.update(0.1)).toBe(1);
    expect(f.update(0.4)).toBe(0);
    const off = f.addSource((d) => {
      for (let i = 0; i < 99; i++) d.lens({ x: i, y: 0, z: 0 }, 1, 1);
    });
    expect(f.update(0.1)).toBe(DISTORTION_CAPACITY);
    off();
    expect(f.update(0.1)).toBe(0);
  });

  it('熔融地面切成格子，中心都在範圍內', () => {
    const cells = heatCells([{ id: 'm', pos: [10, 1, -4], size: [12, 1, 5] }]);
    expect(cells).toHaveLength(2);
    for (const c of cells) expect([Math.abs(c.x - 10) < 6, c.y, c.z]).toEqual([true, 1, -4]);
  });

  it('熔融地面是唯一的持續來源；手雷與超載的扭曲寫在特效配方裡', () => {
    const f = new DistortionField();
    const camera = { position: { x: 0, y: 0, z: 0 } };
    let zones: { id: string; pos: [number, number, number]; size: [number, number, number] }[] = [];
    bindDistortionSources(f, { camera, molten: () => zones });
    expect(f.update(0.016)).toBe(0);
    zones = [{ id: 'm', pos: [4, 0, 0], size: [4, 1, 4] }];
    expect(f.update(0.016)).toBe(1);
    expect(DISTORTION_SOURCES.heatStrength).toBeLessThanOrEqual(1);
  });
});

describe('關卡環境貼圖', () => {
  it('反射用關卡、漫反射仍以室內環境為主', () => {
    expect(levelShare(0, 9)).toBe(1);
    expect(levelShare(8, 9)).toBeLessThanOrEqual(0.2);
    for (let i = 1; i < 9; i++) expect(levelShare(i, 9)).toBeLessThan(levelShare(i - 1, 9));
  });

  it('兩張的混合：在各自的位置只用自己，中間漸變；第二張選面積最大的區域', () => {
    const a = new THREE.Vector3(0, 0, 0);
    const b = new THREE.Vector3(0, 0, -100);
    expect([probeWeight(a, a, b), probeWeight(b, a, b), probeWeight(a, a, a)]).toEqual([0, 1, 0]);
    expect(probeWeight(new THREE.Vector3(0, 0, -50), a, b)).toBeCloseTo(0.5);
    expect(largestArea([])).toBeNull();
    expect(largestArea([{ pos: [0, 2, 0], size: [4, 4, 4] }, { pos: [9, 3, 9], size: [20, 6, 20] }])!.toArray()).toEqual([9, 0, 9]);
    // 低處被包住時往上找開闊的高度。
    expect(probeHeight(a, (p) => (p.y > 5 ? 0.9 : 0.1)).y).toBeGreaterThan(5);
    expect(probeHeight(a, () => 1).y).toBe(2.5);
  });
});

describe('浮雕高度圖', () => {
  it('要求時才輸出：邊長一半、用滿 0–255，其他圖層不變', () => {
    const plain = generatePacked(PATTERNS.cityPaving!, 64, 4);
    const relief = generatePacked(PATTERNS.cityPaving!, 64, 4, true);
    expect(plain.h ?? null).toBeNull();
    expect(relief.h).toHaveLength(32 * 32);
    expect([Math.min(...relief.h!), Math.max(...relief.h!)]).toEqual([0, 255]);
    expect(relief.a).toEqual(plain.a);
    expect(relief.b).toEqual(plain.b);
  });
});

describe('離屏緩衝', () => {
  it('估計值：深度貼圖與立方體的六個面都算進去', () => {
    const rt = new THREE.WebGLRenderTarget(64, 64, { format: THREE.RedFormat });
    rt.depthTexture = new THREE.DepthTexture(64, 64, THREE.UnsignedShortType);
    expect(renderTargetBytes(rt)).toBe(64 * 64 * 3);
    const cube = new THREE.WebGLCubeRenderTarget(16, { type: THREE.HalfFloatType, depthBuffer: false });
    expect(renderTargetBytes(cube)).toBe(16 * 16 * 6 * 8);
  });
});
