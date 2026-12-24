// M7-02：「極致」畫質與解析度——欄位的範圍與驗證、原生像素的繪製尺寸、設定相容、動態解析度、GPU 計時器、離屏緩衝估計。
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DYNAMIC_RESOLUTION_CONFIG as DR, DynamicResolution, TARGET_FPS_OPTIONS, targetFrameMs, type TimingSource } from '@/core/dynamicResolution';
import { BUFFER_SCALES, PENDING_QUALITY_FIELDS, QUALITY_LEVELS, QUALITY_PRESETS, effectiveQuality, resolveQualityPreset } from '@/core/quality';
import { parseSettings } from '@/core/Settings';
import { Viewport } from '@/core/Viewport';
import { GpuTimer, type GpuTimerGl } from '@/fx/GpuTimer';
import { collectRenderTargets, offscreenUsage, renderTargetBytes } from '@/fx/renderTargets';
import { QUALITY_PANEL } from '@/fx/VisualPanel';
import { optionLabel } from '@/ui/menu/settingsPages';

const AUTO = { renderScale: 'auto', shadows: 'auto', bloom: 'auto' };

describe('極致畫質的欄位', () => {
  it('每一級的值都在範圍內：解析後不變', () => {
    for (const level of QUALITY_LEVELS) expect(resolveQualityPreset(level), level).toEqual(QUALITY_PRESETS[level]);
  });

  it('低、中、高的像素比上限維持 1，極致為 2', () => {
    expect(QUALITY_LEVELS.map((l) => QUALITY_PRESETS[l].pixelRatioCap)).toEqual([1, 1, 1, 2]);
  });

  it('不合法的值會被夾住或改用安全值', () => {
    const bad = {
      ...QUALITY_PRESETS.ultra,
      pixelRatioCap: 9,
      farShadow: 1500,
      contactAo: 'x' as 'off',
      volumetric: 'fog' as 'off',
      fxLights: 40,
      distortion: 0.4,
      reflection: Number.NaN,
      decorDensity: -1,
      statueDetail: 7,
      particleScale: 0,
    };
    expect(resolveQualityPreset('ultra', { ...QUALITY_PRESETS, ultra: bad })).toMatchObject({
      pixelRatioCap: 4,
      farShadow: 2048,
      contactAo: 'off',
      volumetric: 'off',
      fxLights: 8,
      distortion: 0.5,
      reflection: 0,
      decorDensity: 0,
      statueDetail: 2,
      particleScale: 0.1,
    });
    expect(BUFFER_SCALES).toContain(QUALITY_PRESETS.ultra.reflection);
  });

  it('調參面板涵蓋每個欄位，還沒做的欄位標出計畫', () => {
    expect(Object.keys(QUALITY_PANEL).sort()).toEqual(Object.keys(QUALITY_PRESETS.high).sort());
    for (const [key, plan] of Object.entries(PENDING_QUALITY_FIELDS)) expect(QUALITY_PANEL[key as 'farShadow']!.label).toContain(plan);
  });

  it('解析度設定只改像素比上限', () => {
    const cap = (quality: string, resolution: string): number => effectiveQuality({ quality, resolution, ...AUTO }).pixelRatioCap;
    expect([cap('high', 'auto'), cap('ultra', 'auto')]).toEqual([1, 2]);
    expect([cap('high', 'native'), cap('ultra', 'native')]).toEqual([4, 4]);
    expect([cap('high', 'saver'), cap('ultra', 'saver')]).toEqual([1, 1]);
    expect(effectiveQuality({ quality: 'ultra', resolution: 'native', ...AUTO })).toEqual({ ...QUALITY_PRESETS.ultra, pixelRatioCap: 4 });
  });
});

describe('設定相容', () => {
  it('舊設定沒有新欄位：補上預設，其他值不變', () => {
    const p = parseSettings({ version: 1, values: { quality: 'medium', sensitivity: 4 } });
    expect(p.settings).toMatchObject({ quality: 'medium', sensitivity: 4, resolution: 'auto', targetFps: 'off' });
  });

  it('不認得的畫質（之後的版本新增）退回「高」，其他欄位保留——和舊版讀到 ultra 的行為相同', () => {
    const p = parseSettings({ version: 1, values: { quality: 'beyond', sensitivity: 4, fovHorizontal: 110 } });
    expect(p.settings).toMatchObject({ quality: 'high', sensitivity: 4, fovHorizontal: 110 });
  });

  it('同一個值在不同設定可以有不同文字', () => {
    expect(optionLabel('resolution', 'auto')).toBe('自動');
    expect(optionLabel('renderScale', 'auto')).toBe('跟隨畫質');
    expect(optionLabel('quality', 'ultra')).toBe('極致');
    expect(optionLabel('targetFps', '120')).toBe('120 FPS');
  });
});

