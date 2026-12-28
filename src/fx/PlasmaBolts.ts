// 投射物（M1-11；M7-18：玩家的電漿彈是有體積、表面流動的球，敵方的一律是黑芯亮緣的尖刺）：發光球 + 拖尾（沿速度方向拉長、面向相機的四邊形，片段著色器畫出亮核、光暈與漸細的尾巴），一個 draw call。
// 每畫面依 Ballistics 的投射物池（插值後的位置）重寫實例屬性；投射物最多 32 個（與 Ballistics 的池相同）。
import * as THREE from 'three';
import { FX_LOOK_UNIFORMS, GLSL_BILLBOARD_SIDE, GLSL_FX_RIM, InstancedAttributes, createQuadGeometry, writeColor } from '@/fx/instanced';
import type { Vec3Like } from '@/physics/Physics';

/** 敵方彈體在畫面上最窄幾個畫素（M7-19）。 */
export const BOLT_MIN_PIXELS = 4.5;

const vertexShader = /* glsl */ `
attribute vec3 aHead;
attribute vec3 aTail;
attribute vec4 aParams; // 發光半徑、樣式（0 光點、1 黑芯的尖刺、2 花粉球、3 電漿球）、亂數、-
attribute vec3 aColor;
varying vec2 vSeg; // 沿線（m，0 = 尾端）、橫向（m）
varying float vLen;
varying float vR;
flat varying float vStyle;
flat varying float vSeed;
varying float vNear;
varying vec3 vColor;
uniform float uPixel;
${GLSL_BILLBOARD_SIDE}
void main() {
  vec3 d = aHead - aTail;
  float len = length(d);
  vec3 axis = len > 1e-4 ? d / len : vec3(0.0, 0.0, -1.0);
  float r = aParams.x;
  // 敵方的彈體（尖刺、花粉球）在畫面上至少這麼寬：遠處的也看得到（判定不變）。
  if (aParams.y > 0.5 && aParams.y < 2.5) {
    float depth = -(viewMatrix * vec4(aHead, 1.0)).z;
    r = max(r, max(depth, 0.0) * uPixel / projectionMatrix[1][1] * ${(BOLT_MIN_PIXELS / 1.24).toFixed(3)});
  }
  float s = mix(-r, len + r, position.x);
  vec3 p = aTail + axis * s;
  vec3 side = billboardSide(axis, p);
  vec3 world = p + side * (position.y * r);
  vSeg = vec2(s, position.y * r);
  vLen = len;
  vR = r;
  vStyle = aParams.y;
  vSeed = aParams.z;
  vColor = aColor;
  // 擦過鏡頭的尖刺不會糊滿畫面。
  vNear = smoothstep(0.5, 1.4, length(cameraPosition - p));
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const fragmentShader = /* glsl */ `
uniform float uTime;
varying vec2 vSeg;
varying float vLen;
varying float vR;
flat varying float vStyle;
flat varying float vSeed;
varying float vNear;
varying vec3 vColor;
${GLSL_FX_RIM}
void main() {
  float r = max(vR, 1e-4);
  if (vStyle > 2.5) {
    // 電漿球（玩家）：像一顆有厚度的球，表面兩股流紋繞著轉，邊緣一圈換成外緣色，後面拖一條短的旋渦。
    vec2 q = vec2(vSeg.x - vLen, vSeg.y) / (r * 0.62);
    float d2 = dot(q, q);
    float aa = fwidth(vSeg.y) / (r * 0.62) + 1e-4;
    float body = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, sqrt(d2));
    float z = sqrt(max(0.0, 1.0 - d2));
    vec3 n = vec3(q, z);
    float time = uTime * 5.0 + vSeed * 20.0;
    vec3 w = n * 2.6 + vec3(-time, time * 0.4, 0.0);
    w += 0.8 * sin(w.yzx * 1.7);
    float flow = pow(0.5 + 0.5 * sin(w.x + w.y * 1.2) * cos(w.z), 2.0);
    float rim_ = pow(1.0 - z, 2.0);
    float along = clamp(vSeg.x / max(vLen, 1e-4), 0.0, 1.0);
    float sway = sin(vSeg.x * 9.0 + time * 2.0) * 0.16 * (1.0 - along);
    float hw = max(1e-4, r * 0.4 * along);
    float trail = vSeg.x > 0.0 && vSeg.x < vLen ? (1.0 - smoothstep(0.4, 1.0, abs(vSeg.y - sway * r) / hw)) * along * along * 0.7 : 0.0;
    float halo = exp(-max(0.0, d2 - 1.0) * 1.6) * (1.0 - body) * 0.4 * (1.0 - smoothstep(1.3, 1.6, sqrt(d2)));
    vec3 ivory = vec3(1.0, 0.92, 0.76) * max(vColor.r, max(vColor.g, vColor.b));
    vec3 hot = mix(ivory * (0.12 + 1.5 * flow * flow), vColor * 1.15, smoothstep(0.12, 0.6, rim_));
    float k = max(body, max(halo, trail * (1.0 - body)));
    gl_FragColor = fxRim(mix(vColor * 0.8, hot, body), min(1.0, k), min(1.0, max(body, halo * 1.6)));
    return;
  }
  if (vStyle > 1.5) {
    // 花粉球（萌芽主機）：黑芯、亮的外緣，最寬處 = 判定的直徑（r 的 0.62）；外面一圈淡淡的絨毛，殘影很短。
    vec2 q = vec2(vSeg.x - vLen, vSeg.y);
    float d = length(q);
    float hw = r * 0.62;
    float aa = fwidth(vSeg.y) + 1e-4;
    float body = 1.0 - smoothstep(hw - aa, hw + aa, d);
    // 黑芯邊緣有八個圓突，像花粉粒。
    float a = atan(q.y, q.x);
    float black = 1.0 - smoothstep(-aa, aa, d - hw * (0.6 + 0.07 * cos(a * 8.0)));
    float hair = smoothstep(0.25, 0.9, cos(a * 18.0 + 0.6 * sin(a * 5.0))) * (1.0 - smoothstep(hw, r * 0.98, d)) * 0.34;
    float along = clamp(vSeg.x / max(vLen, 1e-4), 0.0, 1.0);
    float trail = step(vSeg.x, vLen) * (1.0 - smoothstep(hw * along * 0.5, hw * along * 0.8 + aa, abs(vSeg.y))) * along * along * 0.3;
    float line = max(body * (1.0 - black), max(hair, trail) * (1.0 - body));
    // 與尖刺相同：黑芯蓋住背景，紅邊不過亮。
    vec3 col = mix(vColor * 0.36, vec3(0.012, 0.002, 0.004), black * body);
    gl_FragColor = vec4(col, max(body, line) * vNear);
    return;
  }
  if (vStyle > 0.5) {
    // 尖刺（敵方子彈與 Boss 的散射）：黑芯、亮的外緣，頭端比球心往前半徑，尾端收細。碰撞仍是球：最寬處在球心。
    float s = vSeg.x - vLen;
    float front = clamp(1.0 - s / r, 0.0, 1.0);
    float back = clamp(1.0 + s / max(vLen * 0.62, r * 2.0), 0.0, 1.0);
    float hw = r * 0.62 * (s > 0.0 ? front : back);
    float x = abs(vSeg.y);
    float aa = fwidth(vSeg.y) + 1e-4;
    float body = 1.0 - smoothstep(hw - aa, hw + aa, x);
    // 黑芯要真的蓋住背景、紅邊不能亮到變粉紅（M7-18）：光暈只畫在外面，邊的寬度至少兩個畫素。
    float inner = min(hw * 0.68, hw - 2.0 * aa);
    float black = inner > 0.0 ? 1.0 - smoothstep(inner - aa, inner + aa, x) : 0.0;
    float glow_ = exp(-pow(x / max(hw * 1.5, r * 0.18), 2.0)) * (s > 0.0 ? front : back) * 0.5 * (1.0 - body) * (1.0 - smoothstep(r * 0.6, r * 0.98, x));
    vec3 col = mix(vColor * 0.34, vec3(0.012, 0.002, 0.004), black * body);
    // 遠處只剩幾個畫素時，外面一圈深色：飛過敵人身上、紅色的燈火前面仍然分得開。
    float far_ = smoothstep(0.12, 0.3, aa / max(hw, 1e-4));
    float ring = (1.0 - body) * (1.0 - smoothstep(hw + aa * 1.2, hw + aa * 2.6, x)) * (s > 0.0 ? step(0.02, front) : step(0.35, back)) * far_ * 0.75;
    col = mix(col, vec3(0.012, 0.002, 0.004), step(glow_, ring) * (1.0 - body));
    glow_ = max(glow_, ring);
    gl_FragColor = vec4(col, max(body, glow_) * vNear);
    return;
  }
  vec2 h = vec2(vSeg.x - vLen, vSeg.y) / r;
  float dh = dot(h, h);
  float core = exp(-dh * 9.0) * 2.5;
  float halo = exp(-dh * 2.2) * 0.9;
  float along = clamp(vSeg.x / max(vLen, 1e-4), 0.0, 1.0);
  float width = mix(0.15, 0.45, along);
  float trail = vSeg.x > 0.0 && vSeg.x < vLen ? exp(-pow(vSeg.y / (r * width), 2.0)) * along * along * 0.8 : 0.0;
  float k = core + halo + trail;
  // 深色外緣：光暈外的一圈與拖尾兩側。
  float rim = exp(-dh * 1.1) * 0.85 + (vSeg.x > 0.0 && vSeg.x < vLen ? exp(-pow(vSeg.y / (r * width * 1.8), 2.0)) * along * 0.6 : 0.0);
  gl_FragColor = fxRim(vColor * k, min(1.0, k), min(1.0, rim));
}
`;

/** 敵方投射物的拖尾倍率（1 = 平常）：時間緩流時加長，像凍住的殘影，看得到彈道（M7-07）。 */
export const HOSTILE_BOLT_LOOK = { trail: 1 };

/** 投射物的畫法；dart 與 pollen 的最寬處 = 發光半徑的 0.62 倍（BOLT_CORE）。 */
export const BOLT_STYLE = { plasma: 0, dart: 1, pollen: 2, orb: 3 } as const;
export const BOLT_CORE = 0.62;

/** 流紋的時鐘（所有投射物共用；WeaponFx 推進）。 */
export const BOLT_TIME = { value: 0 };
/** 一個畫素佔畫面高度的比例 × 2（VfxSystem 每畫面更新）。 */
export const BOLT_PIXEL = { value: 2 / 1080 };

const _c = new THREE.Color();

export interface BoltSource {
  readonly position: Readonly<Vec3Like>;
  readonly previousPosition: Readonly<Vec3Like>;
  readonly velocity: Readonly<Vec3Like>;
  readonly origin: Readonly<Vec3Like>;
}

export class PlasmaBolts {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly attrs: InstancedAttributes;
  count = 0;

  constructor(readonly capacity: number) {
    const geometry = createQuadGeometry(true);
    this.attrs = new InstancedAttributes(geometry, capacity, { aHead: 3, aTail: 3, aParams: 4, aColor: 3 });
    this.material = new THREE.ShaderMaterial({
      name: 'fx:bolts',
      vertexShader,
      fragmentShader,
      uniforms: { uTime: BOLT_TIME, uPixel: BOLT_PIXEL, ...FX_LOOK_UNIFORMS },
      blending: THREE.NormalBlending,
      transparent: true,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.name = 'fx:bolts';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 6;
  }

  /** 開始一個畫面的寫入。 */
  begin(): void {
    this.count = 0;
  }

  /**
   * 加入一顆投射物（插值係數 alpha）；回傳是否寫入（滿了忽略）。
   * style = BOLT_STYLE（dart 黑芯的尖刺、pollen 圓的花粉球：Boss 的散射）；shift × shiftWeight 是畫面上的位移（投射物從眼睛射出，剛發射時把外觀往槍口偏，飛遠後歸零）。
   */
  add(
    src: BoltSource,
    alpha: number,
    radius: number,
    trail: number,
    color: THREE.ColorRepresentation,
    intensity: number,
    shift: Readonly<Vec3Like> | null = null,
    shiftWeight = 0,
    style: number = BOLT_STYLE.plasma,
  ): boolean {
    if (this.count >= this.capacity) return false;
    const i = this.count++;
    const head = this.attrs.array('aHead');
    const tail = this.attrs.array('aTail');
    const par = this.attrs.array('aParams');
    const col = this.attrs.array('aColor');
    const p = src.position;
    const q = src.previousPosition;
    const sw = shift ? shiftWeight : 0;
    const hx = q.x + (p.x - q.x) * alpha + (shift ? shift.x * sw : 0);
    const hy = q.y + (p.y - q.y) * alpha + (shift ? shift.y * sw : 0);
    const hz = q.z + (p.z - q.z) * alpha + (shift ? shift.z * sw : 0);
    const v = src.velocity;
    const sp = Math.hypot(v.x, v.y, v.z) || 1;
    const o = src.origin;
    const traveled = Math.hypot(q.x + (p.x - q.x) * alpha - o.x, q.y + (p.y - q.y) * alpha - o.y, q.z + (p.z - q.z) * alpha - o.z);
    const len = Math.min(trail, traveled);
    head[i * 3] = hx;
    head[i * 3 + 1] = hy;
    head[i * 3 + 2] = hz;
    tail[i * 3] = hx - (v.x / sp) * len;
    tail[i * 3 + 1] = hy - (v.y / sp) * len;
    tail[i * 3 + 2] = hz - (v.z / sp) * len;
    par[i * 4] = radius;
    par[i * 4 + 1] = style;
    par[i * 4 + 2] = (o.x * 0.37 + o.z * 0.61 + i * 0.13) % 1;
    _c.set(color);
    writeColor(col, i * 3, _c, intensity);
    this.attrs.touch(i);
    return true;
  }

  end(): void {
    this.attrs.flush();
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.count;
    this.mesh.visible = this.count > 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
