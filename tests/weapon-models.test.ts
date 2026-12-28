// M2-01 槍模：9 種原型輪廓、廠商部件組、稀有度細節、低細節版、預算、亮度定標、換稀有度只改 uniform。
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DEG2RAD } from '@/core/math';
import { MANUFACTURERS, MANUFACTURER_IDS, RARITIES, RARITY_IDS, generate, toWeaponDef } from '@/loot';
import { DAYLIGHT_LOOK, GLOW_MIN, LIT_LIMIT, NIGHT_LOOK, estimateLitLuminance, glowLuminance } from '@/world/LookProfile';
import { ALL_ARCHETYPES } from '@/weapons/archetypes';
import type { WeaponModelDef } from '@/weapons/WeaponDef';
import {
  MODEL_BUDGET,
  MODEL_STYLES,
  WEAPON_MODEL_CONFIG,
  WeaponModelFactory,
  glowIntensityFor,
  layoutWeaponModel,
  type ModelLayout,
  type ModelPart,
} from '@/weapons/WeaponModelFactory';

const meshesOf = (root: THREE.Object3D): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
};

/** 側面剪影（槍模本地 z–y 平面，1 cm 格）：不含手臂。部件以旋轉後 8 個角的外框近似。 */
function silhouette(L: ModelLayout, cell = 0.01): Set<string> {
  const cells = new Set<string>();
  const v = new THREE.Vector3();
  for (const p of L.parts) {
    if (p.mat === 'suit' || p.name.startsWith('arm')) continue;
    const [sx, sy, sz] = p.shape === 'box' ? p.size : [p.size[0] * 2, p.size[1] * 2, p.size[2]];
    const e = p.rot ? new THREE.Euler(p.rot[0] * DEG2RAD, p.rot[1] * DEG2RAD, p.rot[2] * DEG2RAD, 'YXZ') : null;
    let z0 = Infinity,
      z1 = -Infinity,
      y0 = Infinity,
      y1 = -Infinity;
    for (const a of [-0.5, 0.5])
      for (const b of [-0.5, 0.5])
        for (const c of [-0.5, 0.5]) {
          v.set(a * sx, b * sy, c * sz);
          if (e) v.applyEuler(e);
          z0 = Math.min(z0, v.z + p.pos[2]);
          z1 = Math.max(z1, v.z + p.pos[2]);
          y0 = Math.min(y0, v.y + p.pos[1]);
          y1 = Math.max(y1, v.y + p.pos[1]);
        }
    for (let z = Math.floor(z0 / cell); z <= Math.floor(z1 / cell); z++)
      for (let y = Math.floor(y0 / cell); y <= Math.floor(y1 / cell); y++) cells.add(`${z},${y}`);
  }
  return cells;
}

function iou(a: Set<string>, b: Set<string>): number {
  let inter = 0;
  for (const k of a) if (b.has(k)) inter++;
  return inter / (a.size + b.size - inter);
}

const withMaker = (m: WeaponModelDef, manufacturer: string, rarity = 'common'): WeaponModelDef => ({ ...m, manufacturer, rarity });