describe('原生解析度的繪製尺寸', () => {
  function viewport(cssW: number, cssH: number, dpr: number, cap: number): Viewport {
    return new Viewport({
      container: { clientWidth: cssW, clientHeight: cssH } as HTMLElement,
      renderer: { setPixelRatio() {}, setSize() {} },
      config: { maxPixelRatio: 4 },
      pixelRatioCap: cap,
      createObserver: () => ({ observe() {}, disconnect() {} }),
      getDevicePixelRatio: () => dpr,
      win: new EventTarget(),
    });
  }

  it.each([1, 1.25, 1.5, 2])('像素比 %s：原生的繪製尺寸與 4K 實體像素差 1 px 以內', (dpr) => {
    const v = viewport(Math.round(3840 / dpr), Math.round(2160 / dpr), dpr, 4);
    const d = v.drawSize;
    expect(Math.abs(d.width - d.screenWidth)).toBeLessThanOrEqual(1);
    expect(Math.abs(d.height - d.screenHeight)).toBeLessThanOrEqual(1);
    expect(Math.abs(d.width - 3840)).toBeLessThanOrEqual(1);
    expect(Math.abs(d.height - 2160)).toBeLessThanOrEqual(1);
  });

  it('上限 1 時高 DPI 螢幕仍以 CSS 像素繪製；切換時只重新配置一次', () => {
    const v = viewport(1920, 1080, 2, 1);
    expect(v.drawSize).toMatchObject({ width: 1920, height: 1080, screenWidth: 3840, screenHeight: 2160 });
    const n = v.applyCount;
    v.setResolution(4, 0.75);
    expect(v.applyCount).toBe(n + 1);
    expect(v.drawSize).toMatchObject({ width: 2880, height: 1620 });
  });
});

describe('動態解析度', () => {
  /** 以固定的畫面時間跑幾秒；cost(scale) 回傳量到的毫秒。 */
  function run(d: DynamicResolution, seconds: number, target: number, source: TimingSource, cost: (scale: number) => number, busy = false): number[] {
    const changes: number[] = [];
    let t = 0;
    while (t < seconds) {
      const ms = cost(d.scale);
      const dt = Math.max(ms, target) / 1000;
      d.sample(source, ms);
      if (d.update(dt, target, busy)) changes.push(t);
      t += dt;
    }
    return changes;
  }

  it('設定值換成目標畫面時間', () => {
    expect(TARGET_FPS_OPTIONS.map(targetFrameMs)).toEqual([null, 1000 / 60, 1000 / 90, 1000 / 120, 1000 / 144, 1000 / 160]);
  });

  it('GPU 超標時逐階下降到跟得上為止，間隔至少 2 秒，不低於 70%', () => {
    const d = new DynamicResolution();
    const at = run(d, 30, 8, 'gpu', (s) => 10 * s * s);
    expect(d.scale).toBeCloseTo(0.85);
    for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeGreaterThanOrEqual(DR.cooldown - 0.02);
    const slow = new DynamicResolution();
    run(slow, 60, 8, 'gpu', () => 30);
    expect(slow.scale).toBeCloseTo(DR.min);
  });

  it('GPU 有 20% 以上餘裕時回升到 100%；餘裕不足時不動，不會來回跳', () => {
    const d = new DynamicResolution();
    run(d, 10, 8, 'gpu', () => 12);
    expect(d.scale).toBeLessThan(1);
    run(d, 60, 8, 'gpu', () => 5);
    expect(d.scale).toBe(1);
    const steady = new DynamicResolution();
    run(steady, 20, 8, 'gpu', (s) => 9 * s * s);
    const n = steady.changes;
    run(steady, 120, 8, 'gpu', (s) => 9 * s * s);
    expect(steady.changes).toBe(n);
  });

  it('有預警中的攻擊時不調整，結束後才調', () => {
    const d = new DynamicResolution();
    expect(run(d, 10, 8, 'gpu', () => 20, true)).toEqual([]);
    expect(run(d, 1, 8, 'gpu', () => 20, false)).toHaveLength(1);
  });

  it('偶發的一個慢畫面不會觸發', () => {
    const d = new DynamicResolution();
    let i = 0;
    run(d, 20, 8, 'gpu', () => (i++ % 100 === 0 ? 200 : 6.5));
    expect(d.changes).toBe(0);
  });

  it('只有畫面間隔時：降幾階都沒有變快就還原（瓶頸不在解析度）', () => {
    const d = new DynamicResolution();
    run(d, 15, 8, 'interval', () => 16);
    expect(d.scale).toBe(1);
  });

  it('只有畫面間隔時：達標一段時間會試著回升，撐不住就退回並拉長間隔', () => {
    const d = new DynamicResolution();
    // 垂直同步：超過更新間隔就掉到兩倍；倍率 0.8 以下才跟得上。
    const cost = (s: number): number => (s > 0.81 ? 16 : 8);
    run(d, 10, 8, 'interval', (s) => (s > 0.81 ? 12 * s : 8));
    expect(d.scale).toBeCloseTo(0.8);
    const early = run(d, 60, 8, 'interval', cost).length;
    const late = run(d, 60, 8, 'interval', cost).length;
    expect(early).toBeGreaterThan(0);
    expect(late).toBeLessThan(early);
  });

  it('reset 回到 100%', () => {
    const d = new DynamicResolution();
    run(d, 5, 8, 'gpu', () => 20);
    expect(d.reset()).toBe(true);
    expect(d.scale).toBe(1);
    expect(d.metric).toBeNull();
    expect(d.reset()).toBe(false);
  });
});

