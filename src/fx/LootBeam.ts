// 掉落物的稀有度光柱與地面光圈（M2-03；M7-20 依稀有度換形狀）：兩個網格共用一份實例化四邊形（InstancedBufferGeometry），
// 各一個 draw call，不論地上有幾個掉落物。每個掉落物占一個槽位（位置、顏色、高度、寬度、出現時間、光圈半徑、形狀）。
//
// 六級稀有度只看形狀也分得開（灰階、色盲）：
//   普通 一小段短光、小圓點            優良 單柱、單環
//   稀有 單柱加一條螺旋、雙環、落地波紋  史詩 雙螺旋、三角晶紋環
//   傳說 高柱頂端展開守序者的字形、六字環  原型 空心柱裡碎晶逆向上升、破碎的環不停重組
// 傳說與原型落地時有一段儀式（ceremony 秒）：光柱長出、字形展開；原型同時讓周圍的地面短暫變暗。
// 形狀編號（iRing.z）：0–5 稀有度、6 拾取物（地上的小光暈＋被吸過去時的短尾）、7 寶箱蓋縫的光扇。
//
// 明亮場景的可讀性（M2-00 的規則）：
// - 每種形狀都是「到筆畫的距離」：由內到外是細的發光芯（稀有度色 × 定標強度，亮度 ≥ Bloom 閾值 × 2）、
//   飽和的色帶（亮度低於 Bloom 閾值，經色調映射後仍保留色相）、深色外緣（正常混合，白牆與天空前也有輪廓）。
// - 遠處淡出（fadeNear → fadeFar），最小螢幕寬度 minAngular 讓遠處的光柱不會細到消失；太近（站在上面）時淡出，不遮畫面。
// 著色器在建構時就加入場景（預熱編譯）；切換顯示或稀有度只改實例屬性，不會重新編譯。
import * as THREE from 'three';
import { GLSL_GLYPH, GLYPH_TEXTURE } from '@/fx/glyphTexture';
import { GLSL_CULL, InstancedAttributes, createQuadGeometry } from '@/fx/instanced';
import type { Vec3Like } from '@/physics/Physics';
import { calibratedGlow, GLOW_TARGET } from '@/world/LookProfile';

/** 稀有度以外的形狀（iRing.z）。 */
export const LOOT_FORM = { pickup: 6, seam: 7 } as const;

export interface LootBeamConfig {
  /** 各稀有度階級（0 普通 … 5 原型）的光柱高度（m）。 */
  heights: number[];
  /** 各階級的光柱四邊形半寬（m）：要放得下螺旋與字形。 */
  widths: number[];
  /** 各階級的地面光圈半徑（m）。 */
  ringRadii: number[];
  /** 發光芯的亮度目標倍率（× GLOW_TARGET = 1.76；≥ 1 才符合「≥ Bloom 閾值 × 2」）。 */
  coreGlow: number;
  /** 色帶的亮度（線性；低於 Bloom 閾值 0.8，保留色相）。 */
  bodyLuminance: number;
  /** 筆畫的芯半寬、色帶與深色外緣再往外多寬（m）。 */
  coreWidth: number;
  bodyWidth: number;
  rimWidth: number;
  /** 深色外緣的不透明度與顏色（sRGB hex）。 */
  rimAlpha: number;
  rimColor: number;
  /** 遠處淡出的距離（m）。 */
  fadeNear: number;
  fadeFar: number;
  /** 最小螢幕寬度（弧度）：筆畫的芯半寬至少是距離的這個倍數。 */
  minAngular: number;
  /** 太近時淡出（水平距離 m：near 以內看不到、far 以外完整）。 */
  nearFadeFrom: number;
  nearFadeTo: number;
  /** 長出的時間（s）；傳說與原型改用儀式的時間。 */
  growTime: number;
  /** 傳說與原型的儀式（s）；附近有威脅時縮短成 ceremonyShort。只有演出，隨時都能拾取。 */
  ceremony: number;
  ceremonyShort: number;
  /** 原型落地時周圍地面變暗的程度（0–1）與半徑（m）。 */
  dimAlpha: number;
  dimRadius: number;
  /** 光圈中央的稀有度形狀（M5-07 無障礙設定；0 = 關）：圓環、三角、菱形、五邊形、星形、六邊形，與介面的形狀標記相同。 */
  shapes: number;
}

