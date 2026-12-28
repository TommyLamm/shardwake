// 槍口的特效（M7-18；取代 M1-11 的 Sprite 閃光）：火焰、煙、拋殼與鐵屑，畫在槍模的場景裡。
//
// 一個實例化的四邊形、一支著色器、一個 draw call（沒有東西時隱藏）；形狀在片段著色器程序生成，生成時只寫一個槽位，不配置記憶體。
// - 九種火焰（FlashKind）只差輪廓，亂數只決定旋轉；元素把外圈換成自己的母題（火舌、折線、液滴、晶柱）與顏色，芯維持象牙白。
// - 廠商疊一個小特徵（MAKER_FX）：窄焰、鐵屑、方形電池、大小不一的殼與黑煙、最暗只留一圈煙。
// - 開鏡：畫面中央 GUN_FX_CONFIG.clearDeg 度（世界視角）以內完全不畫，所以瞄準點一定看得到（M6-02 的要求；muzzleClear 是同一條曲線）。
// - 火焰與光束跟著槍口；煙與拋殼脫離槍之後留在空中，轉頭時會被甩開（uView）。
// 只有外觀：時鐘是武器的渲染時間（暫停時凍結），亂數是自己的序列。
import * as THREE from 'three';
import type { ElementId } from '@/combat/Damage';
import { DEG2RAD } from '@/core/math';
import { Rng } from '@/core/Rng';
import type { ConfigSchema } from '@/debug/DebugPanel';
import type { CasingKind, FlashKind, WeaponFxStyle } from '@/fx/FxConfig';
import { FX_LOOK_UNIFORMS, GLSL_CULL, GLSL_FX_RIM, InstancedAttributes, createQuadGeometry, writeColor } from '@/fx/instanced';
import { roleColor } from '@/fx/language/VisualLanguage';
import { FractionalCounter, RingAllocator } from '@/fx/ring';
import type { ModelLayout } from '@/weapons/weaponLayout';

export interface GunFxConfig {
  /** 開鏡時這個角度（世界視角，度）內不畫，再過 clearFade 度完全顯示。 */
  clearDeg: number;
  clearFade: number;
  /** 開鏡時這個角度內的火焰不過曝：光暈會漫進瞄準點，形狀照樣看得到。 */
  calmDeg: number;
  /** 煙：數量倍率、不透明度、存在時間（s）、大小（m）。 */
  smoke: number;
  smokeAlpha: number;
  smokeLife: number;
  smokeSize: number;
  /** 拋殼：數量倍率（0 = 不拋）、存在時間（s）、大小倍率。 */
  casings: number;
  casingLife: number;
  casingSize: number;
  /** 低畫質的煙量倍率。 */
  lowSmoke: number;
  /** 連射後槍口冒煙：每發累積的熱、每秒散掉多少、超過多少才冒。 */
  heatPerShot: number;
  heatFall: number;
  wispAt: number;
}

export const GUN_FX_CONFIG: GunFxConfig = {
  clearDeg: 1.5,
  clearFade: 1.2,
  calmDeg: 14,
  smoke: 1,
  smokeAlpha: 0.3,
  smokeLife: 0.75,
  smokeSize: 0.1,
  casings: 1,
  casingLife: 0.6,
  casingSize: 1,
  lowSmoke: 0.4,
  heatPerShot: 0.09,
  heatFall: 0.35,
  wispAt: 0.45,
};

export const GUN_FX_PANEL: ConfigSchema<GunFxConfig> = {
  clearDeg: { label: '開鏡淨空°', min: 1.5, max: 6, step: 0.1 },
  clearFade: { label: '淨空淡出°', min: 0.2, max: 4, step: 0.1 },
  calmDeg: { label: '開鏡不過曝°', min: 0, max: 40, step: 0.5 },
  smoke: { label: '煙 ×', min: 0, max: 3, step: 0.05 },
  smokeAlpha: { label: '煙不透明度', min: 0, max: 1, step: 0.01 },
  smokeLife: { label: '煙時間 s', min: 0.1, max: 3, step: 0.05 },
  smokeSize: { label: '煙大小 m', min: 0.01, max: 0.4, step: 0.005 },
  casings: { label: '拋殼 ×', min: 0, max: 1, step: 0.05 },
  casingLife: { label: '拋殼時間 s', min: 0.1, max: 2, step: 0.05 },
  casingSize: { label: '拋殼大小 ×', min: 0.2, max: 3, step: 0.05 },
  lowSmoke: { label: '低畫質的煙 ×', min: 0, max: 1, step: 0.05 },
  heatPerShot: { label: '每發累積的熱', min: 0, max: 1, step: 0.01 },
  heatFall: { label: '每秒散熱', min: 0, max: 3, step: 0.05 },
  wispAt: { label: '冒煙的門檻', min: 0, max: 1, step: 0.05 },
};