describe('M2-01 槍模：輪廓', () => {
  it('驗收：9 種原型的純色側面剪影兩兩不同（IoU < 0.75），各有輪廓特徵部件', () => {
    const sil = ALL_ARCHETYPES.map((d) => silhouette(layoutWeaponModel(d.model)));
    const pairs: string[] = [];
    for (let i = 0; i < sil.length; i++)
      for (let j = i + 1; j < sil.length; j++) {
        const x = iou(sil[i]!, sil[j]!);
        if (x >= 0.75) pairs.push(`${ALL_ARCHETYPES[i]!.id}~${ALL_ARCHETYPES[j]!.id} ${x.toFixed(2)}`);
      }
    expect(pairs).toEqual([]);
    const names = (id: string) => layoutWeaponModel(ALL_ARCHETYPES.find((d) => d.id === id)!.model).parts.map((p) => p.name);
    expect(names('scatter_shotgun')).toEqual(expect.arrayContaining(['tube', 'pump']));
    expect(names('hand_cannon')).toEqual(expect.arrayContaining(['hammer', 'magFlute0', 'topRib']));
    expect(names('rail_sniper')).toEqual(expect.arrayContaining(['railTop', 'railBottom', 'bipod1', 'scopeTube']));
    expect(names('plasma_launcher')).toEqual(expect.arrayContaining(['launchTube', 'shoulderRest']));
    expect(names('smg')).toEqual(expect.arrayContaining(['shroud', 'stockTop']));
    expect(names('burst_rifle')).toEqual(expect.arrayContaining(['handleBar', 'frontSightA', 'mag2']));
    expect(names('beam_gun')).toEqual(expect.arrayContaining(['emitterLens', 'fin1_0', 'conduit1']));
    expect(names('machine_gun')).toEqual(expect.arrayContaining(['spinBarrel5', 'handleBar', 'bipod1']));
    // 長度：狙擊最長、衝鋒槍與手炮最短。
    const length = (id: string) => {
      const d = ALL_ARCHETYPES.find((x) => x.id === id)!;
      const L = layoutWeaponModel(d.model);
      return L.receiverRear - L.muzzle[2];
    };
    const lens = ALL_ARCHETYPES.map((d) => length(d.id));
    expect(length('rail_sniper')).toBe(Math.max(...lens));
    expect(Math.min(length('smg'), length('hand_cannon'))).toBe(Math.min(...lens));
  });

  it('廠商部件組不蓋掉輪廓：同原型換廠商的剪影仍與自己最像', () => {
    for (const maker of MANUFACTURER_IDS) {
      const style = MODEL_STYLES[MANUFACTURERS[maker].style]!;
      const own = ALL_ARCHETYPES.map((d) => silhouette(layoutWeaponModel(withMaker(d.model, MANUFACTURERS[maker].style), style)));
      const base = ALL_ARCHETYPES.map((d) => silhouette(layoutWeaponModel(d.model)));
      own.forEach((s, i) => {
        const scores = base.map((b) => iou(s, b));
        expect(scores.indexOf(Math.max(...scores)), `${maker} ${ALL_ARCHETYPES[i]!.id}`).toBe(i);
      });
    }
  });

  it('廠商：每家有自己的部件組、材質參數與發光條位置；稀有度越高部件越多', () => {
    const ar = ALL_ARCHETYPES[0]!.model;
    const kitNames = MANUFACTURER_IDS.map((m) =>
      layoutWeaponModel(withMaker(ar, MANUFACTURERS[m].style))
        .parts.filter((p) => p.name.startsWith('kit') || p.name.startsWith('glow'))
        .map((p) => p.name)
        .join(),
    );
    expect(new Set(kitNames).size).toBe(MANUFACTURER_IDS.length);
    const rough = new Set(MANUFACTURER_IDS.map((m) => MODEL_STYLES[MANUFACTURERS[m].style]!.bodyRoughness));
    expect(rough.size).toBe(MANUFACTURER_IDS.length);
    let prev = -1;
    for (const r of RARITY_IDS) {
      const n = layoutWeaponModel(withMaker(ar, 'cyros', r)).parts.length;
      expect(n, r).toBeGreaterThan(prev);
      prev = n;
    }
  });
});

