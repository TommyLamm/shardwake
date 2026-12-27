// 神軀的著色器（M7-15）：遠景著色器（便宜、解析圖樣、不受近距陰影影響）加上骨頭矩陣、裂縫、石化與壓低對比。所有神軀共用這一個程式。
import { VISTA_FRAGMENT, VISTA_VERTEX } from '@/world/vista/vistaShader';
import { TITAN_BONE_COUNT } from '@/boss/visuals/titan/titanMesh';

/** 取代一段；找不到就丟錯（遠景著色器改了，這裡要跟著改）。 */
function patch(src: string, from: string, to: string): string {
  if (!src.includes(from)) throw new Error(`titanShader：遠景著色器裡找不到「${from}」`);
  return src.replace(from, to);
}

export const TITAN_VERTEX = patch(
  patch(
    VISTA_VERTEX,
    'uniform float uTime;',
    `attribute vec2 aBone;
uniform mat4 uBones[${TITAN_BONE_COUNT}];
/* x 裂到第幾批（0–4） */
uniform vec4 uTitan;
varying float vKind;
uniform float uTime;`,
  ),
  '  vec3 n = normal;\n',
  `  vec3 n = normal;
  vKind = aBone.y;
  if (aBone.y > 0.5 && aBone.y < 4.5 && aBone.y > uTitan.x + 0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  mat4 bone = uBones[int(aBone.x + 0.5)];
  p = (bone * vec4(p, 1.0)).xyz;
  n = mat3(bone) * n;
`,
);

export const TITAN_FRAGMENT = patch(
  patch(
    patch(VISTA_FRAGMENT, 'uniform float uTime;', 'uniform float uTime;\n/* y 石化、z 往天空混多少、w 整體明暗 */\nuniform vec4 uTitan;\n/* 眼縫、裂縫、星盤的亮度 */\nuniform vec3 uLive;\nuniform vec3 uLiveColor;\n/* 星盤或晶冠的刻度光 */\nuniform vec3 uDialColor;\n/* 裂縫的光（不用訊號紅） */\nuniform vec3 uCrackColor;\nvarying float vKind;'),
    '    glow += albedo * uGlow.z;\n    albedo *= 0.3;',
    '    glow += vKind > 8.5 ? uDialColor * uLive.z : vKind > 7.5 ? uLiveColor * uLive.x : uCrackColor * uLive.y;\n    albedo *= 0.22;',
  ),
  '  /* ── 受光',
  `  float stoneY = dot(albedo, vec3(0.2126, 0.7152, 0.0722));
  albedo = mix(albedo, vec3(1.06, 1.0, 0.88) * (0.12 + stoneY * 0.95), uTitan.y);
  glow *= 1.0 - uTitan.y;
  albedo *= uTitan.w;
  /* ── 受光`,
).replace('  vec3 air = skyGradient(', '  k = 1.0 - (1.0 - k) * (1.0 - uTitan.z);\n  vec3 air = skyGradient(');