describe('GPU 計時器', () => {
  function fakeGl(supported = true) {
    const state = { ready: 0, disjoint: false, created: 0, active: null as object | null, results: new Map<object, number>(), next: 1e6 };
    const order: object[] = [];
    const gl = {
      QUERY_RESULT: 1,
      QUERY_RESULT_AVAILABLE: 2,
      getExtension: () => (supported ? {} : null),
      createQuery: () => ({ id: state.created++ }),
      deleteQuery: () => {},
      beginQuery: (_t: number, q: object) => {
        expect(state.active).toBeNull();
        state.active = q;
      },
      endQuery: () => {
        state.results.set(state.active!, state.next);
        order.push(state.active!);
        state.active = null;
      },
      getQueryParameter: (q: object, name: number) => (name === 2 ? order.indexOf(q) < state.ready : state.results.get(q)),
      getParameter: () => state.disjoint,
    };
    return { gl: gl as unknown as GpuTimerGl, state, order };
  }

  it('結果依先後交出、帶著標記，查詢物件重複使用', () => {
    const { gl, state } = fakeGl();
    const timer = new GpuTimer(gl, 2);
    const got: [number, number][] = [];
    timer.poll((ms, tag) => got.push([ms, tag]));
    expect(timer.begin()).toBe(false); // 沒有啟用
    timer.enabled = true;
    for (const tag of [1, 2]) {
      timer.tag = tag;
      state.next = tag * 2e6;
      expect(timer.begin()).toBe(true);
      expect(timer.begin()).toBe(false); // 不能巢狀
      timer.end();
    }
    expect(timer.begin()).toBe(false); // 都在等結果：略過
    state.ready = 1;
    timer.poll((ms, tag) => got.push([ms, tag]));
    expect(got).toEqual([[2, 1]]);
    expect(timer.begin()).toBe(true);
    expect(state.created).toBe(2);
  });

  it('disjoint 時丟棄結果；沒有擴充時全部不動作', () => {
    const { gl, state } = fakeGl();
    const timer = new GpuTimer(gl);
    timer.enabled = true;
    timer.begin();
    timer.end();
    state.ready = 1;
    state.disjoint = true;
    let n = 0;
    timer.poll(() => n++);
    expect([n, timer.pending]).toEqual([0, 0]);
    const none = new GpuTimer(fakeGl(false).gl);
    none.enabled = true;
    expect([none.supported, none.begin()]).toEqual([false, false]);
  });
});

describe('離屏緩衝估計', () => {
  it('找出巢狀欄位裡的 render target，不重複、不進場景；大小依格式計算', () => {
    const half = new THREE.WebGLRenderTarget(100, 10, { type: THREE.HalfFloatType });
    const r8 = new THREE.WebGLRenderTarget(100, 10, { format: THREE.RedFormat, depthBuffer: false });
    expect(renderTargetBytes(half)).toBe(1000 * (8 + 4));
    expect(renderTargetBytes(r8)).toBe(1000);
    const scene = new THREE.Scene();
    scene.userData.rt = new THREE.WebGLRenderTarget(4, 4);
    const root = { passes: [{ effect: { target: half } }, { list: [r8, half] }], scene, self: null as unknown };
    root.self = root;
    expect(collectRenderTargets([root]).size).toBe(2);
    expect(offscreenUsage([root, null])).toMatchObject({ count: 2, withinBudget: true });
  });
});
