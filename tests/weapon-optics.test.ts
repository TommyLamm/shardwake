// M6-02 瞄具：每種原型一具、開鏡視線淨空（對實際幾何做射線檢查）、分劃對準畫面中央、幾何的繞行與屬性。
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DEG2RAD } from '@/core/math';
import { MANUFACTURERS, MANUFACTURER_IDS, RARITY_IDS } from '@/loot';
import { formatZoom } from '@/ui/ScopeOverlay';
import { ALL_ARCHETYPES } from '@/weapons/archetypes';
import { insetPolygon, partGeometry, regularPolygon, roundedRect, type ModelPart } from '@/weapons/modelParts';
import { RETICLE_STYLES, RETICLES } from '@/weapons/weaponOptics';
import { createReticleMaterial } from '@/weapons/reticleMaterial';
import { VIEWMODEL_CONFIG } from '@/weapons/ViewmodelConfig';
import type { WeaponModelDef } from '@/weapons/WeaponDef';
import { WeaponModelFactory, layoutWeaponModel } from '@/weapons/WeaponModelFactory';

/** 開鏡時眼睛的位置（槍模本地）。 */
function eyeOf(m: WeaponModelDef, sight: readonly number[]): THREE.Vector3 {
  const o = m.adsOffset ?? [0, 0, 0];
  return new THREE.Vector3(sight[0]! - o[0], sight[1]! - o[1], sight[2]! + VIEWMODEL_CONFIG.eyeReliefReflex + o[2]);
}

/** 以三角形求交，回傳擋住這條視線的部件名稱。 */
function blockers(parts: readonly ModelPart[], eye: THREE.Vector3, dirs: readonly THREE.Vector3[]): string[] {
  const out = new Set<string>();
  const [a, b, c, hit] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const ray = new THREE.Ray();
  for (const p of parts) {
    if (p.mat === 'reticle') continue;
    const g = partGeometry(p, { segments: 16 });
    g.computeBoundingSphere();
    const pos = g.getAttribute('position');
    for (const d of dirs) {
      ray.set(eye, d);
      if (!ray.intersectsSphere(g.boundingSphere!)) continue;
      for (let i = 0; i < pos.count; i += 3) {
        if (ray.intersectTriangle(a.fromBufferAttribute(pos, i), b.fromBufferAttribute(pos, i + 1), c.fromBufferAttribute(pos, i + 2), false, hit)) {
          out.add(p.name);
          break;
        }
      }
    }
    g.dispose();
  }
  return [...out];
}

/** 圓錐內的視線（中心 + 兩圈）。 */
function cone(halfDeg: number): THREE.Vector3[] {
  const dirs = [new THREE.Vector3(0, 0, -1)];
  for (const k of [0.5, 1])
    for (let i = 0; i < 12; i++) {
      const t = (i / 12) * Math.PI * 2;
      const r = Math.tan(halfDeg * k * DEG2RAD);
      dirs.push(new THREE.Vector3(Math.cos(t) * r, Math.sin(t) * r, -1).normalize());
    }
  return dirs;
}

