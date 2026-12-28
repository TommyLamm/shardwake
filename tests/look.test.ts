// M2-00 明亮的未來風格：色調檔、亮度定標估算、HUD 可讀性、畫面亮度設定、亮度統計。
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  DAYLIGHT_LOOK,
  estimateLitLuminance,
  GLOW_MIN,
  glowLuminance,
  LIT_LIMIT,
  LOOK_PROFILES,
  NIGHT_LOOK,
  validateLookProfile,
  type LookProfile,
} from '@/world/LookProfile';
import { LEVEL_MATERIALS, PATTERNS } from '@/world/MaterialDefs';
import { LIGHTING_CONFIG } from '@/world/Lighting';
import { SKY_CONFIG } from '@/world/Sky';
import { POSTFX_CONFIG, exposureFromEv } from '@/fx/PostFX';
import { HOLO_CONFIG } from '@/world/HoloBoards';
import { luminanceStats } from '@/fx/LuminanceProbe';
import { applyHudPalette, contrastOnWhite, contrastRatio, HUD_PALETTE, hudCssVariables, hudTextColors, parseHex } from '@/ui/readability';
import { FEEDBACK_CONFIG } from '@/ui/FeedbackConfig';
import { defaultSettings, parseSettings, SETTINGS_SCHEMA } from '@/core/Settings';

const ctx = { materials: LEVEL_MATERIALS, patterns: PATTERNS };

type Def = { kind?: string; color: number; emissive?: number; emissiveIntensity?: number; pattern?: string; metalness?: number };

/** 套用色調檔的材質覆寫後的定義。 */
function materialsOf(p: LookProfile): Record<string, Def> {
  const out: Record<string, Def> = {};
  for (const [id, def] of Object.entries(LEVEL_MATERIALS as unknown as Record<string, Def>)) out[id] = { ...def, ...(p.materials[id] ?? {}) };
  return out;
}

/** 警示條紋的底色來自圖樣（colorA／colorB），不是材質顏色。 */
function albedoColor(p: LookProfile, def: Def): number {
  const pat = def.pattern ? { ...(PATTERNS as unknown as Record<string, Record<string, unknown>>)[def.pattern], ...((p.patterns as Record<string, object>)[def.pattern] ?? {}) } : null;
  if (pat && pat.kind === 'hazard') return pat.colorA as number;
  return def.color;
}

/** 圖樣的最亮底色（0–1，乘在材質底色上）。 */
function brightestAlbedo(p: LookProfile, patternId: string | undefined): number {
  if (!patternId) return 1;
  const base = { ...(PATTERNS as unknown as Record<string, Record<string, unknown>>)[patternId], ...((p.patterns as Record<string, object>)[patternId] ?? {}) };
  const b = typeof base.base === 'number' ? base.base : 1;
  const v = typeof base.variation === 'number' ? base.variation : 0;
  return Math.min(1, b + v);
}

describe('色調檔', () => {
  it('晴空與夜間：欄位完整、數值在範圍內、材質與圖樣 id 存在、沒有新增發光', () => {
    for (const p of Object.values(LOOK_PROFILES)) expect(validateLookProfile(p, ctx), p.id).toEqual([]);
    expect(Object.keys(LOOK_PROFILES)).toEqual(['daylight', 'night', 'station', 'skyCity']);
  });

  it('驗證會抓出缺欄位、超出範圍與新增發光', () => {
    const bad = {
      ...DAYLIGHT_LOOK,
      post: { ...DAYLIGHT_LOOK.post, exposure: 99 },
      lighting: { ...DAYLIGHT_LOOK.lighting, sunIntensity: undefined as unknown as number },
      materials: { grate: { emissive: 0xff0000 }, nope: { color: 1 } },
    } satisfies LookProfile;
    const errors = validateLookProfile(bad, ctx);
    expect(errors.some((e) => e.includes('post.exposure'))).toBe(true);
    expect(errors.some((e) => e.includes('lighting.sunIntensity'))).toBe(true);
    expect(errors.some((e) => e.includes('materials.grate') && e.includes('發光'))).toBe(true);
    expect(errors.some((e) => e.includes('materials.nope'))).toBe(true);
  });

  it('模組預設值就是晴空（啟動不需要先套色調檔）', () => {
    expect(LIGHTING_CONFIG).toMatchObject(DAYLIGHT_LOOK.lighting);
    expect(SKY_CONFIG).toMatchObject(DAYLIGHT_LOOK.sky);
    expect(POSTFX_CONFIG).toMatchObject(DAYLIGHT_LOOK.post);
    expect(HOLO_CONFIG).toMatchObject(DAYLIGHT_LOOK.holo);
  });

  it('夜間保留 M1-09 的燈光、後處理與底色（對照用；M6-03 起地面沒有發光線）', () => {
    expect(NIGHT_LOOK.lighting).toEqual({
      hemiSky: 0x8a96d8,
      hemiGround: 0x22183a,
      hemiIntensity: 1.1,
      sunColor: 0xdce6ff,
      sunIntensity: 2.4,
      sunAzimuth: 215,
      sunElevation: 52,
    });
    expect(NIGHT_LOOK.post).toMatchObject({ exposure: 1, bloomIntensity: 1.1, bloomThreshold: 0.8, vignetteDarkness: 0.55 });
    expect(NIGHT_LOOK.sky).toMatchObject({ zenith: 0x050a1e, horizon: 0x3a1f5c, intensity: 1, sunDiscIntensity: 0, planetStrength: 0, beltStrength: 0 });
    expect(NIGHT_LOOK.materials.floor).toMatchObject({ color: 0x4a5464 });
    expect(NIGHT_LOOK.fx.rim).toBe(0);
  });

  it('兩個色調檔都覆寫同一組材質與圖樣欄位以外的東西時，切換回來能完整還原（覆寫鍵都是材質表裡的發光材質不新增）', () => {
    for (const p of Object.values(LOOK_PROFILES)) {
      for (const [id, look] of Object.entries(p.materials)) {
        const base = (LEVEL_MATERIALS as unknown as Record<string, Def>)[id]!;
        if (look.emissive !== undefined) expect(base.emissive !== undefined || base.kind === 'glow', id).toBe(true);
      }
    }
  });
});