/** 廠商的小特徵（只有外觀）。 */
export interface MakerFx {
  /** 火焰的寬度倍率（< 1 = 細）、對稱（不隨機旋轉）、亮度倍率。 */
  narrow: number;
  symmetric: boolean;
  gain: number;
  /** 每發噴出幾片鐵屑。 */
  flecks: number;
  /** 拋殼換成方形電池。 */
  battery: boolean;
  /** 拋殼大小的隨機範圍。 */
  casing: readonly [number, number];
  /** 煙：數量倍率與顏色；ring = 每隔幾發留一圈煙（0 = 沒有）。 */
  smoke: number;
  smokeColor: string;
  ring: number;
}

const PLAIN: MakerFx = { narrow: 1, symmetric: false, gain: 1, flecks: 0, battery: false, casing: [0.95, 1.05], smoke: 1, smokeColor: '#8b857d', ring: 0 };
export const MAKER_FX: Readonly<Record<string, MakerFx>> = {
  default: PLAIN,
  cyros: { ...PLAIN, narrow: 0.62, symmetric: true, smoke: 0.6 },
  anvilcore: { ...PLAIN, flecks: 3, smoke: 1.2 },
  pulse: { ...PLAIN, battery: true, smoke: 0.4 },
  scrapworks: { ...PLAIN, casing: [0.6, 1.7], smoke: 1.8, smokeColor: '#2b2724' },
  umbra: { ...PLAIN, gain: 0.32, smoke: 0.3, ring: 2 },
};
export const makerFx = (id: string | undefined): MakerFx => (id ? MAKER_FX[id] : undefined) ?? PLAIN;

const KIND: Readonly<Record<FlashKind, number>> = { petals: 0, round: 1, sides: 2, star: 3, fan: 4, jets: 5, ring: 6, inhale: 7, cone: 8 };
const SMOKE = 9;
const CASING = 10;
const BATTERY = 11;
const FLECK = 12;
const SMOKE_RING = 13;
const MOTIF: Readonly<Record<ElementId, number>> = { thermal: 1, arc: 2, corrosive: 3, cryo: 4 };

/** 開鏡時離畫面中央 deg 度（世界視角）的不透明度倍率（與著色器相同；ads 0 = 腰射，不限制）。 */
export function muzzleClear(deg: number, ads: number, c: Readonly<Pick<GunFxConfig, 'clearDeg' | 'clearFade'>> = GUN_FX_CONFIG): number {
  const t = Math.min(1, Math.max(0, (deg - c.clearDeg) / Math.max(0.05, c.clearFade)));
  // 只要開始開鏡就生效：ads 0.15 以上完全淨空。
  const w = Math.min(1, Math.max(0, ads / 0.15));
  return 1 - w * (1 - t * t * (3 - 2 * t));
}

