// 元素、防禦層與擊殺的外觀（M7-17）：死因、持續特效最多兩種、相剋的標示、連殺不疊閃光、玩家的槍還原，以及著色器的 uniform 都是有限值。
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DEATH_STYLES, OVERKILL_RATIO, deathCause, type DeathCause } from '@/ai/deathCause';
import type { Enemy } from '@/ai/Enemy';
import { ENEMY_VISUAL_STYLE, type EnemyVisuals } from '@/ai/EnemyVisuals';
import { WARDEN_UNIFORMS } from '@/ai/warden/WardenShader';
import { FROST_VEIN_ID } from '@/boss/frostVein';
import { createDamageInfo, type DamageInfo, type Damageable } from '@/combat/Damage';
import { ELEMENT_IDS } from '@/combat/DamagePipeline';
import { StatusEffects } from '@/combat/StatusEffects';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { COMBAT_FX_CONFIG, CombatFx, MAX_SUSTAINED, pickRecent } from '@/fx/CombatFx';
import { FxLightPool } from '@/fx/FxLightPool';
import { ROLE_PALETTE, roleColor } from '@/fx/language/VisualLanguage';
import { VFX_RECIPES } from '@/fx/recipes';
import { VfxSystem } from '@/fx/vfx/VfxSystem';
import { FEEDBACK_CONFIG } from '@/ui/FeedbackConfig';
import { matchOf } from '@/ui/DamageNumbers';
import { DamageNumberModel, damageNumberStyle, hitMarkerStyle } from '@/ui/feedbackMath';
import { ConfigOverrides, motionOverrides } from '@/ui/a11y/AccessibilityVisuals';
import { AFFLICTION_CONFIG, AfflictionTint, afflictionOf } from '@/weapons/afflictionTint';

const cause = (): DeathCause => ({ style: 'plain', over: false, dx: 0, dy: 0, dz: 0 });
const target = (id = 't'): Damageable => ({ id, alive: true, getCenter: (o: { x: number; y: number; z: number }) => Object.assign(o, { x: 0, y: 1, z: 0 }), applyDamage: () => undefined }) as unknown as Damageable;

function damage(o: Partial<DamageInfo>): DamageInfo {
  const d = createDamageInfo();
  Object.assign(d, { amount: 10, source: 'player', weaponId: 'test', kind: 'hitscan', layer: 'hull', distance: 5 }, o);
  Object.assign(d.point, { x: 0, y: 1, z: 0 });
  Object.assign(d.normal, { x: 0, y: 0, z: 1 });
  Object.assign(d.dir, { x: 0, y: 0, z: -1 });
  return d;
}

describe('死因', () => {
  it('元素優先，其次近戰、弱點；凍結中不管怎麼打死都碎成冰塊', () => {
    const of = (o: Partial<DamageInfo>, frozen = false): string => deathCause(damage(o), 10, 100, frozen, cause()).style;
    expect(of({})).toBe('plain');
    expect(of({ isCrit: true })).toBe('weak');
    expect(of({ kind: 'melee' })).toBe('melee');
    for (const e of ELEMENT_IDS) expect(of({ element: e, isCrit: true })).toBe(e);
    expect(of({ element: 'thermal' }, true)).toBe('cryo');
    for (const s of DEATH_STYLES) expect(VFX_RECIPES.some((r) => r.id === `kill.${s}`), s).toBe(true);
  });

  it('過度傷害：致命一擊 ≥ 最大機體 × 1.5；機體極小的敵人不算；持續傷害沒有方向', () => {
    const over = (hit: number, max: number): boolean => deathCause(damage({}), hit, max, false, cause()).over;
    expect(over(100 * OVERKILL_RATIO, 100)).toBe(true);
    expect(over(100 * OVERKILL_RATIO - 1, 100)).toBe(false);
    expect(over(500, 1)).toBe(false);
    expect(deathCause(damage({ kind: 'status', element: 'thermal' }), 5, 100, false, cause())).toMatchObject({ dx: 0, dy: 0, dz: 0 });
  });
});

function setup() {
  const bus = new EventBus<GameEvents>();
  const played: string[] = [];
  const scales = new Map<string, number>();
  const vfx = {
    play(id: string, o: { scale?: number }) {
      played.push(id);
      scales.set(id, o.scale ?? 1);
      return { alive: true, stop() { this.alive = false; }, setDrag: () => undefined };
    },
  } as unknown as VfxSystem;
  const visuals = { onShatter: null, struck: () => undefined } as unknown as EnemyVisuals;
  const status = new StatusEffects({ bus });
  const fx = new CombatFx({ bus, vfx, status, visuals, weaponFx: { tintNextHit: () => undefined }, enemies: { enemies: [] }, getCamera: () => ({ x: 0, y: 1, z: 5 }) });
  const frame = (dt = 0.1): void => fx.render(1, { dt } as never);
  return { bus, played, scales, visuals, status, fx, frame };
}