export const LOOT_BEAM_CONFIG: LootBeamConfig = {
  heights: [0.5, 1.2, 2, 3.5, 8, 8.4],
  widths: [0.12, 0.14, 0.3, 0.38, 0.8, 0.5],
  ringRadii: [0.3, 0.46, 0.6, 0.74, 1.05, 1.05],
  coreGlow: 1.15,
  bodyLuminance: 0.32,
  coreWidth: 0.022,
  bodyWidth: 0.035,
  rimWidth: 0.03,
  rimAlpha: 0.85,
  rimColor: 0x0b1118,
  fadeNear: 55,
  fadeFar: 85,
  minAngular: 0.0012,
  nearFadeFrom: 1.1,
  nearFadeTo: 3.2,
  growTime: 0.45,
  ceremony: 0.6,
  ceremonyShort: 0.2,
  dimAlpha: 0.55,
  dimRadius: 3.2,
  shapes: 0,
};

/** 各階級的值（超出範圍時取最後一個）。 */
export function tierValue(list: readonly number[], tier: number): number {
  if (list.length === 0) return 0;
  return list[Math.min(list.length - 1, Math.max(0, Math.floor(tier)))]!;
}

const _lin = new THREE.Color();

/** 稀有度色的發光芯（線性 HDR）：亮度 = GLOW_TARGET × coreGlow。 */
export function beamHotColor(hex: string | number, cfg: Readonly<LootBeamConfig> = LOOT_BEAM_CONFIG, out = new THREE.Color()): THREE.Color {
  _lin.set(hex);
  const k = calibratedGlow(_lin.getHex(), 0, GLOW_TARGET * cfg.coreGlow);
  return out.copy(_lin).multiplyScalar(k);
}

/** 色帶顏色（線性）：亮度固定為 bodyLuminance（色相與飽和度不變）。 */
export function beamBodyColor(hex: string | number, cfg: Readonly<LootBeamConfig> = LOOT_BEAM_CONFIG, out = new THREE.Color()): THREE.Color {
  _lin.set(hex);
  const l = 0.2126 * _lin.r + 0.7152 * _lin.g + 0.0722 * _lin.b;
  return out.copy(_lin).multiplyScalar(l > 1e-4 ? cfg.bodyLuminance / l : 1);
}

const GLSL_COMMON = /* glsl */ `
/** 拆出儀式長度（s）與字形：iRing.w = 守序者 × 10 + 長度。 */
float ceremonyOf(float w) { return mod(w, 10.0); }
float hash1(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
`;

