// 遠景的著色器（M7-08）：主角、配角、群眾、碎晶、裂紋與氣氛粒子共用這一個程式（一個材質、不受近距陰影與貼圖影響，比表面著色器便宜很多）。
// - 圖樣（石縫、窗格、板縫……）在片段著色器用解析覆蓋率畫，線比一個像素細時自動淡成平均值，遠看不閃、沒有摩爾紋。
// - 大氣：依距離與高度往「同方向的天空漸層」混色（色調檔的 structureHaze*），再疊高度霧；雲海以下淡掉。
// - 動態全部在頂點著色器：繞軸旋轉（星盤環、碎晶、船）、擺動（樹冠、鎖鏈）、粒子（跟著相機循環的方盒）。uTime 停住就全部停住。
// - 亮度夾在 uLimit 以下（Bloom 閾值的 LIT_LIMIT 之內）；只有燈、熔流與史詩天候的眼縫可以超過。
import { HEIGHT_FOG_GLSL } from '@/world/Atmosphere';
import { SKY_GRADIENT_GLSL } from '@/world/skyShader';

export const VISTA_VERTEX = /* glsl */ `
attribute vec4 aSurf;
attribute vec4 aPivot;
attribute vec4 aSpin;
uniform float uTime;
uniform vec4 uMote;
uniform vec3 uMoteBox;
uniform float uAspect;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec4 vSurf;
varying vec2 vUvM;
vec3 turn(vec3 p, vec3 k, float a) {
  float c = cos(a);
  float s = sin(a);
  return p * c + cross(k, p) * s + k * dot(k, p) * (1.0 - c);
}
void main() {
  vSurf = aSurf;
  vUvM = uv;
  vec3 p = position;
  vec3 n = normal;
  if (aSpin.w < -50.0) {
    /* 粒子：aPivot.xyz = 方盒裡的位置（0–1）、aPivot.w = 出現順位；type 由圖樣決定 */
    bool pollen = aSurf.a * 255.0 > 10.5;
    float amount = pollen ? uMote.y : uMote.x;
    float t = uTime;
    vec3 flow = pollen ? vec3(1.5, 0.05, 0.6) : vec3(0.35, -0.62, 0.2);
    vec3 q = aPivot.xyz * uMoteBox + flow * t * (0.7 + 0.6 * aPivot.w);
    q += vec3(sin(t * 0.7 + aPivot.x * 40.0), 0.5 * sin(t * 0.5 + aPivot.y * 40.0), cos(t * 0.6 + aPivot.z * 40.0)) * 0.5;
    vec3 rel = mod(q - cameraPosition, uMoteBox) - 0.5 * uMoteBox;
    vec3 c = cameraPosition + rel;
    float d = length(rel);
    vec4 cc = projectionMatrix * viewMatrix * vec4(c, 1.0);
    vec2 ndc = cc.xy / max(cc.w, 0.01) * vec2(uAspect, 1.0);
    /* 準星附近與貼臉的不畫：縮成 0 */
    float k = step(aPivot.w, amount) * smoothstep(2.4, 5.0, d) * smoothstep(0.5 * uMoteBox.x, 0.4 * uMoteBox.x, d) * smoothstep(0.1, 0.24, length(ndc));
    p = c + turn(position, normalize(aSpin.xyz), t * 1.4 + aPivot.x * 30.0) * k;
    vWorld = p;
    vNormalW = vec3(0.0, 1.0, 0.0);
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
    return;
  }
  if (aSpin.w != 0.0) {
    float a = aSpin.w * uTime;
    p = aPivot.xyz + turn(p - aPivot.xyz, aSpin.xyz, a);
    n = turn(n, aSpin.xyz, a);
  }
  if (aPivot.w > 0.0) {
    float ph = dot(position, vec3(0.021, 0.013, 0.017));
    p += vec3(sin(uTime * 0.55 + ph), 0.25 * sin(uTime * 0.9 + ph * 1.7), cos(uTime * 0.47 + ph * 1.3)) * aPivot.w;
  }
  vec4 w = modelMatrix * vec4(p, 1.0);
  vWorld = w.xyz;
  vNormalW = mat3(modelMatrix) * n;
  gl_Position = projectionMatrix * viewMatrix * w;
  /* 超過遠裁切面的部分（很高的神像頭頂）貼在裁切面上，不切掉 */
  gl_Position.z = min(gl_Position.z, gl_Position.w * 0.99999);
}
`;