describe('命中與擊殺', () => {
  it('打到哪一層播哪一層；元素有效時放大 30%，抗性時只有灰環、沒有元素的母題', () => {
    const s = setup();
    const hit = (o: Partial<DamageInfo>): string[] => {
      s.played.length = 0;
      s.frame();
      s.bus.emit('combat:damage', damage({ target: target(), ...o }));
      return [...s.played];
    };
    expect(hit({ layer: 'shield' })).toEqual(['layer.shield']);
    const base = s.scales.get('layer.shield')!;
    expect(hit({ layer: 'shield', element: 'arc' })).toEqual(['layer.shield', 'element.arc.hit']);
    expect(s.scales.get('layer.shield')! / base).toBeCloseTo(COMBAT_FX_CONFIG.effectiveScale, 5);
    expect(hit({ layer: 'armor', element: 'arc' })).toEqual(['layer.armor', 'hit.resist']);
    expect(hit({ layer: 'armor' }), '沒有元素的子彈不標示抗性').toEqual(['layer.armor']);
    expect(hit({ isCrit: true })).toEqual(['layer.hull', 'hit.weak']);
    expect(hit({ amount: 0 }), '免疫').toEqual(['hit.block']);
    expect(hit({ isKill: true })).toEqual([]);
    expect(hit({ kind: 'status', element: 'thermal' })).toEqual([]);
    s.fx.dispose();
  });

  it('連續擊殺只閃第一次', () => {
    const s = setup();
    const enemy = { def: { movement: { radius: 0.4 } }, sizeScale: 1 } as Enemy;
    const kill = (): void => s.visuals.onShatter!(enemy, { ...cause(), style: 'thermal' }, { x: 0, y: 0, z: 0 }, 1.8);
    s.frame();
    for (let i = 0; i < 3; i++) kill();
    expect(s.played.filter((x) => x === 'kill.flash')).toHaveLength(1);
    expect(s.played.filter((x) => x === 'kill.thermal')).toHaveLength(3);
    for (let i = 0; i < 6; i++) s.frame();
    kill();
    expect(s.played.filter((x) => x === 'kill.flash')).toHaveLength(2);
    s.fx.dispose();
  });

  it('同時有四種狀態時只留最近觸發的兩種', () => {
    const out = [false, false, false, false];
    pickRecent([true, true, true, true], [4, 1, 3, 2], out);
    expect(out).toEqual([true, false, true, false]);
    pickRecent([false, true, false, true], [9, 1, 9, 2], out);
    expect(out).toEqual([false, true, false, true]);
    pickRecent([true, true, true, true], [5, 5, 5, 5], out);
    expect(out.filter(Boolean)).toHaveLength(MAX_SUSTAINED);
  });
});