describe('亮度定標（估算；實際畫面用 npm run look -- --calibrate 量測）', () => {
  for (const p of Object.values(LOOK_PROFILES)) {
    it(`${p.label}：受光最亮的底色正對太陽 < Bloom 閾值 × ${LIT_LIMIT}`, () => {
      const limit = p.post.bloomThreshold * LIT_LIMIT;
      for (const [id, def] of Object.entries(materialsOf(p))) {
        if ((def.kind ?? 'standard') !== 'standard') continue;
        // 最壞情況：金屬度 0（全部漫射）。
        const lit = estimateLitLuminance(p, { ...def, color: albedoColor(p, def), metalness: 0 }, brightestAlbedo(p, def.pattern));
        expect(lit, `${p.id}.${id} = ${lit.toFixed(3)}`).toBeLessThan(limit);
      }
    });

    // 夜間是 M1-09 的對照基準（原值保留，橘色、洋紅發光條不到 2 倍），只檢查晴空與錨點站。
    it.runIf(p.id !== 'night')(`${p.label}：發光材質的亮度 ≥ Bloom 閾值 × ${GLOW_MIN}`, () => {
      const need = p.post.bloomThreshold * GLOW_MIN;
      let n = 0;
      for (const [id, def] of Object.entries(materialsOf(p))) {
        if (def.kind !== 'glow') continue;
        n++;
        const l = glowLuminance(def.color, def.emissiveIntensity ?? 1, p.glowScale);
        expect(l, `${p.id}.${id} = ${l.toFixed(3)}`).toBeGreaterThanOrEqual(need);
      }
      expect(n).toBeGreaterThan(0);
    });
  }

  it('晴空比夜間亮：天空地平線與受光地板都更亮', () => {
    const lum = (hex: number) => {
      const c = new THREE.Color(hex);
      return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    };
    expect(lum(DAYLIGHT_LOOK.sky.horizon) * DAYLIGHT_LOOK.sky.intensity).toBeGreaterThan(lum(NIGHT_LOOK.sky.horizon) * NIGHT_LOOK.sky.intensity * 4);
    const floorD = estimateLitLuminance(DAYLIGHT_LOOK, materialsOf(DAYLIGHT_LOOK).floor!, brightestAlbedo(DAYLIGHT_LOOK, 'floorPanel'));
    const floorN = estimateLitLuminance(NIGHT_LOOK, materialsOf(NIGHT_LOOK).floor!, brightestAlbedo(NIGHT_LOOK, 'floorPanel'));
    expect(floorD).toBeGreaterThan(floorN * 2);
  });
});