export const VISTA_FRAGMENT = /* glsl */ `
${SKY_GRADIENT_GLSL}
uniform float uTime;
uniform float uIntensity;
uniform float uDetail;
uniform vec3 uSunDir;
uniform vec3 uSun;
uniform vec3 uHemiSky;
uniform vec3 uHemiGround;
uniform vec3 uTint;
uniform vec4 uHaze;
uniform vec4 uSea;
uniform vec3 uSeaTone;
uniform vec4 uGlow;
uniform float uLimit;
uniform vec4 uMote;
uniform vec2 uProps;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec4 vSurf;
varying vec2 vUvM;
${HEIGHT_FOG_GLSL}
float vh(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float vn(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(vh(i), vh(i + vec2(1.0, 0.0)), f.x), mix(vh(i + vec2(0.0, 1.0)), vh(i + vec2(1.0, 1.0)), f.x), f.y);
}
/* 一格寬 1、線寬 w 的格線在一個像素（寬 px）裡的覆蓋率 */
float lineCover(float x, float w, float px) {
  float d = abs(fract(x + 0.5) - 0.5);
  float k = max(px, w);
  return clamp((k * 0.5 + px * 0.5 - d) / max(px, 1e-4), 0.0, 1.0) * min(1.0, w / max(px, 1e-4)) * smoothstep(1.0, 0.35, px);
}
/* 格子裡 lo–hi 這一段的覆蓋率；太遠時回到平均值 */
float spanCover(float x, float lo, float hi, float px) {
  float f = fract(x);
  float c = clamp((f - lo) / px + 0.5, 0.0, 1.0) * clamp((hi - f) / px + 0.5, 0.0, 1.0);
  return mix(c, hi - lo, smoothstep(0.4, 0.9, px));
}
void main() {
  int pat = int(vSurf.a * 255.0 + 0.5);
  vec3 albedo = vSurf.rgb * vSurf.rgb;
  vec3 ray = vWorld - cameraPosition;
  float dist = length(ray);
  vec3 dir = ray / max(dist, 1e-3);
  vec3 N = normalize(vNormalW);
  vec3 glow = vec3(0.0);
  float px = max(length(dFdx(vUvM)), length(dFdy(vUvM)));

  if (pat >= 10 && pat <= 11) {
    /* 餘燼與花粉：自己發一點光，但不到 Bloom 閾值 */
    gl_FragColor = vec4(albedo * uMote.z, 1.0);
    return;
  }
  if (pat == 9) {
    /* 裂紋：縫、受光的斷面、錯開的玻璃片；往外淡回天空（uv.x = 淡化量） */
    vec3 sky = skyGradient(dir.y) * uIntensity;
    /* 半透明材質（只有裂紋）：alpha = 淡化量，疊在已經畫好的天空與雲上 */
    gl_FragColor = vec4(mix(albedo * uIntensity, sky * (0.4 + albedo), 0.6), clamp(vUvM.x, 0.0, 1.0) * uProps.y * smoothstep(0.04, 0.2, dir.y));
    return;
  }

  /* ── 圖樣 ── */
  float grime = 1.0;
  if (uDetail > 0.5) grime = 0.78 + 0.44 * vn(vUvM * vec2(0.09, 0.028));
  if (pat == 0) {
    float row = vUvM.y / 3.4;
    float col = vUvM.x / 6.4 + 0.5 * mod(floor(row), 2.0);
    float cut = max(lineCover(row, 0.05, px / 3.4), lineCover(col, 0.026, px / 6.4));
    albedo *= grime * (1.0 - 0.34 * cut);
    if (uDetail > 1.5) albedo *= 0.9 + 0.2 * mix(0.5, vh(vec2(floor(col), floor(row))), smoothstep(3.0, 0.8, px));
  } else if (pat == 1) {
    /* 立面：一層 4 m，窗寬 2.6 m；少數窗還亮著 */
    vec2 g = vUvM / vec2(4.2, 4.0);
    vec2 gp = vec2(px) / vec2(4.2, 4.0);
    float win = spanCover(g.x, 0.2, 0.8, gp.x) * spanCover(g.y, 0.24, 0.78, gp.y);
    float floorLine = lineCover(vUvM.y / 24.0, 0.06, px / 24.0);
    float h = vh(floor(g) + 3.0);
    albedo *= grime * (1.0 - 0.3 * floorLine);
    albedo = mix(albedo, albedo * 0.26, win);
    float seen = smoothstep(0.9, 0.3, max(gp.x, gp.y));
    glow += vec3(1.0, 0.72, 0.42) * win * step(0.955, h) * uGlow.x * 0.5 * seen;
  } else if (pat == 2) {
    float seam = max(lineCover(vUvM.x / 11.0, 0.045, px / 11.0), lineCover(vUvM.y / 9.0, 0.05, px / 9.0));
    albedo *= grime * (1.0 - 0.4 * seam);
  } else if (pat == 3) {
    /* 冰：朝上的面偏白，側面透出深藍，往下有一點內部的光 */
    /* 大塊的深淺 + 細的直紋：遠近都有細節，不會糊成一片 */
    float vein = 0.5;
    if (uDetail > 0.5) {
      float warp = vn(vUvM * 0.045 + 3.0) * 5.0;
      float fine = mix(0.5, vn(vec2(vUvM.x * 0.62 + warp, vUvM.y * 0.035)), smoothstep(1.6, 0.5, px));
      vein = 0.42 * vn(vUvM * vec2(0.07, 0.022) + 7.0) + 0.58 * fine;
    }
    albedo *= 0.6 + 0.66 * vein;
    albedo = mix(albedo, vec3(0.5, 0.58, 0.62), smoothstep(0.35, 0.95, N.y) * 0.7);
    glow += vec3(0.05, 0.2, 0.28) * uGlow.w * (0.35 + 0.65 * vein);
  } else if (pat == 4) {
    float leaf = uDetail > 0.5 ? vn(vUvM * 0.42) * 0.6 + vn(vUvM * 1.3) * 0.4 * smoothstep(1.2, 0.3, px) + 0.2 * smoothstep(0.3, 1.2, px) : 0.5;
    albedo *= 0.5 + 0.95 * leaf;
    albedo *= 0.72 + 0.34 * N.y;
  } else if (pat == 5) {
    /* 熔流：往下捲的亮紋與結殼 */
    float f = vn(vec2(vUvM.x * 0.16, vUvM.y * 0.05 + uTime * 0.32));
    float hot = smoothstep(0.28, 0.72, f);
    glow += mix(vec3(0.35, 0.05, 0.01), vec3(1.0, 0.4, 0.09), hot) * uGlow.y;
    albedo *= 0.08;
  } else if (pat == 6) {
    glow += albedo * uGlow.x;
  } else if (pat == 8) {
    glow += albedo * uGlow.z;
    albedo *= 0.3;
  } else {
    albedo *= grime;
  }

  /* ── 受光：陽光 + 半球光 + 逆光的輪廓邊 ── */
  float nl = dot(N, uSunDir);
  vec3 light = uSun * clamp(nl, 0.0, 1.0) + mix(uHemiGround, uHemiSky, 0.5 + 0.5 * N.y) * (0.72 + 0.28 * N.y);
  vec3 col = mix(albedo, albedo * uTint, 0.5) * light * 0.31831;
  /* 主角總是側逆光：背光面補一點天空與雲海反射回來的光，暗面看得出形體，不會糊成一塊黑 */
  col += albedo * uSun * 0.05 * (1.0 - clamp(nl, 0.0, 1.0)) * (0.75 + 0.25 * dot(N, -dir));
  if (pat == 4) col += albedo * uSun * 0.1 * clamp(-nl, 0.0, 1.0);
  float facing = clamp(1.0 + dot(N, dir), 0.0, 1.0);
  float back = clamp(dot(dir, uSunDir) * 0.6 + 0.4, 0.0, 1.0);
  col += uSun * facing * facing * facing * back * (0.05 + 0.1 * max(nl, 0.0));
  if (pat == 7) {
    /* 天上的碎晶：受光的刻面亮、背光的暗，整體融進天空 */
    vec3 sky = skyGradient(dir.y) * uIntensity;
    float spark = pow(clamp(dot(reflect(dir, N), uSunDir), 0.0, 1.0), 10.0);
    vec3 c = sky * (0.55 + 0.3 * clamp(nl, 0.0, 1.0)) + albedo * uIntensity * (0.85 * clamp(nl, 0.0, 1.0) + 0.12) + uSun * 0.12 * spark;
    c = mix(sky, c, uProps.x * smoothstep(0.02, 0.16, dir.y));
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    gl_FragColor = vec4(c * min(1.0, uLimit / max(l, 1e-4)), 1.0);
    return;
  }

  /* ── 大氣：往同方向的天空混色 ── */
  float high = smoothstep(uSea.x + 30.0, uSea.x + 330.0, vWorld.y);
  float k = mix(uHaze.x, uHaze.y, high) * clamp(dist / uHaze.z, 0.12, 1.25);
  k = 1.0 - (1.0 - clamp(k, 0.0, 0.94)) * (1.0 - 0.72 * smoothstep(uHaze.w, uHaze.w * 2.2, dist));
  vec3 air = skyGradient(max(dir.y, 0.03)) * uIntensity * 0.94;
  col = mix(col, air, k);
  glow *= 1.0 - k * 0.72;
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col *= min(1.0, uLimit / max(l, 1e-4));
  /* 雲海：低於海面的部分沉進去 */
  float sunk = smoothstep(uSea.x + uSea.y, uSea.x - uSea.y * 0.4, vWorld.y + (uDetail > 0.5 ? (vn(vWorld.xz * 0.018 + uTime * 0.01) - 0.5) * uSea.y * 1.1 : 0.0));
  col = mix(col, mix(uSeaTone * uIntensity, air, clamp(dist / 700.0, 0.0, 0.85)), sunk * uSea.z);
  glow *= 1.0 - sunk * uSea.z;
  vec4 haze = swHeightFog(dir * min(dist, 450.0), cameraPosition.y);
  col = mix(col + glow, haze.rgb, haze.a);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;
