// 武器超頻時的槍身刻紋（M7-07）：發光條上一段象牙白的光沿槍管流向槍口；亮著的長度 = 剩餘時間，由槍托往槍口熄滅。
// 三種超載起手時也短暫亮起。所有槍模的發光條共用同一支程式，平常強度為 0（與原本的顏色相同）。
// 第一人稱的槍另有一組機匣兩側的晶紋刻線（createEngraving），平常收掉。
// M7-18：同一支程式另外畫三樣東西，都只看共用的 uniform，不多網格也不多著色器程式：
//   傳說武器的刻線常亮（擊殺一次亮一段）、手套前臂的四色晶紋（createGloveGlyphs）、軌道狙擊的發光條在兩發之間由槍托往槍口逐格亮起。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { roleColor } from '@/fx/language/VisualLanguage';

/** 手套晶紋的順序（uGlove 的 x、y、z、w）。 */
export const GLOVE_ELEMENTS = ['arc', 'thermal', 'corrosive', 'cryo'] as const;

export const OVERCLOCK_GLOW = {
  /** 強度、剩餘比例、時間（s）、0。 */
  uOverclock: { value: new THREE.Vector4(0, 1, 0, 0) },
  uOverclockColor: { value: new THREE.Color(roleColor('aegis')) },
  /** 傳說刻線（0 = 關）、亮起的比例、時間（s）、軌道的充能 0..1（−1 = 不是軌道）。 */
  uRelic: { value: new THREE.Vector4(0, 0, 0, -1) },
  /** 手套四種晶紋的亮度（電弧、熾熱、腐蝕、極寒；0 = 暗、1 = 施放中）與顏色。 */
  uGlove: { value: new THREE.Vector4() },
  uGloveColor: { value: GLOVE_ELEMENTS.map((e) => new THREE.Color(roleColor(e))) },
};

/** 刻線的頂點以 uv.x = 9 標記：平常整片收掉，不佔畫面。 */
const ENGRAVED = 9;
/** 手套晶紋：uv.x = 20 + 2 × 第幾種 + u。 */
const GLOVE = 20;
/** 刻線分成幾段（= 傳說武器要幾次擊殺才滿）。 */
export const ENGRAVING_STEPS = 7;

/** 設定強度、剩餘比例與時間。 */
export function setOverclockGlow(intensity: number, remaining: number, time: number): void {
  OVERCLOCK_GLOW.uOverclock.value.set(intensity, remaining, time, 0);
  // 色盲模式會換角色色。
  OVERCLOCK_GLOW.uOverclockColor.value.set(roleColor('aegis'));
}

/**
 * 機匣兩側的刻線：兩條錯開的階梯線與之間的短刻痕。box = 機匣的外框（槍模本地座標）。
 * 併進槍身的發光條，不多一個網格。
 */
export function createEngraving(box: Readonly<THREE.Box3>): THREE.BufferGeometry {
  const { min, max } = box;
  const h = max.y - min.y;
  const len = max.z - min.z;
  const parts: THREE.BufferGeometry[] = [];
  const thick = 0.0026;
  const steps = ENGRAVING_STEPS;
  for (const side of [-1, 1]) {
    const x = side < 0 ? min.x - 0.0035 : max.x + 0.0035;
    const bar = (y: number, z: number, height: number, length: number): void => void parts.push(new THREE.PlaneGeometry(length, height).rotateY((side * Math.PI) / 2).translate(x, y, z).toNonIndexed());
    const y = (i: number): number => min.y + h * (i % 2 ? 0.6 : 0.74);
    for (let i = 0; i < steps; i++) {
      const z = min.z + (len * (i + 0.5)) / steps;
      bar(y(i), z, thick, len / steps + thick);
      if (i > 0) bar((y(i) + y(i - 1)) / 2, min.z + (len * i) / steps, h * 0.14, thick);
      bar(y(i) - h * 0.1, z, h * 0.07, thick * 1.3);
      bar(y(i) - h * 0.1, z + len / steps / 4, h * 0.035, thick);
    }
  }
  const geometry = mergeGeometries(parts, false)!;
  for (const g of parts) g.dispose();
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setX(i, ENGRAVED);
  return geometry;
}