const vertexShader = /* glsl */ `
attribute vec4 aPos;   // 位置（跟著槍 = 槍的座標；否則 = 生成時的相機座標）、出生時間
attribute vec4 aVel;   // 速度（相機座標）、存在時間
attribute vec4 aLook;  // 種類、大小、亂數、轉速
attribute vec4 aTint;  // 芯的顏色（煙與殼 = 反照率）、不透明度
attribute vec4 aEdge;  // 外圈的顏色、元素母題
attribute vec4 aView;  // 生成時的視角（yaw、pitch）、跟著槍 = 1、火焰的寬度
uniform float uTime;
uniform mat4 uGun;
uniform vec2 uView;
varying vec2 vUv;
varying vec4 vTint;
varying vec4 vEdge;
varying vec4 vClip;
flat varying vec4 vLook; // 種類、進度、亂數、火焰的寬度
vec3 rotX(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z); }
vec3 rotY(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z); }
void main() {
  float age = uTime - aPos.w;
  float life = max(aVel.w, 1e-4);
  if (age < 0.0 || age >= life) { ${GLSL_CULL} }
  float t = age / life;
  float kind = aLook.x;
  float size = aLook.y;
  float seed = aLook.z;
  vec2 q = position.xy;
  vec3 p;
  if (aView.z > 0.5) p = (uGun * vec4(aPos.xyz, 1.0)).xyz;
  else {
    float heavy = kind > 9.5 && kind < 12.5 ? 1.0 : 0.0;
    float k = mix(5.0, 1.2, heavy);
    p = aPos.xyz + aVel.xyz * ((1.0 - exp(-k * age)) / k);
    p.y += heavy > 0.5 ? -3.6 * age * age : 0.045 * age;
    // 轉頭之後，留在空中的東西往反方向移動。
    p = rotX(rotY(rotX(p, aView.y), aView.x - uView.x), -uView.y);
  }
  vec3 view;
  if (kind > 4.5 && kind < 5.5 || kind > 7.5 && kind < 8.5) {
    // 沿著槍管的一條：jets 往前或往後（轉速的正負 = 方向），cone 往前收束。
    vec3 axis = normalize((uGun * vec4(0.0, 0.0, aLook.w < 0.0 ? 1.0 : -1.0, 0.0)).xyz);
    float len = size * (kind < 6.0 ? (0.5 + 0.9 * (1.0 - (1.0 - t) * (1.0 - t))) : 2.6);
    vec3 c = p + axis * (q.x * 0.5 + 0.5) * len;
    vec3 side = cross(axis, normalize(-c));
    float l = length(side);
    side = l > 1e-4 ? side / l : vec3(1.0, 0.0, 0.0);
    view = c + side * q.y * size * (kind < 6.0 ? 0.42 : 0.34) * aView.w;
    q.x = q.x * 0.5 + 0.5;
  } else if (kind > 9.5 && kind < 11.5) {
    // 殼：繞兩個軸轉，長的那一軸隨著朝向變短。
    float a = seed * 6.2831853 + aLook.w * age;
    float tip = seed * 17.0 + aLook.w * 0.63 * age;
    vec2 dir = vec2(cos(a), sin(a));
    float len = size * (kind < 10.5 ? 1.0 : 0.72) * (0.3 + 0.7 * abs(cos(tip)));
    view = p + vec3(dir * q.x * len + vec2(-dir.y, dir.x) * q.y * size * (kind < 10.5 ? 0.42 : 0.5), 0.0);
  } else if (kind > 11.5 && kind < 12.5) {
    vec2 v = aVel.xy + vec2(0.0, -7.2 * age);
    float l = length(v);
    vec2 dir = l > 1e-3 ? v / l : vec2(0.0, 1.0);
    view = p + vec3(dir * q.x * size * 2.4 + vec2(-dir.y, dir.x) * q.y * size * 0.5, 0.0);
  } else {
    float r = size;
    if (kind > 8.5) r *= kind < 9.5 ? 0.5 + 1.5 * sqrt(t) : 0.35 + 1.1 * (1.0 - (1.0 - t) * (1.0 - t));
    else if (kind > 5.5 && kind < 6.5) r *= 0.25 + 1.0 * (1.0 - (1.0 - t) * (1.0 - t));
    float a = aLook.w * (kind > 8.5 ? age : 1.0);
    float c = cos(a), s = sin(a);
    q = vec2(position.x, position.y);
    view = p + vec3(c * q.x - s * q.y, s * q.x + c * q.y, 0.0) * r;
  }
  vUv = q;
  vTint = aTint;
  vEdge = aEdge;
  vLook = vec4(kind, t, seed, aView.w);
  gl_Position = projectionMatrix * vec4(view, 1.0);
  vClip = gl_Position;
}
`;