describe('介面', () => {
  const n = FEEDBACK_CONFIG.numbers;
  it('相剋：有效略大、抗性縮小變灰；沒有元素不標示；擊殺的顏色優先', () => {
    expect([matchOf('arc', 'shield'), matchOf('arc', 'armor'), matchOf(null, 'armor')]).toEqual([1, -1, 0]);
    const style = (effect: number, kill = false) => damageNumberStyle(n, new DamageNumberModel(4).add(n, 0, 't', 10, false, kill, 0, 0, 0, false, 'arc', false, effect), 0.3, 10);
    const normal = style(0).scale;
    expect(style(1).scale).toBeGreaterThan(normal);
    const resist = style(-1);
    expect(resist.scale).toBeLessThan(normal);
    expect(resist.color).toBe(n.colorResist);
    expect(style(-1, true).color).toBe(n.colorKill);
  });

  it('命中標記：只有擊殺有往外擴的環', () => {
    const cfg = FEEDBACK_CONFIG.hitMarker;
    expect(hitMarkerStyle(cfg, 'hit', 0.02).ring).toBe(0);
    expect(hitMarkerStyle(cfg, 'crit', 0.02).ring).toBe(0);
    const early = hitMarkerStyle(cfg, 'kill', 0.01).ring;
    expect(early).toBeGreaterThan(0);
    expect(hitMarkerStyle(cfg, 'kill', 0.15).ring).toBeGreaterThan(early);
  });

  it('減少動態：殘骸少飛、擊殺環不外擴；還原後和原本一樣', () => {
    const h = FEEDBACK_CONFIG.hitMarker;
    const before = [ENEMY_VISUAL_STYLE.deathForce, h.killRingFrom, h.killRingTo, h.killShake];
    const o = new ConfigOverrides();
    o.apply(motionOverrides());
    expect(ENEMY_VISUAL_STYLE.deathForce).toBeLessThan(before[0]! * 0.5);
    expect(h.killRingFrom).toBe(h.killRingTo);
    o.restore();
    expect([ENEMY_VISUAL_STYLE.deathForce, h.killRingFrom, h.killRingTo, h.killShake]).toEqual(before);
  });

  it('玩家中元素傷害：槍的材質變色，時間到完全還原', () => {
    expect(afflictionOf('hazard:vent')).toBe('cryo');
    expect(afflictionOf(`${FROST_VEIN_ID}:slam`)).toBe('cryo');
    expect(afflictionOf('sentinel:rifle')).toBeNull();
    const m = new THREE.MeshStandardMaterial({ color: '#445566', emissive: '#112233', emissiveIntensity: 0.35 });
    const before = [m.color.getHex(), m.emissive.getHex(), m.emissiveIntensity];
    const bus = new EventBus<GameEvents>();
    const tint = new AfflictionTint(bus, new Map([['a', m as THREE.Material]]));
    for (const e of ELEMENT_IDS) {
      tint.hit(e);
      tint.render(1, { dt: 0.1 } as never);
      expect(m.color.getHex()).not.toBe(before[0]);
      for (let i = 0; i < Math.ceil(AFFLICTION_CONFIG.fade / 0.1) + 1; i++) tint.render(1, { dt: 0.1 } as never);
      expect([m.color.getHex(), m.emissive.getHex(), m.emissiveIntensity]).toEqual(before);
    }
    tint.dispose();
  });
});

/** uniform 裡所有的數字（貼圖除外）。 */
function numbers(v: unknown, out: number[] = []): number[] {
  if (typeof v === 'number') out.push(v);
  else if (Array.isArray(v) || ArrayBuffer.isView(v)) for (const x of v as unknown as unknown[]) numbers(x, out);
  else if (v && typeof (v as THREE.Vector4).toArray === 'function' && !(v as THREE.Texture).isTexture) numbers((v as THREE.Vector4).toArray(), out);
  return out;
}

describe('著色器的數字都是有限值', () => {
  const finite = (u: Record<string, THREE.IUniform>, name: string): void => {
    for (const [k, x] of Object.entries(u)) {
      expect(x.value, `${name}.${k}`).not.toBeUndefined();
      expect(numbers(x.value).every(Number.isFinite), `${name}.${k}`).toBe(true);
    }
  };
  it('機群與特效的 uniform、句柄貼圖與每個配方的實例資料', () => {
    finite(WARDEN_UNIFORMS, 'warden');
    const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 500);
    camera.position.set(0, 2, 12);
    camera.updateMatrixWorld();
    const vfx = new VfxSystem({ camera, textures: { generateSheet: () => new Promise(() => undefined) }, lights: new FxLightPool(), getBloomThreshold: () => 1 });
    vfx.textures.ready = true;
    vfx.register(VFX_RECIPES);
    const mine = VFX_RECIPES.filter((r) => /^(layer|hit|element|kill)\./.test(r.id));
    expect(mine.length).toBeGreaterThanOrEqual(30);
    let time = 0;
    for (const r of mine) {
      // 最差的輸入：法線是零向量、連線的兩端重疊。
      const p = { x: 1, y: 1, z: 0 };
      vfx.play(r.id, { pos: p, normal: { x: 0, y: 0, z: 0 }, scale: 1, links: [p, p] });
      for (let i = 0; i < 3; i++) vfx.render(1, { dt: 1 / 60, time: (time += 1 / 60) } as never);
      for (const [name, pool] of Object.entries(vfx.pools)) {
        const mat = pool.material as THREE.ShaderMaterial;
        finite(mat.uniforms, name);
        for (const mesh of [pool.back.mesh, pool.front.mesh])
          for (const [k, a] of Object.entries(mesh.geometry.attributes)) expect(((a as THREE.BufferAttribute).array as Float32Array).every(Number.isFinite), `${r.id} ${name}.${k}`).toBe(true);
      }
    }
    vfx.dispose();
  });

  it('角色色換掉之後，元素的顏色跟著換', () => {
    const keep = ROLE_PALETTE.colors.thermal;
    ROLE_PALETTE.colors.thermal = '#123456';
    expect(roleColor('thermal').toLowerCase()).toBe('#123456');
    ROLE_PALETTE.colors.thermal = keep;
  });
});
