// 電漿投射物（M1-11）：發光球 + 拖尾（沿速度方向拉長、面向相機的四邊形，片段著色器畫出亮核、光暈與漸細的尾巴），一個 draw call。
// 每畫面依 Ballistics 的投射物池（插值後的位置）重寫實例屬性；投射物最多 32 個（與 Ballistics 的池相同）。
import * as THREE from 'three';
import { FX_LOOK_UNIFORMS, GLSL_BILLBOARD_SIDE, GLSL_FX_RIM, InstancedAttributes, createQuadGeometry, writeColor } from '@/fx/instanced';
import type { Vec3Like } from '@/physics/Physics';

const vertexShader = /* glsl */ `
attribute vec3 aHead;
attribute vec3 aTail;
attribute vec4 aParams; // 發光半徑、樣式（0 電漿球、1 黑芯的尖刺、2 花粉球）、-、-
attribute vec3 aColor;
varying vec2 vSeg; // 沿線（m，0 = 尾端）、橫向（m）
varying float vLen;
varying float vR;
flat varying float vStyle;
varying vec3 vColor;
${GLSL_BILLBOARD_SIDE}
void main() {
  vec3 d = aHead - aTail;
  float len = length(d);
  vec3 axis = len > 1e-4 ? d / len : vec3(0.0, 0.0, -1.0);
  float r = aParams.x;
  float s = mix(-r, len + r, position.x);
  vec3 p = aTail + axis * s;
  vec3 side = billboardSide(axis, p);
  vec3 world = p + side * (position.y * r);
  vSeg = vec2(s, position.y * r);
  vLen = len;
  vR = r;
  vStyle = aParams.y;
  vColor = aColor;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const fragmentShader = /* glsl */ `
varying vec2 vSeg;
varying float vLen;
varying float vR;
flat varying float vStyle;
varying vec3 vColor;
${GLSL_FX_RIM}
void main() {
  float r = max(vR, 1e-4);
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
    gl_FragColor = fxRim(vColor * line * 1.2, line, max(body, max(hair, trail) * 0.6));
    return;
  }
  if (vStyle > 0.5) {
    // 尖刺（Boss 的散射）：黑芯、亮的外緣，頭端比球心往前半徑，尾端收細。碰撞仍是球：最寬處在球心。
    float s = vSeg.x - vLen;
    float front = clamp(1.0 - s / r, 0.0, 1.0);
    float back = clamp(1.0 + s / max(vLen * 0.62, r * 2.0), 0.0, 1.0);
    float hw = r * 0.62 * (s > 0.0 ? front : back);
    float x = abs(vSeg.y);
    float aa = fwidth(vSeg.y) + 1e-4;
    float body = 1.0 - smoothstep(hw - aa, hw + aa, x);
    float black = 1.0 - smoothstep(hw * 0.42 - aa, hw * 0.42 + aa, x);
    float glow_ = exp(-pow(x / max(hw * 1.5, r * 0.18), 2.0)) * (s > 0.0 ? front : back) * 0.5;
    float line = max(body * (1.0 - black), glow_);
    gl_FragColor = fxRim(vColor * line * 1.3, min(1.0, line), max(body, min(1.0, glow_ * 1.4)));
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
export const BOLT_STYLE = { plasma: 0, dart: 1, pollen: 2 } as const;
export const BOLT_CORE = 0.62;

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
      uniforms: { ...FX_LOOK_UNIFORMS },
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
