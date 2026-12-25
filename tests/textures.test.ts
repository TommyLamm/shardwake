// M4-01 材質與貼圖升級：種子可重現、無縫、通道打包、各畫質解析度與記憶體估計、預算、快取與釋放、
// 關卡載入／卸載後回到基準、Worker 與主執行緒結果相同（含失敗退回）、表面著色器的程式碼插入、邊緣屬性、
// 標誌字樣、半管弧長 UV、圓柱弧長 UV、側面 UV 方向。
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QUALITY_LEVELS, QUALITY_PRESETS, resolveQualityPreset, textureSettingsChanged } from '@/core/quality';
import { buildLevel, primitiveLocalGeometry, primitiveWorldGeometry } from '@/world/LevelBuilder';
import { halfPipe } from '@/world/LevelShapes';
import { DETAIL_PATTERN, LEVEL_MATERIALS, OBJECT_FINISHES, OBJECT_PATTERNS, PATTERNS, type LevelMaterialDef } from '@/world/MaterialDefs';
import { MaterialLibrary } from '@/world/Materials';
import {
  addEdgeAttributes,
  createSurfaceUniforms,
  patchSurfaceShader,
  resolveFinish,
  SURFACE_FINISH_DEFAULTS,
  SURFACE_SHARED,
  surfaceCacheKey,
  writeSurfaceUniforms,
} from '@/world/SurfaceShader';
import { handleTextureJob } from '@/world/textureJob';
import { TextureJobs, workerPoolSize } from '@/world/TextureJobs';
import {
  bumpScale,
  checkTextureBudget,
  estimateTextureMemory,
  generatePacked,
  generatePattern,
  hashBytes,
  packLayers,
  panelCode,
  periodicFbm,
  stencilInk,
  syncGenerator,
  TextureCache,
  textureBytes,
  type PatternSpec,
  sizeClassOf,
} from '@/world/Textures';
import { createTrainingGroundData } from '@/world/levels/TrainingGround';