const fragmentShader = /* glsl */ `
uniform float uTime;
uniform vec3 uLight;  // 槍模場景的環境光（煙與殼）
uniform vec4 uClear;  // 淨空的內緣與外緣（NDC 高度）、開鏡、長寬比
uniform float uCalm;   // 開鏡時不過曝的範圍（NDC 高度）
varying vec2 vUv;
varying vec4 vTint;
varying vec4 vEdge;
varying vec4 vClip;
flat varying vec4 vLook;
${GLSL_FX_RIM}
float n2(vec2 p) {
  return 0.5 + 0.25 * sin(p.x * 3.1 + 1.7 * sin(p.y * 2.3 + vLook.z * 9.0)) + 0.25 * sin(p.y * 3.7 - 1.9 * sin(p.x * 2.7 - vLook.z * 5.0));
}
/** 外圈的母題：0–1。a = 角度、r = 離中心、rr = 火焰在這個角度的半徑。 */
float motif(float m, float a, float r, float rr) {
  if (m < 0.5) return (1.0 - smoothstep(rr * 0.55, rr * 1.15, r)) * 0.8;
  if (m < 1.5) {
    // 熱能：往上舔的火舌。
    float lick = pow(0.5 + 0.5 * sin(a * 8.0 + vLook.z * 20.0), 2.0) * (0.55 + 0.45 * sin(a));
    float R = rr * 0.8 + 0.42 * max(0.0, lick);
    return 1.0 - smoothstep(R * 0.72, R, r);
  }
  if (m < 2.5) {
    // 電弧：繞一圈的折線。
    float k = a / 6.2831853 * 11.0;
    float id = floor(k);
    float f = fract(k);
    float h0 = fract(sin((id + vLook.z * 31.0) * 91.7) * 4375.5);
    float h1 = fract(sin((mod(id + 1.0, 11.0) + vLook.z * 31.0) * 91.7) * 4375.5);
    float R = 0.45 + 0.42 * mix(h0, h1, f);
    return 1.0 - smoothstep(0.015, 0.075, abs(r - R));
  }
  if (m < 3.5) {
    // 腐蝕：一圈液滴。
    float k = a / 6.2831853 * 8.0;
    float id = floor(k);
    float h = fract(sin((id + vLook.z * 13.0) * 57.3) * 2375.5);
    vec2 c = vec2((fract(k) - 0.5) * 0.7853 * r, r - (0.5 + 0.34 * h));
    return 1.0 - smoothstep(0.06, 0.13, length(c * vec2(1.0, 0.75)) * (1.4 - 0.6 * h));
  }
  // 冷凍：六支直角的晶柱。
  float s = abs(mod(a + 0.5236, 1.0472) - 0.5236) * r;
  float len = 0.95 - 0.25 * step(0.5, fract(a / 2.0944));
  return r < len ? 1.0 - smoothstep(0.05, 0.085, s * (1.0 + r * 0.4)) : 0.0;
}
void paint() {
  float kind = vLook.x;
  float t = vLook.y;
  // 開鏡：畫面中央不畫。
  vec2 ndc = vClip.xy / max(vClip.w, 1e-4);
  float away = length(vec2(ndc.x * uClear.w, ndc.y));
  float show = 1.0 - uClear.z * (1.0 - smoothstep(uClear.x, uClear.y, away));
  if (show <= 0.002) discard;
  vec2 uv = abs(vUv.x) + abs(vUv.y) < 1e-4 ? vec2(1e-4, 0.0) : vUv;
  float r = length(uv);
  float fade = 1.0 - t;
  if (kind > 8.5) {
    if (kind < 9.5 || kind > 12.5) {
      if (r > 1.0) discard;
      float puff = n2(uv * 2.2 + vec2(0.0, t * 1.5));
      float a = kind < 9.5
        ? (1.0 - smoothstep(0.15, 1.0, r + (puff - 0.5) * 0.6))
        : (1.0 - smoothstep(0.03, 0.2, abs(r - 0.76 + (puff - 0.5) * 0.1))) * (0.5 + 0.5 * puff);
      a *= smoothstep(0.0, 0.12, t) * fade * fade * vTint.a * show;
      // 上半受光、下半較暗；剛噴出來時被火光照亮。
      vec3 lit = uLight * (0.75 + 0.35 * uv.y) + vEdge.rgb * exp(-t * 14.0);
      gl_FragColor = vec4(vTint.rgb * lit, clamp(a, 0.0, 1.0));
      return;
    }
    if (kind > 11.5) {
      float a = (1.0 - smoothstep(0.3, 1.0, abs(uv.y))) * (1.0 - smoothstep(0.5, 1.0, abs(uv.x)));
      gl_FragColor = fxRim(vTint.rgb * fade, a * show * min(1.0, fade * 2.0), a * show * fade);
      return;
    }
    // 殼：假的圓柱受光；電池是有亮條的方塊。
    float round_ = kind < 10.5 ? sqrt(max(0.0, 1.0 - uv.y * uv.y)) : 0.9 - 0.25 * step(0.72, abs(uv.y));
    float a = kind < 10.5 ? 1.0 - smoothstep(0.92, 1.0, abs(uv.y)) : 1.0;
    float mouth = smoothstep(0.72, 0.78, uv.x);
    vec3 col = vTint.rgb * uLight * (0.25 + 1.05 * pow(round_, 1.5) + 0.8 * pow(max(0.0, 1.0 - abs(uv.y - 0.35) * 3.0), 3.0));
    col = mix(col, col * 0.18, mouth);
    if (kind > 10.5) col = mix(col, vEdge.rgb, (1.0 - step(0.2, abs(uv.y))) * step(abs(uv.x), 0.7));
    gl_FragColor = vec4(col, a * show * smoothstep(0.0, 0.2, fade));
    return;
  }
  float a = atan(uv.y, uv.x);
  if (a < 0.0) a += 6.2831853;
  float w = vLook.w;
  float rr;           // 火焰在這個角度的半徑
  float core;
  float edge;
  if (kind > 4.5 && kind < 5.5 || kind > 7.5) {
    float x = vUv.x;
    float y = abs(vUv.y);
    if (kind < 6.0) {
      // 噴流：越遠越寬、尾端撕碎。
      float n = n2(vec2(x * 5.0 - uTime * 30.0, vUv.y * 2.0));
      float hw = mix(0.22, 0.95, sqrt(x)) * (1.0 - smoothstep(0.55 + 0.3 * n, 1.0, x));
      core = (1.0 - smoothstep(hw * 0.25, hw * 0.6 + 1e-3, y)) * (1.0 - smoothstep(0.35, 0.75, x)) * fade;
      edge = (1.0 - smoothstep(hw * 0.6, hw + 1e-3, y)) * fade;
    } else {
      // 光束：由寬收成一點，表面有往前跑的紋。
      float hw = mix(1.0, 0.16, smoothstep(0.0, 0.85, x));
      float flow = 0.6 + 0.4 * fxFlicker(sin(x * 26.0 - uTime * 55.0));
      float hold = smoothstep(0.0, 0.06, x) * (1.0 - smoothstep(0.75, 1.0, x)) * min(1.0, fade * 2.5);
      core = (1.0 - smoothstep(hw * 0.12, hw * 0.4, y)) * hold;
      edge = (1.0 - smoothstep(hw * 0.75, hw, y)) * smoothstep(hw * 0.2, hw * 0.8, y) * flow * hold;
    }
  } else if (kind > 5.5 && kind < 6.5) {
    // 軌道：沒有火焰，只有往外張開的壓縮波（亮邊、內側一圈暗）。
    float line = 1.0 - smoothstep(0.0, 0.05 + 0.07 * fade, abs(r - 0.86));
    float inner = 1.0 - smoothstep(0.0, 0.16, abs(r - 0.68));
    core = line * line * fade;
    edge = line * fade;
    float dark = inner * fade * 0.4;
    vec3 hot0 = vTint.rgb * core + vEdge.rgb * edge * 0.6;
    gl_FragColor = vec4(mix(vec3(0.0), hot0, edge / max(1e-3, max(edge, dark))), max(edge, dark) * show * vTint.a);
    return;
  } else if (kind > 6.5) {
    // 電漿：先往內收，再吐出來。
    float in_ = 1.0 - smoothstep(0.34, 0.42, t);
    float R = mix(0.95, 0.2, smoothstep(0.0, 0.38, t));
    float spokes = 0.45 + 0.55 * sin(a * 9.0 + r * 7.0);
    float suck = (1.0 - smoothstep(0.02, 0.16, abs(r - R))) * (0.35 + 0.65 * spokes) + exp(-r * r * 40.0) * smoothstep(0.1, 0.38, t);
    float out_ = smoothstep(0.36, 0.44, t);
    float k = smoothstep(0.4, 1.0, t);
    float ball = 1.0 - smoothstep(0.2 + 0.5 * k, 0.32 + 0.6 * k, r * (1.0 + 0.12 * sin(a * 5.0 + vLook.z * 9.0)));
    core = clamp(suck * in_ * 0.7 + ball * out_ * (1.0 - k) * 1.1, 0.0, 1.0);
    edge = clamp(suck * in_ + ball * out_ * (1.0 - k), 0.0, 1.0);
    edge = max(edge, out_ * (1.0 - k) * motif(vEdge.w, a, r, 0.4 + 0.4 * k) * 0.9);
  } else {
    if (kind < 0.5) rr = 0.2 + 0.72 * pow(abs(cos(a * 1.5)), 3.0 / max(w, 0.2));
    else if (kind < 1.5) rr = 0.58 + 0.08 * sin(a * 5.0 + vLook.z * 20.0);
    else if (kind < 2.5) rr = 0.16 + 0.8 * pow(abs(cos(a)), 9.0 / max(w, 0.2));
    else if (kind < 3.5) rr = 0.3 + 0.62 * pow(abs(cos(a * 3.5)), 2.5 / max(w, 0.2)) * (0.72 + 0.28 * sin(a * 2.0 + vLook.z * 20.0));
    else rr = 0.3 + 0.55 * pow(abs(cos(a)), 1.4 / max(w, 0.2)) + 0.12 * sin(a * 9.0 + vLook.z * 20.0) * w;
    rr = max(0.05, rr) * (0.8 + 0.35 * t);
    core = (1.0 - smoothstep(rr * 0.28, rr * 0.72, r)) * fade;
    edge = max(1.0 - smoothstep(rr * 0.6, rr, r), motif(vEdge.w, a, r, rr)) * fade;
  }
  core *= show;
  edge *= show;
  float al = min(1.0, max(core, edge)) * vTint.a;
  gl_FragColor = fxRim(vTint.rgb * core + vEdge.rgb * edge * (1.0 - 0.75 * core), al, min(1.0, edge) * 0.8);
}
void main() {
  paint();
  // 開鏡：瞄準點附近的火焰壓在 Bloom 閾值以下，光暈才不會漫進瞄準點；往外逐漸恢復。
  vec2 ndc = vClip.xy / max(vClip.w, 1e-4);
  float away = length(vec2(ndc.x * uClear.w, ndc.y));
  float cap = mix(40.0, 0.72, uClear.z * (1.0 - smoothstep(uCalm * 0.5, uCalm, away)));
  gl_FragColor.rgb *= min(1.0, cap / max(max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b)), 1e-4));
}
`;