/** 四塊晶紋沿前臂的位置（0 = 手腕、1 = 手肘；第一人稱看得到的一段）與大小（m）。 */
const GLOVE_AT = [0.15, 0.235, 0.32, 0.405] as const;
const GLOVE_SIZE = 0.02;

/**
 * 前臂上的四塊晶紋：貼在朝上的那一面，由手腕往手肘排列。limb = 前臂的車削部件（本地 +Z 由手腕指向手肘、+Y 朝上，
 * profile = [z, 半徑]）。併進發光條，不多一個網格。
 */
export function createGloveGlyphs(limb: { profile?: readonly (readonly [number, number])[]; pos: readonly [number, number, number]; rot?: readonly [number, number, number] }): THREE.BufferGeometry {
  const prof = limb.profile ?? [];
  const z0 = prof[0]?.[0] ?? 0;
  const len = (prof.at(-1)?.[0] ?? 0) - z0;
  const radius = (z: number): number => {
    let k = 0;
    while (k < prof.length - 2 && prof[k + 1]![0] <= z) k++;
    const a = prof[k]!;
    const b = prof[k + 1]!;
    const t = b[0] > a[0] ? (z - a[0]) / (b[0] - a[0]) : 0;
    return a[1] + (b[1] - a[1]) * Math.min(1, Math.max(0, t));
  };
  const parts = GLOVE_AT.map((t, i) => {
    const z = z0 + len * t;
    const half = GLOVE_SIZE / 2;
    const y = Math.max(radius(z - half), radius(z + half)) + 0.004;
    const g = new THREE.PlaneGeometry(GLOVE_SIZE, GLOVE_SIZE).rotateX(-Math.PI / 2).translate(0, y, z).toNonIndexed();
    const uv = g.getAttribute('uv');
    for (let j = 0; j < uv.count; j++) uv.setX(j, GLOVE + i * 2 + uv.getX(j) * 0.98 + 0.01);
    return g;
  });
  const out = mergeGeometries(parts, false)!;
  for (const g of parts) g.dispose();
  const r = (limb.rot ?? [0, 0, 0]).map((d) => (d * Math.PI) / 180) as [number, number, number];
  return out.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(r[0], r[1], r[2], 'YXZ'))).translate(...limb.pos);
}

/** 晶紋的圖形（p 在 −1..1）：電弧的折線、熾熱的兩道尖角、腐蝕的水滴、極寒的六芒。 */
const GLOVE_GLSL = /* glsl */ `
float swSeg( vec2 p, vec2 a, vec2 b ) { vec2 d = b - a; return length( p - a - d * clamp( dot( p - a, d ) / dot( d, d ), 0.0, 1.0 ) ); }
float swGlyph( vec2 p, float k ) {
  if ( k < 0.5 ) return min( min( swSeg( p, vec2( 0.25, 0.75 ), vec2( -0.3, 0.05 ) ), swSeg( p, vec2( -0.3, 0.05 ), vec2( 0.3, 0.05 ) ) ), swSeg( p, vec2( 0.3, 0.05 ), vec2( -0.25, -0.75 ) ) );
  p.x = abs( p.x );
  if ( k < 1.5 ) return min( swSeg( p, vec2( 0.0, 0.7 ), vec2( 0.55, -0.1 ) ), swSeg( p, vec2( 0.0, 0.05 ), vec2( 0.55, -0.7 ) ) );
  if ( k < 2.5 ) return min( p.y < -0.1 ? abs( length( p - vec2( 0.0, -0.2 ) ) - 0.5 ) : 1.0, swSeg( p, vec2( 0.0, 0.75 ), vec2( 0.49, -0.1 ) ) );
  p.y = abs( p.y );
  return min( min( p.x + max( 0.0, p.y - 0.75 ), swSeg( p, vec2( 0.0 ), vec2( 0.65, 0.375 ) ) ), swSeg( p, vec2( 0.2, 0.5 ), vec2( 0.0, 0.3 ) ) );
}`;

