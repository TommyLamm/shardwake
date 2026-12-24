// 天空球的著色器（M7-08 從 Sky.ts 拆出來）：漸層、碎晶環的遠景光帶、氣態巨星、極光、兩層雲、恆星與日冕，全部在同一個程式裡。
// - 每個元素都是「強度 0 就跳過」的分支，換天候只改 uniform，不會多編譯著色器。
// - 反鋸齒：碎晶與環的邊緣用 uPx（一個像素張開的弧度）算覆蓋率，不用 step，所以 1080p 與 4K 都不會閃爍或出現摩爾紋。
// - 畫質：uDetail（0 低、1 中、2 高、3 極致）決定雲的疊層數、第二層雲與巨星的雲帶層數；中、低的運算量不高於 M7-07 的天空。
// - 近處翻滾的碎晶、天頂的裂紋是網格（world/vista/skyProps.ts），畫在天空球前面。
import { HEIGHT_FOG_GLSL } from '@/world/Atmosphere';

/** 天空的高度霧走多遠（m）：約等於遠景的距離。 */
const SKY_HAZE_DISTANCE = 450;

export const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}
`;

/** 漸層（遠景的著色器也用同一個函式算大氣的顏色）。d 是單位向量。 */
export const SKY_GRADIENT_GLSL = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uBand;
uniform float uPower;
uniform float uBandStrength;
uniform float uBandSharpness;
vec3 skyGradient(float y) {
  vec3 col = y >= 0.0
    ? mix(uHorizon, uZenith, pow(clamp(y, 0.0, 1.0), uPower))
    : mix(uHorizon, uGround, clamp(-y * 6.0, 0.0, 1.0));
  return col + uBand * uBandStrength * exp(-abs(y) * uBandSharpness);
}
`;