describe('HUD 與戰鬥回饋的可讀性', () => {
  it('HUD 主要文字色在純白背景（隔著面板底板）對比度 ≥ 4.5:1', () => {
    for (const [k, c] of Object.entries(hudTextColors())) {
      const r = contrastOnWhite(c, HUD_PALETTE.panel.rgb, HUD_PALETTE.panel.alphaTo);
      expect(r, `${k} ${c} = ${r.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    }
    for (const [k, c] of Object.entries(hudTextColors())) {
      expect(contrastOnWhite(c, HUD_PALETTE.panel.rgb, HUD_PALETTE.messageAlpha), k).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('命中標記與傷害數字的顏色在純白背景（隔著深色描邊）對比度 ≥ 4.5:1', () => {
    const colors = [
      FEEDBACK_CONFIG.hitMarker.colorHit,
      FEEDBACK_CONFIG.hitMarker.colorCrit,
      FEEDBACK_CONFIG.hitMarker.colorKill,
      FEEDBACK_CONFIG.numbers.colorNormal,
      FEEDBACK_CONFIG.numbers.colorCrit,
      FEEDBACK_CONFIG.numbers.colorKill,
    ];
    for (const c of colors) {
      const r = contrastOnWhite(c, HUD_PALETTE.outline.rgb, HUD_PALETTE.outline.alpha);
      expect(r, `${c} = ${r.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('對比度公式：黑白 21:1、同色 1:1；CSS 變數包含描邊與底板', () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrastRatio(parseHex('#39e6ff'), parseHex('#39e6ff'))).toBeCloseTo(1, 5);
    const vars = hudCssVariables();
    expect(vars['--sw-hud-outline']).toContain('rgb(0 0 0');
    expect(vars['--sw-hud-bg']).toBe('rgb(15 16 20 / 84%)');
    expect(() => parseHex('red')).toThrow();
  });
});

it('訊息色帶保留兩端淡出，底板透明度變動時重畫，讀回失敗時恢復 CSS', () => {
  const props = new Map<string, string>();
  const alphas: number[] = [];
  const context = { fillStyle: '', globalAlpha: 1, fillRect() { alphas.push(this.globalAlpha); } };
  const canvas = { getContext: () => context, toDataURL: () => 'data:image/png;base64,AA==' };
  const root = {
    style: { setProperty: props.set.bind(props), removeProperty: props.delete.bind(props) },
    dataset: {},
    ownerDocument: { createElement: () => canvas },
  } as unknown as HTMLElement;
  applyHudPalette(root);
  applyHudPalette(root);
  expect(alphas).toHaveLength(97);
  expect(alphas).toEqual([...alphas].reverse());
  expect(alphas[0]).toBeCloseTo(0.5 / 48);
  expect(alphas[48]).toBe(1);
  expect(root.dataset.messagePlate).toBe(context.fillStyle);
  expect(props.get('--sw-message-strip')).toContain('data:image/png');
  applyHudPalette(root, { ...HUD_PALETTE, messageAlpha: 0.5 });
  expect(alphas).toHaveLength(194);
  expect(context.fillStyle).toBe('rgb(15 16 20 / 50%)');
  canvas.toDataURL = () => { throw new Error('SecurityError'); };
  applyHudPalette(root);
  expect(root.dataset.messagePlate).toBeUndefined();
  expect(props.has('--sw-message-strip')).toBe(false);
  expect(props.get('--sw-hud-msg-bg')).toBe(hudCssVariables()['--sw-hud-msg-bg']);
});

describe('畫面亮度設定', () => {
  it('預設 0 EV、範圍 −1～+1；每 +1 EV 曝光加倍', () => {
    expect(defaultSettings().brightness).toBe(0);
    expect(SETTINGS_SCHEMA.brightness).toMatchObject({ min: -1, max: 1 });
    expect(exposureFromEv(0)).toBe(1);
    expect(exposureFromEv(1)).toBe(2);
    expect(exposureFromEv(-1)).toBe(0.5);
  });

  it('舊設定（沒有 brightness）補上預設值，其他欄位保留', () => {
    const old = defaultSettings() as unknown as Record<string, unknown>;
    delete old.brightness;
    old.fovHorizontal = 110;
    const parsed = parseSettings({ version: 1, values: old });
    expect(parsed.settings.brightness).toBe(0);
    expect(parsed.settings.fovHorizontal).toBe(110);
    expect(parsed.dirty).toBe(true);
    expect(parseSettings({ version: 1, values: { ...old, brightness: 7 } }).settings.brightness).toBe(1);
  });
});

describe('亮度統計（定標監看）', () => {
  it('計算超過閾值與接近閾值的比例、最亮像素與位置', () => {
    const w = 4;
    const h = 2;
    const data = new Float32Array(w * h * 4);
    const set = (x: number, y: number, v: number) => data.set([v, v, v, 1], (y * w + x) * 4);
    set(0, 0, 0.1);
    set(1, 0, 0.6);
    set(2, 0, 0.9);
    set(3, 1, 2.5);
    const s = luminanceStats(data, w, h, 0.8, 0.7);
    expect(s.pixels).toBe(8);
    expect(s.over).toBe(2);
    expect(s.overRatio).toBeCloseTo(0.25, 6);
    expect(s.nearRatio).toBeCloseTo(3 / 8, 6);
    expect(s.max).toBeCloseTo(2.5, 4);
    expect([s.maxX, s.maxY]).toEqual([3, 0]);
  });

  it('支援半浮點（Uint16）資料', () => {
    const data = new Uint16Array(4).fill(THREE.DataUtils.toHalfFloat(1));
    const s = luminanceStats(data, 1, 1, 0.8);
    expect(s.over).toBe(1);
    expect(s.max).toBeCloseTo(1, 3);
  });
});