const NEW_PATTERNS = ['wornPlate', 'ventGrille', 'pipeRun', 'concreteSlab'] as const;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('程序貼圖（M4-01）', () => {
  it('相同規格 + 種子 → 逐位元相同；換種子 → 不同', () => {
    for (const id of NEW_PATTERNS) {
      const a = generatePacked(PATTERNS[id], 64, 5);
      const b = generatePacked(PATTERNS[id], 64, 5);
      expect(hashBytes(a.a), id).toBe(hashBytes(b.a));
      expect(hashBytes(a.b!), id).toBe(hashBytes(b.b!));
      const c = generatePacked({ ...PATTERNS[id], seed: PATTERNS[id].seed + 1 } as PatternSpec, 64, 5);
      expect(hashBytes(c.a), id).not.toBe(hashBytes(a.a));
    }
    for (const spec of [DETAIL_PATTERN, ...Object.values(OBJECT_PATTERNS)] as PatternSpec[]) {
      expect(hashBytes(generatePacked(spec, 32, 5).a)).toBe(hashBytes(generatePacked(spec, 32, 5).a));
    }
  });

  it('無縫：週期 fbm 在 tile 兩側相等；新圖樣左右、上下邊緣的差異與內部相鄰像素同一量級', () => {
    for (const v of [0.1, 0.37, 0.8]) expect(periodicFbm(0, v, 6, 4, 9)).toBeCloseTo(periodicFbm(1, v, 6, 4, 9), 9);
    const s = 128;
    for (const id of NEW_PATTERNS) {
      const p = generatePacked(PATTERNS[id], s, 5);
      const lum = (x: number, y: number) => p.a[(y * s + x) * 4]!;
      let edge = 0;
      let inner = 0;
      for (let y = 0; y < s; y++) {
        edge += Math.abs(lum(0, y) - lum(s - 1, y));
        inner += Math.abs(lum(s / 2, y) - lum(s / 2 - 1, y));
      }
      for (let x = 0; x < s; x++) {
        edge += Math.abs(lum(x, 0) - lum(x, s - 1));
        inner += Math.abs(lum(x, s / 2) - lum(x, s / 2 - 1));
      }
      // 接縫、格線與發光線刻意落在 tile 邊界（兩側對稱），差異只來自雜訊。
      expect(edge / (2 * s), id).toBeLessThan(Math.max(12, (inner / (2 * s)) * 3));
    }
  });

  it('通道打包：A = albedo RGB + 粗糙度、B = 法線 XY + 金屬度 + 線性發光；細節層只有 A', () => {
    const layers = generatePattern(PATTERNS.cityFacade, 128, 10); // 立面的窗有發光遮罩
    const packed = packLayers(layers);
    for (const i of [0, 77, 512, 1023]) {
      const j = i * 4;
      expect(packed.a[j]).toBe(layers.albedo[j]);
      expect(packed.a[j + 3]).toBe(layers.surface[j + 1]);
      expect(packed.b![j]).toBe(layers.normal[j]);
      expect(packed.b![j + 1]).toBe(layers.normal[j + 1]);
      expect(packed.b![j + 2]).toBe(layers.surface[j + 2]);
      // 發光：sRGB 位元組解碼成線性（0 → 0、255 → 255、中間值變小）。
      const g = layers.glow[j]!;
      expect(packed.b![j + 3]).toBeLessThanOrEqual(g);
      if (g === 255) expect(packed.b![j + 3]).toBe(255);
      if (g === 0) expect(packed.b![j + 3]).toBe(0);
    }
    expect(packed.hasGlow).toBe(true);
    const detail = generatePacked(DETAIL_PATTERN, 32, 5);
    expect(detail.b).toBeNull();
    expect(detail.aLinear).toBe(true);
    // 法線強度隨解析度換算，斜率與 512 px 相同。
    expect(bumpScale(1024)).toBe(2);
    expect(bumpScale(256)).toBe(0.5);
  });

  it('標誌字樣：點陣字型、面板編號格式固定且可重現', () => {
    // 'C' 第一列 = 0x0e（.###.）。
    expect([0, 1, 2, 3, 4].map((x) => stencilInk('C', x, 0))).toEqual([false, true, true, true, false]);
    expect(stencilInk('C', 5, 0)).toBe(false); // 字距
    expect(stencilInk('C', 0, 7)).toBe(false); // 超出 7 列
    const code = panelCode(3, 4, 23);
    expect(code).toMatch(/^[A-Z]-\d{2}$/);
    expect(panelCode(3, 4, 23)).toBe(code);
  });
});