describe('M6-02 瞄具', () => {
  it('9 種原型都有瞄具，分劃樣式兩兩不同', () => {
    const styles = ALL_ARCHETYPES.map((d) => layoutWeaponModel(d.model).reticle?.style ?? d.model.optic);
    expect(new Set(styles).size).toBe(ALL_ARCHETYPES.length);
    expect(new Set(Object.values(RETICLES).map((r) => r.style)).size).toBe(RETICLE_STYLES.length);
    // 瞄具窗框的外形也不同（部件名稱或輪廓頂點數）。
    const frames = ALL_ARCHETYPES.map((d) => {
      const parts = layoutWeaponModel(d.model).parts.filter((p) => /^(reflex|scope|ring|tube|prism|leaf|hex|wide)/.test(p.name));
      return parts.map((p) => p.name).join();
    });
    expect(new Set(frames).size).toBe(ALL_ARCHETYPES.length);
  });

  it('驗收：開鏡視線 ±2.2° 內沒有任何部件（9 原型 × 5 廠商 × 最少與最多細節，含過熱式改裝與手臂）', () => {
    const dirs = cone(2.2);
    const blocked: string[] = [];
    for (const d of ALL_ARCHETYPES) {
      if (d.model.optic === 'scope') continue;
      for (const maker of MANUFACTURER_IDS)
        for (const rarity of [RARITY_IDS[0]!, RARITY_IDS.at(-1)!]) {
          const m: WeaponModelDef = { ...d.model, manufacturer: MANUFACTURERS[maker].style, rarity, vents: d.model.vents === true || maker === 'pulse' };
          const L = layoutWeaponModel(m);
          const hit = blockers(L.parts, eyeOf(m, L.sight), dirs);
          if (hit.length) blocked.push(`${d.id}/${maker}/${rarity}: ${hit.join()}`);
        }
    }
    expect(blocked).toEqual([]);
  });

  it('眼睛到瞄具之間（鏡片中心 ±4°）也沒有部件：機匣、擊錘與調整鈕都在視線以下', () => {
    const blocked: string[] = [];
    for (const d of ALL_ARCHETYPES) {
      if (d.model.optic === 'scope') continue;
      const L = layoutWeaponModel(d.model);
      const near = L.parts.filter((p) => p.pos[2] > L.sight[2] + 0.02 && !p.name.startsWith('prism') && p.name !== 'reflexFrame');
      const hit = blockers(near, eyeOf(d.model, L.sight), cone(4));
      if (hit.length) blocked.push(`${d.id}: ${hit.join()}`);
    }
    expect(blocked).toEqual([]);
  });

  it('分劃材質：共用同一個程式（只換 uniform），不寫深度；同樣式的槍共用材質', () => {
    const mats = Object.values(RETICLES).map((r) => createReticleMaterial(r));
    expect(new Set(mats.map((m) => m.fragmentShader)).size).toBe(1);
    expect(new Set(mats.map((m) => m.uniforms.uStyle!.value)).size).toBe(mats.length);
    for (const m of mats) expect([m.transparent, m.depthWrite]).toEqual([true, false]);
    const f = new WeaponModelFactory();
    const rifle = ALL_ARCHETYPES[0]!.model;
    f.create(rifle);
    f.create({ ...rifle, rarity: 'legendary' });
    expect([...f.materials.keys()].filter((k) => k.startsWith('reticle:'))).toHaveLength(1);
    f.dispose();
  });

  it('倍率文字', () => {
    expect(formatZoom(4)).toBe('×4');
    expect(formatZoom(1.3 * 1.2)).toBe('×1.6');
  });
});

describe('M6-02 部件幾何', () => {
  /** 封閉幾何的有號體積（繞行一致且朝外 → 正值）。 */
  function volume(g: THREE.BufferGeometry): number {
    const p = g.getAttribute('position');
    let v = 0;
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < p.count; i += 3) v += a.fromBufferAttribute(p, i).dot(b.fromBufferAttribute(p, i + 1).cross(c.fromBufferAttribute(p, i + 2))) / 6;
    return v;
  }

  it('所有部件都是封閉、朝外的（體積為正）且法線與繞行一致；屬性齊全可合併', () => {
    const bad: string[] = [];
    const [a, b, c, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (const d of ALL_ARCHETYPES)
      for (const p of layoutWeaponModel({ ...d.model, manufacturer: 'scrapworks', rarity: 'prototype' }).parts) {
        const g = partGeometry(p, { segments: 12 });
        expect(Object.keys(g.attributes).sort()).toEqual(['normal', 'position', 'swBox', 'swHalf', 'uv']);
        const pos = g.getAttribute('position');
        const nrm = g.getAttribute('normal');
        for (const v of pos.array) if (!Number.isFinite(v)) bad.push(`${d.id}/${p.name} 非有限值`);
        for (let i = 0; i < pos.count; i += 3) {
          a.fromBufferAttribute(pos, i);
          n.crossVectors(b.fromBufferAttribute(pos, i + 1).sub(a), c.fromBufferAttribute(pos, i + 2).sub(a));
          if (n.lengthSq() > 1e-20 && n.normalize().dot(a.fromBufferAttribute(nrm, i)) < 0.2) {
            bad.push(`${d.id}/${p.name} 法線與繞行相反`);
            break;
          }
        }
        // 開口的車削件（槍口罩、環）與薄片不檢查體積。
        if (p.shape !== 'pane' && p.shape !== 'lathe' && volume(g) <= 0) bad.push(`${d.id}/${p.name} 體積 ${volume(g)}`);
        g.dispose();
      }
    expect([...new Set(bad)]).toEqual([]);
  });

  it('多邊形工具：圓角矩形逆時針、內縮後仍在原形內', () => {
    const area = (p: readonly (readonly [number, number])[]) => p.reduce((s, [x, y], i) => s + (x * p[(i + 1) % p.length]![1] - p[(i + 1) % p.length]![0] * y) / 2, 0);
    const rr = roundedRect(0.05, 0.04, 0.008);
    expect(area(rr)).toBeGreaterThan(0);
    expect(area(rr)).toBeLessThan(0.05 * 0.04);
    expect(area(insetPolygon(rr, 0.003))).toBeLessThan(area(rr));
    // 正六邊形內縮 d：邊心距少 d。
    const hex = insetPolygon(regularPolygon(1, 6), 0.1);
    expect(Math.hypot(...hex[0]!)).toBeCloseTo((Math.sqrt(3) / 2 - 0.1) / (Math.sqrt(3) / 2), 9);
  });
});