const _c = new THREE.Color();
const _v = new THREE.Vector3();
const _d = new THREE.Vector3();

export interface GunShot {
  /** 開火的時間（武器的模擬時間）。 */
  time: number;
  style: WeaponFxStyle;
  element: ElementId | null;
  maker: string | undefined;
  size: number;
  angle: number;
  /** 0–1：機槍的轉速（火焰越轉越亮）；其他 1。 */
  power: number;
  /** 泵動：等拉柄往後才拋殼（s）；0 = 立刻。 */
  ejectDelay: number;
}

export interface GunFrame {
  /** 武器的渲染時間。 */
  time: number;
  dt: number;
  ads: number;
  gun: THREE.Object3D;
  layout: Readonly<ModelLayout> | null;
  visible: boolean;
  yaw: number;
  pitch: number;
  /** 世界相機的垂直視角（度；狙擊鏡放大時變小）與槍模相機的長寬比。 */
  worldFov: number;
  aspect: number;
  light: THREE.Color;
  low: boolean;
}

const CASING_LOOK: Readonly<Record<CasingKind, { size: number; color: string }>> = {
  brass: { size: 0.011, color: '#c79a4a' },
  heavy: { size: 0.017, color: '#b98a3c' },
  shell: { size: 0.022, color: '#a8442c' },
};