describe('M2-01 槍模：預算與低細節', () => {
  it('直接建立的地面幾何與低細節模型有相同頂點、法線及顏色', () => {
    const f = new WeaponModelFactory();
    for (const { model } of ALL_ARCHETYPES) {
      const ground = f.groundGeometry(model);
      const low = f.create(model, { detail: 'low' });
      const mesh = meshesOf(low.root)[0]!;
      expect(Object.keys(ground.attributes).sort()).toEqual(['color', 'normal', 'position']);
      for (const key of ['position', 'normal', 'color']) {
        expect(ground.getAttribute(key).array).toEqual(mesh.geometry.getAttribute(key).array);
      }
      ground.dispose();
      low.dispose();
    }
    f.dispose();
  });

  it('驗收：9 原型 × 5 廠商 × 6 稀有度：full 與 low 的網格與三角形都在 MODEL_BUDGET 內', () => {
    const f = new WeaponModelFactory();
    const over: string[] = [];
    let maxFull = 0;
    let maxLow = 0;
    for (const d of ALL_ARCHETYPES)
      for (const maker of MANUFACTURER_IDS)
        for (const rarity of RARITY_IDS) {
          const m = { ...withMaker(d.model, MANUFACTURERS[maker].style, rarity), vents: d.model.vents === true || maker === 'pulse' };
          const full = f.create(m);
          const low = f.create(m, { detail: 'low' });
          const fm = meshesOf(full.root).length;
          const lm = meshesOf(low.root);
          maxFull = Math.max(maxFull, full.triangles);
          maxLow = Math.max(maxLow, low.triangles);
          if (fm > MODEL_BUDGET.fullMeshes || full.triangles > MODEL_BUDGET.fullTriangles) over.push(`${d.id}/${maker}/${rarity} full ${fm}/${full.triangles}`);
          if (lm.length !== 1 || low.triangles > MODEL_BUDGET.lowTriangles) over.push(`${d.id}/${maker}/${rarity} low ${lm.length}/${low.triangles}`);
          expect(full.meshes).toBe(fm);
          if (lm[0]) expect(lm[0].material).toBe(f.lowMaterial);
          full.dispose();
          low.dispose();
        }
    expect(over).toEqual([]);
    // 實測最大值（紀錄用；也防止預算被悄悄吃光）。
    expect(maxFull).toBeLessThan(MODEL_BUDGET.fullTriangles);
    expect(maxLow).toBeLessThan(MODEL_BUDGET.lowTriangles);
    f.dispose();
  });

  it('過熱式有散熱鰭片材質、機槍有旋轉槍管群組（繞槍管軸）、霰彈槍有泵動群組', () => {
    const f = new WeaponModelFactory();
    const by = (id: string) => f.create(ALL_ARCHETYPES.find((d) => d.id === id)!.model);
    const beam = by('beam_gun');
    expect(beam.heatMaterial).not.toBeNull();
    expect(beam.magazine).toBeNull();
    beam.setHeat(1);
    expect(beam.heatMaterial!.emissiveIntensity).toBeCloseTo(WEAPON_MODEL_CONFIG.heatGlow, 9);
    beam.setHeat(0);
    expect(beam.heatMaterial!.emissiveIntensity).toBe(0);
    const mg = by('machine_gun');
    expect(mg.spin).not.toBeNull();
    expect([mg.spin!.position.x, mg.spin!.position.y]).toEqual([mg.muzzle.x, mg.muzzle.y]);
    expect(mg.magazine).not.toBeNull();
    expect(by('scatter_shotgun').pump).not.toBeNull();
    // PULSE 改裝：任何原型都能有鰭片，彈匣固定。
    const pulse = toWeaponDef(generate({ level: 1, seed: 4, archetype: 'assaultRifle', manufacturer: 'pulse' }));
    const pm = f.create(pulse.model);
    expect(pm.heatMaterial).not.toBeNull();
    expect(pm.magazine).toBeNull();
    f.dispose();
  });
});