const beamVertex = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iHot;
attribute vec3 iBody;   // 形狀 6：往後拉的短尾（世界座標的向量）
attribute vec4 iParams; // 高度、半寬、出現時間、光柱不透明度（0 = 隱藏）
attribute vec4 iRing;   // 光圈半徑、光圈不透明度、形狀、守序者 × 10 + 儀式長度
uniform float uTime;
uniform float uGrow;
uniform float uFadeNear;
uniform float uFadeFar;
uniform float uMinAngular;
uniform float uCoreW;
uniform vec2 uNearFade;
varying vec2 vPos;      // 四邊形內的位置（m；形狀 6：x = 沿尾巴 0–1）
varying vec3 vHot;
varying vec3 vBody;
varying float vAlpha;
varying float vForm;
varying float vGrow;
varying float vPx;      // 芯的半寬（m）
varying vec2 vSize;     // 半寬、高度（m）
varying float vWarden;
${GLSL_COMMON}
void main() {
  float a = iParams.w;
  if (a <= 0.001) { ${GLSL_CULL} }
  vec3 toCam = cameraPosition - iPos;
  float dist = length(toCam);
  float distXZ = length(toCam.xz);
  vForm = iRing.z;
  vHot = iHot;
  vBody = iBody;
  vWarden = floor(iRing.w / 10.0 + 0.001);
  vPx = max(uCoreW, dist * uMinAngular);
  if (vForm > 5.5 && vForm < 6.5) {
    // 短尾：從本體往移動的反方向拉。
    float len = length(iBody);
    if (len < 0.02) { ${GLSL_CULL} }
    vec3 axis = iBody / len;
    vec3 side = cross(toCam, axis);
    float l = length(side);
    side = l > 1e-4 ? side / l : vec3(1.0, 0.0, 0.0);
    float along = position.x * 0.5 + 0.5;
    vPos = vec2(along, position.y);
    vSize = vec2(iParams.y, len);
    vAlpha = a;
    vGrow = 1.0;
    vBody = iHot * 0.2;
    gl_Position = projectionMatrix * viewMatrix * vec4(iPos + iBody * along + side * position.y * iParams.y, 1.0);
    return;
  }
  float fade = 1.0 - smoothstep(uFadeNear, uFadeFar, dist);
  if (vForm < 6.5) fade *= smoothstep(uNearFade.x, uNearFade.y, distXZ);
  vAlpha = a * fade;
  if (vAlpha <= 0.002) { ${GLSL_CULL} }
  float grow = vForm > 3.5 && vForm < 5.5 ? ceremonyOf(iRing.w) : uGrow;
  float g = clamp((uTime - iParams.z) / max(grow, 1e-3), 0.0, 1.0);
  vGrow = g * g * (3.0 - 2.0 * g);
  vec3 side = distXZ > 1e-4 ? vec3(toCam.z, 0.0, -toCam.x) / distXZ : vec3(1.0, 0.0, 0.0);
  // 遠處筆畫變粗時，四邊形跟著變寬才不會切掉外緣。
  float w = iParams.y + max(0.0, vPx - uCoreW) * 4.0;
  float h = iParams.x;
  float y = (position.y * 0.5 + 0.5) * h;
  vPos = vec2(position.x * w, y);
  vSize = vec2(w, h);
  // 光柱往後退一點，本體永遠在光柱前面，看得到是什麼槍。
  vec3 back = distXZ > 1e-4 && vForm < 5.5 ? vec3(toCam.x, 0.0, toCam.z) / distXZ * -0.22 : vec3(0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(iPos + back + side * vPos.x + vec3(0.0, y, 0.0), 1.0);
}
`;

const beamFragment = /* glsl */ `
uniform float uTime;
uniform vec3 uRimColor;
uniform float uRimAlpha;
uniform float uCoreW;
uniform float uBodyW;
uniform float uRimW;
varying vec2 vPos;
varying vec3 vHot;
varying vec3 vBody;
varying float vAlpha;
varying float vForm;
varying float vGrow;
varying float vPx;
varying vec2 vSize;
varying float vWarden;
${GLSL_COMMON}
${GLSL_GLYPH}
/** 繞柱子的螺旋：depth 0 = 在後面、1 = 在前面。 */
float helix(float amp, float freq, float speed, float phase, out float depth) {
  float a = vPos.y * freq - uTime * speed + phase;
  depth = 0.5 + 0.5 * cos(a);
  return abs(vPos.x - sin(a) * amp);
}
void main() {
  float x = abs(vPos.x);
  float y = vPos.y;
  float h = vSize.y;
  if (vForm > 5.5 && vForm < 6.5) {
    float k = 1.0 - vPos.x;
    float a = (1.0 - smoothstep(0.35 * k, k, abs(vPos.y))) * k * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(mix(vBody, vHot, k * k), a);
    return;
  }
  if (vForm > 6.5) {
    // 蓋縫射出的光扇：下窄上寬，往上淡掉。
    float t = y / max(h, 1e-3);
    float half_ = vSize.x * mix(0.62, 1.0, t);
    float ray = 0.72 + 0.28 * sin(vPos.x * 31.0 / max(half_, 0.05) + sin(vPos.x * 9.0) * 2.0);
    float a = (1.0 - smoothstep(half_ * 0.7, half_, x)) * (1.0 - t) * (1.0 - t) * ray * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(mix(vBody, vHot, (1.0 - t) * 0.8), a);
    return;
  }
  float grown = vGrow * h;
  float w = vPx;
  float d = 1.0;       // 到最近筆畫邊緣的距離（m）
  float keep = 1.0;    // 這一段的不透明度
  float top = 1.0 - smoothstep(0.45, 1.0, y / h);
  if (vForm < 0.5) {
    d = x - w * 0.8;
  } else if (vForm < 1.5) {
    d = x - w * 1.25;
  } else if (vForm < 2.5) {
    float z;
    float s = helix(0.17, 7.0, 2.6, 0.0, z) - w * (0.5 + 0.5 * z);
    d = min(x - w * 1.2, s);
  } else if (vForm < 3.5) {
    float z1;
    float z2;
    float s1 = helix(0.22, 5.2, 2.4, 0.0, z1) - w * (0.75 + 0.75 * z1);
    float s2 = helix(0.22, 5.2, 2.4, 3.14159, z2) - w * (0.75 + 0.75 * z2);
    d = min(s1, s2);
    top = 1.0 - smoothstep(0.6, 1.0, y / h);
  } else if (vForm < 4.5) {
    // 高柱接到頂端展開的字形。
    float size = 0.72;
    float cy = h - size - 0.05;
    float open = smoothstep(0.55, 1.0, vGrow);
    float shaft = max(x - w * 1.7, y - (cy - size * 0.82));
    d = shaft;
    if (open > 0.0) {
      vec2 p = vec2(vPos.x / max(open, 0.05), y - cy) / size;
      d = min(d, glyphEdge(vWarden * 6.0, p) * size - w * 0.4);
    }
    top = 1.0;
    keep = y < cy - size * 0.82 ? mix(1.0, 0.6, y / h) : open;
  } else {
    // 空心柱：兩道邊線一段一段地斷開，中間的碎晶往上升。
    float seg = floor(y * 1.6 + uTime * 0.7);
    float side = step(0.0, vPos.x);
    float gap = hash1(seg + side * 17.0);
    float edge = abs(x - 0.27 - 0.05 * hash1(seg * 3.1 + side * 5.0)) - w * 0.8;
    float yy = y - uTime * 1.5;
    float cell = floor(yy / 0.62);
    float r = hash1(cell);
    vec2 q = vec2(vPos.x - (r - 0.5) * 0.22, yy - (cell + 0.5) * 0.62);
    float rot = r * 6.2831853 + uTime * (0.6 + r);
    float wide = 0.045 + 0.055 * abs(sin(rot));
    float shard = (abs(q.x) / wide + abs(q.y) / 0.21 - 1.0) * wide * 0.7;
    d = min(gap > 0.42 ? edge : 1.0, shard);
    top = 1.0 - smoothstep(0.75, 1.0, y / h);
  }
  float core = 1.0 - smoothstep(-w * 0.35, 0.0, d);
  float body = 1.0 - smoothstep(uBodyW * 0.7, uBodyW, d);
  float rim = 1.0 - smoothstep(uBodyW, uBodyW + uRimW + w * 0.5, d);
  float stripes = 0.5 + 0.5 * sin((y * (1.1 + vForm * 0.35) - uTime * (1.2 + vForm * 0.45)) * 6.2831853);
  vec3 col = mix(uRimColor, vBody, body);
  float a = max(rim * uRimAlpha, body * 0.92);
  col = mix(col, vHot * (1.0 + 0.35 * stripes), core);
  a = max(a, core);
  a *= top * keep * smoothstep(0.0, 0.05, y) * (1.0 - smoothstep(grown - 0.12, grown, y)) * vAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(col, a);
}
`;

const ringVertex = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iHot;
attribute vec3 iBody;
attribute vec4 iParams;
attribute vec4 iRing;
uniform float uTime;
uniform float uFadeNear;
uniform float uFadeFar;
uniform vec2 uDim;      // 變暗的程度、半徑
uniform float uDetail;
varying vec2 vUv;       // 光圈半徑 = 1
varying vec3 vHot;
varying vec3 vBody;
varying float vAlpha;
varying float vForm;
varying float vAge;
varying float vDark;
varying float vWarden;
varying float vPx;
${GLSL_COMMON}
void main() {
  float a = iRing.y;
  vForm = iRing.z;
  if (a <= 0.001 || vForm > 6.5) { ${GLSL_CULL} }
  float dist = length(cameraPosition - iPos);
  vAlpha = a * (1.0 - smoothstep(uFadeNear * 0.5, uFadeFar * 0.5, dist));
  if (vAlpha <= 0.002) { ${GLSL_CULL} }
  vAge = max(0.0, uTime - iParams.z);
  float r = max(iRing.x, 0.05);
  float reach = 1.08;
  vDark = 0.0;
  // 稀有：落地的一圈波紋；原型：周圍地面短暫變暗。只在那一小段時間把四邊形放大。
  if (vForm > 1.5 && vForm < 2.5 && vAge < 0.55 && uDetail > 0.5) reach = 3.0;
  if (vForm > 4.5 && vForm < 5.5) {
    float c = ceremonyOf(iRing.w) * 1.8 + 0.1;
    vDark = uDim.x * smoothstep(0.0, 0.12, vAge) * (1.0 - smoothstep(c * 0.5, c, vAge));
    if (vDark > 0.002) reach = max(reach, uDim.y / r);
  }
  vUv = position.xy * reach;
  vHot = iHot;
  vBody = vForm > 5.5 ? iHot * 0.18 : iBody;
  vWarden = floor(iRing.w / 10.0 + 0.001);
  vPx = dist * 0.0011 / r;
  vec3 at = iPos;
  if (vForm > 5.5) at.y = iParams.x;
  gl_Position = projectionMatrix * viewMatrix * vec4(at + vec3(vUv.x * r, 0.025, vUv.y * r), 1.0);
}
`;

const ringFragment = /* glsl */ `
uniform float uTime;
uniform vec3 uRimColor;
uniform float uRimAlpha;
uniform float uShapes;
uniform float uDetail;
varying vec2 vUv;
varying vec3 vHot;
varying vec3 vBody;
varying float vAlpha;
varying float vForm;
varying float vAge;
varying float vDark;
varying float vWarden;
varying float vPx;
${GLSL_COMMON}
${GLSL_GLYPH}
float angleOf(vec2 p) { return dot(p, p) > 1e-8 ? atan(p.x, -p.y) : 0.0; }
// 正 n 邊形：到邊的比例距離（< R 為內部）。
float ngon(vec2 p, float n) {
  float seg = 6.2831853 / n;
  float ang = angleOf(p);
  return cos(floor(0.5 + ang / seg) * seg - ang) * length(p);
}
// 稀有度形狀的內部（1）與外部（0），grow 為外擴量（描邊用）。
float shapeMask(vec2 p, float tier, float grow) {
  float d;
  if (tier < 0.5) d = abs(length(p) - 0.27) + 0.2;
  else if (tier < 1.5) d = ngon(p, 3.0) * 1.35;
  else if (tier < 2.5) d = (abs(p.x) + abs(p.y)) * 0.72;
  else if (tier < 3.5) d = ngon(p, 5.0) * 0.95;
  else if (tier < 4.5) {
    float seg = 6.2831853 / 5.0;
    float ang = abs(mod(angleOf(p) + seg * 0.5, seg) - seg * 0.5) / (seg * 0.5);
    d = length(p) / mix(1.45, 0.62, ang);
  } else d = ngon(p, 6.0) * 0.95;
  return 1.0 - smoothstep(0.27 + grow - 0.02, 0.27 + grow, d);
}
float line(float r, float at, float w) { return abs(r - at) - w; }
void main() {
  float r = length(vUv);
  if (vForm > 5.5) {
    // 拾取物：不搶眼的小光暈加一圈細線。
    if (r > 1.0) discard;
    float e = 1.0 - smoothstep(0.0, 0.05 + vPx, abs(r - 0.86));
    float a = max((1.0 - r) * (1.0 - r) * 0.7, e * 0.8) * vAlpha;
    if (a < 0.004) discard;
    gl_FragColor = vec4(mix(vBody, vHot * 0.55, e), a);
    return;
  }
  float w = 0.045 + vPx;
  float d = 1.0;
  float fill = 0.0;
  if (vForm < 0.5) {
    d = r - 0.34;
    fill = 0.0;
  } else if (vForm < 1.5) {
    d = line(r, 0.84, w * 1.5);
    fill = 1.0 - smoothstep(0.75, 0.8, r);
  } else if (vForm < 2.5) {
    d = min(line(r, 0.88, w), line(r, 0.6, w));
    fill = 1.0 - smoothstep(0.5, 0.56, r);
    float wave = vAge / 0.5;
    if (uDetail > 0.5 && wave < 1.0) d = min(d, line(r, 0.9 + wave * 1.9, 0.09 * (1.0 - wave)));
  } else if (vForm < 3.5) {
    // 三角晶紋環：外圈、內接三角、三個角上的菱形。
    float tri = abs(ngon(vUv, 3.0) - 0.42) - w;
    d = min(line(r, 0.93, w * 0.7), max(tri, r - 0.93));
    float seg = 6.2831853 / 3.0;
    float ang = mod(angleOf(vUv), seg) - seg * 0.5;
    vec2 q = vec2(sin(ang), cos(ang)) * r - vec2(0.0, 0.62);
    d = min(d, (abs(q.x) + abs(q.y)) * 0.707 - 0.09);
    fill = 1.0 - smoothstep(0.38, 0.42, ngon(vUv, 3.0));
  } else if (vForm < 4.5) {
    // 該區守序者的六字環：兩道細線夾著六個字形。
    d = min(line(r, 0.95, w * 0.6), line(r, 0.5, w * 0.6));
    float seg = 6.2831853 / 6.0;
    float ang = angleOf(vUv) + uTime * 0.12;
    float i = floor(ang / seg);
    float la = ang - (i + 0.5) * seg;
    vec2 q = vec2(sin(la) * r, cos(la) * r - 0.725) / 0.23;
    d = min(d, glyphEdge(vWarden * 6.0 + mod(i + 12.0, 6.0), vec2(q.x, q.y)) * 0.23 - vPx * 0.5);
    fill = 1.0 - smoothstep(0.42, 0.47, r);
  } else {
    // 破碎的環：每一段各自偏移，隔一陣子重新拼成另一個樣子。
    float seg = 6.2831853 / 7.0;
    float ang = angleOf(vUv) + 3.14159265;
    float i = floor(ang / seg);
    float la = abs(ang - (i + 0.5) * seg) / (seg * 0.5);
    float beat = uTime * 0.8 + i * 0.31;
    float k = floor(beat);
    float m = smoothstep(0.0, 0.35, fract(beat));
    float off = mix(hash1(i * 7.0 + k), hash1(i * 7.0 + k + 1.0), m);
    float len = 0.5 + 0.45 * mix(hash1(i * 3.0 + k), hash1(i * 3.0 + k + 1.0), m);
    d = max(line(r, 0.62 + 0.32 * off, w * 1.5), (la - len) * r * 0.45);
    d = min(d, max(line(r, 0.4, w * 0.7), 0.1 - abs(fract(ang / seg * 0.5 + uTime * 0.1) - 0.5)));
  }
  float glow = 1.0 - smoothstep(-0.02 - vPx, 0.0, d);
  float edge = 1.0 - smoothstep(0.045, 0.075 + vPx, d);
  vec3 col = vBody;
  float a = fill * 0.24;
  col = mix(col, uRimColor, edge);
  a = max(a, edge * uRimAlpha);
  col = mix(col, vHot, glow);
  a = max(a, glow);
  if (uShapes > 0.5) {
    float outline = shapeMask(vUv, vForm, 0.07);
    float shape = shapeMask(vUv, vForm, 0.0);
    col = mix(col, uRimColor, outline);
    a = max(a, outline * uRimAlpha);
    col = mix(col, vHot, shape);
    a = max(a, shape);
  }
  // 變暗：只壓在筆畫以外的地面。
  float dark = vDark * (1.0 - smoothstep(0.35, 1.0, r / 3.0));
  if (dark > a) { col = mix(vec3(0.0), col, a / max(dark, 1e-3)); a = dark; }
  a *= vAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(col, a);
}
`;

/** 槽位的資料（寫入實例屬性的值）。 */
export interface BeamSlotData {
  position: Readonly<Vec3Like>;
  /** 稀有度色（sRGB hex 字串或數字）。 */
  color: string | number;
  tier: number;
  /** 光柱不透明度（0 = 隱藏光柱）與光圈不透明度。 */
  beamAlpha: number;
  ringAlpha: number;
  /** 光柱開始長出的時間（uTime 的時鐘）。 */
  start: number;
  /** 傳說的字形：守序者 0–3（預設 0）。 */
  warden?: number;
  /** 傳說與原型的儀式長度（s；預設 config.ceremony）。 */
  ceremony?: number;
}

export class LootBeams {
  readonly root = new THREE.Group();
  readonly beamMesh: THREE.Mesh;
  readonly ringMesh: THREE.Mesh;
  readonly beamMaterial: THREE.ShaderMaterial;
  readonly ringMaterial: THREE.ShaderMaterial;
  readonly attrs: InstancedAttributes;
  readonly config: LootBeamConfig;
  private readonly free: number[] = [];
  private highWater = 0;
  private readonly used: boolean[];
  private readonly tmpHot = new THREE.Color();
  private readonly tmpBody = new THREE.Color();

  constructor(readonly capacity: number, config: LootBeamConfig = LOOT_BEAM_CONFIG) {
    this.config = config;
    this.root.name = 'loot:beams';
    const geometry = createQuadGeometry(false);
    this.attrs = new InstancedAttributes(geometry, capacity, { iPos: 3, iHot: 3, iBody: 3, iParams: 4, iRing: 4 });
    this.used = Array.from({ length: capacity }, () => false);
    const shared = {
      uTime: { value: 0 },
      uFadeNear: { value: config.fadeNear },
      uFadeFar: { value: config.fadeFar },
      uRimColor: { value: new THREE.Color(config.rimColor) },
      uRimAlpha: { value: config.rimAlpha },
      uDetail: { value: 1 },
      tGlyph: GLYPH_TEXTURE,
    };
    this.beamMaterial = new THREE.ShaderMaterial({
      name: 'loot:beam',
      vertexShader: beamVertex,
      fragmentShader: beamFragment,
      uniforms: {
        ...shared,
        uGrow: { value: config.growTime },
        uMinAngular: { value: config.minAngular },
        uNearFade: { value: new THREE.Vector2(config.nearFadeFrom, config.nearFadeTo) },
        uCoreW: { value: config.coreWidth },
        uBodyW: { value: config.bodyWidth },
        uRimW: { value: config.rimWidth },
      },
      blending: THREE.NormalBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ringMaterial = new THREE.ShaderMaterial({
      name: 'loot:ring',
      vertexShader: ringVertex,
      fragmentShader: ringFragment,
      uniforms: { ...shared, uShapes: { value: config.shapes }, uDim: { value: new THREE.Vector2(config.dimAlpha, config.dimRadius) } },
      blending: THREE.NormalBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.beamMesh = new THREE.Mesh(geometry, this.beamMaterial);
    this.beamMesh.name = 'loot:beam';
    this.ringMesh = new THREE.Mesh(geometry, this.ringMaterial);
    this.ringMesh.name = 'loot:ring';
    for (const m of [this.beamMesh, this.ringMesh]) {
      m.frustumCulled = false;
      m.castShadow = false;
      m.receiveShadow = false;
    }
    // 光圈先畫（貼地），光柱後畫。
    this.ringMesh.renderOrder = 4;
    this.beamMesh.renderOrder = 6;
    this.root.add(this.ringMesh, this.beamMesh);
  }

  /** 使用中的槽位數。 */
  get count(): number {
    return this.highWater - this.free.length;
  }

  /** 配置一個槽位（滿了回傳 -1）。 */
  alloc(): number {
    let i: number;
    if (this.free.length > 0) i = this.free.pop()!;
    else if (this.highWater < this.capacity) i = this.highWater++;
    else return -1;
    this.used[i] = true;
    return i;
  }

  /** 釋放槽位（隱藏）。 */
  release(i: number): void {
    if (i < 0 || i >= this.capacity || !this.used[i]) return;
    this.used[i] = false;
    const par = this.attrs.array('iParams');
    const ring = this.attrs.array('iRing');
    par[i * 4 + 3] = 0;
    ring[i * 4 + 1] = 0;
    this.attrs.touch(i);
    this.free.push(i);
  }

  /** 寫入整個槽位。 */
  set(i: number, d: Readonly<BeamSlotData>): void {
    if (i < 0 || i >= this.capacity) return;
    const cfg = this.config;
    const hot = beamHotColor(d.color, cfg, this.tmpHot);
    const body = beamBodyColor(d.color, cfg, this.tmpBody);
    const a = this.attrs;
    const pos = a.array('iPos');
    const h = a.array('iHot');
    const b = a.array('iBody');
    const par = a.array('iParams');
    const ring = a.array('iRing');
    pos[i * 3] = d.position.x;
    pos[i * 3 + 1] = d.position.y;
    pos[i * 3 + 2] = d.position.z;
    h[i * 3] = hot.r;
    h[i * 3 + 1] = hot.g;
    h[i * 3 + 2] = hot.b;
    b[i * 3] = body.r;
    b[i * 3 + 1] = body.g;
    b[i * 3 + 2] = body.b;
    par[i * 4] = tierValue(cfg.heights, d.tier);
    par[i * 4 + 1] = tierValue(cfg.widths, d.tier);
    par[i * 4 + 2] = d.start;
    par[i * 4 + 3] = Math.max(0, d.beamAlpha);
    ring[i * 4] = tierValue(cfg.ringRadii, d.tier);
    ring[i * 4 + 1] = Math.max(0, d.ringAlpha);
    ring[i * 4 + 2] = d.tier;
    ring[i * 4 + 3] = Math.max(0, Math.trunc(d.warden ?? 0)) * 10 + Math.min(9, Math.max(0.01, d.ceremony ?? cfg.ceremony));
    a.touch(i);
  }

  /** 拾取物：地上的光暈（groundY、halo = 半徑）與短尾（tail = 往後拉的向量；null = 沒有）。 */
  setPickup(i: number, p: Readonly<Vec3Like>, glow: THREE.Color, groundY: number, halo: number, alpha: number, tail: Readonly<Vec3Like> | null): void {
    if (i < 0 || i >= this.capacity) return;
    const a = this.attrs;
    const pos = a.array('iPos');
    const h = a.array('iHot');
    const b = a.array('iBody');
    const par = a.array('iParams');
    const ring = a.array('iRing');
    pos[i * 3] = p.x;
    pos[i * 3 + 1] = p.y;
    pos[i * 3 + 2] = p.z;
    h[i * 3] = glow.r;
    h[i * 3 + 1] = glow.g;
    h[i * 3 + 2] = glow.b;
    b[i * 3] = tail?.x ?? 0;
    b[i * 3 + 1] = tail?.y ?? 0;
    b[i * 3 + 2] = tail?.z ?? 0;
    par[i * 4] = groundY;
    par[i * 4 + 1] = 0.07;
    par[i * 4 + 2] = 0;
    par[i * 4 + 3] = tail ? alpha : 0;
    ring[i * 4] = halo;
    ring[i * 4 + 1] = alpha;
    ring[i * 4 + 2] = LOOT_FORM.pickup;
    ring[i * 4 + 3] = 0;
    a.touch(i);
  }

  /** 寶箱蓋縫的光扇：底邊中央 p、半寬與高（m）、不透明度。 */
  setSeam(i: number, p: Readonly<Vec3Like>, color: string | number, halfWidth: number, height: number, alpha: number): void {
    this.set(i, { position: p, color, tier: 0, beamAlpha: alpha, ringAlpha: 0, start: -1e3 });
    const par = this.attrs.array('iParams');
    par[i * 4] = height;
    par[i * 4 + 1] = halfWidth;
    this.attrs.array('iRing')[i * 4 + 2] = LOOT_FORM.seam;
  }

  /** 低畫質：省略落地波紋。 */
  setDetail(on: boolean): void {
    this.beamMaterial.uniforms.uDetail!.value = on ? 1 : 0;
  }

  /** 只更新位置（飛行中的掉落物）。 */
  setPosition(i: number, p: Readonly<Vec3Like>): void {
    if (i < 0 || i >= this.capacity) return;
    const pos = this.attrs.array('iPos');
    if (pos[i * 3] === p.x && pos[i * 3 + 1] === p.y && pos[i * 3 + 2] === p.z) return;
    pos[i * 3] = p.x;
    pos[i * 3 + 1] = p.y;
    pos[i * 3 + 2] = p.z;
    this.attrs.touch(i);
  }

  /** 只更新不透明度（設定改變、光圈淡入）。 */
  setAlpha(i: number, beamAlpha: number, ringAlpha: number): void {
    if (i < 0 || i >= this.capacity) return;
    const par = this.attrs.array('iParams');
    const ring = this.attrs.array('iRing');
    if (par[i * 4 + 3] === beamAlpha && ring[i * 4 + 1] === ringAlpha) return;
    par[i * 4 + 3] = beamAlpha;
    ring[i * 4 + 1] = ringAlpha;
    this.attrs.touch(i);
  }

  /** 每畫面：時間與設定 uniform、上傳改過的槽位。 */
  update(time: number): void {
    const cfg = this.config;
    const bu = this.beamMaterial.uniforms;
    bu.uTime!.value = time;
    bu.uFadeNear!.value = cfg.fadeNear;
    bu.uFadeFar!.value = Math.max(cfg.fadeNear + 0.01, cfg.fadeFar);
    bu.uRimAlpha!.value = cfg.rimAlpha;
    (bu.uRimColor!.value as THREE.Color).setHex(cfg.rimColor);
    bu.uGrow!.value = cfg.growTime;
    bu.uMinAngular!.value = cfg.minAngular;
    (bu.uNearFade!.value as THREE.Vector2).set(cfg.nearFadeFrom, Math.max(cfg.nearFadeFrom + 0.01, cfg.nearFadeTo));
    bu.uCoreW!.value = cfg.coreWidth;
    bu.uBodyW!.value = cfg.bodyWidth;
    bu.uRimW!.value = cfg.rimWidth;
    (this.ringMaterial.uniforms.uDim!.value as THREE.Vector2).set(cfg.dimAlpha, cfg.dimRadius);
    this.ringMaterial.uniforms.uShapes!.value = cfg.shapes;
    this.attrs.flush();
    (this.beamMesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.highWater;
  }

  clear(): void {
    for (let i = 0; i < this.highWater; i++) if (this.used[i]) this.release(i);
    this.free.length = 0;
    this.highWater = 0;
    this.attrs.flush();
    (this.beamMesh.geometry as THREE.InstancedBufferGeometry).instanceCount = 0;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.beamMesh.geometry.dispose();
    this.beamMaterial.dispose();
    this.ringMaterial.dispose();
  }
}
