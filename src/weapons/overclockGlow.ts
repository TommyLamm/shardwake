// 武器超頻時的槍身刻紋（M7-07）：發光條上一段象牙白的光沿槍管流向槍口；亮著的長度 = 剩餘時間，由槍托往槍口熄滅。
// 三種超載起手時也短暫亮起。所有槍模的發光條共用同一支程式，平常強度為 0（與原本的顏色相同）。
// 第一人稱的槍另有一組機匣兩側的晶紋刻線（createEngraving），平常收掉。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { roleColor } from '@/fx/language/VisualLanguage';

export const OVERCLOCK_GLOW = {
  /** 強度、剩餘比例、時間（s）、0。 */
  uOverclock: { value: new THREE.Vector4(0, 1, 0, 0) },
  uOverclockColor: { value: new THREE.Color(roleColor('aegis')) },
};

/** 刻線的頂點以 uv.x = 9 標記：平常整片收掉，不佔畫面。 */
const ENGRAVED = 9;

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
  const steps = 7;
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

/** z = [槍口端, 槍托端]（槍模本地座標；−Z 朝前）。intensity = 發光條平常的亮度倍率。 */
export function applyOverclockGlow(material: THREE.MeshBasicMaterial, z: readonly [number, number], intensity: number): void {
  const range = { value: new THREE.Vector3(z[0], 1 / Math.max(1e-3, z[1] - z[0]), intensity) };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, OVERCLOCK_GLOW, { uOverclockRange: range });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vAlong;\nvarying float vEngraved;\nuniform vec4 uOverclock;\nuniform vec3 uOverclockRange;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlong = ( position.z - uOverclockRange.x ) * uOverclockRange.y;\nvEngraved = step( 5.0, uv.x );\nif ( vEngraved > 0.5 && uOverclock.x <= 0.0 ) transformed = vec3( 0.0 );');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vAlong;\nvarying float vEngraved;\nuniform vec4 uOverclock;\nuniform vec3 uOverclockColor;\nuniform vec3 uOverclockRange;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  if ( uOverclock.x > 0.0 ) {
    float lit = 1.0 - smoothstep( uOverclock.y - 0.03, uOverclock.y + 0.03, vAlong );
    float wave = pow( 0.5 + 0.5 * sin( vAlong * 14.0 + uOverclock.z * 16.0 ), 3.0 );
    vec3 on = uOverclockColor * uOverclockRange.z * ( 0.55 + 1.5 * wave );
    vec3 off = vEngraved > 0.5 ? vec3( 0.004, 0.005, 0.007 ) : diffuseColor.rgb;
    diffuseColor.rgb = mix( off, mix( off * 0.25, on, lit ), uOverclock.x );
  }`,
      );
  };
  material.customProgramCacheKey = () => 'overclock';
}