export const SKY_FRAGMENT = /* glsl */ `
#define SKY_HAZE_DISTANCE ${SKY_HAZE_DISTANCE.toFixed(1)}
${SKY_GRADIENT_GLSL}
uniform float uIntensity;
uniform float uDetail;
uniform float uPx;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunCos;
uniform float uSunDisc;
uniform float uSunGlow;
uniform float uSunGlowPower;
uniform vec3 uPlanetDir;
uniform vec3 uPlanetRight;
uniform vec3 uPlanetUp;
uniform float uPlanetSin;
uniform vec3 uPlanetA;
uniform vec3 uPlanetB;
uniform float uPlanetStrength;
uniform float uPlanetBands;
uniform float uPlanetHaze;
/* 相位（往正面打光多少）、風暴眼、大氣邊光、日冕 */
uniform vec4 uPlanetFx;
uniform vec3 uBeltNormal;
uniform vec3 uBeltGap;
uniform vec3 uBeltColor;
uniform float uBeltStrength;
uniform float uBeltSin;
uniform float uBeltSparkle;
uniform float uBeltGapHalf;
uniform float uCloudCover;
uniform float uCloudSoft;
uniform float uCloudScale;
uniform vec3 uCloudColor;
uniform vec3 uCloudShade;
uniform vec2 uCloudOffset;
uniform float uCirrus;
uniform vec4 uSea;
uniform vec3 uSeaColor;
uniform vec3 uSeaShade;
uniform float uAurora;
uniform vec3 uAuroraA;
uniform vec3 uAuroraB;
uniform float uTime;
varying vec3 vDir;
${HEIGHT_FOG_GLSL}
float cloudHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float cloudNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cloudHash(i), cloudHash(i + vec2(1.0, 0.0)), f.x), mix(cloudHash(i + vec2(0.0, 1.0)), cloudHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
/* n 層疊加，平均維持 0.5 */
float cloudFbm(vec2 p, int n) {
  float s = 0.0;
  float a = 0.5;
  float w = 0.0;
  for (int i = 0; i < 5; i++) {
    if (i >= n) break;
    s += a * cloudNoise(p);
    w += a;
    p = mat2(1.62, 1.18, -1.18, 1.62) * p + 7.3;
    a *= 0.5;
  }
  return s / w;
}

/* 碎晶環的一層碎片：格子座標 q（一格一塊），px = 一個像素是幾格。回傳亮度（0–1）。 */
float beltShards(vec2 q, float px, float amount) {
  vec2 id = floor(q);
  float pick = cloudHash(id + 17.0);
  if (pick > amount) return 0.0;
  float a = cloudHash(id + 3.7) * 6.2832;
  float size = 0.1 + 0.26 * pick / amount;
  vec2 f = fract(q) - 0.5 - (vec2(cloudHash(id + 9.1), cloudHash(id + 5.3)) - 0.5) * (0.9 - 2.0 * size);
  f = mat2(cos(a), sin(a), -sin(a), cos(a)) * f;
  /* 菱形，長短比 2 : 1；邊緣依像素大小變軟，比一個像素小的碎片只剩一點亮度 */
  float e = abs(f.x) + abs(f.y) * 2.0 - size;
  float facet = f.y > 0.0 ? 1.0 : 0.55;
  return clamp(0.5 - e / max(px * 2.0, 0.02), 0.0, 1.0) * facet * min(1.0, size / (px * 1.5));
}

void main() {
  vec3 d = normalize(vDir);
  float y = d.y;
  vec3 col = skyGradient(y);
  bool rich = uDetail > 1.5;
  float sd = dot(d, uSunDir);

  /* ── 碎晶環：環面上的角度 phi（0 = 缺口中央）與離中線的距離 bd（1 = 帶寬） ── */
  float beltFront = 0.0;
  if (uBeltStrength > 0.0 && y > -0.05) {
    float off = dot(d, uBeltNormal);
    float bd = off / max(uBeltSin, 1e-4);
    if (abs(bd) < 5.0) {
      float phi = atan(dot(d, cross(uBeltNormal, uBeltGap)), dot(d, uBeltGap));
      float gapNoise = cloudNoise(vec2(phi * 26.0, bd * 1.6)) - 0.5;
      float gap = smoothstep(uBeltGapHalf * 0.72, uBeltGapHalf * 1.35, abs(phi) + gapNoise * uBeltGapHalf * 0.7);
      float fade = smoothstep(-0.03, 0.14, y);
      float clump = cloudNoise(vec2(phi * 9.0, bd * 0.7 + 4.0));
      float px = uPx / max(uBeltSin, 1e-4);
      /* 後層：寬而淡的光帶加細碎的閃光；前層：窄、亮、看得出一塊一塊 */
      float dust = exp(-bd * bd * 0.45) * (0.45 + 0.75 * clump);
      float back = 0.42 * dust;
      if (rich) back += 0.5 * beltShards(vec2(phi / uBeltSin * 3.1, bd * 3.1 + 7.0), px * 3.1, uBeltSparkle * exp(-bd * bd * 0.3));
      float lane = bd + 0.5;
      beltFront = 0.5 * exp(-lane * lane * 3.0) * (0.55 + 0.6 * clump) + beltShards(vec2(phi / uBeltSin * 1.15, bd * 1.15), px * 1.15, uBeltSparkle * 0.85 * exp(-bd * bd * 0.35));
      back *= gap;
      beltFront *= mix(0.06, 1.0, gap) * fade * uBeltStrength;
      col = mix(col, uBeltColor, clamp(back * uBeltStrength * fade, 0.0, 1.0));
    }
  }

  /* ── 氣態巨星：球面法線、三層雲帶、風暴眼、晝夜交界、大氣邊光 ── */
  float corona = 0.0;
  float covered = 0.0;
  if (uPlanetStrength > 0.0 && dot(d, uPlanetDir) > 0.0) {
    vec2 c = vec2(dot(d, uPlanetRight), dot(d, uPlanetUp)) / uPlanetSin;
    float r = length(c);
    if (r < 1.35) {
      float aa = max(uPx / uPlanetSin, 0.0008) * 1.5;
      vec3 sp = vec3(dot(uSunDir, uPlanetRight), dot(uSunDir, uPlanetUp), uPlanetFx.x - dot(uSunDir, uPlanetDir));
      sp = normalize(sp + vec3(0.0, 0.0, 1e-3));
      float edge = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, r);
      vec2 cn = c / max(r, 1e-4);
      if (edge > 0.0) {
        vec3 n = vec3(c, sqrt(max(0.0, 1.0 - r * r)));
        /* 自轉軸傾斜約 16 度；緯線在球面上是彎的 */
        vec3 g = vec3(n.x * 0.961 + n.y * 0.276, n.y * 0.961 - n.x * 0.276, n.z);
        g.yz = mat2(0.94, 0.34, -0.34, 0.94) * g.yz;
        float lat = g.y;
        float lon = atan(g.x, g.z);
        /* 風暴眼：附近的雲帶被捲進去 */
        vec2 st = vec2((lon + 0.42) * 0.72, lat + 0.3);
        float sr = length(st * vec2(1.0, 1.9));
        float eye = uPlanetFx.y * exp(-sr * sr * 46.0);
        float tw = eye * 5.0;
        vec2 sw = mat2(cos(tw), sin(tw), -sin(tw), cos(tw)) * st;
        lat = mix(lat, sw.y - 0.3, step(0.01, eye));
        float flow = cloudNoise(vec2(lon * 3.2 + uTime * 0.012, lat * 13.0));
        float bands = sin(lat * uPlanetBands * 1.5708 + (flow - 0.5) * 2.4);
        vec3 surf = mix(uPlanetA, uPlanetB, 0.5 + 0.5 * bands);
        if (uDetail > 0.5) {
          float streak = cloudNoise(vec2(lon * 6.0 - uTime * 0.02, lat * 46.0 + flow * 2.0));
          surf *= 0.84 + 0.32 * streak;
        }
        if (rich) {
          float wisp = cloudFbm(vec2(lon * 4.5 + uTime * 0.03 + flow, lat * 19.0), 3);
          surf = mix(surf, uPlanetA * 1.12, smoothstep(0.52, 0.8, wisp) * 0.6);
        }
        surf = mix(surf, mix(uPlanetB * 0.7, uPlanetA * 1.15, smoothstep(0.2, 0.75, eye)), smoothstep(0.08, 0.5, eye) * 0.8);
        float day = smoothstep(-0.12, 0.42, dot(n, sp));
        float lit = day * (0.55 + 0.45 * clamp(dot(n, sp), 0.0, 1.0));
        /* 夜側：比背後的天空稍暗，看得出是一顆球；日蝕時幾乎全黑 */
        vec3 night = col * (0.8 - 0.62 * uPlanetFx.w);
        vec3 body = mix(night, surf * lit, clamp(day * 1.4, 0.0, 1.0));
        float limb = pow(1.0 - n.z, 3.0);
        body = mix(body, mix(col, uPlanetA, 0.35 * day), clamp(uPlanetHaze * day + limb * 0.5, 0.0, 1.0));
        col = mix(col, body, edge * uPlanetStrength);
        covered = edge * uPlanetStrength;
      }
      /* 大氣邊光：貼著日側的薄薄一圈 */
      float rim = exp(-abs(r - 1.0) * 26.0) * uPlanetFx.z;
      float side = 0.5 + 0.5 * dot(cn, normalize(sp.xy + 1e-4));
      col += uPlanetA * rim * uPlanetStrength * (0.12 + 0.6 * side * side) * 0.55;
      if (uPlanetFx.w > 0.0) {
        /* 日冕：圓盤外的一圈亮光與放射狀的絲 */
        float out0 = max(r - 1.0, 0.0);
        float ang = atan(cn.y, cn.x);
        float ray = 0.6 + 0.4 * cloudNoise(vec2(ang * 5.0 + 20.0, 2.0)) + 0.35 * (cloudNoise(vec2(ang * 17.0 + 60.0, uTime * 0.05)) - 0.5);
        corona = (1.0 - edge) * (exp(-out0 * 26.0) * 1.15 + exp(-out0 * 7.0) * 0.42 * ray) * uPlanetFx.w * smoothstep(1.35, 1.1, r);
      }
    }
  }
  /* 前層的碎晶在巨星前面 */
  col = mix(col, uBeltColor, clamp(beltFront, 0.0, 1.0));

  /* ── 極光：兩片彩帶。下緣清楚，往上拉出直條的光 ── */
  if (uAurora > 0.0 && y > 0.05) {
    vec2 q = d.xz / (y + 0.32);
    vec3 glow = vec3(0.0);
    for (int i = 0; i < 2; i++) {
      float k = float(i);
      vec2 dir = i == 0 ? vec2(0.94, 0.34) : vec2(0.82, -0.57);
      float along = dot(q, dir);
      float across = dot(q, vec2(-dir.y, dir.x)) + 0.55 - k * 1.25;
      float wave = 0.34 * sin(along * 1.7 + uTime * 0.05 + k * 2.0) + 0.16 * sin(along * 4.1 - uTime * 0.08);
      float h = across - wave;
      float curtain = smoothstep(-0.035, 0.02, h) * exp(-max(h, 0.0) * 3.4);
      float rays = 0.45 + 0.55 * cloudNoise(vec2(along * 15.0 + k * 9.0, uTime * 0.12));
      float ends = exp(-along * along * 0.16);
      glow += mix(uAuroraA, uAuroraB, clamp(h * 2.2, 0.0, 1.0)) * curtain * rays * ends * (1.0 - 0.35 * k);
    }
    col += glow * uAurora * smoothstep(0.05, 0.22, y) * (1.0 - covered);
  }

  /* ── 雲：上半是主雲層與捲雲，下半是平台下方的雲海 ── */
  float cloud = 0.0;
  int octaves = uDetail > 1.5 ? 5 : uDetail > 0.5 ? 4 : 3;
  if (y > 0.0) {
    float fade = smoothstep(0.0, 0.22, y);
    if (uCirrus > 0.0 && rich) {
      vec2 hp = d.xz / (y + 0.3) * 0.9 + uCloudOffset * 0.35;
      hp += (cloudNoise(hp * 1.3) - 0.5) * 0.6;
      float wisp = cloudFbm(vec2(dot(hp, vec2(0.86, 0.51)) * 1.7, dot(hp, vec2(-0.51, 0.86)) * 4.6), 4);
      /* 巨星前面的雲薄一點，日蝕時幾乎不遮：主景看得出是一顆球 */
      float ci = smoothstep(0.55, 0.95, wisp) * uCirrus * fade * (1.0 - covered * mix(0.5, 0.95, uPlanetFx.w));
      col = mix(col, mix(uHorizon, uCloudColor, 0.7), ci * 0.5);
    }
    if (uCloudCover > 0.0) {
      vec2 cp = d.xz / (y + 0.16) * uCloudScale + uCloudOffset;
      float warp = cloudNoise(cp * 0.7 + 3.1);
      float n = cloudFbm(cp + warp * 0.9, octaves);
      float toSun = cloudFbm(cp + warp * 0.9 + uSunDir.xz * 0.22, rich ? 5 : 2);
      float th = 0.78 - uCloudCover * 0.56;
      cloud = smoothstep(th, th + uCloudSoft, n);
      float light = clamp(0.62 + (n - toSun) * 3.2 - cloud * 0.3, 0.0, 1.0);
      light = mix(light, 1.0, pow(max(sd, 0.0), 6.0) * 0.5 * (1.0 - uPlanetFx.w));
      vec3 cc = mix(uCloudShade, uCloudColor, light);
      cloud *= fade * 0.94 * (1.0 - covered * mix(0.62, 0.9, uPlanetFx.w));
      col = mix(col, mix(uHorizon, cc, 0.35 + 0.65 * fade), cloud);
    }
  } else if (uSea.x > 0.0) {
    /* 雲海：腳下約 uSea.y 公尺的平面；越遠越融進地平線 */
    vec2 sp2 = (cameraPosition.xz + d.xz / max(-y, 0.012) * uSea.y) * uSea.z + uCloudOffset * 0.8;
    float near = smoothstep(0.0, 0.2, -y);
    float n = cloudFbm(sp2, rich ? 5 : 3);
    float lit = rich ? clamp(0.5 + (n - cloudFbm(sp2 + uSunDir.xz * 0.3, 3)) * 3.0, 0.0, 1.0) : clamp(n * 1.7 - 0.35, 0.0, 1.0);
    vec3 sea = mix(uSeaShade, uSeaColor, clamp(lit * 0.75 + smoothstep(0.35, 0.75, n) * 0.35, 0.0, 1.0));
    col = mix(col, sea, near * uSea.x * smoothstep(0.12, 0.42, n + 0.12));
  }
  col *= uIntensity;
  /* 恆星光盤與光暈（方向與方向光一致；光盤是 HDR，會泛光）。巨星擋在前面時只剩日冕 */
  if (uSunDisc > 0.0 || uSunGlow > 0.0) {
    float disc = smoothstep(uSunCos - 0.00012, uSunCos + 0.00012, sd);
    disc *= (1.0 - cloud * 0.92) * (1.0 - covered);
    col += uSunColor * (uSunDisc * disc + uSunGlow * pow(max(sd, 0.0), uSunGlowPower) * (1.0 - covered * uPlanetFx.w));
  }
  col += uSunColor * corona * (1.0 - cloud * 0.6);
  /* 高度霧（M7-03）：地平線附近的天空沉進霧裡，和遠處的牆、遠景接得起來；恆星本身只蓋掉一半 */
  vec4 haze = swHeightFog(d * SKY_HAZE_DISTANCE, cameraPosition.y);
  col = mix(col, haze.rgb, haze.a * (1.0 - 0.5 * smoothstep(0.98, 1.0, sd)));
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;