export class GunFx {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly ring: RingAllocator;
  readonly attrs: InstancedAttributes;
  readonly stats = { flashes: 0, smoke: 0, casings: 0 };
  /** 連射累積的熱 0..1（停火後冒煙；機槍的槍管另外算）。 */
  heat = 0;
  private aliveUntil = -Infinity;
  private last = 0;
  private wispIn = 0;
  private wisps = 0;
  private lastShot = -Infinity;
  private shots = 0;
  private readonly shotQueue: GunShot[] = [];
  private queued = 0;
  private readonly eject = { at: Infinity, shot: null as GunShot | null };
  private readonly smokeCount = new FractionalCounter();
  private readonly casingCount = new FractionalCounter();
  private readonly rng = new Rng('shardwake:gunFx');

  constructor(readonly config: GunFxConfig = GUN_FX_CONFIG, capacity = 96) {
    const geometry = createQuadGeometry(false);
    this.attrs = new InstancedAttributes(geometry, capacity, { aPos: 4, aVel: 4, aLook: 4, aTint: 4, aEdge: 4, aView: 4 });
    this.ring = new RingAllocator(capacity);
    this.material = new THREE.ShaderMaterial({
      name: 'vm:gunFx',
      vertexShader,
      fragmentShader,
      uniforms: {
        uTime: { value: 0 },
        uGun: { value: new THREE.Matrix4() },
        uView: { value: new THREE.Vector2() },
        uLight: { value: new THREE.Color(1, 1, 1) },
        uClear: { value: new THREE.Vector4(0, 1e-3, 0, 1) },
        uCalm: { value: 1 },
        ...FX_LOOK_UNIFORMS,
      },
      blending: THREE.NormalBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.name = 'vm:gunFx';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 10;
    for (let i = 0; i < 8; i++) this.shotQueue.push({ time: 0, style: null as never, element: null, maker: undefined, size: 0, angle: 0, power: 1, ejectDelay: 0 });
  }

  /** 開火：先排隊，等這一畫面的槍口位置算好再生成（update）。 */
  fire(s: Readonly<GunShot>): void {
    if (this.queued < this.shotQueue.length) Object.assign(this.shotQueue[this.queued++]!, s);
  }

  private spawn(kind: number, birth: number, life: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, seed: number, spin: number, attached: boolean, narrow: number, f: Readonly<GunFrame>): number {
    const i = this.ring.next();
    const a = this.attrs;
    const j = i * 4;
    const p = a.array('aPos');
    p[j] = x;
    p[j + 1] = y;
    p[j + 2] = z;
    p[j + 3] = birth;
    const v = a.array('aVel');
    v[j] = vx;
    v[j + 1] = vy;
    v[j + 2] = vz;
    v[j + 3] = life;
    const l = a.array('aLook');
    l[j] = kind;
    l[j + 1] = size;
    l[j + 2] = seed;
    l[j + 3] = spin;
    const w = a.array('aView');
    w[j] = f.yaw;
    w[j + 1] = f.pitch;
    w[j + 2] = attached ? 1 : 0;
    w[j + 3] = narrow;
    a.touch(i);
    if (birth + life > this.aliveUntil) this.aliveUntil = birth + life;
    return i;
  }

  private tint(i: number, core: THREE.ColorRepresentation, power: number, alpha: number, edge: THREE.ColorRepresentation, edgePower: number, motif: number): void {
    const t = this.attrs.array('aTint');
    const e = this.attrs.array('aEdge');
    _c.set(core);
    writeColor(t, i * 4, _c, power);
    t[i * 4 + 3] = alpha;
    _c.set(edge);
    writeColor(e, i * 4, _c, edgePower);
    e[i * 4 + 3] = motif;
  }

  /** 槍口（槍的座標 → 相機座標，寫進 _v）。 */
  private muzzle(f: Readonly<GunFrame>, forward = 0): THREE.Vector3 {
    const m = f.layout!.muzzle;
    return _v.set(m[0], m[1], m[2] - forward).applyMatrix4(f.gun.matrixWorld);
  }

  private flash(s: Readonly<GunShot>, f: Readonly<GunFrame>): void {
    const st = s.style;
    const maker = makerFx(s.maker);
    const m = f.layout!.muzzle;
    const kind = KIND[st.flashKind];
    const power = st.flashIntensity * maker.gain * (0.55 + 0.45 * s.power);
    const edge = s.element ? roleColor(s.element) : maker.battery ? '#fff3d0' : st.flashEdge;
    const motif = s.element ? MOTIF[s.element] : 0;
    const life = st.flashTime * (s.element ? 1.35 : 1);
    const seed = this.rng.float();
    const upright = maker.symmetric || kind === KIND.sides || kind === KIND.fan;
    const add = (k: number, size: number, z: number, spin: number, gain: number): void => {
      const i = this.spawn(k, s.time, life, m[0], m[1], z, 0, 0, 0, size, seed, spin, true, maker.narrow, f);
      this.tint(i, st.flashColor, power * gain, 1, edge, power * gain * (s.element ? 0.85 : 0.45), motif);
    };
    this.stats.flashes++;
    if (kind === KIND.jets) {
      // 手砲：往前一道、轉輪縫隙往後一道，中間一團小的。
      add(KIND.jets, s.size * 1.25, m[2], 1, 1);
      add(KIND.jets, s.size * 0.42, f.layout!.receiverFront, -1, 0.75);
      add(KIND.star, s.size * 0.5, m[2] - s.size * 0.12, s.angle, 1);
      return;
    }
    if (kind === KIND.ring) {
      add(KIND.ring, s.size, m[2] - 0.02, 0, 1);
      add(KIND.ring, s.size * 0.55, m[2] - 0.18, 0, 0.8);
      return;
    }
    if (kind === KIND.cone) return add(KIND.cone, s.size, m[2], 1, 1);
    // 機槍越轉越快，火焰越大越亮。
    const grow = kind === KIND.star ? 0.7 + 0.45 * s.power : 1;
    add(kind, s.size * grow, m[2] - st.flashSize * 0.3, upright ? 0 : s.angle, 1);
  }

  private smoke(s: Readonly<GunShot>, f: Readonly<GunFrame>): void {
    const maker = makerFx(s.maker);
    const c = this.config;
    const mult = c.smoke * (f.low ? c.lowSmoke : 1);
    const n = this.smokeCount.scale(1, Math.min(1, s.style.smoke * maker.smoke * mult));
    for (let k = 0; k < n; k++) this.puff(s.time, maker, c.smokeSize * (0.7 + 0.6 * s.style.smoke) * this.rng.range(0.85, 1.2), 1, f, s.style.flashColor);
    const ringed = s.style.flashKind === 'fan' || (maker.ring > 0 && this.shots % maker.ring === 0);
    if (ringed && mult > 0) {
      const p = this.muzzle(f, 0.03);
      const i = this.spawn(SMOKE_RING, s.time, c.smokeLife * 0.7, p.x, p.y, p.z, 0, 0.02, -0.5, s.size * (s.style.flashKind === 'fan' ? 0.85 : 0.6), this.rng.float(), this.rng.range(-0.6, 0.6), false, 1, f);
      this.tint(i, maker.smokeColor, 1, c.smokeAlpha * 1.5, s.style.flashColor, 0.4, 0);
    }
  }

  private puff(time: number, maker: Readonly<MakerFx>, size: number, push: number, f: Readonly<GunFrame>, glow: THREE.ColorRepresentation | null): void {
    const c = this.config;
    const p = this.muzzle(f, 0.02);
    const r = this.rng;
    const i = this.spawn(SMOKE, time, c.smokeLife * r.range(0.8, 1.2), p.x, p.y, p.z, r.range(-0.1, 0.16) * push, r.range(0.02, 0.16) * push + 0.03, -0.35 * push, size, r.float(), r.range(-0.9, 0.9), false, 1, f);
    // 黑煙要更濃才看得出來。
    const dark = maker.smokeColor === MAKER_FX.scrapworks!.smokeColor;
    this.tint(i, maker.smokeColor, 1, c.smokeAlpha * (dark ? 1.7 : 1) * (glow ? 1 : 0.8), glow ?? 0x000000, glow ? 0.6 : 0, 0);
    this.stats.smoke++;
  }

  private casing(s: Readonly<GunShot>, f: Readonly<GunFrame>, time: number): void {
    const kind = s.style.casing;
    const c = this.config;
    const l = f.layout!;
    if (!kind || this.casingCount.scale(1, c.casings) < 1) return;
    const maker = makerFx(s.maker);
    const look = CASING_LOOK[kind];
    const r = this.rng;
    const size = look.size * c.casingSize * r.range(maker.casing[0], maker.casing[1]);
    // 拋殼口：機匣右側，靠前三分之一。
    _v.set(l.muzzle[0] + 0.022, l.axisY + 0.004, l.receiverFront + (l.receiverRear - l.receiverFront) * 0.34).applyMatrix4(f.gun.matrixWorld);
    _d.set(r.range(0.75, 1.15), r.range(0.75, 1.1), r.range(0.05, 0.3)).transformDirection(f.gun.matrixWorld).multiplyScalar(r.range(0.9, 1.25));
    const battery = maker.battery;
    const i = this.spawn(battery ? BATTERY : CASING, time, c.casingLife, _v.x, _v.y, _v.z, _d.x, _d.y, _d.z, size * (battery ? 1.15 : 1), r.float(), r.range(14, 30) * (r.float() < 0.5 ? -1 : 1), false, 1, f);
    this.tint(i, battery ? '#555c66' : look.color, 1, 1, '#fff3d0', 1.6, 0);
    this.stats.casings++;
    // 霰彈殼冒著煙。
    if (kind === 'shell' && !f.low) {
      const k = this.spawn(SMOKE, time, 0.5, _v.x, _v.y, _v.z, _d.x * 0.7, _d.y * 0.9, _d.z, 0.035, r.float(), 0.8, false, 1, f);
      this.tint(k, maker.smokeColor, 1, c.smokeAlpha * 0.9, 0x000000, 0, 0);
    }
  }

  private flecks(s: Readonly<GunShot>, f: Readonly<GunFrame>): void {
    const n = makerFx(s.maker).flecks;
    if (n === 0 || s.style.flashKind === 'cone' || this.config.casings <= 0) return;
    const p = this.muzzle(f);
    const r = this.rng;
    for (let k = 0; k < n; k++) {
      const a = r.range(-0.4, 3.5);
      const v = r.range(0.9, 2);
      const i = this.spawn(FLECK, s.time, r.range(0.16, 0.34), p.x, p.y, p.z, Math.cos(a) * v, Math.sin(a) * v, -0.6, r.range(0.004, 0.008), r.float(), 0, false, 1, f);
      this.tint(i, '#ffb066', 5, 1, 0x000000, 0, 0);
    }
  }

  /** 每畫面（槍的姿勢算好之後）。 */
  update(f: Readonly<GunFrame>): void {
    // 時間倒退（換關卡、展示台重播）：全部清掉。
    if (f.time < this.last - 0.05) this.clear();
    this.last = f.time;
    const c = this.config;
    const u = this.material.uniforms;
    const ready = f.visible && f.layout !== null;
    for (let i = 0; i < this.queued; i++) {
      const s = this.shotQueue[i]!;
      if (!ready) continue;
      this.shots++;
      this.lastShot = s.time;
      this.heat = Math.min(1, this.heat + c.heatPerShot * (s.style.flashKind === 'sides' ? 2 : 1));
      this.flash(s, f);
      this.smoke(s, f);
      this.flecks(s, f);
      if (s.ejectDelay > 0) {
        this.eject.at = s.time + s.ejectDelay;
        this.eject.shot = Object.assign(this.eject.shot ?? { ...s }, s);
      } else this.casing(s, f, s.time);
      this.wisps = 0;
    }
    this.queued = 0;
    if (ready && f.time >= this.eject.at) {
      this.casing(this.eject.shot!, f, this.eject.at);
      this.eject.at = Infinity;
    }
    this.wisp(f, ready);
    if (f.dt > 0) this.heat = Math.max(0, this.heat - c.heatFall * f.dt);
    this.attrs.flush();
    const geometry = this.mesh.geometry as THREE.InstancedBufferGeometry;
    geometry.instanceCount = this.ring.filled;
    this.mesh.visible = ready && f.time < this.aliveUntil;
    if (!this.mesh.visible) return;
    u.uTime!.value = f.time;
    (u.uGun!.value as THREE.Matrix4).copy(f.gun.matrixWorld);
    (u.uView!.value as THREE.Vector2).set(f.yaw, f.pitch);
    (u.uLight!.value as THREE.Color).copy(f.light);
    const half = Math.tan((f.worldFov * DEG2RAD) / 2);
    const at = (deg: number): number => Math.tan(deg * DEG2RAD) / Math.max(1e-3, half);
    (u.uClear!.value as THREE.Vector4).set(at(c.clearDeg), at(c.clearDeg + Math.max(0.05, c.clearFade)), Math.min(1, f.ads / 0.15), f.aspect);
    u.uCalm!.value = Math.max(1e-3, at(c.calmDeg));
  }

  /** 連射停火後，槍口冒三縷煙。 */
  private wisp(f: Readonly<GunFrame>, ready: boolean): void {
    if (!ready || !(f.dt > 0) || f.low || this.config.smoke <= 0) return;
    if (this.heat < this.config.wispAt && this.wisps === 0) return;
    if (this.wisps >= 3 || f.time - this.lastShot < 0.2) return;
    this.wispIn -= f.dt;
    if (this.wispIn > 0) return;
    this.wispIn = 0.14;
    this.wisps++;
    this.puff(f.time, MAKER_FX.default!, this.config.smokeSize * 0.55, 0.35, f, null);
  }

  clear(): void {
    this.queued = 0;
    this.eject.at = Infinity;
    this.heat = 0;
    this.wisps = 3;
    this.aliveUntil = -Infinity;
    this.ring.reset();
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