describe('M2-01 槍模：稀有度色與亮度定標', () => {
  it('驗收：換稀有度色只改 uniform（材質種類與著色器參數不變）', () => {
    const f = new WeaponModelFactory();
    const base = ALL_ARCHETYPES[0]!.model;
    const sig = (m: WeaponModelDef) =>
      meshesOf(f.create(m).root)
        .map((x) => {
          const mat = x.material as THREE.Material & { vertexColors?: boolean; toneMapped?: boolean };
          return `${x.name}:${mat.type}:${mat.vertexColors}:${mat.toneMapped}:${mat.transparent}`;
        })
        .sort()
        .join('|');
    const ref = sig({ ...base, colors: { ...base.colors, glow: RARITIES.common.color } });
    for (const r of RARITY_IDS) expect(sig({ ...base, colors: { ...base.colors, glow: RARITIES[r].color } })).toBe(ref);
    // 同一把槍換色：發光材質是同一個物件。
    const m = f.create(base);
    const mat = m.glowMaterial!;
    m.setGlowColor(RARITIES.legendary.color);
    expect(m.glowMaterial).toBe(mat);
    f.dispose();
  });

  it('驗收：6 種稀有度的發光條亮度 ≥ Bloom 閾值 × 2；5 家廠商的槍身受光亮度 ≤ Bloom 閾值 × 0.7', () => {
    const threshold = DAYLIGHT_LOOK.post.bloomThreshold;
    for (const r of RARITY_IDS) {
      for (const maker of MANUFACTURER_IDS) {
        const style = MODEL_STYLES[MANUFACTURERS[maker].style]!;
        const color = new THREE.Color(RARITIES[r].color);
        const k = glowIntensityFor(color, style);
        const lum = glowLuminance(color.getHex(), k);
        expect(lum, `${r}/${maker}`).toBeGreaterThanOrEqual(threshold * GLOW_MIN);
      }
    }
    for (const look of [DAYLIGHT_LOOK, NIGHT_LOOK]) {
      const limit = look.post.bloomThreshold * LIT_LIMIT;
      for (const maker of MANUFACTURER_IDS) {
        const def = MANUFACTURERS[maker];
        const style = MODEL_STYLES[def.style]!;
        for (const [hex, metal] of [
          [def.colors.body, style.bodyMetalness],
          [def.colors.accent, style.accentMetalness],
        ] as const) {
          const lit = estimateLitLuminance(look, { color: new THREE.Color(hex).getHex(), metalness: metal });
          expect(lit, `${look.id} ${maker} ${hex}`).toBeLessThanOrEqual(limit);
        }
      }
      // M1 的 9 把範本與散熱鰭片。
      for (const d of ALL_ARCHETYPES) {
        const lit = estimateLitLuminance(look, { color: new THREE.Color(d.model.colors.body).getHex(), metalness: MODEL_STYLES.default!.bodyMetalness });
        expect(lit, `${look.id} ${d.id}`).toBeLessThanOrEqual(limit);
      }
    }
  });

  it('生成的武器槍模：廠商風格 × 稀有度色，部件只差在細節', () => {
    const f = new WeaponModelFactory();
    const a = toWeaponDef(generate({ level: 1, seed: 11, archetype: 'smg', manufacturer: 'umbra', rarity: 'common' }));
    const b = toWeaponDef(generate({ level: 1, seed: 11, archetype: 'smg', manufacturer: 'umbra', rarity: 'legendary' }));
    const pa = layoutWeaponModel(a.model).parts.filter((p: ModelPart) => !p.detail).map((p) => p.name);
    const pb = layoutWeaponModel(b.model).parts.filter((p: ModelPart) => !p.detail).map((p) => p.name);
    expect(pb).toEqual(pa);
    expect(f.create(b.model).glowMaterial!.color.r).toBeGreaterThan(1);
    f.dispose();
  });
});

describe('M2-01 viewmodel：散熱姿勢與旋轉槍管', () => {
  it('ventPose 頭尾為 0、中段側翻；spinAngleDelta 與轉速、dt 成正比', async () => {
    const { ventPose, spinAngleDelta, zeroPose } = await import('@/weapons/viewmodelMath');
    const { defaultViewmodelConfig } = await import('@/weapons/ViewmodelConfig');
    const cfg = defaultViewmodelConfig();
    expect(ventPose(0, cfg, zeroPose()).rz).toBe(0);
    expect(ventPose(1, cfg, zeroPose()).rz).toBe(0);
    expect(ventPose(0.5, cfg, zeroPose()).rz).toBeCloseTo(cfg.ventRollDeg, 9);
    expect(spinAngleDelta(0, 14, 1)).toBe(0);
    expect(spinAngleDelta(1, 14, 0.5)).toBeCloseTo(14 * Math.PI, 9);
    expect(spinAngleDelta(0.5, 14, 0.5) * 2).toBeCloseTo(spinAngleDelta(1, 14, 0.5), 12);
  });
});