describe('畫質與記憶體預算（M4-01）', () => {
  it('高畫質 1024 px、最大異向過濾、細節層開；低畫質 512 px、無細節層；解析時夾住範圍', () => {
    expect(resolveQualityPreset('high')).toMatchObject({ textureSize: 1024, anisotropy: 16, detailLayer: true, textureBudgetMiB: 512 });
    expect(resolveQualityPreset('low')).toMatchObject({ textureSize: 512, detailLayer: false });
    for (const q of QUALITY_LEVELS) {
      const p = resolveQualityPreset(q);
      expect(p.textureSize).toBeGreaterThanOrEqual(256);
      expect(p.detailSize).toBeLessThanOrEqual(p.textureSize);
    }
    const table = { ...QUALITY_PRESETS, low: { ...QUALITY_PRESETS.low, textureSize: 5000, anisotropy: 99, detailSize: 3 } };
    expect(resolveQualityPreset('low', table)).toMatchObject({ textureSize: 2048, anisotropy: 16, detailSize: 128 });
    expect(textureSettingsChanged(resolveQualityPreset('high'), resolveQualityPreset('low'))).toBe(true);
    expect(textureSettingsChanged(resolveQualityPreset('high'), { ...resolveQualityPreset('high'), renderScale: 0.6 })).toBe(false);
  });

  it('記憶體估計：RGBA8 × 4/3（mipmap）；訓練場在各畫質都在預算內（高畫質 ≤ 512 MiB）', () => {
    expect(textureBytes(1024)).toBeCloseTo(1024 * 1024 * 4 * (4 / 3), 6);
    const envPatterns = new Set((Object.values(LEVEL_MATERIALS) as LevelMaterialDef[]).flatMap((d) => (d.pattern ? [d.pattern] : [])));
    const objectPatterns = new Set(Object.values(OBJECT_FINISHES).map((f) => f.pattern));
    // 每個環境與物件圖樣 2 張（打包），細節層 1 張。
    const reliefs = [...envPatterns].filter((id) => sizeClassOf(PATTERNS[id]) === 'relief').length;
    const counts = { env: (envPatterns.size - reliefs) * 2, detail: 1, object: objectPatterns.size * 2 };
    for (const q of QUALITY_LEVELS) {
      const p = resolveQualityPreset(q);
      const bytes = estimateTextureMemory(counts, { env: p.textureSize, detail: p.detailSize, object: p.objectTextureSize });
      const b = checkTextureBudget(bytes, p.textureBudgetMiB);
      expect(b.ok, `${q}：${b.mib.toFixed(1)} MiB / ${p.textureBudgetMiB}`).toBe(true);
    }
    expect(checkTextureBudget(600 * 1048576, 512)).toMatchObject({ ok: false });
    // 浮雕（M7-04）：邊長是環境貼圖的一半，另有自己的上限；一個生態區只用三張（晶紋帶、隊伍、該區紋樣），這裡算全部。
    expect(reliefs).toBe(14); // 十張浮雕＋布與雪、葉面、整面發光、水絲各一張
    for (const [q, limit] of [['high', 48], ['ultra', 160]] as const) {
      const size = resolveQualityPreset(q).textureSize / 2;
      expect(estimateTextureMemory({ relief: reliefs * (2 + 1 / 16) }, { relief: size }) / 1048576, q).toBeLessThanOrEqual(limit);
    }
  });
});

describe('TextureCache（M4-01）', () => {
  const cfg = { size: 32, tileMeters: 5, maxAnisotropy: 0 };

  it('同一規格只生成一次；多個使用者共用；全部釋放才 dispose；占位 → 正式像素', () => {
    const gen = vi.fn(syncGenerator);
    const cache = new TextureCache(cfg, 1, gen);
    const a = cache.acquire(PATTERNS.floorPanel, 'mat:floor');
    const b = cache.acquire({ ...PATTERNS.floorPanel }, 'mat:spawn');
    expect(b).toBe(a);
    expect(gen).toHaveBeenCalledTimes(1);
    expect(a.size).toBe(32);
    expect(a.a.image.width).toBe(32);
    expect(cache.owners(a).sort()).toEqual(['mat:floor', 'mat:spawn']);
    const dispose = vi.spyOn(a.a, 'dispose');
    expect(cache.release('mat:floor')).toBe(0);
    expect(dispose).not.toHaveBeenCalled();
    expect(cache.release('mat:spawn')).toBe(1);
    expect(dispose).toHaveBeenCalled();
    expect(cache.size).toBe(0);
    // 尺寸類別不同 = 不同的貼圖。
    const env = cache.acquire(PATTERNS.wornPlate, 'x', 'env');
    const obj = cache.acquire(PATTERNS.wornPlate, 'x', 'object');
    expect(obj).not.toBe(env);
    expect(obj.size).toBe(64); // 物件與細節層預設 = 環境的一半，最小 64（畫質設定會覆寫）
    cache.dispose();
  });

  it('setQuality：解析度改變時以新尺寸重新生成（同一組貼圖物件）；anisotropy 夾在顯示卡最大值', async () => {
    const gen = vi.fn(syncGenerator);
    const cache = new TextureCache(cfg, 1, gen);
    cache.setMaxAnisotropy(8);
    const t = cache.acquire(PATTERNS.deckPlate, 'a');
    const d = cache.acquire(DETAIL_PATTERN, 'b', 'detail');
    expect(cache.setQuality({ env: 64, detail: 32, object: 32, anisotropy: 16 })).toBe(true);
    await cache.whenReady();
    expect(cache.acquire(PATTERNS.deckPlate, 'a')).toBe(t);
    expect(t.size).toBe(64);
    expect(t.a.image.width).toBe(64);
    expect(d.size).toBe(32);
    expect(t.a.anisotropy).toBe(8);
    expect(cache.currentAnisotropy).toBe(8);
    expect(cache.setQuality({ env: 64, detail: 32, object: 32, anisotropy: 16 })).toBe(false);
    cache.setQuality({ anisotropy: 2 });
    expect(t.b!.anisotropy).toBe(2);
    const s = cache.stats();
    expect(s.textures).toBe(3);
    expect(s.bytes).toBe(Math.round(2 * textureBytes(64) + textureBytes(32)));
    cache.dispose();
  });

  it('非同步生成：whenReady 等待；完成前已釋放的結果丟棄', async () => {
    const jobs = new TextureJobs({ useWorker: false, sliceMs: 4, maxWorkers: 1 });
    const cache = new TextureCache(cfg, 1, (s, size, tile) => jobs.generate(s, size, tile));
    const t = cache.acquire(PATTERNS.ventGrille, 'a');
    expect(t.size).toBe(0);
    expect(cache.pendingCount).toBe(1);
    const gone = cache.acquire(PATTERNS.pipeRun, 'b');
    cache.release('b');
    await cache.whenReady();
    expect(t.size).toBe(32);
    expect(gone.size).toBe(0);
    expect(jobs.stats.maxSliceMs).toBeGreaterThan(0);
    cache.dispose();
  });
});