/** z = [槍口端, 槍托端]（槍模本地座標；−Z 朝前）。intensity = 發光條平常的亮度倍率。 */
export function applyOverclockGlow(material: THREE.MeshBasicMaterial, z: readonly [number, number], intensity: number): void {
  const range = { value: new THREE.Vector3(z[0], 1 / Math.max(1e-3, z[1] - z[0]), intensity) };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, OVERCLOCK_GLOW, { uOverclockRange: range });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vAlong;\nvarying float vEngraved;\nvarying vec2 vGlove;\nuniform vec4 uOverclock;\nuniform vec4 uRelic;\nuniform vec3 uOverclockRange;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlong = ( position.z - uOverclockRange.x ) * uOverclockRange.y;\nvEngraved = step( 5.0, uv.x ) + step( 15.0, uv.x );\nvGlove = uv;\nif ( vEngraved > 0.5 && vEngraved < 1.5 && uOverclock.x <= 0.0 && uRelic.x <= 0.0 ) transformed = vec3( 0.0 );');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vAlong;\nvarying float vEngraved;\nvarying vec2 vGlove;\nuniform vec4 uOverclock;\nuniform vec4 uRelic;\nuniform vec4 uGlove;\nuniform vec3 uGloveColor[4];\nuniform vec3 uOverclockColor;\nuniform vec3 uOverclockRange;' + GLOVE_GLSL)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  if ( vEngraved > 1.5 ) {
    float g = ( vGlove.x - 20.0 ) * 0.5;
    float k = clamp( floor( g ), 0.0, 3.0 );
    vec2 p = vec2( fract( g ) * 2.0, vGlove.y ) * 2.0 - 1.0;
    float level = dot( uGlove, vec4( equal( vec4( k ), vec4( 0.0, 1.0, 2.0, 3.0 ) ) ) );
    vec3 tone = k < 0.5 ? uGloveColor[0] : k < 1.5 ? uGloveColor[1] : k < 2.5 ? uGloveColor[2] : uGloveColor[3];
    float line = 1.0 - smoothstep( 0.1, 0.2, swGlyph( p, k ) );
    float halo = level * 0.35 * ( 1.0 - smoothstep( 0.1, 0.8, swGlyph( p, k ) ) );
    diffuseColor.rgb = mix( vec3( 0.03, 0.034, 0.042 ), tone * ( 0.3 + level * uOverclockRange.z * 1.3 ), max( line, halo ) );
  } else {
  // 軌道：兩發之間由槍托往槍口逐格亮起。
  if ( uRelic.w >= 0.0 && vEngraved < 0.5 ) {
    float cell = floor( clamp( ( 1.0 - vAlong ) / 2.4, 0.0, 0.999 ) * 9.0 ) / 9.0;
    diffuseColor.rgb *= mix( 0.07, 1.0, step( cell, uRelic.w - 0.02 ) );
  }
  // 傳說：已亮起的段落有光慢慢流過；全滿之後整條換成象牙白、流得更快。
  if ( vEngraved > 0.5 && uRelic.x > 0.0 ) {
    float full = step( 0.999, uRelic.y );
    float lit = step( vAlong, uRelic.y - 0.01 );
    float wave = pow( 0.5 + 0.5 * sin( vAlong * 9.0 - uRelic.z * mix( 2.6, 7.0, full ) ), 3.0 );
    vec3 tone = mix( diffuseColor.rgb, uOverclockColor * uOverclockRange.z, full * 0.75 );
    diffuseColor.rgb = mix( diffuseColor.rgb * ( 0.05 + 0.1 * wave ), tone * ( 0.5 + 1.1 * wave ), lit );
  }
  if ( uOverclock.x > 0.0 ) {
    float lit = 1.0 - smoothstep( uOverclock.y - 0.03, uOverclock.y + 0.03, vAlong );
    float wave = pow( 0.5 + 0.5 * sin( vAlong * 14.0 + uOverclock.z * 16.0 ), 3.0 );
    vec3 on = uOverclockColor * uOverclockRange.z * ( 0.55 + 1.5 * wave );
    vec3 off = vEngraved > 0.5 ? vec3( 0.004, 0.005, 0.007 ) : diffuseColor.rgb;
    diffuseColor.rgb = mix( off, mix( off * 0.25, on, lit ), uOverclock.x );
  }
  }`,
      );
  };
  material.customProgramCacheKey = () => 'overclock';
}