describe('Worker 與主執行緒（M4-01）', () => {
  it('Worker 的處理函式與主執行緒分批生成逐位元相同', async () => {
    const jobs = new TextureJobs({ useWorker: false, sliceMs: 2, maxWorkers: 1 });
    for (const spec of [PATTERNS.wornPlate, PATTERNS.concreteSlab, OBJECT_PATTERNS.gunSurface, DETAIL_PATTERN] as PatternSpec[]) {
      const reply = handleTextureJob({ id: 1, spec, size: 48, tileMeters: 5 });
      if (!reply.ok) throw new Error(reply.error);
      const main = await jobs.generateOnMain(spec, 48, 5);
      expect(hashBytes(reply.a)).toBe(hashBytes(main.a));
      expect(reply.b ? hashBytes(reply.b) : null).toBe(main.b ? hashBytes(main.b) : null);
      expect(main.via).toBe('main');
    }
  });

  it('Worker 出錯時退回主執行緒，未完成的工作照樣完成', async () => {
    vi.stubGlobal('Worker', class {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fake = {
      onmessage: null as ((e: MessageEvent) => void) | null,
      onerror: null as ((e: ErrorEvent) => void) | null,
      onmessageerror: null,
      postMessage() {
        setTimeout(() => fake.onerror?.({ message: 'boom', preventDefault() {} } as unknown as ErrorEvent), 0);
      },
      terminate: vi.fn(),
    };
    const jobs = new TextureJobs({ useWorker: true, sliceMs: 4, maxWorkers: 1 }, () => fake as unknown as Worker);
    expect(jobs.mode).toBe('worker');
    const r = await jobs.generate(PATTERNS.deckPlate, 16, 5);
    expect(r.via).toBe('main');
    expect(jobs.mode).toBe('main');
    expect(jobs.stats.workerErrors).toBe(1);
    expect(fake.terminate).toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('Worker 池大小：min(上限, CPU − 1)，至少 1', () => {
    expect(workerPoolSize(4, 16)).toBe(4);
    expect(workerPoolSize(4, 2)).toBe(1);
    expect(workerPoolSize(4, undefined)).toBe(1);
    expect(workerPoolSize(2, 8)).toBe(2);
  });
});

describe('表面著色器（M4-01）', () => {
  it('插入 MeshStandardMaterial 的著色器片段；共用一個程式快取鍵；缺片段時丟錯', () => {
    const std = THREE.ShaderLib.standard;
    const out = patchSurfaceShader(std.vertexShader, std.fragmentShader);
    expect(out.vertex).toContain('attribute vec3 swBox;');
    expect(out.vertex).toContain('vSwPos =');
    expect(out.fragment).toContain('swDetailOn');
    expect(out.fragment).not.toContain('#include <map_fragment>');
    expect(out.fragment).not.toContain('#include <normal_fragment_maps>');
    expect(out.fragment).toContain('totalEmissiveRadiance *= swG');
    expect(out.fragment).not.toContain('#include <aomap_fragment>');
    expect(out.fragment).toContain('swAoMap');
    expect(surfaceCacheKey()).toBe('sw-surface:v7');
    expect(() => patchSurfaceShader(std.vertexShader, 'void main() {}')).toThrow(/找不到/);
  });

  it('表面參數寫入 uniform：夾住範圍、物件投影、發光遮罩旗標', () => {
    const u = createSurfaceUniforms();
    writeSurfaceUniforms(u, resolveFinish({ wear: 5, variation: -1 }), { projection: 'object', uvMeters: 0.25, glowMask: false });
    expect(u.swWear.value.y).toBe(1);
    expect(u.swVar.value.y).toBe(0);
    expect(u.swUv.value.x).toBe(1);
    expect(u.swUv.value.y).toBeCloseTo(4);
    expect(u.swUv.value.w).toBe(0);
    expect(resolveFinish(undefined)).toEqual(SURFACE_FINISH_DEFAULTS);
  });

  it('邊緣屬性：盒子 = 位置與半尺寸；圓柱側面 half.x = 半徑；沒有邊緣資訊 = 0；關卡幾何都可合併', () => {
    const box = primitiveLocalGeometry({ type: 'box', material: 'floor', pos: [0, 0, 0], size: [2, 4, 6] });
    const half = box.getAttribute('swHalf');
    expect([half.getX(0), half.getY(0), half.getZ(0)]).toEqual([1, 2, 3]);
    const cyl = primitiveLocalGeometry({ type: 'cylinder', material: 'floor', pos: [0, 0, 0], size: [2, 3, 2] });
    const n = cyl.getAttribute('normal');
    const ch = cyl.getAttribute('swHalf');
    for (let i = 0; i < n.count; i++) if (Math.abs(n.getY(i)) < 0.5) expect(ch.getX(i)).toBeCloseTo(1, 5);
    const flat = addEdgeAttributes(new THREE.PlaneGeometry(1, 1), { type: 'none' });
    expect(flat.getAttribute('swHalf').getX(0)).toBe(0);
  });
});

describe('UV（M4-01）', () => {
  it('側面 u 朝面向該面時的右手邊（標誌字樣不左右顛倒）', () => {
    const geo = primitiveWorldGeometry({ type: 'box', material: 'wall', pos: [0, 1, 0], size: [2, 2, 2] }, 5);
    const pos = geo.getAttribute('position');
    const nrm = geo.getAttribute('normal');
    const uv = geo.getAttribute('uv');
    // +x 面：面向它時右手邊是 −z → u 隨 z 減少而增加。
    const pts: { z: number; u: number }[] = [];
    for (let i = 0; i < pos.count; i++) if (nrm.getX(i) > 0.9) pts.push({ z: pos.getZ(i), u: uv.getX(i) });
    const lo = pts.reduce((a, b) => (b.z < a.z ? b : a));
    const hi = pts.reduce((a, b) => (b.z > a.z ? b : a));
    expect(lo.u).toBeGreaterThan(hi.u);
  });

  it('圓柱側面用弧長：一圈的 u 範圍 = 周長 / tile', () => {
    const geo = primitiveWorldGeometry({ type: 'cylinder', material: 'wall', pos: [0, 0, 0], size: [4, 2, 4], segments: 16 }, 5);
    const nrm = geo.getAttribute('normal');
    const uv = geo.getAttribute('uv');
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < uv.count; i++) {
      if (Math.abs(nrm.getY(i)) > 0.5) continue;
      min = Math.min(min, uv.getX(i));
      max = Math.max(max, uv.getX(i));
    }
    expect(max - min).toBeCloseTo((Math.PI * 4) / 5, 5);
  });

  it('半管弧面的 UV 距離 = 3D 距離（弧長，不拉伸）', () => {
    const hp = halfPipe({ radius: 5, length: 10, segments: 16 });
    expect(hp.uvs).toHaveLength((hp.vertices.length / 3) * 2);
    const v = hp.vertices;
    const uv = hp.uvs!;
    let checked = 0;
    for (let t = 0; t < hp.indices.length; t += 3) {
      const [a, b] = [hp.indices[t]!, hp.indices[t + 1]!];
      const d3 = Math.hypot(v[a * 3]! - v[b * 3]!, v[a * 3 + 1]! - v[b * 3 + 1]!, v[a * 3 + 2]! - v[b * 3 + 2]!);
      const d2 = Math.hypot(uv[a * 2]! - uv[b * 2]!, uv[a * 2 + 1]! - uv[b * 2 + 1]!);
      if (d3 < 1e-6) continue;
      // 弧上的弦長 ≤ 弧長，16 段時差距 < 1%。
      expect(d2 / d3).toBeGreaterThan(0.99);
      expect(d2 / d3).toBeLessThan(1.02);
      checked++;
    }
    expect(checked).toBeGreaterThan(10);
  });
});

describe('材質庫（M4-01）', () => {
  const cfg = { size: 32, tileMeters: 5, maxAnisotropy: 0 };
  const makeLib = () => new MaterialLibrary({ textures: new TextureCache(cfg, 1, syncGenerator), textureConfig: cfg, maxAnisotropy: 16 });

  it('關卡載入／卸載 10 次後貼圖與材質數回到基準；共用材質保留', () => {
    const lib = makeLib();
    const shared = lib.material('glowCyan');
    const baseTextures = lib.textures.size;
    const baseMaterials = lib.all().length;
    const data = createTrainingGroundData();
    let loadedTextures = 0;
    for (let i = 0; i < 10; i++) {
      const build = buildLevel(data, { visuals: lib, skipLabels: true });
      loadedTextures = lib.textures.size;
      expect(loadedTextures).toBeGreaterThan(baseTextures);
      build.dispose();
      expect(lib.releaseOwner(data.id)).toBeGreaterThan(0);
      expect(lib.textures.size).toBe(baseTextures);
      expect(lib.all().length).toBe(baseMaterials);
    }
    expect(lib.material('glowCyan')).toBe(shared);
    expect(lib.textures.generated).toBeLessThanOrEqual(1 + 10 * loadedTextures);
    lib.dispose();
  });

  it('表面材質：打包貼圖 + 表面著色器；物件表面共用一組貼圖；畫質切換改解析度與細節層 uniform', async () => {
    const lib = makeLib();
    const floor = lib.material('floor') as THREE.MeshStandardMaterial;
    expect(MaterialLibrary.hasSurface(floor)).toBe(true);
    expect(MaterialLibrary.hasSurface(lib.material('glass'))).toBe(false);
    const gun1 = new THREE.MeshStandardMaterial();
    const gun2 = new THREE.MeshStandardMaterial();
    lib.decorate(gun1, 'gunBody', { wear: 0.2 });
    lib.decorate(gun2, 'gunBody');
    expect(gun1.map).toBe(gun2.map);
    expect(gun1.normalMap).not.toBeNull();
    expect(MaterialLibrary.hasSurface(gun1)).toBe(true);
    expect(lib.applyQuality({ ...resolveQualityPreset('low'), textureSize: 64, detailSize: 32, objectTextureSize: 32 })).toBe(true);
    await lib.whenReady();
    expect(SURFACE_SHARED.swDetailOn.value).toBe(0);
    expect((floor.map as THREE.DataTexture).image.width).toBe(64);
    expect((gun1.map as THREE.DataTexture).image.width).toBe(32);
    lib.applyQuality({ ...resolveQualityPreset('high'), textureSize: 64, detailSize: 32, objectTextureSize: 32 });
    expect(SURFACE_SHARED.swDetailOn.value).toBe(1);
    const s = lib.stats();
    expect(s.withinBudget).toBe(true);
    expect(s.decorated).toBe(2);
    expect(s.budgetMiB).toBe(512);
    lib.undecorate(gun1);
    expect(lib.stats().decorated).toBe(1);
    lib.dispose();
  });
});
